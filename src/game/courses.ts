import type { HoleDefinition, Vec2 } from './types';

export const WORLD_W = 540;
export const WORLD_H = 700;

function makeRectPoints(x: number, y: number, w: number, h: number): Vec2[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

function makeDiamondPoints(cx: number, cy: number, rx: number, ry: number): Vec2[] {
  return [
    { x: cx, y: cy - ry },
    { x: cx + rx, y: cy },
    { x: cx, y: cy + ry },
    { x: cx - rx, y: cy },
  ];
}

function makeChamferedRect(
  x: number,
  y: number,
  w: number,
  h: number,
  cTop: number,
  cBottom = cTop,
): Vec2[] {
  return [
    { x: x + cBottom, y: y + h },
    { x, y: y + h - cBottom },
    { x, y: y + cTop },
    { x: x + cTop, y },
    { x: x + w - cTop, y },
    { x: x + w, y: y + cTop },
    { x: x + w, y: y + h - cBottom },
    { x: x + w - cBottom, y: y + h },
  ];
}

export const COURSES: HoleDefinition[] = [
  // HOLE 1: Clean, welcoming Par 2 intro straight fairway
  {
    id: 1,
    name: 'Neon Welcome',
    subtitle: 'Clean emerald opening putt',
    par: 2,
    outerPolygon: makeChamferedRect(145, 80, 250, 540, 36, 22),
    tee: { x: 270, y: 535 },
    cup: { x: 270, y: 175 },
    obstacles: [],
    bumpers: [],
    boostPads: [],
    sandZones: [],
    movingGates: [],
    guideChevrons: [
      { x: 270, y: 440, angle: -Math.PI / 2 },
      { x: 270, y: 350, angle: -Math.PI / 2 },
      { x: 270, y: 260, angle: -Math.PI / 2 },
    ],
  },

  // HOLE 2: Banked 90-degree neon L-corner
  {
    id: 2,
    name: 'Cyan Bank',
    subtitle: '45° corner bank shot to the pin',
    par: 3,
    outerPolygon: [
      { x: 95, y: 620 },
      { x: 95, y: 221 },
      { x: 231, y: 85 },
      { x: 455, y: 85 },
      { x: 455, y: 235 },
      { x: 245, y: 235 },
      { x: 245, y: 620 },
    ],
    tee: { x: 170, y: 540 },
    cup: { x: 390, y: 160 },
    obstacles: [],
    bumpers: [],
    boostPads: [],
    sandZones: [],
    movingGates: [],
    guideChevrons: [
      { x: 170, y: 415, angle: -Math.PI / 2 },
      { x: 170, y: 280, angle: -Math.PI / 2 },
      { x: 278, y: 160, angle: 0 },
    ],
    openingAimTarget: { x: 170, y: 160 },
    openingAimDistance: 570,
  },

  // HOLE 3: Diamond Bumper Island
  {
    id: 3,
    name: 'Diamond Lounge',
    subtitle: 'Bank around the neon prism core',
    par: 3,
    outerPolygon: makeChamferedRect(95, 75, 350, 550, 40, 40),
    tee: { x: 270, y: 555 },
    cup: { x: 270, y: 145 },
    obstacles: [
      {
        points: makeDiamondPoints(270, 350, 62, 62),
        restitution: 0.96,
        kind: 'bumper',
        fillColor: '#251245',
        strokeColor: '#f43f97',
      },
    ],
    bumpers: [
      { x: 158, y: 225, radius: 18, restitution: 0.98, color: '#38bdf8' },
      { x: 382, y: 225, radius: 18, restitution: 0.98, color: '#38bdf8' },
    ],
    boostPads: [],
    sandZones: [],
    movingGates: [],
    openingAimTarget: { x: 132, y: 350 },
    openingAimDistance: 490,
  },

  // HOLE 4: Chevron Boost Runway + 45° Corner Deflector
  {
    id: 4,
    name: 'Turbo Lane',
    subtitle: 'Ride the chevron booster around the bend',
    par: 3,
    outerPolygon: [
      { x: 100, y: 625 },
      { x: 100, y: 196 },
      { x: 226, y: 70 },
      { x: 440, y: 70 },
      { x: 440, y: 625 },
    ],
    tee: { x: 168, y: 555 },
    cup: { x: 360, y: 142 },
    obstacles: [
      {
        points: makeRectPoints(238, 285, 202, 58),
        restitution: 0.85,
        kind: 'rail',
        fillColor: '#071c26',
        strokeColor: '#2ef2d5',
      },
    ],
    bumpers: [],
    boostPads: [
      {
        x: 124,
        y: 235,
        width: 88,
        height: 188,
        dx: 0,
        dy: -1,
        accel: 1240,
      },
    ],
    sandZones: [{ x: 365, y: 225, rx: 44, ry: 25 }],
    movingGates: [],
    openingAimTarget: { x: 168, y: 142 },
    openingAimDistance: 420,
  },

  // HOLE 5: Amber Plasma Sand S-Curve
  {
    id: 5,
    name: 'Amber Dunes',
    subtitle: 'Thread the S-bend clear of plasma sand',
    par: 3,
    outerPolygon: makeChamferedRect(88, 75, 364, 550, 32, 32),
    tee: { x: 165, y: 555 },
    cup: { x: 375, y: 132 },
    obstacles: [
      {
        points: makeRectPoints(268, 408, 184, 40),
        restitution: 0.86,
        kind: 'rail',
        fillColor: '#071c26',
        strokeColor: '#2ef2d5',
      },
      {
        points: makeRectPoints(88, 232, 184, 40),
        restitution: 0.86,
        kind: 'rail',
        fillColor: '#071c26',
        strokeColor: '#2ef2d5',
      },
    ],
    bumpers: [],
    boostPads: [],
    sandZones: [
      { x: 158, y: 350, rx: 46, ry: 34, rotation: -0.18 },
      { x: 382, y: 205, rx: 46, ry: 30, rotation: 0.18 },
    ],
    movingGates: [],
    openingAimTarget: { x: 220, y: 350 },
    openingAimDistance: 270,
  },

  // HOLE 6: Rhythmic Sliding Laser Gate
  {
    id: 6,
    name: 'Laser Gate',
    subtitle: 'Time the pulse past the sliding blocker',
    par: 3,
    outerPolygon: makeChamferedRect(115, 75, 310, 550, 30, 24),
    tee: { x: 270, y: 555 },
    cup: { x: 270, y: 140 },
    obstacles: [],
    bumpers: [],
    boostPads: [],
    sandZones: [
      { x: 166, y: 205, rx: 32, ry: 44 },
      { x: 374, y: 205, rx: 32, ry: 44 },
    ],
    movingGates: [
      {
        startX: 178,
        startY: 350,
        endX: 362,
        endY: 350,
        width: 110,
        height: 18,
        speed: 0.42,
        phaseOffset: 0,
        restitution: 0.88,
      },
    ],
    guideChevrons: [
      { x: 270, y: 455, angle: -Math.PI / 2 },
      { x: 270, y: 245, angle: -Math.PI / 2 },
    ],
  },

  // HOLE 7: Split Risk-Reward Tunnels
  {
    id: 7,
    name: 'Twin Tunnels',
    subtitle: 'Fast boosted left chute or safe right lane',
    par: 4,
    outerPolygon: makeChamferedRect(85, 70, 370, 560, 42, 28),
    tee: { x: 270, y: 565 },
    cup: { x: 270, y: 130 },
    obstacles: [
      {
        points: makeChamferedRect(205, 228, 110, 236, 20, 20),
        restitution: 0.86,
        kind: 'rail',
        fillColor: '#071c26',
        strokeColor: '#2ef2d5',
      },
    ],
    bumpers: [{ x: 368, y: 215, radius: 18, restitution: 0.96, color: '#f43f97' }],
    boostPads: [
      {
        x: 107,
        y: 262,
        width: 76,
        height: 170,
        dx: 0,
        dy: -1,
        accel: 1320,
      },
    ],
    sandZones: [{ x: 392, y: 360, rx: 40, ry: 52 }],
    movingGates: [
      {
        startX: 118,
        startY: 478,
        endX: 184,
        endY: 478,
        width: 56,
        height: 14,
        speed: 0.5,
        phaseOffset: 0.4,
        restitution: 0.88,
      },
    ],
    openingAimTarget: { x: 145, y: 430 },
    openingAimDistance: 360,
  },

  // HOLE 8: Pinball Arcade
  {
    id: 8,
    name: 'Pinball Arcade',
    subtitle: 'Ricochet off charged neon bumpers',
    par: 4,
    outerPolygon: makeChamferedRect(82, 70, 376, 560, 46, 36),
    tee: { x: 270, y: 568 },
    cup: { x: 270, y: 132 },
    obstacles: [],
    bumpers: [
      { x: 270, y: 395, radius: 24, restitution: 1.04, color: '#f43f97' },
      { x: 186, y: 292, radius: 22, restitution: 1.02, color: '#38bdf8' },
      { x: 354, y: 292, radius: 22, restitution: 1.02, color: '#38bdf8' },
    ],
    boostPads: [
      { x: 96, y: 312, width: 46, height: 126, dx: 0, dy: -1, accel: 1180 },
      { x: 398, y: 312, width: 46, height: 126, dx: 0, dy: -1, accel: 1180 },
    ],
    sandZones: [{ x: 270, y: 215, rx: 56, ry: 22 }],
    movingGates: [],
    openingAimTarget: { x: 119, y: 375 },
    openingAimDistance: 340,
  },

  // HOLE 9: Midnight Finale (Combines Diamond + Dual Laser Gates + Boost Pads + Plasma Sand)
  {
    id: 9,
    name: 'Midnight Finale',
    subtitle: 'Master every neon hazard for the Tour Crown',
    par: 4,
    outerPolygon: makeChamferedRect(82, 68, 376, 564, 46, 34),
    tee: { x: 270, y: 578 },
    cup: { x: 270, y: 120 },
    obstacles: [
      {
        points: makeDiamondPoints(270, 468, 42, 42),
        restitution: 0.96,
        kind: 'bumper',
        fillColor: '#251245',
        strokeColor: '#f43f97',
      },
    ],
    bumpers: [],
    boostPads: [
      { x: 110, y: 196, width: 64, height: 102, dx: 0.34, dy: -0.94, accel: 1160 },
      { x: 366, y: 196, width: 64, height: 102, dx: -0.34, dy: -0.94, accel: 1160 },
    ],
    sandZones: [{ x: 270, y: 244, rx: 46, ry: 26 }],
    movingGates: [
      {
        startX: 132,
        startY: 350,
        endX: 222,
        endY: 350,
        width: 78,
        height: 16,
        speed: 0.44,
        phaseOffset: 0,
        restitution: 0.88,
      },
      {
        startX: 408,
        startY: 350,
        endX: 318,
        endY: 350,
        width: 78,
        height: 16,
        speed: 0.44,
        phaseOffset: 0,
        restitution: 0.88,
      },
    ],
    openingAimTarget: { x: 150, y: 420 },
    openingAimDistance: 360,
  },
];
