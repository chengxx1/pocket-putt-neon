import './style.css';

import { sound } from './audio/sound';
import { COURSES } from './game/courses';
import { JuiceSystem } from './game/juice';
import {
  buildStaticSegments,
  computeAimPreview,
  powerToSpeed,
  solveLaunchSpeedForDistance,
  speedToPower,
  stepBallPhysics,
} from './game/physics';
import { DragVisualState, NeonGolfRenderer } from './game/renderer';
import type {
  AimPreview,
  BallState,
  GameDebugSnapshot,
  GamePhase,
  HoleDefinition,
  ScoreAward,
  WallSegment,
} from './game/types';
import { parseSavePayload, SavePayload, ytSdk } from './sdk/ytgame';

declare global {
  interface Window {
    __gameDebug?: () => GameDebugSnapshot;
  }
}

const TOTAL_HOLES = COURSES.length;
const COURSE_TOTAL_PAR = COURSES.reduce((acc, h) => acc + h.par, 0);
const DRAG_DEADZONE_PX = 8;

function evaluateHoleScore(strokes: number, par: number, hitMaxLimit: boolean): ScoreAward {
  if (hitMaxLimit) {
    return { label: 'MAX STROKES', points: 50, tier: 'other', color: '#94a3b8' };
  }
  if (strokes === 1) {
    return { label: 'HOLE IN ONE!', points: 500, tier: 'ace', color: '#fbbf24' };
  }
  const diff = strokes - par;
  if (diff <= -2) {
    return { label: 'EAGLE!', points: 400, tier: 'eagle', color: '#2ef2d5' };
  }
  if (diff === -1) {
    return { label: 'BIRDIE!', points: 300, tier: 'birdie', color: '#86efac' };
  }
  if (diff === 0) {
    return { label: 'PAR', points: 200, tier: 'par', color: '#e2e8f0' };
  }
  if (diff === 1) {
    return { label: 'BOGEY', points: 100, tier: 'other', color: '#cbd5e1' };
  }
  return { label: 'DOUBLE+', points: 50, tier: 'other', color: '#94a3b8' };
}

class PocketPuttGame {
  private appEl: HTMLElement;
  private canvas: HTMLCanvasElement;
  private renderer: NeonGolfRenderer;
  private juice = new JuiceSystem();

  // HUD & Modal elements
  private elTourBadge: HTMLElement;
  private elHole: HTMLElement;
  private elStrokes: HTMLElement;
  private elScore: HTMLElement;
  private elBest: HTMLElement;
  private elAudioStatus: HTMLElement;
  private btnBgm: HTMLButtonElement;
  private btnPause: HTMLButtonElement;

  private elSideHoleNum: HTMLElement;
  private elSideHoleName: HTMLElement;
  private elSideHoleSub: HTMLElement;
  private elSidePar: HTMLElement;
  private elSideMaxStrokes: HTMLElement;
  private elSideTourLabel: HTMLElement;
  private elScorecardGrid: HTMLElement;
  private elSideTotalStrokes: HTMLElement;
  private elSideCoursePar: HTMLElement;

  private elPortraitDots: HTMLElement;
  private elPortraitHoleLabel: HTMLElement;
  private elHoleBanner: HTMLElement;

  private overlayTitle: HTMLElement;
  private elTitleBest: HTMLElement;
  private btnPlay: HTMLButtonElement;

  private overlayPause: HTMLElement;
  private elPauseKicker: HTMLElement;
  private elPauseTitle: HTMLElement;
  private elPauseSubtext: HTMLElement;
  private elPauseActions: HTMLElement;
  private btnResume: HTMLButtonElement;
  private btnReplay: HTMLButtonElement;

  private overlayTour: HTMLElement;
  private elTourClearTitle: HTMLElement;
  private elTourFinalScore: HTMLElement;
  private elTourFinalStrokes: HTMLElement;
  private elTourFinalBest: HTMLElement;
  private elTourNextNote: HTMLElement;
  private btnNextTour: HTMLButtonElement;

  // Game state
  private phase: GamePhase = 'title';
  private phaseBeforePause: GamePhase = 'playing';
  private pausedByHost = false;
  private pausedByUser = false;

  private saveData: SavePayload = {
    bestScore: 0,
    bestTour: 1,
    highestHole: 1,
    holesInOne: 0,
    gamesPlayed: 0,
  };

  private score = 0;
  private bestScore = 0;
  private tour = 1;
  private holeIndex = 0;
  private strokes = 0;
  private totalStrokes = 0;
  private tourHoleStrokes: (number | null)[] = new Array(TOTAL_HOLES).fill(null);

  private currentHole: HoleDefinition = COURSES[0];
  private staticSegs: WallSegment[] = [];
  private ball: BallState;

  // Timing
  private simTimeSec = 0;
  private lastFrameMs = 0;
  private transitionTimerSec = 0;
  private pendingTransition: 'none' | 'next_hole' | 'tour_clear' | 'next_tour' = 'none';
  private bannerHideAtMs = 0;

