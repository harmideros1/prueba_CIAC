# CLAUDE.md — Ryvo Platform Architecture Knowledge Base

> Este archivo es la fuente de verdad arquitectónica del proyecto Ryvo para el AI assistant (Claude Code).
> Actualizar siempre que haya decisiones importantes de arquitectura o cambios significativos.

---

## 1. Nombre & Propósito

**Ryvo** — Plataforma de movilidad inteligente para transporte de personas y paquetes.
Inspirada en Uber/Lyft/DiDi pero con énfasis en:
- Optimización de costos operativos tech
- Soporte multi-país con validación dinámica de conductores
- Revenue management avanzado
- Seguridad anti-fraude integrada en el core

---

## 2. Estructura del Monorepo

```
ryvo/                          ← Este repositorio (antes prueba_CIAC)
├── packages/
│   ├── backend/               ← NestJS API (TypeScript) — PORT 3000
│   ├── mobile/                ← React Native + Expo (iOS + Android)
│   ├── dashboard/             ← React + Vite (Admin Panel) — PORT 5173
│   └── shared/                ← @ryvo/shared: tipos TS, constantes, utilidades
├── infrastructure/
│   ├── docker/
│   ├── kubernetes/
│   └── terraform/
├── docs/
├── .github/workflows/         ← CI/CD (GitHub Actions)
└── docker-compose.yml
```

**Futuros repos independientes a crear en GitHub (cuando se escale):**
- `ryvo-backend`
- `ryvo-mobile`
- `ryvo-dashboard`
- `ryvo-infra`

---

## 3. Tech Stack

| Capa | Tecnología | Razón |
|------|-----------|-------|
| Backend API | NestJS + TypeScript | Modular, DI, decoradores, WebSockets built-in |
| Mobile | React Native + Expo | Cross-platform, código compartido iOS/Android |
| Admin Dashboard | React + Vite + TypeScript | SPA rápida, HMR |
| Base de datos principal | PostgreSQL 15 + PostGIS | Soporte geoespacial nativo, transacciones ACID |
| Base de datos tiempo real | Redis 7 | Cache, Pub/Sub, driver location store |
| Cola de trabajos | Bull (sobre Redis) | Job queues confiables, reintentos, delay |
| WebSockets | Socket.io + Redis Adapter | Escalado horizontal, rooms, namespaces |
| Geoespacial | H3-js (Uber H3) | Indexación hexagonal para matching |
| Routing server-side | OSRM (self-hosted) | Gratuito, rápido para cálculo de rutas |
| Mapas client-side | Google Maps SDK | Mejor experiencia, Waze integration |
| Pagos | Stripe (primario) + locales | Auth/Capture pattern para evitar cargos incorrectos |
| KYC/Facial | AWS Rekognition | Comparación facial, liveness detection |
| Storage docs | AWS S3 | Documentos KYC, fotos de perfil |
| Email | SendGrid/Nodemailer | Notificaciones, OTP |
| SMS | Twilio | Verificación OTP, alertas |
| Monitoreo | Sentry + Winston | Error tracking + logging estructurado |
| CI/CD | GitHub Actions | Tests, build, deploy automatizado |
| Contenedores | Docker + Kubernetes | Escalado, orquestación |

---

## 4. Decisiones Arquitectónicas Clave (ADRs)

### ADR-001: Monolito Modular → Microservicios (gradual)
- **Decisión**: Empezar con monolito modular NestJS (módulos bien separados)
- **Razón**: Velocidad de desarrollo inicial, menor overhead operativo
- **Migración**: Cuando un módulo necesite escalar independientemente → extraer a microservicio
- **Candidatos a extraer primero**: `tracking`, `matching`, `payments`

### ADR-002: Auth/Capture para Pagos (Idempotencia)
- **Decisión**: Nunca cobrar directamente. Siempre `authorize` → `capture` post-viaje
- **Razón**: Evitar cobros incorrectos si viaje falla. Si monto final < autorizado, Stripe libera diferencia
- **Idempotencia**: Cada operación de pago lleva `idempotencyKey` para evitar doble cobro
- **Tabla**: `idempotency_keys` guarda key + transactionId por 24h

