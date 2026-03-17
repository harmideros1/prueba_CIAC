export enum UserRole {
  PASSENGER = 'passenger',
  DRIVER = 'driver',
  ADMIN = 'admin',
  SUPER_ADMIN = 'super_admin',
}

export enum UserStatus {
  PENDING = 'pending',
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
  BANNED = 'banned',
  DELETED = 'deleted',
}

export enum VerificationMethod {
  EMAIL = 'email',
  SMS = 'sms',
}

export interface User {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string;
  lastName: string;
  role: UserRole;
  status: UserStatus;
  countryCode: string;
  profilePhotoUrl: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
  rating: number;
  totalRides: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface CreateUserDto {
  email?: string;
  phone?: string;
  firstName: string;
  lastName: string;
  password: string;
  countryCode: string;
  role?: UserRole;
}

export interface LoginDto {
  email?: string;
  phone?: string;
  password: string;
}

export interface VerifyOtpDto {
  identifier: string;
  otp: string;
  method: VerificationMethod;
}
