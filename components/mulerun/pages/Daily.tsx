import { useState } from 'react';
import { useAuthStore } from '@/stores/authStore';
import { useDailyStore } from '@/stores/dailyStore';
import { claimDailyCheckIn, claimDailyMission } from '@/services/gameActions';
import {
  CHECK_IN_REWARDS,
  DAILY_MISSIONS,
  BATTLE_RATING_DIAMONDS,
  PVP_WIN_DIAMOND_REWARD,
  checkInStatus,
  gameDayKey,
  missionCount,
  rewardLabel,
} from '@/lib/fightccf/daily';

const DIAMOND_SOURCES = [
  { icon: '📅', title: '每日签到', desc: '连续签到 7 天一个循环，单日 30~150 钻石', accent: '#38bdf8' },
  { icon: '🎯', title: '每日任务', desc: '首胜、连击、召唤、对战，每日最多 140 钻石', accent: '#fbbf24' },
  { icon: '⭐', title: '评级通关', desc: `每次通关 S +${BATTLE_RATING_DIAMONDS.S} / A +${BATTLE_RATING_DIAMONDS.A} / B +${BATTLE_RATING_DIAMONDS.B} 钻石`, accent: '#f59e0b' },
  { icon: '🛡️', title: '关卡首通', desc: '普通关 +10，章节首领 +60 钻石（首次通关）', accent: '#a855f7' },
  { icon: '🏆', title: '实时对战胜利', desc: `每赢 1 场 PVP 额外 +${PVP_WIN_DIAMOND_REWARD} 钻石`, accent: '#f43f5e' },
  { icon: '🎖️', title: '成就奖励', desc: '完成战斗、收集、进度类成就领取钻石', accent: '#4ade80' },
  { icon: '🛒', title: '商店兑换', desc: '荣誉 500 换 300 钻；金币 1200 换 80 钻（限 5 次）', accent: '#38bdf8' },
  { icon: '🏅', title: '赛季奖励', desc: 'PVP 赛季达成条件后领取专属奖励', accent: '#fbbf24' },
];

