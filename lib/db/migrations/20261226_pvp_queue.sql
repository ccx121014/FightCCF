-- Real human-vs-human PVP matchmaking: queued matches store mode and picked characters,
-- finished matches record their winner. Safe to run more than once.

BEGIN;

ALTER TABLE pvp_matches ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'ranked';
ALTER TABLE pvp_matches ADD COLUMN IF NOT EXISTS player_one_character text;
ALTER TABLE pvp_matches ADD COLUMN IF NOT EXISTS player_two_character text;
ALTER TABLE pvp_matches ADD COLUMN IF NOT EXISTS winner_id text;

CREATE INDEX IF NOT EXISTS pvp_matches_queue_idx ON pvp_matches (status, mode, created_at) WHERE invite_code IS NULL;

COMMIT;
