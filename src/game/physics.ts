import type {
  AimPreview,
  BallState,
  BoostPad,
  HoleDefinition,
  MovingGate,
  SandZone,
  SurfaceKind,
  Vec2,
  WallSegment,
} from './types';

export const BALL_RADIUS = 10;
export const CUP_RADIUS = 16;

export const MIN_LAUNCH_SPEED = 60;
export const MAX_LAUNCH_SPEED = 940;
export const MAX_BOOSTED_SPEED = 1080;

// Smooth realistic golf damping: dv/dt = -(K_VISC * v + K_ROLL)
export const TURF_K_VISC = 0.85;
export const TURF_K_ROLL = 135;

export const SAND_K_VISC = 4.2;
export const SAND_K_ROLL = 390;

export const STOP_SPEED = 9;
export const CUP_CAPTURE_SPEED = 425;

export interface GatePose {
  cx: number;
  cy: number;
  vx: number;
  vy: number;
  halfW: number;
  halfH: number;
}

export interface PhysicsEvent {
  type: 'bounce' | 'boost' | 'sand' | 'lipout' | 'sink' | 'stop';
  x: number;
  y: number;
  nx?: number;
  ny?: number;
  speed?: number;
  surface?: SurfaceKind;
  color?: string;
}

const EPS = 1e-6;

export function getGatePose(gate: MovingGate, timeSec: number, speedMult = 1): GatePose {
  const omega = gate.speed * speedMult * Math.PI * 2;
  const phase = timeSec * omega + gate.phaseOffset;
  const u = 0.5 - 0.5 * Math.cos(phase); // smooth sinusoidal ease 0..1..0
  const duDt = 0.5 * Math.sin(phase) * omega;
  const dx = gate.endX - gate.startX;
  const dy = gate.endY - gate.startY;
  return {
    cx: gate.startX + dx * u,
    cy: gate.startY + dy * u,
    vx: dx * duDt,
    vy: dy * duDt,
    halfW: gate.width * 0.5,
    halfH: gate.height * 0.5,
  };
}

export function buildStaticSegments(hole: HoleDefinition): WallSegment[] {
  const segs: WallSegment[] = [];

  const pushPoly = (pts: Vec2[], restitution: number, kind: SurfaceKind, color: string) => {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, restitution, kind, color });
    }
  };

  pushPoly(hole.outerPolygon, 0.84, 'rail', '#2ef2d5');
  for (const obs of hole.obstacles) {
    pushPoly(obs.points, obs.restitution, obs.kind, obs.strokeColor);
  }
  return segs;
}

function buildGateSegments(hole: HoleDefinition, timeSec: number, speedMult: number): WallSegment[] {
  const segs: WallSegment[] = [];
  for (const gate of hole.movingGates) {
    const pose = getGatePose(gate, timeSec, speedMult);
    const l = pose.cx - pose.halfW;
    const r = pose.cx + pose.halfW;
    const t = pose.cy - pose.halfH;
    const b = pose.cy + pose.halfH;
    const color = '#fb3778';
    segs.push(
      { ax: l, ay: t, bx: r, by: t, restitution: gate.restitution, kind: 'gate', color },
      { ax: r, ay: t, bx: r, by: b, restitution: gate.restitution, kind: 'gate', color },
      { ax: r, ay: b, bx: l, by: b, restitution: gate.restitution, kind: 'gate', color },
      { ax: l, ay: b, bx: l, by: t, restitution: gate.restitution, kind: 'gate', color },
    );
  }
  return segs;
}

interface SweepHit {
  t: number; // [0..1]
  nx: number;
  ny: number;
  restitution: number;
  surface: SurfaceKind;
  color: string;
}

/**
 * Exact continuous ray-vs-circle sweep for moving circle of radius `radius`
 * starting at (px, py) with displacement (dx, dy) hitting stationary circle at (cx, cy) with combined radius R.
 */
