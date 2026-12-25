import type { HitEffectType } from '../types';

// ============================================================
// 敌人攻击档案：造型（enemyForms）决定它长什么样，这里决定它怎么打。
// 每只算法怪都有专属的普攻节奏 + 一个带预警的「招牌技能」，
// 技能种类（beam / aoe / chain / volley / dash / pull）决定预警形状与结算方式。
// ============================================================

export type EnemyNormalKind = 'melee' | 'ranged';
export type EnemySkillKind = 'beam' | 'aoe' | 'chain' | 'volley' | 'dash' | 'pull';

export interface EnemyAttackPattern {
  kind: EnemyNormalKind;
  /** 近战：出手距离；远程：最大射程 */
  range: number;
  cooldown: number;
  windup: number;
  hits: number;
  interval: number;
  multiplier: number;
  effect: HitEffectType;
  size?: number;
  /** 远程弹道速度（px/s） */
  speed?: number;
  /** 近战扑击冲量（px/s），0 表示原地出手 */
  lunge?: number;
}

export interface EnemySkillPattern {
  name: string;
  kind: EnemySkillKind;
  /** 进入施法距离的阈值 */
  range: number;
  cooldown: number;
  /** 预警时长（秒） */
  telegraph: number;
  multiplier: number;
  hits: number;
  interval: number;
  effect: HitEffectType;
  /** beam：光束半宽；aoe / dash：范围半径；volley：弹体大小 */
  radius: number;
  /** 以敌人自身为中心释放 */
  atSelf?: boolean;
  /** volley：弹体数量 / 相邻弹体夹角（弧度） / 落点随机偏移 */
  count?: number;
  spread?: number;
  jitter?: number;
  /** 敌人损失的生命越多，伤害越高 */
  missingHpBonus?: number;
  speed?: number;
}

export interface EnemyAttackProfile {
  normal: EnemyAttackPattern;
  skill: EnemySkillPattern;
}

const MELEE: EnemyAttackPattern = {
  kind: 'melee',
  range: 76,
  cooldown: 1.7,
  windup: 0.2,
  hits: 1,
  interval: 0.2,
  multiplier: 1,
  effect: 'hit',
  size: 34,
  lunge: 200,
};

const RANGED: EnemyAttackPattern = {
  kind: 'ranged',
  range: 300,
  cooldown: 1.9,
  windup: 0.22,
  hits: 1,
  interval: 0.2,
  multiplier: 0.8,
  effect: 'arrow',
  size: 38,
  speed: 500,
};

