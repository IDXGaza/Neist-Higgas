import { SkinId } from '../types/game';

export type FPAnimState =
  | 'idle'
  | 'run'
  | 'sprint'
  | 'jump'
  | 'slide'
  | 'punch'
  | 'grab'
  | 'itemThrow'
  | 'itemAim'
  | 'itemSlam'
  | 'carryIdle'
  | 'carryRun'
  | 'carrySprint'
  | 'getup'
  | 'ability';

export type FPPoseKey = 'relaxed' | 'open_palm' | 'fist' | 'grab_claw' | 'wand_hold';

export interface FPAnimSpec {
  state: FPAnimState;
  label: string;
  durationSec: number;
  fps: number;
  cellSize: number; // kept 512 for compatibility with pose frame metrics
  loop: boolean;
}

export const FP_ANIM_SPECS: Record<FPAnimState, FPAnimSpec> = {
  idle: { state: 'idle', label: 'Idle', durationSec: 1.4, fps: 14, cellSize: 512, loop: true },
  run: { state: 'run', label: 'Run', durationSec: 0.56, fps: 14, cellSize: 512, loop: true },
  sprint: { state: 'sprint', label: 'Sprint', durationSec: 0.44, fps: 16, cellSize: 512, loop: true },
  jump: { state: 'jump', label: 'Jump', durationSec: 0.55, fps: 14, cellSize: 512, loop: false },
  slide: { state: 'slide', label: 'Slide', durationSec: 0.65, fps: 14, cellSize: 512, loop: true },
  punch: { state: 'punch', label: 'Punch', durationSec: 0.36, fps: 16, cellSize: 512, loop: false },
  grab: { state: 'grab', label: 'Grab', durationSec: 0.38, fps: 16, cellSize: 512, loop: false },
  itemThrow: { state: 'itemThrow', label: 'Item Throw', durationSec: 0.4, fps: 16, cellSize: 512, loop: false },
  itemAim: { state: 'itemAim', label: 'Item Aim', durationSec: 0.45, fps: 14, cellSize: 512, loop: false },
  itemSlam: { state: 'itemSlam', label: 'Item Slam', durationSec: 0.44, fps: 16, cellSize: 512, loop: false },
  carryIdle: { state: 'carryIdle', label: 'Carry Idle', durationSec: 1.2, fps: 12, cellSize: 512, loop: true },
  carryRun: { state: 'carryRun', label: 'Carry Run', durationSec: 0.58, fps: 14, cellSize: 512, loop: true },
  carrySprint: { state: 'carrySprint', label: 'Carry Sprint', durationSec: 0.46, fps: 16, cellSize: 512, loop: true },
  getup: { state: 'getup', label: 'Get Up', durationSec: 0.6, fps: 16, cellSize: 512, loop: false },
  ability: { state: 'ability', label: 'Ability', durationSec: 0.42, fps: 16, cellSize: 512, loop: false },
};

export const ALL_FP_ANIM_STATES = Object.keys(FP_ANIM_SPECS) as FPAnimState[];

export interface FPLockedHandSet {
  left: Record<FPPoseKey, string>;
  right: Record<FPPoseKey, string>;
  qualityScores: Record<string, number>;
}

export interface FPQAPoseReport {
  poseKey: string;
  passed: boolean;
  score: number;
  fallbackUsed: boolean;
  fringingRatio: number;
  strayArtifactRatio: number;
  scaleDrift: number;
  aspectPassCount: number;
  bgPassCount: number;
}

export interface FPQAAnimSummary {
  skinId: SkinId;
  overallScore: number;
  passedPoses: number;
  totalPoses: number;
  passedStates: number;
  totalStates: number;
  paletteHex: string[];
  keyColorHex: string;
  keyContrastDeltaE: number;
  fallbackCount: number;
  poseReports: FPQAPoseReport[];
}

