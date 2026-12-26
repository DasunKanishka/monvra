export type Migration = {
  id: string;
  sql: string;
};

const FOUNDATION_SQL = `CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`;

const POSTGRES_IDENTITY_SQL = `CREATE TABLE IF NOT EXISTS "user" (
  "id" text NOT NULL PRIMARY KEY,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL,
  "image" text,
  "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "twoFactorEnabled" boolean,
  "locale" text DEFAULT 'en' NOT NULL,
  "timeZone" text DEFAULT 'Asia/Colombo' NOT NULL,
  "primaryCurrency" text DEFAULT 'LKR' NOT NULL
);

CREATE TABLE IF NOT EXISTS "session" (
  "id" text NOT NULL PRIMARY KEY,
  "expiresAt" timestamptz NOT NULL,
  "token" text NOT NULL UNIQUE,
  "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "account" (
  "id" text NOT NULL PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope" text,
  "password" text,
  "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS "verification" (
  "id" text NOT NULL PRIMARY KEY,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" timestamptz DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS "twoFactor" (
  "id" text NOT NULL PRIMARY KEY,
  "secret" text NOT NULL,
  "backupCodes" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "verified" boolean,
  "failedVerificationCount" integer,
  "lockedUntil" timestamptz
);

CREATE TABLE IF NOT EXISTS "passkey" (
  "id" text NOT NULL PRIMARY KEY,
  "name" text,
  "publicKey" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "credentialID" text NOT NULL,
  "counter" integer NOT NULL,
  "deviceType" text NOT NULL,
  "backedUp" boolean NOT NULL,
  "transports" text,
  "createdAt" timestamptz,
  "aaguid" text
);

CREATE TABLE IF NOT EXISTS "rateLimit" (
  "id" text NOT NULL PRIMARY KEY,
  "key" text NOT NULL UNIQUE,
  "count" integer NOT NULL,
  "lastRequest" bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS "session_userId_idx" ON "session" ("userId");
CREATE INDEX IF NOT EXISTS "account_userId_idx" ON "account" ("userId");
CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");
CREATE INDEX IF NOT EXISTS "twoFactor_secret_idx" ON "twoFactor" ("secret");
CREATE INDEX IF NOT EXISTS "twoFactor_userId_idx" ON "twoFactor" ("userId");
CREATE INDEX IF NOT EXISTS "passkey_userId_idx" ON "passkey" ("userId");
CREATE INDEX IF NOT EXISTS "passkey_credentialID_idx" ON "passkey" ("credentialID");`;

const D1_FOUNDATION_SQL = `CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);`;

const D1_IDENTITY_SQL = `CREATE TABLE IF NOT EXISTS "user" (
  "id" text NOT NULL PRIMARY KEY,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "emailVerified" integer NOT NULL,
  "image" text,
  "createdAt" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "twoFactorEnabled" integer,
  "locale" text DEFAULT 'en' NOT NULL,
  "timeZone" text DEFAULT 'Asia/Colombo' NOT NULL,
  "primaryCurrency" text DEFAULT 'LKR' NOT NULL
);

CREATE TABLE IF NOT EXISTS "session" (
  "id" text NOT NULL PRIMARY KEY,
  "expiresAt" text NOT NULL,
  "token" text NOT NULL UNIQUE,
  "createdAt" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" text NOT NULL,
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "account" (
  "id" text NOT NULL PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" text,
  "refreshTokenExpiresAt" text,
  "scope" text,
  "password" text,
  "createdAt" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" text NOT NULL
);

CREATE TABLE IF NOT EXISTS "verification" (
  "id" text NOT NULL PRIMARY KEY,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" text NOT NULL,
  "createdAt" text DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS "twoFactor" (
  "id" text NOT NULL PRIMARY KEY,
  "secret" text NOT NULL,
  "backupCodes" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "verified" integer,
  "failedVerificationCount" integer,
  "lockedUntil" text
);

CREATE TABLE IF NOT EXISTS "passkey" (
  "id" text NOT NULL PRIMARY KEY,
  "name" text,
  "publicKey" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "credentialID" text NOT NULL,
  "counter" integer NOT NULL,
  "deviceType" text NOT NULL,
  "backedUp" integer NOT NULL,
  "transports" text,
  "createdAt" text,
  "aaguid" text
);

CREATE TABLE IF NOT EXISTS "rateLimit" (
  "id" text NOT NULL PRIMARY KEY,
  "key" text NOT NULL UNIQUE,
  "count" integer NOT NULL,
  "lastRequest" integer NOT NULL
);

CREATE INDEX IF NOT EXISTS "session_userId_idx" ON "session" ("userId");
CREATE INDEX IF NOT EXISTS "account_userId_idx" ON "account" ("userId");
CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");
CREATE INDEX IF NOT EXISTS "twoFactor_secret_idx" ON "twoFactor" ("secret");
CREATE INDEX IF NOT EXISTS "twoFactor_userId_idx" ON "twoFactor" ("userId");
CREATE INDEX IF NOT EXISTS "passkey_userId_idx" ON "passkey" ("userId");
CREATE INDEX IF NOT EXISTS "passkey_credentialID_idx" ON "passkey" ("credentialID");`;

export const FOUNDATION_MIGRATIONS: Migration[] = [
  {
    id: '0001_foundation',
    sql: FOUNDATION_SQL,
  },
];

const POSTGRES_SESSION_TWO_FACTOR_SQL = `ALTER TABLE "session"
  ADD COLUMN IF NOT EXISTS "twoFactorVerified" boolean NOT NULL DEFAULT false;`;

const D1_SESSION_TWO_FACTOR_SQL = `ALTER TABLE "session" ADD COLUMN "twoFactorVerified" integer NOT NULL DEFAULT 0;`;

const POSTGRES_FX_SQL = `-- FX catalogue, per-user rate history, and conversion snapshots.
-- Currency exponents come from ISO 4217 List One published 2026-09-17, retrieved 2026-12-23.
CREATE TABLE IF NOT EXISTS "currency" (
  "code" text PRIMARY KEY,
  "name" text NOT NULL,
  "minorUnit" integer NOT NULL CHECK ("minorUnit" >= 0)
);

CREATE TABLE IF NOT EXISTS "fx_rate" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "baseCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "numerator" bigint NOT NULL CHECK ("numerator" > 0),
  "denominator" bigint NOT NULL CHECK ("denominator" > 0),
  "source" text NOT NULL CHECK ("source" IN ('manual', 'user_override')),
  "effectiveOn" date NOT NULL,
  "recordedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("baseCurrency" <> "quoteCurrency")
);

CREATE TABLE IF NOT EXISTS "fx_conversion_snapshot" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "originalAmountMinor" bigint NOT NULL,
  "originalCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "convertedAmountMinor" bigint NOT NULL,
  "convertedCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "baseCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "numerator" bigint NOT NULL CHECK ("numerator" > 0),
  "denominator" bigint NOT NULL CHECK ("denominator" > 0),
  "source" text NOT NULL CHECK ("source" IN ('manual', 'user_override')),
  "effectiveOn" date NOT NULL,
  "rateId" text REFERENCES "fx_rate" ("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "fx_rate_userId_idx" ON "fx_rate" ("userId");
CREATE INDEX IF NOT EXISTS "fx_conversion_snapshot_userId_idx" ON "fx_conversion_snapshot" ("userId");

INSERT INTO "currency" ("code", "name", "minorUnit") VALUES
  ('AED', 'UAE Dirham', 2),
  ('AFN', 'Afghani', 2),
  ('ALL', 'Lek', 2),
  ('AMD', 'Armenian Dram', 2),
  ('AOA', 'Kwanza', 2),
  ('ARS', 'Argentine Peso', 2),
  ('AUD', 'Australian Dollar', 2),
  ('AWG', 'Aruban Florin', 2),
  ('AZN', 'Azerbaijan Manat', 2),
  ('BAM', 'Convertible Mark', 2),
  ('BBD', 'Barbados Dollar', 2),
  ('BDT', 'Taka', 2),
  ('BHD', 'Bahraini Dinar', 3),
  ('BIF', 'Burundi Franc', 0),
  ('BMD', 'Bermudian Dollar', 2),
  ('BND', 'Brunei Dollar', 2),
  ('BOB', 'Boliviano', 2),
  ('BOV', 'Mvdol', 2),
  ('BRL', 'Brazilian Real', 2),
  ('BSD', 'Bahamian Dollar', 2),
  ('BTN', 'Ngultrum', 2),
  ('BWP', 'Pula', 2),
  ('BYN', 'Belarusian Ruble', 2),
  ('BZD', 'Belize Dollar', 2),
  ('CAD', 'Canadian Dollar', 2),
  ('CDF', 'Congolese Franc', 2),
  ('CHE', 'WIR Euro', 2),
  ('CHF', 'Swiss Franc', 2),
  ('CHW', 'WIR Franc', 2),
  ('CLF', 'Unidad de Fomento', 4),
  ('CLP', 'Chilean Peso', 0),
  ('CNY', 'Yuan Renminbi', 2),
  ('COP', 'Colombian Peso', 2),
  ('COU', 'Unidad de Valor Real', 2),
  ('CRC', 'Costa Rican Colon', 2),
  ('CUP', 'Cuban Peso', 2),
  ('CVE', 'Cabo Verde Escudo', 2),
  ('CZK', 'Czech Koruna', 2),
  ('DJF', 'Djibouti Franc', 0),
  ('DKK', 'Danish Krone', 2),
  ('DOP', 'Dominican Peso', 2),
  ('DZD', 'Algerian Dinar', 2),
  ('EGP', 'Egyptian Pound', 2),
  ('ERN', 'Nakfa', 2),
  ('ETB', 'Ethiopian Birr', 2),
  ('EUR', 'Euro', 2),
  ('FJD', 'Fiji Dollar', 2),
  ('FKP', 'Falkland Islands Pound', 2),
  ('GBP', 'Pound Sterling', 2),
  ('GEL', 'Lari', 2),
  ('GHS', 'Ghana Cedi', 2),
  ('GIP', 'Gibraltar Pound', 2),
  ('GMD', 'Dalasi', 2),
  ('GNF', 'Guinean Franc', 0),
  ('GTQ', 'Quetzal', 2),
  ('GYD', 'Guyana Dollar', 2),
  ('HKD', 'Hong Kong Dollar', 2),
  ('HNL', 'Lempira', 2),
  ('HTG', 'Gourde', 2),
  ('HUF', 'Forint', 2),
  ('IDR', 'Rupiah', 2),
  ('ILS', 'New Israeli Sheqel', 2),
  ('INR', 'Indian Rupee', 2),
  ('IQD', 'Iraqi Dinar', 3),
  ('IRR', 'Iranian Rial', 2),
  ('ISK', 'Iceland Krona', 0),
  ('JMD', 'Jamaican Dollar', 2),
  ('JOD', 'Jordanian Dinar', 3),
  ('JPY', 'Yen', 0),
  ('KES', 'Kenyan Shilling', 2),
  ('KGS', 'Som', 2),
  ('KHR', 'Riel', 2),
  ('KMF', 'Comorian Franc', 0),
  ('KPW', 'North Korean Won', 2),
  ('KRW', 'Won', 0),
  ('KWD', 'Kuwaiti Dinar', 3),
  ('KYD', 'Cayman Islands Dollar', 2),
  ('KZT', 'Tenge', 2),
  ('LAK', 'Lao Kip', 2),
  ('LBP', 'Lebanese Pound', 2),
  ('LKR', 'Sri Lanka Rupee', 2),
  ('LRD', 'Liberian Dollar', 2),
  ('LSL', 'Loti', 2),
  ('LYD', 'Libyan Dinar', 3),
  ('MAD', 'Moroccan Dirham', 2),
  ('MDL', 'Moldovan Leu', 2),
  ('MGA', 'Malagasy Ariary', 2),
  ('MKD', 'Denar', 2),
  ('MMK', 'Kyat', 2),
  ('MNT', 'Tugrik', 2),
  ('MOP', 'Pataca', 2),
  ('MRU', 'Ouguiya', 2),
  ('MUR', 'Mauritius Rupee', 2),
  ('MVR', 'Rufiyaa', 2),
  ('MWK', 'Malawi Kwacha', 2),
  ('MXN', 'Mexican Peso', 2),
  ('MXV', 'Mexican Unidad de Inversion (UDI)', 2),
  ('MYR', 'Malaysian Ringgit', 2),
  ('MZN', 'Mozambique Metical', 2),
  ('NAD', 'Namibia Dollar', 2),
  ('NGN', 'Naira', 2),
  ('NIO', 'Cordoba Oro', 2),
  ('NOK', 'Norwegian Krone', 2),
  ('NPR', 'Nepalese Rupee', 2),
  ('NZD', 'New Zealand Dollar', 2),
  ('OMR', 'Rial Omani', 3),
  ('PAB', 'Balboa', 2),
  ('PEN', 'Sol', 2),
  ('PGK', 'Kina', 2),
  ('PHP', 'Philippine Peso', 2),
  ('PKR', 'Pakistan Rupee', 2),
  ('PLN', 'Zloty', 2),
  ('PYG', 'Guarani', 0),
  ('QAR', 'Qatari Rial', 2),
  ('RON', 'Romanian Leu', 2),
  ('RSD', 'Serbian Dinar', 2),
  ('RUB', 'Russian Ruble', 2),
  ('RWF', 'Rwanda Franc', 0),
  ('SAR', 'Saudi Riyal', 2),
  ('SBD', 'Solomon Islands Dollar', 2),
  ('SCR', 'Seychelles Rupee', 2),
  ('SDG', 'Sudanese Pound', 2),
  ('SEK', 'Swedish Krona', 2),
  ('SGD', 'Singapore Dollar', 2),
  ('SHP', 'Saint Helena Pound', 2),
  ('SLE', 'Leone', 2),
  ('SOS', 'Somali Shilling', 2),
  ('SRD', 'Surinam Dollar', 2),
  ('SSP', 'South Sudanese Pound', 2),
  ('STN', 'Dobra', 2),
  ('SVC', 'El Salvador Colon', 2),
  ('SYP', 'Syrian Pound', 2),
  ('SZL', 'Lilangeni', 2),
  ('THB', 'Baht', 2),
  ('TJS', 'Somoni', 2),
  ('TMT', 'Turkmenistan New Manat', 2),
  ('TND', 'Tunisian Dinar', 3),
  ('TOP', 'Pa’anga', 2),
  ('TRY', 'Turkish Lira', 2),
  ('TTD', 'Trinidad and Tobago Dollar', 2),
  ('TWD', 'New Taiwan Dollar', 2),
  ('TZS', 'Tanzanian Shilling', 2),
  ('UAH', 'Hryvnia', 2),
  ('UGX', 'Uganda Shilling', 0),
  ('USD', 'US Dollar', 2),
  ('USN', 'US Dollar (Next day)', 2),
  ('UYI', 'Uruguay Peso en Unidades Indexadas (UI)', 0),
  ('UYU', 'Peso Uruguayo', 2),
  ('UYW', 'Unidad Previsional', 4),
  ('UZS', 'Uzbekistan Sum', 2),
  ('VED', 'Bolívar Soberano', 2),
  ('VES', 'Bolívar Soberano', 2),
  ('VND', 'Dong', 0),
  ('VUV', 'Vatu', 0),
  ('WST', 'Tala', 2),
  ('XAD', 'Arab Accounting Dinar', 2),
  ('XAF', 'CFA Franc BEAC', 0),
  ('XCD', 'East Caribbean Dollar', 2),
  ('XCG', 'Caribbean Guilder', 2),
  ('XOF', 'CFA Franc BCEAO', 0),
  ('XPF', 'CFP Franc', 0),
  ('YER', 'Yemeni Rial', 2),
  ('ZAR', 'Rand', 2),
  ('ZMW', 'Zambian Kwacha', 2),
  ('ZWG', 'Zimbabwe Gold', 2)
ON CONFLICT ("code") DO NOTHING;`;

