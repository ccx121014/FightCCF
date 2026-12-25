import { ELEMENTS } from '@shared/constants';
import type { BattleUnit } from '../entities/BattleUnit';
import type { DamageNumber, HitEffect, PoseStyle } from '../types';

// ---- 缓动与插值工具 ----
const clamp01 = (u: number) => Math.max(0, Math.min(1, u));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const easeOutCubic = (u: number) => 1 - Math.pow(1 - u, 3);
const easeInCubic = (u: number) => u * u * u;
const easeInOutCubic = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

function mixHex(a: string, b: string, u: number): string {
  const parse = (hex: string): [number, number, number] => {
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  return `rgb(${Math.round(lerp(r1, r2, u))},${Math.round(lerp(g1, g2, u))},${Math.round(lerp(b1, b2, u))})`;
}

// ---- 姿态关键帧：手臂角（0 = 竖直向下，正值朝面向方向）+ 下盘站姿 ----
interface ArmPose {
  fA1: number; // 前臂上臂角
  fA2: number; // 前臂肘部相对弯角
  bA1: number;
  bA2: number;
}
interface BodyPose {
  crouch: number; // 0..1 重心下沉
  step: number; // 前脚前伸（R 倍数）
  back: number; // 后脚后撤（R 倍数）
  lean: number; // 命中时的前倾
}
interface StrikeKey {
  chamber: ArmPose;
  strike: ArmPose;
  lead: 'front' | 'back';
}

const REST_ARMS: ArmPose = { fA1: 0.42, fA2: 0.62, bA1: -0.28, bA2: 0.66 };

const STRIKE_POSES: Record<PoseStyle, { chamber: ArmPose; strike: ArmPose; lead: 'front' | 'back'; body: BodyPose }> = {
  // 直拳：后手收于胸前、前手打出
  punch: {
    chamber: { fA1: -0.45, fA2: 1.75, bA1: 0.85, bA2: 1.25 },
    strike: { fA1: 1.52, fA2: 0.04, bA1: -0.7, bA2: 1.45 },
    lead: 'front',
    body: { crouch: 0.1, step: 0.5, back: 0.44, lean: 0.16 },
  },
  // 斜劈：举剑过头、劈向身前下方
  slash: {
    chamber: { fA1: -2.15, fA2: 0.9, bA1: 0.5, bA2: 1.15 },
    strike: { fA1: 1.15, fA2: 0.12, bA1: -0.75, bA2: 1.35 },
    lead: 'front',
    body: { crouch: 0.12, step: 0.46, back: 0.42, lean: 0.2 },
  },
  // 直线突刺：枪收腰侧、弓步刺出
  thrust: {
    chamber: { fA1: -0.3, fA2: 1.4, bA1: 0.95, bA2: 0.85 },
    strike: { fA1: 1.5, fA2: 0.03, bA1: 1.38, bA2: 0.1 },
    lead: 'front',
    body: { crouch: 0.16, step: 0.64, back: 0.5, lean: 0.22 },
  },
  // 拉弓：前手举弓、后手拉弦后撒放
  shoot: {
    chamber: { fA1: 1.45, fA2: 0.06, bA1: -0.35, bA2: 1.9 },
    strike: { fA1: 1.46, fA2: 0.02, bA1: -0.95, bA2: 1.45 },
    lead: 'front',
    body: { crouch: 0.06, step: 0.36, back: 0.4, lean: -0.04 },
  },
  // 施法：双手聚气于胸前、随后推出
  cast: {
    chamber: { fA1: 0.6, fA2: 1.4, bA1: 0.5, bA2: 1.45 },
    strike: { fA1: 1.36, fA2: 0.22, bA1: 1.22, bA2: 0.34 },
    lead: 'front',
    body: { crouch: 0.05, step: 0.32, back: 0.36, lean: 0.12 },
  },
  // 抱守：沉腰、双臂架盾于身前
  guard: {
    chamber: { fA1: 0.98, fA2: 1.22, bA1: 0.78, bA2: 1.3 },
    strike: { fA1: 0.66, fA2: 1.46, bA1: 0.56, bA2: 1.42 },
    lead: 'front',
    body: { crouch: 0.24, step: 0.38, back: 0.44, lean: 0.1 },
  },
  // 蓄力下砸：双臂过顶、砸落地面
  stomp: {
    chamber: { fA1: -2.55, fA2: 0.45, bA1: -2.4, bA2: 0.5 },
    strike: { fA1: 1.32, fA2: 0.16, bA1: 1.16, bA2: 0.22 },
    lead: 'front',
    body: { crouch: 0.14, step: 0.5, back: 0.46, lean: 0.24 },
  },
  // 旋身横扫：双臂向后蓄力，拧腰甩出大弧度横扫
  spin: {
    chamber: { fA1: -1.35, fA2: 1.55, bA1: 0.95, bA2: 1.35 },
    strike: { fA1: 1.72, fA2: 0.34, bA1: 1.42, bA2: 0.42 },
    lead: 'front',
    body: { crouch: 0.16, step: 0.52, back: 0.46, lean: 0.14 },
  },
  // 扇形释放：双手合于胸前，向斜上与斜下同时张开
  fan: {
    chamber: { fA1: 0.62, fA2: 1.62, bA1: 0.66, bA2: 1.62 },
    strike: { fA1: 1.98, fA2: 0.18, bA1: 0.42, bA2: 0.24 },
    lead: 'front',
    body: { crouch: 0.08, step: 0.34, back: 0.4, lean: -0.04 },
  },
  // 贯注光束：后手蓄能收于腰侧，前手笔直前指
  beam: {
    chamber: { fA1: 0.3, fA2: 1.78, bA1: -0.5, bA2: 1.72 },
    strike: { fA1: 1.58, fA2: 0.0, bA1: -0.62, bA2: 0.95 },
    lead: 'front',
    body: { crouch: 0.1, step: 0.58, back: 0.46, lean: 0.1 },
  },
  // 领域召唤：沉肩蓄势后单臂高举、身姿挺立
  summon: {
    chamber: { fA1: -1.9, fA2: 0.95, bA1: 0.55, bA2: 1.45 },
    strike: { fA1: -2.92, fA2: 0.12, bA1: 0.72, bA2: 1.3 },
    lead: 'front',
    body: { crouch: 0.0, step: 0.3, back: 0.34, lean: -0.06 },
  },
};

function mixArms(a: ArmPose, b: ArmPose, u: number): ArmPose {
  return {
    fA1: lerp(a.fA1, b.fA1, u),
    fA2: lerp(a.fA2, b.fA2, u),
    bA1: lerp(a.bA1, b.bA1, u),
    bA2: lerp(a.bA2, b.bA2, u),
  };
}

// 同一种姿态下的连招变体：直拳 → 交叉后手拳 → 上勾拳，或斜劈 → 反手撩斩 → 低位上挑
function strikeKey(pose: PoseStyle, seed: number): StrikeKey {
  const base = STRIKE_POSES[pose];
  const v = ((seed % 3) + 3) % 3;
  if (pose === 'punch') {
    if (v === 1) {
      return {
        chamber: { fA1: 0.9, fA2: 1.25, bA1: -0.5, bA2: 1.8 },
        strike: { fA1: -0.8, fA2: 1.4, bA1: 1.42, bA2: 0.1 },
        lead: 'back',
      };
    }
    if (v === 2) {
      return {
        chamber: { fA1: 0.75, fA2: 1.9, bA1: 0.55, bA2: 1.3 },
        strike: { fA1: 2.45, fA2: 0.32, bA1: -0.55, bA2: 1.4 },
        lead: 'front',
      };
    }
  }
  if (pose === 'slash') {
    if (v === 1) {
      return {
        chamber: { fA1: -0.95, fA2: 1.45, bA1: 0.6, bA2: 1.2 },
        strike: { fA1: 1.78, fA2: 0.22, bA1: -0.7, bA2: 1.4 },
        lead: 'front',
      };
    }
    if (v === 2) {
      return {
        chamber: { fA1: -1.45, fA2: 0.55, bA1: 0.55, bA2: 1.2 },
        strike: { fA1: 2.0, fA2: 0.45, bA1: -0.9, bA2: 1.2 },
        lead: 'front',
      };
    }
  }
  if (pose === 'thrust' && v === 1) {
    return {
      chamber: { fA1: -0.5, fA2: 1.5, bA1: 0.9, bA2: 1.0 },
      strike: { fA1: 1.56, fA2: 0.0, bA1: 1.3, bA2: 0.16 },
      lead: 'front',
    };
  }
  if (pose === 'spin' && v === 1) {
    // 反向回旋：换另一侧手臂带出
    return {
      chamber: { fA1: 0.9, fA2: 1.5, bA1: -1.3, bA2: 1.5 },
      strike: { fA1: 1.3, fA2: 0.4, bA1: 1.85, bA2: 0.3 },
      lead: 'back',
    };
  }
  return { chamber: base.chamber, strike: base.strike, lead: base.lead };
}

// ---- 战场背景：深色 + 网格 + 地平线 ----
export function drawBattlefield(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  // 渐变背景
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0b1120');
  g.addColorStop(0.55, '#0e1526');
  g.addColorStop(1, '#141d33');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // 顶部氛围光
  const glow = ctx.createRadialGradient(w / 2, -60, 20, w / 2, -60, h * 0.9);
  glow.addColorStop(0, 'rgba(245,158,11,0.10)');
  glow.addColorStop(1, 'rgba(245,158,11,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // 网格地面
  ctx.strokeStyle = 'rgba(120,150,200,0.08)';
  ctx.lineWidth = 1;
  const horizon = h * 0.4;
  // 横线（透视）
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const y = horizon + (h - horizon) * t * t;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  // 竖线（透视汇聚）
  const vp = w / 2;
  for (let i = 0; i <= 16; i++) {
    const x = (w / 16) * i;
    ctx.beginPath();
    ctx.moveTo(vp + (x - vp) * 0.35, horizon);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // 地平线高光
  const hl = ctx.createLinearGradient(0, horizon - 2, 0, horizon + 40);
  hl.addColorStop(0, 'rgba(56,189,248,0.15)');
  hl.addColorStop(1, 'rgba(56,189,248,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(0, horizon - 2, w, 42);
}

// ---- 火柴人角色（Alan Becker 风格）----
export function drawStickFigure(ctx: CanvasRenderingContext2D, unit: BattleUnit): void {
  const { pos, radius: R } = unit;
  const t = unit.animTime;
  const color = unit.color;
  const elementGlow = ELEMENTS[unit.element].glow;
  const dir = unit.facing === 'right' ? 1 : -1;
  const acting = unit.animState === 'attack' || unit.animState === 'skill';
  const isSkill = unit.animState === 'skill';
  const pose = unit.currentPose;
  // 武器由角色主姿态决定（剑/枪/弓/法球/盾/锤），出招姿态只决定肢体动作，
  // 这样角色释放不同技能时不会突然换掉自己的招牌武器
  const weapon = unit.defaultPose;

  const alpha = unit.isAlive ? 1 : Math.max(0, 1 - unit.animTime / 0.6);

  // 地面阴影
  ctx.save();
  ctx.globalAlpha = alpha * 0.32;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + R + 4, R * 0.95, R * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // ---- 姿态解析 ----
  let arms: ArmPose = REST_ARMS;
  let extK = 0; // 命中伸展（含过冲，最高 1.12）
  let chamberK = 0; // 蓄力架招
  let currentKey: StrikeKey = strikeKey(pose, unit.attackSeq);
  let lungeK = 0; // 前冲强度（正值前扑、负值收步）
  let step = 0.24;
  let back = 0.3;
  let crouch = 0.06;
  let lean = 0;
  let bob = 0;
  let liftF = 0;
  let liftB = 0;
  let hurtK = 0;
  let squashX = 1;
  let squashY = 1;

  if (unit.animState === 'idle') {
    bob = Math.sin(t * 2.2) * R * 0.025;
    const sway = Math.sin(t * 1.6) * 0.05;
    arms = {
      fA1: REST_ARMS.fA1 + sway,
      fA2: REST_ARMS.fA2 + Math.sin(t * 1.6 + 0.8) * 0.06,
      bA1: REST_ARMS.bA1 + sway,
      bA2: REST_ARMS.bA2 - Math.sin(t * 1.6 + 0.8) * 0.06,
    };
    crouch = 0.06 + Math.sin(t * 2.2) * 0.02;
    squashY = 1 + Math.sin(t * 2.2) * 0.012;
  } else if (unit.animState === 'walk') {
    const ph = t * 11;
    const s = Math.sin(ph);
    bob = -Math.abs(s) * R * 0.05;
    // 双脚交替迈步：一只前伸落地、另一只后蹬抬起
    step = 0.2 + s * 0.3;
    back = 0.2 + s * 0.3;
    liftF = Math.max(0, Math.cos(ph)) * R * 0.16;
    liftB = Math.max(0, -Math.cos(ph)) * R * 0.16;
    // 双臂与同侧腿反相摆动，肘部保持微屈
    arms = {
      fA1: REST_ARMS.fA1 - s * 0.5,
      fA2: REST_ARMS.fA2 + 0.22 + Math.max(0, s) * 0.35,
      bA1: REST_ARMS.bA1 + s * 0.5,
      bA2: REST_ARMS.bA2 + 0.22 + Math.max(0, -s) * 0.35,
    };
    crouch = 0.1 + Math.abs(s) * 0.05;
    lean = dir * 0.12;
  } else if (unit.animState === 'hurt') {
    const ht = clamp01(t / Math.max(0.05, unit.animDuration));
    hurtK = Math.sin(ht * Math.PI);
    lean = -dir * 0.28 * hurtK;
    arms = mixArms(REST_ARMS, { fA1: 1.0, fA2: 0.85, bA1: -0.8, bA2: 0.9 }, hurtK);
    step = 0.24 + 0.08 * hurtK;
    back = 0.3 + 0.08 * hurtK;
    crouch = 0.06 + 0.1 * hurtK;
  } else if (unit.animState === 'death') {
    step = 0.26;
    back = 0.3;
    crouch = 0.05;
    arms = { fA1: 0.85, fA2: 0.5, bA1: -0.7, bA2: 0.6 };
  } else if (acting) {
    // 每段命中：前摇架招 → 命中瞬间伸展过冲 → 跟随回落 → 收回为下一段蓄力
    const hits = Math.max(1, unit.attackHits);
    const windup = Math.max(0.02, unit.attackWindup);
    const interval = Math.max(0.06, unit.attackInterval);
    const STRIKE = Math.min(0.06, interval * 0.35);
    const FOLLOW = Math.min(0.1, interval * 0.35);
    const key0 = strikeKey(pose, unit.attackSeq);
    currentKey = key0;

    if (t < windup - STRIKE) {
      const m = easeOutCubic(clamp01(t / Math.max(0.02, windup - STRIKE)));
      arms = mixArms(REST_ARMS, key0.chamber, m);
      chamberK = m;
    } else if (t < windup) {
      const u = clamp01((t - (windup - STRIKE)) / STRIKE);
      const m = easeOutCubic(u) * 1.12;
      arms = mixArms(key0.chamber, key0.strike, m);
      extK = m;
      chamberK = 1 - u;
    } else {
      const hi = Math.min(hits - 1, Math.floor((t - windup) / interval));
      const key = strikeKey(pose, unit.attackSeq + hi);
      currentKey = key;
      const ti = windup + hi * interval;
      const lt = t - ti;
      if (lt <= FOLLOW) {
        const e = easeInOutCubic(clamp01(lt / FOLLOW));
        const m = 1.12 + (0.84 - 1.12) * e;
        arms = mixArms(key.chamber, key.strike, m);
        extK = m;
      } else if (hi < hits - 1) {
        const recoil = Math.max(0.02, interval - FOLLOW - STRIKE);
        const u = clamp01((lt - FOLLOW) / recoil);
        const nextKey = strikeKey(pose, unit.attackSeq + hi + 1);
        const from = mixArms(key.chamber, key.strike, 0.84);
        arms = mixArms(from, nextKey.chamber, easeInOutCubic(u));
        extK = 0.84 * (1 - u);
        chamberK = u;
      } else {
        const restT = Math.max(0.05, unit.animDuration - (ti + FOLLOW));
        const u = easeInOutCubic(clamp01((lt - FOLLOW) / restT));
        const from = mixArms(key.chamber, key.strike, 0.84);
        arms = mixArms(from, REST_ARMS, u);
        extK = 0.84 * (1 - u);
      }
    }

    const body = STRIKE_POSES[pose].body;
    const k = Math.max(chamberK, clamp01(extK));
    step = lerp(0.24, body.step, k) - chamberK * 0.09;
    back = lerp(0.3, body.back, k) + chamberK * 0.04;
    crouch = lerp(0.06, body.crouch, k) + chamberK * 0.1;
    lean = dir * (body.lean * extK - 0.16 * chamberK);
    squashY = 1 - chamberK * 0.05 + Math.max(0, extK - 0.6) * 0.05;
    squashX = 1 + chamberK * 0.04 - Math.max(0, extK - 0.7) * 0.03;
    lungeK = extK * 1.0 - chamberK * 0.5;
  }

  // ---- 技能专属场地痕迹：旋身横扫的弧光 / 召唤领域的法阵 ----
  if (acting && pose === 'spin' && extK > 0.3) {
    const u = clamp01(extK);
    const cy = pos.y + R * 0.05;
    const rx = R * (1.2 + u * 0.85);
    const ry = R * 0.6;
    const mid = dir > 0 ? 0 : Math.PI;
    const half = 1.05 * u;
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const decay = 1 - i * 0.3;
      ctx.globalAlpha = alpha * 0.42 * decay;
      ctx.strokeStyle = i === 0 ? '#ffffff' : color;
      ctx.lineWidth = R * 0.2 * decay;
      ctx.beginPath();
      ctx.ellipse(pos.x, cy, rx * (1 - i * 0.12), ry * (1 - i * 0.12), 0, mid - half * decay, mid + half * decay);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (acting && pose === 'summon') {
    const grow = clamp01(extK);
    const ringR = R * (0.85 + grow * 0.7);
    const fy = pos.y + R + 2;
    ctx.save();
    ctx.shadowColor = elementGlow;
    ctx.shadowBlur = 16;
    ctx.strokeStyle = color;
    ctx.lineWidth = R * 0.075;
    ctx.globalAlpha = alpha * (0.28 + grow * 0.55);
    ctx.beginPath();
    ctx.ellipse(pos.x, fy, ringR, ringR * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha *= 0.75;
    ctx.beginPath();
    ctx.ellipse(pos.x, fy, ringR * 0.64, ringR * 0.22, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 旋转刻度：让法阵看起来在运转
    const rot = t * 1.8;
    for (let i = 0; i < 6; i++) {
      const a = rot + (i * Math.PI * 2) / 6;
      ctx.beginPath();
      ctx.moveTo(pos.x + Math.cos(a) * ringR * 0.72, fy + Math.sin(a) * ringR * 0.72 * 0.34);
      ctx.lineTo(pos.x + Math.cos(a) * ringR * 1.04, fy + Math.sin(a) * ringR * 1.04 * 0.34);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- 骨架几何 ----
  const lunge = acting ? dir * lungeK * R * 0.58 : 0;
  const cx = pos.x + lunge;
  const groundY = pos.y + R;
  const hipY = groundY - R * 0.95 - crouch * R * 0.32 + bob;
  const torsoLen = R * 0.8;
  const shoulderY = hipY - torsoLen;
  const neckY = shoulderY - R * 0.06;
  const headR = R * 0.38;
  const headCx = cx + dir * R * 0.1;
  const headCy = neckY - headR * 0.92;
  const upperArm = R * 0.42;
  const foreArm = R * 0.46;
  const thigh = R * 0.52;
  const shin = R * 0.56;

  // 受击瞬间泛白
  const flashK = clamp01(unit.hurtFlash / 0.25) * 0.7;
  const bodyColor = flashK > 0 ? mixHex(color, '#ffffff', flashK) : color;

  ctx.save();
  ctx.globalAlpha = alpha;

  // 整体变换：以脚底为支点做前倾 / 挤压 / 倒地
  ctx.translate(cx, groundY);
  if (unit.animState === 'death') {
    const dp = clamp01(unit.animTime / 0.45);
    ctx.rotate(-dir * easeInCubic(dp) * 1.42);
  } else {
    ctx.rotate(lean);
    ctx.scale(squashX, squashY);
  }
  ctx.translate(-cx, -groundY);

  ctx.shadowColor = unit.hurtFlash > 0 ? '#ffffff' : elementGlow;
  ctx.shadowBlur = isSkill ? 22 : acting ? 15 : 9;
  ctx.strokeStyle = bodyColor;
  ctx.fillStyle = bodyColor;
  ctx.lineWidth = R * 0.19;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 两段腿 IK：膝盖永远朝前弯，脚掌踩在地面上
  const solveKnee = (hx: number, hy: number, fx: number, fy: number) => {
    const dx = (fx - hx) * dir;
    const dy = fy - hy;
    const d = Math.min(Math.max(Math.hypot(dx, dy), Math.abs(thigh - shin) + 0.5), thigh + shin - 0.5);
    const base = Math.atan2(dy, dx);
    const cosA = Math.max(-1, Math.min(1, (thigh * thigh + d * d - shin * shin) / (2 * thigh * d)));
    const a1 = base - Math.acos(cosA);
    return { kx: hx + Math.cos(a1) * thigh * dir, ky: hy + Math.sin(a1) * thigh };
  };
  const drawLeg = (hx: number, hy: number, fx: number, fy: number) => {
    const { kx, ky } = solveKnee(hx, hy, fx, fy);
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(kx, ky);
    ctx.lineTo(fx, fy);
    ctx.stroke();
    // 脚掌
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + dir * R * 0.2, fy);
    ctx.stroke();
  };

  const frontFootX = cx + dir * R * Math.max(0.05, step);
  const backFootX = cx - dir * R * Math.max(0.05, back);
  const frontFootY = groundY - liftF;
  const backFootY = groundY - liftB;

  // 后腿
  ctx.save();
  ctx.globalAlpha = alpha * 0.88;
  drawLeg(cx - dir * R * 0.05, hipY, backFootX, backFootY);
  ctx.restore();

  // 躯干
  ctx.beginPath();
  ctx.moveTo(cx, hipY);
  ctx.quadraticCurveTo(cx + dir * R * 0.05, (hipY + shoulderY) / 2, cx, shoulderY);
  ctx.stroke();

  // 前腿
  drawLeg(cx + dir * R * 0.05, hipY, frontFootX, frontFootY);

  // 肩线
  const shF = { x: cx + dir * R * 0.1, y: shoulderY + R * 0.02 };
  const shB = { x: cx - dir * R * 0.12, y: shoulderY + R * 0.02 };
  ctx.beginPath();
  ctx.moveTo(shB.x, shB.y);
  ctx.lineTo(shF.x, shF.y);
  ctx.stroke();

  // 手臂正向运动学
  const armChain = (sx: number, sy: number, a1: number, a2: number) => {
    const jx = sx + Math.sin(a1) * upperArm * dir;
    const jy = sy + Math.cos(a1) * upperArm;
    return {
      jx,
      jy,
      x: jx + Math.sin(a1 + a2) * foreArm * dir,
      y: jy + Math.cos(a1 + a2) * foreArm,
      ang: a1 + a2,
    };
  };
  const strokeArm = (sx: number, sy: number, a1: number, a2: number) => {
    const c = armChain(sx, sy, a1, a2);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(c.jx, c.jy);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
    // 拳
    ctx.beginPath();
    ctx.arc(c.x, c.y, R * 0.15, 0, Math.PI * 2);
    ctx.fill();
    return c;
  };

  // ---- 挥击拖影：命中阶段沿出手轨迹留下渐隐弧线 ----
  const meleePose =
    pose === 'punch' ||
    pose === 'slash' ||
    pose === 'thrust' ||
    pose === 'stomp' ||
    pose === 'spin' ||
    pose === 'fan' ||
    pose === 'beam';
  if (acting && meleePose && extK > 0.55) {
    const leadFront = currentKey.lead === 'front';
    const sh = leadFront ? shF : shB;
    const handAt = (m: number) => {
      const a = mixArms(currentKey.chamber, currentKey.strike, m);
      return armChain(sh.x, sh.y, leadFront ? a.fA1 : a.bA1, leadFront ? a.fA2 : a.bA2);
    };
    ctx.save();
    ctx.shadowBlur = 0;
    for (let i = 1; i <= 4; i++) {
      const p0 = handAt(Math.max(0.1, extK - i * 0.22));
      const p1 = handAt(Math.max(0.1, extK - (i - 1) * 0.22));
      ctx.globalAlpha = alpha * 0.34 * (1 - i / 5);
      ctx.lineWidth = R * 0.22 * (1 - i / 6);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 后臂
  ctx.save();
  ctx.globalAlpha = alpha * 0.9;
  const backHand = strokeArm(shB.x, shB.y, arms.bA1, arms.bA2);
  ctx.restore();
  // 前臂
  const frontHand = strokeArm(shF.x, shF.y, arms.fA1, arms.fA2);

  // 武器 / 招式痕迹
  drawPoseWeapon(ctx, weapon, pose, currentKey, frontHand, backHand, dir, R, bodyColor, alpha, extK, acting);

  // 头部
  ctx.beginPath();
  ctx.arc(headCx, headCy, headR, 0, Math.PI * 2);
  ctx.fill();

  // 头部高光
  ctx.shadowBlur = 0;
  ctx.save();
  ctx.globalAlpha = alpha * 0.45;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(headCx - headR * 0.3 * dir, headCy - headR * 0.32, headR * 0.26, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();

  // 技能光环：脚下扩散的能量环
  if (isSkill) {
    ctx.save();
    const p = unit.attackProgress;
    ctx.globalAlpha = alpha * (1 - p) * 0.45;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.shadowColor = elementGlow;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + R, R * 1.05 + p * 46, R * 0.32 + p * 15, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 血条（敌人头顶）
  if (!unit.isPlayer && unit.isAlive) {
    drawUnitHealthBar(ctx, unit);
  }
}

// 突进残影：只画简化的剪影轮廓
export function drawAfterimage(
  ctx: CanvasRenderingContext2D,
  unit: BattleUnit,
  ghost: { x: number; y: number; facing: 'left' | 'right'; life: number; total: number }
): void {
  const p = clamp01(ghost.life / ghost.total);
  const R = unit.radius;
  const dir = ghost.facing === 'right' ? 1 : -1;
  const groundY = ghost.y + R;
  const hipY = groundY - R * 0.95;
  const shoulderY = hipY - R * 0.8;
  const headCy = shoulderY - R * 0.06 - R * 0.35;
  ctx.save();
  ctx.globalAlpha = 0.28 * p;
  ctx.strokeStyle = unit.color;
  ctx.fillStyle = unit.color;
  ctx.lineWidth = R * 0.16;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = unit.color;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(ghost.x + dir * R * 0.1, headCy, R * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(ghost.x, hipY);
  ctx.lineTo(ghost.x, shoulderY);
  ctx.moveTo(ghost.x, hipY);
  ctx.lineTo(ghost.x + dir * R * 0.34, groundY);
  ctx.moveTo(ghost.x, hipY);
  ctx.lineTo(ghost.x - dir * R * 0.34, groundY);
  ctx.moveTo(ghost.x, shoulderY);
  ctx.lineTo(ghost.x + dir * R * 0.44, shoulderY + R * 0.32);
  ctx.moveTo(ghost.x, shoulderY);
  ctx.lineTo(ghost.x - dir * R * 0.3, shoulderY + R * 0.4);
  ctx.stroke();
  ctx.restore();
}

interface Hand {
  x: number;
  y: number;
  ang: number; // 前臂绝对角（0=下，正=朝面向方向）
}

// 依据角色的招牌武器与本次出招姿态，绘制武器 / 招式痕迹
function drawPoseWeapon(
  ctx: CanvasRenderingContext2D,
  weapon: PoseStyle,
  motion: PoseStyle,
  key: StrikeKey,
  front: Hand,
  back: Hand,
  dir: number,
  radius: number,
  color: string,
  alpha: number,
  extK: number,
  acting: boolean
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const ang = front.ang;
  // 关节角 → 屏幕方向向量（与手臂绘制一致：x=sin*dir, y=cos）
  const vx = Math.sin(ang) * dir;
  const vy = Math.cos(ang);

  switch (weapon) {
    case 'slash': {
      // 长剑：沿前臂延长
      const bladeLen = radius * 1.55;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = radius * 0.16;
      ctx.beginPath();
      ctx.moveTo(front.x, front.y);
      ctx.lineTo(front.x + vx * bladeLen, front.y + vy * bladeLen);
      ctx.stroke();
      // 剑格
      ctx.strokeStyle = color;
      ctx.lineWidth = radius * 0.12;
      ctx.beginPath();
      ctx.moveTo(front.x - vy * radius * 0.22, front.y + vx * radius * 0.22);
      ctx.lineTo(front.x + vy * radius * 0.22, front.y - vx * radius * 0.22);
      ctx.stroke();
      break;
    }
    case 'thrust': {
      // 长枪：细长直刺
      const spearLen = radius * 2.05;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = radius * 0.12;
      ctx.beginPath();
      ctx.moveTo(front.x - vx * radius * 0.5, front.y - vy * radius * 0.5);
      ctx.lineTo(front.x + vx * spearLen, front.y + vy * spearLen);
      ctx.stroke();
      // 枪尖
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(front.x + vx * spearLen, front.y + vy * spearLen, radius * 0.12, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'shoot': {
      // 弓：以前手为弓身，蓄力时拉弦
      const bowR = radius * 0.9;
      const bx = front.x;
      const by = front.y;
      const nx = -vy;
      const ny = vx; // 法线
      const normalAng = Math.atan2(ny, nx);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = radius * 0.1;
      ctx.beginPath();
      ctx.arc(bx, by, bowR, normalAng - 1.1, normalAng + 1.1);
      ctx.stroke();
      // 弦
      const tipA = { x: bx + Math.cos(normalAng - 1.1) * bowR, y: by + Math.sin(normalAng - 1.1) * bowR };
      const tipB = { x: bx + Math.cos(normalAng + 1.1) * bowR, y: by + Math.sin(normalAng + 1.1) * bowR };
      const pull = acting ? 0.15 + (1 - clamp01(extK)) * 0.55 : 0.2;
      const nockX = bx - vx * bowR * pull;
      const nockY = by - vy * bowR * pull;
      ctx.strokeStyle = 'rgba(226,232,240,0.7)';
      ctx.lineWidth = radius * 0.05;
      ctx.beginPath();
      ctx.moveTo(tipA.x, tipA.y);
      ctx.lineTo(nockX, nockY);
      ctx.lineTo(tipB.x, tipB.y);
      ctx.stroke();
      break;
    }
    case 'cast': {
      // 法术：掌心聚能辉光球，出招时膨胀
      const mx = front.x + vx * radius * 0.22;
      const my = front.y + vy * radius * 0.22;
      const orbR = radius * (0.24 + (acting ? extK * 0.38 : 0.08));
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.beginPath();
      ctx.arc(mx, my, orbR, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(mx, my, orbR * 0.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'stomp': {
      // 双手大锤：巨锤沿前臂方向
      const hammerLen = radius * 1.3;
      const hx = front.x + vx * hammerLen;
      const hy = front.y + vy * hammerLen;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = radius * 0.14;
      ctx.beginPath();
      ctx.moveTo(front.x, front.y);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(hx, hy, radius * 0.34, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'guard': {
      // 盾牌：护在身前
      const sx = front.x + dir * radius * 0.18;
      const sy = front.y;
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.beginPath();
      ctx.ellipse(sx, sy, radius * 0.2, radius * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = radius * 0.06;
      ctx.stroke();
      break;
    }
    case 'punch':
    default: {
      // 空手：没有武器，仅靠招式痕迹表现
      break;
    }
  }

  // ---- 招式痕迹：由技能姿态决定，和角色武器无关 ----
  if (acting && extK > 0.45) {
    const k = clamp01(extK);
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    if (motion === 'punch') {
      // 命中速度线：沿出拳方向拉出几道短促气流
      const lead = key.lead === 'front' ? front : back;
      const lvx = Math.sin(lead.ang) * dir;
      const lvy = Math.cos(lead.ang);
      ctx.globalAlpha = alpha * 0.42;
      ctx.lineWidth = radius * 0.09;
      for (let i = 1; i <= 3; i++) {
        const off = (i - 2) * radius * 0.16;
        ctx.beginPath();
        ctx.moveTo(lead.x - lvx * radius * 0.45 - lvy * off, lead.y - lvy * radius * 0.45 + lvx * off);
        ctx.lineTo(lead.x - lvx * (radius * 0.45 + 14), lead.y - lvy * (radius * 0.45 + 14) + lvx * off);
        ctx.stroke();
      }
    } else if (motion === 'fan') {
      // 三道张开的射线：提示分裂 / 多目标技能
      const angle = Math.atan2(vy, vx);
      for (let i = -1; i <= 1; i++) {
        const a = angle + i * 0.3;
        const len = radius * (0.85 + k * 0.55) * (i === 0 ? 1.1 : 0.9);
        ctx.globalAlpha = alpha * (0.55 - Math.abs(i) * 0.14);
        ctx.lineWidth = radius * 0.085;
        ctx.beginPath();
        ctx.moveTo(front.x + Math.cos(a) * radius * 0.28, front.y + Math.sin(a) * radius * 0.28);
        ctx.lineTo(front.x + Math.cos(a) * len, front.y + Math.sin(a) * len);
        ctx.stroke();
      }
    } else if (motion === 'beam') {
      // 沿指尖射出的贯注光束
      const len = radius * (1.1 + k * 1.5);
      const ex = front.x + vx * len;
      const ey = front.y + vy * len;
      ctx.globalAlpha = alpha * 0.5;
      ctx.lineWidth = radius * 0.16;
      ctx.beginPath();
      ctx.moveTo(front.x, front.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = radius * 0.06;
      ctx.beginPath();
      ctx.moveTo(front.x, front.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex, ey, radius * (0.1 + 0.08 * k), 0, Math.PI * 2);
      ctx.fill();
    } else if (motion === 'summon') {
      // 高举的手掌上方聚起星环
      const rr = radius * (0.34 + 0.22 * k);
      ctx.globalAlpha = alpha * 0.75;
      ctx.lineWidth = radius * 0.075;
      ctx.beginPath();
      ctx.arc(front.x, front.y - rr * 0.3, rr, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i - 2) * 0.42;
        ctx.beginPath();
        ctx.moveTo(front.x + Math.cos(a) * rr * 1.15, front.y - rr * 0.3 + Math.sin(a) * rr * 1.15);
        ctx.lineTo(front.x + Math.cos(a) * rr * 1.75, front.y - rr * 0.3 + Math.sin(a) * rr * 1.75);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

export function drawUnitHealthBar(ctx: CanvasRenderingContext2D, unit: BattleUnit): void {
  const w = 56;
  const h = 6;
  const x = unit.pos.x - w / 2;
  const y = unit.pos.y - unit.radius - 34;

  ctx.save();
  // 背景
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);

  const ratio = unit.hpRatio;
  let barColor = '#ff5555';
  if (ratio > 0.6) barColor = '#ff7b72';
  else if (ratio > 0.3) barColor = '#fbbf24';

  ctx.fillStyle = barColor;
  ctx.fillRect(x, y, w * ratio, h);

  // 名字
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '600 11px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(unit.name, unit.pos.x, y - 6);
  ctx.restore();
}

// ---- 命中特效 ----
export function drawHitEffect(ctx: CanvasRenderingContext2D, e: HitEffect): void {
  const p = e.life / e.maxLife;
  ctx.save();
  ctx.globalAlpha = 1 - p;
  ctx.strokeStyle = e.color;
  ctx.fillStyle = e.color;
  ctx.shadowColor = e.color;
  ctx.shadowBlur = 16;

  switch (e.type) {
    case 'hit': {
      // 星形冲击
      const r = e.radius * (0.4 + p * 0.9);
      ctx.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6;
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(a) * r * 0.4, e.y + Math.sin(a) * r * 0.4);
        ctx.lineTo(e.x + Math.cos(a) * r, e.y + Math.sin(a) * r);
        ctx.stroke();
      }
      break;
    }
    case 'slash': {
      ctx.lineWidth = 5 * (1 - p);
      const r = e.radius;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r, -0.6 + p, 1.2 + p);
      ctx.stroke();
      break;
    }
    case 'burst': {
      const r = e.radius * (0.3 + p * 1.1);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
      ctx.stroke();
      // 内部填充
      ctx.globalAlpha = (1 - p) * 0.3;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r * 0.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'ring': {
      const r = e.radius * (0.5 + p * 0.6);
      ctx.lineWidth = 6 * (1 - p);
      ctx.beginPath();
      ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'arrow': {
      // 二分：飞行的箭矢（沿 angle 拉出尾迹）
      const a = e.angle ?? 0;
      const len = e.radius;
      const tipX = e.tx ?? e.x + Math.cos(a) * len;
      const tipY = e.ty ?? e.y + Math.sin(a) * len;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      // 箭头
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - Math.cos(a - 0.4) * 10, tipY - Math.sin(a - 0.4) * 10);
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - Math.cos(a + 0.4) * 10, tipY - Math.sin(a + 0.4) * 10);
      ctx.stroke();
      break;
    }
    case 'bubble': {
      // 冒泡：上浮的气泡群
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const off = (i - 1.5) * 10;
        const rise = p * 26 + i * 4;
        const br = e.radius * 0.28 * (1 - p * 0.4) * (0.7 + (i % 2) * 0.5);
        ctx.beginPath();
        ctx.arc(e.x + off, e.y - rise, br, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case 'wave': {
      // FFT：正弦波束（沿 angle）
      const a = e.angle ?? 0;
      const len = e.radius;
      const amp = 12 * (1 - p);
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let s = 0; s <= 1.001; s += 0.06) {
        const px = e.x + Math.cos(a) * len * s - Math.sin(a) * Math.sin(s * Math.PI * 4 + p * 8) * amp;
        const py = e.y + Math.sin(a) * len * s + Math.cos(a) * Math.sin(s * Math.PI * 4 + p * 8) * amp;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      break;
    }
    case 'segment': {
      // 线段树：一排区间方块
      const n = 4;
      const total = e.radius;
      const bw = total / n;
      ctx.lineWidth = 2;
      for (let i = 0; i < n; i++) {
        const bx = e.x - total / 2 + i * bw;
        const h = 18 * (1 - p) * (0.6 + (i % 2) * 0.6);
        ctx.globalAlpha = (1 - p) * (i % 2 === 0 ? 0.9 : 0.5);
        ctx.strokeRect(bx + 2, e.y - h / 2, bw - 4, h);
      }
      break;
    }
    case 'chain': {
      // 连锁 / 松弛：两点间的连线 + 节点
      const tx = e.tx ?? e.x;
      const ty = e.ty ?? e.y;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      for (const pt of [[e.x, e.y], [tx, ty]]) {
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 4 + e.radius * 0.15, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'pierce': {
      // DFS / 快排：贯穿光束
      const a = e.angle ?? 0;
      const len = e.radius;
      const tx = e.tx ?? e.x + Math.cos(a) * len;
      const ty = e.ty ?? e.y + Math.sin(a) * len;
      ctx.lineWidth = 8 * (1 - p);
      ctx.globalAlpha = (1 - p) * 0.9;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      // 内芯
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5 * (1 - p);
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      break;
    }
    case 'split': {
      // 字典树：分叉射线
      const a = e.angle ?? 0;
      const len = e.radius;
      const tx = e.tx ?? e.x + Math.cos(a) * len;
      const ty = e.ty ?? e.y + Math.sin(a) * len;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      // 末端分叉
      for (const d of [-0.5, 0.5]) {
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx + Math.cos(a + d) * 14, ty + Math.sin(a + d) * 14);
        ctx.stroke();
      }
      break;
    }
    case 'grid': {
      // BFS：层层扩散的方格波
      const r = e.radius * (0.4 + p * 0.9);
      ctx.lineWidth = 2.5 * (1 - p);
      ctx.strokeRect(e.x - r, e.y - r, r * 2, r * 2);
      const r2 = r * 0.6;
      ctx.globalAlpha = (1 - p) * 0.6;
      ctx.strokeRect(e.x - r2, e.y - r2, r2 * 2, r2 * 2);
      break;
    }
  }
  ctx.restore();
}

// ---- 伤害数字 ----
export function drawDamageNumber(ctx: CanvasRenderingContext2D, d: DamageNumber): void {
  const p = d.life / d.maxLife;
  ctx.save();
  ctx.globalAlpha = 1 - p * p;
  const scale = d.isCrit ? 1.4 + (1 - p) * 0.3 : 1;
  ctx.font = `800 ${Math.round(20 * scale)}px system-ui`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.fillStyle = d.color;

  const text = d.isCrit ? `${d.value}!` : `${d.value}`;
  ctx.strokeText(text, d.x, d.y);
  ctx.fillText(text, d.x, d.y);

  if (d.reaction) {
    ctx.font = '700 12px system-ui';
    ctx.fillStyle = '#fff';
    ctx.strokeText(d.reaction, d.x, d.y - 20);
    ctx.fillText(d.reaction, d.x, d.y - 20);
  }
  ctx.restore();
}
