import type {
  Achievement,
  BattleRating,
  GachaRecord,
  LevelProgress,
  PityState,
  Reward,
  Settings,
  UserCharacter,
  UserStats,
} from '@shared/types'
import type { RarityType } from '@shared/constants'
import { BATTLE_CONFIG, CURRENCY_CONFIG, GACHA_CONFIG } from '@shared/constants'
import { CHARACTERS, getCharacter } from '@/data/characters'
import { getPool } from '@/data/gacha'
import { getLevel, LEVELS } from '@/data/levels'
import { ACHIEVEMENTS, computeAchievementProgress, type AchievementProgressInput } from '@/data/achievements'
import { SHOP_PRODUCTS } from '@/data/shop'
import {
  BATTLE_RATING_DIAMONDS,
  DAILY_MISSIONS,
  PVP_WIN_DIAMOND_REWARD,
  checkInStatus,
  createDailyCheckInState,
  createDailyMissionState,
  emptyDailyCounters,
  gameDayKey,
  missionCount,
  normalizeDailyCheckIn,
  normalizeDailyMissionState,
  type DailyCheckInState,
  type DailyMissionState,
} from './daily'

export const STARTER_CHARACTER_IDS = ['bubble_sort', 'binary_search', 'quick_sort'] as const

const RATING_STARS: Record<BattleRating, number> = { S: 3, A: 2, B: 1, C: 0 }
const RATING_MULTIPLIER: Record<BattleRating, number> = { S: 1.5, A: 1.2, B: 1.0, C: 0 }
const RATING_SCORE: Record<BattleRating, number> = { S: 100, A: 80, B: 60, C: 0 }
const GACHA_HISTORY_LIMIT = 200

export interface GameState {
  version: number
  gold: number
  diamond: number
  honorPoints: number
  level: number
  exp: number
  stats: UserStats
  settings: Settings
  characters: { owned: UserCharacter[]; selectedId: string }
  levels: Record<string, LevelProgress>
  gacha: { pity: Record<string, PityState>; history: GachaRecord[] }
  achievements: { claimed: Record<string, boolean> }
  shop: { purchased: Record<string, number> }
  inventory: Record<string, number>
  dailyCheckIn: DailyCheckInState
  daily: DailyMissionState
}

export interface GameSnapshotUser {
  id: string
  name: string
  email: string
  image: string | null
  createdAt: string
}

export interface GamePvpSummary {
  rating: number
  wins: number
  losses: number
}

export interface GameSnapshot {
  user: GameSnapshotUser
  state: GameState
  pvp: GamePvpSummary
}

export interface GameStateSeed {
  gold?: number
  diamond?: number
  level?: number
  exp?: number
}

export class GameError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'GameError'
    this.code = code
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function expForLevel(level: number): number {
  return 100 + (Math.max(1, level) - 1) * 80
}

export function defaultSettings(): Settings {
  return {
    notifications: true,
    sound: true,
    music: true,
    soundVolume: 70,
    musicVolume: 50,
    onlineStatus: 'online',
    allowFriendRequests: true,
    language: 'zh-CN',
    theme: 'dark',
  }
}

function makeStarterCharacter(characterId: string, equipped: boolean): UserCharacter {
  const rarity = getCharacter(characterId)?.rarity
  return {
    id: `uc_${characterId}`,
    characterId,
    level: 1,
    exp: 0,
    stars: rarity === 'legendary' ? 5 : 1,
    isEquipped: equipped,
    obtainedAt: new Date().toISOString(),
  }
}

export function createInitialState(seed: GameStateSeed = {}): GameState {
  const level = Math.max(1, Math.floor(finiteOr(seed.level, 1)))
  return {
    version: 1,
    gold: clamp(Math.floor(finiteOr(seed.gold, CURRENCY_CONFIG.startingGold)), 0, CURRENCY_CONFIG.maxGold),
    diamond: clamp(Math.floor(finiteOr(seed.diamond, CURRENCY_CONFIG.startingDiamond)), 0, CURRENCY_CONFIG.maxDiamond),
    honorPoints: CURRENCY_CONFIG.startingHonor,
    level,
    exp: clamp(Math.floor(finiteOr(seed.exp, 0)), 0, expForLevel(level) - 1),
    stats: {
      totalBattles: 0,
      wins: 0,
      losses: 0,
      highestCombo: 0,
      totalDamage: 0,
      charactersOwned: STARTER_CHARACTER_IDS.length,
      levelsCompleted: 0,
    },
    settings: defaultSettings(),
    characters: {
      owned: STARTER_CHARACTER_IDS.map((id, index) => makeStarterCharacter(id, index === 0)),
      selectedId: STARTER_CHARACTER_IDS[0],
    },
    levels: {},
    gacha: { pity: {}, history: [] },
    achievements: { claimed: {} },
    shop: { purchased: {} },
    inventory: {},
    dailyCheckIn: createDailyCheckInState(),
    daily: createDailyMissionState(),
  }
}