function sweepPointVsCircle(
  px: number,
  py: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  combinedR: number,
): { t: number; nx: number; ny: number } | null {
  const fx = px - cx;
  const fy = py - cy;
  const a = dx * dx + dy * dy;
  if (a < EPS) return null;

  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - combinedR * combinedR;

  // Already inside or touching while moving inward
  if (c <= 0) {
    const dist = Math.hypot(fx, fy);
    if (dist < EPS) return null;
    const nx = fx / dist;
    const ny = fy / dist;
    if (dx * nx + dy * ny < 0) {
      return { t: 0, nx, ny };
    }
    return null;
  }

  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0 || t > 1) return null;

  const hx = px + dx * t - cx;
  const hy = py + dy * t - cy;
  const len = Math.hypot(hx, hy) || 1;
  return { t, nx: hx / len, ny: hy / len };
}

/**
 * Continuous swept circle-vs-line-segment (capsule) test.
 * Tests both parallel offset faces of the segment AND both rounded endpoints.
 */
function sweepCircleVsSegment(
  px: number,
  py: number,
  dx: number,
  dy: number,
  radius: number,
  seg: WallSegment,
): SweepHit | null {
  const sx = seg.bx - seg.ax;
  const sy = seg.by - seg.ay;
  const segLen = Math.hypot(sx, sy);
  if (segLen < EPS) return null;

  const ux = sx / segLen;
  const uy = sy / segLen;
  // Unit normal perpendicular to segment
  let nx = -uy;
  let ny = ux;

  // Orient normal toward start point side
  const relStartX = px - seg.ax;
  const relStartY = py - seg.ay;
  let signedDist = relStartX * nx + relStartY * ny;
  if (signedDist < 0) {
    nx = -nx;
    ny = -ny;
    signedDist = -signedDist;
  }

  let best: SweepHit | null = null;
  const velDotN = dx * nx + dy * ny;

  // 1. Test infinite slab offset by +radius along normal
  if (velDotN < -EPS) {
    let t: number | null = null;
    if (signedDist >= radius) {
      t = (radius - signedDist) / velDotN;
    } else if (signedDist >= 0) {
      t = 0;
    }
    if (t !== null && t >= 0 && t <= 1) {
      const hx = px + dx * t;
      const hy = py + dy * t;
      const proj = (hx - seg.ax) * ux + (hy - seg.ay) * uy;
      if (proj >= 0 && proj <= segLen) {
        best = {
          t,
          nx,
          ny,
          restitution: seg.restitution,
          surface: seg.kind,
          color: seg.color ?? '#2ef2d5',
        };
      }
    }
  }

  // 2. Test both rounded segment endpoints
  const endA = sweepPointVsCircle(px, py, dx, dy, seg.ax, seg.ay, radius);
  if (endA && (!best || endA.t < best.t)) {
    best = {
      t: endA.t,
      nx: endA.nx,
      ny: endA.ny,
      restitution: seg.restitution,
      surface: seg.kind,
      color: seg.color ?? '#2ef2d5',
    };
  }

  const endB = sweepPointVsCircle(px, py, dx, dy, seg.bx, seg.by, radius);
  if (endB && (!best || endB.t < best.t)) {
    best = {
      t: endB.t,
      nx: endB.nx,
      ny: endB.ny,
      restitution: seg.restitution,
      surface: seg.kind,
      color: seg.color ?? '#2ef2d5',
    };
  }

  return best;
}

function findEarliestSweepHit(
  px: number,
  py: number,
  dx: number,
  dy: number,
  radius: number,
  segments: WallSegment[],
  hole: HoleDefinition,
): SweepHit | null {
  let best: SweepHit | null = null;

  for (let i = 0; i < segments.length; i++) {
    const hit = sweepCircleVsSegment(px, py, dx, dy, radius, segments[i]);
    if (hit && (!best || hit.t < best.t)) {
      best = hit;
    }
  }

  for (let i = 0; i < hole.bumpers.length; i++) {
    const b = hole.bumpers[i];
    const hit = sweepPointVsCircle(px, py, dx, dy, b.x, b.y, radius + b.radius);
    if (hit && (!best || hit.t < best.t)) {
      best = {
        t: hit.t,
        nx: hit.nx,
        ny: hit.ny,
        restitution: b.restitution,
        surface: 'bumper',
        color: b.color,
      };
    }
  }

  return best;
}

function closestPointOnSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): Vec2 {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < EPS) return { x: ax, y: ay };
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  return { x: ax + abx * t, y: ay + aby * t };
}