  // Input state (Slingshot pointer + Keyboard fallback)
  private activePointerId: number | null = null;
  private dragVisual: DragVisualState = {
    active: false,
    startClientX: 0,
    startClientY: 0,
    curClientX: 0,
    curClientY: 0,
    power: 0,
  };

  private kbAimActive = false;
  private kbAngle = -Math.PI / 2;
  private kbPower = 0.56;
  private keysHeld = new Set<string>();

  private currentAim: AimPreview = {
    active: false,
    angle: -Math.PI / 2,
    power: 0,
    points: [],
    bouncePoint: null,
    bounceNormal: null,
  };

  constructor() {
    this.appEl = this.mustGet('app');
    this.canvas = this.mustGet('game-canvas') as HTMLCanvasElement;

    this.elTourBadge = this.mustGet('hud-tour-badge');
    this.elHole = this.mustGet('hud-hole');
    this.elStrokes = this.mustGet('hud-strokes');
    this.elScore = this.mustGet('hud-score');
    this.elBest = this.mustGet('hud-best');
    this.elAudioStatus = this.mustGet('hud-audio-status');
    this.btnBgm = this.mustGet('btn-bgm') as HTMLButtonElement;
    this.btnPause = this.mustGet('btn-pause') as HTMLButtonElement;

    this.elSideHoleNum = this.mustGet('side-hole-num');
    this.elSideHoleName = this.mustGet('side-hole-name');
    this.elSideHoleSub = this.mustGet('side-hole-sub');
    this.elSidePar = this.mustGet('side-par');
    this.elSideMaxStrokes = this.mustGet('side-max-strokes');
    this.elSideTourLabel = this.mustGet('side-tour-label');
    this.elScorecardGrid = this.mustGet('scorecard-grid');
    this.elSideTotalStrokes = this.mustGet('side-total-strokes');
    this.elSideCoursePar = this.mustGet('side-course-par');

    this.elPortraitDots = this.mustGet('portrait-hole-dots');
    this.elPortraitHoleLabel = this.mustGet('portrait-hole-label');
    this.elHoleBanner = this.mustGet('hole-banner');

    this.overlayTitle = this.mustGet('overlay-title');
    this.elTitleBest = this.mustGet('title-best-value');
    this.btnPlay = this.mustGet('btn-play') as HTMLButtonElement;

    this.overlayPause = this.mustGet('overlay-pause');
    this.elPauseKicker = this.mustGet('pause-kicker');
    this.elPauseTitle = this.mustGet('pause-title');
    this.elPauseSubtext = this.mustGet('pause-subtext');
    this.elPauseActions = this.mustGet('pause-actions');
    this.btnResume = this.mustGet('btn-resume') as HTMLButtonElement;
    this.btnReplay = this.mustGet('btn-replay') as HTMLButtonElement;

    this.overlayTour = this.mustGet('overlay-tour');
    this.elTourClearTitle = this.mustGet('tour-clear-title');
    this.elTourFinalScore = this.mustGet('tour-final-score');
    this.elTourFinalStrokes = this.mustGet('tour-final-strokes');
    this.elTourFinalBest = this.mustGet('tour-final-best');
    this.elTourNextNote = this.mustGet('tour-next-note');
    this.btnNextTour = this.mustGet('btn-next-tour') as HTMLButtonElement;

    this.renderer = new NeonGolfRenderer(this.canvas);
    this.ball = this.createBallAt(COURSES[0].tee.x, COURSES[0].tee.y);
    this.elSideCoursePar.textContent = String(COURSE_TOTAL_PAR);
  }

  private mustGet(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing required element #${id}`);
    return el;
  }

  private createBallAt(x: number, y: number): BallState {
    return {
      x,
      y,
      vx: 0,
      vy: 0,
      moving: false,
      sinking: false,
      sinkProgress: 0,
      sinkStartX: x,
      sinkStartY: y,
      inSand: false,
      onBoost: false,
      scaleX: 1,
      scaleY: 1,
      stretchAngle: 0,
      trail: [],
    };
  }

  public async boot(): Promise<void> {
    // 1. Read YouTube Playables initial audio state & wire SDK listeners
    const initialAudioEnabled = ytSdk.isAudioEnabled();
    sound.setHostAudioEnabled(initialAudioEnabled);
    this.syncAudioUI();

    ytSdk.onAudioEnabledChange((enabled) => {
      sound.setHostAudioEnabled(enabled);
      this.syncAudioUI();
    });

    // Strict YouTube Playables pause/resume (NEVER use visibilitychange!)
    ytSdk.onPause(() => {
      this.handleHostPause();
    });

    ytSdk.onResume(() => {
      this.handleHostResume();
    });

    // 2. Load Hole 1 backdrop & render FIRST FRAME before calling firstFrameReady()
    this.loadHole(0);
    this.handleResize();
    this.syncAllHUD();
    this.renderFrame();
    ytSdk.firstFrameReady();

    // 3. Await cloud/local saveData strictly before saving or calling gameReady()
    const raw = await ytSdk.loadData();
    this.saveData = parseSavePayload(raw);
    this.bestScore = this.saveData.bestScore;
    this.syncAllHUD();

    // 4. Bind UI, pointer, keyboard & debug contract, then signal gameReady()
    this.bindEvents();
    this.installDebugHandle();
    this.lastFrameMs = performance.now();
    requestAnimationFrame((ts) => this.loop(ts));

    ytSdk.gameReady();
  }

