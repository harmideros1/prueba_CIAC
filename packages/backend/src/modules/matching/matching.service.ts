import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { InjectQueue } from '@nestjs/bull';
import { Queue } from 'bull';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Inject } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import * as h3 from 'h3-js';

import { Ride } from '../rides/entities/ride.entity';
import { DriverInvitation } from './entities/driver-invitation.entity';
import { DriverLocation } from '../tracking/entities/driver-location.entity';
import { MATCHING_CONFIG, H3_RESOLUTIONS } from '../../common/constants';
import { WS_EVENTS } from '../../common/websocket/events';

export interface NearbyDriver {
  driverId: string;
  distanceKm: number;
  h3Index: string;
  latitude: number;
  longitude: number;
  rating: number;
  vehicleTypeId: string;
}

@Injectable()
export class MatchingService {
  private readonly logger = new Logger(MatchingService.name);

  constructor(
    @InjectRepository(Ride)
    private readonly rideRepo: Repository<Ride>,
    @InjectRepository(DriverInvitation)
    private readonly invitationRepo: Repository<DriverInvitation>,
    @InjectQueue('ride-matching')
    private readonly matchingQueue: Queue,
    @Inject(CACHE_MANAGER)
    private readonly cache: Cache,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Start driver search for a ride request.
   * Uses H3 hexagonal grid for efficient geospatial querying.
   * Expands radius gradually round by round.
   */
  async startDriverSearch(ride: Ride): Promise<void> {
    this.logger.log(`Starting driver search for ride ${ride.id}`);

    // Queue the first expansion round immediately
    await this.matchingQueue.add(
      'search-round',
      {
        rideId: ride.id,
        round: 0,
        passengerLat: ride.pickupLat,
        passengerLng: ride.pickupLng,
        serviceTypeId: ride.serviceTypeId,
        vehicleTypeId: ride.vehicleTypeId,
      },
      { delay: 0, attempts: 1 },
    );

    // Schedule timeout job
    await this.matchingQueue.add(
      'search-timeout',
      { rideId: ride.id },
      {
        delay: MATCHING_CONFIG.MAX_TOTAL_WAIT_MS,
        jobId: `timeout-${ride.id}`,
      },
    );
  }

  /**
   * Execute a single search round for a ride.
   * Finds nearby drivers using H3 k-ring expansion.
   */
  async executeSearchRound(
    rideId: string,
    round: number,
    passengerLat: number,
    passengerLng: number,
    serviceTypeId: string,
    vehicleTypeId: string,
  ): Promise<void> {
    // Check if ride is still searching
    const ride = await this.rideRepo.findOne({ where: { id: rideId } });
    if (!ride || ride.status !== 'searching') {
      this.logger.debug(`Ride ${rideId} is no longer searching. Stopping.`);
      return;
    }

    const kRing = MATCHING_CONFIG.H3_RINGS_PER_ROUND[round] ?? 8;
    const centerH3 = h3.latLngToCell(passengerLat, passengerLng, H3_RESOLUTIONS.SEARCH_NEAR);
    const searchHexes = h3.gridDisk(centerH3, kRing);

    // Get available drivers in these hexes from Redis cache
    const nearbyDrivers = await this.getAvailableDriversInHexes(
      searchHexes,
      vehicleTypeId,
      rideId,
    );

    if (nearbyDrivers.length === 0) {
      this.logger.debug(`Round ${round}: No drivers found in ${searchHexes.length} hexes`);

      // Schedule next round if available
      if (round < MATCHING_CONFIG.MAX_EXPANSION_ROUNDS - 1) {
        await this.matchingQueue.add(
          'search-round',
          { rideId, round: round + 1, passengerLat, passengerLng, serviceTypeId, vehicleTypeId },
          { delay: MATCHING_CONFIG.EXPANSION_DELAY_MS },
        );
      }
      return;
    }

    // Sort by distance (nearest first) and take top N
    const topDrivers = nearbyDrivers
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, MATCHING_CONFIG.MAX_DRIVERS_PER_INVITE);

    // Send invitations to top drivers
    for (const driver of topDrivers) {
      await this.sendDriverInvitation(ride, driver, round);
    }

    // Schedule next round after invitation timeout if no acceptance
    if (round < MATCHING_CONFIG.MAX_EXPANSION_ROUNDS - 1) {
      await this.matchingQueue.add(
        'check-acceptance',
        { rideId, round, nextRound: round + 1, passengerLat, passengerLng, serviceTypeId, vehicleTypeId },
        { delay: MATCHING_CONFIG.INVITATION_TIMEOUT_MS },
      );
    }
  }

