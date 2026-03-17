// H3 Resolution levels used across the platform
export const H3_RESOLUTIONS = {
  CITY: 5,       // ~252 km² - city-level aggregation
  DISTRICT: 7,   // ~5.16 km² - district/neighborhood
  ZONE: 9,       // ~0.1 km² - surge pricing zones
  SEARCH_FAR: 10,  // ~0.015 km² - driver search, 4th+ expansion
  SEARCH_MID: 11,  // ~2100 m² - driver search, 2nd-3rd expansion
  SEARCH_NEAR: 12, // ~300 m² - driver search, 1st expansion
  PRECISE: 13,   // ~43 m² - driver precise location
} as const;

// Driver matching - expansion rings per round
export const MATCHING_CONFIG = {
  INVITATION_TIMEOUT_MS: 12_000,     // 12s per driver to accept
  MAX_EXPANSION_ROUNDS: 6,
  EXPANSION_DELAY_MS: 5_000,          // 5s between expansion rounds
  MAX_TOTAL_WAIT_MS: 120_000,         // 2 min max search time
  MAX_DRIVERS_PER_INVITE: 3,          // Invite top 3 nearest per round
  H3_RINGS_PER_ROUND: [0, 1, 2, 3, 5, 8], // k-ring expansion
} as const;

// GPS anti-fake thresholds
export const GPS_VALIDATION = {
  MAX_SPEED_KMH: 250,
  MAX_ACCURACY_METERS: 100,
  MIN_POINTS_FOR_ANALYSIS: 5,
  TELEPORT_THRESHOLD_KM: 5,
  TELEPORT_MIN_TIME_MS: 10_000,
  MOCK_PROVIDER_PATTERNS: ['MockLocation', 'Fake GPS', 'LocationSpoofer'],
} as const;

// Wallet defaults
export const WALLET_DEFAULTS = {
  INITIAL_BALANCE: 0,
  DEFAULT_MAX_NEGATIVE: -50,
  TOPUP_MIN_AMOUNT: 5,
  TOPUP_MAX_AMOUNT: 1000,
} as const;

// Ratings
export const RATING_CONFIG = {
  MIN: 1,
  MAX: 5,
  DEFAULT_NEW_USER: 5.0,
  SUSPENSION_THRESHOLD: 3.5,
  LOW_RATING_THRESHOLD: 4.0,
} as const;

// Supported countries (ISO 3166-1 alpha-2)
export const SUPPORTED_COUNTRIES = [
  'CO', // Colombia
  'MX', // Mexico
  'BR', // Brazil
  'AR', // Argentina
  'PE', // Peru
  'CL', // Chile
  'EC', // Ecuador
  'US', // United States
  'ES', // Spain
] as const;

export type SupportedCountry = typeof SUPPORTED_COUNTRIES[number];

// Supported currencies by country
export const COUNTRY_CURRENCIES: Record<SupportedCountry, string> = {
  CO: 'COP',
  MX: 'MXN',
  BR: 'BRL',
  AR: 'ARS',
  PE: 'PEN',
  CL: 'CLP',
  EC: 'USD',
  US: 'USD',
  ES: 'EUR',
};

// Pagination defaults
export const PAGINATION = {
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 100,
  DEFAULT_PAGE: 1,
} as const;

// Cache TTLs (seconds)
export const CACHE_TTL = {
  DRIVER_LOCATION: 30,
  SURGE_MULTIPLIER: 60,
  PRICING_CONFIG: 300,
  SERVICE_TYPES: 600,
  HEAT_MAP: 120,
  USER_SESSION: 900,
} as const;

// Ride cancellation reasons
export const CANCELLATION_REASONS = {
  PASSENGER: [
    'driver_too_far',
    'driver_not_moving',
    'changed_plans',
    'wrong_destination',
    'other',
  ],
  DRIVER: [
    'passenger_not_found',
    'passenger_bad_behavior',
    'vehicle_issue',
    'personal_emergency',
    'other',
  ],
} as const;
