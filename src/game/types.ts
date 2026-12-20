export interface Vec2 {
  x: number;
  y: number;
}

export type SurfaceKind = 'rail' | 'bumper' | 'gate';

export interface WallSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  restitution: number;
  kind: SurfaceKind;
  color?: string;
}

export interface RoundBumper {
  x: number;
  y: number;
  radius: number;
  restitution: number;
  color: string;
}

export interface PolygonObstacle {
  points: Vec2[];
  restitution: number;
  kind: 'rail' | 'bumper';
  fillColor: string;
  strokeColor: string;
}

export interface BoostPad {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Unit direction vector */
  dx: number;
  dy: number;
  accel: number;
}

export interface SandZone {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rotation?: number;
}

export interface MovingGate {
  /** Center position at phase = 0 */
  startX: number;
  startY: number;
  /** Center position at phase = 1 */
  endX: number;
  endY: number;
  width: number;
  height: number;
  /** Cycles per second */
  speed: number;
  /** Initial phase offset in radians */
  phaseOffset: number;
  restitution: number;
}

export interface HoleDefinition {
  id: number;
  name: string;
  subtitle: string;
  par: number;
  /** Closed polygon defining the playable green surface & outer neon rail boundary */
  outerPolygon: Vec2[];
  tee: Vec2;
  cup: Vec2;
  /** Interior wall blocks / diamond islands / deflectors */
  obstacles: PolygonObstacle[];
  /** Circular glowing bumpers */
  bumpers: RoundBumper[];
  /** Directional chevron boost pads */
  boostPads: BoostPad[];
  /** Amber plasma sand slow hazards */
  sandZones: SandZone[];
  /** Rhythmic sliding neon laser gates */
  movingGates: MovingGate[];
  /** Decorative subtle floor chevron hints (non-colliding) */
  guideChevrons?: { x: number; y: number; angle: number }[];
  /** Optional first-shot ideal target point for suggestedDrag when direct line is banked/obstructed */
  openingAimTarget?: Vec2;
  /** Optional desired travel distance for opening suggestedDrag (used for banked shots) */
  openingAimDistance?: number;
}

export interface BallState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  moving: boolean;
  sinking: boolean;
  sinkProgress: number;
  sinkStartX: number;
  sinkStartY: number;
  inSand: boolean;
  onBoost: boolean;
  scaleX: number;
  scaleY: number;
  stretchAngle: number;
  trail: { x: number; y: number; boosted: boolean }[];
}

export interface AimPreview {
  active: boolean;
  angle: number;
  power: number;
  points: Vec2[];
  bouncePoint: Vec2 | null;
  bounceNormal: Vec2 | null;
}

export type GamePhase = 'title' | 'playing' | 'paused' | 'hole_clear' | 'tour_clear';
export type LayoutMode = 'landscape' | 'portrait';

export interface ScoreAward {
  label: string;
  points: number;
  tier: 'ace' | 'eagle' | 'birdie' | 'par' | 'other';
  color: string;
}

export interface GameDebugSnapshot {
  phase: GamePhase;
  score: number;
  bestScore: number;
  hole: number;
  totalHoles: number;
  tour: number;
  par: number;
  strokes: number;
  totalStrokes: number;
  ballMoving: boolean;
  ballClientPos: Vec2;
  holeClientPos: Vec2;
  suggestedDrag: {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  };
  pausedByHost: boolean;
  layoutMode: LayoutMode;
}
