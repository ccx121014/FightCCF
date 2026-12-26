import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { useCharacterStore } from '@/stores/characterStore';
import { getCharacter } from '@/data/characters';
import { getRankByRating, RANK_ORDER, RANKS } from '@shared/constants';
import type { PVPMode } from '@shared/types';
import type { GameSnapshot } from '@/lib/fightccf/game-state';
import { StickAvatar } from '@/components/StickAvatar';
import { PvpArena } from '@/components/mulerun/PvpArena';

type Phase = 'lobby' | 'queue' | 'matched' | 'battle' | 'result';

interface OpponentInfo {
  id: string;
  name: string;
  rating: number;
  characterId: string | null;
}

interface MatchInfo {
  id: string;
  status: string;
  playerOneId: string;
  playerTwoId: string | null;
  mode?: string;
  playerOneCharacter?: string | null;
  playerTwoCharacter?: string | null;
}

interface QueueResponse {
  status: 'queued' | 'matched' | 'idle';
  match?: MatchInfo;
  opponent?: OpponentInfo | null;
  myRole?: 'one' | 'two';
  waitingCount?: number;
  error?: string;
}

export default function PVP() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const selectedId = useCharacterStore((s) => s.selectedId);
  const selected = getCharacter(selectedId);

  const [phase, setPhase] = useState<Phase>('lobby');
  const [mode, setMode] = useState<PVPMode>('ranked');
  const [queueTime, setQueueTime] = useState(0);
  const [queueCount, setQueueCount] = useState(0);
  const [lobbyMessage, setLobbyMessage] = useState('');
  const [opponent, setOpponent] = useState<OpponentInfo | null>(null);
  const [matchId, setMatchId] = useState<string | null>(null);
  const [myRole, setMyRole] = useState<'one' | 'two'>('one');
  const [readyState, setReadyState] = useState<'idle' | 'ready'>('idle');
  const [matchNotice, setMatchNotice] = useState('');
  const [matchResult, setMatchResult] = useState<{ win: boolean; ratingChange: number; diamond: number } | null>(null);
  const [rating, setRating] = useState(user?.pvpRating ?? 1200);
  const [leaderboard, setLeaderboard] = useState<Array<{ username: string; rating: number; wins: number }>>([]);
  const [seasonStats, setSeasonStats] = useState({ wins: 0, losses: 0, nextReward: '赛季参与奖励', progress: 0, nextMilestone: '再赢 10 场领取参与奖励' });
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [seasonReward, setSeasonReward] = useState<{ eligible: boolean; status: string } | null>(null);
  const [rewardMessage, setRewardMessage] = useState('');
  const [pendingInvites, setPendingInvites] = useState<Array<{ id: string; inviteCode: string; expiresAt: string; matchId: string }>>([]);
  const [inviteAction, setInviteAction] = useState<string | null>(null);

  const queueTimerRef = useRef<number>(0);
  const queuePollRef = useRef<number>(0);
  const matchedPollRef = useRef<number>(0);
  const hostingPollRef = useRef<number>(0);
  const queueJoiningRef = useRef(false);
  const queuePollingRef = useRef(false);
  const settlingRef = useRef(false);

  const rank = getRankByRating(rating);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetch('/api/pvp/leaderboard', { cache: 'no-store' }).then((response) => response.ok ? response.json() as Promise<{ leaderboard?: Array<{ username: string; rating: number; wins: number }> }> : null),
      fetch('/api/pvp/rating', { cache: 'no-store' }).then((response) => response.ok ? response.json() as Promise<{ wins?: number; losses?: number; nextReward?: string; progress?: number; nextMilestone?: string }> : null),
      fetch('/api/pvp/rewards', { cache: 'no-store' }).then((response) => response.ok ? response.json() as Promise<{ eligible: boolean; reward?: { status: string } | null }> : null),
    ]).then(([leaderboardData, ratingData, rewardData]) => {
      if (cancelled) return;
      if (leaderboardData?.leaderboard) setLeaderboard(leaderboardData.leaderboard.slice(0, 5));
      if (ratingData) setSeasonStats({ wins: ratingData.wins ?? 0, losses: ratingData.losses ?? 0, nextReward: ratingData.nextReward ?? '赛季参与奖励', progress: ratingData.progress ?? 0, nextMilestone: ratingData.nextMilestone ?? '再赢 10 场领取参与奖励' });
      if (rewardData) setSeasonReward({ eligible: rewardData.eligible, status: rewardData.reward?.status ?? 'available' });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadInvites = async () => {
      try {
        const response = await fetch('/api/pvp/invites', { cache: 'no-store' });
        if (!response.ok || cancelled) return;
        const data = await response.json() as { invites?: Array<{ id: string; inviteCode: string; expiresAt: string; matchId: string }> };
        setPendingInvites(data.invites ?? []);
      } catch { /* 邀请通知失败不影响对局 */ }
    };
    void loadInvites();
    const interval = window.setInterval(loadInvites, 10000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, []);

  useEffect(() => {
    return () => {
      clearInterval(queueTimerRef.current);
      clearInterval(queuePollRef.current);
      clearInterval(matchedPollRef.current);
      clearInterval(hostingPollRef.current);
      if (queueJoiningRef.current) {
        void fetch('/api/pvp/queue', { method: 'DELETE', keepalive: true }).catch(() => undefined);
      }
    };
  }, []);

  async function createInviteRoom() {
    if (!user) return;
    setInviteLoading(true); setInviteMessage('');
    clearInterval(hostingPollRef.current);
    try {
      const response = await fetch('/api/pvp/invites', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intent: 'create', mode, characterId: selectedId }) });
      const data = await response.json() as { invite?: { inviteCode: string }; match?: MatchInfo; error?: string };
      if (!response.ok || !data.invite || !data.match) throw new Error(data.error ?? '创建房间失败');
      setInviteCode(data.invite.inviteCode);
      setInviteMessage('房间已创建，等待好友使用邀请码加入…');
      const roomMatchId = data.match.id;
      hostingPollRef.current = window.setInterval(async () => {
        try {
          const matchResponse = await fetch(`/api/pvp/matches?matchId=${encodeURIComponent(roomMatchId)}`, { cache: 'no-store' });
          if (!matchResponse.ok) return;
          const matchData = await matchResponse.json() as { match?: MatchInfo; opponent?: OpponentInfo | null };
          if (matchData.match && matchData.match.playerTwoId && matchData.match.status !== 'waiting') {
            setInviteMessage('好友已加入房间');
            onMatched(matchData.match, matchData.opponent ?? null, 'one');
          }
        } catch { /* 继续等待好友加入 */ }
      }, 1500);
    } catch (error) { setInviteMessage(error instanceof Error ? error.message : '创建房间失败'); }
    finally { setInviteLoading(false); }
  }

  async function joinInviteRoomByCode(code: string): Promise<boolean> {
    try {
      const response = await fetch('/api/pvp/invites', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intent: 'join', inviteCode: code, characterId: selectedId }) });
      const data = await response.json() as { match?: MatchInfo; error?: string };
      if (!response.ok || !data.match) throw new Error(data.error ?? '加入房间失败');
      await loadMatchedMatch(data.match.id, 'two');
      return true;
    } catch (error) {
      setInviteMessage(error instanceof Error ? error.message : '加入房间失败');
      return false;
    }
  }

  async function joinInviteRoom() {
    const code = inviteCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(code)) { setInviteMessage('请输入 8 位邀请码'); return; }
    setInviteLoading(true); setInviteMessage('');
    const joined = await joinInviteRoomByCode(code);
    if (joined) setInviteMessage('已加入房间，等待双方准备');
    setInviteLoading(false);
  }

  async function acceptInvite(inviteId: string, code: string) {
    setInviteAction(inviteId);
    setInviteMessage('正在加入房间…');
    const joined = await joinInviteRoomByCode(code);
    if (joined) {
      setPendingInvites((current) => current.filter((item) => item.id !== inviteId));
      setInviteMessage('已接受邀请，等待双方准备');
    }
    setInviteAction(null);
  }

  async function loadMatchedMatch(id: string, role: 'one' | 'two') {
    const response = await fetch(`/api/pvp/matches?matchId=${encodeURIComponent(id)}`, { cache: 'no-store' });
    const data = await response.json().catch(() => ({})) as { match?: MatchInfo; opponent?: OpponentInfo | null };
    if (!response.ok || !data.match) throw new Error('对局信息加载失败');
    onMatched(data.match, data.opponent ?? null, role);
  }

  function stopQueueTimers() {
    clearInterval(queueTimerRef.current);
    clearInterval(queuePollRef.current);
    queueTimerRef.current = 0;
    queuePollRef.current = 0;
  }

  function opponentFromMatch(match: MatchInfo, opp?: OpponentInfo | null, role?: 'one' | 'two'): OpponentInfo {
    if (opp) return opp;
    const otherCharacter = role === 'one' ? match.playerTwoCharacter : match.playerOneCharacter;
    return { id: '', name: '真人对手', rating, characterId: otherCharacter ?? null };
  }

  async function startQueue() {
    if (!user) return;
    stopQueueTimers();
    clearInterval(matchedPollRef.current);
    clearInterval(hostingPollRef.current);
    setPhase('queue');
    setQueueTime(0);
    setQueueCount(0);
    setLobbyMessage('');
    setReadyState('idle');
    setMatchNotice('');
    setMatchId(null);
    setOpponent(null);
    setMatchResult(null);
    queueTimerRef.current = window.setInterval(() => setQueueTime((t) => t + 1), 1000);
    await joinQueueRequest(true);
  }

  async function joinQueueRequest(allowRetry: boolean) {
    queueJoiningRef.current = true;
    try {
      const response = await fetch('/api/pvp/queue', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode, characterId: selectedId }),
      });
      const data = await response.json().catch(() => ({})) as QueueResponse;
      if (!response.ok) throw new Error(data.error ?? '匹配请求失败');
      if (data.status === 'matched' && data.match) {
        onMatched(data.match, opponentFromMatch(data.match, data.opponent, data.myRole), data.myRole ?? 'one');
        return;
      }
      setQueueCount(data.waitingCount ?? 0);
      if (!queuePollRef.current) {
        queuePollRef.current = window.setInterval(() => { void pollQueue(allowRetry); }, 1000);
      }
    } catch (error) {
      queueJoiningRef.current = false;
      stopQueueTimers();
      setPhase('lobby');
      setLobbyMessage(error instanceof Error ? error.message : '匹配服务暂时不可用，请稍后重试');
    }
  }

  async function pollQueue(allowRetry: boolean) {
    if (queuePollingRef.current) return;
    queuePollingRef.current = true;
    try {
      const response = await fetch('/api/pvp/queue', { cache: 'no-store' });
      const data = await response.json().catch(() => ({})) as QueueResponse;
      if (!response.ok) throw new Error(data.error ?? '匹配状态获取失败');
      if (data.status === 'matched' && data.match) {
        onMatched(data.match, opponentFromMatch(data.match, data.opponent, data.myRole), data.myRole ?? 'one');
        return;
      }
      if (data.status === 'queued') {
        setQueueCount(data.waitingCount ?? 0);
        return;
      }
      if (allowRetry) {
        await joinQueueRequest(false);
        return;
      }
      stopQueueTimers();
      queueJoiningRef.current = false;
      setPhase('lobby');
      setLobbyMessage('排队已失效，请重新开始匹配');
    } catch {
      // 网络抖动时保持排队界面，下一轮轮询继续尝试
    } finally {
      queuePollingRef.current = false;
    }
  }

  function onMatched(match: MatchInfo, opp: OpponentInfo | null, role: 'one' | 'two') {
    stopQueueTimers();
    clearInterval(hostingPollRef.current);
    hostingPollRef.current = 0;
    queueJoiningRef.current = false;
    setMatchId(match.id);
    setMyRole(role);
    setOpponent(opp ?? opponentFromMatch(match, null, role));
    if (match.mode === 'ranked' || match.mode === 'casual') setMode(match.mode);
    setReadyState('idle');
    setMatchNotice('');
    setPhase('matched');
    watchMatchStart(match.id);
  }

  function watchMatchStart(id: string) {
    clearInterval(matchedPollRef.current);
    matchedPollRef.current = window.setInterval(async () => {
      try {
        const response = await fetch(`/api/pvp/matches?matchId=${encodeURIComponent(id)}`, { cache: 'no-store' });
        if (!response.ok) return;
        const data = await response.json() as { match?: MatchInfo };
        if (data.match?.status === 'active') enterBattle();
        if (data.match?.status === 'finished') clearInterval(matchedPollRef.current);
      } catch { /* 保持等待 */ }
    }, 1200);
  }

  function cancelQueue() {
    stopQueueTimers();
    queueJoiningRef.current = false;
    setPhase('lobby');
    void fetch('/api/pvp/queue', { method: 'DELETE' }).catch(() => undefined);
  }

  async function readyForBattle() {
    if (!matchId || !opponent) return;
    setReadyState('ready');
    setMatchNotice('');
    try {
      const response = await fetch('/api/pvp/matches', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ matchId, action: 'ready' }) });
      const data = await response.json().catch(() => ({})) as { match?: MatchInfo; error?: string };
      if (!response.ok || !data.match) {
        setReadyState('idle');
        setMatchNotice(data.error ?? '准备失败，请重试');
        return;
      }
      if (data.match.status === 'active') enterBattle();
    } catch {
      setReadyState('idle');
      setMatchNotice('网络波动，请重试');
    }
  }

  function leaveMatchedRoom() {
    clearInterval(matchedPollRef.current);
    matchedPollRef.current = 0;
    setReadyState('idle');
    setMatchNotice('');
    setMatchId(null);
    setOpponent(null);
    setPhase('lobby');
  }

  function enterBattle() {
    clearInterval(matchedPollRef.current);
    matchedPollRef.current = 0;
    settlingRef.current = false;
    setPhase('battle');
  }

  async function finishBattle(result: { winnerId: string | null; myHp: number; opponentHp: number }) {
    if (settlingRef.current) return;
    settlingRef.current = true;
    clearInterval(matchedPollRef.current);
    const win = result.winnerId === user?.id;
    let ratingChange = 0;
    let diamondReward = 0;
    const score = Math.max(0, Math.min(100, Math.round((win ? 60 : 25) + result.myHp * 0.25)));
    const response = await fetch('/api/game/pvp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ victory: win, mode, score }) }).catch(() => null);
    if (response?.ok) {
      const data = await response.json() as { ratingChange?: number; diamond?: number; snapshot?: GameSnapshot };
      if (data.snapshot) { useAuthStore.getState().applySnapshot(data.snapshot); }
      if (typeof data.ratingChange === 'number') ratingChange = data.ratingChange;
      if (typeof data.diamond === 'number') diamondReward = data.diamond;
      if (typeof data.snapshot?.pvp?.rating === 'number') setRating(data.snapshot.pvp.rating);
      else if (mode === 'ranked') setRating((r) => Math.max(0, r + ratingChange));
    }
    setSeasonStats((stats) => ({ ...stats, wins: stats.wins + (win ? 1 : 0), losses: stats.losses + (win ? 0 : 1) }));
    setMatchResult({ win, ratingChange, diamond: diamondReward });
    setPhase('result');
  }

  return (
    <div className="page">
      <h1 className="page-title">竞技对战</h1>
      <p className="page-sub">与其他算法战士实时较量，冲击更高段位</p>

      {/* 段位卡 */}
      <div className="card" style={{ padding: 20, marginBottom: 18, display: 'flex', alignItems: 'center', gap: 16, background: `linear-gradient(120deg, ${rank.color}22, transparent 60%), linear-gradient(180deg, var(--bg-2), var(--bg-1))`, borderColor: rank.color }}>
        <div style={{ width: 64, height: 64, borderRadius: 16, display: 'grid', placeItems: 'center', background: `linear-gradient(135deg, ${rank.color}, ${rank.color}66)`, fontSize: 30, boxShadow: `0 0 18px ${rank.color}66` }}>
          🏆
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 20, fontWeight: 900, color: rank.color }}>{rank.name}</div>
          <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>段位分 {rating} · {seasonStats.wins} 胜 / {seasonStats.losses} 负</div>
          <div style={{ fontSize: 12, color: 'var(--gold)', marginTop: 5 }}>赛季奖励：{seasonStats.nextReward}</div>
          <div style={{ marginTop: 8, height: 6, borderRadius: 99, background: 'var(--bg-3)', overflow: 'hidden' }}><div style={{ width: `${seasonStats.progress}%`, height: '100%', background: 'var(--gold)', transition: 'width .3s ease' }} /></div>
          <div style={{ fontSize: 11, color: 'var(--text-mute)', marginTop: 4 }}>{seasonStats.nextMilestone}</div>
          {seasonReward && <button className="btn btn-ghost" style={{ marginTop: 8, fontSize: 11 }} disabled={!seasonReward.eligible || seasonReward.status === 'claimed'} onClick={() => { void fetch('/api/pvp/rewards', { method: 'POST' }).then(async (response) => { const data = await response.json() as { reward?: { status: string }; error?: string }; if (!response.ok) { setRewardMessage(data.error ?? '领取失败'); return } setSeasonReward({ eligible: true, status: data.reward?.status ?? 'claimed' }); setRewardMessage('赛季奖励已领取') }) }}>{seasonReward.status === 'claimed' ? '奖励已领取' : seasonReward.eligible ? '领取赛季奖励' : '完成 10 胜解锁奖励'}</button>}
          {rewardMessage && <div role="status" style={{ fontSize: 11, color: 'var(--text-mute)', marginTop: 4 }}>{rewardMessage}</div>}
        </div>
      </div>

      {phase === 'lobby' && (
        <>
  {pendingInvites.length > 0 && <div className="panel" role="status" style={{ marginBottom: 14, padding: 14, borderColor: 'var(--accent)' }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}><strong>新的对局邀请</strong><span style={{ fontSize: 11, color: 'var(--text-mute)' }}>{pendingInvites.length} 条待处理</span></div>{pendingInvites.slice(0, 3).map((invite) => <div key={invite.id} style={{ display: 'flex', alignItems: 'center', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 8 }}><span style={{ flex: 1, fontSize: 12 }}>好友邀请你加入房间</span><button className="btn btn-primary" disabled={inviteAction === invite.id} onClick={() => void acceptInvite(invite.id, invite.inviteCode)}>接受并加入</button></div>)}{inviteMessage && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-dim)' }}>{inviteMessage}</div>}</div>}

  {/* 模式选择 */}
  <div style={{ display: 'flex', gap: 12, marginBottom: 18 }}>
            <ModeButton active={mode === 'ranked'} onClick={() => setMode('ranked')} title="排位赛" desc="影响段位分" icon="⚔️" />
            <ModeButton active={mode === 'casual'} onClick={() => setMode('casual')} title="休闲赛" desc="轻松对战" icon="🎮" />
          </div>

          {/* 出战角色 */}
          <div className="panel" style={{ padding: 16, marginBottom: 18, display: 'flex', alignItems: 'center', gap: 12 }}>
            <StickAvatar color={selected?.avatarColor ?? '#fff'} element={selected?.element ?? 'fire'} size={48} />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>出战角色</div>
              <div style={{ fontWeight: 800 }}>{selected?.name}</div>
            </div>
            <button style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 700 }} onClick={() => navigate('/characters')}>更换</button>
          </div>

          <button className="btn btn-primary" style={{ width: '100%', height: 52, fontSize: 16 }} onClick={startQueue}>
            开始匹配
          </button>
          {lobbyMessage && <div role="status" className="panel" style={{ marginTop: 10, padding: 10, fontSize: 12, color: 'var(--text-dim)' }}>{lobbyMessage}</div>}

          <RiskPanel />

          <SpectatePanel />

          <TeamPanel />

          <div className="panel" style={{ marginTop: 14, padding: 14 }}>
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 10 }}>好友房间</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input aria-label="输入邀请码" value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))} placeholder="输入 8 位邀请码" maxLength={8} style={{ flex: 1, minWidth: 0 }} />
              <button className="btn btn-ghost" disabled={inviteLoading || inviteCode.length !== 8} onClick={() => void joinInviteRoom()}>加入</button>
            </div>
            <button className="btn btn-ghost" style={{ width: '100%', marginTop: 8 }} disabled={inviteLoading} onClick={() => void createInviteRoom()}>{inviteCode.length === 8 ? `当前邀请码：${inviteCode}` : '创建好友房间'}</button>
            {inviteMessage && <div role="status" style={{ marginTop: 8, fontSize: 12, color: 'var(--text-dim)' }}>{inviteMessage}</div>}
          </div>

          <div className="panel" style={{ marginTop: 20, padding: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}><h3 style={{ fontSize: 14, fontWeight: 800 }}>赛季排行榜</h3><span style={{ fontSize: 11, color: 'var(--text-mute)' }}>S1 · 前 5 · 赛季进行中</span></div>
            {leaderboard.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text-mute)' }}>暂无公开战绩，成为第一位登榜者。</div> : leaderboard.map((entry, index) => <div key={entry.username} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: index ? '1px solid var(--border)' : undefined }}><strong style={{ width: 22, color: index < 3 ? 'var(--accent)' : 'var(--text-mute)' }}>#{index + 1}</strong><span style={{ flex: 1, fontWeight: 700 }}>{entry.username}</span><span style={{ color: 'var(--accent)' }}>{entry.rating} 分</span><span style={{ fontSize: 11, color: 'var(--text-mute)' }}>{entry.wins} 胜</span></div>)}
          </div>

          {/* 段位阶梯 */}
          <div style={{ marginTop: 22 }}>
            <h3 style={{ fontSize: 14, fontWeight: 800, marginBottom: 10, color: 'var(--text-dim)' }}>段位阶梯</h3>
            <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
              {RANK_ORDER.map((t) => {
                const r = RANKS[t];
                const isCurrent = r.id === rank.id;
                return (
                  <div key={t} style={{ flexShrink: 0, textAlign: 'center', opacity: isCurrent ? 1 : 0.5 }}>
                    <div style={{ width: 44, height: 44, borderRadius: 12, display: 'grid', placeItems: 'center', background: isCurrent ? r.color : 'var(--bg-3)', fontSize: 18, border: isCurrent ? `2px solid ${r.color}` : '1px solid var(--border)' }}>
                      🏅
                    </div>
                    <div style={{ fontSize: 10, marginTop: 3, color: isCurrent ? r.color : 'var(--text-mute)', fontWeight: 700 }}>{r.name}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {phase === 'queue' && (
        <div className="card" style={{ padding: 32, textAlign: 'center' }}>
          <div className="loading-spinner" style={{ margin: '0 auto 18px' }} />
          <div style={{ fontSize: 18, fontWeight: 800 }}>正在匹配真人对手...</div>
          <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 6 }}>
            {mode === 'ranked' ? '排位赛' : '休闲赛'} · 已等待 {queueTime}s{queueCount > 0 ? ` · 另有 ${queueCount} 人排队` : ''}
          </div>
          {queueTime >= 15 && (
            <div style={{ fontSize: 12, color: 'var(--text-mute)', marginTop: 10, lineHeight: 1.6 }}>
              暂时没有其他玩家在排队，会继续等待真实玩家，不会安排人机对手。也可以取消后创建好友房间，邀请好友对战。
            </div>
          )}
          <button className="btn btn-ghost" style={{ marginTop: 20 }} onClick={cancelQueue}>取消匹配</button>
        </div>
      )}

      {phase === 'matched' && opponent && (
        <div className="card" style={{ padding: 24, animation: 'pop 0.4s ease' }}>
          <div style={{ textAlign: 'center', fontSize: 14, color: 'var(--text-dim)', fontWeight: 700, marginBottom: 4 }}>
            匹配成功! 真人对手已就位
          </div>
          <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-mute)', marginBottom: 16 }}>
            双方都点击准备后同时进入对局
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around' }}>
            <FighterSide name={user?.username ?? '你'} rating={rating} charId={selectedId} />
            <div style={{ fontSize: 24, fontWeight: 900, color: 'var(--accent-2)' }}>VS</div>
            <FighterSide name={opponent.name} rating={opponent.rating} charId={opponent.characterId} mirror />
          </div>
          <button className="btn btn-primary" style={{ width: '100%', height: 50, marginTop: 24, fontSize: 16 }} disabled={readyState === 'ready'} onClick={() => void readyForBattle()}>
            {readyState === 'ready' ? '已准备，等待对手…' : '准备开战!'}
          </button>
          {matchNotice && <div role="status" style={{ marginTop: 10, fontSize: 12, color: 'var(--text-dim)', textAlign: 'center' }}>{matchNotice}</div>}
          <button className="btn btn-ghost" style={{ width: '100%', marginTop: 10 }} onClick={leaveMatchedRoom}>
            返回大厅
          </button>
        </div>
      )}

      {phase === 'battle' && opponent && matchId && user && (
        <PvpArena
          matchId={matchId}
          myUserId={user.id}
          myRole={myRole}
          opponentName={opponent.name}
          onFinished={(result) => { void finishBattle(result) }}
          onReport={(reason) => { void fetch('/api/pvp/reports', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ matchId, reason, details: '来自对局内举报入口' }) }) }}
        />
      )}
      {phase === 'result' && matchResult && (
        <div className="card" style={{ padding: 32, textAlign: 'center', animation: 'pop 0.4s ease' }}>
          <div style={{ fontSize: 56, marginBottom: 8 }}>{matchResult.win ? '🎉' : '💀'}</div>
          <h2 style={{ fontSize: 28, fontWeight: 900, color: matchResult.win ? '#4ade80' : '#f43f5e' }}>
            {matchResult.win ? '胜利' : '失败'}
          </h2>
          {mode === 'ranked' && (
            <div style={{ fontSize: 16, marginTop: 10, fontWeight: 800, color: matchResult.ratingChange >= 0 ? '#4ade80' : '#f43f5e' }}>
              段位分 {matchResult.ratingChange >= 0 ? '+' : ''}{matchResult.ratingChange}
            </div>
          )}
          {matchResult.win && (
            <div style={{ fontSize: 13, color: 'var(--gold)', marginTop: 6 }}>
              🎖️ +30 荣誉 · 🪙 +100{matchResult.diamond > 0 ? ` · 💎 +${matchResult.diamond}` : ''}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, marginTop: 24 }}>
            <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => { setPhase('lobby'); setMatchResult(null); setOpponent(null); setMatchId(null); setReadyState('idle'); }}>
              返回
            </button>
            <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => { setPhase('lobby'); setMatchResult(null); startQueue(); }}>
              再来一局
            </button>
          </div>
          <button className="btn btn-ghost" style={{ width: '100%', marginTop: 10 }} onClick={() => { void navigator.clipboard?.writeText(`FightCCF PvP 再战邀请：${opponent?.name ?? '当前对手'}`); setInviteCopied(true); }}>
            {inviteCopied ? '邀请信息已复制' : '邀请对手再战'}
          </button>
        </div>
      )}
    </div>
  );
}

