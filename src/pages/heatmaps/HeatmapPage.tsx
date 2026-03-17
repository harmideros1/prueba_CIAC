import React, { useEffect, useRef, useState } from 'react';
import Map, { Source, Layer, MapRef } from 'react-map-gl';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api.service';
import 'mapbox-gl/dist/mapbox-gl.css';

type HeatmapMode = 'demand' | 'supply' | 'surge';

interface HeatmapCell {
  h3Index: string;
  lat: number;
  lng: number;
  rideCount: number;
  avgWaitS: number;
  avgSurge: number;
  demandScore: number;
}

export const HeatmapPage: React.FC = () => {
  const mapRef = useRef<MapRef>(null);
  const [mode, setMode] = useState<HeatmapMode>('demand');
  const [timeWindow, setTimeWindow] = useState('1h');
  const [viewport, setViewport] = useState({
    latitude: 4.711,
    longitude: -74.072,
    zoom: 11,
  });

  const { data: heatmapData, isLoading } = useQuery({
    queryKey: ['heatmap', mode, timeWindow],
    queryFn: () =>
      api.get<HeatmapCell[]>(`/heatmaps?mode=${mode}&window=${timeWindow}`).then((r) => r.data),
    refetchInterval: 60_000, // Refresh every minute
  });

  // Convert heatmap data to GeoJSON for Mapbox
  const geojsonData = React.useMemo(() => {
    if (!heatmapData) return null;

    return {
      type: 'FeatureCollection' as const,
      features: heatmapData.map((cell) => ({
        type: 'Feature' as const,
        properties: {
          weight: mode === 'demand'
            ? cell.demandScore
            : mode === 'surge'
            ? cell.avgSurge
            : cell.rideCount,
          rideCount: cell.rideCount,
          avgWaitS: cell.avgWaitS,
          avgSurge: cell.avgSurge,
          h3Index: cell.h3Index,
        },
        geometry: {
          type: 'Point' as const,
          coordinates: [cell.lng, cell.lat],
        },
      })),
    };
  }, [heatmapData, mode]);

  const heatmapLayer = {
    id: 'heatmap-layer',
    type: 'heatmap' as const,
    paint: {
      'heatmap-weight': ['interpolate', ['linear'], ['get', 'weight'], 0, 0, 100, 1],
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 1, 9, 3],
      'heatmap-color': [
        'interpolate',
        ['linear'],
        ['heatmap-density'],
        0, 'rgba(33,102,172,0)',
        0.2, 'rgb(103,169,207)',
        0.4, 'rgb(209,229,240)',
        0.6, 'rgb(253,219,199)',
        0.8, 'rgb(239,138,98)',
        1, 'rgb(178,24,43)',
      ],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 2, 9, 20],
      'heatmap-opacity': 0.8,
    },
  };

  return (
    <div className="h-full flex flex-col">
      {/* Controls */}
      <div className="bg-white border-b p-4 flex items-center gap-4">
        <h2 className="text-lg font-semibold text-gray-900">Live Heatmap</h2>

        <div className="flex items-center gap-2 ml-auto">
          <label className="text-sm text-gray-600">Mode:</label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as HeatmapMode)}
            className="border rounded-lg px-3 py-1.5 text-sm"
          >
            <option value="demand">Demand (Ride Requests)</option>
            <option value="supply">Supply (Driver Density)</option>
            <option value="surge">Surge Multiplier</option>
          </select>

          <label className="text-sm text-gray-600">Window:</label>
          <select
            value={timeWindow}
            onChange={(e) => setTimeWindow(e.target.value)}
            className="border rounded-lg px-3 py-1.5 text-sm"
          >
            <option value="30m">Last 30 min</option>
            <option value="1h">Last 1 hour</option>
            <option value="3h">Last 3 hours</option>
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
          </select>

          {isLoading && (
            <span className="text-sm text-gray-500 animate-pulse">Updating...</span>
          )}
        </div>
      </div>

      {/* Map */}
      <div className="flex-1">
        <Map
          ref={mapRef}
          {...viewport}
          onMove={(e) => setViewport(e.viewState)}
          style={{ width: '100%', height: '100%' }}
          mapStyle="mapbox://styles/mapbox/dark-v11"
          mapboxAccessToken={import.meta.env.VITE_MAPBOX_TOKEN}
        >
          {geojsonData && (
            <Source id="heatmap" type="geojson" data={geojsonData}>
              <Layer {...heatmapLayer} />
            </Source>
          )}
        </Map>
      </div>

      {/* Legend */}
      <div className="bg-white border-t p-3 flex items-center gap-4">
        <span className="text-sm text-gray-600 font-medium">
          {heatmapData?.length ?? 0} zones · {mode}
        </span>
        <div className="flex items-center gap-2 ml-auto">
          <span className="text-xs text-gray-500">Low</span>
          <div
            className="h-3 w-32 rounded"
            style={{
              background:
                'linear-gradient(to right, rgb(103,169,207), rgb(209,229,240), rgb(253,219,199), rgb(239,138,98), rgb(178,24,43))',
            }}
          />
          <span className="text-xs text-gray-500">High</span>
        </div>
      </div>
    </div>
  );
};