  private get gateSpeedMult(): number {
    return Math.min(1.65, 1 + (this.tour - 1) * 0.12);
  }

  private get isPaused(): boolean {
    return this.pausedByHost || this.pausedByUser;
  }

  private get canPlayerAimOrPutt(): boolean {
    return (
      this.phase === 'playing' &&
      !this.isPaused &&
      !this.ball.moving &&
      !this.ball.sinking &&
      this.pendingTransition === 'none'
    );
  }

  private loadHole(index: number): void {
    this.holeIndex = Math.max(0, Math.min(TOTAL_HOLES - 1, index));
    this.currentHole = COURSES[this.holeIndex];
    this.staticSegs = buildStaticSegments(this.currentHole);
    this.strokes = 0;
    this.ball = this.createBallAt(this.currentHole.tee.x, this.currentHole.tee.y);
    this.cancelDrag();
    this.kbAimActive = false;

    // Pre-orient keyboard aim toward ideal opening target or cup
    const target = this.currentHole.openingAimTarget ?? this.currentHole.cup;
    this.kbAngle = Math.atan2(target.y - this.ball.y, target.x - this.ball.x);
    const dist =
      this.currentHole.openingAimDistance ??
      Math.hypot(target.x - this.ball.x, target.y - this.ball.y);
    this.kbPower = Math.max(0.2, Math.min(0.92, speedToPower(solveLaunchSpeedForDistance(dist, 110))));

    this.currentAim = {
      active: false,
      angle: this.kbAngle,
      power: 0,
      points: [],
      bouncePoint: null,
      bounceNormal: null,
    };
  }

  private startNewGame(): void {
    if (this.pausedByHost) return;
    sound.unlock();
    sound.playUiClick();

    this.score = 0;
    this.tour = 1;
    this.totalStrokes = 0;
    this.tourHoleStrokes = new Array(TOTAL_HOLES).fill(null);
    this.pendingTransition = 'none';
    this.transitionTimerSec = 0;
    this.juice.reset();

    this.saveData.gamesPlayed += 1;
    this.persistProgress();

    this.pausedByUser = false;
    this.phase = 'playing';
    this.loadHole(0);

    this.overlayTitle.classList.remove('is-open');
    this.overlayPause.classList.remove('is-open');
    this.overlayTour.classList.remove('is-open');
    this.syncAllHUD();
    this.showBanner(`HOLE 1 · ${this.currentHole.name.toUpperCase()}`, false, 1500);
  }

  public restartGame(): void {
    // Strictly guarded against running while host-paused
    if (this.pausedByHost) return;
    this.startNewGame();
  }

  private startNextTour(): void {
    if (this.pausedByHost) return;
    sound.unlock();
    sound.playUiClick();

    this.tour += 1;
    this.totalStrokes = 0;
    this.tourHoleStrokes = new Array(TOTAL_HOLES).fill(null);
    this.pendingTransition = 'none';
    this.transitionTimerSec = 0;

    if (this.tour > this.saveData.bestTour) {
      this.saveData.bestTour = this.tour;
      this.persistProgress();
    }

    this.phase = 'playing';
    this.loadHole(0);
    this.overlayTour.classList.remove('is-open');
    this.syncAllHUD();
    this.showBanner(`TOUR ${this.tour} · HOLE 1`, true, 1700);
  }

  private pauseByUser(): void {
    if (this.pausedByHost || this.phase === 'title') return;
    if (this.pausedByUser) return;
    sound.playUiClick();
    this.cancelDrag();
    this.keysHeld.clear();
    this.phaseBeforePause = this.phase;
    this.pausedByUser = true;
    this.phase = 'paused';
    sound.setPaused(true);
    this.syncPauseOverlay();
  }

  private resumeFromUserPause(): void {
    if (this.pausedByHost) return;
    if (!this.pausedByUser) return;
    sound.unlock();
    sound.playUiClick();
    this.pausedByUser = false;
    this.phase = this.phaseBeforePause;
    sound.setPaused(false);
    this.syncPauseOverlay();
  }

  private handleHostPause(): void {
    this.cancelDrag();
    this.keysHeld.clear();
    if (!this.pausedByHost && !this.pausedByUser) {
      this.phaseBeforePause = this.phase;
    }
    this.pausedByHost = true;
    this.phase = 'paused';
    sound.setPaused(true);
    this.persistProgress();
    this.syncPauseOverlay();
  }

  private handleHostResume(): void {
    if (!this.pausedByHost) return;
    this.pausedByHost = false;
    if (!this.pausedByUser) {
      this.phase = this.phaseBeforePause;
      sound.setPaused(false);
    }
    this.syncPauseOverlay();
  }

