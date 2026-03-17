import { create } from 'zustand';
import { Ride, RideStatus, GeoPointWithAddress, PricingEstimate } from '@ryvo/shared';

interface RideState {
  // Ride request flow
  pickup: GeoPointWithAddress | null;
  dropoff: GeoPointWithAddress | null;
  selectedServiceTypeId: string | null;
  selectedVehicleTypeId: string | null;
  pricingEstimate: PricingEstimate | null;

  // Active ride
  activeRide: Ride | null;
  driverLocation: { latitude: number; longitude: number; heading: number } | null;
  etaSeconds: number | null;

  // Driver invitation (driver side)
  pendingInvitation: any | null;
  invitationTimeoutAt: Date | null;

  setPickup: (pickup: GeoPointWithAddress | null) => void;
  setDropoff: (dropoff: GeoPointWithAddress | null) => void;
  setSelectedService: (serviceTypeId: string, vehicleTypeId: string) => void;
  setPricingEstimate: (estimate: PricingEstimate | null) => void;
  setActiveRide: (ride: Ride | null) => void;
  updateRideStatus: (status: RideStatus) => void;
  setDriverLocation: (location: { latitude: number; longitude: number; heading: number }) => void;
  setEta: (etaSeconds: number) => void;
  setPendingInvitation: (invitation: any | null) => void;
  clearRideFlow: () => void;
}

export const useRideStore = create<RideState>((set) => ({
  pickup: null,
  dropoff: null,
  selectedServiceTypeId: null,
  selectedVehicleTypeId: null,
  pricingEstimate: null,
  activeRide: null,
  driverLocation: null,
  etaSeconds: null,
  pendingInvitation: null,
  invitationTimeoutAt: null,

  setPickup: (pickup) => set({ pickup }),
  setDropoff: (dropoff) => set({ dropoff }),
  setSelectedService: (serviceTypeId, vehicleTypeId) =>
    set({ selectedServiceTypeId: serviceTypeId, selectedVehicleTypeId: vehicleTypeId }),
  setPricingEstimate: (estimate) => set({ pricingEstimate: estimate }),
  setActiveRide: (ride) => set({ activeRide: ride, driverLocation: null, etaSeconds: null }),
  updateRideStatus: (status) =>
    set((state) =>
      state.activeRide ? { activeRide: { ...state.activeRide, status } } : {},
    ),
  setDriverLocation: (location) => set({ driverLocation: location }),
  setEta: (etaSeconds) => set({ etaSeconds }),
  setPendingInvitation: (invitation) =>
    set({
      pendingInvitation: invitation,
      invitationTimeoutAt: invitation
        ? new Date(invitation.expiresAt)
        : null,
    }),
  clearRideFlow: () =>
    set({
      pickup: null,
      dropoff: null,
      selectedServiceTypeId: null,
      selectedVehicleTypeId: null,
      pricingEstimate: null,
      activeRide: null,
      driverLocation: null,
      etaSeconds: null,
      pendingInvitation: null,
      invitationTimeoutAt: null,
    }),
}));