  /**
   * Get available drivers in given H3 hexes from Redis cache.
   * Drivers are stored in Redis as: driver:hex:{h3Index} → Set of driverIds
   */
  private async getAvailableDriversInHexes(
    hexes: string[],
    vehicleTypeId: string,
    excludeRideId: string,
  ): Promise<NearbyDriver[]> {
    const drivers: NearbyDriver[] = [];
    const seenDriverIds = new Set<string>();

    // Check already-invited drivers for this ride
    const existingInvitations = await this.invitationRepo.find({
      where: { rideId: excludeRideId },
      select: ['driverId'],
    });
    const invitedDriverIds = new Set(existingInvitations.map((i) => i.driverId));

    for (const hex of hexes) {
      const cacheKey = `driver:hex:${hex}`;
      const driverDataList = await this.cache.get<NearbyDriver[]>(cacheKey) ?? [];

      for (const driverData of driverDataList) {
        if (
          !seenDriverIds.has(driverData.driverId) &&
          !invitedDriverIds.has(driverData.driverId) &&
          driverData.vehicleTypeId === vehicleTypeId
        ) {
          drivers.push(driverData);
          seenDriverIds.add(driverData.driverId);
        }
      }
    }

    return drivers;
  }

  private async sendDriverInvitation(
    ride: Ride,
    driver: NearbyDriver,
    round: number,
  ): Promise<void> {
    const expiresAt = new Date(Date.now() + MATCHING_CONFIG.INVITATION_TIMEOUT_MS);

    const invitation = this.invitationRepo.create({
      rideId: ride.id,
      driverId: driver.driverId,
      distanceKm: driver.distanceKm,
      expansionRound: round,
      status: 'pending',
      expiresAt,
    });
    await this.invitationRepo.save(invitation);

    // Emit WebSocket event to driver
    this.eventEmitter.emit(WS_EVENTS.RIDE_INVITATION, {
      driverId: driver.driverId,
      payload: {
        rideId: ride.id,
        passengerId: ride.passengerId,
        pickup: { latitude: ride.pickupLat, longitude: ride.pickupLng, address: ride.pickupAddress },
        dropoff: { latitude: ride.dropoffLat, longitude: ride.dropoffLng, address: ride.dropoffAddress },
        distanceToPickupKm: driver.distanceKm,
        estimatedFare: ride.estimatedFare,
        currency: ride.currency,
        expiresAt: expiresAt.toISOString(),
        expansionRound: round,
      },
    });

    this.logger.debug(`Invitation sent to driver ${driver.driverId} (round ${round})`);
  }

  async acceptInvitation(driverId: string, rideId: string): Promise<boolean> {
    // Atomic update: only one driver can accept
    const result = await this.rideRepo.manager.transaction(async (em) => {
      const ride = await em.findOne(Ride, {
        where: { id: rideId, status: 'searching' },
        lock: { mode: 'pessimistic_write' },
      });

      if (!ride) return false;

      const invitation = await em.findOne(DriverInvitation, {
        where: { rideId, driverId, status: 'pending' },
      });

      if (!invitation || invitation.expiresAt < new Date()) return false;

      // Assign driver to ride
      ride.driverId = driverId;
      ride.status = 'driver_assigned';
      ride.driverAssignedAt = new Date();
      await em.save(ride);

      // Update invitation
      invitation.status = 'accepted';
      await em.save(invitation);

      // Cancel all other pending invitations for this ride
      await em.update(
        DriverInvitation,
        { rideId, status: 'pending' },
        { status: 'cancelled' },
      );

      return true;
    });

    if (result) {
      // Cancel timeout job
      const timeoutJob = await this.matchingQueue.getJob(`timeout-${rideId}`);
      if (timeoutJob) await timeoutJob.remove();

      // Notify passenger
      this.eventEmitter.emit(WS_EVENTS.RIDE_DRIVER_ASSIGNED, { rideId, driverId });
    }

    return result;
  }

  async rejectInvitation(driverId: string, rideId: string): Promise<void> {
    await this.invitationRepo.update(
      { rideId, driverId, status: 'pending' },
      { status: 'rejected' },
    );
  }
}
