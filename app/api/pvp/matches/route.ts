import { NextResponse } from 'next/server'
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { pvpActions, pvpMatches } from '@/lib/db/schema'
import { getOpponentInfo } from '@/lib/pvp/matchmaking'

const MOVE_ACTIONS = new Set(['move_left', 'move_right'])
const ATTACK_RULES = {
  attack: { cooldown: 420, damage: 8, reach: 110 },
  heavy: { cooldown: 760, damage: 16, reach: 125 },
  skill: { cooldown: 1120, damage: 18, reach: 220 },
  ultimate: { cooldown: 1680, damage: 32, reach: 280 },
}
const ATTACK_ACTIONS = ['attack', 'heavy', 'skill', 'ultimate'] as const
type AttackAction = (typeof ATTACK_ACTIONS)[number]
const isAttackAction = (action: string): action is AttackAction => (ATTACK_ACTIONS as readonly string[]).includes(action)

async function currentUser() {
  const session = await auth.api.getSession({ headers: await headers() })
  return session?.user?.id ?? null
}

export async function GET(request: Request) {
  const userId = await currentUser()
  if (!userId) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  const matchId = new URL(request.url).searchParams.get('matchId')
  if (matchId) {
    const [match] = await db
      .select()
      .from(pvpMatches)
      .where(and(eq(pvpMatches.id, matchId), sql`(${pvpMatches.playerOneId} = ${userId} OR ${pvpMatches.playerTwoId} = ${userId})`))
      .limit(1)
    if (!match) return NextResponse.json({ error: '对局不存在' }, { status: 404 })
    const timeline = await db.select().from(pvpActions).where(eq(pvpActions.matchId, match.id)).orderBy(asc(pvpActions.seq))
    const opponent = await getOpponentInfo(match, userId)
    return NextResponse.json({ match, timeline, opponent, serverTime: Date.now() })
  }
  const matches = await db
    .select({ id: pvpMatches.id, status: pvpMatches.status, createdAt: pvpMatches.createdAt })
    .from(pvpMatches)
    .where(sql`(${pvpMatches.status} in ('ready', 'active') or (${pvpMatches.status} = 'waiting' and ${pvpMatches.inviteCode} is not null))`)
    .orderBy(desc(pvpMatches.createdAt))
    .limit(20)
  return NextResponse.json({ matches })
}