  private syncPauseOverlay(): void {
    if (this.pausedByHost) {
      this.elPauseKicker.textContent = 'YOUTUBE PLAYABLES';
      this.elPauseTitle.innerHTML = 'GAME <span>PAUSED</span>';
      this.elPauseSubtext.textContent = 'Paused by YouTube Playables';
      // Hide & disable BOTH Resume and Restart buttons while host-paused
      this.elPauseActions.classList.add('is-hidden');
      this.btnResume.hidden = true;
      this.btnResume.disabled = true;
      this.btnResume.style.display = 'none';
      this.btnReplay.hidden = true;
      this.btnReplay.disabled = true;
      this.btnReplay.style.display = 'none';
      this.overlayPause.classList.add('is-open');
      return;
    }

    if (this.pausedByUser) {
      this.elPauseKicker.textContent = 'PAUSED';
      this.elPauseTitle.innerHTML = 'CLUB <span>PAUSE</span>';
      this.elPauseSubtext.textContent = 'Take a breath on the emerald green';
      this.elPauseActions.classList.remove('is-hidden');
      this.btnResume.hidden = false;
      this.btnResume.disabled = false;
      this.btnResume.style.display = '';
      this.btnReplay.hidden = false;
      this.btnReplay.disabled = false;
      this.btnReplay.style.display = '';
      this.overlayPause.classList.add('is-open');
      return;
    }

    // Resumed cleanly
    this.elPauseActions.classList.remove('is-hidden');
    this.btnResume.hidden = false;
    this.btnResume.disabled = false;
    this.btnResume.style.display = '';
    this.btnReplay.hidden = false;
    this.btnReplay.disabled = false;
    this.btnReplay.style.display = '';
    this.overlayPause.classList.remove('is-open');
  }

  private syncAudioUI(): void {
    const hostOn = sound.isHostAudioEnabled();
    const bgmOn = sound.isBgmActive();

    this.elAudioStatus.textContent = hostOn ? 'SFX ON' : 'MUTED';
    this.elAudioStatus.classList.toggle('is-muted', !hostOn);

    this.btnBgm.disabled = !hostOn;
    this.btnBgm.textContent = hostOn ? (bgmOn ? 'BGM ON' : 'BGM OFF') : 'BGM OFF';
    this.btnBgm.classList.toggle('is-active', hostOn && bgmOn);
  }

  private syncAllHUD(): void {
    const holeNum = this.holeIndex + 1;
    const h = this.currentHole;

    this.elTourBadge.textContent = `TOUR ${this.tour}`;
    this.elHole.textContent = `${holeNum}/${TOTAL_HOLES} · P${h.par}`;
    this.elStrokes.textContent = String(this.strokes);
    this.elScore.textContent = String(this.score);
    this.elBest.textContent = String(this.bestScore);
    this.elTitleBest.textContent = String(this.bestScore);

    this.elSideHoleNum.textContent = `HOLE ${holeNum} OF ${TOTAL_HOLES}`;
    this.elSideHoleName.textContent = h.name;
    this.elSideHoleSub.textContent = h.subtitle;
    this.elSidePar.textContent = String(h.par);
    this.elSideMaxStrokes.textContent = String(h.par + 4);
    this.elSideTourLabel.textContent = `TOUR ${this.tour}`;
    this.elSideTotalStrokes.textContent = String(this.totalStrokes);

    this.elPortraitHoleLabel.textContent = `H${holeNum} ${h.name} · Drag back to putt`;

    // Update desktop 9-hole scorecard
    this.elScorecardGrid.innerHTML = '';
    for (let i = 0; i < TOTAL_HOLES; i++) {
      const cell = document.createElement('div');
      cell.className = 'sc-cell';
      const doneVal = this.tourHoleStrokes[i];
      if (i === this.holeIndex) cell.classList.add('is-current');
      if (doneVal !== null) {
        cell.classList.add('is-done');
        if (doneVal === 1) cell.classList.add('is-ace');
      }
      cell.innerHTML = `
        <span class="sc-num">H${i + 1}</span>
        <span class="sc-val">${doneVal !== null ? doneVal : i === this.holeIndex ? this.strokes : '–'}</span>
        <span class="sc-par">P${COURSES[i].par}</span>
      `;
      this.elScorecardGrid.appendChild(cell);
    }

    // Update mobile portrait hole dots
    this.elPortraitDots.innerHTML = '';
    for (let i = 0; i < TOTAL_HOLES; i++) {
      const dot = document.createElement('span');
      dot.className = 'hole-dot';
      if (this.tourHoleStrokes[i] !== null) dot.classList.add('is-done');
      if (i === this.holeIndex) dot.classList.add('is-current');
      this.elPortraitDots.appendChild(dot);
    }
  }

  private showBanner(text: string, isGold: boolean, durationMs = 1500): void {
    this.elHoleBanner.textContent = text;
    this.elHoleBanner.classList.toggle('is-gold', isGold);
    this.elHoleBanner.classList.add('is-visible');
    this.bannerHideAtMs = performance.now() + durationMs;
  }

