import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import type { GameState } from '@/lib/fightccf/game-state'

export const user = pgTable('user', {
  id: text('id').primaryKey(), name: text('name').notNull(), email: text('email').notNull().unique(), emailVerified: boolean('emailVerified').notNull().default(false), image: text('image'), createdAt: timestamp('createdAt').notNull().defaultNow(), updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})
export const session = pgTable('session', {
  id: text('id').primaryKey(), expiresAt: timestamp('expiresAt').notNull(), token: text('token').notNull().unique(), createdAt: timestamp('createdAt').notNull().defaultNow(), updatedAt: timestamp('updatedAt').notNull().defaultNow(), ipAddress: text('ipAddress'), userAgent: text('userAgent'), userId: text('userId').notNull().references(() => user.id, { onDelete: 'cascade' }),
}, (table) => ({ userIdIdx: index('session_user_id_idx').on(table.userId) }))
export const account = pgTable('account', {
  id: text('id').primaryKey(), accountId: text('accountId').notNull(), providerId: text('providerId').notNull(), userId: text('userId').notNull().references(() => user.id, { onDelete: 'cascade' }), accessToken: text('accessToken'), refreshToken: text('refreshToken'), idToken: text('idToken'), accessTokenExpiresAt: timestamp('accessTokenExpiresAt'), refreshTokenExpiresAt: timestamp('refreshTokenExpiresAt'), scope: text('scope'), password: text('password'), createdAt: timestamp('createdAt').notNull().defaultNow(), updatedAt: timestamp('updatedAt').notNull().defaultNow(),
}, (table) => ({ userIdIdx: index('account_user_id_idx').on(table.userId) }))
export const verification = pgTable('verification', {
  id: text('id').primaryKey(), identifier: text('identifier').notNull(), value: text('value').notNull(), expiresAt: timestamp('expiresAt').notNull(), createdAt: timestamp('createdAt').defaultNow(), updatedAt: timestamp('updatedAt').defaultNow(),
})
export const gameProfiles = pgTable('game_profiles', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }), coins: integer('coins').notNull().default(1280), gems: integer('gems').notNull().default(120), energy: integer('energy').notNull().default(5), level: integer('level').notNull().default(12), xp: integer('xp').notNull().default(2840), createdAt: timestamp('created_at').notNull().defaultNow(), updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (table) => ({ userIdUnique: uniqueIndex('game_profiles_user_id_unique').on(table.userId), xpIdx: index('game_profiles_xp_idx').on(table.xp) }))
export const gameCharacters = pgTable('game_characters', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }), name: text('name').notNull(), role: text('role').notNull(), rarity: text('rarity').notNull(), level: integer('level').notNull().default(1), power: integer('power').notNull().default(100), owned: boolean('owned').notNull().default(true), createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => ({ userIdIdx: index('game_characters_user_id_idx').on(table.userId) }))
export const gameStates = pgTable('game_states', {
  userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
  state: jsonb('state').$type<GameState>().notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
})
export const battleRecords = pgTable('battle_records', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }), result: text('result').notNull(), reward: integer('reward').notNull(), score: integer('score').notNull().default(0), createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => ({ userCreatedIdx: index('battle_records_user_created_idx').on(table.userId, table.createdAt) }))
export const pvpMatches = pgTable('pvp_matches', {
  id: text('id').primaryKey(), status: text('status').notNull().default('waiting'), playerOneId: text('player_one_id').notNull().references(() => user.id, { onDelete: 'cascade' }), playerTwoId: text('player_two_id').references(() => user.id, { onDelete: 'set null' }), inviteCode: text('invite_code'), mode: text('mode').notNull().default('ranked'), playerOneCharacter: text('player_one_character'), playerTwoCharacter: text('player_two_character'), winnerId: text('winner_id'), playerOneHp: integer('player_one_hp').notNull().default(100), playerTwoHp: integer('player_two_hp').notNull().default(100), playerOneScore: integer('player_one_score').notNull().default(0), playerTwoScore: integer('player_two_score').notNull().default(0), createdAt: timestamp('created_at').notNull().defaultNow(), updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (table) => ({ statusCreatedIdx: index('pvp_matches_status_created_idx').on(table.status, table.createdAt), playerOneIdx: index('pvp_matches_player_one_idx').on(table.playerOneId), playerTwoIdx: index('pvp_matches_player_two_idx').on(table.playerTwoId) }))
export const pvpFriendships = pgTable('pvp_friendships', {
  id: text('id').primaryKey(), requesterId: text('requester_id').notNull().references(() => user.id, { onDelete: 'cascade' }), addresseeId: text('addressee_id').notNull().references(() => user.id, { onDelete: 'cascade' }), status: text('status').notNull().default('pending'), createdAt: timestamp('created_at').notNull().defaultNow(), updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (table) => ({ requesterIdx: index('pvp_friendships_requester_idx').on(table.requesterId), addresseeIdx: index('pvp_friendships_addressee_idx').on(table.addresseeId) }))
export const pvpInvites = pgTable('pvp_invites', {
  id: text('id').primaryKey(), matchId: text('match_id').notNull().references(() => pvpMatches.id, { onDelete: 'cascade' }), senderId: text('sender_id').notNull().references(() => user.id, { onDelete: 'cascade' }), recipientId: text('recipient_id').references(() => user.id, { onDelete: 'set null' }), inviteCode: text('invite_code').notNull().unique(), status: text('status').notNull().default('pending'), createdAt: timestamp('created_at').notNull().defaultNow(), expiresAt: timestamp('expires_at').notNull(),
}, (table) => ({ matchIdx: index('pvp_invites_match_idx').on(table.matchId), recipientIdx: index('pvp_invites_recipient_idx').on(table.recipientId, table.status, table.expiresAt) }))
export const pvpSpectators = pgTable('pvp_spectators', {
  id: text('id').primaryKey(), matchId: text('match_id').notNull().references(() => pvpMatches.id, { onDelete: 'cascade' }), userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }), createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => ({ matchUserUnique: uniqueIndex('pvp_spectators_match_user_key').on(table.matchId, table.userId) }))
export const pvpActions = pgTable('pvp_actions', {
  id: text('id').primaryKey(), matchId: text('match_id').notNull().references(() => pvpMatches.id, { onDelete: 'cascade' }), userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }), action: text('action').notNull(), seq: integer('seq').notNull(), createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => ({ matchSeqIdx: index('pvp_actions_match_seq_idx').on(table.matchId, table.seq), matchUserSeqIdx: index('pvp_actions_match_user_seq_idx').on(table.matchId, table.userId, table.seq) }))
