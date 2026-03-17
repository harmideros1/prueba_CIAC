-- ============================================================
-- RYVO PLATFORM - Database Initialization
-- ============================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS postgis_topology;
CREATE EXTENSION IF NOT EXISTS timescaledb CASCADE;

-- Performance settings
ALTER SYSTEM SET shared_preload_libraries = 'timescaledb';

-- Grant privileges
GRANT ALL PRIVILEGES ON DATABASE ryvo_db TO ryvo;