  private persistProgress(): void {
    this.saveData.bestScore = Math.max(this.saveData.bestScore, this.bestScore);
    this.saveData.bestTour = Math.max(this.saveData.bestTour, this.tour);
    this.saveData.highestHole = Math.max(this.saveData.highestHole, this.holeIndex + 1);
    void ytSdk.saveData(JSON.stringify(this.saveData));
  }

  private executePutt(angle: number, power: number): void {
    if (!this.canPlayerAimOrPutt) return;
    const clampedPower = Math.max(0.03, Math.min(1, power));
    const speed = powerToSpeed(clampedPower);

    sound.unlock();
    sound.playPutt(clampedPower);

    this.strokes += 1;
    this.totalStrokes += 1;
    this.ball.vx = Math.cos(angle) * speed;
    this.ball.vy = Math.sin(angle) * speed;
    this.ball.moving = true;
    this.ball.trail.length = 0;

    // Visual-only stretch along launch direction
    this.ball.stretchAngle = angle;
    this.ball.scaleX = 1.24;
    this.ball.scaleY = 0.8;

    this.juice.addTrauma(0.06 + clampedPower * 0.14);
    this.juice.spawnSparks(
      this.ball.x,
      this.ball.y,
      4 + Math.round(clampedPower * 5),
      '#5efce8',
      angle + Math.PI,
      1.1,
      [50, 150],
    );

    this.kbAimActive = false;
    this.cancelDrag();
    this.syncAllHUD();
  }

  private completeCurrentHole(hitMaxLimit: boolean): void {
    const award = evaluateHoleScore(this.strokes, this.currentHole.par, hitMaxLimit);
    this.tourHoleStrokes[this.holeIndex] = this.strokes;
    this.score += award.points;

    if (award.tier === 'ace') {
      this.saveData.holesInOne += 1;
    }

    const isNewBest = this.score > this.bestScore;
    if (isNewBest) {
      this.bestScore = this.score;
    }

    // Persist progress & publish exact high score matching cloud-saved bestScore
    this.persistProgress();
    if (isNewBest) {
      void ytSdk.sendScore(this.bestScore);
    }

    // Celebratory feedback proportional to tier
    if (!hitMaxLimit) {
      sound.playCupSink(award.tier);
      const confettiCount = award.tier === 'ace' ? 68 : award.tier === 'eagle' || award.tier === 'birdie' ? 38 : 22;
      this.juice.spawnConfetti(this.currentHole.cup.x, this.currentHole.cup.y, confettiCount);
      this.juice.spawnRing(this.currentHole.cup.x, this.currentHole.cup.y, 12, 84, '#fbbf24', 0.55, 4);
      this.juice.addTrauma(award.tier === 'ace' ? 0.52 : 0.28);
      if (award.tier === 'ace' || award.tier === 'eagle') {
        this.juice.triggerHitStop(0.045);
      }
    }

    this.juice.spawnCallout(
      this.currentHole.cup.x,
      this.currentHole.cup.y - 18,
      award.label,
      award.color,
      `+${award.points} PTS`,
    );

    this.showBanner(`${award.label}  +${award.points}`, award.tier === 'ace' || award.tier === 'eagle', 1300);

    // Advance to next hole or celebrate 9-hole Tour Clear
    if (this.holeIndex >= TOTAL_HOLES - 1) {
      this.phase = 'hole_clear';
      this.pendingTransition = 'tour_clear';
      this.transitionTimerSec = 1.25;
    } else {
      this.phase = 'hole_clear';
      this.pendingTransition = 'next_hole';
      this.transitionTimerSec = 1.25;
    }

    this.syncAllHUD();
  }

  private openTourClearCelebration(): void {
    this.phase = 'tour_clear';
    this.pendingTransition = 'next_tour';
    this.transitionTimerSec = 3.0; // Seamlessly rolls into next Tour if player doesn't click early

    sound.playTourClear();
    this.juice.spawnConfetti(270, 220, 72);
    this.juice.spawnConfetti(160, 320, 32);
    this.juice.spawnConfetti(380, 320, 32);

    this.elTourClearTitle.innerHTML = `TOUR ${this.tour} <span>CLEARED!</span>`;
    this.elTourFinalScore.textContent = String(this.score);
    this.elTourFinalStrokes.textContent = `${this.totalStrokes} (Par ${COURSE_TOTAL_PAR})`;
    this.elTourFinalBest.textContent = String(this.bestScore);
    this.elTourNextNote.textContent = `Score carries over! Rolling seamlessly into Tour ${this.tour + 1}…`;
    this.btnNextTour.textContent = `START TOUR ${this.tour + 1}`;
    this.overlayTour.classList.add('is-open');
  }

  private cancelDrag(): void {
    this.activePointerId = null;
    this.dragVisual.active = false;
    this.dragVisual.power = 0;
  }

  private handleResize(): void {
    const view = this.renderer.resize();
    this.appEl.setAttribute('data-layout', view.layoutMode);
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => this.handleResize());

