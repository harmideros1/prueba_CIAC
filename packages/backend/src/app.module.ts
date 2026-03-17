import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { BullModule } from '@nestjs/bull';
import { CacheModule } from '@nestjs/cache-manager';
import { ScheduleModule } from '@nestjs/schedule';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { redisStore } from 'cache-manager-redis-yet';

// Feature Modules
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { DriversModule } from './modules/drivers/drivers.module';
import { RidesModule } from './modules/rides/rides.module';
import { MatchingModule } from './modules/matching/matching.module';
import { TrackingModule } from './modules/tracking/tracking.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { WalletModule } from './modules/wallet/wallet.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { CommissionModule } from './modules/commission/commission.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { ValidationModule } from './modules/validation/validation.module';
import { FormsModule } from './modules/forms/forms.module';
import { HeatmapsModule } from './modules/heatmaps/heatmaps.module';
import { AdminModule } from './modules/admin/admin.module';
import { ServiceTypesModule } from './modules/service-types/service-types.module';
import { VehiclesModule } from './modules/vehicles/vehicles.module';
import { CountriesModule } from './modules/countries/countries.module';
import { ChatModule } from './modules/chat/chat.module';

// WebSocket Gateway
import { RyvoGateway } from './websockets/ryvo.gateway';

// Health check
import { HealthController } from './common/health/health.controller';

@Module({
  imports: [
    // ---- Config ----
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),

    // ---- Database ----
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get('DB_HOST', 'localhost'),
        port: config.get<number>('DB_PORT', 5432),
        username: config.get('DB_USER', 'ryvo'),
        password: config.get('DB_PASSWORD', 'ryvo_password'),
        database: config.get('DB_NAME', 'ryvo_db'),
        ssl: config.get<boolean>('DB_SSL', false)
          ? { rejectUnauthorized: false }
          : false,
        autoLoadEntities: true,
        synchronize: false, // Always use migrations in production
        logging: config.get('NODE_ENV') === 'development',
        extra: {
          max: config.get<number>('DB_POOL_MAX', 20),
          min: config.get<number>('DB_POOL_MIN', 2),
        },
      }),
      inject: [ConfigService],
    }),

    // ---- Redis Cache ----
    CacheModule.registerAsync({
      isGlobal: true,
      imports: [ConfigModule],
      useFactory: async (config: ConfigService) => ({
        store: redisStore,
        url: `redis://${config.get('REDIS_HOST', 'localhost')}:${config.get('REDIS_PORT', 6379)}`,
        ttl: 300,
      }),
      inject: [ConfigService],
    }),

    // ---- Bull Job Queues ----
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        redis: {
          host: config.get('REDIS_HOST', 'localhost'),
          port: config.get<number>('REDIS_PORT', 6379),
        },
      }),
      inject: [ConfigService],
    }),

    // ---- Rate Limiting ----
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => [
        {
          ttl: config.get<number>('THROTTLE_TTL', 60),
          limit: config.get<number>('THROTTLE_LIMIT', 100),
        },
      ],
      inject: [ConfigService],
    }),

    // ---- Scheduling & Events ----
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),

    // ---- Feature Modules ----
    AuthModule,
    UsersModule,
    DriversModule,
    RidesModule,
    MatchingModule,
    TrackingModule,
    PaymentsModule,
    WalletModule,
    PricingModule,
    CommissionModule,
    NotificationsModule,
    DeliveryModule,
    ValidationModule,
    FormsModule,
    HeatmapsModule,
    AdminModule,
    ServiceTypesModule,
    VehiclesModule,
    CountriesModule,
    ChatModule,
  ],
  controllers: [HealthController],
  providers: [RyvoGateway],
})
export class AppModule {}
