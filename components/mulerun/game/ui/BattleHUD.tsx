import { memo } from 'react';
import { HealthBar } from './HealthBar';
import { EnergyBar } from './EnergyBar';
import { SkillBar, type SkillSlot } from './SkillBar';
import { ComboDisplay } from './ComboDisplay';

export interface HUDState {
  playerName: string;
  playerHp: number;
  playerMaxHp: number;
  energy: number;
  maxEnergy: number;
  combo: number;
  comboWindow: number;
  timeRemaining: number;
  skills: SkillSlot[];
  /** 最近释放的技能名浮字（age 为已显示秒数） */
  callout?: { name: string; key: number; age: number; color: string } | null;
}

interface Props {
  state: HUDState;
  onSkillTap?: (index: number) => void;
  onBasicTap?: () => void;
}

function BattleHUDComp({ state, onSkillTap, onBasicTap }: Props) {
  const lowTime = state.timeRemaining <= 10;
  return (
    <>
      {/* 顶部：计时器 */}
      <div style={{ position: 'absolute', top: 14, left: '50%', transform: 'translateX(-50%)', textAlign: 'center' }}>
        <div
          style={{
            fontSize: 30,
            fontWeight: 900,
            color: lowTime ? '#f43f5e' : '#fff',
            textShadow: '0 2px 6px rgba(0,0,0,0.7)',
            animation: lowTime ? 'pulse 0.6s infinite' : undefined,
          }}
        >
          {Math.ceil(state.timeRemaining)}
        </div>
      </div>

      {/* 技能名浮字：让每个角色专属技能在释放时被看见 */}
      {state.callout && (() => {
        const { name, key, age, color } = state.callout;
        const t = Math.min(1, age / 1.2);
        const fadeIn = Math.min(1, age / 0.1);
        const fadeOut = t < 0.62 ? 1 : Math.max(0, 1 - (t - 0.62) / 0.38);
        return (
          <div
            key={key}
            aria-live="polite"
            style={{
              position: 'absolute',
              top: 58,
              left: 0,
              right: 0,
              textAlign: 'center',
              pointerEvents: 'none',
              opacity: fadeIn * fadeOut,
              transform: `translateY(${-t * 10}px) scale(${0.9 + fadeIn * 0.1})`,
            }}
          >
            <span
              style={{
                display: 'inline-block',
                padding: '2px 14px',
                borderRadius: 999,
                fontSize: 18,
                fontWeight: 900,
                letterSpacing: 1,
                color,
                background: 'rgba(7,10,18,0.55)',
                textShadow: `0 2px 10px rgba(0,0,0,0.85), 0 0 18px ${color}`,
              }}
            >
              {name}
            </span>
          </div>
        );
      })()}

      {/* 连击 */}
      <ComboDisplay combo={state.combo} windowRatio={state.comboWindow} />

      {/* 底部：玩家状态与技能 */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          padding: '14px 16px calc(14px + env(safe-area-inset-bottom))',
          background: 'linear-gradient(to top, rgba(7,10,18,0.92), rgba(7,10,18,0))',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ maxWidth: 340, margin: '0 auto', width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <HealthBar current={state.playerHp} max={state.playerMaxHp} label={state.playerName} />
          <EnergyBar current={state.energy} max={state.maxEnergy} />
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', alignItems: 'center' }}>
          <button
            onClick={onBasicTap}
            aria-label="普通攻击"
            style={{
              width: 64,
              height: 66,
              borderRadius: 12,
              border: '2px solid rgba(255,255,255,0.5)',
              background: 'linear-gradient(160deg, rgba(255,255,255,0.2), rgba(0,0,0,0.4))',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <span style={{ fontSize: 18, fontWeight: 900, color: '#fff' }}>I</span>
            <span style={{ fontSize: 9, color: '#cbd5e1', fontWeight: 700 }}>攻击</span>
          </button>
          <SkillBar slots={state.skills} energy={state.energy} onTap={onSkillTap} />
        </div>
      </div>
    </>
  );
}

export const BattleHUD = memo(BattleHUDComp);