export function normalizeState(raw: unknown): GameState {
  const base = createInitialState()
  if (!raw || typeof raw !== 'object') return base
  const value = raw as Partial<GameState>
  const level = Math.max(1, Math.floor(finiteOr(value.level, base.level)))
  return {
    version: 1,
    gold: clamp(Math.floor(finiteOr(value.gold, base.gold)), 0, CURRENCY_CONFIG.maxGold),
    diamond: clamp(Math.floor(finiteOr(value.diamond, base.diamond)), 0, CURRENCY_CONFIG.maxDiamond),
    honorPoints: Math.max(0, Math.floor(finiteOr(value.honorPoints, base.honorPoints))),
    level,
    exp: clamp(Math.floor(finiteOr(value.exp, base.exp)), 0, expForLevel(level) - 1),
    stats: { ...base.stats, ...(value.stats ?? {}) },
    settings: { ...base.settings, ...(value.settings ?? {}) },
    characters: {
      owned: Array.isArray(value.characters?.owned) ? value.characters.owned : base.characters.owned,
      selectedId: value.characters?.selectedId ?? base.characters.selectedId,
    },
    levels: value.levels && typeof value.levels === 'object' ? value.levels : {},
    gacha: {
      pity: value.gacha?.pity && typeof value.gacha.pity === 'object' ? value.gacha.pity : {},
      history: Array.isArray(value.gacha?.history) ? value.gacha.history : [],
    },
    achievements: { claimed: value.achievements?.claimed && typeof value.achievements.claimed === 'object' ? value.achievements.claimed : {} },
    shop: { purchased: value.shop?.purchased && typeof value.shop.purchased === 'object' ? value.shop.purchased : {} },
    inventory: value.inventory && typeof value.inventory === 'object' ? value.inventory : {},
    dailyCheckIn: normalizeDailyCheckIn(value.dailyCheckIn),
    daily: normalizeDailyMissionState(value.daily),
  }
}

export function addExp(state: GameState, amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) return
  state.exp += Math.floor(amount)
  while (state.exp >= expForLevel(state.level)) {
    state.exp -= expForLevel(state.level)
    state.level += 1
  }
}

export function grantReward(state: GameState, reward: Reward): void {
  if (reward.gold) state.gold = clamp(state.gold + reward.gold, 0, CURRENCY_CONFIG.maxGold)
  if (reward.diamond) state.diamond = clamp(state.diamond + reward.diamond, 0, CURRENCY_CONFIG.maxDiamond)
  if (reward.honorPoints) state.honorPoints = Math.max(0, state.honorPoints + reward.honorPoints)
  if (reward.exp) addExp(state, reward.exp)
}

export function grantCharacter(state: GameState, characterId: string): { isNew: boolean } {
  const definition = getCharacter(characterId)
  if (!definition) throw new GameError('CHARACTER_NOT_FOUND', '角色不存在')
  const existing = state.characters.owned.find((c) => c.characterId === characterId)
  if (existing) {
    existing.stars = Math.min(existing.stars + 1, 6)
    return { isNew: false }
  }
  state.characters.owned.push(makeStarterCharacter(characterId, false))
  return { isNew: true }
}

export function isLevelUnlocked(progress: Record<string, LevelProgress>, levelId: string): boolean {
  const level = LEVELS.find((l) => l.id === levelId)
  if (!level) return false
  if (level.levelNumber === 1) {
    if (level.chapter === 1) return true
    const prevChapterLevels = LEVELS.filter((l) => l.chapter === level.chapter - 1)
    const boss = prevChapterLevels[prevChapterLevels.length - 1]
    return !!progress[boss.id]?.completed
  }
  const prevLevel = LEVELS.find((l) => l.chapter === level.chapter && l.levelNumber === level.levelNumber - 1)
  return prevLevel ? !!progress[prevLevel.id]?.completed : false
}