function isPointInSand(px: number, py: number, sand: SandZone): boolean {
  const dx = px - sand.x;
  const dy = py - sand.y;
  const rot = -(sand.rotation ?? 0);
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return (lx * lx) / (sand.rx * sand.rx) + (ly * ly) / (sand.ry * sand.ry) <= 1;
}

function findActiveBoostPad(px: number, py: number, pads: BoostPad[]): BoostPad | null {
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i];
    if (px >= pad.x && px <= pad.x + pad.width && py >= pad.y && py <= pad.y + pad.height) {
      return pad;
    }
  }
  return null;
}

/**
 * Resolve any overlap caused by moving gates sweeping into a slow/resting ball
 * or tight corner contacts.
 */
function resolveGatePenetration(
  ball: BallState,
  hole: HoleDefinition,
  timeSec: number,
  speedMult: number,
  events: PhysicsEvent[],
): void {
  for (const gate of hole.movingGates) {
    const pose = getGatePose(gate, timeSec, speedMult);
    const l = pose.cx - pose.halfW;
    const r = pose.cx + pose.halfW;
    const t = pose.cy - pose.halfH;
    const b = pose.cy + pose.halfH;

    const closestX = Math.max(l, Math.min(r, ball.x));
    const closestY = Math.max(t, Math.min(b, ball.y));
    const dx = ball.x - closestX;
    const dy = ball.y - closestY;
    const distSq = dx * dx + dy * dy;

    if (distSq < BALL_RADIUS * BALL_RADIUS) {
      let nx = 0;
      let ny = 0;
      let pen = 0;

      if (distSq > EPS) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        ny = dy / dist;
        pen = BALL_RADIUS - dist;
      } else {
        // Ball center is inside the gate AABB -> push out via shortest face
        const dLeft = Math.abs(ball.x - l);
        const dRight = Math.abs(r - ball.x);
        const dTop = Math.abs(ball.y - t);
        const dBottom = Math.abs(b - ball.y);
        const minD = Math.min(dLeft, dRight, dTop, dBottom);
        if (minD === dLeft) {
          nx = -1;
          pen = dLeft + BALL_RADIUS;
        } else if (minD === dRight) {
          nx = 1;
          pen = dRight + BALL_RADIUS;
        } else if (minD === dTop) {
          ny = -1;
          pen = dTop + BALL_RADIUS;
        } else {
          ny = 1;
          pen = dBottom + BALL_RADIUS;
        }
      }

      ball.x += nx * (pen + 0.35);
      ball.y += ny * (pen + 0.35);

      // Reflect relative velocity against moving gate
      const relVx = ball.vx - pose.vx;
      const relVy = ball.vy - pose.vy;
      const relDot = relVx * nx + relVy * ny;
      if (relDot < 0) {
        const impulse = -(1 + gate.restitution) * relDot;
        ball.vx += nx * impulse;
        ball.vy += ny * impulse;
        const speed = Math.hypot(ball.vx, ball.vy);
        if (speed > MAX_BOOSTED_SPEED) {
          const s = MAX_BOOSTED_SPEED / speed;
          ball.vx *= s;
          ball.vy *= s;
        }
        ball.moving = true;
        events.push({
          type: 'bounce',
          x: ball.x - nx * BALL_RADIUS,
          y: ball.y - ny * BALL_RADIUS,
          nx,
          ny,
          speed: Math.abs(relDot),
          surface: 'gate',
          color: '#fb3778',
        });
      }
    }
  }
}

function depenetrateStatic(ball: BallState, staticSegs: WallSegment[], hole: HoleDefinition): void {
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < staticSegs.length; i++) {
      const seg = staticSegs[i];
      const cp = closestPointOnSegment(ball.x, ball.y, seg.ax, seg.ay, seg.bx, seg.by);
      const dx = ball.x - cp.x;
      const dy = ball.y - cp.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < BALL_RADIUS * BALL_RADIUS && distSq > EPS) {
        const dist = Math.sqrt(distSq);
        const pen = BALL_RADIUS - dist;
        ball.x += (dx / dist) * (pen + 0.05);
        ball.y += (dy / dist) * (pen + 0.05);
      }
    }

    for (let i = 0; i < hole.bumpers.length; i++) {
      const b = hole.bumpers[i];
      const minR = BALL_RADIUS + b.radius;
      const dx = ball.x - b.x;
      const dy = ball.y - b.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < minR * minR && distSq > EPS) {
        const dist = Math.sqrt(distSq);
        const pen = minR - dist;
        ball.x += (dx / dist) * (pen + 0.05);
        ball.y += (dy / dist) * (pen + 0.05);
      }
    }
  }
}

