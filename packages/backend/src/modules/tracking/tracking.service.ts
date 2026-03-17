import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Inject } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import * as h3 from 'h3-js';

import { GpsPoint } from './entities/gps-point.entity';
import { DriverLocationCache } from './dto/driver-location-cache.dto';
import { UpdateLocationDto } from './dto/update-location.dto';
import { GPS_VALIDATION, H3_RESOLUTIONS, CACHE_TTL } from '../../common/constants';
import { haversineDistance, isSuspiciousMovement } from '../../common/utils/geo.utils';
import { WS_EVENTS } from '../../common/websocket/events';

const DRIVER_HEX_CACHE_PREFIX = 'driver:hex:';
const DRIVER_LOCATION_PREFIX = 'driver:loc:';

@Injectable()
export class TrackingService {
  private readonly logger = new Logger(TrackingService.name);

  constructor(
    @InjectRepository(GpsPoint)
    private readonly gpsRepo: Repository<GpsPoint>,
    @Inject(CACHE_MANAGER)
    private readonly cache: Cache,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Process a driver location update.
   * 1. Validate GPS authenticity (anti-mock/spoof detection)
   * 2. Update H3 index cache (for matching)
   * 3. Persist to TimescaleDB
   * 4. Broadcast to relevant subscribers (active ride passenger, admin)
   */
  async updateDriverLocation(
    driverId: string,
    dto: UpdateLocationDto,
  ): Promise<{ accepted: boolean; isMocked: boolean }> {
    // --- Anti-mock GPS detection ---
    const isMocked = this.detectMockedGps(dto);
    if (isMocked) {
      this.logger.warn(`Mocked GPS detected for driver ${driverId}`);
      this.eventEmitter.emit(WS_EVENTS.GPS_MOCK_DETECTED, { driverId });
      // We still process it but flag it; repeated offenses → suspension
    }

    // --- Validate accuracy ---
    if (dto.accuracy > GPS_VALIDATION.MAX_ACCURACY_METERS) {
      this.logger.debug(`GPS accuracy too low for driver ${driverId}: ${dto.accuracy}m`);
      return { accepted: false, isMocked };
    }

    // --- Teleport / Speed validation ---
    const previousLocation = await this.cache.get<DriverLocationCache>(
      `${DRIVER_LOCATION_PREFIX}${driverId}`,
    );

    if (previousLocation) {
      const suspicious = isSuspiciousMovement(
        previousLocation.latitude,
        previousLocation.longitude,
        previousLocation.timestamp,
        dto.latitude,
        dto.longitude,
        dto.timestamp,
      );

      if (suspicious) {
        this.logger.warn(`Suspicious movement detected for driver ${driverId}`);
        // Log but don't block — let fraud detection job analyze later
      }
    }

    // --- Compute H3 indexes at multiple resolutions ---
    const h3Index13 = h3.latLngToCell(dto.latitude, dto.longitude, H3_RESOLUTIONS.PRECISE);
    const h3Index12 = h3.latLngToCell(dto.latitude, dto.longitude, H3_RESOLUTIONS.SEARCH_NEAR);
    const h3Index10 = h3.latLngToCell(dto.latitude, dto.longitude, H3_RESOLUTIONS.SEARCH_FAR);
    const h3Index9  = h3.latLngToCell(dto.latitude, dto.longitude, H3_RESOLUTIONS.ZONE);

    // --- Update driver's location in Redis (for matching engine) ---
    const locationData: DriverLocationCache = {
      driverId,
      latitude: dto.latitude,
      longitude: dto.longitude,
      heading: dto.heading,
      speed: dto.speed,
      h3Index13,
      h3Index12,
      h3Index10,
      vehicleTypeId: dto.vehicleTypeId,
      serviceTypeId: dto.serviceTypeId,
      rating: dto.rating,
      timestamp: dto.timestamp,
    };

    await this.updateHexCache(driverId, h3Index12, locationData, previousLocation);

    await this.cache.set(
      `${DRIVER_LOCATION_PREFIX}${driverId}`,
      locationData,
      CACHE_TTL.DRIVER_LOCATION * 1000,
    );

    // --- Persist GPS point (async, non-blocking) ---
    setImmediate(() =>
      this.gpsRepo.save({
        driverId,
        latitude: dto.latitude,
        longitude: dto.longitude,
        heading: dto.heading,
        speed: dto.speed,
        accuracy: dto.accuracy,
        h3Index13,
        h3Index9,
        isMocked,
        timestamp: new Date(dto.timestamp),
      }).catch((err) => this.logger.error(`GPS persist error: ${err.message}`)),
    );

    // --- Broadcast to active ride passengers ---
    this.eventEmitter.emit(WS_EVENTS.TRACKING_UPDATE, {
      driverId,
      latitude: dto.latitude,
      longitude: dto.longitude,
      heading: dto.heading,
      timestamp: dto.timestamp,
      activeRideId: dto.activeRideId,
    });

    return { accepted: true, isMocked };
  }

  /**
   * Update H3 hex-based cache for driver matching.
   * Removes driver from old hex, adds to new hex.
   */
  private async updateHexCache(
    driverId: string,
    newHex: string,
    locationData: DriverLocationCache,
    previousLocation: DriverLocationCache | null,
  ): Promise<void> {
    // Remove from old hex if changed
    if (previousLocation && previousLocation.h3Index12 !== newHex) {
      const oldHexKey = `${DRIVER_HEX_CACHE_PREFIX}${previousLocation.h3Index12}`;
      const oldHexDrivers = await this.cache.get<DriverLocationCache[]>(oldHexKey) ?? [];
      const updated = oldHexDrivers.filter((d) => d.driverId !== driverId);
      await this.cache.set(oldHexKey, updated, CACHE_TTL.DRIVER_LOCATION * 1000);
    }

    // Add to new hex
    const newHexKey = `${DRIVER_HEX_CACHE_PREFIX}${newHex}`;
    const newHexDrivers = await this.cache.get<DriverLocationCache[]>(newHexKey) ?? [];
    const filtered = newHexDrivers.filter((d) => d.driverId !== driverId);
    filtered.push(locationData);
    await this.cache.set(newHexKey, filtered, CACHE_TTL.DRIVER_LOCATION * 1000);
  }

  /**
   * Detect GPS mocking/spoofing.
   * Checks provider name, mock flag from app, and behavioral patterns.
   */
  private detectMockedGps(dto: UpdateLocationDto): boolean {
    if (dto.isMocked === true) return true;

    if (dto.provider) {
      const suspicious = GPS_VALIDATION.MOCK_PROVIDER_PATTERNS.some((pattern) =>
        dto.provider.toLowerCase().includes(pattern.toLowerCase()),
      );
      if (suspicious) return true;
    }

    return false;
  }

  async getDriverCurrentLocation(driverId: string): Promise<DriverLocationCache | null> {
    return this.cache.get<DriverLocationCache>(`${DRIVER_LOCATION_PREFIX}${driverId}`);
  }

  async removeDriverFromCache(driverId: string): Promise<void> {
    const location = await this.cache.get<DriverLocationCache>(
      `${DRIVER_LOCATION_PREFIX}${driverId}`,
    );

    if (location) {
      const hexKey = `${DRIVER_HEX_CACHE_PREFIX}${location.h3Index12}`;
      const hexDrivers = await this.cache.get<DriverLocationCache[]>(hexKey) ?? [];
      const updated = hexDrivers.filter((d) => d.driverId !== driverId);
      await this.cache.set(hexKey, updated, CACHE_TTL.DRIVER_LOCATION * 1000);
    }

    await this.cache.del(`${DRIVER_LOCATION_PREFIX}${driverId}`);
  }

  async getDriverHistory(
    driverId: string,
    from: Date,
    to: Date,
  ): Promise<GpsPoint[]> {
    return this.gpsRepo
      .createQueryBuilder('gps')
      .where('gps.driver_id = :driverId', { driverId })
      .andWhere('gps.timestamp BETWEEN :from AND :to', { from, to })
      .orderBy('gps.timestamp', 'ASC')
      .getMany();
  }
}