export function totalStars(state: GameState): number {
  return Object.values(state.levels).reduce((sum, progress) => sum + (progress?.stars ?? 0), 0)
}

export function achievementInput(state: GameState, pvpRating: number): AchievementProgressInput {
  return {
    totalBattles: state.stats.totalBattles,
    wins: state.stats.wins,
    highestCombo: state.stats.highestCombo,
    totalDamage: state.stats.totalDamage,
    ownedCount: state.characters.owned.length,
    totalStars: totalStars(state),
    level: state.level,
    pvpRating,
    gold: state.gold,
  }
}

export interface BattleResultInput {
  levelId: string
  victory: boolean
  rating: BattleRating
  timeUsed: number
  maxCombo: number
  totalDamage: number
}

export interface BattleSettlement {
  victory: boolean
  rating: BattleRating
  score: number
  gold: number
  exp: number
  diamond: number
  isNewRecord: boolean
  levelId: string
}

export function settleBattle(state: GameState, input: BattleResultInput): BattleSettlement {
  const level = getLevel(input.levelId)
  if (!level) throw new GameError('LEVEL_NOT_FOUND', '关卡不存在')
  if (!isLevelUnlocked(state.levels, level.id)) throw new GameError('LEVEL_LOCKED', '关卡尚未解锁')

  const victory = input.victory === true
  const rating: BattleRating = victory && RATING_STARS[input.rating] !== undefined && input.rating !== 'C' ? input.rating : 'C'
  const timeUsed = Math.round(clamp(finiteOr(input.timeUsed, level.timeLimit), 0, level.timeLimit))
  const maxCombo = Math.floor(clamp(finiteOr(input.maxCombo, 0), 0, 100000))
  const totalDamage = Math.floor(clamp(finiteOr(input.totalDamage, 0), 0, 1_000_000_000))
  const cleared = victory && rating !== 'C'

  const prev = state.levels[level.id]
  let gold = 0
  let exp = 0
  let diamond = 0
  let score = 0
  let isNewRecord = false

  if (cleared) {
    const multiplier = RATING_MULTIPLIER[rating]
    gold = Math.round(level.rewards.gold * multiplier)
    exp = Math.round(level.rewards.exp * multiplier)
    score = RATING_SCORE[rating]
    isNewRecord = !prev || timeUsed < prev.bestTime
    const firstClear = !prev?.completed
    diamond = (firstClear ? level.rewards.firstClearBonus?.diamond ?? 0 : 0) + BATTLE_RATING_DIAMONDS[rating]

    const stars = RATING_STARS[rating]
    state.levels[level.id] = {
      levelId: level.id,
      stars: Math.max(prev?.stars ?? 0, stars),
      bestTime: prev ? Math.min(prev.bestTime, timeUsed) : timeUsed,
      bestRating: prev && RATING_STARS[prev.bestRating] >= stars ? prev.bestRating : rating,
      completed: true,
      playCount: (prev?.playCount ?? 0) + 1,
      lastPlayedAt: new Date().toISOString(),
    }
  }

  state.stats = {
    ...state.stats,
    totalBattles: state.stats.totalBattles + 1,
    wins: state.stats.wins + (victory ? 1 : 0),
    losses: state.stats.losses + (victory ? 0 : 1),
    highestCombo: Math.max(state.stats.highestCombo, maxCombo),
    totalDamage: state.stats.totalDamage + totalDamage,
  }
  const daily = rollDailyState(state, gameDayKey())
  daily.counters.battles += 1
  if (victory) daily.counters.wins += 1
  daily.counters.bestCombo = Math.max(daily.counters.bestCombo, maxCombo)
  grantReward(state, { gold, exp, diamond })
  syncDerivedStats(state)

  return { victory, rating, score, gold, exp, diamond, isNewRecord, levelId: level.id }
}

function rollRarity(pity: PityState): RarityType {
  if (pity.sinceLegendary >= GACHA_CONFIG.legendaryPity - 1) return 'legendary'
  if (pity.sinceEpic >= GACHA_CONFIG.epicPity - 1) {
    return Math.random() < 0.15 ? 'legendary' : 'epic'
  }
  const weights = { ...GACHA_CONFIG.weights }
  if (pity.sinceLegendary >= GACHA_CONFIG.softPityStart) {
    weights.legendary += (pity.sinceLegendary - GACHA_CONFIG.softPityStart + 1) * 60
  }
  const total = weights.normal + weights.rare + weights.epic + weights.legendary
  let roll = Math.random() * total
  if ((roll -= weights.legendary) < 0) return 'legendary'
  if ((roll -= weights.epic) < 0) return 'epic'
  if ((roll -= weights.rare) < 0) return 'rare'
  return 'normal'
}

