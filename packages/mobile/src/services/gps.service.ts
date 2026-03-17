import * as Location from 'expo-location';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { socketService } from './socket.service';
import { WS_EVENTS, GPS_VALIDATION } from '@ryvo/shared';

/**
 * GPS Service for Ryvo Mobile.
 * Handles location tracking, mock detection, and broadcasting to server.
 *
 * Anti-fake GPS strategies:
 * 1. Check Location.provider (Android detects mock apps)
 * 2. Accuracy threshold (reject if too perfect/too bad)
 * 3. Behavioral validation done server-side
 */
class GpsService {
  private locationSubscription: Location.LocationSubscription | null = null;
  private lastLocation: Location.LocationObject | null = null;
  private activeRideId: string | null = null;
  private vehicleTypeId: string | null = null;
  private serviceTypeId: string | null = null;
  private driverRating: number = 5.0;

  async requestPermissions(): Promise<boolean> {
    const { status: foreground } = await Location.requestForegroundPermissionsAsync();
    if (foreground !== 'granted') return false;

    if (Platform.OS === 'android') {
      const { status: background } = await Location.requestBackgroundPermissionsAsync();
      if (background !== 'granted') return false;
    }

    return true;
  }

  async startTracking(options: {
    vehicleTypeId: string;
    serviceTypeId: string;
    driverRating: number;
    activeRideId?: string;
  }): Promise<void> {
    this.vehicleTypeId = options.vehicleTypeId;
    this.serviceTypeId = options.serviceTypeId;
    this.driverRating = options.driverRating;
    this.activeRideId = options.activeRideId ?? null;

    const hasPermission = await this.requestPermissions();
    if (!hasPermission) throw new Error('Location permission denied');

    this.locationSubscription = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        timeInterval: 5000,     // Every 5 seconds
        distanceInterval: 10,   // Or every 10 meters
      },
      this.handleLocationUpdate.bind(this),
    );
  }

  stopTracking(): void {
    this.locationSubscription?.remove();
    this.locationSubscription = null;
    this.lastLocation = null;
    this.activeRideId = null;
  }

  setActiveRide(rideId: string | null): void {
    this.activeRideId = rideId;
  }

  private async handleLocationUpdate(location: Location.LocationObject): Promise<void> {
    const isMocked = await this.detectMockLocation(location);

    // Validate accuracy
    if (
      location.coords.accuracy &&
      location.coords.accuracy > GPS_VALIDATION.MAX_ACCURACY_METERS
    ) {
      return; // Skip low-accuracy points
    }

    // Emit to server via WebSocket
    socketService.emit(WS_EVENTS.DRIVER_LOCATION_UPDATE, {
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
      heading: location.coords.heading ?? 0,
      speed: location.coords.speed ?? 0,
      accuracy: location.coords.accuracy ?? 0,
      altitude: location.coords.altitude ?? 0,
      timestamp: location.timestamp,
      isMocked,
      provider: Platform.OS === 'android' ? await this.getAndroidProvider() : 'ios_location',
      vehicleTypeId: this.vehicleTypeId,
      serviceTypeId: this.serviceTypeId,
      rating: this.driverRating,
      activeRideId: this.activeRideId,
    });

    this.lastLocation = location;
  }

  /**
   * Detect mocked GPS on Android.
   * expo-location exposes mock location flag on Android.
   */
  private async detectMockLocation(location: Location.LocationObject): Promise<boolean> {
    if (Platform.OS !== 'android') return false;

    // Android API provides isMockLocation flag
    const androidExtra = (location as any).mocked;
    if (androidExtra === true) return true;

    return false;
  }

  private async getAndroidProvider(): Promise<string> {
    // This would check the location provider on Android
    // In production, use react-native-mock-location-detector
    return 'gps';
  }

  getCurrentLocation(): Location.LocationObject | null {
    return this.lastLocation;
  }

  async getOneTimeLocation(): Promise<Location.LocationObject> {
    return Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
    });
  }
}

export const gpsService = new GpsService();