### ADR-003: H3 Hexagonal Grid para Matching
- **Decisión**: Usar H3-js para indexar ubicaciones de conductores
- **Razón**: Más eficiente que radius queries. Expansión por rings controlada.
- **Resoluciones usadas**:
  - R13 (~43m²): ubicación precisa del driver
  - R12 (~300m²): primera búsqueda (ring 0-1)
  - R10 (~15km²): búsqueda expandida (ring 3+)
  - R9 (~0.1km²): zonas de surge pricing
- **Storage**: Redis `driver:hex:{h3Index}` → array de drivers en ese hex

### ADR-004: Gradual Driver Invitation (expanding rings)
- **Decisión**: Invitar conductores por rounds con expansión k-ring
- **Config** (`MATCHING_CONFIG`):
  - `INVITATION_TIMEOUT_MS: 12000` — 12s para aceptar
  - `MAX_EXPANSION_ROUNDS: 6`
  - `H3_RINGS_PER_ROUND: [0, 1, 2, 3, 5, 8]`
  - `MAX_DRIVERS_PER_INVITE: 3` — top 3 más cercanos por round
- **Bull Queue**: `ride-matching` queue con jobs `search-round`, `search-timeout`, `check-acceptance`

### ADR-005: Pricing con Granularidad Máxima
- **Decisión**: Config de precios prioriza H3 Zone > City > Country
- **Tabla**: `service_region_config` con columns: `h3_zone`, `city_slug`, `country_code`
- **Query**: Single query con `ORDER BY CASE WHEN h3_zone IS NOT NULL THEN 1...`
- **Sin N+1**: Una sola query trae la config más específica

### ADR-006: GPS Anti-Fake Detection (Multi-layer)
- **Capa 1**: `isMocked` flag enviado por la app (Android detecta mock providers)
- **Capa 2**: `provider` string — detectar patrones conocidos de apps spoofing
- **Capa 3**: Validación de velocidad (max 250 km/h entre puntos)
- **Capa 4**: Detección de teleport (>5km en <10s)
- **Capa 5**: Análisis comportamental (job background cada hora)
- **Acción**: Flag en DB + notificación admin. Reincidir → suspensión automática.

### ADR-007: Wallet con Balance Negativo Configurable
- **Decisión**: Conductores pueden tener balance negativo hasta `maxNegativeBalance`
- **Config**: Por `service_region_config` o `commission_config`
- **Default**: -50 USD equivalente en moneda local
- **Alerts**: Email cuando balance < 0. Auto-debit si no se repone en 7 días.

### ADR-008: WebSocket con Redis Adapter (Horizontal Scaling)
- **Decisión**: Socket.io + `@socket.io/redis-adapter`
- **Razón**: Múltiples instancias del backend pueden emitir a cualquier cliente
- **Rooms strategy**:
  - `user:{userId}` — room personal (notificaciones, invitaciones)
  - `ride:{rideId}` — room del viaje activo (tracking, chat)
  - `role:{role}` — room por rol (admin panel)
- **Fallback**: polling habilitado para dispositivos de baja gama

### ADR-009: Surge Pricing con Revenue Management
- **Cálculo**: Logarítmico (no lineal) → `1 + ln(demandRatio/threshold) * 0.5`
- **Fuentes**: Revenue Management Rules (scheduled) > Real-time demand
- **Cache**: Redis TTL 60s por H3 zone
- **Cron**: Actualización de surge zones cada minuto
- **Límite**: `maxSurgeMultiplier` configurable por `service_region_config`

---

## 5. Seguridad (Self-Pentesting Checklist)

### Auth
- [x] JWT con expiración corta (15min) + refresh tokens (30 días)
- [x] Refresh tokens: single-use (rotación en cada uso), revocables
- [x] Rate limiting en endpoints críticos (login: 10/min, register: 5/min)
- [x] OTP con intentos máximos (5) y expiración (10min)
- [x] Bcrypt para passwords (cost factor 12)

