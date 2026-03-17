export enum RideStatus {
  SEARCHING = 'searching',
  DRIVER_ASSIGNED = 'driver_assigned',
  DRIVER_ARRIVING = 'driver_arriving',
  DRIVER_ARRIVED = 'driver_arrived',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
  NO_DRIVER_FOUND = 'no_driver_found',
}

export enum RideType {
  PEOPLE = 'people',
  PACKAGE = 'package',
}

export enum CancellationActor {
  PASSENGER = 'passenger',
  DRIVER = 'driver',
  SYSTEM = 'system',
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface GeoPointWithAddress extends GeoPoint {
  address: string;
  placeId?: string;
}

export interface RideFare {
  baseFare: number;
  distanceFare: number;
  timeFare: number;
  surgeMultiplier: number;
  surgeAmount: number;
  discount: number;
  totalFare: number;
  currency: string;
  distanceKm: number;
  durationMinutes: number;
}

export interface Ride {
  id: string;
  passengerId: string;
  driverId: string | null;
  serviceTypeId: string;
  vehicleTypeId: string;
  type: RideType;
  status: RideStatus;
  pickup: GeoPointWithAddress;
  dropoff: GeoPointWithAddress;
  waypoints?: GeoPointWithAddress[];
  fare: RideFare;
  paymentMethodId: string;
  scheduledAt: Date | null;
  driverAssignedAt: Date | null;
  driverArrivedAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  cancellationActor: CancellationActor | null;
  cancellationReason: string | null;
  passengerRating: number | null;
  driverRating: number | null;
  passengerNote: string | null;
  driverNote: string | null;
  routePolyline: string | null;
  isScheduled: boolean;
  shareRideCode: string | null;
  createdAt: Date;
}

export interface RideRequest {
  serviceTypeId: string;
  vehicleTypeId: string;
  pickup: GeoPointWithAddress;
  dropoff: GeoPointWithAddress;
  type: RideType;
  scheduledAt?: Date;
  paymentMethodId: string;
  notes?: string;
  packageDetails?: PackageDetails;
}

export interface PackageDetails {
  description: string;
  weight: number;
  dimensions?: { length: number; width: number; height: number };
  fragile: boolean;
  requiresSignature: boolean;
  recipientName: string;
  recipientPhone: string;
}

export interface DeliveryStop {
  id: string;
  rideId: string;
  sequence: number;
  location: GeoPointWithAddress;
  packageDetails: PackageDetails;
  status: 'pending' | 'picked_up' | 'delivered' | 'failed';
  arrivedAt: Date | null;
  completedAt: Date | null;
  proofPhotoUrl: string | null;
  signatureUrl: string | null;
}

export interface DriverInvitation {
  rideId: string;
  driverId: string;
  invitedAt: Date;
  expiresAt: Date;
  expansionRound: number;
  distanceKm: number;
  status: 'pending' | 'accepted' | 'rejected' | 'expired';
}
