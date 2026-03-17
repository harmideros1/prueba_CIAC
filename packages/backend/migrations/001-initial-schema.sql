-- ============================================================
-- RYVO PLATFORM — Migration 001: Initial Schema
-- ============================================================
-- Run with: npm run db:migrate

BEGIN;

-- ==========================================
-- ENUMS
-- ==========================================

CREATE TYPE user_role AS ENUM ('passenger', 'driver', 'admin', 'super_admin');
CREATE TYPE user_status AS ENUM ('pending', 'active', 'suspended', 'banned', 'deleted');
CREATE TYPE driver_status AS ENUM ('offline', 'online', 'busy', 'on_trip');
CREATE TYPE driver_validation_status AS ENUM ('incomplete', 'pending_review', 'approved', 'rejected', 'suspended');
CREATE TYPE validation_stage AS ENUM ('personal_info', 'identity_document', 'facial_recognition', 'background_check', 'driver_license', 'vehicle_info', 'vehicle_document', 'bank_info', 'manual_review', 'completed');
CREATE TYPE ride_status AS ENUM ('searching', 'driver_assigned', 'driver_arriving', 'driver_arrived', 'in_progress', 'completed', 'cancelled', 'no_driver_found');
CREATE TYPE ride_type AS ENUM ('people', 'package');
CREATE TYPE payment_status AS ENUM ('pending', 'authorized', 'captured', 'failed', 'cancelled', 'refunded', 'partially_refunded');
CREATE TYPE payment_method_type AS ENUM ('card', 'wallet', 'cash', 'pix', 'nequi', 'daviplata', 'oxxo');
CREATE TYPE transaction_type AS ENUM ('ride_charge', 'commission', 'wallet_topup', 'wallet_withdrawal', 'refund', 'adjustment', 'bonus', 'cancellation_fee');
CREATE TYPE document_type AS ENUM ('national_id', 'passport', 'driver_license', 'vehicle_registration', 'vehicle_insurance', 'proof_of_address', 'selfie', 'selfie_with_id');
CREATE TYPE document_status AS ENUM ('pending', 'processing', 'approved', 'rejected', 'expired');
CREATE TYPE invitation_status AS ENUM ('pending', 'accepted', 'rejected', 'expired', 'cancelled');
CREATE TYPE notification_channel AS ENUM ('push', 'email', 'sms', 'in_app');
CREATE TYPE delivery_stop_status AS ENUM ('pending', 'picked_up', 'delivered', 'failed');

-- ==========================================
-- USERS
-- ==========================================

CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email           VARCHAR(255) UNIQUE,
    phone           VARCHAR(30) UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    first_name      VARCHAR(100) NOT NULL,
    last_name       VARCHAR(100) NOT NULL,
    role            user_role NOT NULL DEFAULT 'passenger',
    status          user_status NOT NULL DEFAULT 'pending',
    country_code    CHAR(2) NOT NULL,
    profile_photo_url TEXT,
    email_verified  BOOLEAN NOT NULL DEFAULT FALSE,
    phone_verified  BOOLEAN NOT NULL DEFAULT FALSE,
    rating          NUMERIC(3,2) NOT NULL DEFAULT 5.00,
    total_rides     INTEGER NOT NULL DEFAULT 0,
    total_ratings   INTEGER NOT NULL DEFAULT 0,
    fcm_token       TEXT,
    referral_code   VARCHAR(20) UNIQUE,
    referred_by     UUID REFERENCES users(id),
    last_active_at  TIMESTAMPTZ,
    metadata        JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_email_or_phone CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

CREATE INDEX idx_users_email ON users(email) WHERE email IS NOT NULL;
CREATE INDEX idx_users_phone ON users(phone) WHERE phone IS NOT NULL;
CREATE INDEX idx_users_role_status ON users(role, status);
CREATE INDEX idx_users_country ON users(country_code);

-- ==========================================
-- AUTH
-- ==========================================

