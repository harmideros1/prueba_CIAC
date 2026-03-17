import { H3_RESOLUTIONS } from '../constants';

/**
 * H3 utility functions for Ryvo's geospatial operations.
 * Uses Uber's H3 hierarchical hexagonal grid system.
 *
 * Install: npm install h3-js
 */

export interface H3Indexes {
  h3Index13: string; // ~43m² - precise location
  h3Index12: string; // ~300m² - search near
  h3Index11: string; // ~2100m² - search mid
  h3Index10: string; // ~15000m² - search far
  h3Index9: string;  // ~0.1km² - surge zones
  h3Index7: string;  // ~5km² - district
  h3Index5: string;  // ~252km² - city
}

/**
 * Get all relevant H3 indexes for a coordinate.
 * Returns indexes at multiple resolutions for efficient geospatial queries.
 */
export function getH3IndexesForCoord(
  lat: number,
  lng: number,
  // h3 is imported dynamically to avoid SSR issues
  h3: { latLngToCell: (lat: number, lng: number, res: number) => string },
): H3Indexes {
  return {
    h3Index13: h3.latLngToCell(lat, lng, H3_RESOLUTIONS.PRECISE),
    h3Index12: h3.latLngToCell(lat, lng, H3_RESOLUTIONS.SEARCH_NEAR),
    h3Index11: h3.latLngToCell(lat, lng, H3_RESOLUTIONS.SEARCH_MID),
    h3Index10: h3.latLngToCell(lat, lng, H3_RESOLUTIONS.SEARCH_FAR),
    h3Index9:  h3.latLngToCell(lat, lng, H3_RESOLUTIONS.ZONE),
    h3Index7:  h3.latLngToCell(lat, lng, H3_RESOLUTIONS.DISTRICT),
    h3Index5:  h3.latLngToCell(lat, lng, H3_RESOLUTIONS.CITY),
  };
}

/**
 * Get k-ring of hexagons around a center cell.
 * Used for expanding driver search radius round by round.
 *
 * Round 0: Just the center cell (very close)
 * Round 1: k=1 ring (7 cells, ~300m radius)
 * Round 2: k=2 ring (19 cells, ~600m radius)
 * ...
 */
export function getSearchRing(
  centerH3: string,
  kRingSize: number,
  h3: { gridDisk: (h3Index: string, k: number) => string[] },
): string[] {
  return h3.gridDisk(centerH3, kRingSize);
}

/**
 * Convert H3 index to center coordinates.
 */
export function h3ToCoord(
  h3Index: string,
  h3: { cellToLatLng: (h3Index: string) => [number, number] },
): { lat: number; lng: number } {
  const [lat, lng] = h3.cellToLatLng(h3Index);
  return { lat, lng };
}

/**
 * Check if two H3 cells are within k-ring distance.
 */
export function areH3CellsNear(
  cellA: string,
  cellB: string,
  maxK: number,
  h3: { gridDistance: (origin: string, destination: string) => number },
): boolean {
  try {
    const distance = h3.gridDistance(cellA, cellB);
    return distance <= maxK;
  } catch {
    return false; // Different resolutions or invalid cells
  }
}

/**
 * Get H3 indexes for a bounding box (for heatmap queries).
 */
export function getH3IndexesInBounds(
  bounds: { north: number; south: number; east: number; west: number },
  resolution: number,
  h3: {
    polygonToCells: (
      polygon: { outer: [number, number][] },
      res: number,
    ) => string[];
  },
): string[] {
  const polygon = {
    outer: [
      [bounds.north, bounds.west],
      [bounds.north, bounds.east],
      [bounds.south, bounds.east],
      [bounds.south, bounds.west],
      [bounds.north, bounds.west],
    ] as [number, number][],
  };
  return h3.polygonToCells(polygon, resolution);
}