function RiskPanel() {
  const [events, setEvents] = useState<Array<{ event: { id: string; eventType: string; severity: string; createdAt: string; userId: string }; matchStatus?: string | null }>>([])
  const [banMessage, setBanMessage] = useState('')
  useEffect(() => { void fetch('/api/pvp/risk?limit=5', { cache: 'no-store' }).then((response) => response.ok ? response.json() as Promise<{ events?: typeof events }> : null).then((data) => { if (data?.events) setEvents(data.events) }).catch(() => undefined) }, [])
  if (events.length === 0) return null
  return <div className="panel" style={{ marginTop: 14, padding: 14, borderColor: '#f59e0b' }}><div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}><strong>风控事件</strong><span style={{ fontSize: 11, color: 'var(--text-mute)' }}>最近 5 条</span></div>{events.map(({ event, matchStatus }) => <div key={event.id} style={{ display: 'flex', gap: 8, padding: '7px 0', borderTop: '1px solid var(--border)', fontSize: 12 }}><span style={{ color: event.severity === 'high' ? '#fb7185' : '#f59e0b' }}>{event.severity}</span><span style={{ flex: 1 }}>{event.eventType}</span><span style={{ color: 'var(--text-mute)' }}>{matchStatus ?? '未知'}</span><button className="btn btn-ghost" style={{ fontSize: 10, padding: '4px 7px' }} onClick={() => { const reason = window.prompt('封禁原因'); if (!reason) return; void fetch('/api/pvp/risk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'ban', userId: event.userId, reason }) }).then((response) => setBanMessage(response.ok ? '封禁记录已创建' : '封禁失败')) }}>封禁</button></div>)}{banMessage && <div role="status" style={{ marginTop: 8, fontSize: 12, color: 'var(--text-dim)' }}>{banMessage}</div>}</div>
}

function SpectatePanel() {
  const [matches, setMatches] = useState<Array<{ id: string; status: string; createdAt: string }>>([])
  const [watching, setWatching] = useState<string | null>(null)
  const [message, setMessage] = useState('')

  useEffect(() => {
    void fetch('/api/pvp/matches', { cache: 'no-store' }).then((response) => response.ok ? response.json() as Promise<{ matches?: typeof matches }> : null).then((data) => setMatches(data?.matches ?? [])).catch(() => undefined)
  }, [])

  const toggleWatch = async (matchId: string) => {
    const intent = watching === matchId ? 'leave' : 'join'
    const response = await fetch('/api/pvp/spectate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ matchId, intent }) })
    const data = await response.json() as { error?: string; watching?: boolean }
    if (!response.ok) { setMessage(data.error ?? '观战操作失败'); return }
    setWatching(data.watching ? matchId : null); setMessage(data.watching ? '��进入观战席位，回放时间线将持续同步' : '已离开观战席位')
  }

  return <div className="panel" style={{ marginTop: 14, padding: 14 }}><div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}><strong>观战席</strong><span style={{ fontSize: 11, color: 'var(--text-mute)' }}>{matches.length} 场可观战</span></div>{matches.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text-mute)' }}>暂无进行中的对局</div> : matches.slice(0, 3).map((match) => <div key={match.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--border)' }}><span style={{ flex: 1, fontSize: 12 }}>对局 {match.id.slice(0, 8)} · {match.status === 'active' ? '进行中' : '等待中'}</span><button className="btn btn-ghost" onClick={() => void toggleWatch(match.id)}>{watching === match.id ? '离开' : '观战'}</button></div>)}{message && <div role="status" style={{ marginTop: 8, fontSize: 12, color: 'var(--text-dim)' }}>{message}</div>}</div>
}