export interface HandQualityReport {
  passed: boolean;
  score: number;
  touchesBorder: boolean;
  strayArtifactRatio: number;
  fringingRatio: number;
  bottomAnchorOk: boolean;
  paddingOk: boolean;
  paletteDistance: number;
  scaleDrift: number;
  bboxDiagRatio: number;
}

export type LabTuple = [number, number, number];

export function rgbToLab(r: number, g: number, b: number): LabTuple {
  const srgb = [r / 255, g / 255, b / 255].map((v) =>
    v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4),
  );
  const x = (srgb[0] * 0.4124564 + srgb[1] * 0.3575761 + srgb[2] * 0.1804375) / 0.95047;
  const y = (srgb[0] * 0.2126729 + srgb[1] * 0.7151522 + srgb[2] * 0.072175) / 1.0;
  const z = (srgb[0] * 0.0193339 + srgb[1] * 0.119192 + srgb[2] * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labDeltaE(a: LabTuple, b: LabTuple): number {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

/**
 * Deterministic 12-color k-means RGB/Lab palette extractor over non-transparent pixels.
 */
export function extractKMeansLabPalette(
  rgba: Uint8ClampedArray,
  k = 12,
): Array<{ rgb: [number, number, number]; lab: LabTuple }> {
  const samples: Array<[number, number, number]> = [];
  const step = Math.max(4, Math.floor(rgba.length / (4 * 900)) * 4);
  for (let i = 0; i < rgba.length; i += step) {
    if (rgba[i + 3] > 180) {
      samples.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
    }
  }
  if (samples.length === 0) {
    return [[240, 240, 240]].map((rgb) => ({ rgb: rgb as [number, number, number], lab: rgbToLab(240, 240, 240) }));
  }

  const centroids: Array<[number, number, number]> = [];
  for (let c = 0; c < k; c++) {
    const idx = Math.floor((c / k) * samples.length);
    centroids.push([...samples[Math.min(samples.length - 1, idx)]]);
  }

  const sums = new Array(k).fill(0).map(() => [0, 0, 0, 0]);
  for (let iter = 0; iter < 5; iter++) {
    for (let c = 0; c < k; c++) sums[c] = [0, 0, 0, 0];
    for (let s = 0; s < samples.length; s++) {
      const [r, g, b] = samples[s];
      let bestC = 0;
      let bestD = 1e9;
      for (let c = 0; c < k; c++) {
        const cr = centroids[c][0] - r;
        const cg = centroids[c][1] - g;
        const cb = centroids[c][2] - b;
        const d = cr * cr + cg * cg + cb * cb;
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      sums[bestC][0] += r;
      sums[bestC][1] += g;
      sums[bestC][2] += b;
      sums[bestC][3] += 1;
    }
    for (let c = 0; c < k; c++) {
      const cnt = sums[c][3];
      if (cnt > 0) {
        centroids[c][0] = Math.round(sums[c][0] / cnt);
        centroids[c][1] = Math.round(sums[c][1] / cnt);
        centroids[c][2] = Math.round(sums[c][2] / cnt);
      }
    }
  }

  return centroids.map((rgb) => ({ rgb, lab: rgbToLab(rgb[0], rgb[1], rgb[2]) }));
}

export function computeHighContrastKeyColor(
  palette: Array<{ rgb: [number, number, number]; lab: LabTuple }>,
): { rgb: [number, number, number]; hex: string; minDeltaE: number } {
  const candidates: Array<{ rgb: [number, number, number]; hex: string }> = [
    { rgb: [255, 0, 170], hex: '#ff00aa' },
    { rgb: [0, 238, 68], hex: '#00ee44' },
    { rgb: [0, 229, 255], hex: '#00e5ff' },
    { rgb: [20, 72, 255], hex: '#1448ff' },
    { rgb: [255, 196, 0], hex: '#ffc400' },
  ];
  let best = candidates[0];
  let bestMinDe = -1;
  for (const cand of candidates) {
    const candLab = rgbToLab(cand.rgb[0], cand.rgb[1], cand.rgb[2]);
    let minDe = 999;
    for (const p of palette) {
      const de = labDeltaE(candLab, p.lab);
      if (de < minDe) minDe = de;
    }
    if (minDe > bestMinDe) {
      bestMinDe = minDe;
      best = cand;
    }
  }
  return { ...best, minDeltaE: Math.round(bestMinDe * 10) / 10 };
}

export const LOCKED_CHAR_PALETTES: Record<SkinId, Array<[number, number, number]>> = {
  char_1: [
    [245, 185, 130], // tan skin
    [249, 115, 22], // orange swim ring
    [250, 204, 21], // yellow trim
    [20, 20, 28], // black outline
  ],
  char_2: [
    [28, 28, 36], // matte black wrap
    [55, 65, 81], // dark grey wrap folds
    [239, 68, 68], // red mismatched tape
    [250, 204, 21], // yellow tape
    [242, 192, 148], // bare fingertips
  ],
  char_3: [
    [148, 163, 184], // silver steel
    [203, 213, 225], // steel highlight
    [180, 83, 9], // copper/rust band
    [234, 88, 12], // orange rivet accent
    [20, 20, 28],
  ],
  char_4: [
    [34, 197, 94], // pickle green
    [22, 163, 74], // deep pickle bump
    [246, 189, 150], // hand skin
    [20, 20, 28],
  ],
  char_5: [
    [250, 204, 21], // yellow rubber glove
    [248, 250, 252], // lab coat white
    [56, 189, 248], // spark blue
    [71, 85, 105], // scorched cuff
  ],
  char_6: [
    [214, 155, 112], // tan muscular forearm
    [248, 250, 252], // white feather wrist cuff
    [249, 115, 22], // orange webbed glove
    [244, 114, 182], // pink tutu trim
  ],
  char_7: [
    [132, 204, 22], // lime alien skin
    [190, 242, 100], // bright bulb tip
    [126, 34, 206], // purple hoodie cuff
    [45, 212, 191], // teal trim
  ],
  char_8: [
    [59, 130, 246], // blue bathrobe sleeve
    [147, 197, 253], // light blue highlight
    [245, 194, 155], // bare skin hand
    [250, 204, 21], // star wand yellow
  ],
};

/**
 * Automatic build-time quality gate for extracted transparent hand sprites.
 * Checks border-touching, stray disconnected islands, white background fringing,
 * bottom-anchor centering, 8% clean padding, palette adherence, and bbox scale drift <= 12%.
 */
export function evaluateHandSpriteQuality(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  targetPalette: Array<[number, number, number]>,
  referenceDiagRatio?: number,
): HandQualityReport {
  const total = width * height;
  let fgCount = 0;
  let touchesBorder = false;
  let fringeCount = 0;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  let palDistSum = 0;
  let palSamples = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      const a = rgba[p + 3];
      if (a <= 20) continue;

      fgCount += 1;
      if (x < 2 || x >= width - 2 || y < 2 || y >= height - 2) {
        touchesBorder = true;
      }
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];

      if (r > 228 && g > 228 && b > 228 && a > 25 && a < 245) {
        fringeCount += 1;
      }

      // Skip dark ink outline when scoring palette color match
      if (a > 180 && r + g + b > 110) {
        let bestD = 999;
        for (const [pr, pg, pb] of targetPalette) {
          const d = Math.hypot(r - pr, g - pg, b - pb);
          if (d < bestD) bestD = d;
        }
        palDistSum += bestD;
        palSamples += 1;
      }
    }
  }

  if (fgCount < total * 0.015 || maxX < minX || maxY < minY) {
    return {
      passed: false,
      score: 0,
      touchesBorder: true,
      strayArtifactRatio: 1,
      fringingRatio: 1,
      bottomAnchorOk: false,
      paddingOk: false,
      paletteDistance: 999,
      scaleDrift: 1,
      bboxDiagRatio: 0,
    };
  }

  // Connected component analysis for stray artifacts
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let largestComp = 0;
  for (let i = 0; i < total; i++) {
    if (visited[i] || rgba[i * 4 + 3] <= 20) continue;
    let head = 0;
    let tail = 0;
    visited[i] = 1;
    queue[tail++] = i;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % width;
      const cy = (cur - cx) / width;
      const neighbors = [
        cx > 0 ? cur - 1 : -1,
        cx < width - 1 ? cur + 1 : -1,
        cy > 0 ? cur - width : -1,
        cy < height - 1 ? cur + width : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && !visited[n] && rgba[n * 4 + 3] > 20) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }
    if (tail > largestComp) largestComp = tail;
  }

  const strayArtifactRatio = Math.max(0, (fgCount - largestComp) / Math.max(1, fgCount));
  const fringingRatio = fringeCount / Math.max(1, fgCount);

  // Padding >= 8% on left/right/top and >= 4% bottom anchor zone
  const padX = Math.floor(width * 0.075);
  const padTop = Math.floor(height * 0.075);
  const padBot = Math.floor(height * 0.05);
  const paddingOk =
    minX >= padX &&
    maxX <= width - 1 - padX &&
    minY >= padTop &&
    maxY <= height - 1 - padBot;

  // Bottom anchor centering check (wrist base sits in bottom 25% near center X)
  let wristSumX = 0;
  let wristCount = 0;
  const wristBandTop = Math.floor(minY + (maxY - minY) * 0.72);
  for (let y = wristBandTop; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (rgba[(y * width + x) * 4 + 3] > 30) {
        wristSumX += x;
        wristCount += 1;
      }
    }
  }
  const wristCx = wristCount > 0 ? wristSumX / wristCount : (minX + maxX) * 0.5;
  const bottomAnchorOk =
    maxY >= height * 0.72 &&
    Math.abs(wristCx - width * 0.5) <= width * 0.2;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const bboxDiagRatio = Math.hypot(bw, bh) / Math.hypot(width, height);
  const scaleDrift =
    referenceDiagRatio && referenceDiagRatio > 0
      ? Math.abs(bboxDiagRatio - referenceDiagRatio) / referenceDiagRatio
      : 0;

  const paletteDistance = palSamples > 0 ? palDistSum / palSamples : 0;

  const passed =
    !touchesBorder &&
    strayArtifactRatio <= 0.035 &&
    fringingRatio <= 0.08 &&
    bottomAnchorOk &&
    paddingOk &&
    paletteDistance <= 86 &&
    scaleDrift <= 0.12;

  let score = 100;
  if (touchesBorder) score -= 40;
  if (!paddingOk) score -= 22;
  if (!bottomAnchorOk) score -= 18;
  score -= Math.min(25, strayArtifactRatio * 400);
  score -= Math.min(20, fringingRatio * 180);
  score -= Math.min(20, Math.max(0, paletteDistance - 55) * 0.5);
  score -= Math.min(20, Math.max(0, scaleDrift - 0.06) * 140);

  return {
    passed,
    score: Math.max(0, score),
    touchesBorder,
    strayArtifactRatio,
    fringingRatio,
    bottomAnchorOk,
    paddingOk,
    paletteDistance,
    scaleDrift,
    bboxDiagRatio,
  };
}