/**
 * Step golf ball physics forward by `dt` seconds with adaptive sub-stepping and swept collision.
 * Guarantees zero wall tunneling even at full boost velocity.
 */
export function stepBallPhysics(
  ball: BallState,
  hole: HoleDefinition,
  staticSegs: WallSegment[],
  dt: number,
  simTimeSec: number,
  gateSpeedMult: number,
): PhysicsEvent[] {
  const events: PhysicsEvent[] = [];

  if (ball.sinking) {
    ball.sinkProgress = Math.min(1, ball.sinkProgress + dt / 0.36);
    const ease = 1 - Math.pow(1 - ball.sinkProgress, 3);
    ball.x = ball.sinkStartX + (hole.cup.x - ball.sinkStartX) * ease;
    ball.y = ball.sinkStartY + (hole.cup.y - ball.sinkStartY) * ease;
    return events;
  }

  // Even if resting, check whether a moving gate sweeps into the ball
  if (!ball.moving) {
    if (hole.movingGates.length > 0) {
      resolveGatePenetration(ball, hole, simTimeSec, gateSpeedMult, events);
    }
    return events;
  }

  const speed0 = Math.hypot(ball.vx, ball.vy);
  const maxStepDist = BALL_RADIUS * 0.28; // <= 2.8 units per sub-step
  const subSteps = Math.max(2, Math.min(24, Math.ceil((speed0 * dt) / maxStepDist)));
  const subDt = dt / subSteps;

  let lipOutCooldown = 0;

  for (let step = 0; step < subSteps; step++) {
    const stepTime = simTimeSec + step * subDt;
    const gateSegs = hole.movingGates.length > 0 ? buildGateSegments(hole, stepTime, gateSpeedMult) : [];
    const allSegs = gateSegs.length > 0 ? staticSegs.concat(gateSegs) : staticSegs;

    // 1. Surface hazards & boosts
    let inSandNow = false;
    for (let i = 0; i < hole.sandZones.length; i++) {
      if (isPointInSand(ball.x, ball.y, hole.sandZones[i])) {
        inSandNow = true;
        break;
      }
    }
    if (inSandNow && !ball.inSand && Math.hypot(ball.vx, ball.vy) > 45) {
      events.push({ type: 'sand', x: ball.x, y: ball.y });
    }
    ball.inSand = inSandNow;

    const boostPad = findActiveBoostPad(ball.x, ball.y, hole.boostPads);
    if (boostPad) {
      if (!ball.onBoost) {
        events.push({ type: 'boost', x: ball.x, y: ball.y });
      }
      ball.onBoost = true;
      ball.vx += boostPad.dx * boostPad.accel * subDt;
      ball.vy += boostPad.dy * boostPad.accel * subDt;
      const spd = Math.hypot(ball.vx, ball.vy);
      if (spd > MAX_BOOSTED_SPEED) {
        const s = MAX_BOOSTED_SPEED / spd;
        ball.vx *= s;
        ball.vy *= s;
      }
    } else {
      ball.onBoost = false;
    }

    // 2. Swept continuous motion with up to 4 bounces per sub-step
    let remainingDt = subDt;
    for (let iter = 0; iter < 4 && remainingDt > 1e-6; iter++) {
      const dx = ball.vx * remainingDt;
      const dy = ball.vy * remainingDt;
      if (dx * dx + dy * dy < 1e-10) break;

      const hit = findEarliestSweepHit(ball.x, ball.y, dx, dy, BALL_RADIUS, allSegs, hole);
      if (!hit) {
        ball.x += dx;
        ball.y += dy;
        break;
      }

      // Advance to contact point with tiny separation bias
      const moveT = Math.max(0, hit.t - 0.001);
      ball.x += dx * moveT + hit.nx * 0.08;
      ball.y += dy * moveT + hit.ny * 0.08;

      const vn = ball.vx * hit.nx + ball.vy * hit.ny;
      if (vn < 0) {
        const impactSpeed = -vn;
        ball.vx -= (1 + hit.restitution) * vn * hit.nx;
        ball.vy -= (1 + hit.restitution) * vn * hit.ny;

        // Cap energized bumper speeds cleanly
        const postSpd = Math.hypot(ball.vx, ball.vy);
        if (postSpd > MAX_BOOSTED_SPEED) {
          const s = MAX_BOOSTED_SPEED / postSpd;
          ball.vx *= s;
          ball.vy *= s;
        }

        if (impactSpeed > 18) {
          events.push({
            type: 'bounce',
            x: ball.x - hit.nx * BALL_RADIUS,
            y: ball.y - hit.ny * BALL_RADIUS,
            nx: hit.nx,
            ny: hit.ny,
            speed: impactSpeed,
            surface: hit.surface,
            color: hit.color,
          });
        }
      }

      remainingDt *= 1 - hit.t;
    }

    // Safety depenetration against moving gates and static walls
    if (hole.movingGates.length > 0) {
      resolveGatePenetration(ball, hole, stepTime, gateSpeedMult, events);
    }
    depenetrateStatic(ball, staticSegs, hole);

    // 3. Cup gravity & capture check
    const cupDx = hole.cup.x - ball.x;
    const cupDy = hole.cup.y - ball.y;
    const cupDist = Math.hypot(cupDx, cupDy);
    const curSpeed = Math.hypot(ball.vx, ball.vy);

    if (cupDist < CUP_RADIUS * 1.2 && curSpeed < 520) {
      // Subtle recessed lip pull toward cup center
      const pullStrength = (1 - cupDist / (CUP_RADIUS * 1.2)) * 560;
      if (cupDist > 0.5) {
        ball.vx += (cupDx / cupDist) * pullStrength * subDt;
        ball.vy += (cupDy / cupDist) * pullStrength * subDt;
      }
    }

    if (cupDist <= CUP_RADIUS * 0.92) {
      if (curSpeed <= CUP_CAPTURE_SPEED) {
        ball.sinking = true;
        ball.moving = false;
        ball.vx = 0;
        ball.vy = 0;
        ball.sinkProgress = 0;
        ball.sinkStartX = ball.x;
        ball.sinkStartY = ball.y;
        events.push({ type: 'sink', x: hole.cup.x, y: hole.cup.y, speed: curSpeed });
        return events;
      } else if (cupDist <= CUP_RADIUS * 0.6 && lipOutCooldown <= 0) {
        // Too fast: realistic lip-out deflection + slight slow-down
        lipOutCooldown = 0.14;
        ball.vx *= 0.8;
        ball.vy *= 0.8;
        const perpX = -ball.vy * 0.14;
        const perpY = ball.vx * 0.14;
        ball.vx += perpX;
        ball.vy += perpY;
        events.push({ type: 'lipout', x: hole.cup.x, y: hole.cup.y, speed: curSpeed });
      }
    }
    if (lipOutCooldown > 0) lipOutCooldown -= subDt;

    // 4. Rolling resistance damping (smooth natural deceleration to crisp stop)
    const kVisc = inSandNow ? SAND_K_VISC : TURF_K_VISC;
    const kRoll = inSandNow ? SAND_K_ROLL : TURF_K_ROLL;
    const spd = Math.hypot(ball.vx, ball.vy);
    if (spd > EPS) {
      // Exact exponential + linear roll decay per sub-step
      const decel = (kVisc * spd + kRoll) * subDt;
      const newSpd = Math.max(0, spd - decel);
      if (newSpd < STOP_SPEED && !boostPad) {
        ball.vx = 0;
        ball.vy = 0;
        ball.moving = false;
        events.push({ type: 'stop', x: ball.x, y: ball.y });
        return events;
      }
      const scale = newSpd / spd;
      ball.vx *= scale;
      ball.vy *= scale;
    } else if (!boostPad) {
      ball.vx = 0;
      ball.vy = 0;
      ball.moving = false;
      events.push({ type: 'stop', x: ball.x, y: ball.y });
      return events;
    }
  }

  return events;
}