    this.btnPlay.addEventListener('click', () => this.startNewGame());
    this.btnPause.addEventListener('click', () => {
      if (this.pausedByHost) return;
      if (this.pausedByUser) this.resumeFromUserPause();
      else this.pauseByUser();
    });
    this.btnResume.addEventListener('click', () => this.resumeFromUserPause());
    this.btnReplay.addEventListener('click', () => this.restartGame());
    this.btnNextTour.addEventListener('click', () => this.startNextTour());

    this.btnBgm.addEventListener('click', () => {
      if (!sound.isHostAudioEnabled()) return;
      sound.unlock();
      sound.toggleBgm();
      sound.playUiClick();
      this.syncAudioUI();
    });

    // Pointer / Touch Slingshot Drag anywhere on the canvas
    this.canvas.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button === 2) {
        this.cancelDrag();
        return;
      }
      if (!this.canPlayerAimOrPutt) return;
      sound.unlock();
      this.kbAimActive = false;
      this.activePointerId = e.pointerId;
      this.dragVisual.active = true;
      this.dragVisual.startClientX = e.clientX;
      this.dragVisual.startClientY = e.clientY;
      this.dragVisual.curClientX = e.clientX;
      this.dragVisual.curClientY = e.clientY;
      this.dragVisual.power = 0;
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.cancelDrag();
    });

    window.addEventListener('pointermove', (e: PointerEvent) => {
      if (!this.dragVisual.active || this.activePointerId !== e.pointerId) return;
      if (!this.canPlayerAimOrPutt) {
        this.cancelDrag();
        return;
      }
      this.dragVisual.curClientX = e.clientX;
      this.dragVisual.curClientY = e.clientY;

      const pullX = this.dragVisual.startClientX - e.clientX;
      const pullY = this.dragVisual.startClientY - e.clientY;
      const pullDist = Math.hypot(pullX, pullY);
      const maxDrag = this.renderer.getMaxDragScreenPx();

      if (pullDist <= DRAG_DEADZONE_PX) {
        this.dragVisual.power = 0;
      } else {
        this.dragVisual.power = Math.min(1, (pullDist - DRAG_DEADZONE_PX) / maxDrag);
      }
    });

    const finishPointerDrag = (e: PointerEvent) => {
      if (!this.dragVisual.active || this.activePointerId !== e.pointerId) return;
      const pullX = this.dragVisual.startClientX - e.clientX;
      const pullY = this.dragVisual.startClientY - e.clientY;
      const pullDist = Math.hypot(pullX, pullY);
      const maxDrag = this.renderer.getMaxDragScreenPx();
      this.cancelDrag();

      if (!this.canPlayerAimOrPutt) return;
      if (pullDist > DRAG_DEADZONE_PX) {
        const power = Math.min(1, (pullDist - DRAG_DEADZONE_PX) / maxDrag);
        const angle = Math.atan2(pullY, pullX);
        if (power >= 0.03) {
          this.executePutt(angle, power);
        }
      }
    };

    window.addEventListener('pointerup', finishPointerDrag);
    window.addEventListener('pointercancel', () => this.cancelDrag());

    // Keyboard Fallback Controls
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (this.pausedByHost) return;

      if (this.phase === 'title') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          this.startNewGame();
        }
        return;
      }

      if (this.phase === 'tour_clear') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          this.startNextTour();
        }
        return;
      }

      if (e.code === 'Escape') {
        e.preventDefault();
        if (this.dragVisual.active) {
          this.cancelDrag();
          return;
        }
        if (this.pausedByUser) this.resumeFromUserPause();
        else this.pauseByUser();
        return;
      }

      if (e.code === 'KeyP') {
        e.preventDefault();
        if (this.pausedByUser) this.resumeFromUserPause();
        else this.pauseByUser();
        return;
      }

      if (this.isPaused) return;

      if (
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'KeyA' ||
        e.code === 'KeyD' ||
        e.code === 'KeyW' ||
        e.code === 'KeyS'
      ) {
        e.preventDefault();
        this.keysHeld.add(e.code);
        if (this.canPlayerAimOrPutt) {
          this.kbAimActive = true;
        }
        return;
      }

      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (this.canPlayerAimOrPutt) {
          this.executePutt(this.kbAngle, this.kbPower);
        }
      }
    });

    window.addEventListener('keyup', (e: KeyboardEvent) => {
      this.keysHeld.delete(e.code);
    });
  }

  private updateKeyboardAim(dt: number): void {
    if (!this.canPlayerAimOrPutt || this.dragVisual.active) return;

    const fine = this.keysHeld.has('ShiftLeft') || this.keysHeld.has('ShiftRight') ? 0.35 : 1;
    const turnRate = 1.85 * fine;
    const powerRate = 0.65 * fine;

    if (this.keysHeld.has('ArrowLeft') || this.keysHeld.has('KeyA')) {
      this.kbAngle -= turnRate * dt;
      this.kbAimActive = true;
    }
    if (this.keysHeld.has('ArrowRight') || this.keysHeld.has('KeyD')) {
      this.kbAngle += turnRate * dt;
      this.kbAimActive = true;
    }
    if (this.keysHeld.has('ArrowUp') || this.keysHeld.has('KeyW')) {
      this.kbPower = Math.min(1, this.kbPower + powerRate * dt);
      this.kbAimActive = true;
    }
    if (this.keysHeld.has('ArrowDown') || this.keysHeld.has('KeyS')) {
      this.kbPower = Math.max(0.08, this.kbPower - powerRate * dt);
      this.kbAimActive = true;
    }
  }

  private updateBallVisuals(realDt: number): void {
    // Ease visual squash & stretch smoothly back to rest (1, 1)
    const relax = Math.min(1, realDt * 14);
    this.ball.scaleX += (1 - this.ball.scaleX) * relax;
    this.ball.scaleY += (1 - this.ball.scaleY) * relax;
    if (Math.abs(this.ball.scaleX - 1) < 0.004) this.ball.scaleX = 1;
    if (Math.abs(this.ball.scaleY - 1) < 0.004) this.ball.scaleY = 1;

    // Update comet trail
    if (this.ball.moving && !this.ball.sinking) {
      this.ball.trail.push({
        x: this.ball.x,
        y: this.ball.y,
        boosted: this.ball.onBoost,
      });
      if (this.ball.trail.length > 18) {
        this.ball.trail.shift();
      }
    } else if (this.ball.trail.length > 0) {
      this.ball.trail.shift();
    }
  }

  private loop(nowMs: number): void {
    const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    if (this.bannerHideAtMs > 0 && nowMs >= this.bannerHideAtMs) {
      this.elHoleBanner.classList.remove('is-visible');
      this.bannerHideAtMs = 0;
    }

    if (!this.isPaused) {
      this.juice.update(rawDt);
      const timeScale = this.juice.getTimeScale();
      const simDt = rawDt * timeScale;
      this.simTimeSec += simDt;

      if (this.phase === 'playing' || this.phase === 'hole_clear' || this.phase === 'tour_clear') {
        this.updateKeyboardAim(rawDt);
        this.updateBallVisuals(rawDt);

        const events = stepBallPhysics(
          this.ball,
          this.currentHole,
          this.staticSegs,
          simDt,
          this.simTimeSec,
          this.gateSpeedMult,
        );

        for (const ev of events) {
          if (ev.type === 'bounce') {
            const spd = ev.speed ?? 120;
            const kind = ev.surface ?? 'rail';
            sound.playBounce(spd, kind);
            const normAngle = Math.atan2(ev.ny ?? 0, ev.nx ?? 1);
            this.ball.stretchAngle = normAngle;
            this.ball.scaleX = 0.78;
            this.ball.scaleY = 1.24;

            const intensity = Math.min(1, spd / 520);
            this.juice.addTrauma(kind === 'bumper' ? 0.24 + intensity * 0.2 : 0.08 + intensity * 0.18);
            if (kind === 'bumper' && spd > 220) {
              this.juice.triggerHitStop(0.025);
            }
            this.juice.spawnSparks(
              ev.x,
              ev.y,
              kind === 'bumper' ? 10 : 5,
              ev.color ?? '#2ef2d5',
              normAngle,
              1.6,
              [60, 210],
            );
            this.juice.spawnRing(ev.x, ev.y, 4, kind === 'bumper' ? 32 : 20, ev.color ?? '#2ef2d5', 0.26, 2.4);
          } else if (ev.type === 'boost') {
            sound.playBoost();
            this.juice.addTrauma(0.18);
            this.juice.spawnRing(ev.x, ev.y, 6, 36, '#5efce8', 0.3, 2.8);
            this.juice.spawnSparks(ev.x, ev.y, 9, '#fbbf24');
          } else if (ev.type === 'sand') {
            sound.playSand();
            this.juice.spawnSparks(ev.x, ev.y, 6, '#fbbf24', undefined, Math.PI * 2, [30, 100]);
          } else if (ev.type === 'lipout') {
            sound.playLipOut();
            this.juice.spawnRing(ev.x, ev.y, 12, 26, '#fbbf24', 0.24, 2);
          } else if (ev.type === 'sink') {
            this.completeCurrentHole(false);
          } else if (ev.type === 'stop') {
            // Re-orient keyboard aim toward cup for next stroke
            this.kbAngle = Math.atan2(
              this.currentHole.cup.y - this.ball.y,
              this.currentHole.cup.x - this.ball.x,
            );
            const maxStrokes = this.currentHole.par + 4;
            if (this.strokes >= maxStrokes && this.pendingTransition === 'none') {
              this.completeCurrentHole(true);
            }
          }
        }

        // Handle post-hole / Tour Clear transitions
        if (this.pendingTransition !== 'none') {
          this.transitionTimerSec -= rawDt;
          if (this.transitionTimerSec <= 0) {
            const action = this.pendingTransition;
            this.pendingTransition = 'none';
            if (action === 'next_hole') {
              this.phase = 'playing';
              this.loadHole(this.holeIndex + 1);
              this.syncAllHUD();
              this.showBanner(
                `HOLE ${this.holeIndex + 1} · ${this.currentHole.name.toUpperCase()}`,
                false,
                1400,
              );
            } else if (action === 'tour_clear') {
              this.openTourClearCelebration();
            } else if (action === 'next_tour') {
              this.startNextTour();
            }
          }
        }
      }
    }

    // Compute live aim preview (pointer drag takes priority over keyboard fallback)
    if (this.canPlayerAimOrPutt) {
      if (this.dragVisual.active && this.dragVisual.power > 0.02) {
        const pullX = this.dragVisual.startClientX - this.dragVisual.curClientX;
        const pullY = this.dragVisual.startClientY - this.dragVisual.curClientY;
        const angle = Math.atan2(pullY, pullX);
        this.currentAim = computeAimPreview(
          this.ball,
          angle,
          this.dragVisual.power,
          this.currentHole,
          this.staticSegs,
          this.simTimeSec,
          this.gateSpeedMult,
        );
      } else if (this.kbAimActive) {
        this.currentAim = computeAimPreview(
          this.ball,
          this.kbAngle,
          this.kbPower,
          this.currentHole,
          this.staticSegs,
          this.simTimeSec,
          this.gateSpeedMult,
        );
      } else {
        this.currentAim.active = false;
      }
    } else {
      this.currentAim.active = false;
    }

    this.renderFrame();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  private renderFrame(): void {
    this.renderer.render(
      this.currentHole,
      this.ball,
      this.currentAim,
      this.dragVisual,
      this.juice,
      this.simTimeSec,
      this.gateSpeedMult,
      this.canPlayerAimOrPutt,
    );
  }

  private computeSuggestedDrag(): { startX: number; startY: number; endX: number; endY: number } {
    const ballClient = this.renderer.worldToClient(this.ball.x, this.ball.y);
    const useOpening = this.strokes === 0 && Boolean(this.currentHole.openingAimTarget);
    const targetWorld = useOpening ? this.currentHole.openingAimTarget! : this.currentHole.cup;

    const dx = targetWorld.x - this.ball.x;
    const dy = targetWorld.y - this.ball.y;
    const rawDist = Math.hypot(dx, dy) || 1;
    const ux = dx / rawDist;
    const uy = dy / rawDist;

    const travelDist = useOpening ? (this.currentHole.openingAimDistance ?? rawDist) : rawDist;
    // Aim to arrive at cup center around ~115 u/s for clean deterministic sink
    const launchSpeed = solveLaunchSpeedForDistance(travelDist, 115);
    const power = Math.max(0.08, Math.min(0.98, speedToPower(launchSpeed)));
    const dragPx = DRAG_DEADZONE_PX + power * this.renderer.getMaxDragScreenPx();

    // Pull opposite to launch direction
    const pullX = -ux * dragPx;
    const pullY = -uy * dragPx;

    let startX = ballClient.x;
    let startY = ballClient.y;
    let endX = startX + pullX;
    let endY = startY + pullY;

    // Keep BOTH start and end strictly inside the unobstructed interactive viewport
    const rect = this.canvas.getBoundingClientRect();
    const minX = rect.left + 18;
    const maxX = rect.right - 18;
    const minY = rect.top + this.renderer.view.safeTop + 12;
    const maxY = rect.bottom - 18;

    let shiftX = 0;
    let shiftY = 0;
    if (Math.min(startX, endX) < minX) shiftX = minX - Math.min(startX, endX);
    else if (Math.max(startX, endX) > maxX) shiftX = maxX - Math.max(startX, endX);

    if (Math.min(startY, endY) < minY) shiftY = minY - Math.min(startY, endY);
    else if (Math.max(startY, endY) > maxY) shiftY = maxY - Math.max(startY, endY);

    startX += shiftX;
    endX += shiftX;
    startY += shiftY;
    endY += shiftY;

    return {
      startX: Math.round(startX * 10) / 10,
      startY: Math.round(startY * 10) / 10,
      endX: Math.round(endX * 10) / 10,
      endY: Math.round(endY * 10) / 10,
    };
  }

  private installDebugHandle(): void {
    window.__gameDebug = (): GameDebugSnapshot => {
      const ballClientPos = this.renderer.worldToClient(this.ball.x, this.ball.y);
      const holeClientPos = this.renderer.worldToClient(this.currentHole.cup.x, this.currentHole.cup.y);
      return {
        phase: this.phase,
        score: this.score,
        bestScore: this.bestScore,
        hole: this.holeIndex + 1,
        totalHoles: TOTAL_HOLES,
        tour: this.tour,
        par: this.currentHole.par,
        strokes: this.strokes,
        totalStrokes: this.totalStrokes,
        ballMoving: this.ball.moving || this.ball.sinking,
        ballClientPos: {
          x: Math.round(ballClientPos.x * 10) / 10,
          y: Math.round(ballClientPos.y * 10) / 10,
        },
        holeClientPos: {
          x: Math.round(holeClientPos.x * 10) / 10,
          y: Math.round(holeClientPos.y * 10) / 10,
        },
        suggestedDrag: this.computeSuggestedDrag(),
        pausedByHost: this.pausedByHost,
        layoutMode: this.renderer.view.layoutMode,
      };
    };
  }
}

const game = new PocketPuttGame();
void game.boot();