const D1_FX_SQL = `-- FX catalogue, per-user rate history, and conversion snapshots for D1/SQLite.
-- Currency exponents come from ISO 4217 List One published 2026-09-17, retrieved 2026-12-23.
CREATE TABLE IF NOT EXISTS "currency" (
  "code" text PRIMARY KEY,
  "name" text NOT NULL,
  "minorUnit" integer NOT NULL CHECK ("minorUnit" >= 0)
);

CREATE TABLE IF NOT EXISTS "fx_rate" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "baseCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "numerator" integer NOT NULL CHECK ("numerator" > 0),
  "denominator" integer NOT NULL CHECK ("denominator" > 0),
  "source" text NOT NULL CHECK ("source" IN ('manual', 'user_override')),
  "effectiveOn" text NOT NULL,
  "recordedAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("baseCurrency" <> "quoteCurrency")
);

CREATE TABLE IF NOT EXISTS "fx_conversion_snapshot" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "originalAmountMinor" integer NOT NULL,
  "originalCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "convertedAmountMinor" integer NOT NULL,
  "convertedCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "baseCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "numerator" integer NOT NULL CHECK ("numerator" > 0),
  "denominator" integer NOT NULL CHECK ("denominator" > 0),
  "source" text NOT NULL CHECK ("source" IN ('manual', 'user_override')),
  "effectiveOn" text NOT NULL,
  "rateId" text REFERENCES "fx_rate" ("id") ON DELETE SET NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "fx_rate_userId_idx" ON "fx_rate" ("userId");
CREATE INDEX IF NOT EXISTS "fx_conversion_snapshot_userId_idx" ON "fx_conversion_snapshot" ("userId");

INSERT OR IGNORE INTO "currency" ("code", "name", "minorUnit") VALUES
  ('AED', 'UAE Dirham', 2),
  ('AFN', 'Afghani', 2),
  ('ALL', 'Lek', 2),
  ('AMD', 'Armenian Dram', 2),
  ('AOA', 'Kwanza', 2),
  ('ARS', 'Argentine Peso', 2),
  ('AUD', 'Australian Dollar', 2),
  ('AWG', 'Aruban Florin', 2),
  ('AZN', 'Azerbaijan Manat', 2),
  ('BAM', 'Convertible Mark', 2),
  ('BBD', 'Barbados Dollar', 2),
  ('BDT', 'Taka', 2),
  ('BHD', 'Bahraini Dinar', 3),
  ('BIF', 'Burundi Franc', 0),
  ('BMD', 'Bermudian Dollar', 2),
  ('BND', 'Brunei Dollar', 2),
  ('BOB', 'Boliviano', 2),
  ('BOV', 'Mvdol', 2),
  ('BRL', 'Brazilian Real', 2),
  ('BSD', 'Bahamian Dollar', 2),
  ('BTN', 'Ngultrum', 2),
  ('BWP', 'Pula', 2),
  ('BYN', 'Belarusian Ruble', 2),
  ('BZD', 'Belize Dollar', 2),
  ('CAD', 'Canadian Dollar', 2),
  ('CDF', 'Congolese Franc', 2),
  ('CHE', 'WIR Euro', 2),
  ('CHF', 'Swiss Franc', 2),
  ('CHW', 'WIR Franc', 2),
  ('CLF', 'Unidad de Fomento', 4),
  ('CLP', 'Chilean Peso', 0),
  ('CNY', 'Yuan Renminbi', 2),
  ('COP', 'Colombian Peso', 2),
  ('COU', 'Unidad de Valor Real', 2),
  ('CRC', 'Costa Rican Colon', 2),
  ('CUP', 'Cuban Peso', 2),
  ('CVE', 'Cabo Verde Escudo', 2),
  ('CZK', 'Czech Koruna', 2),
  ('DJF', 'Djibouti Franc', 0),
  ('DKK', 'Danish Krone', 2),
  ('DOP', 'Dominican Peso', 2),
  ('DZD', 'Algerian Dinar', 2),
  ('EGP', 'Egyptian Pound', 2),
  ('ERN', 'Nakfa', 2),
  ('ETB', 'Ethiopian Birr', 2),
  ('EUR', 'Euro', 2),
  ('FJD', 'Fiji Dollar', 2),
  ('FKP', 'Falkland Islands Pound', 2),
  ('GBP', 'Pound Sterling', 2),
  ('GEL', 'Lari', 2),
  ('GHS', 'Ghana Cedi', 2),
  ('GIP', 'Gibraltar Pound', 2),
  ('GMD', 'Dalasi', 2),
  ('GNF', 'Guinean Franc', 0),
  ('GTQ', 'Quetzal', 2),
  ('GYD', 'Guyana Dollar', 2),
  ('HKD', 'Hong Kong Dollar', 2),
  ('HNL', 'Lempira', 2),
  ('HTG', 'Gourde', 2),
  ('HUF', 'Forint', 2),
  ('IDR', 'Rupiah', 2),
  ('ILS', 'New Israeli Sheqel', 2),
  ('INR', 'Indian Rupee', 2),
  ('IQD', 'Iraqi Dinar', 3),
  ('IRR', 'Iranian Rial', 2),
  ('ISK', 'Iceland Krona', 0),
  ('JMD', 'Jamaican Dollar', 2),
  ('JOD', 'Jordanian Dinar', 3),
  ('JPY', 'Yen', 0),
  ('KES', 'Kenyan Shilling', 2),
  ('KGS', 'Som', 2),
  ('KHR', 'Riel', 2),
  ('KMF', 'Comorian Franc', 0),
  ('KPW', 'North Korean Won', 2),
  ('KRW', 'Won', 0),
  ('KWD', 'Kuwaiti Dinar', 3),
  ('KYD', 'Cayman Islands Dollar', 2),
  ('KZT', 'Tenge', 2),
  ('LAK', 'Lao Kip', 2),
  ('LBP', 'Lebanese Pound', 2),
  ('LKR', 'Sri Lanka Rupee', 2),
  ('LRD', 'Liberian Dollar', 2),
  ('LSL', 'Loti', 2),
  ('LYD', 'Libyan Dinar', 3),
  ('MAD', 'Moroccan Dirham', 2),
  ('MDL', 'Moldovan Leu', 2),
  ('MGA', 'Malagasy Ariary', 2),
  ('MKD', 'Denar', 2),
  ('MMK', 'Kyat', 2),
  ('MNT', 'Tugrik', 2),
  ('MOP', 'Pataca', 2),
  ('MRU', 'Ouguiya', 2),
  ('MUR', 'Mauritius Rupee', 2),
  ('MVR', 'Rufiyaa', 2),
  ('MWK', 'Malawi Kwacha', 2),
  ('MXN', 'Mexican Peso', 2),
  ('MXV', 'Mexican Unidad de Inversion (UDI)', 2),
  ('MYR', 'Malaysian Ringgit', 2),
  ('MZN', 'Mozambique Metical', 2),
  ('NAD', 'Namibia Dollar', 2),
  ('NGN', 'Naira', 2),
  ('NIO', 'Cordoba Oro', 2),
  ('NOK', 'Norwegian Krone', 2),
  ('NPR', 'Nepalese Rupee', 2),
  ('NZD', 'New Zealand Dollar', 2),
  ('OMR', 'Rial Omani', 3),
  ('PAB', 'Balboa', 2),
  ('PEN', 'Sol', 2),
  ('PGK', 'Kina', 2),
  ('PHP', 'Philippine Peso', 2),
  ('PKR', 'Pakistan Rupee', 2),
  ('PLN', 'Zloty', 2),
  ('PYG', 'Guarani', 0),
  ('QAR', 'Qatari Rial', 2),
  ('RON', 'Romanian Leu', 2),
  ('RSD', 'Serbian Dinar', 2),
  ('RUB', 'Russian Ruble', 2),
  ('RWF', 'Rwanda Franc', 0),
  ('SAR', 'Saudi Riyal', 2),
  ('SBD', 'Solomon Islands Dollar', 2),
  ('SCR', 'Seychelles Rupee', 2),
  ('SDG', 'Sudanese Pound', 2),
  ('SEK', 'Swedish Krona', 2),
  ('SGD', 'Singapore Dollar', 2),
  ('SHP', 'Saint Helena Pound', 2),
  ('SLE', 'Leone', 2),
  ('SOS', 'Somali Shilling', 2),
  ('SRD', 'Surinam Dollar', 2),
  ('SSP', 'South Sudanese Pound', 2),
  ('STN', 'Dobra', 2),
  ('SVC', 'El Salvador Colon', 2),
  ('SYP', 'Syrian Pound', 2),
  ('SZL', 'Lilangeni', 2),
  ('THB', 'Baht', 2),
  ('TJS', 'Somoni', 2),
  ('TMT', 'Turkmenistan New Manat', 2),
  ('TND', 'Tunisian Dinar', 3),
  ('TOP', 'Pa’anga', 2),
  ('TRY', 'Turkish Lira', 2),
  ('TTD', 'Trinidad and Tobago Dollar', 2),
  ('TWD', 'New Taiwan Dollar', 2),
  ('TZS', 'Tanzanian Shilling', 2),
  ('UAH', 'Hryvnia', 2),
  ('UGX', 'Uganda Shilling', 0),
  ('USD', 'US Dollar', 2),
  ('USN', 'US Dollar (Next day)', 2),
  ('UYI', 'Uruguay Peso en Unidades Indexadas (UI)', 0),
  ('UYU', 'Peso Uruguayo', 2),
  ('UYW', 'Unidad Previsional', 4),
  ('UZS', 'Uzbekistan Sum', 2),
  ('VED', 'Bolívar Soberano', 2),
  ('VES', 'Bolívar Soberano', 2),
  ('VND', 'Dong', 0),
  ('VUV', 'Vatu', 0),
  ('WST', 'Tala', 2),
  ('XAD', 'Arab Accounting Dinar', 2),
  ('XAF', 'CFA Franc BEAC', 0),
  ('XCD', 'East Caribbean Dollar', 2),
  ('XCG', 'Caribbean Guilder', 2),
  ('XOF', 'CFA Franc BCEAO', 0),
  ('XPF', 'CFP Franc', 0),
  ('YER', 'Yemeni Rial', 2),
  ('ZAR', 'Rand', 2),
  ('ZMW', 'Zambian Kwacha', 2),
  ('ZWG', 'Zimbabwe Gold', 2);`;

const POSTGRES_LEDGER_SQL = `-- Ledger accounts, journals, transactions, reconciliation, and audit.
-- No sample books.
CREATE TABLE IF NOT EXISTS "ledger_account" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "type" text NOT NULL CHECK ("type" IN ('asset', 'liability', 'equity', 'income', 'expense')),
  "system" boolean NOT NULL DEFAULT false,
  "systemKey" text,
  "currency" text REFERENCES "currency" ("code"),
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "financial_account" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('bank', 'cash', 'credit_card')),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "category" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('income', 'expense')),
  "parentId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "journal_entry" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "date" date NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('draft', 'posted', 'reversed')),
  "source" text NOT NULL,
  "memo" text NOT NULL DEFAULT '',
  "fxBaseCurrency" text REFERENCES "currency" ("code"),
  "fxQuoteCurrency" text REFERENCES "currency" ("code"),
  "fxNumerator" bigint CHECK ("fxNumerator" IS NULL OR "fxNumerator" > 0),
  "fxDenominator" bigint CHECK ("fxDenominator" IS NULL OR "fxDenominator" > 0),
  "fxSource" text CHECK ("fxSource" IS NULL OR "fxSource" IN ('manual', 'user_override')),
  "fxEffectiveOn" date,
  "reversedByJournalId" text REFERENCES "journal_entry" ("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "posting" (
  "id" text PRIMARY KEY,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "direction" text NOT NULL CHECK ("direction" IN ('debit', 'credit')),
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code")
);

CREATE TABLE IF NOT EXISTS "ledger_transaction" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "payee" text NOT NULL DEFAULT '',
  "notes" text NOT NULL DEFAULT '',
  "originalAmountMinor" bigint NOT NULL CHECK ("originalAmountMinor" > 0),
  "originalCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "transferId" text,
  "cleared" boolean NOT NULL DEFAULT false,
  "excludedFromBudget" boolean NOT NULL DEFAULT false,
  "excludedFromReport" boolean NOT NULL DEFAULT false,
  "reversed" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "ledger_transaction_split" (
  "id" text PRIMARY KEY,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "categoryId" text NOT NULL REFERENCES "category" ("id") ON DELETE CASCADE,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code")
);

CREATE TABLE IF NOT EXISTS "reconciliation_session" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "statementDate" date NOT NULL,
  "statementBalanceMinor" bigint NOT NULL,
  "statementCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "status" text NOT NULL CHECK ("status" IN ('open', 'finished')),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "audit_event" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "actor" text NOT NULL,
  "action" text NOT NULL,
  "entityType" text NOT NULL,
  "entityId" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "ledger_account_userId_idx" ON "ledger_account" ("userId");
CREATE INDEX IF NOT EXISTS "financial_account_userId_idx" ON "financial_account" ("userId");
CREATE INDEX IF NOT EXISTS "category_userId_idx" ON "category" ("userId");
CREATE INDEX IF NOT EXISTS "journal_entry_userId_idx" ON "journal_entry" ("userId");
CREATE INDEX IF NOT EXISTS "posting_journalId_idx" ON "posting" ("journalId");
CREATE INDEX IF NOT EXISTS "ledger_transaction_userId_idx" ON "ledger_transaction" ("userId");
CREATE INDEX IF NOT EXISTS "reconciliation_session_userId_idx" ON "reconciliation_session" ("userId");
CREATE INDEX IF NOT EXISTS "audit_event_userId_idx" ON "audit_event" ("userId");`;

