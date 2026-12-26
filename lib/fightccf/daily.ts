import type { Reward } from '@shared/types'

/**
 * 每日福利（签到 + 每日任务）的纯数据与纯函数。
 * 服务端结算与前端展示共用同一份定义，避免两端奖励数值不一致。
 */

export const CHECK_IN_CYCLE_DAYS = 7

export interface CheckInDay {
  day: number
  reward: Reward
}

export const CHECK_IN_REWARDS: readonly CheckInDay[] = [
  { day: 1, reward: { gold: 100, diamond: 30 } },
  { day: 2, reward: { gold: 150, diamond: 40 } },
  { day: 3, reward: { gold: 200, diamond: 50 } },
  { day: 4, reward: { gold: 250, diamond: 60 } },
  { day: 5, reward: { gold: 300, diamond: 80 } },
  { day: 6, reward: { gold: 400, diamond: 100 } },
  { day: 7, reward: { gold: 600, diamond: 150 } },
]

export interface DailyCheckInState {
  lastClaimDate: string | null
  streak: number
}

export interface DailyCounters {
  battles: number
  wins: number
  gachaPulls: number
  pvpWins: number
  bestCombo: number
}

export type DailyMissionMetric = keyof DailyCounters

export interface DailyMissionState {
  date: string | null
  counters: DailyCounters
  claimed: Record<string, boolean>
}

export interface DailyMissionDef {
  id: string
  name: string
  description: string
  metric: DailyMissionMetric
  target: number
  reward: Reward
}

export const DAILY_MISSIONS: readonly DailyMissionDef[] = [
  {
    id: 'daily_first_win',
    name: '每日首胜',
    description: '今日在闯关模式取得 1 场胜利',
    metric: 'wins',
    target: 1,
    reward: { diamond: 30, gold: 200 },
  },
  {
    id: 'daily_battles',
    name: '勤学苦练',
    description: '今日完成 3 场闯关战斗',
    metric: 'battles',
    target: 3,
    reward: { diamond: 20, exp: 100 },
  },
  {
    id: 'daily_combo',
    name: '连击达人',
    description: '今日单场最高连击达到 8',
    metric: 'bestCombo',
    target: 8,
    reward: { diamond: 25, gold: 150 },
  },
  {
    id: 'daily_gacha',
    name: '召唤尝试',
    description: '今日进行 1 次角色召唤',
    metric: 'gachaPulls',
    target: 1,
    reward: { diamond: 25 },
  },
  {
    id: 'daily_pvp',
    name: '竞技场亮剑',
    description: '今日赢得 1 场实时对战',
    metric: 'pvpWins',
    target: 1,
    reward: { diamond: 40, honorPoints: 20 },
  },
]

/** 闯关通关时按评级发放的额外钻石（每次通关都有） */
export const BATTLE_RATING_DIAMONDS: Record<'S' | 'A' | 'B' | 'C', number> = {
  S: 20,
  A: 10,
  B: 5,
  C: 0,
}

/** 实时对战胜利奖励的钻石 */
export const PVP_WIN_DIAMOND_REWARD = 15

export function emptyDailyCounters(): DailyCounters {
  return { battles: 0, wins: 0, gachaPulls: 0, pvpWins: 0, bestCombo: 0 }
}

export function createDailyCheckInState(): DailyCheckInState {
  return { lastClaimDate: null, streak: 0 }
}

export function createDailyMissionState(): DailyMissionState {
  return { date: null, counters: emptyDailyCounters(), claimed: {} }
}

/** 以北京时间（UTC+8）零点作为每日刷新分界 */
export function gameDayKey(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

export function previousGameDay(dayKey: string): string {
  return new Date(Date.parse(`${dayKey}T00:00:00.000Z`) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function nonNegativeInt(value: unknown): number {
  return Math.max(0, Math.floor(finiteOr(value, 0)))
}

export function normalizeDailyCheckIn(raw: unknown): DailyCheckInState {
  if (!raw || typeof raw !== 'object') return createDailyCheckInState()
  const value = raw as Partial<DailyCheckInState>
  const lastClaimDate =
    typeof value.lastClaimDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.lastClaimDate)
      ? value.lastClaimDate
      : null
  return lastClaimDate ? { lastClaimDate, streak: nonNegativeInt(value.streak) } : createDailyCheckInState()
}

export function normalizeDailyMissionState(raw: unknown): DailyMissionState {
  if (!raw || typeof raw !== 'object') return createDailyMissionState()
  const value = raw as Partial<DailyMissionState>
  const counters = (value.counters && typeof value.counters === 'object' ? value.counters : {}) as Partial<DailyCounters>
  const claimed: Record<string, boolean> = {}
  if (value.claimed && typeof value.claimed === 'object') {
    const source = value.claimed as Record<string, unknown>
    for (const mission of DAILY_MISSIONS) {
      if (source[mission.id] === true) claimed[mission.id] = true
    }
  }
  return {
    date: typeof value.date === 'string' ? value.date : null,
    counters: {
      battles: nonNegativeInt(counters.battles),
      wins: nonNegativeInt(counters.wins),
      gachaPulls: nonNegativeInt(counters.gachaPulls),
      pvpWins: nonNegativeInt(counters.pvpWins),
      bestCombo: nonNegativeInt(counters.bestCombo),
    },
    claimed,
  }
}

export interface CheckInStatus {
  checkedToday: boolean
  /** 今日（已签到）或下一次签到对应的连续天数 */
  nextStreak: number
  /** 当前 7 天循环内的档位（1-7） */
  cycleDay: number
  reward: Reward
}

export function checkInStatus(checkIn: DailyCheckInState, today: string = gameDayKey()): CheckInStatus {
  const checkedToday = checkIn.lastClaimDate === today
  const continues = checkIn.lastClaimDate === previousGameDay(today)
  const nextStreak = checkedToday ? Math.max(1, checkIn.streak) : continues ? checkIn.streak + 1 : 1
  const cycleDay = ((nextStreak - 1) % CHECK_IN_CYCLE_DAYS) + 1
  return { checkedToday, nextStreak, cycleDay, reward: CHECK_IN_REWARDS[cycleDay - 1].reward }
}

export function missionCount(
  missions: DailyMissionState,
  mission: DailyMissionDef,
  today: string = gameDayKey()
): number {
  if (missions.date !== today) return 0
  return Math.min(mission.target, nonNegativeInt(missions.counters[mission.metric]))
}

export function rewardLabel(reward: Reward): string {
  const parts: string[] = []
  if (reward.diamond) parts.push(`💎 ${reward.diamond}`)
  if (reward.gold) parts.push(`🪙 ${reward.gold}`)
  if (reward.honorPoints) parts.push(`🎖️ ${reward.honorPoints}`)
  if (reward.exp) parts.push(`✦ ${reward.exp} 经验`)
  return parts.join(' · ')
}