/**
 * Exact stopping distance on flat emerald turf for initial speed `v0`.
 */
export function turfStoppingDistance(v0: number): number {
  const k = TURF_K_VISC;
  const c = TURF_K_ROLL;
  return v0 / k - (c / (k * k)) * Math.log(1 + (k * v0) / c);
}

/**
 * Solve launch speed `v0` required to roll `targetDistance` on emerald turf
 * (with optional desired arrival speed at the cup for crisp capture).
 */
export function solveLaunchSpeedForDistance(distance: number, arrivalSpeed = 110): number {
  const extraDist = arrivalSpeed > 0 ? turfStoppingDistance(arrivalSpeed) : 0;
  const desiredTotalDist = Math.max(20, distance + extraDist);

  let lo = MIN_LAUNCH_SPEED;
  let hi = MAX_LAUNCH_SPEED;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) * 0.5;
    if (turfStoppingDistance(mid) < desiredTotalDist) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) * 0.5;
}

export function powerToSpeed(power: number): number {
  const clamped = Math.max(0, Math.min(1, power));
  return MIN_LAUNCH_SPEED + clamped * (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED);
}

export function speedToPower(speed: number): number {
  return Math.max(0, Math.min(1, (speed - MIN_LAUNCH_SPEED) / (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED)));
}