function TeamPanel() {
  const [name, setName] = useState('')
  const [tag, setTag] = useState('')
  const [message, setMessage] = useState('')
  const [teams, setTeams] = useState<Array<{ team: { name: string; tag: string }; role: string }>>([])
  const [invites, setInvites] = useState<Array<{ invite: { id: string }; team: { name: string; tag: string } }>>([])

  const loadTeams = async () => {
    const response = await fetch('/api/pvp/teams', { cache: 'no-store' })
    if (!response.ok) return
    const data = await response.json() as { memberships?: typeof teams; invites?: typeof invites }
    setTeams(data.memberships ?? [])
    setInvites(data.invites ?? [])
  }

  useEffect(() => { void loadTeams() }, [])

  const createTeam = async () => {
    const response = await fetch('/api/pvp/teams', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intent: 'create', name, tag }) })
    const data = await response.json() as { error?: string; team?: { name: string; tag: string } }
    setMessage(response.ok && data.team ? `战队 ${data.team.name} [${data.team.tag}] 已创建` : data.error ?? '创建失败')
    if (response.ok) { setName(''); setTag(''); void loadTeams() }
  }

  const acceptInvite = async (inviteId: string) => {
    const response = await fetch('/api/pvp/teams', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intent: 'accept', inviteId }) })
    setMessage(response.ok ? '已加入战队' : '接受邀请失败')
    if (response.ok) void loadTeams()
  }

  return <div className="panel" style={{ marginTop: 14, padding: 14 }}>
    <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 10 }}>战队 / 公会</div>
    {teams.map(({ team, role }) => <div key={team.name} style={{ marginBottom: 8, fontSize: 12, color: 'var(--text-dim)' }}>当前战队：<strong style={{ color: 'var(--text)' }}>{team.name} [{team.tag}]</strong> · {role === 'owner' ? '队长' : '成员'}</div>)}
    {invites.map(({ invite, team }) => <div key={invite.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, fontSize: 12 }}><span style={{ flex: 1 }}>收到加入 {team.name} [{team.tag}] 的邀请</span><button className="btn btn-ghost" onClick={() => void acceptInvite(invite.id)}>接受</button></div>)}
    <div style={{ display: 'flex', gap: 8 }}><input aria-label="战队名称" value={name} onChange={(event) => setName(event.target.value)} placeholder="战队名称" maxLength={32} style={{ flex: 1, minWidth: 0 }} /><input aria-label="战队标签" value={tag} onChange={(event) => setTag(event.target.value.toUpperCase().slice(0, 5))} placeholder="TAG" maxLength={5} style={{ width: 76 }} /><button className="btn btn-ghost" disabled={!name.trim() || !tag.trim()} onClick={() => void createTeam()}>创建</button></div>
    {message && <div role="status" style={{ marginTop: 8, fontSize: 12, color: 'var(--text-dim)' }}>{message}</div>}
  </div>
}