const POSTGRES_LEDGER_DELETE_SQL = `-- Let password-confirmed account deletion remove books with the owner.
ALTER TABLE "posting" DROP CONSTRAINT IF EXISTS "posting_ledgerAccountId_fkey";
ALTER TABLE "posting"
  ADD CONSTRAINT "posting_ledgerAccountId_fkey"
  FOREIGN KEY ("ledgerAccountId") REFERENCES "ledger_account" ("id") ON DELETE CASCADE;

ALTER TABLE "ledger_transaction" DROP CONSTRAINT IF EXISTS "ledger_transaction_financialAccountId_fkey";
ALTER TABLE "ledger_transaction"
  ADD CONSTRAINT "ledger_transaction_financialAccountId_fkey"
  FOREIGN KEY ("financialAccountId") REFERENCES "financial_account" ("id") ON DELETE CASCADE;

ALTER TABLE "ledger_transaction_split" DROP CONSTRAINT IF EXISTS "ledger_transaction_split_categoryId_fkey";
ALTER TABLE "ledger_transaction_split"
  ADD CONSTRAINT "ledger_transaction_split_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "category" ("id") ON DELETE CASCADE;

ALTER TABLE "journal_entry" DROP CONSTRAINT IF EXISTS "journal_entry_reversedByJournalId_fkey";
ALTER TABLE "journal_entry"
  ADD CONSTRAINT "journal_entry_reversedByJournalId_fkey"
  FOREIGN KEY ("reversedByJournalId") REFERENCES "journal_entry" ("id") ON DELETE SET NULL;`;

const POSTGRES_IMPORT_EXPORT_SQL = `-- Statement import batches, preview lines, saved CSV maps, and import origin.
-- No sample books.
ALTER TABLE "ledger_transaction"
  ADD COLUMN IF NOT EXISTS "importBatchId" text,
  ADD COLUMN IF NOT EXISTS "importFingerprint" text,
  ADD COLUMN IF NOT EXISTS "rawDescription" text NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS "ledger_transaction_importFingerprint_uidx"
  ON "ledger_transaction" ("financialAccountId", "importFingerprint")
  WHERE "importFingerprint" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "import_batch" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "fileHash" text NOT NULL,
  "parser" text NOT NULL CHECK ("parser" IN ('csv', 'ofx', 'qfx', 'qif', 'camt053', 'mt940')),
  "status" text NOT NULL CHECK ("status" IN ('preview', 'committed', 'reversed', 'discarded')),
  "warnings" text NOT NULL DEFAULT '',
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "import_line" (
  "id" text PRIMARY KEY,
  "batchId" text NOT NULL REFERENCES "import_batch" ("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "sourceRow" integer NOT NULL CHECK ("sourceRow" > 0),
  "rawDescription" text NOT NULL,
  "postedOn" date NOT NULL,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" <> 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "fingerprint" text NOT NULL,
  "skipped" boolean NOT NULL DEFAULT false,
  "duplicate" boolean NOT NULL DEFAULT false,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "transactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS "import_mapping" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "dateColumn" text NOT NULL,
  "amountColumn" text NOT NULL,
  "descriptionColumn" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "import_batch_userId_idx" ON "import_batch" ("userId");
CREATE INDEX IF NOT EXISTS "import_line_batchId_idx" ON "import_line" ("batchId");
CREATE INDEX IF NOT EXISTS "import_mapping_userId_idx" ON "import_mapping" ("userId");`;

const D1_LEDGER_SQL = `-- Ledger accounts, journals, transactions, reconciliation, and audit for D1/SQLite.
-- No sample books.
CREATE TABLE IF NOT EXISTS "ledger_account" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "type" text NOT NULL CHECK ("type" IN ('asset', 'liability', 'equity', 'income', 'expense')),
  "system" integer NOT NULL DEFAULT 0,
  "systemKey" text,
  "currency" text REFERENCES "currency" ("code"),
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "financial_account" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('bank', 'cash', 'credit_card')),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "category" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('income', 'expense')),
  "parentId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "journal_entry" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "date" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('draft', 'posted', 'reversed')),
  "source" text NOT NULL,
  "memo" text NOT NULL DEFAULT '',
  "fxBaseCurrency" text REFERENCES "currency" ("code"),
  "fxQuoteCurrency" text REFERENCES "currency" ("code"),
  "fxNumerator" integer CHECK ("fxNumerator" IS NULL OR "fxNumerator" > 0),
  "fxDenominator" integer CHECK ("fxDenominator" IS NULL OR "fxDenominator" > 0),
  "fxSource" text CHECK ("fxSource" IS NULL OR "fxSource" IN ('manual', 'user_override')),
  "fxEffectiveOn" text,
  "reversedByJournalId" text REFERENCES "journal_entry" ("id") ON DELETE SET NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "posting" (
  "id" text PRIMARY KEY,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "direction" text NOT NULL CHECK ("direction" IN ('debit', 'credit')),
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code")
);

CREATE TABLE IF NOT EXISTS "ledger_transaction" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "payee" text NOT NULL DEFAULT '',
  "notes" text NOT NULL DEFAULT '',
  "originalAmountMinor" integer NOT NULL CHECK ("originalAmountMinor" > 0),
  "originalCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "transferId" text,
  "cleared" integer NOT NULL DEFAULT 0,
  "excludedFromBudget" integer NOT NULL DEFAULT 0,
  "excludedFromReport" integer NOT NULL DEFAULT 0,
  "reversed" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "ledger_transaction_split" (
  "id" text PRIMARY KEY,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "categoryId" text NOT NULL REFERENCES "category" ("id") ON DELETE CASCADE,
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code")
);

CREATE TABLE IF NOT EXISTS "reconciliation_session" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "statementDate" text NOT NULL,
  "statementBalanceMinor" integer NOT NULL,
  "statementCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "status" text NOT NULL CHECK ("status" IN ('open', 'finished')),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "audit_event" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "actor" text NOT NULL,
  "action" text NOT NULL,
  "entityType" text NOT NULL,
  "entityId" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "ledger_account_userId_idx" ON "ledger_account" ("userId");
CREATE INDEX IF NOT EXISTS "financial_account_userId_idx" ON "financial_account" ("userId");
CREATE INDEX IF NOT EXISTS "category_userId_idx" ON "category" ("userId");
CREATE INDEX IF NOT EXISTS "journal_entry_userId_idx" ON "journal_entry" ("userId");
CREATE INDEX IF NOT EXISTS "posting_journalId_idx" ON "posting" ("journalId");
CREATE INDEX IF NOT EXISTS "ledger_transaction_userId_idx" ON "ledger_transaction" ("userId");
CREATE INDEX IF NOT EXISTS "reconciliation_session_userId_idx" ON "reconciliation_session" ("userId");
CREATE INDEX IF NOT EXISTS "audit_event_userId_idx" ON "audit_event" ("userId");`;

const D1_LEDGER_DELETE_SQL = `-- SQLite cannot alter foreign keys in place. Recreate the constrained tables.
PRAGMA foreign_keys=OFF;

CREATE TABLE IF NOT EXISTS "posting_new" (
  "id" text PRIMARY KEY,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "ledgerAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "direction" text NOT NULL CHECK ("direction" IN ('debit', 'credit')),
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code")
);
INSERT INTO "posting_new" SELECT * FROM "posting";
DROP TABLE "posting";
ALTER TABLE "posting_new" RENAME TO "posting";
CREATE INDEX IF NOT EXISTS "posting_journalId_idx" ON "posting" ("journalId");

CREATE TABLE IF NOT EXISTS "ledger_transaction_new" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "payee" text NOT NULL DEFAULT '',
  "notes" text NOT NULL DEFAULT '',
  "originalAmountMinor" integer NOT NULL CHECK ("originalAmountMinor" > 0),
  "originalCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "transferId" text,
  "cleared" integer NOT NULL DEFAULT 0,
  "excludedFromBudget" integer NOT NULL DEFAULT 0,
  "excludedFromReport" integer NOT NULL DEFAULT 0,
  "reversed" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "ledger_transaction_new" SELECT * FROM "ledger_transaction";
DROP TABLE "ledger_transaction";
ALTER TABLE "ledger_transaction_new" RENAME TO "ledger_transaction";
CREATE INDEX IF NOT EXISTS "ledger_transaction_userId_idx" ON "ledger_transaction" ("userId");

CREATE TABLE IF NOT EXISTS "ledger_transaction_split_new" (
  "id" text PRIMARY KEY,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "categoryId" text NOT NULL REFERENCES "category" ("id") ON DELETE CASCADE,
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code")
);
INSERT INTO "ledger_transaction_split_new" SELECT * FROM "ledger_transaction_split";
DROP TABLE "ledger_transaction_split";
ALTER TABLE "ledger_transaction_split_new" RENAME TO "ledger_transaction_split";

CREATE TABLE IF NOT EXISTS "journal_entry_new" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "date" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('draft', 'posted', 'reversed')),
  "source" text NOT NULL,
  "memo" text NOT NULL DEFAULT '',
  "fxBaseCurrency" text REFERENCES "currency" ("code"),
  "fxQuoteCurrency" text REFERENCES "currency" ("code"),
  "fxNumerator" integer CHECK ("fxNumerator" IS NULL OR "fxNumerator" > 0),
  "fxDenominator" integer CHECK ("fxDenominator" IS NULL OR "fxDenominator" > 0),
  "fxSource" text CHECK ("fxSource" IS NULL OR "fxSource" IN ('manual', 'user_override')),
  "fxEffectiveOn" text,
  "reversedByJournalId" text REFERENCES "journal_entry" ("id") ON DELETE SET NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "journal_entry_new" SELECT * FROM "journal_entry";
DROP TABLE "journal_entry";
ALTER TABLE "journal_entry_new" RENAME TO "journal_entry";
CREATE INDEX IF NOT EXISTS "journal_entry_userId_idx" ON "journal_entry" ("userId");

PRAGMA foreign_keys=ON;`;

const D1_IMPORT_EXPORT_SQL = `-- Statement import batches, preview lines, saved CSV maps, and import origin.
-- No sample books.
ALTER TABLE "ledger_transaction" ADD COLUMN "importBatchId" text;
ALTER TABLE "ledger_transaction" ADD COLUMN "importFingerprint" text;
ALTER TABLE "ledger_transaction" ADD COLUMN "rawDescription" text NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS "ledger_transaction_importFingerprint_uidx"
  ON "ledger_transaction" ("financialAccountId", "importFingerprint")
  WHERE "importFingerprint" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "import_batch" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "fileHash" text NOT NULL,
  "parser" text NOT NULL CHECK ("parser" IN ('csv', 'ofx', 'qfx', 'qif', 'camt053', 'mt940')),
  "status" text NOT NULL CHECK ("status" IN ('preview', 'committed', 'reversed', 'discarded')),
  "warnings" text NOT NULL DEFAULT '',
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "import_line" (
  "id" text PRIMARY KEY,
  "batchId" text NOT NULL REFERENCES "import_batch" ("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "sourceRow" integer NOT NULL CHECK ("sourceRow" > 0),
  "rawDescription" text NOT NULL,
  "postedOn" text NOT NULL,
  "amountMinor" integer NOT NULL CHECK ("amountMinor" <> 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "fingerprint" text NOT NULL,
  "skipped" integer NOT NULL DEFAULT 0,
  "duplicate" integer NOT NULL DEFAULT 0,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "transactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS "import_mapping" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "dateColumn" text NOT NULL,
  "amountColumn" text NOT NULL,
  "descriptionColumn" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "import_batch_userId_idx" ON "import_batch" ("userId");
CREATE INDEX IF NOT EXISTS "import_line_batchId_idx" ON "import_line" ("batchId");
CREATE INDEX IF NOT EXISTS "import_mapping_userId_idx" ON "import_mapping" ("userId");`;

