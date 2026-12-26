import { BATTLE_CONFIG, type ElementType } from '@shared/constants';
import type { BattlePhase, BattleRating } from '@shared/types';
import { BattleUnit } from '../entities/BattleUnit';
import { Player } from '../entities/Player';
import { Enemy, type EnemyAction } from '../entities/Enemy';
import { SkillManager } from '../skills/SkillManager';
import type { SkillContext } from '../skills/Skill';
import { EnergySystem } from './EnergySystem';
import { ComboSystem } from './ComboSystem';
import { ElementalSystem } from './ElementalSystem';
import { DamageCalculator } from './DamageCalculator';
import type { DamageNumber, HitEffect, UnitConfig } from '../types';
import { drawStickFigure, drawBattlefield, drawHitEffect, drawDamageNumber, drawUnitHealthBar, drawAfterimage } from './renderer';
import { drawEnemyForm, hasEnemyForm } from './enemyForms';
import {
  drawEnemyProjectile,
  drawEnemySkillCallout,
  drawEnemyTelegraph,
  type EnemySkillPattern,
} from './enemyAttacks';

/** 敌人技能预警：读条完成后才真正结算伤害 */
interface EnemyTelegraph {
  enemy: Enemy;
  skill: EnemySkillPattern;
  x: number;
  y: number;
  age: number;
  duration: number;
  color: string;
}

/** 敌方飞行道具（远程普攻 / 散射技能） */
interface EnemyProjectile {
  enemy: Enemy;
  x: number;
  y: number;
  tx: number;
  ty: number;
  dirX: number;
  dirY: number;
  speed: number;
  remaining: number;
  effect: HitEffect['type'];
  color: string;
  radius: number;
  multiplier: number;
  stagger: boolean;
}

export interface BattleSetup {
  player: UnitConfig;
  enemies: { config: UnitConfig; x: number; y: number }[];
  width: number;
  height: number;
  /** 本关时间限制（秒），缺省回退到全局配置 */
  timeLimit?: number;
}

// 综合评级结果（含各维度分项，供结算界面展示）
export interface RatingResult {
  rating: BattleRating;
  score: number;
  timeScore: number;
  hpScore: number;
  comboScore: number;
  hpRatio: number;
}

export class BattleManager {
  phase: BattlePhase = 'waiting';
  readonly timeLimit: number;
  timeRemaining: number;

  player!: Player;
  enemies: Enemy[] = [];

  energy: EnergySystem;
  combo: ComboSystem;
  elemental: ElementalSystem;
  skills: SkillManager;

  private width: number;
  private height: number;

  private damageNumbers: DamageNumber[] = [];
  private hitEffects: HitEffect[] = [];
  private enemyTelegraphs: EnemyTelegraph[] = [];
  private enemyProjectiles: EnemyProjectile[] = [];
  private effectIdSeq = 0;
  private totalDamage = 0;

  private startTime = 0;
  private endCallback?: (victory: boolean) => void;
  private shakeTimer = 0;
  private shakeIntensity = 0;

  constructor(setup: BattleSetup, playerElement: ElementType) {
    this.width = setup.width;
    this.height = setup.height;
    this.timeLimit = setup.timeLimit ?? BATTLE_CONFIG.timeLimit;
    this.timeRemaining = this.timeLimit;
    this.energy = new EnergySystem(0);
    this.combo = new ComboSystem();
    this.elemental = new ElementalSystem();
    this.skills = new SkillManager(playerElement, setup.player.characterId);

    this.player = new Player(setup.player, { x: setup.width * 0.28, y: setup.height * 0.6 });
    this.enemies = setup.enemies.map(
      (e) => new Enemy(e.config, { x: e.x, y: e.y }, 'aggressive')
    );
  }

  onEnd(cb: (victory: boolean) => void): void {
    this.endCallback = cb;
  }

  start(): void {
    this.phase = 'playing';
    this.startTime = performance.now();
  }

  resize(w: number, h: number): void {
    this.width = w;
    this.height = h;
  }

  get aliveEnemies(): Enemy[] {
    return this.enemies.filter((e) => e.isAlive);
  }

  get elapsedTime(): number {
    return this.timeLimit - this.timeRemaining;
  }

  get maxCombo(): number {
    return this.combo.max;
  }

  get damageDealt(): number {
    return this.totalDamage;
  }

  get algorithmScoreValue(): number {
    return 0;
  }

