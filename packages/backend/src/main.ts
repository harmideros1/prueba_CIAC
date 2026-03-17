import { NestFactory } from '@nestjs/core';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { NestExpressApplication } from '@nestjs/platform-express';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'ioredis';
import compression from 'compression';
import helmet from 'helmet';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { WinstonLogger } from './common/logger/winston.logger';

async function bootstrap() {
  const logger = new WinstonLogger();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger,
  });

  const config = app.get(ConfigService);
  const port = config.get<number>('APP_PORT', 3000);
  const nodeEnv = config.get<string>('NODE_ENV', 'development');

  // ---- Security ----
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));
  app.use(compression());
  app.enableCors({
    origin: config.get<string>('FRONTEND_URL', 'http://localhost:5173'),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  // ---- Versioning ----
  app.enableVersioning({ type: VersioningType.URI });
  app.setGlobalPrefix('api');

  // ---- Validation ----
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // ---- WebSocket with Redis Adapter (horizontal scaling) ----
  const redisHost = config.get<string>('REDIS_HOST', 'localhost');
  const redisPort = config.get<number>('REDIS_PORT', 6379);
  const redisPubClient = createClient({ host: redisHost, port: redisPort });
  const redisSubClient = redisPubClient.duplicate();

  await Promise.all([redisPubClient.connect(), redisSubClient.connect()]);

  const redisAdapter = createAdapter(redisPubClient, redisSubClient);
  app.useWebSocketAdapter(new IoAdapter(app));
  // Redis adapter is attached via AppModule's WebSocket gateway

  // ---- Swagger API Docs (non-production) ----
  if (nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Ryvo API')
      .setDescription('Ryvo Mobility Platform - API Documentation')
      .setVersion('1.0')
      .addBearerAuth()
      .addTag('auth', 'Authentication & Authorization')
      .addTag('users', 'User management')
      .addTag('drivers', 'Driver management & onboarding')
      .addTag('rides', 'Ride booking & management')
      .addTag('delivery', 'Package delivery')
      .addTag('payments', 'Payment processing')
      .addTag('wallet', 'Driver wallet')
      .addTag('pricing', 'Pricing & surge management')
      .addTag('admin', 'Admin panel operations')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });

    logger.log(`Swagger docs: http://localhost:${port}/api/docs`, 'Bootstrap');
  }

  await app.listen(port);
  logger.log(`🚗 Ryvo API running on port ${port} [${nodeEnv}]`, 'Bootstrap');
}

bootstrap();
