-- Database health migration: missing table, orphan cleanup, foreign keys and hot-path indexes.
-- Safe to run more than once.

BEGIN;

-- 1. Remove rows that reference users which no longer exist (and expired auth rows).
DELETE FROM game_characters g WHERE NOT EXISTS (SELECT 1 FROM "user" u WHERE u.id = g.user_id);
DELETE FROM game_profiles p WHERE NOT EXISTS (SELECT 1 FROM "user" u WHERE u.id = p.user_id);
DELETE FROM session s WHERE NOT EXISTS (SELECT 1 FROM "user" u WHERE u.id = s."userId");
DELETE FROM account a WHERE NOT EXISTS (SELECT 1 FROM "user" u WHERE u.id = a."userId");
DELETE FROM verification v WHERE v."expiresAt" < now();

-- 2. battle_records is used by /api/game/battle and /api/game/pvp but was never created.
CREATE TABLE IF NOT EXISTS battle_records (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  result text NOT NULL,
  reward integer NOT NULL,
  score integer NOT NULL DEFAULT 0,
  created_at timestamp NOT NULL DEFAULT now()
);

-- 3. Foreign keys (all referencing tables were empty apart from the cleaned game rows above).
ALTER TABLE game_profiles
  ADD CONSTRAINT game_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE game_characters
  ADD CONSTRAINT game_characters_user_id_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE battle_records
  ADD CONSTRAINT battle_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE session
  ADD CONSTRAINT session_user_id_fkey FOREIGN KEY ("userId") REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE account
  ADD CONSTRAINT account_user_id_fkey FOREIGN KEY ("userId") REFERENCES "user"(id) ON DELETE CASCADE;

ALTER TABLE pvp_ratings
  ADD CONSTRAINT pvp_ratings_user_id_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE pvp_season_rewards
  ADD CONSTRAINT pvp_season_rewards_user_id_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE pvp_matches
  ADD CONSTRAINT pvp_matches_player_one_fkey FOREIGN KEY (player_one_id) REFERENCES "user"(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_matches_player_two_fkey FOREIGN KEY (player_two_id) REFERENCES "user"(id) ON DELETE SET NULL;
ALTER TABLE pvp_invites
  ADD CONSTRAINT pvp_invites_match_fkey FOREIGN KEY (match_id) REFERENCES pvp_matches(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_invites_sender_fkey FOREIGN KEY (sender_id) REFERENCES "user"(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_invites_recipient_fkey FOREIGN KEY (recipient_id) REFERENCES "user"(id) ON DELETE SET NULL;
ALTER TABLE pvp_actions
  ADD CONSTRAINT pvp_actions_match_fkey FOREIGN KEY (match_id) REFERENCES pvp_matches(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_actions_user_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE pvp_spectators
  ADD CONSTRAINT pvp_spectators_match_fkey FOREIGN KEY (match_id) REFERENCES pvp_matches(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_spectators_user_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE pvp_reports
  ADD CONSTRAINT pvp_reports_match_fkey FOREIGN KEY (match_id) REFERENCES pvp_matches(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_reports_reporter_fkey FOREIGN KEY (reporter_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE pvp_risk_events
  ADD CONSTRAINT pvp_risk_events_match_fkey FOREIGN KEY (match_id) REFERENCES pvp_matches(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_risk_events_user_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE pvp_friendships
  ADD CONSTRAINT pvp_friendships_requester_fkey FOREIGN KEY (requester_id) REFERENCES "user"(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_friendships_addressee_fkey FOREIGN KEY (addressee_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE pvp_bans
  ADD CONSTRAINT pvp_bans_user_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_bans_admin_fkey FOREIGN KEY (admin_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE pvp_teams
  ADD CONSTRAINT pvp_teams_owner_fkey FOREIGN KEY (owner_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE pvp_team_members
  ADD CONSTRAINT pvp_team_members_team_fkey FOREIGN KEY (team_id) REFERENCES pvp_teams(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_team_members_user_fkey FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE;
ALTER TABLE pvp_team_invites
  ADD CONSTRAINT pvp_team_invites_team_fkey FOREIGN KEY (team_id) REFERENCES pvp_teams(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_team_invites_inviter_fkey FOREIGN KEY (inviter_id) REFERENCES "user"(id) ON DELETE CASCADE,
  ADD CONSTRAINT pvp_team_invites_invitee_fkey FOREIGN KEY (invitee_id) REFERENCES "user"(id) ON DELETE CASCADE;

-- 4. Uniqueness that the happy path assumes.
CREATE UNIQUE INDEX IF NOT EXISTS pvp_invites_invite_code_key ON pvp_invites (invite_code);
CREATE UNIQUE INDEX IF NOT EXISTS pvp_spectators_match_user_key ON pvp_spectators (match_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS pvp_team_members_team_user_key ON pvp_team_members (team_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS pvp_season_rewards_user_season_key ON pvp_season_rewards (user_id, season, reward_key);

-- 5. Indexes for the queries the API actually runs.
CREATE INDEX IF NOT EXISTS battle_records_user_created_idx ON battle_records (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS game_profiles_xp_idx ON game_profiles (xp DESC);
CREATE INDEX IF NOT EXISTS session_user_id_idx ON session ("userId");
CREATE INDEX IF NOT EXISTS account_user_id_idx ON account ("userId");
CREATE INDEX IF NOT EXISTS pvp_matches_status_created_idx ON pvp_matches (status, created_at DESC);
CREATE INDEX IF NOT EXISTS pvp_matches_player_one_idx ON pvp_matches (player_one_id);
CREATE INDEX IF NOT EXISTS pvp_matches_player_two_idx ON pvp_matches (player_two_id);
CREATE INDEX IF NOT EXISTS pvp_invites_match_idx ON pvp_invites (match_id);
CREATE INDEX IF NOT EXISTS pvp_invites_recipient_idx ON pvp_invites (recipient_id, status, expires_at);
CREATE INDEX IF NOT EXISTS pvp_actions_match_user_seq_idx ON pvp_actions (match_id, user_id, seq DESC);
CREATE INDEX IF NOT EXISTS pvp_friendships_requester_idx ON pvp_friendships (requester_id);
CREATE INDEX IF NOT EXISTS pvp_friendships_addressee_idx ON pvp_friendships (addressee_id);
CREATE INDEX IF NOT EXISTS pvp_ratings_rank_idx ON pvp_ratings (season, rating DESC, wins DESC);
CREATE INDEX IF NOT EXISTS pvp_risk_events_created_idx ON pvp_risk_events (created_at DESC);
CREATE INDEX IF NOT EXISTS pvp_risk_events_match_idx ON pvp_risk_events (match_id);
CREATE INDEX IF NOT EXISTS pvp_team_invites_invitee_idx ON pvp_team_invites (invitee_id, status);
CREATE INDEX IF NOT EXISTS pvp_team_invites_team_idx ON pvp_team_invites (team_id);
CREATE INDEX IF NOT EXISTS pvp_team_members_user_idx ON pvp_team_members (user_id);
CREATE INDEX IF NOT EXISTS pvp_season_rewards_user_idx ON pvp_season_rewards (user_id);

COMMIT;