const PROFILES: Record<string, EnemyAttackProfile> = {
  bubble_sort: {
    normal: { ...MELEE, cooldown: 1.55, windup: 0.16, hits: 3, interval: 0.16, multiplier: 0.38, effect: 'bubble', size: 30, lunge: 110 },
    skill: { name: '冒泡上浮', kind: 'volley', range: 300, cooldown: 6.8, telegraph: 0.8, multiplier: 0.45, hits: 1, interval: 0.2, effect: 'bubble', radius: 20, count: 3, spread: 0.16, speed: 340 },
  },
  quick_sort: {
    normal: { ...MELEE, range: 82, cooldown: 1.35, windup: 0.12, hits: 2, interval: 0.14, multiplier: 0.48, effect: 'slash', size: 44, lunge: 300 },
    skill: { name: '基准分割', kind: 'aoe', range: 240, cooldown: 6.4, telegraph: 0.8, multiplier: 1.3, hits: 1, interval: 0.2, effect: 'split', radius: 92 },
  },
  binary_search: {
    normal: { ...RANGED, cooldown: 1.9, multiplier: 0.78, effect: 'arrow', speed: 520 },
    skill: { name: '折半锁定', kind: 'beam', range: 360, cooldown: 7.5, telegraph: 0.95, multiplier: 1.25, hits: 1, interval: 0.2, effect: 'pierce', radius: 26 },
  },
  greedy: {
    normal: { ...MELEE, cooldown: 1.65, windup: 0.22, multiplier: 1.05, effect: 'hit', size: 40, lunge: 300 },
    skill: { name: '贪心吞噬', kind: 'dash', range: 300, cooldown: 7.5, telegraph: 0.72, multiplier: 1.35, hits: 1, interval: 0.2, effect: 'hit', radius: 74 },
  },
  union_find: {
    normal: { ...MELEE, cooldown: 1.9, windup: 0.26, multiplier: 1.1, effect: 'chain', size: 40, lunge: 60 },
    skill: { name: '路径压缩', kind: 'pull', range: 300, cooldown: 8, telegraph: 0.85, multiplier: 1.05, hits: 1, interval: 0.2, effect: 'chain', radius: 34 },
  },
  dfs: {
    normal: { ...MELEE, range: 132, cooldown: 1.75, windup: 0.24, multiplier: 1.02, effect: 'pierce', size: 40, lunge: 160 },
    skill: { name: '一路到底', kind: 'beam', range: 420, cooldown: 8, telegraph: 1.0, multiplier: 1.45, hits: 1, interval: 0.2, effect: 'pierce', radius: 32 },
  },
  bfs: {
    normal: { ...RANGED, cooldown: 1.9, multiplier: 0.8, effect: 'grid', size: 40, speed: 430 },
    skill: { name: '层层扩散', kind: 'aoe', range: 210, cooldown: 7.5, telegraph: 0.9, multiplier: 1.2, hits: 1, interval: 0.2, effect: 'grid', radius: 160, atSelf: true },
  },
  dynamic_programming: {
    normal: { ...MELEE, cooldown: 1.7, windup: 0.22, multiplier: 1.0, effect: 'segment', size: 36, lunge: 140 },
    skill: { name: '状态转移', kind: 'volley', range: 310, cooldown: 7.5, telegraph: 0.9, multiplier: 0.5, hits: 1, interval: 0.26, effect: 'segment', radius: 24, count: 3, spread: 0, speed: 420, missingHpBonus: 0.6 },
  },
  topological_sort: {
    normal: { ...MELEE, cooldown: 1.5, windup: 0.18, multiplier: 0.95, effect: 'chain', size: 36, lunge: 180 },
    skill: { name: '依赖链', kind: 'chain', range: 320, cooldown: 6.8, telegraph: 0.85, multiplier: 0.48, hits: 3, interval: 0.24, effect: 'chain', radius: 40 },
  },
  segment_tree: {
    normal: { ...RANGED, cooldown: 1.9, windup: 0.24, multiplier: 0.82, effect: 'segment', size: 40, speed: 470 },
    skill: { name: '区间覆盖', kind: 'aoe', range: 300, cooldown: 7, telegraph: 0.9, multiplier: 1.3, hits: 1, interval: 0.2, effect: 'segment', radius: 108 },
  },
  trie: {
    normal: { ...RANGED, cooldown: 1.8, windup: 0.2, multiplier: 0.78, effect: 'split', size: 38, speed: 500 },
    skill: { name: '前缀分叉', kind: 'volley', range: 320, cooldown: 6.6, telegraph: 0.8, multiplier: 0.52, hits: 1, interval: 0.13, effect: 'split', radius: 22, count: 3, spread: 0.22, speed: 520 },
  },
  minimum_spanning_tree: {
    normal: { ...MELEE, cooldown: 1.8, windup: 0.24, multiplier: 1.05, effect: 'chain', size: 40, lunge: 120 },
    skill: { name: '最小代价连边', kind: 'chain', range: 300, cooldown: 8, telegraph: 0.95, multiplier: 0.65, hits: 2, interval: 0.34, effect: 'chain', radius: 42 },
  },
  fft: {
    normal: { ...RANGED, cooldown: 1.8, multiplier: 0.82, effect: 'wave', size: 40, speed: 520 },
    skill: { name: '频域共振', kind: 'beam', range: 380, cooldown: 7.5, telegraph: 0.95, multiplier: 0.45, hits: 3, interval: 0.24, effect: 'wave', radius: 30 },
  },
  kmp: {
    normal: { ...MELEE, range: 80, cooldown: 1.25, windup: 0.12, hits: 2, interval: 0.13, multiplier: 0.45, effect: 'slash', size: 38, lunge: 220 },
    skill: { name: '失配回跳', kind: 'dash', range: 320, cooldown: 6.8, telegraph: 0.72, multiplier: 1.3, hits: 1, interval: 0.2, effect: 'split', radius: 72 },
  },
  dijkstra: {
    normal: { ...RANGED, cooldown: 1.9, multiplier: 0.8, effect: 'chain', size: 36, speed: 500 },
    skill: { name: '最短路径', kind: 'dash', range: 360, cooldown: 7.2, telegraph: 0.78, multiplier: 1.3, hits: 1, interval: 0.2, effect: 'chain', radius: 74 },
  },
  hash_table: {
    normal: { ...RANGED, range: 280, cooldown: 1.7, windup: 0.2, multiplier: 0.78, effect: 'split', size: 34, speed: 540 },
    skill: { name: '哈希冲突', kind: 'volley', range: 320, cooldown: 6.6, telegraph: 0.78, multiplier: 0.42, hits: 1, interval: 0.1, effect: 'split', radius: 20, count: 4, spread: 0.1, jitter: 56, speed: 560 },
  },
  max_flow: {
    normal: { ...MELEE, range: 82, cooldown: 2.0, windup: 0.28, multiplier: 1.15, effect: 'hit', size: 44, lunge: 80 },
    skill: { name: '最小割', kind: 'beam', range: 460, cooldown: 9, telegraph: 1.15, multiplier: 1.55, hits: 1, interval: 0.2, effect: 'pierce', radius: 44 },
  },
  suffix_automaton: {
    normal: { ...MELEE, range: 82, cooldown: 1.4, windup: 0.16, hits: 2, interval: 0.15, multiplier: 0.46, effect: 'split', size: 36, lunge: 180 },
    skill: { name: '状态回跳', kind: 'chain', range: 310, cooldown: 7, telegraph: 0.85, multiplier: 0.5, hits: 3, interval: 0.2, effect: 'split', radius: 40 },
  },
};

