# 🚗 Ryvo — Intelligent Mobility Platform

> Plataforma de movilidad inteligente para transporte de personas y paquetes.
> Diseñada para múltiples países, con revenue management avanzado y seguridad de nivel enterprise.

[![CI](https://github.com/harmideros1/ryvo/actions/workflows/ci.yml/badge.svg)](https://github.com/harmideros1/ryvo/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## Tabla de Contenidos

- [Arquitectura](#arquitectura)
- [Estructura del Proyecto](#estructura-del-proyecto)
- [Tech Stack](#tech-stack)
- [Características](#características)
- [Inicio Rápido](#inicio-rápido)
- [Variables de Entorno](#variables-de-entorno)
- [Documentación API](#documentación-api)
- [Seguridad](#seguridad)

---

## Arquitectura

```
┌─────────────────────────────────────────────────────────────┐
│                    RYVO PLATFORM                            │
├────────────────┬────────────────┬───────────────────────────┤
│   Mobile App   │ Admin Dashboard│        Backend API        │
│ React Native   │  React + Vite  │    NestJS + TypeScript    │
│ iOS / Android  │   PORT 5173    │         PORT 3000         │
└────────┬───────┴────────┬───────┴───────────┬───────────────┘
         │                │                    │
         └────────────────┼────────────────────┘
                          │ HTTPS + WebSocket (Socket.io)
                    ┌─────▼──────┐
                    │   NGINX    │
                    │(Reverse P.)│
                    └─────┬──────┘
              ┌───────────┼───────────┐
         ┌────▼───┐  ┌────▼────┐ ┌───▼────┐
         │Postgres│  │  Redis  │ │  OSRM  │
         │PostGIS │  │ Pub/Sub │ │Routing │
         │TimescDB│  │ H3 Cache│ │(FREE)  │
         └────────┘  └─────────┘ └────────┘
```

### Flujo de un Viaje

```
Pasajero              Sistema (Bull Queue + H3)           Conductores
────────              ─────────────────────────           ──────────
Solicitar ──────────→ Calcular tarifa (OSRM)
                      Autorizar pago (Stripe)
                      H3 hex del pickup
                      Round 0: k-ring 0 ──────────────→ Top-3 más cercanos (12s)
                      Round 1: k-ring 1 ──────────────→ Nuevos drivers
                      ...
← Driver asignado ←── Driver acepta (lock pesimista)
← Tracking GPS ←───── Updates cada 5s ←─────────────── GPS update (anti-fake)
Viaje termina ────────→ Capturar pago (Stripe)
                        Cobrar comisión → Wallet driver
← Calificar viaje
```

---

## Estructura del Proyecto

```
ryvo/
├── packages/
│   ├── backend/                # NestJS API (Puerto 3000)
│   │   ├── src/modules/
│   │   │   ├── auth/           # JWT, OTP, refresh tokens
│   │   │   ├── users/          # Perfiles
│   │   │   ├── drivers/        # Conductores
│   │   │   ├── rides/          # Viajes
│   │   │   ├── matching/       # Algoritmo H3 matching
│   │   │   ├── tracking/       # GPS + anti-fake detection
│   │   │   ├── payments/       # Stripe auth/capture + idempotencia
│   │   │   ├── wallet/         # Billetera con negativo configurable
│   │   │   ├── pricing/        # Tarifas + surge logarítmico
│   │   │   ├── commission/     # Comisiones granulares
│   │   │   ├── delivery/       # Paquetería multi-parada
│   │   │   ├── validation/     # KYC: facial, background checks
│   │   │   ├── forms/          # Formularios dinámicos por país
│   │   │   ├── heatmaps/       # Mapas de calor
│   │   │   ├── notifications/  # Push, Email, SMS
│   │   │   ├── admin/          # Dashboard backend
│   │   │   └── chat/           # Mensajería en viaje
│   │   ├── websockets/         # Socket.io Gateway (Redis adapter)
│   │   ├── migrations/         # Migraciones SQL completas
│   │   └── Dockerfile
│   │
│   ├── mobile/                 # React Native + Expo
│   │   └── src/
│   │       ├── screens/{auth,passenger,driver}
│   │       ├── stores/         # Zustand (auth, ride)
│   │       ├── services/       # GPS (anti-fake), WebSocket, API
│   │       └── components/
│   │
│   ├── dashboard/              # React Admin Panel (Puerto 5173)
│   │   └── src/
│   │       ├── pages/
│   │       │   ├── drivers/    # Activación manual de pilotos ⭐
│   │       │   ├── heatmaps/   # Mapas de calor Mapbox + Deck.gl
│   │       │   ├── pricing/    # Configuración tarifas y surge
│   │       │   ├── commission/ # Config comisiones
│   │       │   └── reports/    # Analytics
│   │       └── components/
│   │
│   └── shared/                 # @ryvo/shared — tipos TypeScript compartidos
│       └── src/
│           ├── types/          # User, Driver, Ride, Payment, WebSocket
│           ├── constants/      # H3 resolutions, GPS validation, matching config
│           └── utils/          # Geo utils (Haversine, bearing), H3 utils
│
├── infrastructure/
│   ├── docker/postgres/init.sql   # Extensions: PostGIS + TimescaleDB
│   ├── kubernetes/                 # K8s manifests
│   └── terraform/                  # Infrastructure as Code
│
├── .github/workflows/
│   ├── ci.yml      # Tests + Security scan en cada PR/push
│   └── cd.yml      # Deploy automático staging → producción (approval)
│
├── CLAUDE.md                   # Arquitectura completa para AI assistant
├── docker-compose.yml          # Stack completo producción
├── docker-compose.dev.yml      # Solo infraestructura dev
└── .env.example
```

---

## Tech Stack

| Componente | Tecnología | Versión |
|-----------|-----------|---------|
| **Backend** | NestJS + TypeScript | 10.x + 5.x |
| **Mobile** | React Native + Expo | 0.73 + 50 |
| **Dashboard** | React + Vite | 18.x + 5.x |
| **DB Principal** | PostgreSQL + PostGIS + TimescaleDB | 15 + 3.4 |
| **Cache/Real-time** | Redis | 7.2 |
| **Queue** | Bull (sobre Redis) | 4.x |
| **WebSockets** | Socket.io + Redis Adapter | 4.x |
| **Geoespacial** | H3-js (Uber H3) | 4.x |
| **Routing gratis** | OSRM (self-hosted) | 5.27 |
| **Pagos** | Stripe SDK | 14.x |
| **KYC/Facial** | AWS Rekognition | SDK v3 |
| **Storage** | AWS S3 | SDK v3 |
| **Containers** | Docker + Kubernetes | - |

---

## Características

### Pasajero (registro simple)
- Registro con email o SMS + verificación OTP
- Solicitar viaje de personas o envío de paquetes
- Ver tarifa estimada antes de confirmar
- Tracking en tiempo real del conductor (WebSocket)
- Chat en viaje (cifrado en tránsito)
- SOS / Compartir viaje
- Calificar conductor

### Conductor (validación completa)
- Formulario dinámico por país (campos según jurisdicción)
- Verificación de identidad (OCR + AWS Rekognition)
- Reconocimiento facial con liveness detection
- Verificación de antecedentes (Onfido/APIs locales)
- Validación de licencia y vehículo
- Dashboard admin para activación manual cuando auto-validación falla
- GPS obligatorio con detección de GPS falso
- Billetera con balance negativo configurable
- Integración Waze/Google Maps para navegación

### Matching Engine (H3 + Expanding Rings)
- Uber H3 hexagonal grid para indexación eficiente
- Expansión gradual: round 0 (más cercano) → round 5 (más lejano)
- Top-3 conductores por round (12s para aceptar)
- Race condition imposible (lock pesimista en DB)
- 2 minutos máximo de búsqueda

### Pricing & Revenue Management
- Ultra-granular: H3 Zone > Ciudad > País
- Surge pricing logarítmico (curva suave, no escalones)
- Revenue Management Rules: horarios, eventos especiales
- Comisión configurable: porcentaje + fijo + mín/máx
- Multi-moneda nativa

### Seguridad
- GPS anti-fake: mock detection + teleport + speed validation
- Pagos: Auth/Capture (no cobrar hasta completar)
- Idempotencia: doble cobro estructuralmente imposible
- JWT refresh rotation single-use
- Rate limiting granular por endpoint
- Locks pesimistas en wallet y aceptación de viaje

---

## Inicio Rápido

### Prerrequisitos
- Node.js >= 20
- Docker + Docker Compose

### Setup

```bash
# 1. Clonar
git clone https://github.com/harmideros1/ryvo.git
cd ryvo

# 2. Variables de entorno
cp .env.example .env
# Editar .env con credenciales reales

# 3. Levantar infraestructura
npm run docker:up

# 4. Instalar deps y migrar DB
npm install
npm run db:migrate

# 5. Arrancar (en terminales separadas)
npm run dev:backend    # API → http://localhost:3000
npm run dev:dashboard  # Dashboard → http://localhost:5173
```

### URLs de Desarrollo

| Servicio | URL |
|---------|-----|
| API + Swagger | http://localhost:3000/api/docs |
| Admin Dashboard | http://localhost:5173 |
| MailHog | http://localhost:8025 |
| Redis Commander | http://localhost:8081 |

---

## Variables de Entorno

Ver `.env.example` para lista completa. Variables críticas:

```env
JWT_SECRET=<mínimo 64 chars aleatorios>
STRIPE_SECRET_KEY=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
GOOGLE_MAPS_API_KEY=...
```

---

## Seguridad

Reportar vulnerabilidades: security@ryvo.app

---

*Ryvo — Moviendo el mundo de forma inteligente* 🌍
