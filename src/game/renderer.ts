import { WORLD_H, WORLD_W } from './courses';
import { JuiceSystem } from './juice';
import { BALL_RADIUS, CUP_RADIUS, getGatePose } from './physics';
import type { AimPreview, BallState, HoleDefinition, LayoutMode, Vec2 } from './types';

export interface ViewportTransform {
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  layoutMode: LayoutMode;
  safeTop: number;
  safeBottom: number;
  safeLeft: number;
  safeRight: number;
}

export interface DragVisualState {
  active: boolean;
  startClientX: number;
  startClientY: number;
  curClientX: number;
  curClientY: number;
  power: number;
}

export class NeonGolfRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public view: ViewportTransform;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = ctx;
    this.view = {
      cssWidth: 1280,
      cssHeight: 720,
      dpr: 1,
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      layoutMode: 'landscape',
      safeTop: 64,
      safeBottom: 16,
      safeLeft: 260,
      safeRight: 260,
    };
    this.resize();
  }

  public resize(): ViewportTransform {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const cssWidth = Math.max(320, Math.round(rect?.width ?? window.innerWidth));
    const cssHeight = Math.max(400, Math.round(rect?.height ?? window.innerHeight));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    this.canvas.width = Math.round(cssWidth * dpr);
    this.canvas.height = Math.round(cssHeight * dpr);
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;

    const isPortrait = cssHeight > cssWidth || cssWidth < 920;
    const layoutMode: LayoutMode = isPortrait ? 'portrait' : 'landscape';

    let safeTop = 62;
    let safeBottom = 16;
    let safeLeft = 24;
    let safeRight = 24;

    if (layoutMode === 'landscape') {
      safeTop = 64;
      safeBottom = 14;
      const sidePanelAllowance = cssWidth >= 1120 ? 268 : 220;
      safeLeft = sidePanelAllowance;
      safeRight = sidePanelAllowance;
    } else {
      safeTop = 104;
      safeBottom = 46;
      safeLeft = 10;
      safeRight = 10;
    }

    const availW = Math.max(200, cssWidth - safeLeft - safeRight);
    const availH = Math.max(240, cssHeight - safeTop - safeBottom);

    // Tight framing box around all 9 holes (outerPolygons span x: 82..458, y: 68..632)
    // leaving clean padding for outer neon rail glow & corner rivets
    const frameX = 58;
    const frameY = 48;
    const frameW = WORLD_W - frameX * 2; // 424
    const frameH = WORLD_H - frameY * 2; // 604

    const scale = Math.min(availW / frameW, availH / frameH);
    const drawW = frameW * scale;
    const drawH = frameH * scale;

    const offsetX = safeLeft + (availW - drawW) * 0.5 - frameX * scale;
    // In portrait, bias table slightly upward so players have comfortable pull-back thumb space below tee
    const extraH = availH - drawH;
    const topAnchor =
      layoutMode === 'portrait' ? safeTop + Math.min(20, extraH * 0.22) : safeTop + extraH * 0.5;
    const offsetY = topAnchor - frameY * scale;

    this.view = {
      cssWidth,
      cssHeight,
      dpr,
      scale,
      offsetX,
      offsetY,
      layoutMode,
      safeTop,
      safeBottom,
      safeLeft,
      safeRight,
    };

    return this.view;
  }

  public worldToClient(wx: number, wy: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: rect.left + this.view.offsetX + wx * this.view.scale,
      y: rect.top + this.view.offsetY + wy * this.view.scale,
    };
  }

  public clientToWorld(cx: number, cy: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (cx - rect.left - this.view.offsetX) / this.view.scale,
      y: (cy - rect.top - this.view.offsetY) / this.view.scale,
    };
  }

  public getMaxDragScreenPx(): number {
    return Math.max(92, Math.min(165, this.view.scale * 168));
  }

  public render(
    hole: HoleDefinition,
    ball: BallState,
    aim: AimPreview,
    dragVisual: DragVisualState,
    juice: JuiceSystem,
    timeSec: number,
    gateSpeedMult: number,
    canPutt: boolean,
  ): void {
    const ctx = this.ctx;
    const { cssWidth, cssHeight, dpr, scale, offsetX, offsetY } = this.view;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Midnight Neon Putting Club atmospheric backdrop
    this.drawBackdrop(ctx, cssWidth, cssHeight, timeSec);

    // 2. Transform into logical course coordinates + visual camera shake offset
    ctx.save();
    ctx.translate(offsetX + juice.shakeX * scale, offsetY + juice.shakeY * scale);
    ctx.scale(scale, scale);

    // Subtle emerald/cyan ambient table underglow
    this.drawTableGlow(ctx, hole);

    // Playable green surface + turf stripes + recessed shadow (clipped to outerPolygon)
    this.drawGreenTurf(ctx, hole, timeSec);

    // Sand hazards & directional boost pads on turf
    this.drawSandZones(ctx, hole, timeSec);
    this.drawBoostPads(ctx, hole, timeSec);

    // Subtle decorative guide chevrons & tee pad
    this.drawGuideChevrons(ctx, hole, timeSec);
    this.drawTeePad(ctx, hole);

    // Golden-rimmed cup (under ball so ball visibly drops into it!)
    this.drawCupBase(ctx, hole, timeSec);

    // Interior obstacles & round neon bumpers
    this.drawObstacles(ctx, hole, timeSec);
    this.drawRoundBumpers(ctx, hole, timeSec);

    // Outer glowing beveled neon bumper rails
    this.drawOuterRails(ctx, hole);

    // Moving sliding neon laser gates
    this.drawMovingGates(ctx, hole, timeSec, gateSpeedMult);

    // Aim trajectory preview & glowing power ring
    if (aim.active && canPutt) {
      this.drawAimPreview(ctx, ball, aim, timeSec);
    }

    // Ball comet trail & pulsing white golf ball
    this.drawBallTrail(ctx, ball);
    this.drawBall(ctx, ball, timeSec, canPutt && !aim.active);

    // Cup flag pin (drawn above ball; lifts gracefully when ball nears cup)
    this.drawCupFlag(ctx, hole, ball, timeSec);

    // Juice layer (shockwave rings, sparks, confetti, floating score popups)
    this.drawJuice(ctx, juice);

    ctx.restore();

    // Screen-space slingshot drag tether (subtle, tactile pull-back cue)
    if (dragVisual.active && dragVisual.power > 0.02 && canPutt) {
      this.drawScreenDragTether(ctx, dragVisual);
    }

    ctx.restore();
  }

  private drawBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, timeSec: number): void {
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.44, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    grad.addColorStop(0, '#0a1c2a');
    grad.addColorStop(0.52, '#06111e');
    grad.addColorStop(1, '#030710');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle midnight club floor grid
    const gridSize = 44;
    ctx.save();
    ctx.strokeStyle = 'rgba(46, 242, 213, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = (w * 0.5) % gridSize; x < w; x += gridSize) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = (h * 0.5) % gridSize; y < h; y += gridSize) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    // Ambient neon club spotlights pulsing very gently in corners
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 0.9);
    const leftGlow = ctx.createRadialGradient(w * 0.14, h * 0.22, 0, w * 0.14, h * 0.22, 260);
    leftGlow.addColorStop(0, `rgba(46, 242, 213, ${0.06 + pulse * 0.025})`);
    leftGlow.addColorStop(1, 'rgba(46, 242, 213, 0)');
    ctx.fillStyle = leftGlow;
    ctx.fillRect(0, 0, w, h);

    const rightGlow = ctx.createRadialGradient(w * 0.86, h * 0.78, 0, w * 0.86, h * 0.78, 280);
    rightGlow.addColorStop(0, `rgba(244, 63, 151, ${0.055 + (1 - pulse) * 0.025})`);
    rightGlow.addColorStop(1, 'rgba(244, 63, 151, 0)');
    ctx.fillStyle = rightGlow;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  private tracePolygon(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
    if (pts.length === 0) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
  }

  private drawTableGlow(ctx: CanvasRenderingContext2D, hole: HoleDefinition): void {
    ctx.save();
    this.tracePolygon(ctx, hole.outerPolygon);
    ctx.shadowColor = 'rgba(46, 242, 213, 0.32)';
    ctx.shadowBlur = 32;
    ctx.fillStyle = '#062620';
    ctx.fill();
    ctx.restore();
  }

  private drawGreenTurf(ctx: CanvasRenderingContext2D, hole: HoleDefinition, timeSec: number): void {
    ctx.save();
    this.tracePolygon(ctx, hole.outerPolygon);
    ctx.clip();

    // Base rich dark-emerald putting surface
    const turfGrad = ctx.createLinearGradient(0, 60, 0, 640);
    turfGrad.addColorStop(0, '#0a4a37');
    turfGrad.addColorStop(0.5, '#073c2c');
    turfGrad.addColorStop(1, '#063225');
    ctx.fillStyle = turfGrad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Manicured horizontal fairway turf stripes
    const stripeH = 34;
    ctx.fillStyle = 'rgba(130, 255, 218, 0.048)';
    for (let y = 50; y < WORLD_H; y += stripeH * 2) {
      ctx.fillRect(0, y, WORLD_W, stripeH);
    }

    // Subtle diagonal light shimmer sweep across the emerald club surface
    const sweepY = ((timeSec * 28) % 900) - 120;
    const sweepGrad = ctx.createLinearGradient(0, sweepY - 60, 0, sweepY + 60);
    sweepGrad.addColorStop(0, 'rgba(94, 252, 232, 0)');
    sweepGrad.addColorStop(0.5, 'rgba(94, 252, 232, 0.032)');
    sweepGrad.addColorStop(1, 'rgba(94, 252, 232, 0)');
    ctx.fillStyle = sweepGrad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Subtle perimeter recessed shadow
    this.tracePolygon(ctx, hole.outerPolygon);
    ctx.strokeStyle = 'rgba(2, 12, 14, 0.58)';
    ctx.lineWidth = 18;
    ctx.stroke();

    ctx.restore();
  }

  private drawSandZones(ctx: CanvasRenderingContext2D, hole: HoleDefinition, timeSec: number): void {
    if (hole.sandZones.length === 0) return;
    ctx.save();
    this.tracePolygon(ctx, hole.outerPolygon);
    ctx.clip();

    for (let idx = 0; idx < hole.sandZones.length; idx++) {
      const s = hole.sandZones[idx];
      ctx.save();
      ctx.translate(s.x, s.y);
      if (s.rotation) ctx.rotate(s.rotation);

      // Soft warm amber plasma aura
      const grad = ctx.createRadialGradient(0, 0, Math.min(s.rx, s.ry) * 0.15, 0, 0, Math.max(s.rx, s.ry));
      grad.addColorStop(0, 'rgba(251, 191, 36, 0.65)');
      grad.addColorStop(0.58, 'rgba(217, 119, 6, 0.56)');
      grad.addColorStop(1, 'rgba(146, 64, 14, 0.42)');

      ctx.beginPath();
      ctx.ellipse(0, 0, s.rx, s.ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      // Pulsing inner plasma ripple contours
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 2.4 + idx * 1.4);
      ctx.strokeStyle = `rgba(254, 240, 138, ${0.26 + pulse * 0.2})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, s.rx * (0.58 + pulse * 0.08), s.ry * (0.58 + pulse * 0.08), 0, 0, Math.PI * 2);
      ctx.stroke();

      // Crisp outer amber plasma rim
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, s.rx, s.ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Subtle deterministic sand grain speckles
      ctx.fillStyle = 'rgba(254, 249, 195, 0.45)';
      for (let g = 0; g < 11; g++) {
        const a = g * 2.39996 + idx;
        const r = Math.sqrt((g + 1) / 12) * 0.78;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * s.rx * r, Math.sin(a) * s.ry * r, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  private drawBoostPads(ctx: CanvasRenderingContext2D, hole: HoleDefinition, timeSec: number): void {
    if (hole.boostPads.length === 0) return;

    for (const pad of hole.boostPads) {
      ctx.save();
      const cx = pad.x + pad.width * 0.5;
      const cy = pad.y + pad.height * 0.5;
      const angle = Math.atan2(pad.dy, pad.dx);

      // Recessed luminous pad background
      ctx.beginPath();
      ctx.roundRect(pad.x, pad.y, pad.width, pad.height, 10);
      ctx.fillStyle = 'rgba(6, 56, 68, 0.78)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 250, 224, 0.72)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Clip animated scrolling glowing chevrons inside pad
      ctx.clip();
      ctx.translate(cx, cy);
      ctx.rotate(angle);

      const length = Math.hypot(pad.width, pad.height);
      const halfSpan = Math.min(pad.width, pad.height) * 0.34;
      const spacing = 24;
      const scroll = (timeSec * 82) % spacing;

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let x = -length * 0.65 + scroll; x < length * 0.65; x += spacing) {
        const norm = 1 - Math.min(1, Math.abs(x) / (length * 0.55));
        ctx.strokeStyle = `rgba(110, 255, 224, ${0.35 + norm * 0.62})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(x - 7, -halfSpan);
        ctx.lineTo(x + 5, 0);
        ctx.lineTo(x - 7, halfSpan);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawGuideChevrons(ctx: CanvasRenderingContext2D, hole: HoleDefinition, timeSec: number): void {
    if (!hole.guideChevrons || hole.guideChevrons.length === 0) return;
    ctx.save();
    hole.guideChevrons.forEach((g, idx) => {
      const wave = 0.5 + 0.5 * Math.sin(timeSec * 3.2 - idx * 0.9);
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.angle);
      ctx.strokeStyle = `rgba(94, 252, 232, ${0.14 + wave * 0.22})`;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-6, -11);
      ctx.lineTo(7, 0);
      ctx.lineTo(-6, 11);
      ctx.stroke();
      ctx.restore();
    });
    ctx.restore();
  }

  private drawTeePad(ctx: CanvasRenderingContext2D, hole: HoleDefinition): void {
    const { x, y } = hole.tee;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(46, 242, 213, 0.1)';
    ctx.strokeStyle = 'rgba(46, 242, 213, 0.34)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-24, -14, 48, 28, 7);
    ctx.fill();
    ctx.stroke();

    // Center tee dot
    ctx.fillStyle = 'rgba(180, 255, 244, 0.45)';
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawCupBase(ctx: CanvasRenderingContext2D, hole: HoleDefinition, timeSec: number): void {
    const { x, y } = hole.cup;
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.4);

    ctx.save();

    // Soft ambient golden halo pulsing around cup
    const halo = ctx.createRadialGradient(x, y, CUP_RADIUS * 0.8, x, y, CUP_RADIUS * 2.4);
    halo.addColorStop(0, `rgba(251, 191, 36, ${0.28 + pulse * 0.14})`);
    halo.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, CUP_RADIUS * 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Subtle expanding gold indicator ring
    const ringR = CUP_RADIUS + 4 + ((timeSec * 14) % 16);
    const ringAlpha = Math.max(0, 0.45 * (1 - (ringR - CUP_RADIUS - 4) / 16));
    ctx.strokeStyle = `rgba(254, 240, 138, ${ringAlpha})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // Outer radiant metallic gold rim
    const rimGrad = ctx.createLinearGradient(x - CUP_RADIUS, y - CUP_RADIUS, x + CUP_RADIUS, y + CUP_RADIUS);
    rimGrad.addColorStop(0, '#fef08a');
    rimGrad.addColorStop(0.5, '#f59e0b');
    rimGrad.addColorStop(1, '#fde047');
    ctx.beginPath();
    ctx.arc(x, y, CUP_RADIUS + 3.2, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();

    // Deep dark recessed hole cup
    const holeGrad = ctx.createRadialGradient(x + 2, y + 3, 2, x, y, CUP_RADIUS);
    holeGrad.addColorStop(0, '#010408');
    holeGrad.addColorStop(0.75, '#07121c');
    holeGrad.addColorStop(1, '#122634');
    ctx.beginPath();
    ctx.arc(x, y, CUP_RADIUS - 0.5, 0, Math.PI * 2);
    ctx.fillStyle = holeGrad;
    ctx.fill();

    // Inner cup lip catch highlight
    ctx.strokeStyle = 'rgba(254, 249, 195, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, CUP_RADIUS + 0.8, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private drawCupFlag(ctx: CanvasRenderingContext2D, hole: HoleDefinition, ball: BallState, timeSec: number): void {
    const { x, y } = hole.cup;
    const dist = Math.hypot(ball.x - x, ball.y - y);
    // Smoothly lift and fade flag when ball approaches close so drop-in is unobstructed
    const liftT = ball.sinking ? 1 : Math.max(0, Math.min(1, 1 - (dist - 24) / 56));
    const alpha = 1 - liftT * 0.72;
    const liftY = liftT * 22;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y - liftY);

    // Flagpole shadow
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(2, 0);
    ctx.lineTo(14, -18);
    ctx.stroke();

    // Sleek golden/white flag pin
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.lineTo(0, -48);
    ctx.stroke();

    // Top finial ball
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(0, -49, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Fluttering neon pennant flag
    const wave1 = Math.sin(timeSec * 6.5) * 3.2;
    const wave2 = Math.cos(timeSec * 6.5 - 1.1) * 4.5;
    const flagGrad = ctx.createLinearGradient(0, -47, 30, -34);
    flagGrad.addColorStop(0, '#fb3778');
    flagGrad.addColorStop(1, '#fbbf24');

    ctx.fillStyle = flagGrad;
    ctx.beginPath();
    ctx.moveTo(1, -47);
    ctx.quadraticCurveTo(15, -46 + wave1, 30, -39 + wave2);
    ctx.quadraticCurveTo(15, -34 + wave1 * 0.7, 1, -30);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 245, 220, 0.75)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  private drawObstacles(ctx: CanvasRenderingContext2D, hole: HoleDefinition, timeSec: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.0);

    for (const obs of hole.obstacles) {
      ctx.save();
      this.tracePolygon(ctx, obs.points);

      // Soft cast shadow on turf
      ctx.save();
      ctx.translate(4, 6);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fill();
      ctx.restore();

      // Solid dark-neon body
      ctx.fillStyle = obs.fillColor;
      ctx.fill();

      // Glowing beveled neon border
      ctx.shadowColor = obs.strokeColor;
      ctx.shadowBlur = obs.kind === 'bumper' ? 14 + pulse * 6 : 10;
      ctx.strokeStyle = obs.strokeColor;
      ctx.lineWidth = 4.2;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Crisp bright inner core highlight
      ctx.shadowBlur = 0;
      ctx.strokeStyle = obs.kind === 'bumper' ? '#fbcfe8' : '#ccfbf1';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Inner crystal facet line for diamond bumpers
      if (obs.kind === 'bumper' && obs.points.length === 4) {
        const cx = (obs.points[0].x + obs.points[2].x) * 0.5;
        const cy = (obs.points[0].y + obs.points[2].y) * 0.5;
        ctx.strokeStyle = `rgba(244, 63, 151, ${0.35 + pulse * 0.25})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const p = obs.points[i];
          const ix = cx + (p.x - cx) * 0.48;
          const iy = cy + (p.y - cy) * 0.48;
          if (i === 0) ctx.moveTo(ix, iy);
          else ctx.lineTo(ix, iy);
        }
        ctx.closePath();
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawRoundBumpers(ctx: CanvasRenderingContext2D, hole: HoleDefinition, timeSec: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4.2);

    for (const b of hole.bumpers) {
      ctx.save();
      // Drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.arc(b.x + 3, b.y + 5, b.radius + 1, 0, Math.PI * 2);
      ctx.fill();

      // Outer neon ring
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 14 + pulse * 6;
      ctx.fillStyle = '#151836';
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = b.color;
      ctx.lineWidth = 4;
      ctx.stroke();

      // Inner luminous core ring
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius * 0.56, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = b.color;
      ctx.globalAlpha = 0.55 + pulse * 0.35;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius * 0.28, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  private drawOuterRails(ctx: CanvasRenderingContext2D, hole: HoleDefinition): void {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Dark outer bevel housing
    this.tracePolygon(ctx, hole.outerPolygon);
    ctx.strokeStyle = '#041c24';
    ctx.lineWidth = 14;
    ctx.stroke();

    // Glowing cyan/mint neon rail core
    ctx.shadowColor = 'rgba(46, 242, 213, 0.72)';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = '#2ef2d5';
    ctx.lineWidth = 6.2;
    ctx.stroke();

    // Crisp bright mint specular top highlight
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#d6fff8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Glowing corner rivets
    ctx.fillStyle = '#a7ffef';
    for (const pt of hole.outerPolygon) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawMovingGates(
    ctx: CanvasRenderingContext2D,
    hole: HoleDefinition,
    timeSec: number,
    gateSpeedMult: number,
  ): void {
    if (hole.movingGates.length === 0) return;

    for (const gate of hole.movingGates) {
      const pose = getGatePose(gate, timeSec, gateSpeedMult);
      const l = pose.cx - pose.halfW;
      const t = pose.cy - pose.halfH;

      ctx.save();

      // Subtle dashed travel rail on turf so player anticipates exact gate travel
      ctx.strokeStyle = 'rgba(251, 55, 120, 0.25)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(gate.startX - pose.halfW + 6, gate.startY);
      ctx.lineTo(gate.endX + pose.halfW - 6, gate.endY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath();
      ctx.roundRect(l + 3, t + 5, gate.width, gate.height, 6);
      ctx.fill();

      // Pulsing neon laser blocker body
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 9);
      ctx.shadowColor = '#fb3778';
      ctx.shadowBlur = 14 + pulse * 6;
      ctx.fillStyle = '#3b0921';
      ctx.beginPath();
      ctx.roundRect(l, t, gate.width, gate.height, 6);
      ctx.fill();

      ctx.strokeStyle = '#fb3778';
      ctx.lineWidth = 3.2;
      ctx.stroke();

      // Hot laser center filament
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffe4ec';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(l + 8, pose.cy);
      ctx.lineTo(l + gate.width - 8, pose.cy);
      ctx.stroke();

      // Glowing end emitter caps
      ctx.fillStyle = '#fda4af';
      ctx.beginPath();
      ctx.arc(l + 6, pose.cy, 3.2, 0, Math.PI * 2);
      ctx.arc(l + gate.width - 6, pose.cy, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  private getPowerColor(power: number): string {
    if (power < 0.35) return '#2ef2d5';
    if (power < 0.65) return '#a3e635';
    if (power < 0.85) return '#fbbf24';
    return '#fb3778';
  }

  private drawAimPreview(
    ctx: CanvasRenderingContext2D,
    ball: BallState,
    aim: AimPreview,
    timeSec: number,
  ): void {
    const color = this.getPowerColor(aim.power);

    ctx.save();

    // 1. Glowing circular power gauge around the ball
    const gaugeR = BALL_RADIUS + 14;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, gaugeR, 0, Math.PI * 2);
    ctx.stroke();

    const startA = aim.angle - Math.PI * aim.power;
    const endA = aim.angle + Math.PI * aim.power;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.strokeStyle = color;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, gaugeR, startA, endA);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 2. Dotted aim trajectory line + first bumper wall bounce preview
    const drawDottedSegment = (a: Vec2, b: Vec2, startAlpha: number, endAlpha: number, spacing: number) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 4) return;
      const ux = dx / len;
      const uy = dy / len;
      const march = (timeSec * 36) % spacing;

      for (let d = 14 + march; d < len - 4; d += spacing) {
        const t = d / len;
        const alpha = startAlpha + (endAlpha - startAlpha) * t;
        const r = 3.2 - t * 1.1;
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(a.x + ux * d, a.y + uy * d, Math.max(1.4, r), 0, Math.PI * 2);
        ctx.fill();

        // Crisp white dot center
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = alpha * 0.8;
        ctx.beginPath();
        ctx.arc(a.x + ux * d, a.y + uy * d, Math.max(0.8, r * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    if (aim.points.length >= 2) {
      drawDottedSegment(aim.points[0], aim.points[1], 0.96, 0.58, 15);
    }
    if (aim.points.length >= 3 && aim.bouncePoint) {
      // Glowing bounce impact marker on bumper rail
      ctx.save();
      ctx.translate(aim.bouncePoint.x, aim.bouncePoint.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.fillRect(-4.5, -4.5, 9, 9);
      ctx.restore();

      // Post-bounce reflected dotted line
      drawDottedSegment(aim.points[1], aim.points[2], 0.86, 0.24, 14);
    }

    // 3. Compact power percentage badge near the ball (opposite aim direction so it never blocks view)
    const badgeDist = 42;
    const bx = Math.max(46, Math.min(WORLD_W - 46, ball.x - Math.cos(aim.angle) * badgeDist));
    const by = Math.max(36, Math.min(WORLD_H - 26, ball.y - Math.sin(aim.angle) * badgeDist));
    const pctText = `${Math.round(aim.power * 100)}%`;

    ctx.fillStyle = 'rgba(4, 12, 22, 0.86)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bx - 24, by - 11, 48, 22, 11);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pctText, bx, by + 0.5);

    ctx.restore();
  }

  private drawBallTrail(ctx: CanvasRenderingContext2D, ball: BallState): void {
    const trail = ball.trail;
    if (trail.length < 2) return;

    ctx.save();
    for (let i = 1; i < trail.length; i++) {
      const t = i / trail.length;
      const p0 = trail[i - 1];
      const p1 = trail[i];
      ctx.strokeStyle = p1.boosted
        ? `rgba(251, 191, 36, ${t * 0.72})`
        : `rgba(94, 252, 232, ${t * 0.55})`;
      ctx.lineWidth = BALL_RADIUS * 1.45 * t;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawBall(ctx: CanvasRenderingContext2D, ball: BallState, timeSec: number, idlePulse: boolean): void {
    const shrink = ball.sinking ? Math.max(0, 1 - ball.sinkProgress * 0.88) : 1;
    if (shrink <= 0.05) return;

    ctx.save();
    ctx.translate(ball.x, ball.y);

    // Gentle idle beacon ring inviting player to pull back and putt
    if (idlePulse && !ball.sinking) {
      const pulse = (timeSec * 1.35) % 1;
      ctx.strokeStyle = `rgba(94, 252, 232, ${(1 - pulse) * 0.55})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, BALL_RADIUS + 3 + pulse * 14, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Soft offset shadow on putting green
    if (!ball.sinking) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.ellipse(2.5, 4.2, BALL_RADIUS * 0.96, BALL_RADIUS * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Apply visual-only squash & stretch + sink shrink
    ctx.rotate(ball.stretchAngle);
    ctx.scale(ball.scaleX * shrink, ball.scaleY * shrink);

    // Luminous halo around ball
    ctx.shadowColor = ball.onBoost ? 'rgba(251, 191, 36, 0.9)' : 'rgba(165, 243, 252, 0.85)';
    ctx.shadowBlur = ball.onBoost ? 16 : 11;

    const ballGrad = ctx.createRadialGradient(-3.2, -3.2, 1.2, 0, 0, BALL_RADIUS);
    ballGrad.addColorStop(0, '#ffffff');
    ballGrad.addColorStop(0.58, '#f0fdfa');
    ballGrad.addColorStop(1, '#99f6e4');
    ctx.fillStyle = ballGrad;
    ctx.beginPath();
    ctx.arc(0, 0, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    // Subtle specular gleam
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.arc(-3.2, -3.2, 2.7, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawJuice(ctx: CanvasRenderingContext2D, juice: JuiceSystem): void {
    // 1. Shockwave rings
    for (const r of juice.rings) {
      const t = 1 - r.life / r.maxLife;
      const easeOut = 1 - Math.pow(1 - t, 3);
      const radius = r.startR + (r.endR - r.startR) * easeOut;
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.lineWidth = r.lineWidth * (1 - t * 0.55);
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Sparks & confetti
    for (const p of juice.particles) {
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.fillStyle = p.color;
      if (p.shape === 'confetti') {
        ctx.rotate(p.rotation);
        ctx.fillRect(-p.size * 0.65, -p.size * 0.35, p.size * 1.3, p.size * 0.7);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * (0.4 + alpha * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. Eased floating score callouts
    for (const c of juice.callouts) {
      const progress = 1 - c.life / c.maxLife;
      const popScale = progress < 0.16 ? 0.6 + (progress / 0.16) * 0.52 : 1.0 + Math.max(0, (0.26 - progress) * 1.2);
      const alpha = progress > 0.72 ? Math.max(0, 1 - (progress - 0.72) / 0.28) : 1;

      ctx.save();
      ctx.translate(Math.max(96, Math.min(WORLD_W - 96, c.x)), Math.max(60, c.y));
      ctx.scale(popScale, popScale);
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.font = '900 22px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(3, 8, 16, 0.9)';
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);

      if (c.subtext) {
        ctx.font = '800 15px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.lineWidth = 4;
        ctx.strokeText(c.subtext, 0, 23);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(c.subtext, 0, 23);
      }

      ctx.restore();
    }
  }

  private drawScreenDragTether(ctx: CanvasRenderingContext2D, drag: DragVisualState): void {
    const rect = this.canvas.getBoundingClientRect();
    const sx = drag.startClientX - rect.left;
    const sy = drag.startClientY - rect.top;
    const ex = drag.curClientX - rect.left;
    const ey = drag.curClientY - rect.top;
    const color = this.getPowerColor(drag.power);

    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = color;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.arc(sx, sy, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ex, ey, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