const POSTGRES_BUDGETING_SQL = `-- Budget periods, envelopes, allocations, tags, and watchlists.
-- No sample budgets.
CREATE TABLE IF NOT EXISTS "budget_period" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "startOn" date NOT NULL,
  "endOn" date NOT NULL,
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "status" text NOT NULL CHECK ("status" IN ('open', 'closed')),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("endOn" >= "startOn")
);

CREATE TABLE IF NOT EXISTS "envelope" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "rolloverMode" text NOT NULL DEFAULT 'none' CHECK ("rolloverMode" IN ('none', 'positive', 'positive_and_negative')),
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "budget_allocation" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "periodId" text NOT NULL REFERENCES "budget_period" ("id") ON DELETE CASCADE,
  "envelopeId" text NOT NULL REFERENCES "envelope" ("id") ON DELETE CASCADE,
  "allocatedMinor" bigint NOT NULL CHECK ("allocatedMinor" >= 0),
  "rolloverMinor" bigint NOT NULL DEFAULT 0,
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  UNIQUE ("periodId", "envelopeId")
);

CREATE TABLE IF NOT EXISTS "envelope_transfer" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "periodId" text NOT NULL REFERENCES "budget_period" ("id") ON DELETE CASCADE,
  "fromEnvelopeId" text NOT NULL REFERENCES "envelope" ("id") ON DELETE CASCADE,
  "toEnvelopeId" text NOT NULL REFERENCES "envelope" ("id") ON DELETE CASCADE,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "tag" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("userId", "name")
);

CREATE TABLE IF NOT EXISTS "transaction_tag" (
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "tagId" text NOT NULL REFERENCES "tag" ("id") ON DELETE CASCADE,
  PRIMARY KEY ("transactionId", "tagId")
);

CREATE TABLE IF NOT EXISTS "watchlist" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "tagId" text REFERENCES "tag" ("id") ON DELETE SET NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "payee" text,
  "periodAmountMinor" bigint CHECK ("periodAmountMinor" IS NULL OR "periodAmountMinor" >= 0),
  "currency" text REFERENCES "currency" ("code"),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "budget_period_userId_idx" ON "budget_period" ("userId");
CREATE INDEX IF NOT EXISTS "envelope_userId_idx" ON "envelope" ("userId");
CREATE INDEX IF NOT EXISTS "budget_allocation_userId_idx" ON "budget_allocation" ("userId");
CREATE INDEX IF NOT EXISTS "envelope_transfer_userId_idx" ON "envelope_transfer" ("userId");
CREATE INDEX IF NOT EXISTS "tag_userId_idx" ON "tag" ("userId");
CREATE INDEX IF NOT EXISTS "watchlist_userId_idx" ON "watchlist" ("userId");`;

const D1_BUDGETING_SQL = `-- Budget periods, envelopes, allocations, tags, and watchlists.
-- No sample budgets.
CREATE TABLE IF NOT EXISTS "budget_period" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "startOn" text NOT NULL,
  "endOn" text NOT NULL,
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "status" text NOT NULL CHECK ("status" IN ('open', 'closed')),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("endOn" >= "startOn")
);

CREATE TABLE IF NOT EXISTS "envelope" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "rolloverMode" text NOT NULL DEFAULT 'none' CHECK ("rolloverMode" IN ('none', 'positive', 'positive_and_negative')),
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "budget_allocation" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "periodId" text NOT NULL REFERENCES "budget_period" ("id") ON DELETE CASCADE,
  "envelopeId" text NOT NULL REFERENCES "envelope" ("id") ON DELETE CASCADE,
  "allocatedMinor" integer NOT NULL CHECK ("allocatedMinor" >= 0),
  "rolloverMinor" integer NOT NULL DEFAULT 0,
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  UNIQUE ("periodId", "envelopeId")
);

CREATE TABLE IF NOT EXISTS "envelope_transfer" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "periodId" text NOT NULL REFERENCES "budget_period" ("id") ON DELETE CASCADE,
  "fromEnvelopeId" text NOT NULL REFERENCES "envelope" ("id") ON DELETE CASCADE,
  "toEnvelopeId" text NOT NULL REFERENCES "envelope" ("id") ON DELETE CASCADE,
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "tag" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("userId", "name")
);

CREATE TABLE IF NOT EXISTS "transaction_tag" (
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "tagId" text NOT NULL REFERENCES "tag" ("id") ON DELETE CASCADE,
  PRIMARY KEY ("transactionId", "tagId")
);

CREATE TABLE IF NOT EXISTS "watchlist" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "tagId" text REFERENCES "tag" ("id") ON DELETE SET NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "payee" text,
  "periodAmountMinor" integer CHECK ("periodAmountMinor" IS NULL OR "periodAmountMinor" >= 0),
  "currency" text REFERENCES "currency" ("code"),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "budget_period_userId_idx" ON "budget_period" ("userId");
CREATE INDEX IF NOT EXISTS "envelope_userId_idx" ON "envelope" ("userId");
CREATE INDEX IF NOT EXISTS "budget_allocation_userId_idx" ON "budget_allocation" ("userId");
CREATE INDEX IF NOT EXISTS "envelope_transfer_userId_idx" ON "envelope_transfer" ("userId");
CREATE INDEX IF NOT EXISTS "tag_userId_idx" ON "tag" ("userId");
CREATE INDEX IF NOT EXISTS "watchlist_userId_idx" ON "watchlist" ("userId");`;

const POSTGRES_PLANNING_SQL = `-- Recurring bills, occurrences, savings goals, and loans.
-- No sample schedules.
CREATE TABLE IF NOT EXISTS "recurring_bill" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "expectedAmountMinor" bigint NOT NULL CHECK ("expectedAmountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "cadence" text NOT NULL CHECK ("cadence" IN ('weekly', 'monthly', 'yearly')),
  "nextDueOn" date NOT NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "sourceAccountId" text REFERENCES "financial_account" ("id") ON DELETE SET NULL,
  "envelopeId" text REFERENCES "envelope" ("id") ON DELETE SET NULL,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "bill_occurrence" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "billId" text NOT NULL REFERENCES "recurring_bill" ("id") ON DELETE CASCADE,
  "dueOn" date NOT NULL,
  "expectedAmountMinor" bigint NOT NULL CHECK ("expectedAmountMinor" > 0),
  "status" text NOT NULL CHECK ("status" IN ('unpaid', 'paid', 'skipped')),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  UNIQUE ("billId", "dueOn")
);

CREATE TABLE IF NOT EXISTS "savings_goal" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "targetAmountMinor" bigint NOT NULL CHECK ("targetAmountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "targetOn" date,
  "plannedContributionMinor" bigint NOT NULL CHECK ("plannedContributionMinor" >= 0),
  "envelopeId" text REFERENCES "envelope" ("id") ON DELETE SET NULL,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "goal_contribution" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "goalId" text NOT NULL REFERENCES "savings_goal" ("id") ON DELETE CASCADE,
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "loan" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "principalMinor" bigint NOT NULL CHECK ("principalMinor" > 0),
  "remainingPrincipalMinor" bigint NOT NULL CHECK ("remainingPrincipalMinor" >= 0),
  "rateNumerator" bigint NOT NULL CHECK ("rateNumerator" >= 0),
  "rateDenominator" bigint NOT NULL CHECK ("rateDenominator" > 0),
  "paymentMinor" bigint NOT NULL CHECK ("paymentMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "nextDueOn" date NOT NULL,
  "envelopeId" text REFERENCES "envelope" ("id") ON DELETE SET NULL,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "loan_payment" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "loanId" text NOT NULL REFERENCES "loan" ("id") ON DELETE CASCADE,
  "dueOn" date NOT NULL,
  "paymentMinor" bigint NOT NULL CHECK ("paymentMinor" > 0),
  "principalPortionMinor" bigint NOT NULL CHECK ("principalPortionMinor" >= 0),
  "interestPortionMinor" bigint NOT NULL CHECK ("interestPortionMinor" >= 0),
  "status" text NOT NULL CHECK ("status" IN ('unpaid', 'paid', 'skipped')),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  UNIQUE ("loanId", "dueOn")
);

CREATE INDEX IF NOT EXISTS "recurring_bill_userId_idx" ON "recurring_bill" ("userId");
CREATE INDEX IF NOT EXISTS "bill_occurrence_userId_idx" ON "bill_occurrence" ("userId");
CREATE INDEX IF NOT EXISTS "savings_goal_userId_idx" ON "savings_goal" ("userId");
CREATE INDEX IF NOT EXISTS "goal_contribution_userId_idx" ON "goal_contribution" ("userId");
CREATE INDEX IF NOT EXISTS "loan_userId_idx" ON "loan" ("userId");
CREATE INDEX IF NOT EXISTS "loan_payment_userId_idx" ON "loan_payment" ("userId");`;

const D1_PLANNING_SQL = `-- Recurring bills, occurrences, savings goals, and loans.
-- No sample schedules.
CREATE TABLE IF NOT EXISTS "recurring_bill" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "expectedAmountMinor" integer NOT NULL CHECK ("expectedAmountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "cadence" text NOT NULL CHECK ("cadence" IN ('weekly', 'monthly', 'yearly')),
  "nextDueOn" text NOT NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "sourceAccountId" text REFERENCES "financial_account" ("id") ON DELETE SET NULL,
  "envelopeId" text REFERENCES "envelope" ("id") ON DELETE SET NULL,
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "bill_occurrence" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "billId" text NOT NULL REFERENCES "recurring_bill" ("id") ON DELETE CASCADE,
  "dueOn" text NOT NULL,
  "expectedAmountMinor" integer NOT NULL CHECK ("expectedAmountMinor" > 0),
  "status" text NOT NULL CHECK ("status" IN ('unpaid', 'paid', 'skipped')),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  UNIQUE ("billId", "dueOn")
);

CREATE TABLE IF NOT EXISTS "savings_goal" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "targetAmountMinor" integer NOT NULL CHECK ("targetAmountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "targetOn" text,
  "plannedContributionMinor" integer NOT NULL CHECK ("plannedContributionMinor" >= 0),
  "envelopeId" text REFERENCES "envelope" ("id") ON DELETE SET NULL,
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "goal_contribution" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "goalId" text NOT NULL REFERENCES "savings_goal" ("id") ON DELETE CASCADE,
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "loan" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "principalMinor" integer NOT NULL CHECK ("principalMinor" > 0),
  "remainingPrincipalMinor" integer NOT NULL CHECK ("remainingPrincipalMinor" >= 0),
  "rateNumerator" integer NOT NULL CHECK ("rateNumerator" >= 0),
  "rateDenominator" integer NOT NULL CHECK ("rateDenominator" > 0),
  "paymentMinor" integer NOT NULL CHECK ("paymentMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "nextDueOn" text NOT NULL,
  "envelopeId" text REFERENCES "envelope" ("id") ON DELETE SET NULL,
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "loan_payment" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "loanId" text NOT NULL REFERENCES "loan" ("id") ON DELETE CASCADE,
  "dueOn" text NOT NULL,
  "paymentMinor" integer NOT NULL CHECK ("paymentMinor" > 0),
  "principalPortionMinor" integer NOT NULL CHECK ("principalPortionMinor" >= 0),
  "interestPortionMinor" integer NOT NULL CHECK ("interestPortionMinor" >= 0),
  "status" text NOT NULL CHECK ("status" IN ('unpaid', 'paid', 'skipped')),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  UNIQUE ("loanId", "dueOn")
);

CREATE INDEX IF NOT EXISTS "recurring_bill_userId_idx" ON "recurring_bill" ("userId");
CREATE INDEX IF NOT EXISTS "bill_occurrence_userId_idx" ON "bill_occurrence" ("userId");
CREATE INDEX IF NOT EXISTS "savings_goal_userId_idx" ON "savings_goal" ("userId");
CREATE INDEX IF NOT EXISTS "goal_contribution_userId_idx" ON "goal_contribution" ("userId");
CREATE INDEX IF NOT EXISTS "loan_userId_idx" ON "loan" ("userId");
CREATE INDEX IF NOT EXISTS "loan_payment_userId_idx" ON "loan_payment" ("userId");`;

const POSTGRES_INVESTMENTS_SQL = `-- Manual portfolios, securities, prices, lots, and benchmark series.
-- No sample holdings.
CREATE TABLE IF NOT EXISTS "investment_portfolio" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "settlementAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "investmentAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "security" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "ticker" text,
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "quantityScale" bigint NOT NULL DEFAULT 1000000 CHECK ("quantityScale" = 1000000),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "security_user_ticker_idx"
  ON "security" ("userId", "ticker")
  WHERE "ticker" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "security_price" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "securityId" text NOT NULL REFERENCES "security" ("id") ON DELETE CASCADE,
  "effectiveOn" date NOT NULL,
  "numerator" bigint NOT NULL CHECK ("numerator" > 0),
  "denominator" bigint NOT NULL CHECK ("denominator" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "source" text NOT NULL CHECK ("source" IN ('manual', 'csv_import')),
  "recordedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "investment_transaction" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "portfolioId" text NOT NULL REFERENCES "investment_portfolio" ("id") ON DELETE CASCADE,
  "securityId" text REFERENCES "security" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('buy', 'sell', 'dividend', 'fee', 'split')),
  "tradeOn" date NOT NULL,
  "quantityScale" bigint NOT NULL DEFAULT 0 CHECK ("quantityScale" >= 0),
  "cashAmountMinor" bigint NOT NULL DEFAULT 0 CHECK ("cashAmountMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "splitNumerator" bigint,
  "splitDenominator" bigint,
  "journalId" text REFERENCES "journal_entry" ("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "holding_lot" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "portfolioId" text NOT NULL REFERENCES "investment_portfolio" ("id") ON DELETE CASCADE,
  "securityId" text NOT NULL REFERENCES "security" ("id") ON DELETE CASCADE,
  "openedByTransactionId" text NOT NULL REFERENCES "investment_transaction" ("id") ON DELETE CASCADE,
  "originalQuantityScale" bigint NOT NULL CHECK ("originalQuantityScale" > 0),
  "remainingQuantityScale" bigint NOT NULL CHECK ("remainingQuantityScale" >= 0),
  "remainingCostMinor" bigint NOT NULL CHECK ("remainingCostMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "openedOn" date NOT NULL
);

CREATE TABLE IF NOT EXISTS "benchmark_series" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "benchmark_point" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "seriesId" text NOT NULL REFERENCES "benchmark_series" ("id") ON DELETE CASCADE,
  "effectiveOn" date NOT NULL,
  "value" bigint NOT NULL CHECK ("value" > 0),
  UNIQUE ("seriesId", "effectiveOn")
);

CREATE INDEX IF NOT EXISTS "investment_portfolio_userId_idx" ON "investment_portfolio" ("userId");
CREATE INDEX IF NOT EXISTS "security_userId_idx" ON "security" ("userId");
CREATE INDEX IF NOT EXISTS "security_price_userId_idx" ON "security_price" ("userId");
CREATE INDEX IF NOT EXISTS "investment_transaction_userId_idx" ON "investment_transaction" ("userId");
CREATE INDEX IF NOT EXISTS "holding_lot_userId_idx" ON "holding_lot" ("userId");
CREATE INDEX IF NOT EXISTS "benchmark_series_userId_idx" ON "benchmark_series" ("userId");
CREATE INDEX IF NOT EXISTS "benchmark_point_userId_idx" ON "benchmark_point" ("userId");`;