CREATE TABLE refresh_tokens (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token       VARCHAR(255) NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    is_revoked  BOOLEAN NOT NULL DEFAULT FALSE,
    user_agent  TEXT,
    ip_address  VARCHAR(45),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_refresh_tokens_token ON refresh_tokens(token);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens(user_id, is_revoked);

CREATE TABLE otp_codes (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code        VARCHAR(10) NOT NULL,
    method      VARCHAR(10) NOT NULL CHECK (method IN ('email', 'sms')),
    expires_at  TIMESTAMPTZ NOT NULL,
    is_used     BOOLEAN NOT NULL DEFAULT FALSE,
    attempts    INTEGER NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_otp_user_method ON otp_codes(user_id, method, is_used);

-- ==========================================
-- DRIVER PROFILES & VALIDATION
-- ==========================================

CREATE TABLE driver_profiles (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id                 UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    validation_status       driver_validation_status NOT NULL DEFAULT 'incomplete',
    current_stage           validation_stage NOT NULL DEFAULT 'personal_info',
    onboarding_country      CHAR(2) NOT NULL,
    status                  driver_status NOT NULL DEFAULT 'offline',
    current_h3_index_13     VARCHAR(15),
    current_h3_index_12     VARCHAR(15),
    current_h3_index_10     VARCHAR(15),
    rating                  NUMERIC(3,2) NOT NULL DEFAULT 5.00,
    total_trips             INTEGER NOT NULL DEFAULT 0,
    total_earnings          NUMERIC(15,2) NOT NULL DEFAULT 0,
    wallet_balance          NUMERIC(12,2) NOT NULL DEFAULT 0,
    negative_balance_limit  NUMERIC(12,2) NOT NULL DEFAULT -50,
    active_service_type_ids UUID[] NOT NULL DEFAULT '{}',
    rejection_reason        TEXT,
    approved_at             TIMESTAMPTZ,
    approved_by             UUID REFERENCES users(id),
    suspended_at            TIMESTAMPTZ,
    suspension_reason       TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_driver_profiles_status ON driver_profiles(status);
CREATE INDEX idx_driver_profiles_h3_12 ON driver_profiles(current_h3_index_12);
CREATE INDEX idx_driver_profiles_validation ON driver_profiles(validation_status);

CREATE TABLE driver_documents (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id       UUID NOT NULL REFERENCES driver_profiles(id) ON DELETE CASCADE,
    type            document_type NOT NULL,
    status          document_status NOT NULL DEFAULT 'pending',
    file_url        TEXT NOT NULL,
    file_name       TEXT,
    file_size_bytes INTEGER,
    extracted_data  JSONB,          -- OCR/AI extracted fields
    expires_at      DATE,
    review_notes    TEXT,
    uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at     TIMESTAMPTZ,
    reviewed_by     UUID REFERENCES users(id)
);

CREATE INDEX idx_driver_docs_driver ON driver_documents(driver_id, type);

CREATE TABLE background_checks (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id       UUID NOT NULL REFERENCES driver_profiles(id) ON DELETE CASCADE,
    provider        VARCHAR(50) NOT NULL,  -- 'onfido', 'jumio', 'local'
    reference_id    VARCHAR(255),          -- Provider's reference ID
    status          VARCHAR(20) NOT NULL CHECK (status IN ('pending', 'clear', 'consider', 'dispute')),
    report_url      TEXT,
    raw_response    JSONB,
    completed_at    TIMESTAMPTZ,
    expires_at      DATE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE facial_verifications (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id               UUID NOT NULL REFERENCES driver_profiles(id) ON DELETE CASCADE,
    selfie_url              TEXT NOT NULL,
    document_url            TEXT NOT NULL,
    similarity_score        NUMERIC(5,4),   -- 0.0 - 1.0
    liveness_score          NUMERIC(5,4),
    passed                  BOOLEAN,
    provider                VARCHAR(50) NOT NULL DEFAULT 'aws_rekognition',
    raw_response            JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- VEHICLES
-- ==========================================

CREATE TABLE service_types (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name            VARCHAR(50) NOT NULL UNIQUE,
    display_name    VARCHAR(100) NOT NULL,
    description     TEXT,
    ride_type       VARCHAR(10) NOT NULL CHECK (ride_type IN ('people', 'package', 'both')),
    icon_url        TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE vehicle_types (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    service_type_id UUID NOT NULL REFERENCES service_types(id),
    name            VARCHAR(50) NOT NULL,
    display_name    VARCHAR(100) NOT NULL,
    description     TEXT,
    max_passengers  INTEGER NOT NULL DEFAULT 4,
    max_weight_kg   NUMERIC(8,2),
    icon_url        TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE vehicles (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_id       UUID NOT NULL REFERENCES driver_profiles(id) ON DELETE CASCADE,
    service_type_id UUID NOT NULL REFERENCES service_types(id),
    vehicle_type_id UUID NOT NULL REFERENCES vehicle_types(id),
    make            VARCHAR(100) NOT NULL,
    model           VARCHAR(100) NOT NULL,
    year            SMALLINT NOT NULL,
    color           VARCHAR(50) NOT NULL,
    plate           VARCHAR(20) NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    verified_at     TIMESTAMPTZ,
    verified_by     UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_vehicles_driver ON vehicles(driver_id);
CREATE INDEX idx_vehicles_plate ON vehicles(plate);

-- ==========================================
-- SERVICE REGION CONFIG (Pricing + Commission)
-- ==========================================

CREATE TABLE service_region_configs (
    id                          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    service_type_id             UUID NOT NULL REFERENCES service_types(id),
    vehicle_type_id             UUID NOT NULL REFERENCES vehicle_types(id),
    country_code                CHAR(2) NOT NULL,
    city_slug                   VARCHAR(100),       -- NULL = country-wide
    h3_zone                     VARCHAR(15),         -- NULL = city-wide (most granular)
    is_enabled                  BOOLEAN NOT NULL DEFAULT TRUE,
    -- Pricing
    currency                    CHAR(3) NOT NULL,
    base_fare                   NUMERIC(10,2) NOT NULL,
    per_km_fare                 NUMERIC(10,4) NOT NULL,
    per_min_fare                NUMERIC(10,4) NOT NULL,
    minimum_fare                NUMERIC(10,2) NOT NULL,
    cancellation_fee            NUMERIC(10,2) NOT NULL DEFAULT 0,
    -- Commission
    commission_percentage       NUMERIC(5,2) NOT NULL,
    commission_fixed            NUMERIC(10,2) NOT NULL DEFAULT 0,
    min_commission              NUMERIC(10,2) NOT NULL DEFAULT 0,
    max_commission              NUMERIC(10,2),
    -- Wallet
    max_negative_balance        NUMERIC(12,2) NOT NULL DEFAULT -50,
    -- Surge
    surge_enabled               BOOLEAN NOT NULL DEFAULT TRUE,
    max_surge_multiplier        NUMERIC(4,2) NOT NULL DEFAULT 3.0,
    surge_threshold_demand_ratio NUMERIC(4,2) NOT NULL DEFAULT 1.5,
    -- Validity
    effective_from              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    effective_to                TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_src_lookup ON service_region_configs(service_type_id, vehicle_type_id, country_code, is_enabled);
CREATE INDEX idx_src_h3 ON service_region_configs(h3_zone) WHERE h3_zone IS NOT NULL;

-- ==========================================
-- REVENUE MANAGEMENT RULES
-- ==========================================

CREATE TABLE revenue_management_rules (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name            VARCHAR(255) NOT NULL,
    service_type_id UUID NOT NULL REFERENCES service_types(id),
    country_code    CHAR(2) NOT NULL,
    city_slug       VARCHAR(100),
    -- Time-based
    day_of_week     SMALLINT[],         -- 0=Sun...6=Sat. NULL = every day
    start_hour      SMALLINT,           -- 0-23. NULL = all hours
    end_hour        SMALLINT,
    -- Event-based
    event_name      VARCHAR(255),
    event_start     TIMESTAMPTZ,
    event_end       TIMESTAMPTZ,
    -- Config
    multiplier      NUMERIC(4,2) NOT NULL,
    is_automatic    BOOLEAN NOT NULL DEFAULT TRUE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- SURGE ZONES (Real-time)
-- ==========================================

CREATE TABLE surge_zones (
    h3_index                VARCHAR(15) PRIMARY KEY,
    resolution              SMALLINT NOT NULL DEFAULT 9,
    current_multiplier      NUMERIC(4,2) NOT NULL DEFAULT 1.0,
    demand_score            NUMERIC(6,2) NOT NULL DEFAULT 0,
    active_ride_requests    INTEGER NOT NULL DEFAULT 0,
    available_drivers       INTEGER NOT NULL DEFAULT 0,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==========================================
-- RIDES
-- ==========================================

CREATE TABLE rides (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    passenger_id        UUID NOT NULL REFERENCES users(id),
    driver_id           UUID REFERENCES users(id),
    service_type_id     UUID NOT NULL REFERENCES service_types(id),
    vehicle_type_id     UUID NOT NULL REFERENCES vehicle_types(id),
    type                ride_type NOT NULL DEFAULT 'people',
    status              ride_status NOT NULL DEFAULT 'searching',
    -- Locations (PostGIS)
    pickup_location     GEOGRAPHY(POINT, 4326) NOT NULL,
    pickup_address      TEXT NOT NULL,
    pickup_lat          DOUBLE PRECISION NOT NULL,
    pickup_lng          DOUBLE PRECISION NOT NULL,
    dropoff_location    GEOGRAPHY(POINT, 4326) NOT NULL,
    dropoff_address     TEXT NOT NULL,
    dropoff_lat         DOUBLE PRECISION NOT NULL,
    dropoff_lng         DOUBLE PRECISION NOT NULL,
    pickup_h3_index     VARCHAR(15),
    -- Fare
    estimated_fare      NUMERIC(12,2) NOT NULL,
    base_fare           NUMERIC(12,2),
    distance_fare       NUMERIC(12,2),
    time_fare           NUMERIC(12,2),
    surge_multiplier    NUMERIC(4,2) NOT NULL DEFAULT 1.0,
    surge_amount        NUMERIC(12,2) NOT NULL DEFAULT 0,
    discount_amount     NUMERIC(12,2) NOT NULL DEFAULT 0,
    final_fare          NUMERIC(12,2),
    currency            CHAR(3) NOT NULL,
    commission_amount   NUMERIC(12,2),
    -- Payment
    payment_method_id   UUID,
    payment_transaction_id UUID,
    -- Distance & Duration
    distance_km         NUMERIC(10,3),
    duration_minutes    INTEGER,
    route_polyline      TEXT,           -- Encoded polyline
    -- Timestamps
    driver_assigned_at  TIMESTAMPTZ,
    driver_arrived_at   TIMESTAMPTZ,
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    cancelled_at        TIMESTAMPTZ,
    cancellation_actor  VARCHAR(20) CHECK (cancellation_actor IN ('passenger', 'driver', 'system')),
    cancellation_reason TEXT,
    -- Ratings
    passenger_rating    SMALLINT CHECK (passenger_rating BETWEEN 1 AND 5),
    driver_rating       SMALLINT CHECK (driver_rating BETWEEN 1 AND 5),
    passenger_note      TEXT,
    driver_note         TEXT,
    -- Other
    is_scheduled        BOOLEAN NOT NULL DEFAULT FALSE,
    scheduled_at        TIMESTAMPTZ,
    share_ride_code     VARCHAR(20) UNIQUE,
    metadata            JSONB,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_rides_passenger ON rides(passenger_id, status, created_at DESC);
CREATE INDEX idx_rides_driver ON rides(driver_id, status, created_at DESC);
CREATE INDEX idx_rides_status ON rides(status) WHERE status IN ('searching', 'driver_assigned', 'driver_arriving', 'in_progress');
CREATE INDEX idx_rides_pickup_h3 ON rides(pickup_h3_index);
CREATE INDEX idx_rides_created ON rides(created_at DESC);

-- ==========================================
-- DRIVER INVITATIONS
-- ==========================================

CREATE TABLE driver_invitations (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ride_id         UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
    driver_id       UUID NOT NULL REFERENCES users(id),
    status          invitation_status NOT NULL DEFAULT 'pending',
    distance_km     NUMERIC(8,3),
    expansion_round SMALLINT NOT NULL DEFAULT 0,
    expires_at      TIMESTAMPTZ NOT NULL,
    responded_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(ride_id, driver_id)
);

CREATE INDEX idx_invitations_driver_pending ON driver_invitations(driver_id, status) WHERE status = 'pending';
CREATE INDEX idx_invitations_ride ON driver_invitations(ride_id, status);

-- ==========================================
-- DELIVERY
-- ==========================================

CREATE TABLE delivery_stops (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ride_id         UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
    sequence        SMALLINT NOT NULL,
    location        GEOGRAPHY(POINT, 4326) NOT NULL,
    address         TEXT NOT NULL,
    latitude        DOUBLE PRECISION NOT NULL,
    longitude       DOUBLE PRECISION NOT NULL,
    package_desc    TEXT,
    weight_kg       NUMERIC(8,2),
    fragile         BOOLEAN NOT NULL DEFAULT FALSE,
    requires_sign   BOOLEAN NOT NULL DEFAULT FALSE,
    recipient_name  VARCHAR(255) NOT NULL,
    recipient_phone VARCHAR(30) NOT NULL,
    status          delivery_stop_status NOT NULL DEFAULT 'pending',
    arrived_at      TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ,
    proof_photo_url TEXT,
    signature_url   TEXT,
    notes           TEXT
);

CREATE INDEX idx_delivery_stops_ride ON delivery_stops(ride_id, sequence);

-- ==========================================
-- PAYMENTS & WALLET
-- ==========================================

CREATE TABLE payment_methods (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type            payment_method_type NOT NULL,
    is_default      BOOLEAN NOT NULL DEFAULT FALSE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    last_4          CHAR(4),
    brand           VARCHAR(30),
    expiry_month    SMALLINT,
    expiry_year     SMALLINT,
    cardholder_name TEXT,
    provider        VARCHAR(30) NOT NULL DEFAULT 'stripe',
    provider_token  TEXT NOT NULL,           -- Encrypted Stripe token
    billing_address JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_payment_methods_user ON payment_methods(user_id, is_active);

CREATE TABLE payment_transactions (
    id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id                 UUID NOT NULL REFERENCES users(id),
    ride_id                 UUID REFERENCES rides(id),
    type                    transaction_type NOT NULL,
    status                  payment_status NOT NULL DEFAULT 'pending',
    amount                  NUMERIC(12,2) NOT NULL,
    currency                CHAR(3) NOT NULL,
    payment_method_id       UUID REFERENCES payment_methods(id),
    authorization_id        TEXT,                   -- Stripe PaymentIntent ID
    authorized_at           TIMESTAMPTZ,
    capture_id              TEXT,
    captured_at             TIMESTAMPTZ,
    captured_amount         NUMERIC(12,2),
    provider                VARCHAR(30) NOT NULL DEFAULT 'stripe',
    provider_transaction_id TEXT,
    provider_response       JSONB,
    failure_reason          TEXT,
    metadata                JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_payment_tx_user ON payment_transactions(user_id, created_at DESC);
CREATE INDEX idx_payment_tx_ride ON payment_transactions(ride_id);
CREATE INDEX idx_payment_tx_status ON payment_transactions(status) WHERE status IN ('pending', 'authorized');

CREATE TABLE idempotency_keys (
    key             VARCHAR(255) NOT NULL,
    user_id         UUID NOT NULL REFERENCES users(id),
    transaction_id  UUID REFERENCES payment_transactions(id),
    expires_at      TIMESTAMPTZ NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (key, user_id)
);

CREATE TABLE wallets (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id             UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    balance             NUMERIC(12,2) NOT NULL DEFAULT 0,
    currency            CHAR(3) NOT NULL,
    max_negative_balance NUMERIC(12,2) NOT NULL DEFAULT -50,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    last_transaction_at TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE wallet_transactions (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id         UUID NOT NULL REFERENCES users(id),
    type            transaction_type NOT NULL,
    amount          NUMERIC(12,2) NOT NULL,
    currency        CHAR(3) NOT NULL,
    balance_before  NUMERIC(12,2) NOT NULL,
    balance_after   NUMERIC(12,2) NOT NULL,
    description     TEXT NOT NULL,
    ride_id         UUID REFERENCES rides(id),
    reference_id    UUID,
    metadata        JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_wallet_tx_user ON wallet_transactions(user_id, created_at DESC);

-- ==========================================
-- GPS TRACKING (TimescaleDB Hypertable)
-- ==========================================

CREATE TABLE gps_points (
    id          BIGSERIAL,
    driver_id   UUID NOT NULL REFERENCES users(id),
    latitude    DOUBLE PRECISION NOT NULL,
    longitude   DOUBLE PRECISION NOT NULL,
    heading     SMALLINT,
    speed       NUMERIC(6,2),
    accuracy    NUMERIC(8,2),
    h3_index_13 VARCHAR(15),
    h3_index_9  VARCHAR(15),
    altitude    NUMERIC(8,2),
    is_mocked   BOOLEAN NOT NULL DEFAULT FALSE,
    timestamp   TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (id, timestamp)
);

-- Convert to TimescaleDB hypertable (partitioned by time)
SELECT create_hypertable('gps_points', 'timestamp', chunk_time_interval => INTERVAL '1 day');

CREATE INDEX idx_gps_driver_time ON gps_points(driver_id, timestamp DESC);
CREATE INDEX idx_gps_h3 ON gps_points(h3_index_9, timestamp DESC);

-- Auto-delete GPS data older than 90 days
SELECT add_retention_policy('gps_points', INTERVAL '90 days');

-- ==========================================
-- HEATMAPS (TimescaleDB Hypertable)
-- ==========================================

CREATE TABLE heatmap_aggregates (
    h3_index    VARCHAR(15) NOT NULL,
    resolution  SMALLINT NOT NULL,
    bucket      TIMESTAMPTZ NOT NULL,     -- 1-hour buckets
    ride_count  INTEGER NOT NULL DEFAULT 0,
    avg_wait_s  INTEGER NOT NULL DEFAULT 0,
    avg_surge   NUMERIC(4,2) NOT NULL DEFAULT 1.0,
    demand_score NUMERIC(6,2) NOT NULL DEFAULT 0,
    PRIMARY KEY (h3_index, bucket)
);

SELECT create_hypertable('heatmap_aggregates', 'bucket', chunk_time_interval => INTERVAL '7 days');
SELECT add_retention_policy('heatmap_aggregates', INTERVAL '1 year');

-- ==========================================
-- CHAT
-- ==========================================

CREATE TABLE chat_messages (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    ride_id     UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
    sender_id   UUID NOT NULL REFERENCES users(id),
    sender_role VARCHAR(20) NOT NULL CHECK (sender_role IN ('driver', 'passenger')),
    message     TEXT NOT NULL,
    is_read     BOOLEAN NOT NULL DEFAULT FALSE,
    read_at     TIMESTAMPTZ,
    sent_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_chat_ride ON chat_messages(ride_id, sent_at ASC);

-- ==========================================
-- NOTIFICATIONS
-- ==========================================

CREATE TABLE notifications (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type        VARCHAR(100) NOT NULL,
    title       VARCHAR(255) NOT NULL,
    body        TEXT NOT NULL,
    data        JSONB,
    channel     notification_channel NOT NULL DEFAULT 'in_app',
    is_read     BOOLEAN NOT NULL DEFAULT FALSE,
    read_at     TIMESTAMPTZ,
    sent_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_user ON notifications(user_id, is_read, sent_at DESC);

-- ==========================================
-- DYNAMIC FORMS (Country-specific onboarding)
-- ==========================================

CREATE TABLE form_templates (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    country     CHAR(2) NOT NULL,
    form_type   VARCHAR(50) NOT NULL,   -- 'driver', 'passenger'
    version     INTEGER NOT NULL DEFAULT 1,
    schema      JSONB NOT NULL,          -- Full form schema
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(country, form_type, version)
);

-- ==========================================
-- AUDIT LOG (Immutable)
-- ==========================================

CREATE TABLE audit_logs (
    id          BIGSERIAL PRIMARY KEY,
    entity_type VARCHAR(100) NOT NULL,
    entity_id   UUID NOT NULL,
    action      VARCHAR(50) NOT NULL,
    actor_id    UUID REFERENCES users(id),
    old_data    JSONB,
    new_data    JSONB,
    ip_address  VARCHAR(45),
    user_agent  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id, created_at DESC);

-- ==========================================
-- TRIGGER: updated_at auto-update
-- ==========================================

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_driver_profiles_updated_at BEFORE UPDATE ON driver_profiles
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_rides_updated_at BEFORE UPDATE ON rides
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_payment_tx_updated_at BEFORE UPDATE ON payment_transactions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_wallets_updated_at BEFORE UPDATE ON wallets
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ==========================================
-- SEED: Initial Service Types
-- ==========================================

INSERT INTO service_types (id, name, display_name, description, ride_type, sort_order) VALUES
    (uuid_generate_v4(), 'ryvo_x',       'Ryvo X',       'Viajes estándar en vehículo particular',   'people',  1),
    (uuid_generate_v4(), 'ryvo_xl',      'Ryvo XL',      'Vehículo SUV para 6 pasajeros',            'people',  2),
    (uuid_generate_v4(), 'ryvo_comfort', 'Ryvo Comfort', 'Vehículos premium para mayor comodidad',   'people',  3),
    (uuid_generate_v4(), 'ryvo_moto',    'Ryvo Moto',    'Viajes rápidos en motocicleta',            'people',  4),
    (uuid_generate_v4(), 'ryvo_pack',    'Ryvo Pack',    'Envío de paquetes pequeños y medianos',    'package', 5),
    (uuid_generate_v4(), 'ryvo_cargo',   'Ryvo Cargo',   'Carga en camioneta o furgoneta',           'package', 6);

COMMIT;
