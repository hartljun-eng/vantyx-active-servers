CREATE TABLE IF NOT EXISTS buyers (
  buyer_key TEXT PRIMARY KEY,
  first_seen_at TEXT NOT NULL,
  latest_transaction_id TEXT,
  latest_webhook_id TEXT
);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_type ON webhook_events (event_type);