const D1_INVESTMENTS_SQL = `-- Manual portfolios, securities, prices, lots, and benchmark series for D1/SQLite.
-- No sample holdings.
CREATE TABLE IF NOT EXISTS "investment_portfolio" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "settlementAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "investmentAccountId" text NOT NULL REFERENCES "ledger_account" ("id") ON DELETE CASCADE,
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "security" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "ticker" text,
  "quoteCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "quantityScale" integer NOT NULL DEFAULT 1000000 CHECK ("quantityScale" = 1000000),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "security_user_ticker_idx"
  ON "security" ("userId", "ticker")
  WHERE "ticker" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "security_price" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "securityId" text NOT NULL REFERENCES "security" ("id") ON DELETE CASCADE,
  "effectiveOn" text NOT NULL,
  "numerator" integer NOT NULL CHECK ("numerator" > 0),
  "denominator" integer NOT NULL CHECK ("denominator" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "source" text NOT NULL CHECK ("source" IN ('manual', 'csv_import')),
  "recordedAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "investment_transaction" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "portfolioId" text NOT NULL REFERENCES "investment_portfolio" ("id") ON DELETE CASCADE,
  "securityId" text REFERENCES "security" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('buy', 'sell', 'dividend', 'fee', 'split')),
  "tradeOn" text NOT NULL,
  "quantityScale" integer NOT NULL DEFAULT 0 CHECK ("quantityScale" >= 0),
  "cashAmountMinor" integer NOT NULL DEFAULT 0 CHECK ("cashAmountMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "splitNumerator" integer,
  "splitDenominator" integer,
  "journalId" text REFERENCES "journal_entry" ("id") ON DELETE SET NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "holding_lot" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "portfolioId" text NOT NULL REFERENCES "investment_portfolio" ("id") ON DELETE CASCADE,
  "securityId" text NOT NULL REFERENCES "security" ("id") ON DELETE CASCADE,
  "openedByTransactionId" text NOT NULL REFERENCES "investment_transaction" ("id") ON DELETE CASCADE,
  "originalQuantityScale" integer NOT NULL CHECK ("originalQuantityScale" > 0),
  "remainingQuantityScale" integer NOT NULL CHECK ("remainingQuantityScale" >= 0),
  "remainingCostMinor" integer NOT NULL CHECK ("remainingCostMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "openedOn" text NOT NULL
);

CREATE TABLE IF NOT EXISTS "benchmark_series" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "benchmark_point" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "seriesId" text NOT NULL REFERENCES "benchmark_series" ("id") ON DELETE CASCADE,
  "effectiveOn" text NOT NULL,
  "value" integer NOT NULL CHECK ("value" > 0),
  UNIQUE ("seriesId", "effectiveOn")
);

CREATE INDEX IF NOT EXISTS "investment_portfolio_userId_idx" ON "investment_portfolio" ("userId");
CREATE INDEX IF NOT EXISTS "security_userId_idx" ON "security" ("userId");
CREATE INDEX IF NOT EXISTS "security_price_userId_idx" ON "security_price" ("userId");
CREATE INDEX IF NOT EXISTS "investment_transaction_userId_idx" ON "investment_transaction" ("userId");
CREATE INDEX IF NOT EXISTS "holding_lot_userId_idx" ON "holding_lot" ("userId");
CREATE INDEX IF NOT EXISTS "benchmark_series_userId_idx" ON "benchmark_series" ("userId");
CREATE INDEX IF NOT EXISTS "benchmark_point_userId_idx" ON "benchmark_point" ("userId");`;

const POSTGRES_BUSINESS_SQL = `-- Business profiles, clients, invoices, mileage, and tax-rate tables.
-- No sample clients or invoices.
CREATE TABLE IF NOT EXISTS "business_profile" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "notes" text NOT NULL DEFAULT '',
  "defaultCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "business_account_link" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  UNIQUE ("financialAccountId")
);

CREATE TABLE IF NOT EXISTS "business_client" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "contactNote" text NOT NULL DEFAULT '',
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "business_invoice" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "clientId" text NOT NULL REFERENCES "business_client" ("id") ON DELETE RESTRICT,
  "issuedOn" date NOT NULL,
  "dueOn" date,
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "totalMinor" bigint NOT NULL CHECK ("totalMinor" > 0),
  "status" text NOT NULL CHECK ("status" IN ('draft', 'sent', 'paid', 'void')),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "business_invoice_line" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "invoiceId" text NOT NULL REFERENCES "business_invoice" ("id") ON DELETE CASCADE,
  "description" text NOT NULL,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0)
);

CREATE TABLE IF NOT EXISTS "mileage_record" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "tripOn" date NOT NULL,
  "distanceMetres" bigint NOT NULL CHECK ("distanceMetres" > 0),
  "purpose" text NOT NULL,
  "clientId" text REFERENCES "business_client" ("id") ON DELETE SET NULL,
  "rateMinorPerKilometre" bigint CHECK ("rateMinorPerKilometre" IS NULL OR "rateMinorPerKilometre" > 0),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "tax_rate_table" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "jurisdiction" text NOT NULL,
  "yearOfAssessment" text NOT NULL,
  "effectiveOn" date NOT NULL,
  "sourceCitation" text NOT NULL,
  "personalReliefMinor" bigint NOT NULL CHECK ("personalReliefMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("userId", "yearOfAssessment")
);

CREATE TABLE IF NOT EXISTS "tax_rate_band" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "taxRateTableId" text NOT NULL REFERENCES "tax_rate_table" ("id") ON DELETE CASCADE,
  "thresholdMinor" bigint NOT NULL CHECK ("thresholdMinor" >= 0),
  "rateBps" integer NOT NULL CHECK ("rateBps" >= 0)
);

CREATE INDEX IF NOT EXISTS "business_profile_userId_idx" ON "business_profile" ("userId");
CREATE INDEX IF NOT EXISTS "business_account_link_userId_idx" ON "business_account_link" ("userId");
CREATE INDEX IF NOT EXISTS "business_client_userId_idx" ON "business_client" ("userId");
CREATE INDEX IF NOT EXISTS "business_invoice_userId_idx" ON "business_invoice" ("userId");
CREATE INDEX IF NOT EXISTS "business_invoice_line_userId_idx" ON "business_invoice_line" ("userId");
CREATE INDEX IF NOT EXISTS "mileage_record_userId_idx" ON "mileage_record" ("userId");
CREATE INDEX IF NOT EXISTS "tax_rate_table_userId_idx" ON "tax_rate_table" ("userId");
CREATE INDEX IF NOT EXISTS "tax_rate_band_userId_idx" ON "tax_rate_band" ("userId");`;

const POSTGRES_INTELLIGENCE_SQL = `-- Merchants, categorisation rules, corrections, and health-score snapshots.
-- No sample merchants or rules.
CREATE TABLE IF NOT EXISTS "merchant" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "displayName" text NOT NULL,
  "archived" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "merchant_alias" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "merchantId" text NOT NULL REFERENCES "merchant" ("id") ON DELETE CASCADE,
  "matchText" text NOT NULL,
  UNIQUE ("userId", "matchText")
);

CREATE TABLE IF NOT EXISTS "categorisation_rule" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "priority" integer NOT NULL,
  "enabled" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "categorisation_rule_condition" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "ruleId" text NOT NULL REFERENCES "categorisation_rule" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('payee_equals', 'payee_contains', 'description_equals', 'description_contains', 'account', 'amount_range', 'uncategorised')),
  "matchText" text NOT NULL DEFAULT '',
  "accountId" text REFERENCES "financial_account" ("id") ON DELETE SET NULL,
  "minMinor" bigint,
  "maxMinor" bigint
);

CREATE TABLE IF NOT EXISTS "categorisation_rule_action" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "ruleId" text NOT NULL REFERENCES "categorisation_rule" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('set_merchant', 'set_category', 'add_tag')),
  "merchantId" text REFERENCES "merchant" ("id") ON DELETE SET NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "tagId" text REFERENCES "tag" ("id") ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS "transaction_merchant" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "merchantId" text NOT NULL REFERENCES "merchant" ("id") ON DELETE CASCADE,
  UNIQUE ("transactionId")
);

CREATE TABLE IF NOT EXISTS "category_correction" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "fromCategoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "toCategoryId" text NOT NULL REFERENCES "category" ("id") ON DELETE CASCADE,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "health_score_snapshot" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "scoredOn" date NOT NULL,
  "scoreBps" integer,
  "explanation" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "merchant_userId_idx" ON "merchant" ("userId");
CREATE INDEX IF NOT EXISTS "merchant_alias_userId_idx" ON "merchant_alias" ("userId");
CREATE INDEX IF NOT EXISTS "categorisation_rule_userId_idx" ON "categorisation_rule" ("userId");
CREATE INDEX IF NOT EXISTS "categorisation_rule_condition_userId_idx" ON "categorisation_rule_condition" ("userId");
CREATE INDEX IF NOT EXISTS "categorisation_rule_action_userId_idx" ON "categorisation_rule_action" ("userId");
CREATE INDEX IF NOT EXISTS "transaction_merchant_userId_idx" ON "transaction_merchant" ("userId");
CREATE INDEX IF NOT EXISTS "category_correction_userId_idx" ON "category_correction" ("userId");
CREATE INDEX IF NOT EXISTS "health_score_snapshot_userId_idx" ON "health_score_snapshot" ("userId");

ALTER TABLE "import_line" ADD COLUMN IF NOT EXISTS "merchantId" text REFERENCES "merchant" ("id") ON DELETE SET NULL;`;

const D1_BUSINESS_SQL = `-- Business profiles, clients, invoices, mileage, and tax-rate tables for D1/SQLite.
-- No sample clients or invoices.
CREATE TABLE IF NOT EXISTS "business_profile" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "notes" text NOT NULL DEFAULT '',
  "defaultCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "business_account_link" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  UNIQUE ("financialAccountId")
);

CREATE TABLE IF NOT EXISTS "business_client" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "contactNote" text NOT NULL DEFAULT '',
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "business_invoice" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "clientId" text NOT NULL REFERENCES "business_client" ("id") ON DELETE RESTRICT,
  "issuedOn" text NOT NULL,
  "dueOn" text,
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "totalMinor" integer NOT NULL CHECK ("totalMinor" > 0),
  "status" text NOT NULL CHECK ("status" IN ('draft', 'sent', 'paid', 'void')),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "business_invoice_line" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "invoiceId" text NOT NULL REFERENCES "business_invoice" ("id") ON DELETE CASCADE,
  "description" text NOT NULL,
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0)
);

CREATE TABLE IF NOT EXISTS "mileage_record" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "businessId" text NOT NULL REFERENCES "business_profile" ("id") ON DELETE CASCADE,
  "tripOn" text NOT NULL,
  "distanceMetres" integer NOT NULL CHECK ("distanceMetres" > 0),
  "purpose" text NOT NULL,
  "clientId" text REFERENCES "business_client" ("id") ON DELETE SET NULL,
  "rateMinorPerKilometre" integer CHECK ("rateMinorPerKilometre" IS NULL OR "rateMinorPerKilometre" > 0),
  "linkedTransactionId" text REFERENCES "ledger_transaction" ("id") ON DELETE SET NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "tax_rate_table" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "jurisdiction" text NOT NULL,
  "yearOfAssessment" text NOT NULL,
  "effectiveOn" text NOT NULL,
  "sourceCitation" text NOT NULL,
  "personalReliefMinor" integer NOT NULL CHECK ("personalReliefMinor" >= 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("userId", "yearOfAssessment")
);

CREATE TABLE IF NOT EXISTS "tax_rate_band" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "taxRateTableId" text NOT NULL REFERENCES "tax_rate_table" ("id") ON DELETE CASCADE,
  "thresholdMinor" integer NOT NULL CHECK ("thresholdMinor" >= 0),
  "rateBps" integer NOT NULL CHECK ("rateBps" >= 0)
);

CREATE INDEX IF NOT EXISTS "business_profile_userId_idx" ON "business_profile" ("userId");
CREATE INDEX IF NOT EXISTS "business_account_link_userId_idx" ON "business_account_link" ("userId");
CREATE INDEX IF NOT EXISTS "business_client_userId_idx" ON "business_client" ("userId");
CREATE INDEX IF NOT EXISTS "business_invoice_userId_idx" ON "business_invoice" ("userId");
CREATE INDEX IF NOT EXISTS "business_invoice_line_userId_idx" ON "business_invoice_line" ("userId");
CREATE INDEX IF NOT EXISTS "mileage_record_userId_idx" ON "mileage_record" ("userId");
CREATE INDEX IF NOT EXISTS "tax_rate_table_userId_idx" ON "tax_rate_table" ("userId");
CREATE INDEX IF NOT EXISTS "tax_rate_band_userId_idx" ON "tax_rate_band" ("userId");`;

