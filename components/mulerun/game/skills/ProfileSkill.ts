import { Skill, type SkillContext, type SkillConfig } from './Skill';
import type { ElementType } from '@shared/constants';
import { ELEMENTS } from '@shared/constants';
import type { BattleUnit } from '../entities/BattleUnit';
import type { SkillDef } from './attackProfiles';

// 出招节奏：windup 为前摇，命中时刻 = windup + i * interval，duration 为整段动作时长。
// 伤害判定与画面上的「命中瞬间」对齐，连段时每一下都会重新蓄力 → 出拳 → 收回。
interface SkillTiming {
  hits: number;
  windup: number;
  interval: number;
  duration: number;
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

// 通用技能执行器：依据档案的 behavior 表现出不同的攻击方式。
export class ProfileSkill extends Skill {
  private def: SkillDef;
  private element: ElementType;
  private isBasic: boolean;
  private color: string;

  constructor(def: SkillDef, element: ElementType, isBasic = false) {
    const config: SkillConfig = {
      id: def.id,
      name: def.name,
      description: def.description,
      energyCost: def.energyCost,
      cooldown: def.cooldown,
      damageMultiplier: def.damageMultiplier,
      element,
      animationType: def.behavior,
      range: def.range,
      isAoe: def.aoe,
    };
    super(config);
    this.def = def;
    this.element = element;
    this.isBasic = isBasic;
    this.color = ELEMENTS[element].color;
  }

  // ---- 工具 ----
  private aliveInRange(ctx: SkillContext, range: number): BattleUnit[] {
    return ctx.targets
      .filter((t) => t.isAlive && ctx.caster.distanceTo(t) <= range)
      .sort((a, b) => ctx.caster.distanceTo(a) - ctx.caster.distanceTo(b));
  }

  /** 计算考虑处决 / 递增加成后的实际伤害倍率 */
  private mult(caster: BattleUnit, target: BattleUnit): number {
    let m = this.def.damageMultiplier;
    if (this.def.execThreshold && target.hpRatio <= this.def.execThreshold) {
      m *= 1 + (this.def.execBonus ?? 0);
    }
    if (this.def.escalatePerHpLost) {
      const lostSteps = Math.floor((1 - caster.hpRatio) * 10);
      m *= 1 + lostSteps * this.def.escalatePerHpLost;
    }
    return m;
  }

  /** 每个 behavior 的出招节奏：前摇 / 段间隔 / 收招 */
  private timing(): SkillTiming {
    const { behavior, pose } = this.def;
    const hits = Math.max(1, Math.round(this.def.hits ?? 1));
    let windup = 0.1;
    let interval = 0.14;
    let tail = 0.24;
    switch (behavior) {
      case 'melee':
        windup = pose === 'stomp' ? 0.2 : 0.1;
        interval = Math.max(0.09, this.def.delay ?? 0.12);
        tail = 0.26;
        break;
      case 'dash':
        windup = 0.15;
        interval = 0.2;
        tail = 0.26;
        break;
      case 'pierce':
        windup = 0.14;
        interval = Math.max(0.14, this.def.delay ?? 0.18);
        tail = 0.24;
        break;
      case 'projectile':
        windup = pose === 'shoot' ? 0.16 : 0.12;
        interval = Math.max(0.1, this.def.delay ?? 0.13);
        tail = 0.22;
        break;
      case 'aoe':
        windup = pose === 'stomp' ? 0.22 : 0.16;
        interval = Math.max(0.12, this.def.delay ?? 0.16);
        tail = 0.28;
        break;
      case 'chain':
        windup = 0.14;
        interval = Math.max(0.09, this.def.delay ?? 0.12);
        tail = 0.24;
        break;
      case 'split':
        windup = 0.12;
        interval = 0.08;
        tail = 0.26;
        break;
      case 'buff':
      default:
        windup = 0.12;
        interval = 0.2;
        tail = 0.3;
        break;
    }
    return { hits, windup, interval, duration: windup + (hits - 1) * interval + tail };
  }

  private playAnim(caster: BattleUnit, ctx: SkillContext, t: SkillTiming): void {
    ctx.setPose(this.def.pose);
    caster.setAnimation(this.isBasic ? 'attack' : 'skill', t.duration, {
      hits: t.hits,
      windup: t.windup,
      interval: t.interval,
    });
  }