### API Security
- [x] Helmet (headers HTTP seguros)
- [x] CORS configurado con whitelist
- [x] Input validation con class-validator (whitelist: true, forbidNonWhitelisted: true)
- [x] SQL injection: prevenido por TypeORM parameterized queries
- [x] IDOR: siempre validar ownership (userId en queries)
- [ ] TODO: API Gateway con WAF (producción)

### Pagos
- [x] Nunca almacenar datos de tarjeta raw — solo tokens de Stripe
- [x] Idempotency keys para prevenir doble cobro
- [x] Webhook signature verification (Stripe HMAC)
- [x] Auth/Capture pattern (no cobrar hasta completar viaje)
- [x] Transacciones DB con locks pesimistas en operaciones críticas de wallet

### GPS/Fraude
- [x] Multi-layer GPS mock detection
- [x] Teleport detection
- [x] Speed validation
- [x] Behavioral analysis (cron job)
- [x] Eventos de alerta a admin via WebSocket

### Datos
- [x] PII en campos separados (no en logs)
- [x] Documentos KYC en S3 privado (no público)
- [x] HTTPS obligatorio (nginx + SSL)
- [ ] TODO: Encriptación de campos sensibles en DB (pgcrypto)
- [ ] TODO: GDPR data deletion endpoint

---

## 6. Prevención de N+1 Queries

- **Regla**: Usar `createQueryBuilder` con `.leftJoinAndSelect()` en lugar de lazy loading
- **Paginación**: Siempre usar `LIMIT/OFFSET` o cursors. Max 100 registros por request.
- **Evitar**: `find()` sin `select` en tablas grandes
- **Driver location**: Cargado desde Redis (O(1)), no DB
- **Pricing config**: Cargada desde Redis cache (300s TTL), fallback a DB

---

## 7. Transaccionalidad

- **Operaciones atómicas críticas**:
  - `acceptInvitation`: Lock pesimista en `rides` para evitar race condition de múltiples drivers aceptando
  - `authorizePayment`: Transaction DB + Stripe call (con rollback si Stripe falla)
  - `capturePayment`: Lock pesimista en `payment_transactions`
  - `walletDebit`: Lock pesimista en `wallets`
- **Patrón**: `dataSource.transaction(async (em) => { ... })`
- **Outbox Pattern**: TODO para eventos críticos de dominio (evitar pérdida de eventos)

---

## 8. Variables de Entorno Críticas

Ver `.env.example` en la raíz. Las más críticas:
- `JWT_SECRET` — mínimo 64 caracteres, random
- `STRIPE_SECRET_KEY` — producción: sk_live_...
- `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` — IAM con permisos mínimos (S3 + Rekognition)
- `STRIPE_WEBHOOK_SECRET` — verificar en webhook handler

---

## 9. Comandos Frecuentes

```bash
# Levantar infraestructura dev (Postgres + Redis)
npm run docker:up

# Backend dev (hot reload)
npm run dev:backend

# Dashboard dev
npm run dev:dashboard

# Correr migraciones
npm run db:migrate

# Seed data de prueba
npm run db:seed

# Tests backend
npm run test:backend

# Tests con coverage
npm run test:backend -- --coverage

# Build completo
npm run build
```

---

## 10. Módulos del Backend (packages/backend/src/modules/)

| Módulo | Responsabilidad |
|--------|----------------|
| `auth` | JWT, registro, login, OTP, refresh tokens |
| `users` | CRUD usuarios, perfil, ratings |
| `drivers` | Perfil conductor, estado online/offline |
| `rides` | CRUD viajes, estados, calificaciones |
| `matching` | Algoritmo de matching H3 + expanding rings |
| `tracking` | GPS updates, anti-fake, H3 cache, broadcasts |
| `payments` | Stripe auth/capture, webhooks, idempotencia |
| `wallet` | Balance conductor, transacciones, negativos |
| `pricing` | Tarifas, surge pricing, revenue management |
| `commission` | Cálculo y cobro de comisión por viaje |
| `notifications` | Push (FCM), email (SendGrid), SMS (Twilio) |
| `delivery` | Paquetería, multi-paradas, optimización de ruta |
| `validation` | KYC: facial recognition, background checks, licencias |
| `forms` | Formularios dinámicos por país para onboarding |
| `heatmaps` | Agregación H3 para mapas de calor |
| `admin` | Dashboard backend: activaciones manuales, reportes |
| `service-types` | Tipos de servicio y habilitación por ciudad/país |
| `vehicles` | Tipos de vehículo asociados a service types |
| `countries` | Config por país: moneda, documentos requeridos, APIs |
| `chat` | Mensajes en-viaje driver↔passenger |

