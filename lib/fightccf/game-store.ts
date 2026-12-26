import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { battleRecords, gameCharacters, gameProfiles, gameStates, pvpRatings } from '@/lib/db/schema'
import { getCharacter } from '@/data/characters'
import {
  GameError,
  claimAchievement,
  claimDailyCheckIn,
  claimDailyMission,
  buyShopProduct,
  createInitialState,
  normalizeState,
  rollGacha,
  selectCharacter,
  settleBattle,
  settlePvpReward,
  type BattleResultInput,
  type BattleSettlement,
  type CheckInClaimResult,
  type ClaimResult,
  type DailyMissionClaimResult,
  type GameSnapshot,
  type GameState,
  type GachaPullResult,
  type GamePvpSummary,
  type PvpReward,
  type PurchaseResult,
} from './game-state'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export interface SessionUser {
  id: string
  name: string
  email: string
  image?: string | null
  createdAt?: Date | string
}

export type GameActionPayload =
  | ({ action: 'battle_result' } & BattleResultInput)
  | { action: 'gacha_pull'; poolId: string; count: number }
  | { action: 'select_character'; characterId: string }
  | { action: 'buy_product'; productId: string }
  | { action: 'claim_achievement'; achievementId: string }
  | { action: 'daily_check_in' }
  | { action: 'claim_daily_mission'; missionId: string }

async function ensureStateRow(tx: Tx, userId: string): Promise<boolean> {
  const existing = await tx.select({ userId: gameStates.userId }).from(gameStates).where(eq(gameStates.userId, userId)).limit(1)
  if (existing.length > 0) return false

  const [profile] = await tx.select().from(gameProfiles).where(eq(gameProfiles.userId, userId)).limit(1)
  const initial = createInitialState(
    profile
      ? { gold: profile.coins, diamond: profile.gems, level: profile.level, exp: profile.xp }
      : undefined
  )
  const inserted = await tx
    .insert(gameStates)
    .values({ userId, state: initial })
    .onConflictDoNothing({ target: gameStates.userId })
    .returning({ userId: gameStates.userId })
  return inserted.length > 0
}

export async function lockGameState(tx: Tx, userId: string): Promise<{ state: GameState; created: boolean }> {
  const created = await ensureStateRow(tx, userId)
  const [row] = await tx.select({ state: gameStates.state }).from(gameStates).where(eq(gameStates.userId, userId)).limit(1).for('update')
  if (!row) throw new Error('GAME_STATE_UNAVAILABLE')
  return { state: normalizeState(row.state), created }
}

function characterPower(characterId: string, level: number): number {
  const definition = getCharacter(characterId)
  if (!definition) return 100
  const base = definition.baseStats.hp * 0.2 + definition.baseStats.attack * 8 + definition.baseStats.defense * 3
  return Math.round(base * (1 + (Math.max(1, level) - 1) * 0.08))
}

export async function readPvpSummary(tx: Tx, userId: string): Promise<GamePvpSummary> {
  const [row] = await tx.select().from(pvpRatings).where(eq(pvpRatings.userId, userId)).limit(1)
  return { rating: row?.rating ?? 1200, wins: row?.wins ?? 0, losses: row?.losses ?? 0 }
}

export async function saveGameState(tx: Tx, userId: string, state: GameState): Promise<void> {
  const now = new Date()
  await tx.update(gameStates).set({ state, updatedAt: now }).where(eq(gameStates.userId, userId))

  await tx
    .insert(gameProfiles)
    .values({ id: crypto.randomUUID(), userId, coins: state.gold, gems: state.diamond, energy: 5, level: state.level, xp: state.exp, updatedAt: now })
    .onConflictDoUpdate({
      target: gameProfiles.userId,
      set: { coins: state.gold, gems: state.diamond, level: state.level, xp: state.exp, updatedAt: now },
    })

  await tx.delete(gameCharacters).where(eq(gameCharacters.userId, userId))
  if (state.characters.owned.length > 0) {
    await tx.insert(gameCharacters).values(
      state.characters.owned.map((owned) => {
        const definition = getCharacter(owned.characterId)
        return {
          id: `${userId}:${owned.characterId}`,
          userId,
          name: definition?.name ?? owned.characterId,
          role: definition?.type ?? 'warrior',
          rarity: definition?.rarity ?? 'normal',
          level: owned.level,
          power: characterPower(owned.characterId, owned.level),
          owned: true,
        }
      })
    )
  }
}