  execute(ctx: SkillContext): boolean {
    switch (this.def.behavior) {
      case 'melee':
        this.doMelee(ctx);
        break;
      case 'dash':
        this.doDash(ctx);
        break;
      case 'pierce':
        this.doPierce(ctx);
        break;
      case 'projectile':
        this.doProjectile(ctx);
        break;
      case 'aoe':
        this.doAoe(ctx);
        break;
      case 'chain':
        this.doChain(ctx);
        break;
      case 'split':
        this.doSplit(ctx);
        break;
      case 'buff':
        this.doBuff(ctx);
        break;
    }
    this.startCooldown();
    return true;
  }

  // ---- 近战多段：面向最近目标，逐段拍击（每段独立蓄力/命中/收回）----
  private doMelee(ctx: SkillContext): void {
    const { caster, spawnEffect } = ctx;
    const t = this.timing();
    const inRange = this.aliveInRange(ctx, this.config.range);
    this.playAnim(caster, ctx, t);
    if (inRange.length === 0) return;
    const locked = inRange[0];
    caster.faceTowards(locked.pos.x);
    for (let i = 0; i < t.hits; i++) {
      ctx.scheduleHit(
        caster,
        () => (locked.isAlive ? locked : this.aliveInRange(ctx, this.config.range)[0] ?? null),
        this.def.damageMultiplier,
        this.element,
        t.windup + i * t.interval,
        (tt) => {
          const hx = lerp(caster.pos.x, tt.pos.x, 0.62);
          const hy = lerp(caster.pos.y, tt.pos.y, 0.45) - caster.radius * 0.15;
          const angle = Math.atan2(tt.pos.y - caster.pos.y, tt.pos.x - caster.pos.x);
          spawnEffect(hx, hy, this.def.effect, this.color, 24 + i * 4);
          spawnEffect(tt.pos.x, tt.pos.y, 'hit', this.color, 18 + i * 2, { angle });
        }
      );
    }
  }

  // ---- 突进：瞬步滑到目标身侧，落点即出招 ----
  private doDash(ctx: SkillContext): void {
    const { caster, spawnEffect } = ctx;
    const t = this.timing();
    const inRange = this.aliveInRange(ctx, this.config.range);
    if (inRange.length === 0) {
      this.playAnim(caster, ctx, t);
      const dir = caster.facing === 'right' ? 1 : -1;
      caster.startDash(caster.pos.x + dir * 48, caster.pos.y, 0.14);
      ctx.scheduleHitCustom((attacker) => {
        spawnEffect(attacker.pos.x + dir * 40, attacker.pos.y, this.def.effect, this.color, 40, { angle: dir > 0 ? 0 : Math.PI });
      }, t.windup);
      return;
    }
    const target = inRange[0];
    caster.faceTowards(target.pos.x);
    const dir = target.pos.x >= caster.pos.x ? 1 : -1;
    // 落到目标身侧（保留贴身距离），伤害在落点瞬间结算
    const standOff = caster.radius + target.radius + 16;
    const landingX = target.pos.x - dir * Math.min(standOff, Math.abs(target.pos.x - caster.pos.x));
    const landingY = lerp(caster.pos.y, target.pos.y, 0.25);
    caster.startDash(landingX, landingY, 0.15);
    this.playAnim(caster, ctx, t);
    ctx.scheduleHit(
      caster,
      () => (target.isAlive ? target : this.aliveInRange(ctx, this.config.range)[0] ?? null),
      1,
      this.element,
      t.windup,
      (tt) => {
        spawnEffect(tt.pos.x, tt.pos.y, this.def.effect, this.color, 46, { angle: dir > 0 ? 0 : Math.PI });
        spawnEffect(tt.pos.x, tt.pos.y, 'hit', this.color, 26, { angle: dir > 0 ? 0 : Math.PI });
      },
      (tt) => this.mult(caster, tt)
    );
  }