const DEFAULT_PROFILE: EnemyAttackProfile = {
  normal: { ...MELEE },
  skill: { name: '边界检查', kind: 'beam', range: 240, cooldown: 7, telegraph: 0.85, multiplier: 1.15, hits: 1, interval: 0.2, effect: 'pierce', radius: 28 },
};

export function getEnemyAttackProfile(characterId?: string): EnemyAttackProfile {
  return (characterId && PROFILES[characterId]) || DEFAULT_PROFILE;
}

// ============================================================
// 预警与弹道的绘制（只负责画，不改战斗状态）
// ============================================================

export interface EnemyTelegraphView {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: EnemySkillKind;
  radius: number;
  /** 0 -> 1 读条进度 */
  progress: number;
  color: string;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawEnemyTelegraph(ctx: CanvasRenderingContext2D, v: EnemyTelegraphView): void {
  const { x1, y1, x2, y2, color } = v;
  const clamped = Math.max(0, Math.min(1, v.progress));
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  const ang = Math.atan2(dy, dx);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;

  if (v.kind === 'aoe') {
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 9]);
    ctx.lineDashOffset = -clamped * 46;
    ctx.beginPath();
    ctx.arc(x2, y2, v.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.1 + clamped * 0.16;
    ctx.beginPath();
    ctx.arc(x2, y2, v.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.35 + clamped * 0.3;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x2, y2, v.radius * clamped, 0, Math.PI * 2);
    ctx.stroke();
  } else if (v.kind === 'beam') {
    const half = Math.max(10, v.radius);
    ctx.globalAlpha = 0.15;
    ctx.lineWidth = half * 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = Math.max(2, half * 0.16);
    ctx.setLineDash([12, 10]);
    ctx.lineDashOffset = -clamped * 60;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.3 + clamped * 0.25;
    ctx.lineWidth = half * 2 * Math.max(0.12, clamped);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (v.kind === 'chain') {
    const nodes = Math.max(2, Math.round(dist / 64));
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 7]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 1; i <= nodes; i++) {
      const u = i / nodes;
      const lit = u <= clamped + 0.01;
      ctx.globalAlpha = lit ? 0.95 : 0.4;
      ctx.beginPath();
      ctx.arc(x1 + dx * u, y1 + dy * u, lit ? 7 : 4.5, 0, Math.PI * 2);
      if (lit) ctx.fill();
      else ctx.stroke();
    }
  } else if (v.kind === 'pull') {
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 10]);
    ctx.lineDashOffset = clamped * 40;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 3; i++) {
      const u = 0.25 + i * 0.25 + ((clamped * 0.5) % 0.2);
      const px = x1 + dx * u;
      const py = y1 + dy * u;
      const a = ang + Math.PI;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a - 0.5) * 10, py + Math.sin(a - 0.5) * 10);
      ctx.lineTo(px, py);
      ctx.lineTo(px + Math.cos(a + 0.5) * 10, py + Math.sin(a + 0.5) * 10);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x2, y2, v.radius, 0, Math.PI * 2);
    ctx.stroke();
  } else if (v.kind === 'dash') {
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 9]);
    ctx.lineDashOffset = -clamped * 50;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.arc(x2, y2, v.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.1 + clamped * 0.14;
    ctx.fill();
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x2, y2, v.radius * clamped, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // volley：扇形瞄准线 + 落点准星
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.5;
    for (const s of [-1, 0, 1]) {
      const a = ang + s * 0.2;
      const len = Math.min(dist + 40, 280);
      ctx.setLineDash([6, 8]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 + Math.cos(a) * len, y1 + Math.sin(a) * len);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(x2, y2, 42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.3 + clamped * 0.4;
    ctx.beginPath();
    ctx.arc(x2, y2, 42 * clamped, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** 敌人头顶的技能名浮牌，帮助玩家识别正在蓄力的是哪一招 */
export function drawEnemySkillCallout(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  name: string,
  color: string,
  progress: number
): void {
  const p = Math.max(0, Math.min(1, progress));
  ctx.save();
  ctx.globalAlpha = p < 0.86 ? 1 : Math.max(0, (1 - p) / 0.14);
  ctx.font = '800 13px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(name).width + 20;
  const h = 24;
  const bx = x - w / 2;
  const by = y - h / 2;
  ctx.fillStyle = 'rgba(8, 12, 24, 0.85)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, bx, by, w, h, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillRect(bx + 6, by + h - 5, (w - 12) * p, 2);
  ctx.fillStyle = '#fff';
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.fillText(name, x, y);
  ctx.restore();
}

export interface EnemyProjectileView {
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  effect: HitEffectType;
  color: string;
  radius: number;
}

/** 敌方飞行道具：按算法特效类型画出可辨识的弹体 */
export function drawEnemyProjectile(ctx: CanvasRenderingContext2D, p: EnemyProjectileView): void {
  const r = p.radius;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(Math.atan2(p.dirY, p.dirX));
  ctx.strokeStyle = p.color;
  ctx.fillStyle = p.color;
  ctx.shadowColor = p.color;
  ctx.shadowBlur = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (p.effect) {
    case 'arrow': {
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-r * 0.9, 0);
      ctx.lineTo(r * 0.7, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.9, 0);
      ctx.lineTo(r * 0.2, -r * 0.42);
      ctx.moveTo(r * 0.9, 0);
      ctx.lineTo(r * 0.2, r * 0.42);
      ctx.stroke();
      break;
    }
    case 'bubble': {
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'wave': {
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i <= 12; i++) {
        const u = i / 12;
        const x = -r + u * r * 2;
        const y = Math.sin(u * Math.PI * 4) * r * 0.4;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      break;
    }
    case 'segment': {
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
      ctx.globalAlpha = 0.3;
      ctx.fillRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
      break;
    }
    case 'split': {
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-r * 0.8, 0);
      ctx.lineTo(0, 0);
      ctx.lineTo(r * 0.8, -r * 0.6);
      ctx.moveTo(0, 0);
      ctx.lineTo(r * 0.8, r * 0.6);
      ctx.stroke();
      break;
    }
    case 'chain': {
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(r * 0.45, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(r * 0.55, 0, r * 0.38, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'grid': {
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1);
      ctx.globalAlpha = 0.45;
      ctx.strokeRect(-r * 0.28, -r * 0.28, r * 0.56, r * 0.56);
      break;
    }
    default: {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
