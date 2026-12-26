-- Persist the full FightCCF game progress (characters, stages, gacha, shop, achievements) per user.
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS game_states (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  state jsonb NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

COMMIT;