export async function POST(request: Request) {
  const userId = await currentUser()
  if (!userId) return NextResponse.json({ error: '请先登录' }, { status: 401 })
  const body = (await request.json().catch(() => ({}))) as {
    intent?: string
    matchId?: string
    action?: string
    clientTime?: number
    attackerX?: number
    targetX?: number
  }
  const receivedAt = Date.now()
  if (body.intent === 'create') {
    const [match] = await db.insert(pvpMatches).values({ id: crypto.randomUUID(), playerOneId: userId }).returning()
    return NextResponse.json({ match }, { status: 201 })
  }
  if (body.clientTime && Math.abs(receivedAt - body.clientTime) > 30_000) return NextResponse.json({ error: '客户端时间漂移过大' }, { status: 400 })
  if (!body.matchId) return NextResponse.json({ error: '缺少房间 ID' }, { status: 400 })
  const [match] = await db.select().from(pvpMatches).where(eq(pvpMatches.id, body.matchId)).limit(1)
  if (!match) return NextResponse.json({ error: '对局不存在' }, { status: 404 })

  if (body.intent === 'join') {
    if (match.playerOneId === userId) return NextResponse.json({ error: '不能加入自己创建的房间' }, { status: 409 })
    const [updated] = await db.update(pvpMatches)
      .set({ playerTwoId: userId, status: 'ready', updatedAt: new Date() })
      .where(and(eq(pvpMatches.id, match.id), eq(pvpMatches.status, 'waiting'), isNull(pvpMatches.playerTwoId)))
      .returning()
    if (!updated) return NextResponse.json({ error: '房间已满或已开始' }, { status: 409 })
    return NextResponse.json({ match: updated })
  }

  if (match.playerOneId !== userId && match.playerTwoId !== userId) return NextResponse.json({ error: '无权操作' }, { status: 403 })
  if (match.status === 'finished') return NextResponse.json({ error: '对局已结束' }, { status: 409 })

  if (body.intent === 'timeout') {
    const [updated] = await db.transaction(async (tx) => {
      const [locked] = await tx.select().from(pvpMatches).where(eq(pvpMatches.id, match.id)).limit(1).for('update')
      if (!locked) return []
      if (locked.status === 'finished') return [locked]
      const winnerId = locked.playerOneHp === locked.playerTwoHp ? null : locked.playerOneHp > locked.playerTwoHp ? locked.playerOneId : locked.playerTwoId
      return tx.update(pvpMatches).set({ status: 'finished', winnerId, updatedAt: new Date() }).where(eq(pvpMatches.id, locked.id)).returning()
    })
    if (!updated) return NextResponse.json({ error: '对局不存在' }, { status: 404 })
    return NextResponse.json({ match: updated, serverTime: Date.now() })
  }

  const action = body.action
  if (!action || !(action === 'ready' || action === 'jump' || MOVE_ACTIONS.has(action) || isAttackAction(action))) {
    return NextResponse.json({ error: '无效操作' }, { status: 400 })
  }

  if (action === 'ready') {
    try {
      const result = await db.transaction(async (tx) => {
        const [locked] = await tx.select().from(pvpMatches).where(eq(pvpMatches.id, match.id)).limit(1).for('update')
        if (!locked) return { status: 404 as const, error: '对局不存在' }
        if (!locked.playerTwoId) return { status: 409 as const, error: '等待对手加入房间' }
        if (locked.status === 'finished') return { status: 409 as const, error: '对局已结束' }
        const isPlayerOne = locked.playerOneId === userId
        const opponentReady = isPlayerOne ? locked.playerTwoScore >= 1 : locked.playerOneScore >= 1
        const [updated] = await tx.update(pvpMatches).set({
          ...(isPlayerOne ? { playerOneScore: 1 } : { playerTwoScore: 1 }),
          ...(opponentReady || locked.status === 'active' ? { status: 'active' } : {}),
          updatedAt: new Date(),
        }).where(eq(pvpMatches.id, locked.id)).returning()
        return { match: updated, serverTime: Date.now() }
      })
      if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
      return NextResponse.json(result)
    } catch (error) {
      console.error('[pvp/matches] ready failed', error)
      return NextResponse.json({ error: '准备状态保存失败，请重试' }, { status: 500 })
    }
  }

  const attackRule = isAttackAction(action) ? ATTACK_RULES[action] : null
  if (attackRule && (!match.playerTwoId || match.status === 'waiting')) return NextResponse.json({ error: '等待对手加入后才能攻击' }, { status: 409 })
  const attacking = attackRule !== null
  if (attackRule && typeof body.attackerX === 'number' && typeof body.targetX === 'number' && Math.abs(body.attackerX - body.targetX) > attackRule.reach) {
    return NextResponse.json({ error: '目标不在攻击判定盒内' }, { status: 409 })
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [locked] = await tx.select().from(pvpMatches).where(eq(pvpMatches.id, match.id)).limit(1).for('update')
      if (!locked) return { status: 404 as const, error: '对局不存在' }
      if (locked.status === 'finished') return { status: 409 as const, error: '对局已结束' }
      if (locked.status !== 'active') return { status: 409 as const, error: '等待双方准备完成' }
      if (attackRule) {
        const [lastAttack] = await tx.select({ createdAt: pvpActions.createdAt }).from(pvpActions)
          .where(and(eq(pvpActions.matchId, locked.id), eq(pvpActions.userId, userId), inArray(pvpActions.action, [...ATTACK_ACTIONS])))
          .orderBy(desc(pvpActions.seq)).limit(1)
        if (lastAttack?.createdAt && Date.now() - lastAttack.createdAt.getTime() < attackRule.cooldown) {
          return { status: 429 as const, error: '攻击仍在动作冷却中' }
        }
      }
      const [lastGlobal] = await tx.select({ seq: pvpActions.seq }).from(pvpActions).where(eq(pvpActions.matchId, locked.id)).orderBy(desc(pvpActions.seq)).limit(1)
      const seq = (lastGlobal?.seq ?? 0) + 1
      const [created] = await tx.insert(pvpActions).values({ id: crypto.randomUUID(), matchId: locked.id, userId, action, seq }).returning()
      const isPlayerOne = locked.playerOneId === userId
      const damage = attackRule ? Math.min(attackRule.damage, isPlayerOne ? locked.playerTwoHp : locked.playerOneHp) : 0
      let updated = locked
      if (attackRule) {
        const nextHp = Math.max(0, (isPlayerOne ? locked.playerTwoHp : locked.playerOneHp) - attackRule.damage)
        const patch = isPlayerOne
          ? { playerTwoHp: nextHp, status: nextHp === 0 ? 'finished' : 'active', winnerId: nextHp === 0 ? userId : locked.winnerId, updatedAt: new Date() }
          : { playerOneHp: nextHp, status: nextHp === 0 ? 'finished' : 'active', winnerId: nextHp === 0 ? userId : locked.winnerId, updatedAt: new Date() }
        ;[updated] = await tx.update(pvpMatches).set(patch).where(eq(pvpMatches.id, locked.id)).returning()
      } else {
        ;[updated] = await tx.update(pvpMatches).set({ updatedAt: new Date() }).where(eq(pvpMatches.id, locked.id)).returning()
      }
      return { match: updated, action: created, damage, winnerId: updated.winnerId, serverTime: Date.now() }
    })
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json(result)
  } catch (error) {
    console.error('[pvp/matches] action failed', error)
    return NextResponse.json({ error: '操作暂时无法完成，请重试' }, { status: 500 })
  }
}
