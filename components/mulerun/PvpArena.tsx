'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

type AttackPhase = 'none' | 'startup' | 'active' | 'recovery' | 'cancel'
type AttackAction = 'attack' | 'heavy' | 'skill' | 'ultimate'
type AttackProfile = { startup: number; active: number; recovery: number; cancel: number; label: string }
type Side = 'mine' | 'opponent'

const ATTACK_PROFILES: Record<AttackAction, AttackProfile> = {
  attack: { startup: 120, active: 90, recovery: 220, cancel: 420, label: '轻攻击' },
  heavy: { startup: 280, active: 120, recovery: 420, cancel: 760, label: '重攻击' },
  skill: { startup: 420, active: 160, recovery: 620, cancel: 1120, label: '专属技' },
  ultimate: { startup: 760, active: 220, recovery: 900, cancel: 1680, label: '终极技' },
}

const MOVE_STEP = 36
const MIN_X = 48
const MAX_X = 932
const START_LEFT = 220
const START_RIGHT = 760
const MATCH_SECONDS = 90

type MatchSnapshot = {
  id: string
  status: string
  playerOneId: string
  playerTwoId: string | null
  playerOneHp: number
  playerTwoHp: number
  winnerId: string | null
}

type ActionRow = { id: string; matchId: string; userId: string; action: string; seq: number; createdAt: string }

type Effect = { id: number; type: 'hit' | 'slash' | 'burst' | 'shield' | 'critical'; x: number; text?: string }

type ArenaProps = {
  matchId: string
  myUserId: string
  myRole: 'one' | 'two'
  opponentName?: string
  onFinished?: (result: { winnerId: string | null; myHp: number; opponentHp: number }) => void
  onReport?: (reason: string) => void
}

