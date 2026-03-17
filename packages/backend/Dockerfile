# ============================================================
# Ryvo Backend — Multi-stage Dockerfile
# ============================================================

# --- Stage 1: Dependencies ---
FROM node:20-alpine AS deps
WORKDIR /app

COPY package*.json ./
COPY packages/shared/package*.json ./packages/shared/
COPY packages/backend/package*.json ./packages/backend/

RUN npm ci --workspace=packages/shared --workspace=packages/backend

# --- Stage 2: Build ---
FROM node:20-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=deps /app/packages/backend/node_modules ./packages/backend/node_modules

COPY packages/shared ./packages/shared
COPY packages/backend ./packages/backend

# Build shared first
RUN npm run build --workspace=packages/shared
# Build backend
RUN npm run build --workspace=packages/backend

# --- Stage 3: Production ---
FROM node:20-alpine AS production
WORKDIR /app

ENV NODE_ENV=production

# Security: Run as non-root user
RUN addgroup -S ryvo && adduser -S ryvo -G ryvo

# Install production dependencies only
COPY package*.json ./
COPY packages/backend/package*.json ./packages/backend/
RUN npm ci --workspace=packages/backend --omit=dev && \
    npm cache clean --force

# Copy built artifacts
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/backend/dist ./packages/backend/dist
COPY --from=builder /app/packages/backend/migrations ./packages/backend/migrations

# Change ownership
RUN chown -R ryvo:ryvo /app
USER ryvo

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1

CMD ["node", "packages/backend/dist/main.js"]