  // ---- 直线穿刺：贯穿前方走廊中的所有敌人 ----
  private doPierce(ctx: SkillContext): void {
    const { caster, spawnEffect } = ctx;
    const t = this.timing();
    this.playAnim(caster, ctx, t);
    const nearest = this.aliveInRange(ctx, this.config.range * 1.2)[0];
    const dirX = nearest ? Math.sign(nearest.pos.x - caster.pos.x) || (caster.facing === 'right' ? 1 : -1) : caster.facing === 'right' ? 1 : -1;
    const dirY = nearest ? (nearest.pos.y - caster.pos.y) / this.config.range : 0;
    const angle = Math.atan2(dirY, dirX);
    if (dirX !== 0) caster.facing = dirX > 0 ? 'right' : 'left';

    for (let p = 0; p < t.hits; p++) {
      ctx.scheduleHitCustom(
        (attacker, deal) => {
          // 命中前方走廊内所有敌人
          const hitTargets = ctx.targets.filter((tt) => {
            if (!tt.isAlive) return false;
            const rx = tt.pos.x - attacker.pos.x;
            const ry = tt.pos.y - attacker.pos.y;
            const along = rx * Math.cos(angle) + ry * Math.sin(angle);
            const perp = Math.abs(-rx * Math.sin(angle) + ry * Math.cos(angle));
            return along > 0 && along <= this.config.range && perp <= 56;
          });
          for (const tt of hitTargets) {
            deal(attacker, tt, this.mult(attacker, tt), this.element, !this.isBasic);
            spawnEffect(tt.pos.x, tt.pos.y, 'hit', this.color, 20, { angle });
          }
          const ex = attacker.pos.x + Math.cos(angle) * this.config.range;
          const ey = attacker.pos.y + Math.sin(angle) * this.config.range;
          spawnEffect(attacker.pos.x, attacker.pos.y, this.def.effect, this.color, 12, { angle, tx: ex, ty: ey });
        },
        t.windup + p * t.interval
      );
    }
  }

  // ---- 飞行道具：前摇后射出，飞行一段距离再命中 ----
  private doProjectile(ctx: SkillContext): void {
    const { caster, spawnEffect } = ctx;
    const minRange = this.isBasic ? this.def.minRange ?? 0 : 0;
    const inRange = this.aliveInRange(ctx, this.config.range).filter((target) => ctx.caster.distanceTo(target) >= minRange);
    const t = this.timing();
    this.playAnim(caster, ctx, t);
    if (inRange.length === 0) {
      const dir = caster.facing === 'right' ? 1 : -1;
      ctx.scheduleHitCustom((attacker) => {
        spawnEffect(attacker.pos.x + dir * 40, attacker.pos.y, this.def.effect, this.color, 16, { angle: dir > 0 ? 0 : Math.PI, tx: attacker.pos.x + dir * 300, ty: attacker.pos.y });
      }, t.windup);
      return;
    }
    caster.faceTowards(inRange[0].pos.x);
    for (let i = 0; i < t.hits; i++) {
      const target = inRange[Math.min(i, inRange.length - 1)];
      const release = t.windup + i * t.interval;
      const dist = Math.min(this.config.range, caster.distanceTo(target));
      const travel = Math.max(0.09, Math.min(0.26, dist / 1100 + 0.06));
      // 发射视觉：到出手瞬间才出现弹体
      ctx.scheduleHitCustom((attacker) => {
        if (!attacker.isAlive) return;
        const angle = Math.atan2(target.pos.y - attacker.pos.y, target.pos.x - attacker.pos.x);
        spawnEffect(attacker.pos.x, attacker.pos.y - attacker.radius * 0.2, this.def.effect, this.color, 14, { angle, tx: target.pos.x, ty: target.pos.y });
      }, release);
      ctx.scheduleHit(
        caster,
        () => (target.isAlive ? target : this.aliveInRange(ctx, this.config.range)[0] ?? null),
        this.def.damageMultiplier,
        this.element,
        release + travel,
        (tt) => spawnEffect(tt.pos.x, tt.pos.y, 'hit', this.color, 22)
      );
    }
  }

  // ---- 范围：以自身为中心，前摇后爆发，可多波扩散 ----
  private doAoe(ctx: SkillContext): void {
    const { caster, spawnEffect } = ctx;
    const t = this.timing();
    this.playAnim(caster, ctx, t);
    for (let w = 0; w < t.hits; w++) {
      const waveRange = this.config.range * (t.hits > 1 ? 0.6 + 0.4 * ((w + 1) / t.hits) : 1);
      ctx.scheduleHitCustom((attacker, deal) => {
        spawnEffect(attacker.pos.x, attacker.pos.y, this.def.effect, this.color, waveRange);
        const hit = ctx.targets.filter((tt) => tt.isAlive && attacker.distanceTo(tt) <= waveRange);
        for (const tt of hit) {
          deal(attacker, tt, this.mult(attacker, tt), this.element, !this.isBasic);
          spawnEffect(tt.pos.x, tt.pos.y, 'burst', this.color, 28);
        }
      }, t.windup + w * t.interval);
    }
  }