---

## 11. WebSocket Events (packages/shared/src/types/websocket.types.ts)

Ver `WS_EVENTS` constant para lista completa. Principales:
- `driver:location:update` — driver → server (cada 5-10s)
- `ride:invitation` — server → driver (nuevo viaje disponible)
- `ride:invitation:accepted/rejected` — driver → server
- `ride:driver:assigned` — server → passenger (driver asignado)
- `tracking:update` — server → ride room (posición del driver)
- `chat:message` — bidireccional en ride room
- `safety:sos` — cliente → server + admin
- `safety:gps_mock_detected` — server → admin
- `surge:update` — server → all (broadcast)

---

## 12. Proceso de Validación de Conductores

```
1. PERSONAL_INFO       → Datos básicos, correo/teléfono
2. IDENTITY_DOCUMENT   → Cédula/Pasaporte (OCR + AWS Rekognition)
3. FACIAL_RECOGNITION  → Selfie vs. foto del documento
4. BACKGROUND_CHECK    → API tercero (Onfido/local) — puede requerir espera
5. DRIVER_LICENSE      → Número de licencia, consulta API gobierno
6. VEHICLE_INFO        → Marca, modelo, año, placa
7. VEHICLE_DOCUMENT    → Tarjeta de propiedad, SOAT/seguro
8. BANK_INFO           → Cuenta para pagos (validación cuenta activa)
9. MANUAL_REVIEW       → Si algún paso falla auto → revisión manual
10. COMPLETED          → Habilitado para recibir viajes
```

Dashboard Admin permite activar/desactivar en cualquier etapa (campo `validationStatus`).

---

## 13. Roadmap Técnico

### Fase 1 - MVP (completada en scaffold)
- [x] Auth completo (registro, OTP, login, refresh)
- [x] Matching engine con H3
- [x] GPS tracking + anti-fake
- [x] Pagos Stripe (auth/capture)
- [x] WebSocket gateway
- [x] Pricing + surge
- [x] Wallet con negativo configurable

### Fase 2 - Producción Básica
- [ ] Mobile app (React Native) — pantallas completas
- [ ] Admin dashboard — React Vite
- [ ] KYC flows completos (Rekognition + Onfido)
- [ ] Notificaciones push (FCM + APNS)
- [ ] Delivery con optimización de ruta (OSRM Vroom)
- [ ] Heatmaps con TimescaleDB
- [ ] Formularios dinámicos por país

### Fase 3 - Escala
- [ ] Extracción de microservicios (tracking, matching)
- [ ] Kubernetes con HPA
- [ ] ML fraude detection
- [ ] Analytics con ClickHouse
- [ ] Multi-región (AWS multi-AZ)

---

## 14. Patrones de Código a Seguir

```typescript
// ✅ BIEN: Siempre validar ownership en queries
async getRide(rideId: string, userId: string) {
  return this.rideRepo.findOne({ where: { id: rideId, passengerId: userId } });
  // o driverId: userId dependiendo del contexto
}

// ❌ MAL: Sin validación de ownership (IDOR vulnerability)
async getRide(rideId: string) {
  return this.rideRepo.findOne({ where: { id: rideId } });
}

// ✅ BIEN: Transacción con lock para operaciones críticas
await dataSource.transaction(async (em) => {
  const wallet = await em.findOne(Wallet, {
    where: { userId },
    lock: { mode: 'pessimistic_write' },
  });
  // modificar wallet...
  await em.save(wallet);
});

// ✅ BIEN: Query builder sin N+1
const rides = await rideRepo
  .createQueryBuilder('ride')
  .leftJoinAndSelect('ride.driver', 'driver')
  .leftJoinAndSelect('ride.passenger', 'passenger')
  .where('ride.id IN (:...ids)', { ids })
  .getMany();
```