export default function Daily() {
  const user = useAuthStore((s) => s.user);
  const checkIn = useDailyStore((s) => s.checkIn);
  const missions = useDailyStore((s) => s.missions);
  const [toast, setToast] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const today = gameDayKey();
  const status = checkInStatus(checkIn, today);
  const claimedDays = status.cycleDay - 1;
  const todayMissions = missions.date === today ? missions : null;

  function showToast(message: string) {
    setToast(message);
    setTimeout(() => setToast(null), 2200);
  }

  async function handleCheckIn() {
    if (pending) return;
    setPending('check-in');
    try {
      const result = await claimDailyCheckIn();
      showToast(`签到成功：第 ${result.day} 天 · ${rewardLabel(result.reward)}`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '签到失败，请稍后重试');
    } finally {
      setPending(null);
    }
  }

  async function handleMission(missionId: string) {
    if (pending) return;
    setPending(missionId);
    try {
      const result = await claimDailyMission(missionId);
      showToast(`任务完成：${result.name} · ${rewardLabel(result.reward)}`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '领取失败，请稍后重试');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="page">
      <h1 className="page-title">每日福利</h1>
      <p className="page-sub">
        每日签到与任务按时刷新（北京时间 0 点）· 当前持有 💎 {user?.currency.diamond ?? 0}
      </p>

      {/* 每日签到 */}
      <div
        className="card anim-in"
        style={{
          padding: 18,
          marginBottom: 18,
          background:
            'linear-gradient(125deg, rgba(56,189,248,0.16), rgba(168,85,247,0.08) 55%, transparent), linear-gradient(180deg, var(--bg-2), var(--bg-1))',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 10 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 900 }}>每日签到</div>
            <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 2 }}>
              {status.checkedToday
                ? `今日已签到 · 连续 ${checkIn.streak} 天`
                : checkIn.streak > 0 && status.nextStreak > 1
                  ? `连续签到 ${checkIn.streak} 天，今日签到可续到第 ${status.nextStreak} 天`
                  : '开启新的 7 天签到循环'}
            </div>
          </div>
          <button
            className="btn btn-primary"
            style={{ flexShrink: 0, height: 40, fontSize: 13, padding: '0 18px' }}
            disabled={status.checkedToday || pending === 'check-in'}
            onClick={() => void handleCheckIn()}
          >
            {status.checkedToday ? '今日已签' : pending === 'check-in' ? '签到中...' : `签到领 ${status.reward.diamond} 💎`}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
          {CHECK_IN_REWARDS.map((item) => {
            const done = item.day <= claimedDays || (status.checkedToday && item.day === status.cycleDay);
            const current = item.day === status.cycleDay;
            return (
              <div
                key={item.day}
                aria-label={`第 ${item.day} 天奖励 ${rewardLabel(item.reward)}${done ? ' 已领取' : current ? ' 今日' : ''}`}
                style={{
                  padding: '10px 2px',
                  borderRadius: 10,
                  textAlign: 'center',
                  border: `1px solid ${current ? 'var(--diamond)' : done ? 'rgba(56,189,248,0.35)' : 'var(--border-soft)'}`,
                  background: current
                    ? 'linear-gradient(180deg, rgba(56,189,248,0.2), rgba(56,189,248,0.04))'
                    : done
                      ? 'rgba(56,189,248,0.07)'
                      : 'var(--bg-2)',
                  boxShadow: current ? '0 0 14px rgba(56,189,248,0.25)' : 'none',
                  opacity: done && !current ? 0.75 : 1,
                }}
              >
                <div style={{ fontSize: 10, color: current ? 'var(--diamond)' : 'var(--text-mute)', fontWeight: 700 }}>
                  第{item.day}天
                </div>
                <div style={{ fontSize: item.day === 7 ? 15 : 14, fontWeight: 900, color: 'var(--diamond)', margin: '4px 0 2px' }}>
                  💎{item.reward.diamond}
                </div>
                <div style={{ fontSize: 9, color: 'var(--text-mute)' }}>🪙{item.reward.gold}</div>
                <div style={{ fontSize: 9, fontWeight: 800, marginTop: 4, color: done ? 'var(--success)' : current ? 'var(--accent)' : 'var(--text-mute)' }}>
                  {done ? '已领' : current ? '今日' : '待签'}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 每日任务 */}
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 }}>
        <h3 style={{ fontSize: 16, fontWeight: 800 }}>每日任务</h3>
        <span style={{ fontSize: 11, color: 'var(--text-mute)' }}>完成即可领取 · 次日 0 点重置</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 22 }}>
        {DAILY_MISSIONS.map((mission) => {
          const progress = missionCount(missions, mission, today);
          const done = progress >= mission.target;
          const claimed = Boolean(todayMissions?.claimed[mission.id]);
          const pct = Math.min(100, (progress / mission.target) * 100);
          return (
            <div
              key={mission.id}
              className="card"
              style={{
                padding: 14,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                borderColor: done && !claimed ? 'var(--accent)' : 'var(--border)',
                opacity: claimed ? 0.72 : 1,
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontWeight: 800, fontSize: 14 }}>{mission.name}</span>
                  {done && !claimed && (
                    <span className="chip" style={{ color: 'var(--success)', padding: '1px 7px', fontSize: 10 }}>可领取</span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 1 }}>{mission.description}</div>
                <div
                  role="progressbar"
                  aria-label={`${mission.name}进度`}
                  aria-valuemin={0}
                  aria-valuemax={mission.target}
                  aria-valuenow={progress}
                  style={{ height: 6, background: 'var(--bg-3)', borderRadius: 3, overflow: 'hidden', marginTop: 8 }}
                >
                  <div style={{ height: '100%', width: `${pct}%`, background: done ? 'var(--success)' : 'var(--diamond)', transition: 'width 0.3s ease' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 5, gap: 8 }}>
                  <span style={{ fontSize: 10, color: 'var(--text-mute)', fontWeight: 700 }}>
                    {progress} / {mission.target}
                  </span>
                  <span style={{ fontSize: 10, color: 'var(--diamond)', fontWeight: 700 }}>{rewardLabel(mission.reward)}</span>
                </div>
              </div>
              <button
                className={done && !claimed ? 'btn btn-primary' : 'btn btn-ghost'}
                style={{ flexShrink: 0, height: 36, fontSize: 12, minWidth: 66 }}
                disabled={!done || claimed || pending === mission.id}
                onClick={() => void handleMission(mission.id)}
              >
                {claimed ? '已领取' : pending === mission.id ? '领取中...' : done ? '领取' : '进行中'}
              </button>
            </div>
          );
        })}
      </div>

      {/* 钻石获取途径 */}
      <h3 style={{ fontSize: 16, fontWeight: 800, marginBottom: 10 }}>钻石获取途径一览</h3>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' }}>
        {DIAMOND_SOURCES.map((source) => (
          <div key={source.title} className="panel" style={{ padding: 14, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <span
              aria-hidden="true"
              style={{
                width: 34,
                height: 34,
                flexShrink: 0,
                borderRadius: 10,
                display: 'grid',
                placeItems: 'center',
                fontSize: 17,
                background: `${source.accent}1f`,
                border: `1px solid ${source.accent}55`,
              }}
            >
              {source.icon}
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 800 }}>{source.title}</div>
              <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 2, lineHeight: 1.5 }}>{source.desc}</div>
            </div>
          </div>
        ))}
      </div>

      {toast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: 90,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 200,
            padding: '10px 20px',
            borderRadius: 999,
            background: 'var(--bg-elev)',
            border: '1px solid var(--accent)',
            color: '#fff',
            fontWeight: 700,
            fontSize: 14,
            boxShadow: 'var(--shadow)',
            animation: 'fadeInUp 0.25s ease',
            whiteSpace: 'nowrap',
            maxWidth: '92vw',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
