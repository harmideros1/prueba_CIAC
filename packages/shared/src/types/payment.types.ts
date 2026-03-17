export enum PaymentMethodType {
  CARD = 'card',
  WALLET = 'wallet',
  CASH = 'cash',
  PIX = 'pix',
  NEQUI = 'nequi',
  DAVIPLATA = 'daviplata',
  OXXO = 'oxxo',
}

export enum PaymentStatus {
  PENDING = 'pending',
  AUTHORIZED = 'authorized',
  CAPTURED = 'captured',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
  REFUNDED = 'refunded',
  PARTIALLY_REFUNDED = 'partially_refunded',
}

export enum TransactionType {
  RIDE_CHARGE = 'ride_charge',
  COMMISSION = 'commission',
  WALLET_TOPUP = 'wallet_topup',
  WALLET_WITHDRAWAL = 'wallet_withdrawal',
  REFUND = 'refund',
  ADJUSTMENT = 'adjustment',
  BONUS = 'bonus',
  CANCELLATION_FEE = 'cancellation_fee',
}

export interface PaymentMethod {
  id: string;
  userId: string;
  type: PaymentMethodType;
  isDefault: boolean;
  isActive: boolean;
  // Card specific
  last4?: string;
  brand?: string;
  expiryMonth?: number;
  expiryYear?: number;
  cardholderName?: string;
  // Provider
  provider: string;
  providerToken: string;
  createdAt: Date;
}

export interface PaymentTransaction {
  id: string;
  userId: string;
  rideId: string | null;
  type: TransactionType;
  status: PaymentStatus;
  amount: number;
  currency: string;
  paymentMethodId: string | null;
  // Authorization & Capture
  authorizationId: string | null;
  authorizedAt: Date | null;
  captureId: string | null;
  capturedAt: Date | null;
  capturedAmount: number | null;
  // Provider
  provider: string;
  providerTransactionId: string | null;
  providerResponse: Record<string, unknown> | null;
  failureReason: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  type: TransactionType;
  amount: number;
  currency: string;
  balanceBefore: number;
  balanceAfter: number;
  description: string;
  rideId: string | null;
  referenceId: string | null;
  createdAt: Date;
}

export interface Wallet {
  id: string;
  userId: string;
  balance: number;
  currency: string;
  maxNegativeBalance: number;
  isActive: boolean;
  lastTransactionAt: Date | null;
}

export interface PaymentIntent {
  id: string;
  rideId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  paymentMethodId: string;
  clientSecret: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}
