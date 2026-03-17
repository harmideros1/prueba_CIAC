export enum DriverStatus {
  OFFLINE = 'offline',
  ONLINE = 'online',
  BUSY = 'busy',
  ON_TRIP = 'on_trip',
}

export enum DriverValidationStatus {
  INCOMPLETE = 'incomplete',
  PENDING_REVIEW = 'pending_review',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  SUSPENDED = 'suspended',
}

export enum ValidationStage {
  PERSONAL_INFO = 'personal_info',
  IDENTITY_DOCUMENT = 'identity_document',
  FACIAL_RECOGNITION = 'facial_recognition',
  BACKGROUND_CHECK = 'background_check',
  DRIVER_LICENSE = 'driver_license',
  VEHICLE_INFO = 'vehicle_info',
  VEHICLE_DOCUMENT = 'vehicle_document',
  BANK_INFO = 'bank_info',
  MANUAL_REVIEW = 'manual_review',
  COMPLETED = 'completed',
}

export enum DocumentType {
  NATIONAL_ID = 'national_id',
  PASSPORT = 'passport',
  DRIVER_LICENSE = 'driver_license',
  VEHICLE_REGISTRATION = 'vehicle_registration',
  VEHICLE_INSURANCE = 'vehicle_insurance',
  PROOF_OF_ADDRESS = 'proof_of_address',
  SELFIE = 'selfie',
  SELFIE_WITH_ID = 'selfie_with_id',
}

export enum DocumentStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  EXPIRED = 'expired',
}

export interface DriverProfile {
  id: string;
  userId: string;
  validationStatus: DriverValidationStatus;
  currentStage: ValidationStage;
  onboardingCountry: string;
  status: DriverStatus;
  currentH3Index: string | null;
  rating: number;
  totalTrips: number;
  totalEarnings: number;
  walletBalance: number;
  negativeBalanceLimit: number;
  activeServiceTypeIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface DriverLocation {
  driverId: string;
  latitude: number;
  longitude: number;
  heading: number;
  speed: number;
  accuracy: number;
  h3Index13: string;
  h3Index12: string;
  h3Index10: string;
  timestamp: Date;
  isMocked: boolean;
}

export interface VehicleInfo {
  id: string;
  driverId: string;
  make: string;
  model: string;
  year: number;
  color: string;
  plate: string;
  serviceTypeId: string;
  vehicleTypeId: string;
  isActive: boolean;
  verifiedAt: Date | null;
}

export interface DriverDocument {
  id: string;
  driverId: string;
  type: DocumentType;
  status: DocumentStatus;
  fileUrl: string;
  expiresAt: Date | null;
  reviewNotes: string | null;
  uploadedAt: Date;
  reviewedAt: Date | null;
  reviewedBy: string | null;
}

export interface BackgroundCheckResult {
  id: string;
  driverId: string;
  provider: string;
  referenceId: string;
  status: 'clear' | 'consider' | 'dispute';
  reportUrl: string | null;
  completedAt: Date;
  expiresAt: Date;
}
