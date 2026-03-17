import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Inject } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as h3 from 'h3-js';

import { ServiceRegionConfig } from './entities/service-region-config.entity';
import { SurgeZone } from './entities/surge-zone.entity';
import { RevenueManagementRule } from './entities/revenue-management-rule.entity';
import { PricingEstimateDto } from './dto/pricing-estimate.dto';
import { H3_RESOLUTIONS, CACHE_TTL } from '../../common/constants';
import { WS_EVENTS } from '../../common/websocket/events';

export interface FareBreakdown {
  baseFare: number;
  distanceFare: number;
  timeFare: number;
  subtotal: number;
  surgeMultiplier: number;
  surgeAmount: number;
  discount: number;
  totalFare: number;
  minimumApplied: boolean;
  currency: string;
}

@Injectable()
export class PricingService {
  private readonly logger = new Logger(PricingService.name);

  constructor(
    @InjectRepository(ServiceRegionConfig)
    private readonly configRepo: Repository<ServiceRegionConfig>,
    @InjectRepository(SurgeZone)
    private readonly surgeZoneRepo: Repository<SurgeZone>,
    @InjectRepository(RevenueManagementRule)
    private readonly revenueRuleRepo: Repository<RevenueManagementRule>,
    @Inject(CACHE_MANAGER)
    private readonly cache: Cache,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Calculate fare estimate for a ride request.
   * Granularity priority: h3Zone > citySlug > countryCode
   */
  async estimateFare(dto: PricingEstimateDto): Promise<FareBreakdown> {
    const config = await this.getApplicableConfig(
      dto.serviceTypeId,
      dto.vehicleTypeId,
      dto.countryCode,
      dto.citySlug,
      dto.pickupLat,
      dto.pickupLng,
    );

    if (!config) {
      throw new NotFoundException(
        `No pricing config found for service/vehicle type in ${dto.citySlug ?? dto.countryCode}`,
      );
    }

    // Base calculation
    const baseFare = config.baseFare;
    const distanceFare = dto.distanceKm * config.perKmFare;
    const timeFare = dto.durationMinutes * config.perMinFare;
    const subtotal = baseFare + distanceFare + timeFare;

    // Surge pricing
    const surge = await this.getSurgeMultiplier(
      config,
      dto.pickupLat,
      dto.pickupLng,
    );

    const surgeAmount = subtotal * (surge - 1);
    const surgedTotal = subtotal * surge;

    // Apply minimum fare
    const finalTotal = Math.max(surgedTotal, config.minimumFare);
    const minimumApplied = surgedTotal < config.minimumFare;

    return {
      baseFare,
      distanceFare,
      timeFare,
      subtotal,
      surgeMultiplier: surge,
      surgeAmount,
      discount: 0, // Applied later with promo codes
      totalFare: Number(finalTotal.toFixed(2)),
      minimumApplied,
      currency: config.currency,
    };
  }

  /**
   * Get pricing config with granularity priority:
   * H3 Zone (most specific) → City → Country (least specific)
   * Uses single optimized query with priority ordering.
   */
  async getApplicableConfig(
    serviceTypeId: string,
    vehicleTypeId: string,
    countryCode: string,
    citySlug: string | null,
    lat: number,
    lng: number,
  ): Promise<ServiceRegionConfig | null> {
    const h3Zone = h3.latLngToCell(lat, lng, H3_RESOLUTIONS.ZONE);

    // Single query with CASE ordering for granularity (no N+1)
    const configs = await this.configRepo
      .createQueryBuilder('src')
      .where('src.service_type_id = :serviceTypeId', { serviceTypeId })
      .andWhere('src.vehicle_type_id = :vehicleTypeId', { vehicleTypeId })
      .andWhere('src.is_enabled = true')
      .andWhere(
        '(src.country_code = :countryCode AND (src.city_slug IS NULL OR src.city_slug = :citySlug) AND (src.h3_zone IS NULL OR src.h3_zone = :h3Zone))',
        { countryCode, citySlug: citySlug ?? '', h3Zone },
      )
      .andWhere(
        '(src.effective_from IS NULL OR src.effective_from <= NOW()) AND (src.effective_to IS NULL OR src.effective_to >= NOW())',
      )
      .orderBy(
        `CASE WHEN src.h3_zone IS NOT NULL THEN 1 WHEN src.city_slug IS NOT NULL THEN 2 ELSE 3 END`,
        'ASC',
      )
      .limit(1)
      .getOne();

    return configs;
  }

  /**
   * Get current surge multiplier for a location.
   * Checks: Revenue Management Rules first, then real-time demand.
   */
  async getSurgeMultiplier(
    config: ServiceRegionConfig,
    lat: number,
    lng: number,
  ): Promise<number> {
    if (!config.surgeEnabled) return 1.0;

    const h3Zone = h3.latLngToCell(lat, lng, H3_RESOLUTIONS.ZONE);
    const cacheKey = `surge:${h3Zone}`;

    // Check Redis cache first
    const cached = await this.cache.get<number>(cacheKey);
    if (cached !== null && cached !== undefined) return cached;

    // Check Revenue Management Rules (scheduled surges, events)
    const activeRule = await this.getActiveRevenueRule(config.serviceTypeId, config.countryCode);
    if (activeRule) {
      const multiplier = Math.min(activeRule.multiplier, config.maxSurgeMultiplier);
      await this.cache.set(cacheKey, multiplier, CACHE_TTL.SURGE_MULTIPLIER * 1000);
      return multiplier;
    }

    // Calculate real-time demand-based surge
    const surgeZone = await this.surgeZoneRepo.findOne({ where: { h3Index: h3Zone } });
    if (!surgeZone) return 1.0;

    const demandRatio = surgeZone.activeRideRequests / Math.max(surgeZone.availableDrivers, 1);
    const multiplier = this.calculateSurgeMultiplier(demandRatio, config.maxSurgeMultiplier, config.surgeThresholdDemandRatio);

    await this.cache.set(cacheKey, multiplier, CACHE_TTL.SURGE_MULTIPLIER * 1000);
    return multiplier;
  }

  private calculateSurgeMultiplier(
    demandRatio: number,
    maxMultiplier: number,
    threshold: number,
  ): number {
    if (demandRatio < threshold) return 1.0;

    // Logarithmic surge curve (not linear - feels fairer)
    const rawMultiplier = 1 + Math.log(demandRatio / threshold) * 0.5;
    return Math.min(Math.max(rawMultiplier, 1.0), maxMultiplier);
  }

  private async getActiveRevenueRule(
    serviceTypeId: string,
    countryCode: string,
  ): Promise<RevenueManagementRule | null> {
    const now = new Date();
    const dayOfWeek = now.getDay();
    const hour = now.getHours();

    return this.revenueRuleRepo
      .createQueryBuilder('rule')
      .where('rule.service_type_id = :serviceTypeId', { serviceTypeId })
      .andWhere('rule.country_code = :countryCode', { countryCode })
      .andWhere('rule.is_active = true')
      .andWhere(
        `(
          (rule.day_of_week IS NULL OR :dayOfWeek = ANY(rule.day_of_week))
          AND (rule.start_hour IS NULL OR :hour >= rule.start_hour)
          AND (rule.end_hour IS NULL OR :hour < rule.end_hour)
        ) OR (
          rule.event_start IS NOT NULL AND rule.event_start <= :now AND rule.event_end >= :now
        )`,
        { dayOfWeek, hour, now },
      )
      .orderBy('rule.multiplier', 'DESC')
      .limit(1)
      .getOne();
  }

  /**
   * Update surge zones every minute based on real-time demand.
   * Runs as a cron job.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async updateSurgeZones(): Promise<void> {
    try {
      const zones = await this.surgeZoneRepo
        .createQueryBuilder('sz')
        .where('sz.updated_at < NOW() - INTERVAL \'2 minutes\'')
        .getMany();

      for (const zone of zones) {
        const [lat, lng] = h3.cellToLatLng(zone.h3Index);
        const cacheKey = `surge:${zone.h3Index}`;
        await this.cache.del(cacheKey);

        this.eventEmitter.emit(WS_EVENTS.SURGE_UPDATE, {
          h3Index: zone.h3Index,
          multiplier: zone.currentMultiplier,
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        });
      }
    } catch (error) {
      this.logger.error(`Surge zone update failed: ${error.message}`);
    }
  }

  async updateZoneDemand(
    h3Index: string,
    activeRequests: number,
    availableDrivers: number,
  ): Promise<void> {
    await this.surgeZoneRepo.upsert(
      {
        h3Index,
        activeRideRequests: activeRequests,
        availableDrivers,
        currentMultiplier: 1.0, // Will be recalculated on next query
        updatedAt: new Date(),
      },
      ['h3Index'],
    );

    // Invalidate cache
    await this.cache.del(`surge:${h3Index}`);
  }
}