const D1_INTELLIGENCE_SQL = `-- Merchants, categorisation rules, corrections, and health-score snapshots for D1/SQLite.
-- No sample merchants or rules.
CREATE TABLE IF NOT EXISTS "merchant" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "displayName" text NOT NULL,
  "archived" integer NOT NULL DEFAULT 0,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "merchant_alias" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "merchantId" text NOT NULL REFERENCES "merchant" ("id") ON DELETE CASCADE,
  "matchText" text NOT NULL,
  UNIQUE ("userId", "matchText")
);

CREATE TABLE IF NOT EXISTS "categorisation_rule" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "priority" integer NOT NULL,
  "enabled" integer NOT NULL DEFAULT 1,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "categorisation_rule_condition" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "ruleId" text NOT NULL REFERENCES "categorisation_rule" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('payee_equals', 'payee_contains', 'description_equals', 'description_contains', 'account', 'amount_range', 'uncategorised')),
  "matchText" text NOT NULL DEFAULT '',
  "accountId" text REFERENCES "financial_account" ("id") ON DELETE SET NULL,
  "minMinor" integer,
  "maxMinor" integer
);

CREATE TABLE IF NOT EXISTS "categorisation_rule_action" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "ruleId" text NOT NULL REFERENCES "categorisation_rule" ("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('set_merchant', 'set_category', 'add_tag')),
  "merchantId" text REFERENCES "merchant" ("id") ON DELETE SET NULL,
  "categoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "tagId" text REFERENCES "tag" ("id") ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS "transaction_merchant" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "merchantId" text NOT NULL REFERENCES "merchant" ("id") ON DELETE CASCADE,
  UNIQUE ("transactionId")
);

CREATE TABLE IF NOT EXISTS "category_correction" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "fromCategoryId" text REFERENCES "category" ("id") ON DELETE SET NULL,
  "toCategoryId" text NOT NULL REFERENCES "category" ("id") ON DELETE CASCADE,
  "journalId" text NOT NULL REFERENCES "journal_entry" ("id") ON DELETE CASCADE,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "health_score_snapshot" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "scoredOn" text NOT NULL,
  "scoreBps" integer,
  "explanation" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "merchant_userId_idx" ON "merchant" ("userId");
CREATE INDEX IF NOT EXISTS "merchant_alias_userId_idx" ON "merchant_alias" ("userId");
CREATE INDEX IF NOT EXISTS "categorisation_rule_userId_idx" ON "categorisation_rule" ("userId");
CREATE INDEX IF NOT EXISTS "categorisation_rule_condition_userId_idx" ON "categorisation_rule_condition" ("userId");
CREATE INDEX IF NOT EXISTS "categorisation_rule_action_userId_idx" ON "categorisation_rule_action" ("userId");
CREATE INDEX IF NOT EXISTS "transaction_merchant_userId_idx" ON "transaction_merchant" ("userId");
CREATE INDEX IF NOT EXISTS "category_correction_userId_idx" ON "category_correction" ("userId");
CREATE INDEX IF NOT EXISTS "health_score_snapshot_userId_idx" ON "health_score_snapshot" ("userId");

ALTER TABLE "import_line" ADD COLUMN "merchantId" text REFERENCES "merchant" ("id") ON DELETE SET NULL;`;

const POSTGRES_HOUSEHOLD_SQL = `-- Households, memberships, invitations, comments, and workspace backfill.

-- No sample households.

CREATE TABLE IF NOT EXISTS "workspace" (
  "id" text PRIMARY KEY,
  "kind" text NOT NULL CHECK ("kind" IN ('personal', 'household')),
  "name" text NOT NULL,
  "ownerUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "revision" integer NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "workspace_personal_owner_uidx"
  ON "workspace" ("ownerUserId")
  WHERE "kind" = 'personal';

CREATE TABLE IF NOT EXISTS "workspace_membership" (
  "id" text PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "role" text NOT NULL CHECK ("role" IN ('owner', 'administrator', 'editor', 'viewer')),
  "revision" integer NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("workspaceId", "userId")
);

CREATE TABLE IF NOT EXISTS "workspace_invitation" (
  "id" text PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "inviteeEmail" text NOT NULL,
  "role" text NOT NULL CHECK ("role" IN ('administrator', 'editor', 'viewer')),
  "tokenHash" text NOT NULL UNIQUE,
  "expiresAt" timestamptz NOT NULL,
  "acceptedAt" timestamptz,
  "revokedAt" timestamptz,
  "invitedByUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "revision" integer NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "transaction_comment" (
  "id" text PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "authorUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "body" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "workspace_ownerUserId_idx" ON "workspace" ("ownerUserId");

CREATE INDEX IF NOT EXISTS "workspace_membership_userId_idx" ON "workspace_membership" ("userId");

CREATE INDEX IF NOT EXISTS "workspace_invitation_workspaceId_idx" ON "workspace_invitation" ("workspaceId");

CREATE INDEX IF NOT EXISTS "transaction_comment_transactionId_idx" ON "transaction_comment" ("transactionId");

INSERT INTO "workspace" (id, kind, name, "ownerUserId")
SELECT 'personal-' || id, 'personal', 'Personal', id FROM "user"
ON CONFLICT (id) DO NOTHING;

INSERT INTO "workspace_membership" (id, "workspaceId", "userId", role)
SELECT 'membership-personal-' || id, 'personal-' || id, id, 'owner' FROM "user"
ON CONFLICT ("workspaceId", "userId") DO NOTHING;

ALTER TABLE "ledger_account" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "ledger_account" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "ledger_account_workspaceId_idx" ON "ledger_account" ("workspaceId");

ALTER TABLE "financial_account" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "financial_account" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "financial_account_workspaceId_idx" ON "financial_account" ("workspaceId");

ALTER TABLE "category" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "category" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "category_workspaceId_idx" ON "category" ("workspaceId");

ALTER TABLE "journal_entry" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "journal_entry" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "journal_entry_workspaceId_idx" ON "journal_entry" ("workspaceId");

ALTER TABLE "ledger_transaction" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "ledger_transaction" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "ledger_transaction_workspaceId_idx" ON "ledger_transaction" ("workspaceId");

ALTER TABLE "reconciliation_session" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "reconciliation_session" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "reconciliation_session_workspaceId_idx" ON "reconciliation_session" ("workspaceId");

ALTER TABLE "audit_event" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "audit_event" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "audit_event_workspaceId_idx" ON "audit_event" ("workspaceId");

ALTER TABLE "import_batch" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "import_batch" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "import_batch_workspaceId_idx" ON "import_batch" ("workspaceId");

ALTER TABLE "import_line" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "import_line" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "import_line_workspaceId_idx" ON "import_line" ("workspaceId");

ALTER TABLE "import_mapping" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "import_mapping" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "import_mapping_workspaceId_idx" ON "import_mapping" ("workspaceId");

ALTER TABLE "budget_period" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "budget_period" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "budget_period_workspaceId_idx" ON "budget_period" ("workspaceId");

ALTER TABLE "envelope" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "envelope" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "envelope_workspaceId_idx" ON "envelope" ("workspaceId");

ALTER TABLE "budget_allocation" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "budget_allocation" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "budget_allocation_workspaceId_idx" ON "budget_allocation" ("workspaceId");

ALTER TABLE "envelope_transfer" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "envelope_transfer" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "envelope_transfer_workspaceId_idx" ON "envelope_transfer" ("workspaceId");

ALTER TABLE "tag" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "tag" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "tag_workspaceId_idx" ON "tag" ("workspaceId");

ALTER TABLE "transaction_tag" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "transaction_tag" AS tt
SET "workspaceId" = t."workspaceId"
FROM "tag" AS t
WHERE t.id = tt."tagId" AND tt."workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "transaction_tag_workspaceId_idx" ON "transaction_tag" ("workspaceId");

ALTER TABLE "watchlist" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "watchlist" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "watchlist_workspaceId_idx" ON "watchlist" ("workspaceId");

ALTER TABLE "recurring_bill" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "recurring_bill" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "recurring_bill_workspaceId_idx" ON "recurring_bill" ("workspaceId");

ALTER TABLE "bill_occurrence" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "bill_occurrence" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "bill_occurrence_workspaceId_idx" ON "bill_occurrence" ("workspaceId");

ALTER TABLE "savings_goal" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "savings_goal" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "savings_goal_workspaceId_idx" ON "savings_goal" ("workspaceId");

ALTER TABLE "goal_contribution" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "goal_contribution" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "goal_contribution_workspaceId_idx" ON "goal_contribution" ("workspaceId");

ALTER TABLE "loan" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "loan" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "loan_workspaceId_idx" ON "loan" ("workspaceId");

ALTER TABLE "loan_payment" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "loan_payment" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "loan_payment_workspaceId_idx" ON "loan_payment" ("workspaceId");

ALTER TABLE "investment_portfolio" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "investment_portfolio" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "investment_portfolio_workspaceId_idx" ON "investment_portfolio" ("workspaceId");

ALTER TABLE "security" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "security" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "security_workspaceId_idx" ON "security" ("workspaceId");

ALTER TABLE "security_price" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "security_price" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "security_price_workspaceId_idx" ON "security_price" ("workspaceId");

ALTER TABLE "investment_transaction" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "investment_transaction" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "investment_transaction_workspaceId_idx" ON "investment_transaction" ("workspaceId");

ALTER TABLE "holding_lot" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "holding_lot" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "holding_lot_workspaceId_idx" ON "holding_lot" ("workspaceId");

ALTER TABLE "benchmark_series" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "benchmark_series" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "benchmark_series_workspaceId_idx" ON "benchmark_series" ("workspaceId");

ALTER TABLE "benchmark_point" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "benchmark_point" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "benchmark_point_workspaceId_idx" ON "benchmark_point" ("workspaceId");

ALTER TABLE "business_profile" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_profile" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_profile_workspaceId_idx" ON "business_profile" ("workspaceId");

ALTER TABLE "business_account_link" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_account_link" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_account_link_workspaceId_idx" ON "business_account_link" ("workspaceId");

ALTER TABLE "business_client" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_client" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_client_workspaceId_idx" ON "business_client" ("workspaceId");

ALTER TABLE "business_invoice" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_invoice" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_invoice_workspaceId_idx" ON "business_invoice" ("workspaceId");

ALTER TABLE "business_invoice_line" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_invoice_line" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_invoice_line_workspaceId_idx" ON "business_invoice_line" ("workspaceId");

ALTER TABLE "mileage_record" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "mileage_record" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "mileage_record_workspaceId_idx" ON "mileage_record" ("workspaceId");

ALTER TABLE "tax_rate_table" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "tax_rate_table" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "tax_rate_table_workspaceId_idx" ON "tax_rate_table" ("workspaceId");

ALTER TABLE "tax_rate_band" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "tax_rate_band" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "tax_rate_band_workspaceId_idx" ON "tax_rate_band" ("workspaceId");

ALTER TABLE "merchant" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "merchant" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "merchant_workspaceId_idx" ON "merchant" ("workspaceId");

ALTER TABLE "merchant_alias" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "merchant_alias" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "merchant_alias_workspaceId_idx" ON "merchant_alias" ("workspaceId");

ALTER TABLE "categorisation_rule" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "categorisation_rule" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "categorisation_rule_workspaceId_idx" ON "categorisation_rule" ("workspaceId");

ALTER TABLE "categorisation_rule_condition" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "categorisation_rule_condition" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "categorisation_rule_condition_workspaceId_idx" ON "categorisation_rule_condition" ("workspaceId");

ALTER TABLE "categorisation_rule_action" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "categorisation_rule_action" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "categorisation_rule_action_workspaceId_idx" ON "categorisation_rule_action" ("workspaceId");

ALTER TABLE "transaction_merchant" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "transaction_merchant" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "transaction_merchant_workspaceId_idx" ON "transaction_merchant" ("workspaceId");

ALTER TABLE "category_correction" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "category_correction" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "category_correction_workspaceId_idx" ON "category_correction" ("workspaceId");

ALTER TABLE "health_score_snapshot" ADD COLUMN IF NOT EXISTS "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "health_score_snapshot" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "health_score_snapshot_workspaceId_idx" ON "health_score_snapshot" ("workspaceId");
`;