export interface FPHandTransform {
  pose: FPPoseKey;
  x: number; // relative to center, in ortho half-height units (-0.9..+0.9)
  y: number; // relative to bottom screen edge (-1.0)
  rot: number; // radians
  scaleX: number;
  scaleY: number;
}

export interface FPKeyframeFrame {
  left: FPHandTransform;
  right: FPHandTransform;
  carryGlow: boolean;
  impactStar?: { x: number; y: number; scale: number };
}

function easeOutCubic(t: number): number {
  const inv = 1 - Math.max(0, Math.min(1, t));
  return 1 - inv * inv * inv;
}

function easeOutBack(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/**
 * Pure keyframed transform animation evaluator driving all 15 1P animation states
 * using separated Left & Right key-pose sprites anchored wrist-to-elbow at bottom of screen.
 * Playback cadence scales naturally with the 16 / 18 u/s speeds.
 */
export function evaluateFPKeyframeRig(
  skinId: SkinId,
  state: FPAnimState,
  normTime: number,
  horizSpeed = 0,
): FPKeyframeFrame {
  const t = Math.max(0, Math.min(1, normTime));
  const phase = t * Math.PI * 2;
  const wobbleMult = skinId === 'char_3' ? 1.32 : skinId === 'char_1' ? 1.2 : 1.0;
  const stubby = skinId === 'char_4' ? 0.84 : skinId === 'char_6' ? 1.06 : 1.0;

  // Base resting forearm-bottom positions
  const left: FPHandTransform = {
    pose: 'relaxed',
    x: -0.52,
    y: -0.06,
    rot: -0.1,
    scaleX: 0.72 * stubby,
    scaleY: 0.72 * stubby,
  };
  const right: FPHandTransform = {
    pose: skinId === 'char_8' ? 'wand_hold' : 'relaxed',
    x: 0.52,
    y: -0.06,
    rot: 0.1,
    scaleX: 0.72 * stubby,
    scaleY: 0.72 * stubby,
  };
  let carryGlow = false;
  let impactStar: FPKeyframeFrame['impactStar'];

  const speedFactor = horizSpeed > 1 ? Math.max(0.82, Math.min(1.18, horizSpeed / 16)) : 1;

  switch (state) {
    case 'idle': {
      const breath = Math.sin(phase) * 0.024 * wobbleMult;
      left.y += breath;
      right.y -= breath * 0.65;
      left.rot += Math.sin(phase) * 0.04 * wobbleMult;
      right.rot -= Math.sin(phase) * 0.04 * wobbleMult;
      break;
    }

    case 'run': {
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      const amp = 0.075 * speedFactor * wobbleMult;
      left.pose = 'fist';
      right.pose = skinId === 'char_8' ? 'wand_hold' : 'fist';
      left.x = -0.5 + c * 0.04;
      left.y = -0.09 + s * amp;
      left.rot = -0.18 - s * 0.14 * wobbleMult;
      left.scaleY = (0.71 + Math.max(0, s) * 0.05) * stubby;
      left.scaleX = (0.71 - Math.max(0, s) * 0.02) * stubby;

      right.x = 0.5 - c * 0.04;
      right.y = -0.09 - s * amp;
      right.rot = 0.18 - s * 0.14 * wobbleMult;
      right.scaleY = (0.71 + Math.max(0, -s) * 0.05) * stubby;
      right.scaleX = (0.71 - Math.max(0, -s) * 0.02) * stubby;
      break;
    }

    case 'sprint': {
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      const amp = 0.125 * speedFactor * wobbleMult;
      left.pose = 'open_palm';
      right.pose = skinId === 'char_8' ? 'wand_hold' : 'open_palm';
      left.x = -0.49 + c * 0.065;
      left.y = -0.04 + s * amp;
      left.rot = -0.22 - s * 0.18;
      left.scaleX = (0.74 + Math.max(0, s) * 0.08) * stubby;
      left.scaleY = (0.76 + Math.max(0, s) * 0.1) * stubby;

      right.x = 0.49 - c * 0.065;
      right.y = -0.04 - s * amp;
      right.rot = 0.22 - s * 0.18;
      right.scaleX = (0.74 + Math.max(0, -s) * 0.08) * stubby;
      right.scaleY = (0.76 + Math.max(0, -s) * 0.1) * stubby;
      break;
    }

    case 'jump': {
      const arc = Math.sin(easeOutCubic(Math.min(1, t * 1.4)) * Math.PI * 0.65);
      left.pose = 'open_palm';
      right.pose = skinId === 'char_8' ? 'wand_hold' : 'open_palm';
      left.x = -0.54 - arc * 0.05;
      left.y = -0.08 + arc * 0.15;
      left.rot = -0.22 - arc * 0.14;
      left.scaleY = (0.72 + arc * 0.07) * stubby;
      left.scaleX = (0.72 - arc * 0.03) * stubby;

      right.x = 0.54 + arc * 0.05;
      right.y = -0.08 + arc * 0.15;
      right.rot = 0.22 + arc * 0.14;
      right.scaleY = (0.72 + arc * 0.07) * stubby;
      right.scaleX = (0.72 - arc * 0.03) * stubby;
      break;
    }

    case 'slide': {
      const jitter = Math.sin(phase) * 0.018;
      left.pose = 'open_palm';
      right.pose = skinId === 'char_8' ? 'wand_hold' : 'relaxed';
      left.x = -0.46;
      left.y = -0.12 + jitter;
      left.rot = -0.34;
      left.scaleX = 0.72 * stubby;
      left.scaleY = 0.66 * stubby;

      right.x = 0.56;
      right.y = -0.15 - jitter;
      right.rot = 0.36;
      right.scaleX = 0.7 * stubby;
      right.scaleY = 0.65 * stubby;
      break;
    }

    case 'punch': {
      let thrust = 0;
      if (t < 0.2) {
        // Windup pull back
        thrust = -(t / 0.2) * 0.35;
      } else if (t < 0.52) {
        // Snap forward with spring overshoot
        thrust = easeOutBack((t - 0.2) / 0.32);
      } else {
        // Recover cleanly
        thrust = 1 - easeOutCubic((t - 0.52) / 0.48);
      }

      left.pose = 'fist';
      left.x = -0.58 - Math.max(0, thrust) * 0.05;
      left.y = -0.1 - Math.max(0, thrust) * 0.04;
      left.rot = -0.18 - Math.max(0, thrust) * 0.05;

      right.pose = 'fist';
      right.x = 0.48 - thrust * 0.26;
      right.y = -0.05 + thrust * 0.17;
      right.rot = 0.12 + Math.max(0, thrust) * 0.2 - Math.max(0, -thrust) * 0.18;
      right.scaleX = (0.74 + Math.max(0, thrust) * 0.32) * stubby;
      right.scaleY = (0.74 + Math.max(0, thrust) * 0.34) * stubby;
      if (thrust > 0.5) {
        impactStar = { x: right.x - 0.08, y: -0.22 + thrust * 0.2, scale: 0.26 * thrust };
      }
      break;
    }

    case 'grab': {
      const reach = Math.sin(t * Math.PI);
      const snapped = t > 0.56;
      left.pose = snapped ? 'grab_claw' : 'open_palm';
      right.pose = snapped ? 'grab_claw' : 'open_palm';
      left.x = -0.46 + reach * 0.15;
      left.y = -0.05 + reach * 0.22;
      left.rot = -0.16 - reach * 0.22;
      left.scaleX = (0.74 + reach * 0.18) * stubby;
      left.scaleY = (0.74 + reach * 0.18) * stubby;

      right.x = 0.46 - reach * 0.15;
      right.y = -0.05 + reach * 0.22;
      right.rot = 0.16 + reach * 0.22;
      right.scaleX = (0.74 + reach * 0.18) * stubby;
      right.scaleY = (0.74 + reach * 0.18) * stubby;
      break;
    }

    case 'itemThrow': {
      const flick = Math.sin(t * Math.PI);
      const snap = easeOutCubic(t);
      left.pose = 'relaxed';
      left.x = -0.56;
      left.y = -0.1;
      right.pose = t < 0.45 ? 'grab_claw' : 'open_palm';
      right.x = 0.52 - flick * 0.18;
      right.y = -0.02 + flick * 0.16;
      right.rot = -0.12 + snap * 0.46;
      right.scaleX = (0.74 + flick * 0.22) * stubby;
      right.scaleY = (0.74 + flick * 0.24) * stubby;
      break;
    }

    case 'itemAim': {
      const recoil = t > 0.5 ? Math.sin(((t - 0.5) / 0.5) * Math.PI) : 0;
      left.pose = 'grab_claw';
      right.pose = skinId === 'char_8' ? 'wand_hold' : 'grab_claw';
      left.x = -0.36;
      left.y = -0.02 - recoil * 0.05;
      left.rot = -0.18;
      right.x = 0.36;
      right.y = -0.02 - recoil * 0.06;
      right.rot = 0.18;
      right.scaleY = (0.74 - recoil * 0.06) * stubby;
      right.scaleX = (0.74 + recoil * 0.05) * stubby;
      break;
    }

    case 'itemSlam': {
      const slam = t < 0.35 ? -(t / 0.35) * 0.45 : easeOutBack((t - 0.35) / 0.35);
      const decay = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      const val = slam * decay;
      left.pose = 'fist';
      right.pose = 'fist';
      left.x = -0.44;
      left.y = 0.04 - val * 0.18;
      left.rot = -0.18 - Math.max(0, val) * 0.2;
      left.scaleX = (0.76 + Math.max(0, val) * 0.2) * stubby;
      left.scaleY = (0.76 - Math.max(0, val) * 0.08) * stubby;

      right.x = 0.44;
      right.y = 0.04 - val * 0.18;
      right.rot = 0.18 + Math.max(0, val) * 0.2;
      right.scaleX = (0.76 + Math.max(0, val) * 0.2) * stubby;
      right.scaleY = (0.76 - Math.max(0, val) * 0.08) * stubby;
      if (val > 0.45) {
        impactStar = { x: 0, y: -0.48, scale: 0.34 * val };
      }
      break;
    }

    case 'carryIdle': {
      carryGlow = true;
      const bob = Math.sin(phase) * 0.02;
      left.pose = 'grab_claw';
      right.pose = 'grab_claw';
      left.x = -0.34;
      left.y = -0.06 + bob;
      left.rot = -0.22;
      right.x = 0.34;
      right.y = -0.06 + bob;
      right.rot = 0.22;
      break;
    }

    case 'carryRun': {
      carryGlow = true;
      const bob = Math.sin(phase) * 0.052 * speedFactor;
      const sway = Math.cos(phase) * 0.03;
      left.pose = 'grab_claw';
      right.pose = 'grab_claw';
      left.x = -0.34 + sway;
      left.y = -0.05 + bob;
      left.rot = -0.22 - sway * 1.1;
      right.x = 0.34 + sway;
      right.y = -0.05 - bob * 0.35;
      right.rot = 0.22 - sway * 1.1;
      break;
    }

    case 'carrySprint': {
      carryGlow = true;
      const bob = Math.sin(phase) * 0.078 * speedFactor;
      const sway = Math.cos(phase) * 0.048;
      left.pose = 'grab_claw';
      right.pose = 'grab_claw';
      left.x = -0.33 + sway;
      left.y = -0.02 + bob;
      left.rot = -0.25 - sway * 1.3;
      right.x = 0.33 + sway;
      right.y = -0.02 - bob * 0.3;
      right.rot = 0.25 - sway * 1.3;
      break;
    }

    case 'getup': {
      // Push off the ground with open palms (t=0..0.42), then lift back up to resting stance (t=0.42..1.0)
      if (t < 0.42) {
        const push = Math.sin((t / 0.42) * Math.PI * 0.85);
        left.pose = 'open_palm';
        right.pose = 'open_palm';
        left.x = -0.46 - push * 0.08;
        left.y = -0.15 - push * 0.06;
        left.rot = -0.14 - push * 0.06;
        left.scaleX = 0.82 * stubby;
        left.scaleY = 0.72 * stubby;

        right.x = 0.46 + push * 0.08;
        right.y = -0.15 - push * 0.06;
        right.rot = 0.14 + push * 0.06;
        right.scaleX = 0.82 * stubby;
        right.scaleY = 0.72 * stubby;
      } else {
        const lift = easeOutCubic((t - 0.42) / 0.58);
        left.pose = lift < 0.55 ? 'open_palm' : 'relaxed';
        right.pose = lift < 0.55 ? 'open_palm' : skinId === 'char_8' ? 'wand_hold' : 'relaxed';
        left.x = -0.52 + (1 - lift) * 0.06;
        left.y = -0.18 + lift * 0.12;
        left.rot = -0.16 + lift * 0.06;
        left.scaleX = (0.8 - lift * 0.08) * stubby;
        left.scaleY = 0.72 * stubby;

        right.x = 0.52 - (1 - lift) * 0.06;
        right.y = -0.18 + lift * 0.12;
        right.rot = 0.16 - lift * 0.06;
        right.scaleX = (0.8 - lift * 0.08) * stubby;
        right.scaleY = 0.72 * stubby;
      }
      break;
    }

    case 'ability': {
      const surge = t < 0.25 ? -(t / 0.25) * 0.25 : easeOutBack(Math.min(1, (t - 0.25) / 0.45));
      const settle = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      const val = surge * settle;
      left.pose = 'open_palm';
      right.pose = skinId === 'char_8' ? 'wand_hold' : 'grab_claw';
      left.x = -0.46 + val * 0.14;
      left.y = -0.05 + val * 0.17;
      left.rot = -0.18 - Math.max(0, val) * 0.16;
      left.scaleX = (0.74 + Math.max(0, val) * 0.22) * stubby;
      left.scaleY = (0.74 + Math.max(0, val) * 0.25) * stubby;

      right.x = 0.46 - val * 0.14;
      right.y = -0.05 + val * 0.18;
      right.rot = 0.18 + Math.max(0, val) * 0.16;
      right.scaleX = (0.76 + Math.max(0, val) * 0.24) * stubby;
      right.scaleY = (0.76 + Math.max(0, val) * 0.27) * stubby;
      if (val > 0.45) {
        impactStar = { x: 0, y: -0.2 + val * 0.18, scale: 0.28 * val };
      }
      break;
    }
  }

  return { left, right, carryGlow, impactStar };
}

/**
 * Verifies that both first-person arms remain within visible margins, properly
 * anchored to the bottom edge, and unclipped at the sides/top across target aspect ratios.
 */
export function evaluateFPFrameGeometryMargins(
  frame: FPKeyframeFrame,
  aspect: number,
): { passed: boolean; minSideMarginPct: number; bottomAnchorOk: boolean } {
  const safeAspect = Math.max(0.6, aspect);
  const aspectScale = Math.min(1.0, safeAspect * 0.62);
  const xSpread = Math.min(1.05, safeAspect * 0.72);

  let minSideMargin = 1;
  let bottomAnchorOk = true;
  let topClearOk = true;

  for (const hand of [frame.left, frame.right]) {
    const cx = hand.x * xSpread;
    const baseY = -1.02 + hand.y;
    const w = hand.scaleX * aspectScale;
    const h = hand.scaleY * aspectScale;
    const leftEdge = cx - w * 0.5;
    const rightEdge = cx + w * 0.5;
    const topEdge = baseY + h;

    const sideMarginLeft = (leftEdge + safeAspect) / (safeAspect * 2);
    const sideMarginRight = (safeAspect - rightEdge) / (safeAspect * 2);
    minSideMargin = Math.min(minSideMargin, sideMarginLeft, sideMarginRight);
    if (baseY > -0.82 || topEdge < -0.78) bottomAnchorOk = false;
    if (topEdge > 0.92) topClearOk = false;
  }

  return {
    passed: minSideMargin >= 0.02 && bottomAnchorOk && topClearOk,
    minSideMarginPct: Math.round(minSideMargin * 1000) / 10,
    bottomAnchorOk,
  };
}

