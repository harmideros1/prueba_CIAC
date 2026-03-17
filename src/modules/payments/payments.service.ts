import {
  Injectable,
  Logger,
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

import { PaymentTransaction, PaymentStatus, TransactionType } from './entities/payment-transaction.entity';
import { PaymentMethod } from './entities/payment-method.entity';
import { IdempotencyKey } from './entities/idempotency-key.entity';
import { Wallet } from '../wallet/entities/wallet.entity';
import { AuthorizePaymentDto } from './dto/authorize-payment.dto';
import { CapturePaymentDto } from './dto/capture-payment.dto';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly stripe: Stripe;

  constructor(
    @InjectRepository(PaymentTransaction)
    private readonly transactionRepo: Repository<PaymentTransaction>,
    @InjectRepository(PaymentMethod)
    private readonly paymentMethodRepo: Repository<PaymentMethod>,
    @InjectRepository(IdempotencyKey)
    private readonly idempotencyRepo: Repository<IdempotencyKey>,
    @InjectRepository(Wallet)
    private readonly walletRepo: Repository<Wallet>,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {
    this.stripe = new Stripe(config.get<string>('STRIPE_SECRET_KEY'), {
      apiVersion: '2023-10-16',
    });
  }

  /**
   * AUTHORIZE a payment (hold funds without capturing).
   * Idempotent: same idempotency key returns same result.
   *
   * Auth/Capture pattern:
   * 1. Authorize before ride → funds held
   * 2. Capture after ride completion → actual charge
   * This prevents charging wrong amounts or failed rides.
   */
  async authorizePayment(
    userId: string,
    dto: AuthorizePaymentDto,
  ): Promise<PaymentTransaction> {
    // --- Idempotency check ---
    const existingResult = await this.checkIdempotency(dto.idempotencyKey, userId);
    if (existingResult) {
      this.logger.debug(`Idempotency hit for key: ${dto.idempotencyKey}`);
      return existingResult as PaymentTransaction;
    }

    // --- Validate payment method belongs to user ---
    const paymentMethod = await this.paymentMethodRepo.findOne({
      where: { id: dto.paymentMethodId, userId, isActive: true },
    });
    if (!paymentMethod) throw new BadRequestException('Invalid payment method');

    // --- Handle wallet payment ---
    if (paymentMethod.type === 'wallet') {
      return this.authorizeWalletPayment(userId, dto);
    }

    // --- Handle Stripe card payment ---
    return this.authorizeStripePayment(userId, dto, paymentMethod);
  }

  private async authorizeStripePayment(
    userId: string,
    dto: AuthorizePaymentDto,
    paymentMethod: PaymentMethod,
  ): Promise<PaymentTransaction> {
    return this.dataSource.transaction(async (em) => {
      // Create pending transaction record first (optimistic)
      const transaction = em.create(PaymentTransaction, {
        userId,
        rideId: dto.rideId,
        type: TransactionType.RIDE_CHARGE,
        status: PaymentStatus.PENDING,
        amount: dto.amount,
        currency: dto.currency,
        paymentMethodId: dto.paymentMethodId,
        provider: 'stripe',
        metadata: { idempotencyKey: dto.idempotencyKey },
      });
      await em.save(transaction);

      try {
        // Create Stripe PaymentIntent with capture_method: manual (hold)
        const paymentIntent = await this.stripe.paymentIntents.create(
          {
            amount: Math.round(dto.amount * 100), // Stripe uses cents
            currency: dto.currency.toLowerCase(),
            payment_method: paymentMethod.providerToken,
            capture_method: 'manual', // KEY: authorize without capture
            confirm: true,
            metadata: {
              transactionId: transaction.id,
              rideId: dto.rideId,
              userId,
            },
          },
          { idempotencyKey: dto.idempotencyKey },
        );

        // Update transaction with authorization details
        transaction.status = PaymentStatus.AUTHORIZED;
        transaction.authorizationId = paymentIntent.id;
        transaction.authorizedAt = new Date();
        transaction.providerTransactionId = paymentIntent.id;
        transaction.providerResponse = paymentIntent as unknown as Record<string, unknown>;
        await em.save(transaction);

        // Save idempotency record
        await this.saveIdempotencyKey(em, dto.idempotencyKey, userId, transaction.id);

        return transaction;
      } catch (error) {
        // Rollback transaction record on failure
        transaction.status = PaymentStatus.FAILED;
        transaction.failureReason = error.message;
        await em.save(transaction);

        this.logger.error(`Stripe authorization failed: ${error.message}`, error.stack);
        throw new BadRequestException(`Payment authorization failed: ${error.message}`);
      }
    });
  }

  private async authorizeWalletPayment(
    userId: string,
    dto: AuthorizePaymentDto,
  ): Promise<PaymentTransaction> {
    return this.dataSource.transaction(async (em) => {
      const wallet = await em.findOne(Wallet, {
        where: { userId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!wallet) throw new BadRequestException('Wallet not found');

      const availableBalance = wallet.balance - wallet.maxNegativeBalance;
      if (availableBalance < dto.amount) {
        throw new BadRequestException(
          `Insufficient wallet balance. Available: ${availableBalance} ${dto.currency}`,
        );
      }

      // Reserve funds (deduct from wallet)
      wallet.balance -= dto.amount;
      await em.save(wallet);

      const transaction = em.create(PaymentTransaction, {
        userId,
        rideId: dto.rideId,
        type: TransactionType.RIDE_CHARGE,
        status: PaymentStatus.AUTHORIZED,
        amount: dto.amount,
        currency: dto.currency,
        paymentMethodId: dto.paymentMethodId,
        provider: 'wallet',
        authorizationId: `wallet-${Date.now()}`,
        authorizedAt: new Date(),
        metadata: { walletReserved: true },
      });
      await em.save(transaction);

      await this.saveIdempotencyKey(em, dto.idempotencyKey, userId, transaction.id);
      return transaction;
    });
  }

  /**
   * CAPTURE an authorized payment.
   * Called after ride completion with the actual amount.
   * If actual amount < authorized amount, Stripe auto-releases the difference.
   */
  async capturePayment(
    transactionId: string,
    dto: CapturePaymentDto,
  ): Promise<PaymentTransaction> {
    return this.dataSource.transaction(async (em) => {
      const transaction = await em.findOne(PaymentTransaction, {
        where: { id: transactionId, status: PaymentStatus.AUTHORIZED },
        lock: { mode: 'pessimistic_write' },
      });

      if (!transaction) throw new BadRequestException('Transaction not found or not authorized');

      // Validate capture amount ≤ authorized amount
      if (dto.amount > transaction.amount) {
        throw new BadRequestException('Capture amount cannot exceed authorized amount');
      }

      if (transaction.provider === 'stripe') {
        try {
          const captured = await this.stripe.paymentIntents.capture(
            transaction.authorizationId,
            { amount_to_capture: Math.round(dto.amount * 100) },
          );

          transaction.status = PaymentStatus.CAPTURED;
          transaction.captureId = captured.id;
          transaction.capturedAt = new Date();
          transaction.capturedAmount = dto.amount;
          await em.save(transaction);
        } catch (error) {
          transaction.status = PaymentStatus.FAILED;
          transaction.failureReason = error.message;
          await em.save(transaction);
          throw new InternalServerErrorException(`Capture failed: ${error.message}`);
        }
      } else if (transaction.provider === 'wallet') {
        // Wallet: refund difference if actual < authorized
        const difference = transaction.amount - dto.amount;
        if (difference > 0) {
          const wallet = await em.findOne(Wallet, {
            where: { userId: transaction.userId },
            lock: { mode: 'pessimistic_write' },
          });
          wallet.balance += difference;
          await em.save(wallet);
        }

        transaction.status = PaymentStatus.CAPTURED;
        transaction.capturedAmount = dto.amount;
        transaction.capturedAt = new Date();
        await em.save(transaction);
      }

      return transaction;
    });
  }

  /**
   * Cancel/void an authorization (before capture).
   * Used when ride is cancelled.
   */
  async cancelAuthorization(transactionId: string): Promise<void> {
    return this.dataSource.transaction(async (em) => {
      const transaction = await em.findOne(PaymentTransaction, {
        where: { id: transactionId, status: PaymentStatus.AUTHORIZED },
        lock: { mode: 'pessimistic_write' },
      });

      if (!transaction) return;

      if (transaction.provider === 'stripe') {
        await this.stripe.paymentIntents.cancel(transaction.authorizationId);
      } else if (transaction.provider === 'wallet') {
        // Refund reserved funds to wallet
        const wallet = await em.findOne(Wallet, {
          where: { userId: transaction.userId },
          lock: { mode: 'pessimistic_write' },
        });
        wallet.balance += transaction.amount;
        await em.save(wallet);
      }

      transaction.status = PaymentStatus.CANCELLED;
      await em.save(transaction);
    });
  }

  async issueRefund(transactionId: string, amount: number, reason: string): Promise<void> {
    return this.dataSource.transaction(async (em) => {
      const transaction = await em.findOne(PaymentTransaction, {
        where: { id: transactionId, status: PaymentStatus.CAPTURED },
        lock: { mode: 'pessimistic_write' },
      });

      if (!transaction) throw new BadRequestException('Transaction not found or not captured');

      if (transaction.provider === 'stripe') {
        await this.stripe.refunds.create({
          payment_intent: transaction.authorizationId,
          amount: Math.round(amount * 100),
          reason: 'requested_by_customer',
          metadata: { reason, originalTransactionId: transactionId },
        });
      } else if (transaction.provider === 'wallet') {
        const wallet = await em.findOne(Wallet, {
          where: { userId: transaction.userId },
          lock: { mode: 'pessimistic_write' },
        });
        wallet.balance += amount;
        await em.save(wallet);
      }

      const refundAmount = (transaction.capturedAmount ?? transaction.amount) - amount;
      transaction.status = refundAmount > 0 ? PaymentStatus.PARTIALLY_REFUNDED : PaymentStatus.REFUNDED;
      await em.save(transaction);
    });
  }

  // ---- Idempotency helpers ----

  private async checkIdempotency(key: string, userId: string): Promise<PaymentTransaction | null> {
    const record = await this.idempotencyRepo.findOne({
      where: { key, userId },
    });
    if (!record) return null;

    return this.transactionRepo.findOne({ where: { id: record.transactionId } });
  }

  private async saveIdempotencyKey(
    em: any,
    key: string,
    userId: string,
    transactionId: string,
  ): Promise<void> {
    await em.save(IdempotencyKey, {
      key,
      userId,
      transactionId,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24h
    });
  }

  async handleStripeWebhook(body: Buffer, signature: string): Promise<void> {
    let event: Stripe.Event;

    try {
      event = this.stripe.webhooks.constructEvent(
        body,
        signature,
        this.config.get<string>('STRIPE_WEBHOOK_SECRET'),
      );
    } catch (err) {
      throw new BadRequestException(`Webhook signature verification failed: ${err.message}`);
    }

    switch (event.type) {
      case 'payment_intent.payment_failed':
        await this.handlePaymentFailed(event.data.object as Stripe.PaymentIntent);
        break;
      case 'payment_intent.canceled':
        await this.handlePaymentCanceled(event.data.object as Stripe.PaymentIntent);
        break;
      default:
        this.logger.debug(`Unhandled Stripe event: ${event.type}`);
    }
  }

  private async handlePaymentFailed(paymentIntent: Stripe.PaymentIntent): Promise<void> {
    await this.transactionRepo.update(
      { authorizationId: paymentIntent.id },
      {
        status: PaymentStatus.FAILED,
        failureReason: paymentIntent.last_payment_error?.message ?? 'Payment failed',
      },
    );
  }

  private async handlePaymentCanceled(paymentIntent: Stripe.PaymentIntent): Promise<void> {
    await this.transactionRepo.update(
      { authorizationId: paymentIntent.id },
      { status: PaymentStatus.CANCELLED },
    );
  }
}