  private playerCallout: { name: string; key: number; age: number } | null = null;
  private calloutSeq = 0;

  /** 玩家最近释放的技能名（HUD 浮字用），age 为已显示秒数 */
  get skillCallout(): { name: string; key: number; age: number } | null {
    return this.playerCallout;
  }

  get combatState(): { chain: number; guarding: boolean; parrying: boolean } {
    return { chain: this.combo.max, guarding: false, parrying: false };
  }

  // ---- 玩家操作入口 ----
  private buildContext(caster: BattleUnit, targets: BattleUnit[]): SkillContext {
    const deal: SkillContext['dealDamage'] = (attacker, target, mult, element, isSkill) =>
      this.applyDamage(attacker, target, mult, element, isSkill);
    return {
      caster,
      targets,
      dealDamage: deal,
      spawnEffect: (x, y, type, color, radius, opts) =>
        this.spawnEffect(x, y, type, color, radius, opts),
      scheduleHit: (attacker, getTarget, mult, element, delay, onHit, multFn) => {
        this.scheduledHits.push({
          timer: delay,
          fn: () => {
            const target = getTarget();
            if (!target || !target.isAlive) return;
            const m = multFn ? multFn(target) : mult;
            this.applyDamage(attacker, target, m, element, attacker.isPlayer);
            if (onHit) onHit(target);
          },
        });
      },
      scheduleHitCustom: (fn, delay) => {
        this.scheduledHits.push({
          timer: delay,
          fn: () => fn(caster, deal),
        });
      },
      setPose: (pose) => {
        caster.currentPose = pose;
      },
    };
  }

  playerBasicAttack(): void {
    if (this.phase !== 'playing' || !this.player.isAlive) return;
    const ctx = this.buildContext(this.player, this.aliveEnemies);
    this.skills.useBasic(ctx, this.energy.current);
  }

  playerUseSkill(index: number): void {
    if (this.phase !== 'playing' || !this.player.isAlive) return;
    const ctx = this.buildContext(this.player, this.aliveEnemies);
    const cost = this.skills.useSkill(index, ctx, this.energy.current);
    if (cost > 0) {
      this.energy.consume(cost);
      const used = this.skills.getSkill(index);
      if (used) this.playerCallout = { name: used.config.name, key: ++this.calloutSeq, age: 0 };
    }
  }

  // ---- 伤害施加 ----
  private applyDamage(
    attacker: BattleUnit,
    target: BattleUnit,
    multiplier: number,
    element: ElementType,
    isSkill: boolean,
    opts?: { stagger?: boolean; knockback?: number }
  ): void {
    if (!target.isAlive) return;
    const isPlayerAttack = attacker.isPlayer;

    const elem = this.elemental.resolve(element, target.element);
    const comboBonus = isPlayerAttack ? this.combo.getDamageBonus() : 0;
    const forceCrit = isPlayerAttack ? this.combo.isForceCrit() : false;

    const result = DamageCalculator.calculate({
      attacker,
      defender: target,
      skillMultiplier: multiplier,
      comboBonus,
      forceCrit,
      elementMultiplier: elem.multiplier,
      reaction: elem.reaction?.name,
    });

    // 击退/硬直分级：普攻只轻推且不打断（避免远程把敌人一直击退到近不了身），
    // 技能才有明显击退与受击硬直。敌人打玩家统一用轻微击退。
    let knockback: number;
    let stagger: boolean;
    if (isPlayerAttack) {
      knockback = isSkill ? 1 : 0.25;
      stagger = isSkill;
    } else {
      knockback = opts?.knockback ?? 0.5;
      stagger = opts?.stagger ?? true;
    }
    const applied = target.takeDamage(result.amount, attacker.pos.x, { knockback, stagger });
    if (!applied) return;

    if (isPlayerAttack) {
      this.combo.hit();
      this.energy.onHit();
      this.totalDamage += result.amount;
      this.addScreenShake(isSkill ? 0.25 : 0.12, isSkill ? 8 : 4);
    } else {
      this.addScreenShake(0.15, 5);
    }

    // 伤害数字
    this.spawnDamageNumber(
      target.pos.x,
      target.pos.y - target.radius - 12,
      result.amount,
      result.isCrit,
      isPlayerAttack ? '#ffe066' : '#ff8888',
      elem.reaction?.name
    );
  }