  // ---- 连锁：在敌群间依次跳跃 ----
  private doChain(ctx: SkillContext): void {
    const { caster, spawnEffect } = ctx;
    const t = this.timing();
    this.playAnim(caster, ctx, t);
    const maxJumps = t.hits;
    const chainRange = 180;
    // 预先计算连锁顺序（贪心取最近未命中）
    const order: BattleUnit[] = [];
    let from = caster;
    const pool = ctx.targets.filter((tt) => tt.isAlive);
    for (let j = 0; j < maxJumps; j++) {
      const cand = pool
        .filter((tt) => !order.includes(tt) && from.distanceTo(tt) <= (j === 0 ? this.config.range : chainRange))
        .sort((a, b) => from.distanceTo(a) - from.distanceTo(b))[0];
      if (!cand) break;
      order.push(cand);
      from = cand;
    }
    let prev = caster;
    order.forEach((target, idx) => {
      const source = prev;
      ctx.scheduleHit(
        caster,
        () => (target.isAlive ? target : null),
        this.def.damageMultiplier,
        this.element,
        t.windup + idx * t.interval,
        (tt) => spawnEffect(source.pos.x, source.pos.y, 'chain', this.color, 10, { tx: tt.pos.x, ty: tt.pos.y }),
        (tt) => this.mult(caster, tt)
      );
      prev = target;
    });
    if (order.length === 0) {
      ctx.scheduleHitCustom((attacker) => {
        spawnEffect(attacker.pos.x, attacker.pos.y, 'ring', this.color, this.config.range * 0.6);
      }, t.windup);
    }
  }

  // ---- 分裂：前摇后依次向多个目标分叉 ----
  private doSplit(ctx: SkillContext): void {
    const { caster, spawnEffect } = ctx;
    const t = this.timing();
    this.playAnim(caster, ctx, t);
    const targets = this.aliveInRange(ctx, this.config.range).slice(0, t.hits);
    if (targets.length === 0) {
      const dir = caster.facing === 'right' ? 1 : -1;
      ctx.scheduleHitCustom((attacker) => {
        spawnEffect(attacker.pos.x + dir * 40, attacker.pos.y, this.def.effect, this.color, 16, { angle: dir > 0 ? 0 : Math.PI, tx: attacker.pos.x + dir * 260, ty: attacker.pos.y - 40 });
      }, t.windup);
      return;
    }
    targets.forEach((target, idx) => {
      const release = t.windup + idx * t.interval;
      ctx.scheduleHitCustom((attacker) => {
        if (!attacker.isAlive) return;
        const angle = Math.atan2(target.pos.y - attacker.pos.y, target.pos.x - attacker.pos.x);
        spawnEffect(attacker.pos.x, attacker.pos.y - attacker.radius * 0.2, this.def.effect, this.color, 14, { angle, tx: target.pos.x, ty: target.pos.y });
      }, release);
      ctx.scheduleHit(
        caster,
        () => (target.isAlive ? target : null),
        this.def.damageMultiplier,
        this.element,
        release + 0.1,
        (tt) => spawnEffect(tt.pos.x, tt.pos.y, 'hit', this.color, 22)
      );
    });
  }

  // ---- 增益：护盾 / 治疗 + 范围伤害 ----
  private doBuff(ctx: SkillContext): void {
    const { caster } = ctx;
    const t = this.timing();
    this.playAnim(caster, ctx, t);
    ctx.scheduleHitCustom((attacker, deal) => {
      if (this.def.shield) attacker.addShield(this.def.shield * attacker.maxHp);
      if (this.def.selfHeal) attacker.heal(this.def.selfHeal * attacker.maxHp);
      ctx.spawnEffect(attacker.pos.x, attacker.pos.y, this.def.effect, this.color, this.config.range * 0.7);
      const hit = ctx.targets.filter((tt) => tt.isAlive && attacker.distanceTo(tt) <= this.config.range);
      for (const tt of hit) {
        deal(attacker, tt, this.mult(attacker, tt), this.element, !this.isBasic);
        ctx.spawnEffect(tt.pos.x, tt.pos.y, 'chain', this.color, 24, { tx: attacker.pos.x, ty: attacker.pos.y });
      }
    }, t.windup);
  }
}