export const pvpSeasonRewards = pgTable('pvp_season_rewards', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }), season: text('season').notNull(), rewardKey: text('reward_key').notNull(), status: text('status').notNull().default('available'), claimedAt: timestamp('claimed_at'), createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => ({ userSeasonRewardUnique: uniqueIndex('pvp_season_rewards_user_season_key').on(table.userId, table.season, table.rewardKey), userIdx: index('pvp_season_rewards_user_idx').on(table.userId) }))
export const pvpRatings = pgTable('pvp_ratings', {
  userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }), rating: integer('rating').notNull().default(1200), wins: integer('wins').notNull().default(0), losses: integer('losses').notNull().default(0), season: text('season').notNull().default('S1'), updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (table) => ({ rankIdx: index('pvp_ratings_rank_idx').on(table.season, table.rating, table.wins) }))
export const pvpTeams = pgTable('pvp_teams', {
  id: text('id').primaryKey(), name: text('name').notNull(), tag: text('tag').notNull(), ownerId: text('owner_id').notNull().references(() => user.id, { onDelete: 'cascade' }), createdAt: timestamp('created_at').notNull().defaultNow(),
})
export const pvpTeamMembers = pgTable('pvp_team_members', {
  id: text('id').primaryKey(), teamId: text('team_id').notNull().references(() => pvpTeams.id, { onDelete: 'cascade' }), userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }), role: text('role').notNull().default('member'), createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => ({ teamUserUnique: uniqueIndex('pvp_team_members_team_user_key').on(table.teamId, table.userId), userIdx: index('pvp_team_members_user_idx').on(table.userId) }))
export const pvpTeamInvites = pgTable('pvp_team_invites', {
  id: text('id').primaryKey(), teamId: text('team_id').notNull().references(() => pvpTeams.id, { onDelete: 'cascade' }), inviterId: text('inviter_id').notNull().references(() => user.id, { onDelete: 'cascade' }), inviteeId: text('invitee_id').notNull().references(() => user.id, { onDelete: 'cascade' }), status: text('status').notNull().default('pending'), createdAt: timestamp('created_at').notNull().defaultNow(), expiresAt: timestamp('expires_at').notNull(),
}, (table) => ({ inviteeIdx: index('pvp_team_invites_invitee_idx').on(table.inviteeId, table.status), teamIdx: index('pvp_team_invites_team_idx').on(table.teamId) }))
export const pvpBans = pgTable('pvp_bans', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }), adminId: text('admin_id').notNull().references(() => user.id, { onDelete: 'cascade' }), reason: text('reason').notNull(), status: text('status').notNull().default('active'), expiresAt: timestamp('expires_at'), createdAt: timestamp('created_at').notNull().defaultNow(),
})
export const pvpRiskEvents = pgTable('pvp_risk_events', {
  id: text('id').primaryKey(), matchId: text('match_id').notNull().references(() => pvpMatches.id, { onDelete: 'cascade' }), userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }), eventType: text('event_type').notNull(), severity: text('severity').notNull().default('low'), metadata: jsonb('metadata').notNull().default({}), createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => ({ createdIdx: index('pvp_risk_events_created_idx').on(table.createdAt), matchIdx: index('pvp_risk_events_match_idx').on(table.matchId) }))
export const pvpReports = pgTable('pvp_reports', {
  id: text('id').primaryKey(), matchId: text('match_id').notNull().references(() => pvpMatches.id, { onDelete: 'cascade' }), reporterId: text('reporter_id').notNull().references(() => user.id, { onDelete: 'cascade' }), reason: text('reason').notNull(), details: text('details').notNull().default(''), createdAt: timestamp('created_at').notNull().defaultNow(),
}, (table) => ({ matchIdx: index('pvp_reports_match_idx').on(table.matchId), reporterIdx: index('pvp_reports_reporter_idx').on(table.reporterId) }))