function pickCharacter(rarity: RarityType, poolId: string): string {
  const pool = getPool(poolId)
  if (pool?.type === 'featured' && rarity === 'legendary' && pool.featuredCharacterIds.length) {
    if (Math.random() < 0.7) {
      return pool.featuredCharacterIds[Math.floor(Math.random() * pool.featuredCharacterIds.length)]
    }
  }
  const candidates = CHARACTERS.filter((c) => c.rarity === rarity)
  if (candidates.length === 0) {
    const fallback = CHARACTERS.filter((c) => c.rarity === 'rare')
    return fallback[Math.floor(Math.random() * fallback.length)].id
  }
  return candidates[Math.floor(Math.random() * candidates.length)].id
}

export interface GachaPullResult {
  records: GachaRecord[]
  cost: number
  currency: 'diamond' | 'honorPoints'
}

export function rollGacha(state: GameState, poolId: string, count: number): GachaPullResult {
  if (count !== 1 && count !== 10) throw new GameError('INVALID_COUNT', '召唤次数无效')
  const pool = getPool(poolId)
  if (!pool) throw new GameError('POOL_NOT_FOUND', '卡池不存在')
  const cost = count === 1 ? pool.singleCost : pool.tenCost
  const currency = pool.type === 'skin' ? 'honorPoints' : 'diamond'
  if (state[currency] < cost) {
    throw new GameError('INSUFFICIENT_CURRENCY', pool.type === 'skin' ? '荣誉点数不足' : '钻石不足')
  }

  const pity: PityState = {
    ...(state.gacha.pity[poolId] ?? { poolId, sinceLegendary: 0, sinceEpic: 0, totalPulls: 0 }),
  }
  const records: GachaRecord[] = []
  const seenNew = new Set(state.characters.owned.map((c) => c.characterId))

  for (let i = 0; i < count; i += 1) {
    pity.totalPulls += 1
    pity.sinceLegendary += 1
    pity.sinceEpic += 1

    const rarity = rollRarity(pity)
    if (rarity === 'legendary') {
      pity.sinceLegendary = 0
      pity.sinceEpic = 0
    } else if (rarity === 'epic') {
      pity.sinceEpic = 0
    }

    const characterId = pickCharacter(rarity, poolId)
    const isNew = !seenNew.has(characterId)
    seenNew.add(characterId)

    records.push({
      id: `g_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 8)}`,
      poolId,
      characterId,
      rarity,
      isNew,
      timestamp: new Date().toISOString(),
    })
  }

  state[currency] -= cost
  rollDailyState(state, gameDayKey()).counters.gachaPulls += count
  state.gacha.pity = { ...state.gacha.pity, [poolId]: pity }
  state.gacha.history = [...records, ...state.gacha.history].slice(0, GACHA_HISTORY_LIMIT)
  records.forEach((record) => grantCharacter(state, record.characterId))
  syncDerivedStats(state)

  return { records, cost, currency }
}

export interface PurchaseResult {
  productId: string
  name: string
  purchased: number
}

export function buyShopProduct(state: GameState, productId: string): PurchaseResult {
  const product = SHOP_PRODUCTS.find((p) => p.id === productId)
  if (!product) throw new GameError('PRODUCT_NOT_FOUND', '商品不存在')

  const purchased = state.shop.purchased[productId] ?? 0
  if (product.limitPerUser && purchased >= product.limitPerUser) {
    throw new GameError('LIMIT_REACHED', '已达购买上限')
  }

  const discount = product.discount ?? 0
  const costGold = Math.round(product.costGold * (1 - discount))
  const costDiamond = Math.round(product.costDiamond * (1 - discount))
  const costHonor = product.costHonor ?? 0
  if (state.gold < costGold || state.diamond < costDiamond || state.honorPoints < costHonor) {
    throw new GameError('INSUFFICIENT_CURRENCY', '资源不足')
  }

  state.gold -= costGold
  state.diamond -= costDiamond
  state.honorPoints -= costHonor

  switch (product.itemId) {
    case 'gold_pouch':
      grantReward(state, { gold: 300 })
      break
    case 'diamond_pack_s':
      grantReward(state, { diamond: 300 })
      break
    case 'diamond_exchange':
      grantReward(state, { diamond: 80 })
      break
    case 'exp_potion':
      grantReward(state, { exp: 500 })
      break
    default:
      state.inventory[product.itemId] = (state.inventory[product.itemId] ?? 0) + 1
  }

  state.shop.purchased[productId] = purchased + 1
  return { productId: product.id, name: product.name, purchased: purchased + 1 }
}

