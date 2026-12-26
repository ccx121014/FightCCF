import { BattleUnit } from './BattleUnit';
import type { UnitConfig, Vector2 } from '../types';
import {
  getEnemyAttackProfile,
  type EnemyAttackPattern,
  type EnemyAttackProfile,
  type EnemySkillPattern,
} from '../battle/enemyAttacks';

export type EnemyBehavior = 'aggressive' | 'ranged' | 'defensive';

/** 一次出手的意图：BattleManager 据此排布命中判定、弹道与预警 */
export interface EnemyAction {
  type: 'normal' | 'skill';
  normal?: EnemyAttackPattern;
  skill?: EnemySkillPattern;
  /** 出手瞬间锁定的目标点（技能落点 / 远程弹道落点） */
  targetX: number;
  targetY: number;
}

// 敌人 AI：每只算法怪按自己的攻击档案行动（追近 / 拉远 / 站桩施法）
export class Enemy extends BattleUnit {
  behavior: EnemyBehavior;
  attackCooldown = 0;
  attackRange = 70;
  /** 招牌技能冷却 */
  skillCooldown: number;
  readonly profile: EnemyAttackProfile;
  /** 正在吟唱的招牌技能（预警期间站定） */
  casting: EnemySkillPattern | null = null;
  castTimer = 0;
  private castTarget = { x: 0, y: 0 };
  private decisionTimer = 0;
  private strafeDir = 1;

  constructor(cfg: UnitConfig, pos: Vector2, behavior: EnemyBehavior = 'aggressive') {
    super({ ...cfg, isPlayer: false }, pos);
    this.behavior = behavior;
    this.radius = 26;
    this.profile = getEnemyAttackProfile(cfg.characterId);
    this.attackRange = this.profile.normal.range;
    this.attackCooldown = 0.5 + Math.random() * 0.8;
    this.skillCooldown = 2.6 + Math.random() * 2.6;
  }

  /** 返回本帧发起的行动（普攻或技能）。技能预警由 BattleManager 绘制与结算。 */
  think(dt: number, target: BattleUnit, bounds: { w: number; h: number }): EnemyAction | null {
    if (!this.isAlive || !target.isAlive) {
      this.velocity = { x: 0, y: 0 };
      return null;
    }

    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.skillCooldown > 0) this.skillCooldown -= dt;
    this.faceTowards(target.pos.x);

    // 吟唱中：站定读条，结束时交出技能事件
    if (this.casting) {
      this.castTimer -= dt;
      this.velocity = { x: 0, y: 0 };
      if (this.animState !== 'skill' && this.animState !== 'hurt') {
        this.setAnimation('skill', Math.max(0.12, this.castTimer + 0.25));
      }
      if (this.castTimer <= 0) {
        const skill = this.casting;
        this.casting = null;
        return { type: 'skill', skill, targetX: this.castTarget.x, targetY: this.castTarget.y };
      }
      return null;
    }

    this.decisionTimer -= dt;
    if (this.decisionTimer <= 0) {
      this.decisionTimer = 1.2 + Math.random() * 1.0;
      this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    }

    const dx = target.pos.x - this.pos.x;
    const dy = target.pos.y - this.pos.y;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = this.stats.speed;

    if (this.animState === 'attack' || this.animState === 'skill' || this.animState === 'hurt') {
      this.velocity = { x: 0, y: 0 };
      return null;
    }

    // 招牌技能：冷却就绪且在射程内 → 锁定落点并进入预警吟唱
    const skill = this.profile.skill;
    if (this.skillCooldown <= 0 && dist <= skill.range) {
      this.casting = skill;
      this.castTimer = skill.telegraph;
      this.skillCooldown = skill.cooldown + Math.random() * 1.2;
      if (skill.atSelf) {
        this.castTarget = { x: this.pos.x, y: this.pos.y };
      } else if (skill.kind === 'dash') {
        // 突进技能：落点穿过目标身前一小段，形成「冲过去再打」的轨迹
        const landing = Math.min(dist + 46, skill.range + 40);
        this.castTarget = {
          x: this.pos.x + (dx / dist) * landing,
          y: this.pos.y + (dy / dist) * landing,
        };
      } else {
        this.castTarget = { x: target.pos.x, y: target.pos.y };
      }
      this.setAnimation('skill', skill.telegraph + 0.25);
      return null;
    }

    const normal = this.profile.normal;
    const nx = dx / dist;
    const ny = dy / dist;

    if (dist <= normal.range) {
      // 远程怪被贴近且正处在射击冷却时后撤；冷却好了（或退到墙角）就站定开火，给玩家贴近的窗口
      const atWall = this.pos.x <= this.radius + 50 || this.pos.x >= bounds.w - this.radius - 50;
      const kiting =
        normal.kind === 'ranged' && dist < normal.range * 0.28 && !atWall && this.attackCooldown > 0.35;
      if (kiting) {
        this.velocity.x = -nx * speed * 0.75 - ny * this.strafeDir * speed * 0.25;
        this.velocity.y = -ny * speed * 0.75 + nx * this.strafeDir * speed * 0.25;
        this.setAnimation('walk');
      } else {
        this.velocity = { x: 0, y: 0 };
        if (this.attackCooldown <= 0) {
          const duration = normal.windup + normal.hits * normal.interval + 0.18;
          this.setAnimation('attack', duration, {
            hits: normal.hits,
            windup: normal.windup,
            interval: normal.interval,
          });
          this.attackCooldown = normal.cooldown + Math.random() * 0.5;
          // 近战扑击：带一点前冲，远程则原地出手
          if (normal.kind === 'melee' && (normal.lunge ?? 0) > 0) {
            const l = normal.lunge ?? 0;
            this.knockback.x = nx * l;
            this.knockback.y = ny * l;
          }
          return { type: 'normal', normal, targetX: target.pos.x, targetY: target.pos.y };
        }
        this.setAnimation('idle');
      }
      return null;
    }

    // 追击：带一点侧移让走位更自然
    this.velocity.x = nx * speed - ny * this.strafeDir * speed * 0.3;
    this.velocity.y = ny * speed + nx * this.strafeDir * speed * 0.3;
    this.setAnimation('walk');
    void bounds;
    return null;
  }
}