  private spawnDamageNumber(
    x: number,
    y: number,
    value: number,
    isCrit: boolean,
    color: string,
    reaction?: string
  ): void {
    this.damageNumbers.push({
      id: this.effectIdSeq++,
      value,
      x: x + (Math.random() - 0.5) * 16,
      y,
      vy: -60,
      life: 0,
      maxLife: isCrit ? 1.0 : 0.8,
      isCrit,
      color: isCrit ? '#ff4d4d' : color,
      reaction,
    });
  }

  private spawnEffect(
    x: number,
    y: number,
    type: HitEffect['type'],
    color: string,
    radius: number,
    opts?: { angle?: number; tx?: number; ty?: number }
  ): void {
    const longLived: HitEffect['type'][] = ['ring', 'arrow', 'wave', 'segment', 'chain', 'pierce', 'split', 'grid'];
    this.hitEffects.push({
      id: this.effectIdSeq++,
      x,
      y,
      life: 0,
      maxLife: longLived.includes(type) ? 0.4 : 0.3,
      radius,
      color,
      type,
      angle: opts?.angle,
      tx: opts?.tx,
      ty: opts?.ty,
    });
  }

  private addScreenShake(duration: number, intensity: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  // ---- 主更新 ----
  update(dt: number, input: { move: { x: number; y: number } }): void {
    if (this.phase !== 'playing') return;

    // 倒计时
    this.timeRemaining -= dt;
    if (this.timeRemaining <= 0) {
      this.timeRemaining = 0;
      this.finish(this.aliveEnemies.length === 0);
      return;
    }

    // 系统更新
    this.energy.update(dt);
    this.combo.update(dt);
    this.skills.update(dt);

    if (this.playerCallout) {
      this.playerCallout.age += dt;
      if (this.playerCallout.age > 1.2) this.playerCallout = null;
    }

    // 玩家移动：出招 / 突进 / 受击时锁住脚步（站定出拳更有力），移动带平滑加减速
    if (this.player.isAlive) {
      const speed = this.player.stats.speed;
      const locked =
        this.player.isDashing ||
        this.player.animState === 'attack' ||
        this.player.animState === 'skill' ||
        this.player.animState === 'hurt';
      const targetVx = locked ? 0 : input.move.x * speed;
      const targetVy = locked ? 0 : input.move.y * speed;
      const k = Math.min(1, dt * 18);
      this.player.velocity.x += (targetVx - this.player.velocity.x) * k;
      this.player.velocity.y += (targetVy - this.player.velocity.y) * k;
      if (!locked && (input.move.x !== 0 || input.move.y !== 0)) {
        this.player.setAnimation('walk');
        if (input.move.x !== 0) this.player.facing = input.move.x > 0 ? 'right' : 'left';
      } else if (!locked && input.move.x === 0 && input.move.y === 0 && this.player.animState === 'walk') {
        this.player.setAnimation('idle');
      }
    } else {
      this.player.velocity = { x: 0, y: 0 };
    }
    this.player.update(dt, { w: this.width, h: this.height });

    // 敌人 AI
    for (const enemy of this.enemies) {
      const action = enemy.think(dt, this.player, { w: this.width, h: this.height });
      enemy.update(dt, { w: this.width, h: this.height });
      if (action && this.player.isAlive) {
        this.handleEnemyAction(enemy, action);
      }
    }

    // 身体碰撞：单位之间保持最小间距，避免完全重叠后互相遮挡
    this.separateUnits();

    // 特效更新
    this.updateEffects(dt);

    // 胜负判定
    if (this.player.isAlive && this.aliveEnemies.length === 0) {
      this.finish(true);
    } else if (!this.player.isAlive) {
      this.finish(false);
    }

    // 屏幕震动衰减
    if (this.shakeTimer > 0) {
      this.shakeTimer -= dt;
      if (this.shakeTimer <= 0) this.shakeIntensity = 0;
    }
  }

  private scheduledHits: { timer: number; fn: () => void }[] = [];

  /** 将重叠的单位轻轻推开（突进中的单位不参与，避免打断位移） */
  private separateUnits(): void {
    const units: BattleUnit[] = [this.player, ...this.enemies].filter((u) => u.isAlive && !u.isDashing);
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        const a = units[i];
        const b = units[j];
        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const minDist = a.radius + b.radius + 12;
        if (dist >= minDist) continue;
        const push = (minDist - dist) * 0.5;
        const nx = dx / dist;
        const ny = dy / dist;
        a.pos.x -= nx * push;
        a.pos.y -= ny * push;
        b.pos.x += nx * push;
        b.pos.y += ny * push;
      }
    }
    for (const u of units) {
      const m = u.radius + 10;
      u.pos.x = Math.max(m, Math.min(this.width - m, u.pos.x));
      u.pos.y = Math.max(m + 40, Math.min(this.height - m, u.pos.y));
    }
  }

  /** 敌人发起普攻或技能：普攻按档案排布多段命中 / 弹道，技能先进入带预警的读条 */
  private handleEnemyAction(enemy: Enemy, action: EnemyAction): void {
    if (!enemy.isAlive) return;

    if (action.type === 'skill' && action.skill) {
      const skill = action.skill;
      let tx = action.targetX;
      let ty = action.targetY;
      if (skill.kind === 'beam') {
        // 光束预警沿施法方向延伸至完整射程，与最终光束长度保持一致
        const ang = Math.atan2(ty - enemy.pos.y, tx - enemy.pos.x);
        const len = Math.max(Math.hypot(tx - enemy.pos.x, ty - enemy.pos.y) + 40, skill.range);
        tx = enemy.pos.x + Math.cos(ang) * len;
        ty = enemy.pos.y + Math.sin(ang) * len;
      }
      this.enemyTelegraphs.push({
        enemy,
        skill,
        x: tx,
        y: ty,
        age: 0,
        duration: skill.telegraph,
        color: enemy.color,
      });
      return;
    }

    const n = action.normal;
    if (!n) return;

    if (n.kind === 'ranged') {
      for (let i = 0; i < n.hits; i++) {
        this.scheduledHits.push({
          timer: n.windup + i * n.interval,
          fn: () => {
            if (!enemy.isAlive || !this.player.isAlive) return;
            this.spawnEffect(enemy.pos.x, enemy.pos.y - 6, 'ring', enemy.color, 18);
            this.launchEnemyProjectile(
              enemy,
              enemy.pos.x,
              enemy.pos.y - 6,
              action.targetX,
              action.targetY,
              n.effect,
              enemy.color,
              n.size ?? 38,
              n.multiplier,
              n.speed ?? 520,
              n.hits === 1
            );
          },
        });
      }
      return;
    }

    for (let i = 0; i < n.hits; i++) {
      const last = i === n.hits - 1;
      this.scheduledHits.push({
        timer: n.windup + i * n.interval,
        fn: () => {
          if (!enemy.isAlive || !this.player.isAlive) return;
          if (enemy.distanceTo(this.player) > n.range + 30) return;
          const angle = Math.atan2(this.player.pos.y - enemy.pos.y, this.player.pos.x - enemy.pos.x);
          this.applyDamage(enemy, this.player, n.multiplier, enemy.element, false, {
            stagger: last,
            knockback: last ? 0.5 : 0.15,
          });
          this.spawnEnemyStrikeEffect(enemy, n.effect, n.size ?? 34, angle);
          this.addScreenShake(0.12, 4);
        },
      });
    }
  }

  /** 命中特效：有方向的特效（穿刺 / 连线 / 分叉 / 波纹 / 箭）从敌人指向玩家，其余落在玩家身上 */
  private spawnEnemyStrikeEffect(enemy: Enemy, effect: HitEffect['type'], size: number, angle: number): void {
    const directional =
      effect === 'arrow' || effect === 'wave' || effect === 'pierce' || effect === 'chain' || effect === 'split';
    const px = this.player.pos.x;
    const py = this.player.pos.y;
    if (directional) {
      const len = Math.max(size, Math.hypot(px - enemy.pos.x, py - enemy.pos.y));
      this.spawnEffect(enemy.pos.x, enemy.pos.y - 6, effect, enemy.color, len, { angle, tx: px, ty: py });
    } else {
      this.spawnEffect(px, py, effect, enemy.color, size, { angle });
    }
  }

  private launchEnemyProjectile(
    enemy: Enemy,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    effect: HitEffect['type'],
    color: string,
    radius: number,
    multiplier: number,
    speed: number,
    stagger: boolean
  ): void {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const dist = Math.hypot(dx, dy) || 1;
    this.enemyProjectiles.push({
      enemy,
      x: fromX,
      y: fromY,
      tx: toX,
      ty: toY,
      dirX: dx / dist,
      dirY: dy / dist,
      speed,
      remaining: Math.max(12, dist),
      effect,
      color,
      radius,
      multiplier,
      stagger,
    });
  }

  /** 技能预警读完：按种类结算（光束 / 范围 / 连锁 / 齐射 / 突进 / 牵引） */
  private executeEnemySkill(
    enemy: Enemy,
    skill: EnemySkillPattern,
    tx: number,
    ty: number,
    color: string
  ): void {
    if (!enemy.isAlive || !this.player.isAlive) return;
    const angle = Math.atan2(ty - enemy.pos.y, tx - enemy.pos.x);
    const dist = Math.hypot(tx - enemy.pos.x, ty - enemy.pos.y);
    const mult =
      skill.multiplier * (skill.missingHpBonus ? 1 + (1 - enemy.hpRatio) * skill.missingHpBonus : 1);

    switch (skill.kind) {
      case 'beam': {
        const length = Math.max(dist, 40);
        const pulses = Math.max(1, skill.hits);
        for (let i = 0; i < pulses; i++) {
          this.scheduledHits.push({
            timer: i * skill.interval,
            fn: () => {
              if (!enemy.isAlive) return;
              const ox = enemy.pos.x;
              const oy = enemy.pos.y;
              this.spawnEffect(ox, oy - 6, skill.effect, color, length, {
                angle,
                tx: ox + Math.cos(angle) * length,
                ty: oy + Math.sin(angle) * length,
              });
              this.addScreenShake(0.24, 8);
              const px = this.player.pos.x;
              const py = this.player.pos.y;
              const proj = (px - ox) * Math.cos(angle) + (py - oy) * Math.sin(angle);
              const perp = Math.abs(-(px - ox) * Math.sin(angle) + (py - oy) * Math.cos(angle));
              if (this.player.isAlive && proj > 0 && proj < length && perp <= skill.radius + 12) {
                this.applyDamage(enemy, this.player, mult, enemy.element, false);
                this.spawnEffect(px, py, 'burst', color, 34);
              }
            },
          });
        }
        break;
      }
      case 'aoe': {
        this.spawnEffect(tx, ty, skill.effect, color, skill.radius);
        this.spawnEffect(tx, ty, 'ring', color, skill.radius);
        this.addScreenShake(0.22, 7);
        if (Math.hypot(this.player.pos.x - tx, this.player.pos.y - ty) <= skill.radius + 18) {
          this.applyDamage(enemy, this.player, mult, enemy.element, false);
          this.spawnEffect(this.player.pos.x, this.player.pos.y, 'burst', color, 32);
        }
        break;
      }
      case 'chain': {
        const hits = Math.max(1, skill.hits);
        for (let i = 0; i < hits; i++) {
          const last = i === hits - 1;
          this.scheduledHits.push({
            timer: i * skill.interval,
            fn: () => {
              if (!enemy.isAlive || !this.player.isAlive) return;
              const px = this.player.pos.x;
              const py = this.player.pos.y;
              const len = Math.max(40, enemy.distanceTo(this.player));
              this.spawnEffect(enemy.pos.x, enemy.pos.y - 6, skill.effect, color, len, {
                angle: Math.atan2(py - enemy.pos.y, px - enemy.pos.x),
                tx: px,
                ty: py,
              });
              if (enemy.distanceTo(this.player) <= skill.range + 30) {
                this.applyDamage(enemy, this.player, mult, enemy.element, false, {
                  stagger: last,
                  knockback: last ? 0.5 : 0.15,
                });
              }
            },
          });
        }
        break;
      }
      case 'volley': {
        const count = Math.max(1, skill.count ?? 3);
        const spread = skill.spread ?? 0.16;
        const jitter = skill.jitter ?? 0;
        for (let i = 0; i < count; i++) {
          this.scheduledHits.push({
            timer: i * skill.interval,
            fn: () => {
              if (!enemy.isAlive || !this.player.isAlive) return;
              const aim = Math.atan2(ty - enemy.pos.y, tx - enemy.pos.x) + (i - (count - 1) / 2) * spread;
              const reach = Math.max(60, Math.hypot(tx - enemy.pos.x, ty - enemy.pos.y));
              const jx = jitter ? (Math.random() - 0.5) * 2 * jitter : 0;
              const jy = jitter ? (Math.random() - 0.5) * 2 * jitter : 0;
              this.launchEnemyProjectile(
                enemy,
                enemy.pos.x,
                enemy.pos.y - 6,
                enemy.pos.x + Math.cos(aim) * reach + jx,
                enemy.pos.y + Math.sin(aim) * reach + jy,
                skill.effect,
                color,
                skill.radius,
                mult,
                skill.speed ?? 520,
                false
              );
            },
          });
        }
        break;
      }
      case 'dash': {
        const ox = enemy.pos.x;
        const oy = enemy.pos.y;
        const trailAngle = Math.atan2(ty - oy, tx - ox);
        this.spawnEffect(ox, oy - 6, 'pierce', color, Math.max(30, Math.hypot(tx - ox, ty - oy)), {
          angle: trailAngle,
          tx,
          ty,
        });
        enemy.startDash(tx, ty, 0.14);
        this.scheduledHits.push({
          timer: 0.17,
          fn: () => {
            if (!enemy.isAlive) return;
            this.spawnEffect(tx, ty, skill.effect, color, skill.radius);
            this.spawnEffect(tx, ty, 'ring', color, skill.radius);
            this.addScreenShake(0.2, 7);
            if (
              this.player.isAlive &&
              Math.hypot(this.player.pos.x - tx, this.player.pos.y - ty) <= skill.radius + 18
            ) {
              this.applyDamage(enemy, this.player, mult, enemy.element, false);
            }
          },
        });
        break;
      }
      case 'pull': {
        const px = this.player.pos.x;
        const py = this.player.pos.y;
        this.spawnEffect(enemy.pos.x, enemy.pos.y - 6, skill.effect, color, Math.max(40, dist), {
          angle,
          tx: px,
          ty: py,
        });
        // 把玩家拖向施法者
        const pullAngle = Math.atan2(enemy.pos.y - py, enemy.pos.x - px);
        this.player.knockback.x = Math.cos(pullAngle) * 320;
        this.player.knockback.y = Math.sin(pullAngle) * 320;
        this.scheduledHits.push({
          timer: 0.16,
          fn: () => {
            if (!enemy.isAlive || !this.player.isAlive) return;
            if (enemy.distanceTo(this.player) <= skill.range + 60) {
              this.applyDamage(enemy, this.player, mult, enemy.element, false);
              this.spawnEffect(this.player.pos.x, this.player.pos.y, 'burst', color, 30);
            }
          },
        });
        break;
      }
    }
  }

  private updateEffects(dt: number): void {
    // 技能延迟命中队列（多段 / 蓄力 / 飞行道具 / 穿刺）
    this.scheduledHits = this.scheduledHits.filter((q) => {
      q.timer -= dt;
      if (q.timer <= 0) {
        q.fn();
        return false;
      }
      return true;
    });

    // 敌人技能预警：读条完成后结算
    this.enemyTelegraphs = this.enemyTelegraphs.filter((t) => {
      if (!t.enemy.isAlive) return false;
      t.age += dt;
      if (t.age >= t.duration) {
        this.executeEnemySkill(t.enemy, t.skill, t.x, t.y, t.color);
        return false;
      }
      return true;
    });

    // 敌方飞行道具：抵达落点后才判定命中（可以走位躲开）
    this.enemyProjectiles = this.enemyProjectiles.filter((p) => {
      if (!p.enemy.isAlive) return false;
      const step = Math.min(p.remaining, p.speed * dt);
      p.x += p.dirX * step;
      p.y += p.dirY * step;
      p.remaining -= step;
      if (p.remaining > 0) return true;
      if (this.player.isAlive && Math.hypot(this.player.pos.x - p.tx, this.player.pos.y - p.ty) <= 44) {
        this.applyDamage(p.enemy, this.player, p.multiplier, p.enemy.element, false, {
          stagger: p.stagger,
          knockback: p.stagger ? 0.5 : 0.2,
        });
        this.spawnEffect(p.tx, p.ty, 'burst', p.color, 28);
        this.addScreenShake(0.08, 3);
      }
      this.spawnEffect(p.tx, p.ty, 'hit', p.color, 22);
      return false;
    });

    this.damageNumbers = this.damageNumbers.filter((d) => {
      d.life += dt;
      d.y += d.vy * dt;
      d.vy += 40 * dt;
      return d.life < d.maxLife;
    });

    this.hitEffects = this.hitEffects.filter((e) => {
      e.life += dt;
      return e.life < e.maxLife;
    });
  }

  private finish(victory: boolean): void {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    if (this.endCallback) this.endCallback(victory);
  }

  // ---- 评级：多维度综合评分（速度 + 残血 + 连击），拿 S 很难 ----
  computeRating(starTimes: [number, number, number]): RatingResult {
    const hpRatio = this.player.hpRatio;
    const t = this.elapsedTime;
    const [sTime, aTime, bTime] = starTimes;

    // 1) 速度分（0~40）：starTimes[0] 内满分，随后线性衰减，超过 bTime 归零
    let timeScore: number;
    if (t <= sTime) timeScore = 40;
    else if (t >= bTime) timeScore = 0;
    else timeScore = 40 * (1 - (t - sTime) / (bTime - sTime));

    // 2) 残血分（0~40）：保留生命越多越高，且末段（>80%）有额外奖励曲线
    const hpScore = 40 * Math.pow(hpRatio, 0.8);

    // 3) 连击分（0~20）：以 targetCombo 连击封顶
    const targetCombo = 12;
    const comboScore = 20 * Math.min(1, this.maxCombo / targetCombo);

    const score = Math.round(timeScore + hpScore + comboScore);

    // 评级门槛：S 需要三项都表现优异（硬门槛防止「苟过」拿 S）
    let rating: BattleRating;
    if (score >= 85 && hpRatio >= 0.55 && t <= aTime && this.maxCombo >= 8) {
      rating = 'S';
    } else if (score >= 65 && hpRatio >= 0.3) {
      rating = 'A';
    } else {
      // 通关但表现平平 —— 至少 B（不再「过了就 S」）
      rating = 'B';
    }

    return {
      rating,
      score,
      timeScore: Math.round(timeScore),
      hpScore: Math.round(hpScore),
      comboScore: Math.round(comboScore),
      hpRatio,
    };
  }

  // ---- 渲染 ----
  render(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    // 屏幕震动
    if (this.shakeIntensity > 0) {
      const dx = (Math.random() - 0.5) * this.shakeIntensity;
      const dy = (Math.random() - 0.5) * this.shakeIntensity;
      ctx.translate(dx, dy);
    }

    drawBattlefield(ctx, this.width, this.height);

    // 敌人技能预警：铺在地面上，压在单位之下
    for (const t of this.enemyTelegraphs) {
      if (!t.enemy.isAlive) continue;
      drawEnemyTelegraph(ctx, {
        x1: t.enemy.pos.x,
        y1: t.enemy.pos.y - 6,
        x2: t.x,
        y2: t.y,
        kind: t.skill.kind,
        radius: t.skill.radius,
        progress: Math.min(1, t.age / t.duration),
        color: t.color,
      });
    }

    // 单位（按 y 排序，实现前后遮挡）
    const units: BattleUnit[] = [this.player, ...this.enemies].sort(
      (a, b) => a.pos.y - b.pos.y
    );
    // 突进残影：画在角色下方
    for (const u of units) {
      for (const g of u.ghosts) drawAfterimage(ctx, u, g);
    }
    for (const u of units) {
      // 敌人若注册了「算法造型」，绘制造型 + 头顶血条；否则回退火柴人
      if (!u.isPlayer && hasEnemyForm(u.characterId)) {
        drawEnemyForm(ctx, u);
        if (u.isAlive) drawUnitHealthBar(ctx, u);
      } else {
        drawStickFigure(ctx, u);
      }
    }

    // 命中特效
    for (const e of this.hitEffects) {
      drawHitEffect(ctx, e);
    }

    // 敌方飞行道具
    for (const p of this.enemyProjectiles) {
      drawEnemyProjectile(ctx, {
        x: p.x,
        y: p.y,
        dirX: p.dirX,
        dirY: p.dirY,
        effect: p.effect,
        color: p.color,
        radius: p.radius,
      });
    }

    // 技能名浮牌（让玩家看出正在蓄力的是哪一招）
    for (const t of this.enemyTelegraphs) {
      if (!t.enemy.isAlive) continue;
      drawEnemySkillCallout(
        ctx,
        t.enemy.pos.x,
        t.enemy.pos.y - t.enemy.radius - 62,
        t.skill.name,
        t.color,
        Math.min(1, t.age / t.duration)
      );
    }

    // 伤害数字
    for (const d of this.damageNumbers) {
      drawDamageNumber(ctx, d);
    }

    ctx.restore();
  }
}
