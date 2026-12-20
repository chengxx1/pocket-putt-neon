/**
 * Game Feel & Juice system following game-feel best practices:
 * - Decaying trauma screen shake (visual camera offset only; never mutates physics!)
 * - Real-time unscaled hit-stop with overlapping-deadline merge
 * - Visual impact shockwave rings, turf/neon sparks, confetti bursts, and eased floating score pops
 */

export interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'circle' | 'confetti';
  rotation: number;
  rotSpeed: number;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  startR: number;
  endR: number;
  color: string;
  life: number;
  maxLife: number;
  lineWidth: number;
}

export interface FloatingCallout {
  x: number;
  y: number;
  text: string;
  subtext?: string;
  color: string;
  life: number;
  maxLife: number;
}

export class JuiceSystem {
  private trauma = 0;
  private shakeTime = 0;
  public shakeX = 0;
  public shakeY = 0;

  private hitStopUntilMs = 0;

  public particles: SparkParticle[] = [];
  public rings: ShockwaveRing[] = [];
  public callouts: FloatingCallout[] = [];

  private readonly decayRate = 2.6;
  private readonly maxOffsetX = 9;
  private readonly maxOffsetY = 9;

  public reset(): void {
    this.trauma = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.hitStopUntilMs = 0;
    this.particles.length = 0;
    this.rings.length = 0;
    this.callouts.length = 0;
  }

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  /**
   * Brief real-time hit-stop (overlapping calls extend the shared deadline cleanly).
   */
  public triggerHitStop(durationSec: number): void {
    if (durationSec <= 0) return;
    const deadline = performance.now() + durationSec * 1000;
    if (deadline > this.hitStopUntilMs) {
      this.hitStopUntilMs = deadline;
    }
  }

  /**
   * Returns simulation time scale (0.06 during hit-stop, 1.0 normally).
   */
  public getTimeScale(): number {
    if (this.hitStopUntilMs > 0) {
      if (performance.now() < this.hitStopUntilMs) {
        return 0.06;
      }
      this.hitStopUntilMs = 0;
    }
    return 1;
  }

  public spawnSparks(
    x: number,
    y: number,
    count: number,
    color: string,
    baseAngle?: number,
    spread = Math.PI * 2,
    speedRange: [number, number] = [65, 220],
  ): void {
    for (let i = 0; i < count; i++) {
      const angle =
        baseAngle !== undefined
          ? baseAngle + (Math.random() - 0.5) * spread
          : Math.random() * Math.PI * 2;
      const spd = speedRange[0] + Math.random() * (speedRange[1] - speedRange[0]);
      const maxLife = 0.24 + Math.random() * 0.26;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        size: 2.2 + Math.random() * 2.8,
        color,
        life: maxLife,
        maxLife,
        gravity: 0,
        shape: 'circle',
        rotation: 0,
        rotSpeed: 0,
      });
    }
  }

  public spawnConfetti(x: number, y: number, count: number): void {
    const palette = ['#2ef2d5', '#fbbf24', '#f43f97', '#38bdf8', '#a3e635', '#ffffff'];
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 95 + Math.random() * 290;
      const maxLife = 0.75 + Math.random() * 0.65;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 65,
        size: 4 + Math.random() * 4.5,
        color: palette[i % palette.length],
        life: maxLife,
        maxLife,
        gravity: 260,
        shape: 'confetti',
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 14,
      });
    }
  }

  public spawnRing(
    x: number,
    y: number,
    startR: number,
    endR: number,
    color: string,
    maxLife = 0.34,
    lineWidth = 3,
  ): void {
    this.rings.push({ x, y, startR, endR, color, life: maxLife, maxLife, lineWidth });
  }

  public spawnCallout(x: number, y: number, text: string, color: string, subtext?: string): void {
    this.callouts.push({
      x,
      y,
      text,
      subtext,
      color,
      life: 1.35,
      maxLife: 1.35,
    });
  }

  /**
   * Update visual effects in real unscaled time so shake and particles stay silky during hit-stop.
   */
  public update(realDt: number): void {
    // 1. Trauma decay & camera shake offset
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - this.decayRate * realDt);
      const shake = this.trauma * this.trauma;
      this.shakeTime += realDt * 38;
      this.shakeX = Math.sin(this.shakeTime * 1.7) * this.maxOffsetX * shake;
      this.shakeY = Math.sin(this.shakeTime * 2.3 + 0.8) * this.maxOffsetY * shake;
      if (this.trauma <= 0.001) {
        this.trauma = 0;
        this.shakeX = 0;
        this.shakeY = 0;
      }
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }

    // 2. Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= realDt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * realDt;
      const drag = p.shape === 'confetti' ? 0.96 : 0.92;
      const damp = Math.pow(drag, realDt * 60);
      p.vx *= damp;
      p.vy *= damp;
      p.x += p.vx * realDt;
      p.y += p.vy * realDt;
      p.rotation += p.rotSpeed * realDt;
    }

    // 3. Shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= realDt;
      if (r.life <= 0) {
        this.rings.splice(i, 1);
      }
    }

    // 4. Floating callouts
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life -= realDt;
      if (c.life <= 0) {
        this.callouts.splice(i, 1);
      } else {
        c.y -= 28 * realDt;
      }
    }
  }
}
