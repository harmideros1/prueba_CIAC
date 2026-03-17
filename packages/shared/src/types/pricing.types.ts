export interface ServiceType {
  id: string;
  name: string;
  displayName: string;
  description: string;
  rideType: 'people' | 'package' | 'both';
  iconUrl: string;
  isActive: boolean;
  sortOrder: number;
}

export interface VehicleType {
  id: string;
  serviceTypeId: string;
  name: string;
  displayName: string;
  description: string;
  maxPassengers: number;
  maxWeightKg: number;
  iconUrl: string;
  isActive: boolean;
}

export interface ServiceRegionConfig {
  id: string;
  serviceTypeId: string;
  vehicleTypeId: string;
  countryCode: string;
  citySlug: string | null;
  h3Zone: string | null;
  isEnabled: boolean;
  // Pricing
  currency: string;
  baseFare: number;
  perKmFare: number;
  perMinFare: number;
  minimumFare: number;
  cancellationFee: number;
  // Commission
  commissionPercentage: number;
  commissionFixed: number;
  minCommission: number;
  maxCommission: number;
  // Wallet
  maxNegativeBalance: number;
  // Surge
  surgeEnabled: boolean;
  maxSurgeMultiplier: number;
  surgeThresholdDemandRatio: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

export interface SurgeZone {
  id: string;
  h3Index: string;
  resolution: number;
  currentMultiplier: number;
  demandScore: number;
  activeRideRequests: number;
  availableDrivers: number;
  updatedAt: Date;
}

export interface PricingEstimate {
  serviceTypeId: string;
  vehicleTypeId: string;
  fare: {
    minimum: number;
    maximum: number;
    currency: string;
  };
  distanceKm: number;
  durationMinutes: number;
  surgeMultiplier: number;
  isSurgeActive: boolean;
  breakdown: {
    baseFare: number;
    distanceFare: number;
    timeFare: number;
    surgeAmount: number;
  };
}

export interface CommissionConfig {
  id: string;
  serviceTypeId: string;
  countryCode: string;
  citySlug: string | null;
  h3Zone: string | null;
  percentage: number;
  fixedAmount: number;
  minCommission: number;
  maxCommission: number | null;
  isActive: boolean;
  priority: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

export interface RevenueManagementRule {
  id: string;
  name: string;
  serviceTypeId: string;
  countryCode: string;
  citySlug: string | null;
  // Time-based surge
  dayOfWeek: number[] | null;
  startHour: number | null;
  endHour: number | null;
  // Event-based surge
  eventName: string | null;
  eventStart: Date | null;
  eventEnd: Date | null;
  // Surge config
  multiplier: number;
  isAutomatic: boolean;
  isActive: boolean;
}
