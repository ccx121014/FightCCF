import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { pvpMatches, pvpRatings, user } from '@/lib/db/schema'

export type PvpMatchRow = typeof pvpMatches.$inferSelect

export interface PvpOpponent {
  id: string
  name: string
  rating: number
  characterId: string | null
}

const QUEUE_STALE_MS = 15_000
const READY_FRESH_MS = 60_000
const MATCHMAKING_LOCK_KEY = 742_001

function waitingQueueEntry(staleBefore: Date) {
  return and(
    eq(pvpMatches.status, 'waiting'),
    isNull(pvpMatches.inviteCode),
    isNull(pvpMatches.playerTwoId),
    lt(pvpMatches.updatedAt, staleBefore),
  )
}

async function countWaiting(excludeUserId: string) {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(pvpMatches)
    .where(and(
      eq(pvpMatches.status, 'waiting'),
      isNull(pvpMatches.inviteCode),
      isNull(pvpMatches.playerTwoId),
      ne(pvpMatches.playerOneId, excludeUserId),
    ))
  return row?.total ?? 0
}

export async function getOpponentInfo(match: PvpMatchRow, userId: string): Promise<PvpOpponent | null> {
  const isPlayerOne = match.playerOneId === userId
  const opponentId = isPlayerOne ? match.playerTwoId : match.playerOneId
  if (!opponentId) return null
  const [account] = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(eq(user.id, opponentId))
    .limit(1)
  if (!account) return null
  const [rating] = await db
    .select({ rating: pvpRatings.rating })
    .from(pvpRatings)
    .where(eq(pvpRatings.userId, opponentId))
    .limit(1)
  return {
    id: account.id,
    name: account.name,
    rating: rating?.rating ?? 1200,
    characterId: isPlayerOne ? match.playerTwoCharacter : match.playerOneCharacter,
  }
}

export async function joinQueue(userId: string, mode: 'ranked' | 'casual', characterId: string | null) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${MATCHMAKING_LOCK_KEY})`)
    const now = new Date()
    const staleBefore = new Date(now.getTime() - QUEUE_STALE_MS)

    await tx.update(pvpMatches).set({ status: 'expired', updatedAt: now }).where(waitingQueueEntry(staleBefore))
    await tx
      .update(pvpMatches)
      .set({ status: 'expired', updatedAt: now })
      .where(and(
        eq(pvpMatches.status, 'waiting'),
        isNull(pvpMatches.inviteCode),
        isNull(pvpMatches.playerTwoId),
        eq(pvpMatches.playerOneId, userId),
      ))

    const [waiting] = await tx
      .select()
      .from(pvpMatches)
      .where(and(
        eq(pvpMatches.status, 'waiting'),
        isNull(pvpMatches.inviteCode),
        isNull(pvpMatches.playerTwoId),
        eq(pvpMatches.mode, mode),
        ne(pvpMatches.playerOneId, userId),
        gt(pvpMatches.updatedAt, staleBefore),
      ))
      .orderBy(asc(pvpMatches.createdAt))
      .limit(1)

    if (waiting) {
      const [match] = await tx
        .update(pvpMatches)
        .set({ playerTwoId: userId, playerTwoCharacter: characterId, status: 'ready', updatedAt: now })
        .where(and(eq(pvpMatches.id, waiting.id), eq(pvpMatches.status, 'waiting')))
        .returning()
      if (match) return { matched: true as const, match }
    }

    await tx.insert(pvpMatches).values({
      id: crypto.randomUUID(),
      status: 'waiting',
      playerOneId: userId,
      mode,
      playerOneCharacter: characterId,
      updatedAt: now,
    })
    return { matched: false as const }
  })
}

export async function getQueueState(userId: string) {
  const now = new Date()
  const freshBefore = new Date(now.getTime() - QUEUE_STALE_MS)
  const readyBefore = new Date(now.getTime() - READY_FRESH_MS)

  const [entry] = await db
    .select({ id: pvpMatches.id })
    .from(pvpMatches)
    .where(and(
      eq(pvpMatches.status, 'waiting'),
      isNull(pvpMatches.inviteCode),
      isNull(pvpMatches.playerTwoId),
      eq(pvpMatches.playerOneId, userId),
      gt(pvpMatches.updatedAt, freshBefore),
    ))
    .limit(1)

  if (entry) {
    await db.update(pvpMatches).set({ updatedAt: now }).where(eq(pvpMatches.id, entry.id))
    return { status: 'queued' as const, waitingCount: await countWaiting(userId) }
  }

  const [ready] = await db
    .select()
    .from(pvpMatches)
    .where(and(
      sql`(${pvpMatches.playerOneId} = ${userId} OR ${pvpMatches.playerTwoId} = ${userId})`,
      inArray(pvpMatches.status, ['ready', 'active']),
      gt(pvpMatches.updatedAt, readyBefore),
    ))
    .orderBy(desc(pvpMatches.updatedAt))
    .limit(1)

  if (ready) return { status: 'matched' as const, match: ready }
  return { status: 'idle' as const }
}

export async function cancelQueue(userId: string) {
  await db
    .update(pvpMatches)
    .set({ status: 'expired', updatedAt: new Date() })
    .where(and(
      eq(pvpMatches.status, 'waiting'),
      isNull(pvpMatches.inviteCode),
      isNull(pvpMatches.playerTwoId),
      eq(pvpMatches.playerOneId, userId),
    ))
}
