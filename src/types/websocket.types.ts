// WebSocket Event Names - Single source of truth for all real-time events

export const WS_EVENTS = {
  // ---- Connection ----
  CONNECT: 'connect',
  DISCONNECT: 'disconnect',
  ERROR: 'error',
  AUTHENTICATED: 'authenticated',

  // ---- Driver Location ----
  DRIVER_LOCATION_UPDATE: 'driver:location:update',
  DRIVER_LOCATION_BROADCAST: 'driver:location:broadcast',
  DRIVER_STATUS_CHANGE: 'driver:status:change',

  // ---- Ride Matching ----
  RIDE_REQUESTED: 'ride:requested',
  RIDE_INVITATION: 'ride:invitation',
  RIDE_INVITATION_ACCEPTED: 'ride:invitation:accepted',
  RIDE_INVITATION_REJECTED: 'ride:invitation:rejected',
  RIDE_INVITATION_EXPIRED: 'ride:invitation:expired',
  RIDE_NO_DRIVERS_FOUND: 'ride:no_drivers_found',

  // ---- Ride Status Updates ----
  RIDE_DRIVER_ASSIGNED: 'ride:driver:assigned',
  RIDE_DRIVER_ARRIVING: 'ride:driver:arriving',
  RIDE_DRIVER_ARRIVED: 'ride:driver:arrived',
  RIDE_STARTED: 'ride:started',
  RIDE_COMPLETED: 'ride:completed',
  RIDE_CANCELLED: 'ride:cancelled',

  // ---- Real-time Tracking ----
  TRACKING_UPDATE: 'tracking:update',
  TRACKING_ETA_UPDATE: 'tracking:eta:update',

  // ---- Chat ----
  CHAT_MESSAGE: 'chat:message',
  CHAT_MESSAGE_READ: 'chat:message:read',
  CHAT_TYPING: 'chat:typing',

  // ---- Notifications ----
  NOTIFICATION: 'notification',
  NOTIFICATION_READ: 'notification:read',

  // ---- Safety ----
  SAFETY_SOS: 'safety:sos',
  SAFETY_SHARE_TRIP: 'safety:share_trip',
  GPS_MOCK_DETECTED: 'safety:gps_mock_detected',

  // ---- Surge Pricing ----
  SURGE_UPDATE: 'surge:update',

  // ---- Admin ----
  ADMIN_DRIVER_ONLINE: 'admin:driver:online',
  ADMIN_DRIVER_OFFLINE: 'admin:driver:offline',
  ADMIN_RIDE_STATUS: 'admin:ride:status',
} as const;

export type WsEvent = typeof WS_EVENTS[keyof typeof WS_EVENTS];

// Payload Interfaces

export interface WsDriverLocationPayload {
  latitude: number;
  longitude: number;
  heading: number;
  speed: number;
  accuracy: number;
  timestamp: number;
  isMocked: boolean;
}

export interface WsRideInvitationPayload {
  rideId: string;
  passengerId: string;
  passengerName: string;
  passengerRating: number;
  pickup: { latitude: number; longitude: number; address: string };
  dropoff: { latitude: number; longitude: number; address: string };
  distanceToPickupKm: number;
  estimatedFare: number;
  currency: string;
  rideType: string;
  expiresAt: string;
  expansionRound: number;
}

export interface WsTrackingPayload {
  rideId: string;
  driverId: string;
  latitude: number;
  longitude: number;
  heading: number;
  etaSeconds: number;
  distanceRemainingKm: number;
  timestamp: number;
}

export interface WsChatMessagePayload {
  id: string;
  rideId: string;
  senderId: string;
  senderRole: 'driver' | 'passenger';
  message: string;
  sentAt: string;
}

export interface WsNotificationPayload {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  sentAt: string;
}

export interface WsSurgeUpdatePayload {
  h3Index: string;
  multiplier: number;
  expiresAt: string;
}