function ModeButton({ active, onClick, title, desc, icon }: { active: boolean; onClick: () => void; title: string; desc: string; icon: string }) {
  return (
    <button
      onClick={onClick}
      className="card"
      style={{ flex: 1, padding: 16, textAlign: 'center', borderColor: active ? 'var(--accent)' : 'var(--border)', background: active ? 'rgba(245,158,11,0.1)' : undefined }}
    >
      <div style={{ fontSize: 26 }}>{icon}</div>
      <div style={{ fontWeight: 800, fontSize: 15, marginTop: 4, color: active ? 'var(--accent)' : 'var(--text)' }}>{title}</div>
      <div style={{ fontSize: 11, color: 'var(--text-mute)' }}>{desc}</div>
    </button>
  );
}

function FighterSide({ name, rating, charId, mirror }: { name: string; rating: number; charId: string | null; mirror?: boolean }) {
  const c = charId ? getCharacter(charId) : undefined;
  return (
    <div style={{ textAlign: 'center', transform: mirror ? 'scaleX(-1)' : undefined }}>
      <div style={{ transform: mirror ? 'scaleX(-1)' : undefined }}>
        <StickAvatar color={c?.avatarColor ?? '#fff'} element={c?.element ?? 'fire'} size={64} pose="attack" />
        <div style={{ fontWeight: 800, fontSize: 13, marginTop: 4, maxWidth: 90, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</div>
        <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{rating} 分</div>
      </div>
    </div>
  );
}
