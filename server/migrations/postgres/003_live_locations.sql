-- 003 (Postgres): live locatie van apparaten.
--
-- De telefoon van de aanvrager en het apparaat van een vrijwilliger mogen
-- hun echte positie delen (na toestemming in de browser). Zonder die
-- toestemming blijft de gesimuleerde demolocatie staan.

ALTER TABLE help_requests ADD COLUMN location_source TEXT NOT NULL DEFAULT 'simulated'
  CHECK (location_source IN ('simulated', 'device'));
ALTER TABLE help_requests ADD COLUMN location_accuracy DOUBLE PRECISION
  CHECK (location_accuracy IS NULL OR location_accuracy >= 0);
ALTER TABLE help_requests ADD COLUMN location_updated_at TEXT;

CREATE TABLE volunteer_locations (
  user_id INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy DOUBLE PRECISION CHECK (accuracy IS NULL OR accuracy >= 0),
  updated_at TEXT NOT NULL
);

CREATE INDEX volunteer_locations_updated ON volunteer_locations (updated_at);
