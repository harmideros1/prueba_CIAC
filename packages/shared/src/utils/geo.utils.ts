import { GPS_VALIDATION } from '../constants';

/**
 * Calculate distance between two coordinates using the Haversine formula.
 * Returns distance in kilometers.
 */
export function haversineDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Validate a GPS coordinate pair.
 */
export function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !isNaN(lat) &&
    !isNaN(lng)
  );
}

/**
 * Detect potential GPS spoofing based on speed between two points.
 * Returns true if movement is suspicious (teleport detected).
 */
export function isSuspiciousMovement(
  lat1: number,
  lng1: number,
  timestamp1: number,
  lat2: number,
  lng2: number,
  timestamp2: number,
): boolean {
  const distanceKm = haversineDistance(lat1, lng1, lat2, lng2);
  const timeDiffMs = Math.abs(timestamp2 - timestamp1);

  // Ignore identical timestamps
  if (timeDiffMs === 0) return false;

  const timeDiffHours = timeDiffMs / 3_600_000;
  const speedKmh = distanceKm / timeDiffHours;

  // Teleport detection: large distance in short time
  const isTeleport =
    distanceKm > GPS_VALIDATION.TELEPORT_THRESHOLD_KM &&
    timeDiffMs < GPS_VALIDATION.TELEPORT_MIN_TIME_MS;

  // Impossible speed detection
  const isImpossibleSpeed = speedKmh > GPS_VALIDATION.MAX_SPEED_KMH;

  return isTeleport || isImpossibleSpeed;
}

/**
 * Calculate bearing (heading) between two coordinates.
 * Returns degrees (0-360).
 */
export function calculateBearing(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLng = toRad(lng2 - lng1);
  const lat1Rad = toRad(lat1);
  const lat2Rad = toRad(lat2);

  const y = Math.sin(dLng) * Math.cos(lat2Rad);
  const x =
    Math.cos(lat1Rad) * Math.sin(lat2Rad) -
    Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLng);

  const bearing = (Math.atan2(y, x) * 180) / Math.PI;
  return (bearing + 360) % 360;
}

/**
 * Check if a coordinate is within a bounding box.
 */
export function isInBoundingBox(
  lat: number,
  lng: number,
  bounds: { north: number; south: number; east: number; west: number },
): boolean {
  return (
    lat >= bounds.south &&
    lat <= bounds.north &&
    lng >= bounds.west &&
    lng <= bounds.east
  );
}