/**
 * Raycast exact swept circle trajectory with first bumper wall bounce preview!
 */
export function computeAimPreview(
  ball: BallState,
  angle: number,
  power: number,
  hole: HoleDefinition,
  staticSegs: WallSegment[],
  simTimeSec: number,
  gateSpeedMult: number,
): AimPreview {
  if (power <= 0.02) {
    return { active: false, angle, power: 0, points: [], bouncePoint: null, bounceNormal: null };
  }

  const gateSegs = hole.movingGates.length > 0 ? buildGateSegments(hole, simTimeSec, gateSpeedMult) : [];
  const allSegs = gateSegs.length > 0 ? staticSegs.concat(gateSegs) : staticSegs;

  // Preview length scales nicely with power (85..340 logical units)
  const totalPreviewLen = 75 + power * 275;
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);

  const start: Vec2 = { x: ball.x, y: ball.y };
  const hit = findEarliestSweepHit(
    start.x,
    start.y,
    dirX * totalPreviewLen,
    dirY * totalPreviewLen,
    BALL_RADIUS,
    allSegs,
    hole,
  );

  if (!hit) {
    return {
      active: true,
      angle,
      power,
      points: [start, { x: start.x + dirX * totalPreviewLen, y: start.y + dirY * totalPreviewLen }],
      bouncePoint: null,
      bounceNormal: null,
    };
  }

  const impactPt: Vec2 = {
    x: start.x + dirX * totalPreviewLen * hit.t,
    y: start.y + dirY * totalPreviewLen * hit.t,
  };

  // Compute reflected post-bounce preview segment
  const dot = dirX * hit.nx + dirY * hit.ny;
  const refX = dirX - 2 * dot * hit.nx;
  const refY = dirY - 2 * dot * hit.ny;
  const refLen = Math.max(76, Math.min(185, totalPreviewLen * (1 - hit.t) * 0.94));

  const bounceStartX = impactPt.x + hit.nx * 0.4;
  const bounceStartY = impactPt.y + hit.ny * 0.4;

  const hit2 = findEarliestSweepHit(
    bounceStartX,
    bounceStartY,
    refX * refLen,
    refY * refLen,
    BALL_RADIUS,
    allSegs,
    hole,
  );

  const end2: Vec2 = hit2
    ? { x: bounceStartX + refX * refLen * hit2.t, y: bounceStartY + refY * refLen * hit2.t }
    : { x: bounceStartX + refX * refLen, y: bounceStartY + refY * refLen };

  return {
    active: true,
    angle,
    power,
    points: [start, impactPt, end2],
    bouncePoint: impactPt,
    bounceNormal: { x: hit.nx, y: hit.ny },
  };
}