const D1_HOUSEHOLD_SQL = `-- Households, memberships, invitations, comments, and workspace backfill for D1/SQLite.

-- No sample households.

CREATE TABLE IF NOT EXISTS "workspace" (
  "id" text PRIMARY KEY,
  "kind" text NOT NULL CHECK ("kind" IN ('personal', 'household')),
  "name" text NOT NULL,
  "ownerUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "revision" integer NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "workspace_personal_owner_uidx"
  ON "workspace" ("ownerUserId")
  WHERE "kind" = 'personal';

CREATE TABLE IF NOT EXISTS "workspace_membership" (
  "id" text PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "role" text NOT NULL CHECK ("role" IN ('owner', 'administrator', 'editor', 'viewer')),
  "revision" integer NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("workspaceId", "userId")
);

CREATE TABLE IF NOT EXISTS "workspace_invitation" (
  "id" text PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "inviteeEmail" text NOT NULL,
  "role" text NOT NULL CHECK ("role" IN ('administrator', 'editor', 'viewer')),
  "tokenHash" text NOT NULL UNIQUE,
  "expiresAt" text NOT NULL,
  "acceptedAt" text,
  "revokedAt" text,
  "invitedByUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "revision" integer NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "transaction_comment" (
  "id" text PRIMARY KEY,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "transactionId" text NOT NULL REFERENCES "ledger_transaction" ("id") ON DELETE CASCADE,
  "authorUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "body" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "workspace_ownerUserId_idx" ON "workspace" ("ownerUserId");

CREATE INDEX IF NOT EXISTS "workspace_membership_userId_idx" ON "workspace_membership" ("userId");

CREATE INDEX IF NOT EXISTS "workspace_invitation_workspaceId_idx" ON "workspace_invitation" ("workspaceId");

CREATE INDEX IF NOT EXISTS "transaction_comment_transactionId_idx" ON "transaction_comment" ("transactionId");

INSERT OR IGNORE INTO "workspace" (id, kind, name, "ownerUserId")
SELECT 'personal-' || id, 'personal', 'Personal', id FROM "user";

INSERT OR IGNORE INTO "workspace_membership" (id, "workspaceId", "userId", role)
SELECT 'membership-personal-' || id, 'personal-' || id, id, 'owner' FROM "user";

ALTER TABLE "ledger_account" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "ledger_account" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "ledger_account_workspaceId_idx" ON "ledger_account" ("workspaceId");

ALTER TABLE "financial_account" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "financial_account" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "financial_account_workspaceId_idx" ON "financial_account" ("workspaceId");

ALTER TABLE "category" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "category" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "category_workspaceId_idx" ON "category" ("workspaceId");

ALTER TABLE "journal_entry" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "journal_entry" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "journal_entry_workspaceId_idx" ON "journal_entry" ("workspaceId");

ALTER TABLE "ledger_transaction" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "ledger_transaction" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "ledger_transaction_workspaceId_idx" ON "ledger_transaction" ("workspaceId");

ALTER TABLE "reconciliation_session" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "reconciliation_session" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "reconciliation_session_workspaceId_idx" ON "reconciliation_session" ("workspaceId");

ALTER TABLE "audit_event" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "audit_event" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "audit_event_workspaceId_idx" ON "audit_event" ("workspaceId");

ALTER TABLE "import_batch" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "import_batch" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "import_batch_workspaceId_idx" ON "import_batch" ("workspaceId");

ALTER TABLE "import_line" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "import_line" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "import_line_workspaceId_idx" ON "import_line" ("workspaceId");

ALTER TABLE "import_mapping" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "import_mapping" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "import_mapping_workspaceId_idx" ON "import_mapping" ("workspaceId");

ALTER TABLE "budget_period" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "budget_period" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "budget_period_workspaceId_idx" ON "budget_period" ("workspaceId");

ALTER TABLE "envelope" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "envelope" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "envelope_workspaceId_idx" ON "envelope" ("workspaceId");

ALTER TABLE "budget_allocation" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "budget_allocation" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "budget_allocation_workspaceId_idx" ON "budget_allocation" ("workspaceId");

ALTER TABLE "envelope_transfer" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "envelope_transfer" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "envelope_transfer_workspaceId_idx" ON "envelope_transfer" ("workspaceId");

ALTER TABLE "tag" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "tag" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "tag_workspaceId_idx" ON "tag" ("workspaceId");

ALTER TABLE "transaction_tag" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "transaction_tag" AS tt
SET "workspaceId" = t."workspaceId"
FROM "tag" AS t
WHERE t.id = tt."tagId" AND tt."workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "transaction_tag_workspaceId_idx" ON "transaction_tag" ("workspaceId");

ALTER TABLE "watchlist" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "watchlist" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "watchlist_workspaceId_idx" ON "watchlist" ("workspaceId");

ALTER TABLE "recurring_bill" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "recurring_bill" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "recurring_bill_workspaceId_idx" ON "recurring_bill" ("workspaceId");

ALTER TABLE "bill_occurrence" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "bill_occurrence" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "bill_occurrence_workspaceId_idx" ON "bill_occurrence" ("workspaceId");

ALTER TABLE "savings_goal" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "savings_goal" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "savings_goal_workspaceId_idx" ON "savings_goal" ("workspaceId");

ALTER TABLE "goal_contribution" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "goal_contribution" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "goal_contribution_workspaceId_idx" ON "goal_contribution" ("workspaceId");

ALTER TABLE "loan" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "loan" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "loan_workspaceId_idx" ON "loan" ("workspaceId");

ALTER TABLE "loan_payment" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "loan_payment" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "loan_payment_workspaceId_idx" ON "loan_payment" ("workspaceId");

ALTER TABLE "investment_portfolio" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "investment_portfolio" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "investment_portfolio_workspaceId_idx" ON "investment_portfolio" ("workspaceId");

ALTER TABLE "security" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "security" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "security_workspaceId_idx" ON "security" ("workspaceId");

ALTER TABLE "security_price" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "security_price" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "security_price_workspaceId_idx" ON "security_price" ("workspaceId");

ALTER TABLE "investment_transaction" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "investment_transaction" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "investment_transaction_workspaceId_idx" ON "investment_transaction" ("workspaceId");

ALTER TABLE "holding_lot" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "holding_lot" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "holding_lot_workspaceId_idx" ON "holding_lot" ("workspaceId");

ALTER TABLE "benchmark_series" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "benchmark_series" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "benchmark_series_workspaceId_idx" ON "benchmark_series" ("workspaceId");

ALTER TABLE "benchmark_point" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "benchmark_point" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "benchmark_point_workspaceId_idx" ON "benchmark_point" ("workspaceId");

ALTER TABLE "business_profile" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_profile" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_profile_workspaceId_idx" ON "business_profile" ("workspaceId");

ALTER TABLE "business_account_link" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_account_link" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_account_link_workspaceId_idx" ON "business_account_link" ("workspaceId");

ALTER TABLE "business_client" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_client" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_client_workspaceId_idx" ON "business_client" ("workspaceId");

ALTER TABLE "business_invoice" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_invoice" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_invoice_workspaceId_idx" ON "business_invoice" ("workspaceId");

ALTER TABLE "business_invoice_line" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "business_invoice_line" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "business_invoice_line_workspaceId_idx" ON "business_invoice_line" ("workspaceId");

ALTER TABLE "mileage_record" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "mileage_record" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "mileage_record_workspaceId_idx" ON "mileage_record" ("workspaceId");

ALTER TABLE "tax_rate_table" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "tax_rate_table" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "tax_rate_table_workspaceId_idx" ON "tax_rate_table" ("workspaceId");

ALTER TABLE "tax_rate_band" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "tax_rate_band" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "tax_rate_band_workspaceId_idx" ON "tax_rate_band" ("workspaceId");

ALTER TABLE "merchant" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "merchant" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "merchant_workspaceId_idx" ON "merchant" ("workspaceId");

ALTER TABLE "merchant_alias" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "merchant_alias" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "merchant_alias_workspaceId_idx" ON "merchant_alias" ("workspaceId");

ALTER TABLE "categorisation_rule" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "categorisation_rule" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "categorisation_rule_workspaceId_idx" ON "categorisation_rule" ("workspaceId");

ALTER TABLE "categorisation_rule_condition" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "categorisation_rule_condition" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "categorisation_rule_condition_workspaceId_idx" ON "categorisation_rule_condition" ("workspaceId");

ALTER TABLE "categorisation_rule_action" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "categorisation_rule_action" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "categorisation_rule_action_workspaceId_idx" ON "categorisation_rule_action" ("workspaceId");

ALTER TABLE "transaction_merchant" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "transaction_merchant" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "transaction_merchant_workspaceId_idx" ON "transaction_merchant" ("workspaceId");

ALTER TABLE "category_correction" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "category_correction" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "category_correction_workspaceId_idx" ON "category_correction" ("workspaceId");

ALTER TABLE "health_score_snapshot" ADD COLUMN "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE;

UPDATE "health_score_snapshot" SET "workspaceId" = 'personal-' || "userId" WHERE "workspaceId" IS NULL;

CREATE INDEX IF NOT EXISTS "health_score_snapshot_workspaceId_idx" ON "health_score_snapshot" ("workspaceId");
`;

const POSTGRES_DEVELOPER_PLATFORM_SQL = `-- Hashed API keys, webhook endpoints, and webhook event logs.

-- No sample keys or webhooks.

CREATE TABLE IF NOT EXISTS "api_key" (
  "id" text PRIMARY KEY,
  "ownerUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "prefix" text NOT NULL,
  "keyHash" text NOT NULL UNIQUE,
  "scope" text NOT NULL CHECK ("scope" IN ('ledger:read', 'ledger:write')),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" timestamptz
);

CREATE INDEX IF NOT EXISTS "api_key_ownerUserId_idx" ON "api_key" ("ownerUserId");

CREATE TABLE IF NOT EXISTS "webhook_endpoint" (
  "id" text PRIMARY KEY,
  "ownerUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "url" text NOT NULL,
  "signingSecret" text NOT NULL,
  "eventTypes" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "disabledAt" timestamptz
);

CREATE INDEX IF NOT EXISTS "webhook_endpoint_ownerUserId_idx" ON "webhook_endpoint" ("ownerUserId");

CREATE TABLE IF NOT EXISTS "webhook_event" (
  "id" text PRIMARY KEY,
  "endpointId" text NOT NULL REFERENCES "webhook_endpoint" ("id") ON DELETE CASCADE,
  "eventType" text NOT NULL CHECK ("eventType" IN ('transaction.posted', 'transaction.reversed')),
  "payload" text NOT NULL,
  "attemptCount" integer NOT NULL DEFAULT 0 CHECK ("attemptCount" >= 0),
  "lastStatus" integer,
  "nextRetryAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "webhook_event_endpointId_idx" ON "webhook_event" ("endpointId");
`;

const D1_DEVELOPER_PLATFORM_SQL = `-- Hashed API keys, webhook endpoints, and webhook event logs for D1/SQLite.

-- No sample keys or webhooks.

CREATE TABLE IF NOT EXISTS "api_key" (
  "id" text PRIMARY KEY,
  "ownerUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "prefix" text NOT NULL,
  "keyHash" text NOT NULL UNIQUE,
  "scope" text NOT NULL CHECK ("scope" IN ('ledger:read', 'ledger:write')),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" text
);

CREATE INDEX IF NOT EXISTS "api_key_ownerUserId_idx" ON "api_key" ("ownerUserId");

CREATE TABLE IF NOT EXISTS "webhook_endpoint" (
  "id" text PRIMARY KEY,
  "ownerUserId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "url" text NOT NULL,
  "signingSecret" text NOT NULL,
  "eventTypes" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "disabledAt" text
);

CREATE INDEX IF NOT EXISTS "webhook_endpoint_ownerUserId_idx" ON "webhook_endpoint" ("ownerUserId");

CREATE TABLE IF NOT EXISTS "webhook_event" (
  "id" text PRIMARY KEY,
  "endpointId" text NOT NULL REFERENCES "webhook_endpoint" ("id") ON DELETE CASCADE,
  "eventType" text NOT NULL CHECK ("eventType" IN ('transaction.posted', 'transaction.reversed')),
  "payload" text NOT NULL,
  "attemptCount" integer NOT NULL DEFAULT 0 CHECK ("attemptCount" >= 0),
  "lastStatus" integer,
  "nextRetryAt" text,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "webhook_event_endpointId_idx" ON "webhook_event" ("endpointId");
`;

const POSTGRES_SPREADSHEET_IMPORT_SQL = `-- Allow XLS and XLSX import parser values.
-- No sample batches.

ALTER TABLE "import_batch" DROP CONSTRAINT IF EXISTS "import_batch_parser_check";
ALTER TABLE "import_batch"
  ADD CONSTRAINT "import_batch_parser_check"
  CHECK ("parser" IN ('csv', 'ofx', 'qfx', 'qif', 'camt053', 'mt940', 'xls', 'xlsx'));
`;

const D1_SPREADSHEET_IMPORT_SQL = `-- Allow XLS and XLSX import parser values.
-- SQLite cannot alter a CHECK constraint in place, so the table is rebuilt.
-- No sample batches.

PRAGMA foreign_keys = OFF;

CREATE TABLE "import_batch_spreadsheet" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "fileHash" text NOT NULL,
  "parser" text NOT NULL CHECK ("parser" IN ('csv', 'ofx', 'qfx', 'qif', 'camt053', 'mt940', 'xls', 'xlsx')),
  "status" text NOT NULL CHECK ("status" IN ('preview', 'committed', 'reversed', 'discarded')),
  "warnings" text NOT NULL DEFAULT '',
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "workspaceId" text REFERENCES "workspace" ("id") ON DELETE CASCADE
);

INSERT INTO "import_batch_spreadsheet" (
  "id", "userId", "financialAccountId", "fileHash", "parser", "status", "warnings", "createdAt", "workspaceId"
)
SELECT
  "id", "userId", "financialAccountId", "fileHash", "parser", "status", "warnings", "createdAt", "workspaceId"
FROM "import_batch";

DROP TABLE "import_batch";
ALTER TABLE "import_batch_spreadsheet" RENAME TO "import_batch";

CREATE INDEX IF NOT EXISTS "import_batch_userId_idx" ON "import_batch" ("userId");
CREATE INDEX IF NOT EXISTS "import_batch_workspaceId_idx" ON "import_batch" ("workspaceId");

PRAGMA foreign_keys = ON;
`;

const POSTGRES_THIRD_PARTY_MIGRATION_SQL = `-- Third-party migration preview batches and unsupported-field report items.
-- No sample batches.

CREATE TABLE IF NOT EXISTS "migration_batch" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "source" text NOT NULL CHECK ("source" IN ('actual', 'firefly')),
  "fileHash" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('preview', 'committed', 'discarded')),
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "migration_report_item" (
  "id" text PRIMARY KEY,
  "batchId" text NOT NULL REFERENCES "migration_batch" ("id") ON DELETE CASCADE,
  "sourceKind" text NOT NULL,
  "sourceId" text NOT NULL,
  "reason" text NOT NULL,
  "imported" boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS "migration_batch_userId_idx" ON "migration_batch" ("userId");
CREATE INDEX IF NOT EXISTS "migration_batch_workspaceId_idx" ON "migration_batch" ("workspaceId");
CREATE INDEX IF NOT EXISTS "migration_report_item_batchId_idx" ON "migration_report_item" ("batchId");
`;

const D1_THIRD_PARTY_MIGRATION_SQL = `-- Third-party migration preview batches and unsupported-field report items.
-- No sample batches.

CREATE TABLE IF NOT EXISTS "migration_batch" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "source" text NOT NULL CHECK ("source" IN ('actual', 'firefly')),
  "fileHash" text NOT NULL,
  "status" text NOT NULL CHECK ("status" IN ('preview', 'committed', 'discarded')),
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "migration_report_item" (
  "id" text PRIMARY KEY,
  "batchId" text NOT NULL REFERENCES "migration_batch" ("id") ON DELETE CASCADE,
  "sourceKind" text NOT NULL,
  "sourceId" text NOT NULL,
  "reason" text NOT NULL,
  "imported" integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS "migration_batch_userId_idx" ON "migration_batch" ("userId");
CREATE INDEX IF NOT EXISTS "migration_batch_workspaceId_idx" ON "migration_batch" ("workspaceId");
CREATE INDEX IF NOT EXISTS "migration_report_item_batchId_idx" ON "migration_report_item" ("batchId");
`;

const POSTGRES_RECURRENCE_DETECT_SQL = `-- Recurrence detection dismissals. Candidates stay derived.
-- No sample dismissals.

CREATE TABLE IF NOT EXISTS "recurrence_dismissal" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "groupKey" text NOT NULL,
  "amountMinor" bigint NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "cadence" text NOT NULL CHECK ("cadence" IN ('weekly', 'monthly', 'yearly')),
  "evidenceIds" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "recurrence_dismissal_userId_idx" ON "recurrence_dismissal" ("userId");
CREATE INDEX IF NOT EXISTS "recurrence_dismissal_workspaceId_idx" ON "recurrence_dismissal" ("workspaceId");
`;