export function toSnapshot(user: SessionUser, state: GameState, pvp: GamePvpSummary): GameSnapshot {
  const createdAt = user.createdAt instanceof Date ? user.createdAt.toISOString() : user.createdAt ?? ''
  return {
    user: { id: user.id, name: user.name, email: user.email, image: user.image ?? null, createdAt },
    state,
    pvp,
  }
}

export async function loadGameSnapshot(user: SessionUser): Promise<GameSnapshot> {
  return db.transaction(async (tx) => {
    const { state, created } = await lockGameState(tx, user.id)
    if (created) await saveGameState(tx, user.id, state)
    const pvp = await readPvpSummary(tx, user.id)
    return toSnapshot(user, state, pvp)
  })
}

export async function executeGameAction(
  user: SessionUser,
  payload: GameActionPayload
): Promise<{ snapshot: GameSnapshot; result: unknown }> {
  return db.transaction(async (tx) => {
    const { state } = await lockGameState(tx, user.id)
    let result:
      | BattleSettlement
      | GachaPullResult
      | ClaimResult
      | PurchaseResult
      | CheckInClaimResult
      | DailyMissionClaimResult
      | { characterId: string }

    switch (payload.action) {
      case 'battle_result': {
        const settlement = settleBattle(state, payload)
        result = settlement
        await tx.insert(battleRecords).values({
          id: crypto.randomUUID(),
          userId: user.id,
          result: settlement.victory ? settlement.rating : 'C',
          reward: settlement.gold,
          score: settlement.score,
        })
        break
      }
      case 'gacha_pull':
        result = rollGacha(state, payload.poolId, payload.count)
        break
      case 'select_character':
        selectCharacter(state, payload.characterId)
        result = { characterId: payload.characterId }
        break
      case 'buy_product':
        result = buyShopProduct(state, payload.productId)
        break
      case 'claim_achievement': {
        const pvp = await readPvpSummary(tx, user.id)
        result = claimAchievement(state, payload.achievementId, pvp.rating)
        break
      }
      case 'daily_check_in':
        result = claimDailyCheckIn(state)
        break
      case 'claim_daily_mission':
        result = claimDailyMission(state, payload.missionId)
        break
      default:
        throw new GameError('UNKNOWN_ACTION', '未知操作')
    }

    await saveGameState(tx, user.id, state)
    const pvp = await readPvpSummary(tx, user.id)
    return { snapshot: toSnapshot(user, state, pvp), result }
  })
}

export interface PvpSettlement {
  snapshot: GameSnapshot
  reward: PvpReward
}

export async function settlePvpMatch(
  user: SessionUser,
  input: { victory: boolean; mode: 'ranked' | 'casual'; score: number; ratingChange: number }
): Promise<PvpSettlement> {
  return db.transaction(async (tx) => {
    const { state } = await lockGameState(tx, user.id)
    const reward = settlePvpReward(state, input.victory)
    await saveGameState(tx, user.id, state)

    await tx.insert(battleRecords).values({
      id: crypto.randomUUID(),
      userId: user.id,
      result: input.victory ? 'PVP_WIN' : 'PVP_LOSS',
      reward: reward.gold,
      score: input.score,
    })

    if (input.mode === 'ranked') {
      const [current] = await tx.select().from(pvpRatings).where(eq(pvpRatings.userId, user.id)).limit(1)
      const nextRating = Math.max(0, (current?.rating ?? 1200) + input.ratingChange)
      await tx
        .insert(pvpRatings)
        .values({
          userId: user.id,
          rating: nextRating,
          wins: (current?.wins ?? 0) + (input.victory ? 1 : 0),
          losses: (current?.losses ?? 0) + (input.victory ? 0 : 1),
          season: current?.season ?? 'S1',
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: pvpRatings.userId,
          set: {
            rating: nextRating,
            wins: (current?.wins ?? 0) + (input.victory ? 1 : 0),
            losses: (current?.losses ?? 0) + (input.victory ? 0 : 1),
            updatedAt: new Date(),
          },
        })
    }

    const pvp = await readPvpSummary(tx, user.id)
    return { snapshot: toSnapshot(user, state, pvp), reward }
  })
}