export interface ClaimResult {
  achievementId: string
  name: string
  reward: Reward
}

export function claimAchievement(state: GameState, achievementId: string, pvpRating: number): ClaimResult {
  const achievement = ACHIEVEMENTS.find((a) => a.id === achievementId) as Achievement | undefined
  if (!achievement) throw new GameError('ACHIEVEMENT_NOT_FOUND', '成就不存在')
  if (state.achievements.claimed[achievementId]) throw new GameError('ALREADY_CLAIMED', '奖励已领取')
  const progress = computeAchievementProgress(achievementId, achievementInput(state, pvpRating))
  if (progress < achievement.target) throw new GameError('NOT_COMPLETED', '成就尚未完成')

  state.achievements.claimed[achievementId] = true
  grantReward(state, achievement.reward)
  return { achievementId: achievement.id, name: achievement.name, reward: achievement.reward }
}

export function selectCharacter(state: GameState, characterId: string): void {
  if (!state.characters.owned.some((c) => c.characterId === characterId)) {
    throw new GameError('CHARACTER_NOT_OWNED', '尚未拥有该角色')
  }
  state.characters.selectedId = characterId
  state.characters.owned = state.characters.owned.map((c) => ({ ...c, isEquipped: c.characterId === characterId }))
}

export interface PvpReward {
  gold: number
  exp: number
  honorPoints: number
  diamond: number
}

export function settlePvpReward(state: GameState, victory: boolean, now: Date = new Date()): PvpReward {
  const reward: PvpReward = victory
    ? { gold: 100, exp: 80, honorPoints: 30, diamond: PVP_WIN_DIAMOND_REWARD }
    : { gold: 0, exp: 20, honorPoints: 0, diamond: 0 }
  const daily = rollDailyState(state, gameDayKey(now))
  if (victory) daily.counters.pvpWins += 1
  grantReward(state, reward)
  return reward
}

function rollDailyState(state: GameState, today: string): DailyMissionState {
  if (state.daily.date !== today) {
    state.daily = { date: today, counters: emptyDailyCounters(), claimed: {} }
  }
  return state.daily
}

export interface CheckInClaimResult {
  day: number
  streak: number
  reward: Reward
}

export function claimDailyCheckIn(state: GameState, now: Date = new Date()): CheckInClaimResult {
  const today = gameDayKey(now)
  const status = checkInStatus(state.dailyCheckIn, today)
  if (status.checkedToday) throw new GameError('ALREADY_CHECKED_IN', '今日已签到，明天再来')
  state.dailyCheckIn = { lastClaimDate: today, streak: status.nextStreak }
  grantReward(state, status.reward)
  return { day: status.cycleDay, streak: status.nextStreak, reward: status.reward }
}

export interface DailyMissionClaimResult {
  missionId: string
  name: string
  reward: Reward
}

export function claimDailyMission(
  state: GameState,
  missionId: string,
  now: Date = new Date()
): DailyMissionClaimResult {
  const mission = DAILY_MISSIONS.find((item) => item.id === missionId)
  if (!mission) throw new GameError('MISSION_NOT_FOUND', '每日任务不存在')
  const today = gameDayKey(now)
  const daily = rollDailyState(state, today)
  if (daily.claimed[missionId]) throw new GameError('ALREADY_CLAIMED', '今日已领取该任务奖励')
  if (missionCount(daily, mission, today) < mission.target) {
    throw new GameError('MISSION_INCOMPLETE', '任务尚未完成')
  }
  daily.claimed[missionId] = true
  grantReward(state, mission.reward)
  return { missionId: mission.id, name: mission.name, reward: mission.reward }
}

export function syncDerivedStats(state: GameState): void {
  state.stats = {
    ...state.stats,
    charactersOwned: state.characters.owned.length,
    levelsCompleted: Object.values(state.levels).filter((p) => p?.completed).length,
  }
}

export const BATTLE_RATING_VALUES = Object.keys(BATTLE_CONFIG.ratings) as BattleRating[]