const D1_RECURRENCE_DETECT_SQL = `-- Recurrence detection dismissals. Candidates stay derived.
-- No sample dismissals.

CREATE TABLE IF NOT EXISTS "recurrence_dismissal" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "groupKey" text NOT NULL,
  "amountMinor" integer NOT NULL CHECK ("amountMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "cadence" text NOT NULL CHECK ("cadence" IN ('weekly', 'monthly', 'yearly')),
  "evidenceIds" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "recurrence_dismissal_userId_idx" ON "recurrence_dismissal" ("userId");
CREATE INDEX IF NOT EXISTS "recurrence_dismissal_workspaceId_idx" ON "recurrence_dismissal" ("workspaceId");
`;

const POSTGRES_LOAN_PAYOFF_SQL = `-- Credit-card payoff terms. Plans stay derived.
-- No sample terms.

CREATE TABLE IF NOT EXISTS "card_payoff_term" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "rateNumerator" bigint NOT NULL CHECK ("rateNumerator" >= 0),
  "rateDenominator" bigint NOT NULL CHECK ("rateDenominator" > 0),
  "minimumPaymentMinor" bigint NOT NULL CHECK ("minimumPaymentMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "nextDueOn" date NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("workspaceId", "financialAccountId")
);

CREATE INDEX IF NOT EXISTS "card_payoff_term_userId_idx" ON "card_payoff_term" ("userId");
CREATE INDEX IF NOT EXISTS "card_payoff_term_workspaceId_idx" ON "card_payoff_term" ("workspaceId");
`;

const D1_LOAN_PAYOFF_SQL = `-- Credit-card payoff terms. Plans stay derived.
-- No sample terms.

CREATE TABLE IF NOT EXISTS "card_payoff_term" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "financialAccountId" text NOT NULL REFERENCES "financial_account" ("id") ON DELETE CASCADE,
  "rateNumerator" integer NOT NULL CHECK ("rateNumerator" >= 0),
  "rateDenominator" integer NOT NULL CHECK ("rateDenominator" > 0),
  "minimumPaymentMinor" integer NOT NULL CHECK ("minimumPaymentMinor" > 0),
  "currency" text NOT NULL REFERENCES "currency" ("code"),
  "nextDueOn" text NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("workspaceId", "financialAccountId")
);

CREATE INDEX IF NOT EXISTS "card_payoff_term_userId_idx" ON "card_payoff_term" ("userId");
CREATE INDEX IF NOT EXISTS "card_payoff_term_workspaceId_idx" ON "card_payoff_term" ("workspaceId");
`;

const POSTGRES_LONG_TERM_PLANNING_SQL = `-- Long-term scenario inputs and seed. Path results stay derived.
-- No sample scenarios.

CREATE TABLE IF NOT EXISTS "long_term_scenario" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('goal', 'retirement')),
  "runCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "targetAmountMinor" bigint,
  "targetOn" date,
  "retirementOn" date,
  "retirementSpendingMinor" bigint,
  "retirementIncomeMinor" bigint,
  "planUntilOn" date,
  "monthlyIncomeOverrideMinor" bigint,
  "monthlySpendingOverrideMinor" bigint,
  "returnBps" integer NOT NULL,
  "volatilityBps" integer NOT NULL CHECK ("volatilityBps" >= 0),
  "inflationBps" integer NOT NULL,
  "seed" integer NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "long_term_scenario_userId_idx" ON "long_term_scenario" ("userId");
CREATE INDEX IF NOT EXISTS "long_term_scenario_workspaceId_idx" ON "long_term_scenario" ("workspaceId");
`;

const D1_LONG_TERM_PLANNING_SQL = `-- Long-term scenario inputs and seed. Path results stay derived.
-- No sample scenarios.

CREATE TABLE IF NOT EXISTS "long_term_scenario" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" text NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('goal', 'retirement')),
  "runCurrency" text NOT NULL REFERENCES "currency" ("code"),
  "targetAmountMinor" integer,
  "targetOn" text,
  "retirementOn" text,
  "retirementSpendingMinor" integer,
  "retirementIncomeMinor" integer,
  "planUntilOn" text,
  "monthlyIncomeOverrideMinor" integer,
  "monthlySpendingOverrideMinor" integer,
  "returnBps" integer NOT NULL,
  "volatilityBps" integer NOT NULL CHECK ("volatilityBps" >= 0),
  "inflationBps" integer NOT NULL,
  "seed" integer NOT NULL,
  "createdAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "long_term_scenario_userId_idx" ON "long_term_scenario" ("userId");
CREATE INDEX IF NOT EXISTS "long_term_scenario_workspaceId_idx" ON "long_term_scenario" ("workspaceId");
`;

const POSTGRES_BACKUP_STATUS_SQL = `CREATE TABLE "backup_status" (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  "lastAttemptAt" TIMESTAMPTZ NOT NULL,
  "lastOutcome" TEXT NOT NULL CHECK ("lastOutcome" IN ('success', 'failure')),
  "lastSuccessAt" TIMESTAMPTZ
);
`;

const POSTGRES_TEMPORARY_FILES_SQL = `ALTER TABLE "import_batch" DROP CONSTRAINT "import_batch_status_check";
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_status_check"
  CHECK ("status" IN ('preview', 'committed', 'reversed', 'discarded', 'expired'));
ALTER TABLE "migration_batch" DROP CONSTRAINT "migration_batch_status_check";
ALTER TABLE "migration_batch" ADD CONSTRAINT "migration_batch_status_check"
  CHECK ("status" IN ('preview', 'committed', 'discarded', 'expired'));

CREATE TABLE "temporary_files" (
  "key" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "workspaceId" TEXT NOT NULL REFERENCES "workspace" ("id") ON DELETE CASCADE,
  "importBatchId" TEXT UNIQUE REFERENCES "import_batch" ("id") ON DELETE CASCADE,
  "migrationBatchId" TEXT UNIQUE REFERENCES "migration_batch" ("id") ON DELETE CASCADE,
  "contents" BYTEA NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (num_nonnulls("importBatchId", "migrationBatchId") = 1)
);
CREATE INDEX "temporary_files_userId_idx" ON "temporary_files" ("userId");
CREATE INDEX "temporary_files_workspaceId_idx" ON "temporary_files" ("workspaceId");
REVOKE ALL ON TABLE "temporary_files" FROM PUBLIC;

CREATE FUNCTION "remove_finished_temporary_file"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'preview' THEN
    IF TG_TABLE_NAME = 'import_batch' THEN
      DELETE FROM "temporary_files" WHERE "importBatchId" = NEW.id;
    ELSE
      DELETE FROM "temporary_files" WHERE "migrationBatchId" = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "import_batch_remove_temporary_file"
AFTER UPDATE OF "status" ON "import_batch"
FOR EACH ROW EXECUTE FUNCTION "remove_finished_temporary_file"();

CREATE TRIGGER "migration_batch_remove_temporary_file"
AFTER UPDATE OF "status" ON "migration_batch"
FOR EACH ROW EXECUTE FUNCTION "remove_finished_temporary_file"();

CREATE FUNCTION "expire_deleted_user_temporary_files"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "import_batch" SET "status" = 'expired'
    WHERE "status" = 'preview'
      AND id IN (SELECT "importBatchId" FROM "temporary_files" WHERE "userId" = OLD.id);
  UPDATE "migration_batch" SET "status" = 'expired'
    WHERE "status" = 'preview'
      AND id IN (SELECT "migrationBatchId" FROM "temporary_files" WHERE "userId" = OLD.id);
  RETURN OLD;
END;
$$;

CREATE TRIGGER "user_expire_temporary_files"
BEFORE DELETE ON "user"
FOR EACH ROW EXECUTE FUNCTION "expire_deleted_user_temporary_files"();
`;

const POSTGRES_RATE_LIMITS_SQL = `CREATE TABLE "operation_rate_limit" (
  "userId" TEXT PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "windowStart" TIMESTAMPTZ NOT NULL,
  "count" INTEGER NOT NULL CHECK ("count" > 0)
);
REVOKE ALL ON TABLE "operation_rate_limit" FROM PUBLIC;
`;

const POSTGRES_ACCOUNT_DELETION_SQL = `CREATE FUNCTION "remove_deleted_user_unlinked_data"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "verification"
    WHERE "identifier" IN (
      SELECT '2fa-attempts-' || "identifier"
      FROM "verification"
      WHERE "value" = OLD.id
    );
  DELETE FROM "verification" WHERE "value" = OLD.id;
  DELETE FROM "workspace_invitation"
    WHERE lower("inviteeEmail") = lower(OLD.email);
  RETURN OLD;
END;
$$;

CREATE TRIGGER "user_remove_unlinked_data"
BEFORE DELETE ON "user"
FOR EACH ROW EXECUTE FUNCTION "remove_deleted_user_unlinked_data"();
`;

export const POSTGRES_MIGRATIONS: Migration[] = [
  ...FOUNDATION_MIGRATIONS,
  {
    id: '0002_identity',
    sql: POSTGRES_IDENTITY_SQL,
  },
  {
    id: '0003_session_two_factor',
    sql: POSTGRES_SESSION_TWO_FACTOR_SQL,
  },
  {
    id: '0004_fx',
    sql: POSTGRES_FX_SQL,
  },
  {
    id: '0005_ledger',
    sql: POSTGRES_LEDGER_SQL,
  },
  {
    id: '0006_ledger_delete',
    sql: POSTGRES_LEDGER_DELETE_SQL,
  },
  {
    id: '0007_import_export',
    sql: POSTGRES_IMPORT_EXPORT_SQL,
  },
  {
    id: '0008_budgeting',
    sql: POSTGRES_BUDGETING_SQL,
  },
  {
    id: '0009_planning',
    sql: POSTGRES_PLANNING_SQL,
  },
  {
    id: '0010_investments',
    sql: POSTGRES_INVESTMENTS_SQL,
  },
  {
    id: '0011_business',
    sql: POSTGRES_BUSINESS_SQL,
  },
  {
    id: '0012_intelligence',
    sql: POSTGRES_INTELLIGENCE_SQL,
  },
  {
    id: '0013_household',
    sql: POSTGRES_HOUSEHOLD_SQL,
  },
  {
    id: '0014_developer_platform',
    sql: POSTGRES_DEVELOPER_PLATFORM_SQL,
  },
  {
    id: '0015_spreadsheet_import',
    sql: POSTGRES_SPREADSHEET_IMPORT_SQL,
  },
  {
    id: '0016_third_party_migration',
    sql: POSTGRES_THIRD_PARTY_MIGRATION_SQL,
  },
  {
    id: '0017_recurrence_detect',
    sql: POSTGRES_RECURRENCE_DETECT_SQL,
  },
  {
    id: '0018_loan_payoff',
    sql: POSTGRES_LOAN_PAYOFF_SQL,
  },
  {
    id: '0019_long_term_planning',
    sql: POSTGRES_LONG_TERM_PLANNING_SQL,
  },
  {
    id: '0020_backup_status',
    sql: POSTGRES_BACKUP_STATUS_SQL,
  },
  {
    id: '0021_temporary_files',
    sql: POSTGRES_TEMPORARY_FILES_SQL,
  },
  {
    id: '0022_rate_limits',
    sql: POSTGRES_RATE_LIMITS_SQL,
  },
  {
    id: '0023_account_deletion',
    sql: POSTGRES_ACCOUNT_DELETION_SQL,
  },
];

export const D1_MIGRATIONS: Migration[] = [
  {
    id: '0001_foundation',
    sql: D1_FOUNDATION_SQL,
  },
  {
    id: '0002_identity',
    sql: D1_IDENTITY_SQL,
  },
  {
    id: '0003_session_two_factor',
    sql: D1_SESSION_TWO_FACTOR_SQL,
  },
  {
    id: '0004_fx',
    sql: D1_FX_SQL,
  },
  {
    id: '0005_ledger',
    sql: D1_LEDGER_SQL,
  },
  {
    id: '0006_ledger_delete',
    sql: D1_LEDGER_DELETE_SQL,
  },
  {
    id: '0007_import_export',
    sql: D1_IMPORT_EXPORT_SQL,
  },
  {
    id: '0008_budgeting',
    sql: D1_BUDGETING_SQL,
  },
  {
    id: '0009_planning',
    sql: D1_PLANNING_SQL,
  },
  {
    id: '0010_investments',
    sql: D1_INVESTMENTS_SQL,
  },
  {
    id: '0011_business',
    sql: D1_BUSINESS_SQL,
  },
  {
    id: '0012_intelligence',
    sql: D1_INTELLIGENCE_SQL,
  },
  {
    id: '0013_household',
    sql: D1_HOUSEHOLD_SQL,
  },
  {
    id: '0014_developer_platform',
    sql: D1_DEVELOPER_PLATFORM_SQL,
  },
  {
    id: '0015_spreadsheet_import',
    sql: D1_SPREADSHEET_IMPORT_SQL,
  },
  {
    id: '0016_third_party_migration',
    sql: D1_THIRD_PARTY_MIGRATION_SQL,
  },
  {
    id: '0017_recurrence_detect',
    sql: D1_RECURRENCE_DETECT_SQL,
  },
  {
    id: '0018_loan_payoff',
    sql: D1_LOAN_PAYOFF_SQL,
  },
  {
    id: '0019_long_term_planning',
    sql: D1_LONG_TERM_PLANNING_SQL,
  },
];

export type MigrationClient = {
  appliedIds(): Promise<string[]>;
  exec(sql: string): Promise<void>;
  record(id: string): Promise<void>;
  transaction?(work: (client: MigrationClient) => Promise<void>): Promise<void>;
};

export async function applyMigrations(
  client: MigrationClient,
  migrations: Migration[] = POSTGRES_MIGRATIONS,
): Promise<void> {
  const bootstrap = migrations[0];
  const run = async (work: (target: MigrationClient) => Promise<void>) => {
    if (client.transaction) await client.transaction(work);
    else await work(client);
  };
  if (bootstrap) {
    await run(async (target) => {
      await target.exec(bootstrap.sql);
      if (client.transaction) {
        const applied = await target.appliedIds();
        if (!applied.includes(bootstrap.id)) await target.record(bootstrap.id);
      }
    });
  }

  const applied = new Set(await client.appliedIds());

  for (const migration of migrations) {
    if (applied.has(migration.id)) {
      continue;
    }
    await run(async (target) => {
      if (migration.id !== bootstrap?.id) {
        await target.exec(migration.sql);
      }
      await target.record(migration.id);
    });
  }
}