export function PvpArena({ matchId, myUserId, myRole, opponentName, onFinished, onReport }: ArenaProps) {
  const [match, setMatch] = useState<MatchSnapshot | null>(null)
  const [positions, setPositions] = useState(() => (myRole === 'one' ? { mine: START_LEFT, opponent: START_RIGHT } : { mine: START_RIGHT, opponent: START_LEFT }))
  const [anim, setAnim] = useState<Record<Side, { action: string; key: number }>>({
    mine: { action: 'idle', key: 0 },
    opponent: { action: 'idle', key: 0 },
  })
  const [timer, setTimer] = useState(MATCH_SECONDS)
  const [combo, setCombo] = useState(0)
  const [attackPhase, setAttackPhase] = useState<AttackPhase>('none')
  const [effects, setEffects] = useState<Effect[]>([])
  const [timeline, setTimeline] = useState<string[]>([])
  const [cameraPulse, setCameraPulse] = useState(false)
  const [status, setStatus] = useState('正在同步对局…')
  const [networkState, setNetworkState] = useState<'连接中' | '在线' | '重连中'>('连接中')
  const [latency, setLatency] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reportSent, setReportSent] = useState(false)

  const matchRef = useRef<MatchSnapshot | null>(null)
  const positionsRef = useRef(positions)
  const appliedIds = useRef<Set<string>>(new Set())
  const animKeys = useRef<Record<Side, number>>({ mine: 0, opponent: 0 })
  const finishedRef = useRef(false)
  const timeoutSentRef = useRef(false)
  const attackLockUntil = useRef(0)
  const phaseTimers = useRef<number[]>([])
  const streamRef = useRef<EventSource | null>(null)
  const effectId = useRef(0)
  const audioContextRef = useRef<AudioContext | null>(null)
  const onFinishedRef = useRef(onFinished)
  const onReportRef = useRef(onReport)

  useEffect(() => {
    onFinishedRef.current = onFinished
    onReportRef.current = onReport
  }, [onFinished, onReport])

  const recordEvent = useCallback((label: string) => {
    setTimeline((events) => [`${new Date().toLocaleTimeString('zh-CN', { minute: '2-digit', second: '2-digit' })} · ${label}`, ...events].slice(0, 8))
  }, [])

  const triggerAnim = useCallback((side: Side, action: string, resetAfterMs?: number) => {
    const key = ++animKeys.current[side]
    setAnim((current) => ({ ...current, [side]: { action, key } }))
    if (resetAfterMs) {
      window.setTimeout(() => {
        if (animKeys.current[side] === key) setAnim((current) => ({ ...current, [side]: { action: 'idle', key } }))
      }, resetAfterMs)
    }
  }, [])

  const updatePositions = useCallback((updater: (current: { mine: number; opponent: number }) => { mine: number; opponent: number }) => {
    setPositions((current) => {
      const next = updater(current)
      positionsRef.current = next
      return next
    })
  }, [])

  const playImpactSound = useCallback((kind: 'step' | 'hit' | 'skill' | 'hurt') => {
    if (typeof window === 'undefined') return
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextClass) return
    const context = audioContextRef.current ?? new AudioContextClass()
    audioContextRef.current = context
    if (context.state === 'suspended') void context.resume()
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = kind === 'skill' ? 'sawtooth' : 'square'
    oscillator.frequency.value = kind === 'hit' ? 180 : kind === 'hurt' ? 90 : kind === 'skill' ? 420 : 240
    gain.gain.setValueAtTime(0.035, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + (kind === 'skill' ? 0.24 : 0.09))
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start()
    oscillator.stop(context.currentTime + 0.25)
  }, [])

  const pushEffect = useCallback((type: Effect['type'], x: number, text?: string) => {
    const id = ++effectId.current
    setEffects((current) => [...current, { id, type, x, text }])
    window.setTimeout(() => setEffects((current) => current.filter((effect) => effect.id !== id)), type === 'critical' ? 650 : 460)
  }, [])

  const applyAction = useCallback((row: ActionRow) => {
    if (appliedIds.current.has(row.id)) return
    appliedIds.current.add(row.id)
    const isMine = row.userId === myUserId
    const side: Side = isMine ? 'mine' : 'opponent'
    const targetSide: Side = isMine ? 'opponent' : 'mine'

    if (row.action === 'move_left' || row.action === 'move_right') {
      const delta = row.action === 'move_left' ? -MOVE_STEP : MOVE_STEP
      updatePositions((current) => ({ ...current, [side]: Math.min(MAX_X, Math.max(MIN_X, current[side] + delta)) }))
      triggerAnim(side, 'move', 260)
      return
    }
    if (row.action === 'jump') {
      triggerAnim(side, 'jump', 420)
      playImpactSound('step')
      return
    }
    if (row.action in ATTACK_PROFILES) {
      const action = row.action as AttackAction
      const profile = ATTACK_PROFILES[action]
      triggerAnim(side, action)
      playImpactSound(action === 'skill' || action === 'ultimate' ? 'skill' : 'step')
      window.setTimeout(() => {
        if (finishedRef.current) return
        triggerAnim(targetSide, 'hurt', 320)
        pushEffect(
          action === 'ultimate' ? 'critical' : action === 'skill' ? 'burst' : action === 'heavy' ? 'slash' : 'hit',
          positionsRef.current[targetSide],
          action === 'ultimate' ? '终结' : action === 'skill' ? 'ALGO!' : undefined,
        )
        playImpactSound('hit')
        setCameraPulse(true)
        window.setTimeout(() => setCameraPulse(false), 180)
      }, profile.startup + 40)
      if (isMine) setCombo((count) => Math.min(10, count + 1))
      else setCombo(0)
      recordEvent(`${isMine ? '你' : '对手'}使用${profile.label}`)
    }
  }, [myUserId, updatePositions, triggerAnim, pushEffect, playImpactSound, recordEvent])

  const applyMatch = useCallback((next: MatchSnapshot) => {
    matchRef.current = next
    setMatch(next)
    if (next.status === 'finished' && !finishedRef.current) {
      finishedRef.current = true
      streamRef.current?.close()
      const myHp = myRole === 'one' ? next.playerOneHp : next.playerTwoHp
      const opponentHp = myRole === 'one' ? next.playerTwoHp : next.playerOneHp
      recordEvent(next.winnerId === myUserId ? '对局结束 · 你获胜' : next.winnerId ? '对局结束 · 对手获胜' : '对局结束 · 平局')
      window.setTimeout(() => {
        onFinishedRef.current?.({ winnerId: next.winnerId, myHp, opponentHp })
      }, 900)
    }
  }, [myRole, myUserId, recordEvent])

  useEffect(() => {
    let cancelled = false
    const loadMatch = async () => {
      try {
        const response = await fetch(`/api/pvp/matches?matchId=${encodeURIComponent(matchId)}`, { cache: 'no-store' })
        if (!response.ok) throw new Error('load')
        const data = await response.json() as { match?: MatchSnapshot; timeline?: ActionRow[] }
        if (cancelled || !data.match) return
        applyMatch(data.match)
        data.timeline?.forEach((row) => applyAction(row))
        if (data.match.status !== 'finished') setStatus('对局进行中 · 真人对手')
      } catch {
        if (!cancelled) setError('对局加载失败，请返回大厅重试')
      }
    }
    void loadMatch()

    const stream = new EventSource(`/api/pvp/matches/stream?matchId=${encodeURIComponent(matchId)}`)
    streamRef.current = stream
    stream.onopen = () => { setNetworkState('在线'); setStatus('实时对局已连接 · 真人对手') }
    stream.addEventListener('snapshot', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { match?: MatchSnapshot }
        if (data.match) { setNetworkState('在线'); applyMatch(data.match) }
      } catch {
        setError('实时快照格式无效')
      }
    })
    stream.addEventListener('actions', (event) => {
      try {
        const rows = JSON.parse((event as MessageEvent).data) as ActionRow[]
        rows.forEach((row) => applyAction(row))
      } catch {
        setError('实时操作流格式无效')
      }
    })
    stream.addEventListener('finished', () => stream.close())
    stream.onerror = () => { setNetworkState('重连中') }

    return () => {
      cancelled = true
      stream.close()
      streamRef.current = null
      phaseTimers.current.forEach((timerId) => window.clearTimeout(timerId))
      phaseTimers.current = []
      audioContextRef.current?.close().catch(() => undefined)
      audioContextRef.current = null
    }
  }, [matchId, applyMatch, applyAction])

  useEffect(() => {
    let cancelled = false
    const measure = async () => {
      const started = performance.now()
      try {
        const response = await fetch(`/api/pvp/matches?matchId=${encodeURIComponent(matchId)}`, { cache: 'no-store' })
        if (!response.ok) throw new Error('latency')
        if (!cancelled) { setLatency(Math.round(performance.now() - started)); setNetworkState('在线') }
      } catch {
        if (!cancelled) setLatency(null)
      }
    }
    void measure()
    const interval = window.setInterval(() => { if (!finishedRef.current) void measure() }, 5000)
    return () => { cancelled = true; window.clearInterval(interval) }
  }, [matchId])

  const matchActive = match?.status === 'active'

  useEffect(() => {
    if (!matchActive) return
    const interval = window.setInterval(() => setTimer((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(interval)
  }, [matchActive])

  useEffect(() => {
    if (timer > 0 || !matchActive || timeoutSentRef.current) return
    timeoutSentRef.current = true
    void fetch('/api/pvp/matches', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matchId, intent: 'timeout' }),
    })
      .then(async (response) => (response.ok ? response.json() as Promise<{ match?: MatchSnapshot }> : null))
      .then((data) => { if (data?.match) applyMatch(data.match) })
      .catch(() => undefined)
  }, [timer, matchActive, matchId, applyMatch])

  const postAction = useCallback(async (action: string, attack?: { attackerX: number; targetX: number }) => {
    if (finishedRef.current) return
    try {
      const response = await fetch('/api/pvp/matches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ matchId, action, ...(attack ?? {}) }),
      })
      const data = await response.json().catch(() => ({})) as { match?: MatchSnapshot; action?: ActionRow; error?: string }
      if (!response.ok || !data.match) {
        if (response.status === 429) return
        if (data.error === '目标不在攻击判定盒内') { setNotice('距离太远，靠近对手再出手'); return }
        if (data.error) setNotice(data.error)
        return
      }
      setNotice('')
      applyMatch(data.match)
      if (data.action) applyAction(data.action)
    } catch {
      setNotice('网络波动，操作未送达')
    }
  }, [matchId, applyMatch, applyAction])

  const sendAttack = useCallback((action: AttackAction) => {
    if (finishedRef.current || !matchRef.current || matchRef.current.status !== 'active') return
    const profile = ATTACK_PROFILES[action]
    if (Date.now() < attackLockUntil.current) return
    attackLockUntil.current = Date.now() + profile.cancel
    phaseTimers.current.forEach((timerId) => window.clearTimeout(timerId))
    phaseTimers.current = []
    setAttackPhase('startup')
    phaseTimers.current.push(window.setTimeout(() => setAttackPhase('active'), profile.startup))
    phaseTimers.current.push(window.setTimeout(() => setAttackPhase('recovery'), profile.startup + profile.active))
    phaseTimers.current.push(window.setTimeout(() => setAttackPhase('cancel'), profile.startup + profile.active + profile.recovery))
    phaseTimers.current.push(window.setTimeout(() => setAttackPhase('none'), profile.cancel))
    void postAction(action, {
      attackerX: Math.round(positionsRef.current.mine),
      targetX: Math.round(positionsRef.current.opponent),
    })
  }, [postAction])

  const sendMove = useCallback((direction: -1 | 1) => {
    if (finishedRef.current || !matchRef.current || matchRef.current.status !== 'active') return
    recordEvent(direction < 0 ? '向左移动' : '向右移动')
    void postAction(direction < 0 ? 'move_left' : 'move_right')
  }, [postAction, recordEvent])

  const sendJump = useCallback(() => {
    if (finishedRef.current || !matchRef.current || matchRef.current.status !== 'active') return
    recordEvent('跳跃')
    void postAction('jump')
  }, [postAction, recordEvent])

  const myHp = match ? (myRole === 'one' ? match.playerOneHp : match.playerTwoHp) : 100
  const opponentHp = match ? (myRole === 'one' ? match.playerTwoHp : match.playerOneHp) : 100
  const finished = match?.status === 'finished'
  const winnerIsMe = finished && match?.winnerId === myUserId
  const myState = finished ? (winnerIsMe ? 'victory' : 'defeat') : 'idle'
  const opponentState = finished ? (winnerIsMe ? 'defeat' : 'victory') : 'idle'
  const busy = attackPhase !== 'none' && attackPhase !== 'cancel'
  const locked = !matchActive || busy

  return (
    <section className="mulerun-pvp-arena">
      <header className="arena-topbar">
        <span>{finished ? (winnerIsMe ? '胜利 · 真人对手已落败' : match?.winnerId ? '对局结束 · 对手获胜' : '对局结束 · 平局') : status}</span>
        <span style={{ fontSize: 11, color: networkState === '在线' ? '#4ade80' : '#f59e0b' }}>网络 {networkState}{latency !== null ? ` · ${latency}ms` : ''}</span>
        <strong>{String(Math.floor(timer / 60)).padStart(2, '0')}:{String(timer % 60).padStart(2, '0')}</strong>
      </header>
      {error && <p className="arena-error">{error}</p>}
      {notice && <p role="status" style={{ fontSize: 12, color: 'var(--accent)', textAlign: 'center', margin: '4px 0' }}>{notice}</p>}
      <div className={`arena-stage ${cameraPulse ? 'camera-pulse' : ''}`} role="application" aria-label="真人算法竞技场">
        <div className="arena-grid" />
        {effects.map((effect) => (
          <div key={effect.id} className={`combat-effect effect-${effect.type}`} style={{ left: `${effect.x / 10}%`, bottom: '82px' }}>
            {effect.type === 'critical' ? <strong>暴击 {effect.text}</strong> : effect.type === 'shield' ? '护盾破碎' : effect.type === 'slash' ? '╱' : effect.type === 'burst' ? '✦' : '✹'}
          </div>
        ))}
        <div className={`arena-fighter enemy state-${opponentState}`} style={{ left: `${positions.opponent / 10}%`, bottom: '32px', willChange: 'left' }}>
          <span key={`opp-${anim.opponent.key}`} className={`fighter-sprite sprite-${anim.opponent.action}`} aria-label={`对手角色${opponentName ? ` ${opponentName}` : ''}`} />
          <b>{opponentHp}</b>
        </div>
        <div className={`arena-fighter player state-${myState} phase-${attackPhase}`} style={{ left: `${positions.mine / 10}%`, bottom: '32px', willChange: 'left' }}>
          <span key={`me-${anim.mine.key}`} className={`fighter-sprite sprite-${anim.mine.action}`} aria-label="玩家角色" />
          <b>{myHp}</b>
        </div>
      </div>
      <div className="arena-hud" style={{ marginTop: 12 }}>
        <div><span>我方</span><progress value={myHp} max="100" /></div>
        <div className="combo">COMBO {combo}</div>
        <div><span>对手{opponentName ? ` ${opponentName}` : ''}</span><progress value={opponentHp} max="100" /></div>
      </div>
      <div className="arena-controls" style={{ marginTop: 12 }}>
        <button aria-label="向左移动" disabled={!matchActive} onClick={() => sendMove(-1)}>←</button>
        <button disabled={!matchActive} onClick={sendJump}>跳跃</button>
        <button className="attack" disabled={locked} onClick={() => sendAttack('attack')}>轻攻击</button>
        <button className="attack heavy" disabled={locked} onClick={() => sendAttack('heavy')}>重攻击</button>
        <button className="skill" disabled={locked} onClick={() => sendAttack('skill')}>专属技</button>
        <button className="skill ultimate" disabled={locked} onClick={() => sendAttack('ultimate')}>终极技</button>
        <button aria-label="向右移动" disabled={!matchActive} onClick={() => sendMove(1)}>→</button>
      </div>
      {timeline.length > 0 && (
        <div style={{ marginTop: 12, padding: 10, border: '1px solid var(--border)', borderRadius: 10, fontSize: 11, color: 'var(--text-dim)' }}>
          <strong>关键操作</strong>
          {timeline.map((event, index) => <div key={`${event}-${index}`}>{event}</div>)}
        </div>
      )}
      <button
        className="btn btn-ghost"
        style={{ width: '100%', marginTop: 10, color: '#fb7185' }}
        disabled={reportSent}
        onClick={() => { onReportRef.current?.('作弊'); setReportSent(true) }}
      >
        {reportSent ? '举报已提交' : '举报对手'}
      </button>
    </section>
  )
}
