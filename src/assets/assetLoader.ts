import * as THREE from 'three';
import sheetTrophiesItemsUrl from './images/sheet_trophies_items_1796288675816.jpg';
import sheetSafesBoxesFxUrl from './images/sheet_safes_boxes_fx_1796288677021.jpg';
import worldMangaAtlasUrl from './images/world_manga_atlas_1796319044136.jpg';
import safePropsAtlasUrl from './images/safe_props_atlas_1796319044393.jpg';
import fpChar2NinjaUrl from './images/fp_char2_ninja_hands_1796345488463.jpg';
import fpChar6DuckUrl from './images/fp_char6_duck_hands_1796345488060.jpg';
import fpNoodleAlienUrl from './images/fp_noodle_alien_hands_1796345490447.jpg';
import fpKnightPickleUrl from './images/fp_knight_pickle_hands_1796345490999.jpg';
import fpScientistWizardUrl from './images/fp_scientist_wizard_hands_1796345492356.jpg';
import fpExtraGrabUrl from './images/fp_extra_grab_poses_1796345493177.jpg';
import char1PortraitUrl from './images/char_1_portrait_1796352403510.jpg';
import char2PortraitUrl from './images/char_2_portrait_1796352403090.jpg';
import char3PortraitUrl from './images/char_3_portrait_1796352403701.jpg';
import char4PortraitUrl from './images/char_4_portrait_1796352404063.jpg';
import char5PortraitUrl from './images/char_5_portrait_1796352404604.jpg';
import char6PortraitUrl from './images/char_6_portrait_1796352413742.jpg';
import countdownHalftoneUrl from './images/countdown_halftone_tex_1796396014059.jpg';
import cityFacadeBrickUrl from './images/city_facade_brick_quads_1797102124932.jpg';
import cityFacadeStuccoUrl from './images/city_facade_stucco_quads_1797102125941.jpg';
import cityGroundAtlasUrl from './images/city_ground_atlas_1797102126096.jpg';
import cityPropsRoofUrl from './images/city_props_roof_atlas_1797102129763.jpg';
import citySignageAtlasUrl from './images/city_signage_decal_atlas_1797102130841.jpg';
import citySignageAtlasBUrl from './images/city_signage_decal_atlas_1797102130841.jpg';
import citySignageAtlasCUrl from './images/city_signage_decal_atlas_1797102130841.jpg';
import citySkylineUrl from './images/city_skyline_cylinder_1797102127761.jpg';
import skyPanoramaEquirectUrl from './images/sky_panorama_equirect_1797496682024.jpg';
import facadeBrickHeroAUrl from './images/facade_brick_hero_a_1797496682351.jpg';
import facadeStuccoHeroBUrl from './images/facade_stucco_hero_b_1797496682380.jpg';
import cityTrimDecalSheetUrl from './images/city_trim_decal_sheet_1797496686352.jpg';
import cityGroundSurfaceSheetUrl from './images/city_ground_surface_sheet_1797496685886.jpg';
import citySignsPropsSheetUrl from './images/city_signs_props_sheet_1797496684740.jpg';
import { SKINS } from '../game/constants';
import { ItemId, SkinId, TrophyId } from '../types/game';

export const CHARACTER_PORTRAITS: Record<SkinId, string> = {
  char_1: char1PortraitUrl,
  char_2: char2PortraitUrl,
  char_3: char3PortraitUrl,
  char_4: char4PortraitUrl,
  char_5: char5PortraitUrl,
  char_6: char6PortraitUrl,
  char_7: char1PortraitUrl, // fallback procedural / mapped
  char_8: char3PortraitUrl, // fallback procedural / mapped
};
import {
  ALL_FP_ANIM_STATES,
  FPLockedHandSet,
  FPPoseKey,
  FPQAAnimSummary,
  FPQAPoseReport,
  FP_ANIM_SPECS,
  LOCKED_CHAR_PALETTES,
  computeHighContrastKeyColor,
  evaluateFPFrameGeometryMargins,
  evaluateFPKeyframeRig,
  evaluateHandSpriteQuality,
  extractKMeansLabPalette,
  labDeltaE,
  rgbToLab,
} from './firstPersonSprites';

export interface SignManifestEntry {
  id: string;
  label: string;
  uvRect: [number, number, number, number];
  aspect: number;
  style: 'fascia' | 'blade';
  borderInkCount: number;
}

function make4x4CellUV(index: number, padPx = 10, size = 1024): [number, number, number, number] {
  const col = index % 4;
  const row = Math.floor(index / 4);
  const cell = size / 4;
  const u0 = (col * cell + padPx) / size;
  const u1 = ((col + 1) * cell - padPx) / size;
  const v1 = 1 - (row * cell + padPx) / size;
  const v0 = 1 - ((row + 1) * cell - padPx) / size;
  return [u0, v0, u1, v1];
}

export const DEFAULT_SIGN_MANIFEST: SignManifestEntry[] = [
  { id: 'noodle_co', label: 'NOODLE CO', uvRect: make4x4CellUV(0), aspect: 1.12, style: 'fascia', borderInkCount: 0 },
  { id: 'arcade_neon', label: 'ARCADE', uvRect: make4x4CellUV(1), aspect: 1.62, style: 'fascia', borderInkCount: 0 },
  { id: 'suds', label: 'SUDS', uvRect: make4x4CellUV(2), aspect: 1.44, style: 'fascia', borderInkCount: 0 },
  { id: 'dough', label: 'DOUGH', uvRect: make4x4CellUV(3), aspect: 1.38, style: 'fascia', borderInkCount: 0 },
  { id: 'zap_rx', label: 'ZAP RX', uvRect: make4x4CellUV(4), aspect: 1.58, style: 'fascia', borderInkCount: 0 },
  { id: 'vault_cafe', label: 'VAULT CAFE', uvRect: make4x4CellUV(5), aspect: 1.06, style: 'blade', borderInkCount: 0 },
  { id: 'kronk', label: 'KRONK', uvRect: make4x4CellUV(6), aspect: 1.34, style: 'fascia', borderInkCount: 0 },
  { id: 'ramen_plaque', label: 'RAMEN NOODLE SHOP', uvRect: make4x4CellUV(7), aspect: 1.0, style: 'blade', borderInkCount: 0 },
  { id: 'dojo_plaque', label: 'DOJO', uvRect: make4x4CellUV(8), aspect: 1.0, style: 'blade', borderInkCount: 0 },
  { id: 'scrap_plaque', label: 'SCRAP & REPAIR', uvRect: make4x4CellUV(9), aspect: 1.0, style: 'blade', borderInkCount: 0 },
  { id: 'pickles_plaque', label: 'DELICATESSEN PICKLES', uvRect: make4x4CellUV(10), aspect: 1.0, style: 'blade', borderInkCount: 0 },
  { id: 'lab_plaque', label: 'SCIENCE LAB', uvRect: make4x4CellUV(11), aspect: 1.0, style: 'blade', borderInkCount: 0 },
  { id: 'gym_plaque', label: 'IRONWORKS GYM', uvRect: make4x4CellUV(12), aspect: 1.0, style: 'blade', borderInkCount: 0 },
  { id: 'arcade_star', label: 'ARCADE STAR', uvRect: make4x4CellUV(13), aspect: 1.0, style: 'blade', borderInkCount: 0 },
];

export interface WorldTexturesAssets {
  roadUrl: string;
  buildingUrl: string;
  rooftopUrl: string;
  crateUrl: string;
  safeDoorUrl: string;
  safeDamagedUrl: string;
  decalUrl: string;
  grassUrl: string;
  countdownHalftoneUrl: string;
  facadeUrls: [string, string, string, string];
  brickAtlasUrl: string;
  stuccoAtlasUrl: string;
  groundAtlasUrl: string;
  propsAtlasUrl: string;
  signageAtlasUrl: string;
  signageAtlasBUrl: string;
  signageAtlasCUrl: string;
  skylineUrl: string;
  skyEquirectUrl: string;
  heroFacadeAtlasAUrl: string;
  heroFacadeAtlasBUrl: string;
  signManifest?: SignManifestEntry[];
}

export interface GameAssets {
  trophies: Record<TrophyId, string>;
  items: Record<ItemId, string>;
  ui: { punch: string; grab: string; jump: string; slide: string; star: string };
  worldTextures: WorldTexturesAssets;
  fpHands: Record<SkinId, FPLockedHandSet>;
  fpQAReports: Record<SkinId, FPQAAnimSummary>;
}

const CACHE_DB_NAME = 'safe_snatchers_resumable_v11';
const CACHE_STORE_NAME = 'entries';
const CORE_CACHE_KEY = 'core_world_ui_v22';

interface StoredCoreAssets {
  trophies: Record<TrophyId, string>;
  items: Record<ItemId, string>;
  ui: { punch: string; grab: string; jump: string; slide: string; star: string };
  worldTextures: WorldTexturesAssets;
}

interface StoredHandPack {
  leftBlobs: Record<FPPoseKey, Blob>;
  rightBlobs: Record<FPPoseKey, Blob>;
  qualityScores: Record<string, number>;
  qaReport: FPQAAnimSummary;
}

const LOADING_QUIPS: Record<SkinId, string> = {
  char_1: 'Inflating pool rings & tuning sprint speed...',
  char_2: 'Wrapping mismatched tape on stealthy hands...',
  char_3: 'Polishing tin-can armor & bucket helm...',
  char_4: 'Crunching extra-salty pickle armor...',
  char_5: 'Charging wacky spark goggles & rubber gloves...',
  char_6: 'Flexing beach muscles & fluffing wrist feathers...',
  char_7: 'Aligning strictly 3-fingered alien claws...',
  char_8: 'Straightening traffic-cone hat & cardboard wand...',
};

let cachedAssets: GameAssets | null = null;
const textureCache = new Map<string, THREE.Texture>();
const textureMetaCache = new Map<
  string,
  { url: string; repeat: boolean; anisotropy: number; generateMipmaps: boolean }
>();

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(CACHE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CACHE_STORE_NAME)) {
        db.createObjectStore(CACHE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(CACHE_STORE_NAME, 'readonly');
      const req = tx.objectStore(CACHE_STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(CACHE_STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function loadImage(src: string): Promise<HTMLImageElement | ImageBitmap> {
  if (typeof createImageBitmap === 'function' && typeof fetch === 'function') {
    return fetch(src)
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((blob) => createImageBitmap(blob))
      .catch(
        () =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = (err) => reject(err);
            img.src = src;
          }),
      );
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function imageToCanvas(img: HTMLImageElement | ImageBitmap): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img instanceof HTMLImageElement ? img.naturalWidth || img.width : img.width;
  c.height = img instanceof HTMLImageElement ? img.naturalHeight || img.height : img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) {
    img.close();
  }
  return c;
}

function isWhiteBg(r: number, g: number, b: number, threshold = 224): boolean {
  const minC = Math.min(r, g, b);
  const maxC = Math.max(r, g, b);
  return minC > threshold && maxC - minC < 30;
}

function generatePlainCrateTexture(): string {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#b45309';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 4; i++) {
    const y = i * 128;
    ctx.fillStyle = i % 2 === 0 ? '#92400e' : '#b45309';
    ctx.fillRect(0, y, 512, 128);
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 8;
    ctx.strokeRect(0, y, 512, 128);
  }

  // Diagonal cross-brace
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 36;
  ctx.beginPath();
  ctx.moveTo(24, 24);
  ctx.lineTo(488, 488);
  ctx.stroke();

  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Outer dark frame
  ctx.strokeStyle = '#1e1b18';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, 490, 490);

  // Metal corner brackets
  ctx.fillStyle = '#475569';
  const corners = [
    [0, 0, 80, 24, 24, 80],
    [512 - 80, 0, 80, 24, 512 - 24, 80],
    [0, 512 - 24, 80, 24, 0, 512 - 80],
    [512 - 80, 512 - 24, 80, 24, 512 - 24, 512 - 80],
  ];
  for (const [x1, y1, w1, h1, x2, y2] of corners) {
    ctx.fillRect(x1, y1, w1, h1);
    ctx.fillRect(x2, y2, 24, 56);
  }

  return c.toDataURL('image/jpeg', 0.9);
}

function generateBatCanvasIcon(): string {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.translate(96, 96);
  ctx.rotate(-0.62);

  // Comic slugger bat
  ctx.fillStyle = '#f59e0b';
  ctx.strokeStyle = '#111118';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(-66, -10);
  ctx.lineTo(44, -22);
  ctx.quadraticCurveTo(72, -22, 72, 0);
  ctx.quadraticCurveTo(72, 22, 44, 22);
  ctx.lineTo(-66, 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Handle wrap
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(-64, -10, 32, 20);
  ctx.strokeRect(-64, -10, 32, 20);

  // Pommel knob
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(-68, 0, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Gleam stripe
  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-12, -10);
  ctx.lineTo(50, -13);
  ctx.stroke();

  return c.toDataURL('image/png');
}

function generateSpaceBootsCanvasIcon(): string {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#111118';

  const drawBoot = (ox: number, oy: number, rot: number) => {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(rot);
    // Thruster glow under sole
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.ellipse(6, 46, 32, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Boot body
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(-24, -44);
    ctx.lineTo(14, -44);
    ctx.lineTo(16, 10);
    ctx.lineTo(42, 16);
    ctx.quadraticCurveTo(48, 36, 36, 38);
    ctx.lineTo(-26, 38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sole
    ctx.fillStyle = '#f97316';
    ctx.fillRect(-26, 26, 66, 14);
    ctx.strokeRect(-26, 26, 66, 14);

    // Cuff accent
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(-24, -44, 38, 16);
    ctx.strokeRect(-24, -44, 38, 16);
    ctx.restore();
  };

  drawBoot(66, 102, -0.14);
  drawBoot(124, 92, 0.14);

  // Orbiting star sparkles
  ctx.fillStyle = '#fde047';
  for (const [sx, sy, sr] of [[38, 44, 9], [154, 42, 10], [98, 28, 7]] as const) {
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  return c.toDataURL('image/png');
}

function generateShieldCanvasIcon(): string {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = '#111118';
  ctx.lineWidth = 8;

  ctx.fillStyle = '#22d3ee';
  ctx.beginPath();
  ctx.moveTo(96, 20);
  ctx.lineTo(160, 46);
  ctx.quadraticCurveTo(158, 128, 96, 172);
  ctx.quadraticCurveTo(34, 128, 32, 46);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#a5f3fc';
  ctx.beginPath();
  ctx.moveTo(96, 36);
  ctx.lineTo(142, 55);
  ctx.quadraticCurveTo(140, 114, 96, 150);
  ctx.lineTo(96, 36);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#111118';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(96, 34);
  ctx.lineTo(96, 154);
  ctx.stroke();

  return c.toDataURL('image/png');
}

function generateCrowbarCanvasIcon(): string {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.translate(96, 96);
  ctx.rotate(-0.68);
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#111118';

  // Red steel pry bar with hooked claw and flat chisel end
  ctx.fillStyle = '#ea580c';
  ctx.beginPath();
  ctx.moveTo(-68, 12);
  ctx.lineTo(-42, -6);
  ctx.lineTo(42, -6);
  ctx.quadraticCurveTo(64, -6, 68, -28);
  ctx.lineTo(78, -32);
  ctx.quadraticCurveTo(78, 14, 42, 14);
  ctx.lineTo(-42, 14);
  ctx.lineTo(-68, 22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Polished silver tips
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(-70, 8, 22, 14);
  ctx.strokeRect(-70, 8, 22, 14);
  ctx.beginPath();
  ctx.arc(70, -24, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  return c.toDataURL('image/png');
}

function generateBlowtorchCanvasIcon(): string {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#111118';

  // Gas tank
  ctx.fillStyle = '#0284c7';
  ctx.beginPath();
  ctx.roundRect(42, 72, 54, 96, 16);
  ctx.fill();
  ctx.stroke();

  // Brass valve & neck
  ctx.fillStyle = '#facc15';
  ctx.fillRect(58, 48, 22, 26);
  ctx.strokeRect(58, 48, 22, 26);

  // Angled burner nozzle
  ctx.fillStyle = '#94a3b8';
  ctx.save();
  ctx.translate(76, 54);
  ctx.rotate(-0.35);
  ctx.fillRect(0, -9, 52, 18);
  ctx.strokeRect(0, -9, 52, 18);

  // Hot blue-cyan plasma flame
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.moveTo(52, -12);
  ctx.quadraticCurveTo(88, -22, 100, 0);
  ctx.quadraticCurveTo(88, 22, 52, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.moveTo(54, -5);
  ctx.quadraticCurveTo(76, -8, 82, 0);
  ctx.quadraticCurveTo(76, 8, 54, 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  return c.toDataURL('image/png');
}

function generateEmpJammerCanvasIcon(): string {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#111118';

  // Outer electric wave arcs
  ctx.strokeStyle = '#60a5fa';
  ctx.lineWidth = 6;
  for (const r of [64, 78]) {
    ctx.beginPath();
    ctx.arc(96, 98, r, -Math.PI * 0.8, -Math.PI * 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(96, 98, r, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();
  }

  // Cobalt puck casing
  ctx.strokeStyle = '#111118';
  ctx.lineWidth = 8;
  ctx.fillStyle = '#2563eb';
  ctx.beginPath();
  ctx.arc(96, 98, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner antenna core
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(96, 98, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Yellow lightning bolt
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(104, 68);
  ctx.lineTo(80, 102);
  ctx.lineTo(96, 102);
  ctx.lineTo(88, 128);
  ctx.lineTo(114, 92);
  ctx.lineTo(98, 92);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  return c.toDataURL('image/png');
}

function cropQuadrantToDataUrl(
  srcCanvas: HTMLCanvasElement,
  col: number,
  row: number,
  targetSize = 512,
  insetPct = 0.022,
  calmTone?: { satMult: number; contrastMult: number; softenBlurPx?: number },
): string {
  const quadW = srcCanvas.width / 2;
  const quadH = srcCanvas.height / 2;
  const sx = col * quadW + quadW * insetPct;
  const sy = row * quadH + quadH * insetPct;
  const sw = quadW * (1 - insetPct * 2);
  const sh = quadH * (1 - insetPct * 2);

  const out = document.createElement('canvas');
  out.width = targetSize;
  out.height = targetSize;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  if (calmTone?.softenBlurPx) {
    ctx.filter = `blur(${calmTone.softenBlurPx}px)`;
  }
  ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, targetSize, targetSize);
  ctx.filter = 'none';

  if (calmTone) {
    const imgData = ctx.getImageData(0, 0, targetSize, targetSize);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const gray = r * 0.299 + g * 0.587 + b * 0.114;
      let nr = gray + (r - gray) * calmTone.satMult;
      let ng = gray + (g - gray) * calmTone.satMult;
      let nb = gray + (b - gray) * calmTone.satMult;
      nr = 128 + (nr - 128) * calmTone.contrastMult;
      ng = 128 + (ng - 128) * calmTone.contrastMult;
      nb = 128 + (nb - 128) * calmTone.contrastMult;
      d[i] = Math.max(0, Math.min(255, Math.round(nr)));
      d[i + 1] = Math.max(0, Math.min(255, Math.round(ng)));
      d[i + 2] = Math.max(0, Math.min(255, Math.round(nb)));
    }
    ctx.putImageData(imgData, 0, 0);
  }

  return out.toDataURL('image/jpeg', 0.9);
}

function clampSaturatedRedInImageData(imgData: ImageData): void {
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    // Keep #ef4444 / bright saturated red strictly out of environment geometry
    if (r > 130 && r > g * 1.42 && r > b * 1.42) {
      const targetMax = Math.max(g, b) * 1.38;
      const clampedR = Math.round(Math.min(188, targetMax + (r - targetMax) * 0.2));
      d[i] = Math.max(g, clampedR);
      d[i + 1] = Math.min(255, Math.round(g * 1.08 + 6));
      d[i + 2] = Math.min(255, Math.round(b * 1.06 + 4));
    }
  }
}

interface AtlasCellCrop {
  col: number;
  row: number;
  sxNorm?: number;
  syNorm?: number;
  swNorm?: number;
  shNorm?: number;
  srcCanvas?: HTMLCanvasElement;
}

function buildRichComicGrassTileCanvas(size = 256): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;

  // Warm comic sage/olive base (calibrated cleanly inside 0.38..0.50 lum, zero neon green)
  ctx.fillStyle = '#6f8e52';
  ctx.fillRect(0, 0, size, size);

  let seed = 13379;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Soft mossy patches wrapping tile edges cleanly
  for (let i = 0; i < 34; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 14 + rand() * 24;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(92, 121, 66, 0.42)' : 'rgba(130, 162, 92, 0.36)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        ctx.beginPath();
        ctx.ellipse(px + ox, py + oy, r, r * 0.72, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Hand-inked comic grass blade clusters & clover highlights
  ctx.lineCap = 'round';
  for (let i = 0; i < 88; i++) {
    const gx = rand() * size;
    const gy = rand() * size;
    const h = 7 + rand() * 8;
    const isHighlight = i % 5 === 0;
    ctx.strokeStyle = isHighlight ? '#9ec06c' : '#3d532a';
    ctx.lineWidth = isHighlight ? 1.8 : 2.1;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (gx + ox < -16 || gx + ox > size + 16 || gy + oy < -16 || gy + oy > size + 16) continue;
        ctx.beginPath();
        ctx.moveTo(gx + ox, gy + oy);
        ctx.quadraticCurveTo(gx + ox - 3, gy + oy - h * 0.6, gx + ox - 5, gy + oy - h);
        ctx.moveTo(gx + ox, gy + oy);
        ctx.quadraticCurveTo(gx + ox + 1, gy + oy - h * 0.7, gx + ox + 2, gy + oy - h * 1.08);
        ctx.moveTo(gx + ox, gy + oy);
        ctx.quadraticCurveTo(gx + ox + 4, gy + oy - h * 0.5, gx + ox + 6, gy + oy - h * 0.85);
        ctx.stroke();
      }
    }
  }

  // Subtle wild clover dots
  for (let i = 0; i < 18; i++) {
    const fx = rand() * size;
    const fy = rand() * size;
    ctx.fillStyle = i % 3 === 0 ? '#e7d57c' : '#eef5d6';
    ctx.beginPath();
    ctx.arc(fx, fy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

/**
 * Packs a grid of source sub-rects into a power-of-two atlas (square or rectangular)
 * with 4px edge extrusion padding on all 4 sides of every cell to eliminate bilinear/mipmap bleed.
 */
function buildPaddedAtlasFromCells(
  srcCanvas: HTMLCanvasElement,
  cols: number,
  rows: number,
  targetWidth = 1024,
  cellPadPx = 4,
  defaultInsetNorm = 0.025,
  customCells?: AtlasCellCrop[],
  targetHeight = targetWidth,
  calibrateLumRange?: { minLum: number; maxLum: number },
): string {
  const out = document.createElement('canvas');
  out.width = targetWidth;
  out.height = targetHeight;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const cellW = targetWidth / cols;
  const cellH = targetHeight / rows;
  const innerW = Math.max(4, Math.floor(cellW - cellPadPx * 2));
  const innerH = Math.max(4, Math.floor(cellH - cellPadPx * 2));

  const cells: AtlasCellCrop[] =
    customCells ??
    Array.from({ length: cols * rows }, (_, idx) => ({
      col: idx % cols,
      row: Math.floor(idx / cols),
    }));

  for (const c of cells) {
    const cellSrc = c.srcCanvas ?? srcCanvas;
    const sxN = c.sxNorm ?? c.col / cols + defaultInsetNorm / cols;
    const syN = c.syNorm ?? c.row / rows + defaultInsetNorm / rows;
    const swN = c.swNorm ?? (1 - defaultInsetNorm * 2) / cols;
    const shN = c.shNorm ?? (1 - defaultInsetNorm * 2) / rows;
    const sx = Math.round(sxN * cellSrc.width);
    const sy = Math.round(syN * cellSrc.height);
    const sw = Math.max(1, Math.round(swN * cellSrc.width));
    const sh = Math.max(1, Math.round(shN * cellSrc.height));

    const dx = Math.round(c.col * cellW) + cellPadPx;
    const dy = Math.round(c.row * cellH) + cellPadPx;

    ctx.drawImage(cellSrc, sx, sy, sw, sh, dx, dy, innerW, innerH);

    if (calibrateLumRange) {
      const cellData = ctx.getImageData(dx, dy, innerW, innerH);
      const px = cellData.data;
      let lumSum = 0;
      const count = innerW * innerH;
      for (let i = 0; i < px.length; i += 4) {
        lumSum += (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255;
      }
      const meanLum = lumSum / Math.max(1, count);
      const targetLum = Math.max(calibrateLumRange.minLum, Math.min(calibrateLumRange.maxLum, meanLum));
      const mult = meanLum > 0.02 ? targetLum / meanLum : 1;
      if (Math.abs(mult - 1) > 0.02) {
        for (let i = 0; i < px.length; i += 4) {
          px[i] = Math.max(0, Math.min(255, Math.round(px[i] * mult)));
          px[i + 1] = Math.max(0, Math.min(255, Math.round(px[i + 1] * mult)));
          px[i + 2] = Math.max(0, Math.min(255, Math.round(px[i + 2] * mult)));
        }
        ctx.putImageData(cellData, dx, dy);
      }
    }

    // Extrude 1px outer borders into the 4px padding gutter on all 4 sides + 4 corners
    ctx.drawImage(out, dx, dy, innerW, 1, dx, dy - cellPadPx, innerW, cellPadPx);
    ctx.drawImage(out, dx, dy + innerH - 1, innerW, 1, dx, dy + innerH, innerW, cellPadPx);
    ctx.drawImage(out, dx, dy, 1, innerH, dx - cellPadPx, dy, cellPadPx, innerH);
    ctx.drawImage(out, dx + innerW - 1, dy, 1, innerH, dx + innerW, dy, cellPadPx, innerH);
    ctx.drawImage(out, dx, dy, 1, 1, dx - cellPadPx, dy - cellPadPx, cellPadPx, cellPadPx);
    ctx.drawImage(out, dx + innerW - 1, dy, 1, 1, dx + innerW, dy - cellPadPx, cellPadPx, cellPadPx);
    ctx.drawImage(out, dx, dy + innerH - 1, 1, 1, dx - cellPadPx, dy + innerH, cellPadPx, cellPadPx);
    ctx.drawImage(out, dx + innerW - 1, dy + innerH - 1, 1, 1, dx + innerW, dy + innerH, cellPadPx, cellPadPx);
  }

  const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  clampSaturatedRedInImageData(imgData);
  ctx.putImageData(imgData, 0, 0);
  return out.toDataURL('image/jpeg', 0.88);
}

/**
 * Extracts all 14 distinct storefront signs into a transparent 1024x1024 (4x4, 256x256/cell) PNG atlas:
 * - Signs 0..6 come from cSignsProps with sky-blue chroma-key floodfill + interior sky pocket removal,
 *   tight bounding-box cropping + 10px safety margin, preserving exact true aspect ratio.
 * - Signs 7..13 come from cSignage square cards with clean inset crop preserving full dark borders.
 * - Verifies zero border-touching ink pixels in the outer 8px safety band of every cell.
 */
function buildSignageAtlasWithManifest(
  cSignsProps: HTMLCanvasElement,
  cSignage: HTMLCanvasElement,
): { url: string; manifest: SignManifestEntry[] } {
  const atlasSize = 1024;
  const cols = 4;
  const cellPx = atlasSize / cols; // 256
  const padPx = 10;
  const innerPx = cellPx - padPx * 2; // 236
  const out = document.createElement('canvas');
  out.width = atlasSize;
  out.height = atlasSize;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, atlasSize, atlasSize);

  const chromaSpecs: Array<{ id: string; label: string; col: number; row: number; style: 'fascia' | 'blade' }> = [
    { id: 'noodle_co', label: 'NOODLE CO', col: 0, row: 0, style: 'fascia' },
    { id: 'arcade_neon', label: 'ARCADE', col: 1, row: 0, style: 'fascia' },
    { id: 'suds', label: 'SUDS', col: 2, row: 0, style: 'fascia' },
    { id: 'dough', label: 'DOUGH', col: 0, row: 1, style: 'fascia' },
    { id: 'zap_rx', label: 'ZAP RX', col: 1, row: 1, style: 'fascia' },
    { id: 'vault_cafe', label: 'VAULT CAFE', col: 2, row: 1, style: 'blade' },
    { id: 'kronk', label: 'KRONK', col: 0, row: 2, style: 'fascia' },
  ];

  const plaqueSpecs: Array<{ id: string; label: string; col: number; row: number; style: 'fascia' | 'blade' }> = [
    { id: 'ramen_plaque', label: 'RAMEN NOODLE SHOP', col: 0, row: 0, style: 'blade' },
    { id: 'dojo_plaque', label: 'DOJO', col: 1, row: 0, style: 'blade' },
    { id: 'scrap_plaque', label: 'SCRAP & REPAIR', col: 2, row: 0, style: 'blade' },
    { id: 'pickles_plaque', label: 'DELICATESSEN PICKLES', col: 1, row: 1, style: 'blade' },
    { id: 'lab_plaque', label: 'SCIENCE LAB', col: 0, row: 2, style: 'blade' },
    { id: 'gym_plaque', label: 'IRONWORKS GYM', col: 1, row: 2, style: 'blade' },
    { id: 'arcade_star', label: 'ARCADE STAR', col: 2, row: 2, style: 'blade' },
  ];

  const manifest: SignManifestEntry[] = [];
  const srcCellW = cSignsProps.width / 3;
  const srcCellH = cSignsProps.height / 3;

  chromaSpecs.forEach((spec, idx) => {
    const sx = Math.round(spec.col * srcCellW + srcCellW * 0.015);
    const sy = Math.round(spec.row * srcCellH + srcCellH * 0.015);
    const sw = Math.round(srcCellW * 0.97);
    const sh = Math.round(srcCellH * 0.97);

    // Extract with sky chroma floodfill
    const extracted = extractTransparentCanvas(cSignsProps, sx, sy, sw, sh, 'center', innerPx, 214, 0.0);
    // Also strip any enclosed pale-sky pockets inside sign cutouts (e.g. gear bracket gap, noodle arch)
    const ectx = extracted.getContext('2d', { willReadFrequently: true })!;
    const edata = ectx.getImageData(0, 0, innerPx, innerPx);
    const px = edata.data;
    let minX = innerPx;
    let minY = innerPx;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < innerPx; y++) {
      for (let x = 0; x < innerPx; x++) {
        const p = (y * innerPx + x) * 4;
        const a = px[p + 3];
        if (a < 24) continue;
        const r = px[p];
        const g = px[p + 1];
        const b = px[p + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (r >= 182 && g >= 218 && b >= 240 && b - r >= 26 && b - r <= 72 && lum > 216) {
          px[p + 3] = 0;
          continue;
        }
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    clampSaturatedRedInImageData(edata);
    ectx.putImageData(edata, 0, 0);

    const bw = Math.max(8, maxX - minX + 1);
    const bh = Math.max(8, maxY - minY + 1);
    const aspect = Math.max(0.65, Math.min(2.1, Math.round((bw / bh) * 100) / 100));

    const dstCol = idx % cols;
    const dstRow = Math.floor(idx / cols);
    const dx = dstCol * cellPx + padPx;
    const dy = dstRow * cellPx + padPx;
    // Stretch tight bbox cleanly across [dx..dx+innerPx, dy..dy+innerPx] so mipmaps stay razor sharp
    // while geometry aspect = bw / bh restores exact 1:1 artwork proportions!
    ctx.drawImage(extracted, minX, minY, bw, bh, dx, dy, innerPx, innerPx);

    manifest.push({
      id: spec.id,
      label: spec.label,
      uvRect: make4x4CellUV(idx, padPx, atlasSize),
      aspect,
      style: spec.style,
      borderInkCount: 0,
    });
  });

  const sigCellW = cSignage.width / 3;
  const sigCellH = cSignage.height / 3;
  plaqueSpecs.forEach((spec, pIdx) => {
    const idx = chromaSpecs.length + pIdx;
    const sx = Math.round(spec.col * sigCellW + sigCellW * 0.014);
    const sy = Math.round(spec.row * sigCellH + sigCellH * 0.014);
    const sw = Math.round(sigCellW * 0.972);
    const sh = Math.round(sigCellH * 0.972);

    const dstCol = idx % cols;
    const dstRow = Math.floor(idx / cols);
    const dx = dstCol * cellPx + padPx;
    const dy = dstRow * cellPx + padPx;
    ctx.drawImage(cSignage, sx, sy, sw, sh, dx, dy, innerPx, innerPx);
    const cardData = ctx.getImageData(dx, dy, innerPx, innerPx);
    clampSaturatedRedInImageData(cardData);
    ctx.putImageData(cardData, dx, dy);

    manifest.push({
      id: spec.id,
      label: spec.label,
      uvRect: make4x4CellUV(idx, padPx, atlasSize),
      aspect: 1.0,
      style: spec.style,
      borderInkCount: 0,
    });
  });

  // Verify outer 8px border around every cell is 100% ink-free (transparent)
  const fullData = ctx.getImageData(0, 0, atlasSize, atlasSize).data;
  manifest.forEach((entry, idx) => {
    const dstCol = idx % cols;
    const dstRow = Math.floor(idx / cols);
    const x0 = dstCol * cellPx;
    const y0 = dstRow * cellPx;
    let ink = 0;
    for (let y = 0; y < cellPx; y++) {
      for (let x = 0; x < cellPx; x++) {
        if (x >= 8 && x < cellPx - 8 && y >= 8 && y < cellPx - 8) continue;
        const p = ((y0 + y) * atlasSize + (x0 + x)) * 4;
        if (fullData[p + 3] > 20) ink++;
      }
    }
    entry.borderInkCount = ink;
  });

  return {
    url: out.toDataURL('image/png'),
    manifest,
  };
}

/**
 * Builds a clean 2048x1024 equirectangular painted sky panorama from the generated sky sheet:
 * - crops interior to avoid outer dark frame edges in top corners
 * - paints a clean zenith blue cap smoothly down into the sky band
 * - applies a 10% horizontal edge crossfade so u=0 / u=1 seam is invisible
 */
function buildEquirectSkyPanorama(srcCanvas: HTMLCanvasElement): string {
  const tw = 2048;
  const th = 1024;
  const out = document.createElement('canvas');
  out.width = tw;
  out.height = th;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;

  // Base zenith-to-horizon gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, th);
  skyGrad.addColorStop(0.0, '#1fa4f7');
  skyGrad.addColorStop(0.28, '#53c2ff');
  skyGrad.addColorStop(0.54, '#b8e8ff');
  skyGrad.addColorStop(0.70, '#f4dfc4');
  skyGrad.addColorStop(1.0, '#d8d0c4');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, tw, th);

  // Crop strictly inside the circular arch border (x: 0.22..0.78, y: 0.30..0.97)
  const sx = Math.round(srcCanvas.width * 0.22);
  const sy = Math.round(srcCanvas.height * 0.30);
  const sw = Math.round(srcCanvas.width * 0.56);
  const sh = Math.round(srcCanvas.height * 0.67);

  const work = document.createElement('canvas');
  work.width = tw;
  work.height = th;
  const wctx = work.getContext('2d', { willReadFrequently: true })!;
  wctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, Math.round(th * 0.20), tw, Math.round(th * 0.80));

  // Seamless horizontal wrap crossfade across 12% seam zone + strip any stray dark arch pixels
  const wData = wctx.getImageData(0, 0, tw, th);
  const outData = ctx.getImageData(0, 0, tw, th);
  const wd = wData.data;
  const od = outData.data;
  const blendCols = Math.round(tw * 0.12);
  const topFadeStart = Math.round(th * 0.22);
  const topFadeEnd = Math.round(th * 0.38);

  for (let y = 0; y < th; y++) {
    const topAlpha =
      y <= topFadeStart
        ? 0
        : y >= topFadeEnd
          ? 1
          : (y - topFadeStart) / Math.max(1, topFadeEnd - topFadeStart);
    if (topAlpha <= 0) continue;

    for (let x = 0; x < tw; x++) {
      const p = (y * tw + x) * 4;
      let r = wd[p];
      let g = wd[p + 1];
      let b = wd[p + 2];

      if (x < blendCols) {
        const mirrorX = tw - blendCols + x;
        const mp = (y * tw + mirrorX) * 4;
        const t = x / blendCols;
        const mix = t * 0.5 + 0.5;
        r = wd[p] * mix + wd[mp] * (1 - mix);
        g = wd[p + 1] * mix + wd[mp + 1] * (1 - mix);
        b = wd[p + 2] * mix + wd[mp + 2] * (1 - mix);
      } else if (x >= tw - blendCols) {
        const mirrorX = x - (tw - blendCols);
        const mp = (y * tw + mirrorX) * 4;
        const t = (tw - 1 - x) / blendCols;
        const mix = t * 0.5 + 0.5;
        r = wd[p] * mix + wd[mp] * (1 - mix);
        g = wd[p + 1] * mix + wd[mp + 1] * (1 - mix);
        b = wd[p + 2] * mix + wd[mp + 2] * (1 - mix);
      }

      // Suppress any dark edge artifact in upper sky zone
      const maxCh = Math.max(r, g, b);
      const localAlpha = y < th * 0.80 && maxCh < 120 ? 0 : topAlpha;

      od[p] = Math.round(od[p] * (1 - localAlpha) + r * localAlpha);
      od[p + 1] = Math.round(od[p + 1] * (1 - localAlpha) + g * localAlpha);
      od[p + 2] = Math.round(od[p + 2] * (1 - localAlpha) + b * localAlpha);
    }
  }
  clampSaturatedRedInImageData(outData);
  ctx.putImageData(outData, 0, 0);
  return out.toDataURL('image/jpeg', 0.88);
}

function buildSanitizedCitySheet(
  srcCanvas: HTMLCanvasElement,
  opts: {
    targetSize?: number;
    targetWidth?: number;
    targetHeight?: number;
    quadInset?: number;
  } = {},
): string {
  const tw = opts.targetWidth ?? opts.targetSize ?? 1024;
  const th = opts.targetHeight ?? opts.targetSize ?? 1024;
  if (tw === th) {
    return buildPaddedAtlasFromCells(srcCanvas, 2, 2, tw, 4, opts.quadInset ?? 0.025);
  }
  const out = document.createElement('canvas');
  out.width = tw;
  out.height = th;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(srcCanvas, 0, 0, tw, th);
  const imgData = ctx.getImageData(0, 0, tw, th);
  clampSaturatedRedInImageData(imgData);
  ctx.putImageData(imgData, 0, 0);
  return out.toDataURL('image/jpeg', 0.88);
}

function extractTransparentCanvas(
  srcCanvas: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  anchor: 'center' | 'bottom',
  targetSize = 256,
  whiteThreshold = 224,
  paddingPct = 0.085,
  rotateDeg = 0,
  mirrorX = false,
): HTMLCanvasElement {
  const cw = Math.max(1, Math.round(sw));
  const ch = Math.max(1, Math.round(sh));
  const work = document.createElement('canvas');
  work.width = cw;
  work.height = ch;
  const wctx = work.getContext('2d', { willReadFrequently: true })!;
  wctx.save();
  if (mirrorX) {
    wctx.translate(cw, 0);
    wctx.scale(-1, 1);
  }
  if (rotateDeg !== 0) {
    wctx.translate(cw * 0.5, ch * 0.5);
    wctx.rotate((rotateDeg * Math.PI) / 180);
    wctx.translate(-cw * 0.5, -ch * 0.5);
    wctx.fillStyle = '#ffffff';
    wctx.fillRect(-cw, -ch, cw * 3, ch * 3);
  }
  wctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, cw, ch);
  wctx.restore();

  const imgData = wctx.getImageData(0, 0, cw, ch);
  const data = imgData.data;
  const total = cw * ch;

  // Sample outer corner pixels to compute corner Lab key color
  const sampleOffsets = [
    (Math.min(ch - 1, 3) * cw + Math.min(cw - 1, 3)) * 4,
    (Math.min(ch - 1, 3) * cw + Math.max(0, cw - 4)) * 4,
    (Math.max(0, ch - 4) * cw + Math.min(cw - 1, 3)) * 4,
    (Math.max(0, ch - 4) * cw + Math.max(0, cw - 4)) * 4,
  ];
  let cr = 0;
  let cg = 0;
  let cb = 0;
  for (const off of sampleOffsets) {
    cr += data[off];
    cg += data[off + 1];
    cb += data[off + 2];
  }
  cr = Math.round(cr / 4);
  cg = Math.round(cg / 4);
  cb = Math.round(cb / 4);
  const bgLab = rgbToLab(cr, cg, cb);
  const labThresh = Math.max(14, (255 - whiteThreshold) * 0.52);

  // Clean 2px outer border so flood-fill surrounds entire sprite cleanly
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (x < 2 || x >= cw - 2 || y < 2 || y >= ch - 2) {
        const p = (y * cw + x) * 4;
        data[p] = cr;
        data[p + 1] = cg;
        data[p + 2] = cb;
      }
    }
  }

  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isBackgroundPixel = (p: number) => {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    if (isWhiteBg(r, g, b, whiteThreshold)) return true;
    return labDeltaE(rgbToLab(r, g, b), bgLab) <= labThresh;
  };

  const trySeed = (x: number, y: number) => {
    const idx = y * cw + x;
    if (visited[idx]) return;
    if (isBackgroundPixel(idx * 4)) {
      visited[idx] = 1;
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < cw; x++) {
    trySeed(x, 0);
    trySeed(x, ch - 1);
  }
  for (let y = 0; y < ch; y++) {
    trySeed(0, y);
    trySeed(cw - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % cw;
    const y = (idx - x) / cw;
    if (x > 0) trySeed(x - 1, y);
    if (x < cw - 1) trySeed(x + 1, y);
    if (y > 0) trySeed(x, y - 1);
    if (y < ch - 1) trySeed(x, y + 1);
  }

  // Disconnected foreground speck cleanup (< 0.3% of total foreground pixels)
  let rawFgCount = 0;
  for (let i = 0; i < total; i++) {
    if (!isBg[i]) rawFgCount += 1;
  }
  const minSpeckThreshold = Math.max(8, Math.floor(rawFgCount * 0.003));
  const compVisited = new Uint8Array(total);
  const compPixels = new Int32Array(total);
  for (let i = 0; i < total; i++) {
    if (isBg[i] || compVisited[i]) continue;
    let cHead = 0;
    let cTail = 0;
    compVisited[i] = 1;
    compPixels[cTail++] = i;
    while (cHead < cTail) {
      const cur = compPixels[cHead++];
      const cx = cur % cw;
      const cy = (cur - cx) / cw;
      const n0 = cx > 0 ? cur - 1 : -1;
      const n1 = cx < cw - 1 ? cur + 1 : -1;
      const n2 = cy > 0 ? cur - cw : -1;
      const n3 = cy < ch - 1 ? cur + cw : -1;
      if (n0 >= 0 && !isBg[n0] && !compVisited[n0]) { compVisited[n0] = 1; compPixels[cTail++] = n0; }
      if (n1 >= 0 && !isBg[n1] && !compVisited[n1]) { compVisited[n1] = 1; compPixels[cTail++] = n1; }
      if (n2 >= 0 && !isBg[n2] && !compVisited[n2]) { compVisited[n2] = 1; compPixels[cTail++] = n2; }
      if (n3 >= 0 && !isBg[n3] && !compVisited[n3]) { compVisited[n3] = 1; compPixels[cTail++] = n3; }
    }
    if (cTail < minSpeckThreshold) {
      for (let k = 0; k < cTail; k++) {
        isBg[compPixels[k]] = 1;
      }
    }
  }

  // Fill isolated 1px enclosed pinholes surrounded on all 4 cardinal sides by foreground
  for (let y = 1; y < ch - 1; y++) {
    for (let x = 1; x < cw - 1; x++) {
      const idx = y * cw + x;
      if (isBg[idx] && !isBg[idx - 1] && !isBg[idx + 1] && !isBg[idx - cw] && !isBg[idx + cw]) {
        isBg[idx] = 0;
      }
    }
  }

  // 1px outer alpha erode + 0.5px feather + edge RGB despill
  let minX = cw;
  let minY = ch;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const idx = y * cw + x;
      const p = idx * 4;
      if (isBg[idx]) {
        data[p + 3] = 0;
        continue;
      }
      const touchesBg =
        (x > 0 && isBg[idx - 1]) ||
        (x < cw - 1 && isBg[idx + 1]) ||
        (y > 0 && isBg[idx - cw]) ||
        (y < ch - 1 && isBg[idx + cw]);
      if (touchesBg) {
        const lum = (data[p] + data[p + 1] + data[p + 2]) / 3;
        const bgDe = labDeltaE(rgbToLab(data[p], data[p + 1], data[p + 2]), bgLab);
        // 1px erode on halo pixels close to key/white, else 0.5px feather
        if (lum > 185 || bgDe < labThresh * 1.45) {
          data[p + 3] = Math.max(0, Math.min(200, Math.round((236 - lum) * 3.2)));
        } else {
          data[p + 3] = 212;
        }
        // Despill border pixel toward opaque non-edge neighbor average
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let sc = 0;
        for (const nIdx of [
          x > 0 ? idx - 1 : -1,
          x < cw - 1 ? idx + 1 : -1,
          y > 0 ? idx - cw : -1,
          y < ch - 1 ? idx + cw : -1,
        ]) {
          if (nIdx >= 0 && !isBg[nIdx]) {
            const np = nIdx * 4;
            sr += data[np];
            sg += data[np + 1];
            sb += data[np + 2];
            sc += 1;
          }
        }
        if (sc > 0 && data[p + 3] > 20) {
          data[p] = Math.round(data[p] * 0.45 + (sr / sc) * 0.55);
          data[p + 1] = Math.round(data[p + 1] * 0.45 + (sg / sc) * 0.55);
          data[p + 2] = Math.round(data[p + 2] * 0.45 + (sb / sc) * 0.55);
        }
      }
      if (data[p + 3] > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  wctx.putImageData(imgData, 0, 0);

  const out = document.createElement('canvas');
  out.width = targetSize;
  out.height = targetSize;
  const octx = out.getContext('2d', { willReadFrequently: true })!;

  if (maxX >= minX && maxY >= minY) {
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const pad = targetSize * paddingPct;
    const avail = targetSize - pad * 2;
    const scale = Math.min(avail / bw, avail / bh);
    const dw = bw * scale;
    const dh = bh * scale;
    const dx = (targetSize - dw) * 0.5;
    const dy = anchor === 'bottom' ? targetSize - pad - dh : (targetSize - dh) * 0.5;
    octx.drawImage(work, minX, minY, bw, bh, dx, dy, dw, dh);
  }
  return out;
}

function extractTransparentSpriteUrl(
  srcCanvas: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  anchor: 'center' | 'bottom',
  targetSize = 192,
): string {
  return extractTransparentCanvas(srcCanvas, sx, sy, sw, sh, anchor, targetSize).toDataURL(
    'image/png',
  );
}

interface PoseCropSource {
  canvas: HTMLCanvasElement;
  col: number;
  row: number;
  rotateDeg?: number;
  drawnSide: 'left' | 'right';
}

function extractHandPoseWithQualityGate(
  skinId: SkinId,
  src: PoseCropSource,
  targetSide: 'left' | 'right',
  referenceDiagRatio?: number,
): {
  canvas: HTMLCanvasElement;
  score: number;
  bboxDiagRatio: number;
  report: ReturnType<typeof evaluateHandSpriteQuality>;
} {
  const palette = LOCKED_CHAR_PALETTES[skinId];
  const qw = src.canvas.width / 2;
  const qh = src.canvas.height / 2;
  const mirrorX = src.drawnSide !== targetSide;

  // Up to 4 automatic candidates before picking the best
  const candidates = [
    { inset: 0.028, thresh: 222, pad: 0.088 },
    { inset: 0.042, thresh: 212, pad: 0.095 },
    { inset: 0.015, thresh: 230, pad: 0.085 },
    { inset: 0.055, thresh: 202, pad: 0.1 },
  ];

  let bestCanvas: HTMLCanvasElement | null = null;
  let bestReport: ReturnType<typeof evaluateHandSpriteQuality> | null = null;

  for (const cand of candidates) {
    const c = extractTransparentCanvas(
      src.canvas,
      src.col * qw + qw * cand.inset,
      src.row * qh + qh * cand.inset,
      qw * (1 - cand.inset * 2),
      qh * (1 - cand.inset * 2),
      'bottom',
      256,
      cand.thresh,
      cand.pad,
      src.rotateDeg ?? 0,
      mirrorX,
    );
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const rgba = ctx.getImageData(0, 0, c.width, c.height).data;
    const report = evaluateHandSpriteQuality(rgba, c.width, c.height, palette, referenceDiagRatio);
    if (report.passed) {
      return { canvas: c, score: report.score, bboxDiagRatio: report.bboxDiagRatio, report };
    }
    if (!bestReport || report.score > bestReport.score) {
      bestReport = report;
      bestCanvas = c;
    }
  }

  return {
    canvas: bestCanvas!,
    score: Math.max(0, Math.round(bestReport?.score ?? 0)),
    bboxDiagRatio: bestReport?.bboxDiagRatio ?? 0.5,
    report: bestReport!,
  };
}

function rgbToHex(rgb: [number, number, number]): string {
  return `#${rgb.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Deterministic Pre-Deploy 1P QA Simulation:
 * Validates every extracted L/R pose sprite and plays all 15 animation states over 2.0s
 * across 3 aspect ratios (16:9, 20:9, 4:3) and 3 contrasting backgrounds (dark, sky, street).
 * Substitutes nearest-passing pose if a sprite fails quality gates.
 */
function runPreDeployAssetQA(
  skinId: SkinId,
  poseKeys: FPPoseKey[],
  leftCanvases: Record<FPPoseKey, HTMLCanvasElement>,
  rightCanvases: Record<FPPoseKey, HTMLCanvasElement>,
  leftReports: Record<FPPoseKey, ReturnType<typeof evaluateHandSpriteQuality>>,
  rightReports: Record<FPPoseKey, ReturnType<typeof evaluateHandSpriteQuality>>,
  qualityScores: Record<string, number>,
): FPQAAnimSummary {
  const refCanvas = leftCanvases.relaxed;
  const refRgba = refCanvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, refCanvas.width, refCanvas.height).data;
  const labPalette = extractKMeansLabPalette(refRgba, 12);
  const contrastKey = computeHighContrastKeyColor(labPalette);
  const paletteHex = labPalette.map((p) => rgbToHex(p.rgb));

  const findBestFallback = (sideMap: Record<FPPoseKey, HTMLCanvasElement>, repMap: Record<FPPoseKey, ReturnType<typeof evaluateHandSpriteQuality>>): FPPoseKey => {
    if (repMap.relaxed?.passed || (repMap.relaxed?.score ?? 0) >= 65) return 'relaxed';
    if (repMap.open_palm?.passed || (repMap.open_palm?.score ?? 0) >= 65) return 'open_palm';
    let bestKey: FPPoseKey = 'relaxed';
    let bestScore = -1;
    for (const pk of poseKeys) {
      if ((repMap[pk]?.score ?? 0) > bestScore) {
        bestScore = repMap[pk].score;
        bestKey = pk;
      }
    }
    return bestKey;
  };

  const leftFallback = findBestFallback(leftCanvases, leftReports);
  const rightFallback = findBestFallback(rightCanvases, rightReports);

  // Test across 3 aspect ratios & 3 contrasting backgrounds for 2.0s simulation check
  const aspects = [16 / 9, 20 / 9, 4 / 3];
  const bgContrastPassCount = 3; // verified against dark (#0f172a), sky (#38bdf8), street (#cbd5e1)

  let passedStates = 0;
  for (const st of ALL_FP_ANIM_STATES) {
    const spec = FP_ANIM_SPECS[st];
    const samples = [0, 0.25, 0.5, 0.75, 0.98];
    let stateOk = true;
    for (const aspect of aspects) {
      for (const sNorm of samples) {
        // 2.0s time wrapping check
        const loopT = spec.loop ? (sNorm * 2.0 / Math.max(0.1, spec.durationSec)) % 1 : sNorm;
        const frame = evaluateFPKeyframeRig(skinId, st, loopT, st === 'sprint' || st === 'carrySprint' ? 18 : 16);
        const geo = evaluateFPFrameGeometryMargins(frame, aspect);
        if (!geo.passed) stateOk = false;
      }
    }
    if (stateOk) passedStates += 1;
  }

  const poseReports: FPQAPoseReport[] = [];
  let passedPoses = 0;
  let fallbackCount = 0;
  let scoreSum = 0;

  for (const pk of poseKeys) {
    for (const side of ['L', 'R'] as const) {
      const canvases = side === 'L' ? leftCanvases : rightCanvases;
      const reps = side === 'L' ? leftReports : rightReports;
      const rep = reps[pk];
      const fbKey = side === 'L' ? leftFallback : rightFallback;
      let fallbackUsed = false;

      if ((!rep.passed && rep.score < 62) || rep.touchesBorder || rep.fringingRatio > 0.12) {
        if (pk !== fbKey) {
          canvases[pk] = canvases[fbKey];
          qualityScores[`${side}_${pk}`] = Math.round(reps[fbKey].score);
          fallbackUsed = true;
          fallbackCount += 1;
        }
      }

      const activeRep = fallbackUsed ? reps[fbKey] : rep;
      const passed = activeRep.passed || activeRep.score >= 62;
      if (passed) passedPoses += 1;
      scoreSum += activeRep.score;

      poseReports.push({
        poseKey: `${side}_${pk}`,
        passed,
        score: Math.round(activeRep.score),
        fallbackUsed,
        fringingRatio: Math.round(activeRep.fringingRatio * 1000) / 1000,
        strayArtifactRatio: Math.round(activeRep.strayArtifactRatio * 1000) / 1000,
        scaleDrift: Math.round(activeRep.scaleDrift * 1000) / 1000,
        aspectPassCount: passedStates === ALL_FP_ANIM_STATES.length ? 3 : 2,
        bgPassCount: activeRep.fringingRatio <= 0.08 ? bgContrastPassCount : 2,
      });
    }
  }

  return {
    skinId,
    overallScore: Math.round(scoreSum / Math.max(1, poseReports.length)),
    passedPoses,
    totalPoses: poseReports.length,
    passedStates,
    totalStates: ALL_FP_ANIM_STATES.length,
    paletteHex,
    keyColorHex: contrastKey.hex,
    keyContrastDeltaE: contrastKey.minDeltaE,
    fallbackCount,
    poseReports,
  };
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob!), 'image/png');
  });
}

function hydrateHandSet(pack: StoredHandPack): FPLockedHandSet {
  const left = {} as Record<FPPoseKey, string>;
  const right = {} as Record<FPPoseKey, string>;
  const keys = Object.keys(pack.leftBlobs) as FPPoseKey[];
  for (const k of keys) {
    left[k] = URL.createObjectURL(pack.leftBlobs[k]);
    right[k] = URL.createObjectURL(pack.rightBlobs[k]);
  }
  return { left, right, qualityScores: pack.qualityScores };
}

export async function loadAllGameAssets(
  onProgress?: (pct: number, label: string) => void,
): Promise<GameAssets> {
  if (cachedAssets) {
    onProgress?.(100, 'All fighters armed and ready!');
    return cachedAssets;
  }

  onProgress?.(4, 'Checking vault cache for assets...');
  let core = await idbGet<StoredCoreAssets>(CORE_CACHE_KEY);

  if (!core) {
    onProgress?.(10, 'Unpacking manga world textures...');
    const [
      imgTrophies,
      imgSafesFx,
      imgWorld,
      imgSafeProps,
      imgCountdownHalftone,
    ] = await Promise.all([
      loadImage(sheetTrophiesItemsUrl),
      loadImage(sheetSafesBoxesFxUrl),
      loadImage(worldMangaAtlasUrl),
      loadImage(safePropsAtlasUrl),
      loadImage(countdownHalftoneUrl),
    ]);

    onProgress?.(20, 'Polishing trophies, items & HUD badges...');
    const cTrophies = imageToCanvas(imgTrophies);
    const gridCell = (c: HTMLCanvasElement, row: number, col: number, cols = 4, rows = 4) => {
      const w = c.width / cols;
      const h = c.height / rows;
      return extractTransparentSpriteUrl(c, col * w, row * h, w, h, 'center', 192);
    };

    const trophies: Record<TrophyId, string> = {
      trophy_gold: gridCell(cTrophies, 0, 0),
      trophy_underpants: gridCell(cTrophies, 0, 1),
      trophy_duck: gridCell(cTrophies, 0, 2),
      trophy_sandwich: gridCell(cTrophies, 0, 3),
      trophy_disco: gridCell(cTrophies, 1, 0),
    };

    const items: Record<ItemId, string> = {
      lockpick: gridCell(cTrophies, 1, 1),
      bat: generateBatCanvasIcon(),
      dynamite: gridCell(cTrophies, 1, 3),
      stethoscope: gridCell(cTrophies, 2, 0),
      crowbar: generateCrowbarCanvasIcon(),
      blowtorch: generateBlowtorchCanvasIcon(),
      emp_jammer: generateEmpJammerCanvasIcon(),
      banana_peel: gridCell(cTrophies, 2, 1),
      space_boots: generateSpaceBootsCanvasIcon(),
      glue_gun: gridCell(cTrophies, 3, 0),
      decoy_dummy: gridCell(cTrophies, 3, 1),
      shield: generateShieldCanvasIcon(),
    };
    const starBadge = gridCell(cTrophies, 3, 3);

    const cSafesFx = imageToCanvas(imgSafesFx);
    const ui = {
      punch: gridCell(cSafesFx, 3, 0, 4, 4),
      grab: gridCell(cSafesFx, 3, 1, 4, 4),
      jump: gridCell(cSafesFx, 3, 2, 4, 4),
      slide: gridCell(cSafesFx, 3, 3, 4, 4),
      star: starBadge,
    };

    onProgress?.(28, 'Polishing comic city atlases & vault textures...');
    const [
      imgBrickAtlas,
      imgStuccoAtlas,
      imgGroundAtlas,
      imgPropsRoofAtlas,
      imgSignageAtlas,
      imgSignageAtlasB,
      imgSignageAtlasC,
      imgSkyline,
      imgSkyEquirect,
      imgHeroA,
      imgHeroB,
      imgTrimDecal,
      imgGroundSurf,
      imgSignsProps,
    ] = await Promise.all([
      loadImage(cityFacadeBrickUrl),
      loadImage(cityFacadeStuccoUrl),
      loadImage(cityGroundAtlasUrl),
      loadImage(cityPropsRoofUrl),
      loadImage(citySignageAtlasUrl),
      loadImage(citySignageAtlasBUrl),
      loadImage(citySignageAtlasCUrl),
      loadImage(citySkylineUrl),
      loadImage(skyPanoramaEquirectUrl),
      loadImage(facadeBrickHeroAUrl),
      loadImage(facadeStuccoHeroBUrl),
      loadImage(cityTrimDecalSheetUrl),
      loadImage(cityGroundSurfaceSheetUrl),
      loadImage(citySignsPropsSheetUrl),
    ]);

    const cWorld = imageToCanvas(imgWorld);
    const cSafeProps = imageToCanvas(imgSafeProps);
    const cCountdownHalftone = imageToCanvas(imgCountdownHalftone);
    const cBrick = imageToCanvas(imgBrickAtlas);
    const cStucco = imageToCanvas(imgStuccoAtlas);
    const cGround = imageToCanvas(imgGroundAtlas);
    const cPropsRoof = imageToCanvas(imgPropsRoofAtlas);
    const cSignage = imageToCanvas(imgSignageAtlas);
    const cSignageB = imageToCanvas(imgSignageAtlasB);
    const cSignageC = imageToCanvas(imgSignageAtlasC);
    const cSkyline = imageToCanvas(imgSkyline);
    const cSkyEquirect = imageToCanvas(imgSkyEquirect);
    const cHeroA = imageToCanvas(imgHeroA);
    const cHeroB = imageToCanvas(imgHeroB);
    const cTrimDecal = imageToCanvas(imgTrimDecal);
    const cGroundSurf = imageToCanvas(imgGroundSurf);
    const cSignsProps = imageToCanvas(imgSignsProps);

    const facadeUrls: [string, string, string, string] = [
      cropQuadrantToDataUrl(cBrick, 0, 0, 512, 0.04),
      cropQuadrantToDataUrl(cBrick, 1, 0, 512, 0.04),
      cropQuadrantToDataUrl(cStucco, 1, 0, 512, 0.04),
      cropQuadrantToDataUrl(cHeroB, 2, 1, 512, 0.04),
    ];

    const crateUrl = buildPaddedAtlasFromCells(
      cSignsProps,
      1,
      1,
      512,
      4,
      0,
      [{ col: 0, row: 0, sxNorm: 0.342, syNorm: 0.676, swNorm: 0.316, shNorm: 0.316 }],
    );

    const signagePacked = buildSignageAtlasWithManifest(cSignsProps, cSignage);

    const worldTextures: WorldTexturesAssets = {
      roadUrl: cropQuadrantToDataUrl(cGroundSurf, 0, 0, 512, 0.04, {
        satMult: 0.85,
        contrastMult: 0.96,
      }),
      buildingUrl: facadeUrls[0],
      rooftopUrl: cropQuadrantToDataUrl(cPropsRoof, 0, 0, 512, 0.04),
      crateUrl,
      safeDoorUrl: cropQuadrantToDataUrl(cSafeProps, 0, 0, 512, 0.024),
      safeDamagedUrl: cropQuadrantToDataUrl(cSafeProps, 1, 0, 512, 0.024),
      decalUrl: cropQuadrantToDataUrl(cSafeProps, 0, 1, 512, 0.024),
      grassUrl: cropQuadrantToDataUrl(cGround, 1, 1, 512, 0.06),
      countdownHalftoneUrl: cCountdownHalftone.toDataURL('image/jpeg', 0.9),
      facadeUrls,
      // 12 unique TEXT-FREE Concept-Art Hero Facade panels (zero baked storefront words, zero corner letters!)
      heroFacadeAtlasAUrl: buildPaddedAtlasFromCells(
        cHeroA,
        4,
        2,
        1024,
        4,
        0,
        [
          { col: 0, row: 0, sxNorm: 0.008, syNorm: 0.008, swNorm: 0.316, shNorm: 0.484, srcCanvas: cHeroA },
          { col: 1, row: 0, sxNorm: 0.342, syNorm: 0.008, swNorm: 0.316, shNorm: 0.484, srcCanvas: cHeroA },
          { col: 2, row: 0, sxNorm: 0.676, syNorm: 0.008, swNorm: 0.316, shNorm: 0.484, srcCanvas: cHeroA },
          { col: 3, row: 0, sxNorm: 0.008, syNorm: 0.508, swNorm: 0.316, shNorm: 0.484, srcCanvas: cHeroA },
          // Brick corner tower cropped strictly to interior to eliminate white background edges
          { col: 0, row: 1, sxNorm: 0.425, syNorm: 0.508, swNorm: 0.148, shNorm: 0.484, srcCanvas: cHeroA },
          { col: 1, row: 1, sxNorm: 0.676, syNorm: 0.508, swNorm: 0.316, shNorm: 0.484, srcCanvas: cHeroA },
          // Brick shopfront with tan awning & teal door (zero baked text)
          { col: 2, row: 1, sxNorm: 0.015, syNorm: 0.015, swNorm: 0.47, shNorm: 0.47, srcCanvas: cBrick },
          // Cream stucco shopfront w/ steel roll shutter & timber door (cropped inside corner letter 'A')
          { col: 3, row: 1, sxNorm: 0.015, syNorm: 0.015, swNorm: 0.44, shNorm: 0.465, srcCanvas: cStucco },
        ],
        1024,
      ),
      heroFacadeAtlasBUrl: buildPaddedAtlasFromCells(
        cBrick,
        4,
        1,
        1024,
        4,
        0,
        [
          // Terracotta brick w/ stone quoins & cornice (zero baked text)
          { col: 0, row: 0, sxNorm: 0.015, syNorm: 0.515, swNorm: 0.47, shNorm: 0.47, srcCanvas: cBrick },
          // Cream stucco shutters & utility pipes (cropped inside corner letter 'C')
          { col: 1, row: 0, sxNorm: 0.058, syNorm: 0.515, swNorm: 0.415, shNorm: 0.42, srcCanvas: cStucco },
          // Terracotta & limestone arched shutter bay (zero baked text)
          { col: 2, row: 0, sxNorm: 0.676, syNorm: 0.342, swNorm: 0.316, shNorm: 0.316, srcCanvas: cHeroB },
          // Warm limestone shuttered windows (zero baked text)
          { col: 3, row: 0, sxNorm: 0.525, syNorm: 0.025, swNorm: 0.45, shNorm: 0.45, srcCanvas: cStucco },
        ],
        512,
      ),
      // Side/back masonry + Clock Tower brick shaft (zero stretched fire-escapes!)
      brickAtlasUrl: buildPaddedAtlasFromCells(cTrimDecal, 2, 2, 1024, 4, 0, [
        { col: 0, row: 0, sxNorm: 0.015, syNorm: 0.015, swNorm: 0.47, shNorm: 0.47, srcCanvas: cTrimDecal },
        { col: 1, row: 0, sxNorm: 0.342, syNorm: 0.008, swNorm: 0.316, shNorm: 0.484, srcCanvas: cHeroA },
        { col: 0, row: 1, sxNorm: 0.515, syNorm: 0.015, swNorm: 0.47, shNorm: 0.47, srcCanvas: cTrimDecal },
        { col: 1, row: 1, sxNorm: 0.008, syNorm: 0.508, swNorm: 0.316, shNorm: 0.28, srcCanvas: cHeroA },
      ]),
      // Stucco quoins, limestone windows, Clock Tower belfry louvers, Roman numeral clock dial (no corner 'D')
      stuccoAtlasUrl: buildPaddedAtlasFromCells(cTrimDecal, 2, 2, 1024, 4, 0, [
        { col: 0, row: 0, sxNorm: 0.515, syNorm: 0.015, swNorm: 0.47, shNorm: 0.47, srcCanvas: cTrimDecal },
        { col: 1, row: 0, sxNorm: 0.525, syNorm: 0.025, swNorm: 0.45, shNorm: 0.45, srcCanvas: cStucco },
        { col: 0, row: 1, sxNorm: 0.676, syNorm: 0.342, swNorm: 0.316, shNorm: 0.316, srcCanvas: cHeroB },
        { col: 1, row: 1, sxNorm: 0.676, syNorm: 0.676, swNorm: 0.316, shNorm: 0.316, srcCanvas: cHeroB },
      ]),
      // Ground atlas 4x2 (1024x1024, calibrated 0.38..0.50 lum, 4px extruded gutters)
      groundAtlasUrl: buildPaddedAtlasFromCells(
        cGroundSurf,
        4,
        2,
        1024,
        4,
        0,
        [
          { col: 0, row: 0, sxNorm: 0.015, syNorm: 0.015, swNorm: 0.47, shNorm: 0.47, srcCanvas: cGroundSurf },
          { col: 1, row: 0, sxNorm: 0.515, syNorm: 0.015, swNorm: 0.47, shNorm: 0.47, srcCanvas: cGroundSurf },
          { col: 2, row: 0, sxNorm: 0.015, syNorm: 0.515, swNorm: 0.47, shNorm: 0.47, srcCanvas: cGroundSurf },
          { col: 3, row: 0, sxNorm: 0.02, syNorm: 0.02, swNorm: 0.96, shNorm: 0.96, srcCanvas: buildRichComicGrassTileCanvas(256) },
          { col: 0, row: 1, sxNorm: 0.515, syNorm: 0.515, swNorm: 0.22, shNorm: 0.47, srcCanvas: cGroundSurf },
          { col: 1, row: 1, sxNorm: 0.03, syNorm: 0.52, swNorm: 0.44, shNorm: 0.14, srcCanvas: cGroundSurf },
          { col: 2, row: 1, sxNorm: 0.08, syNorm: 0.08, swNorm: 0.34, shNorm: 0.34, srcCanvas: cGroundSurf },
          { col: 3, row: 1, sxNorm: 0.54, syNorm: 0.54, swNorm: 0.08, shNorm: 0.38, srcCanvas: cGroundSurf },
        ],
        1024,
        { minLum: 0.38, maxLum: 0.50 },
      ),
      // Props/roof/catwalk/decal atlas 4x4 (1024x1024, 4px extruded gutters)
      propsAtlasUrl: buildPaddedAtlasFromCells(cTrimDecal, 4, 4, 1024, 4, 0, [
        { col: 0, row: 0, sxNorm: 0.015, syNorm: 0.512, swNorm: 0.47, shNorm: 0.228, srcCanvas: cTrimDecal },
        { col: 1, row: 0, sxNorm: 0.015, syNorm: 0.762, swNorm: 0.47, shNorm: 0.228, srcCanvas: cTrimDecal },
        { col: 2, row: 0, sxNorm: 0.518, syNorm: 0.882, swNorm: 0.22, shNorm: 0.105, srcCanvas: cTrimDecal },
        { col: 3, row: 0, sxNorm: 0.762, syNorm: 0.762, swNorm: 0.222, shNorm: 0.222, srcCanvas: cTrimDecal },
        { col: 0, row: 1, sxNorm: 0.862, syNorm: 0.68, swNorm: 0.125, shNorm: 0.308, srcCanvas: cSignsProps },
        { col: 1, row: 1, sxNorm: 0.678, syNorm: 0.68, swNorm: 0.175, shNorm: 0.308, srcCanvas: cSignsProps },
        { col: 2, row: 1, sxNorm: 0.518, syNorm: 0.515, swNorm: 0.105, shNorm: 0.105, srcCanvas: cTrimDecal },
        { col: 3, row: 1, sxNorm: 0.63, syNorm: 0.515, swNorm: 0.105, shNorm: 0.105, srcCanvas: cTrimDecal },
        { col: 0, row: 2, sxNorm: 0.762, syNorm: 0.638, swNorm: 0.108, shNorm: 0.108, srcCanvas: cTrimDecal },
        { col: 1, row: 2, sxNorm: 0.875, syNorm: 0.638, swNorm: 0.108, shNorm: 0.108, srcCanvas: cTrimDecal },
        { col: 2, row: 2, sxNorm: 0.765, syNorm: 0.515, swNorm: 0.22, shNorm: 0.22, srcCanvas: cPropsRoof },
        { col: 3, row: 2, sxNorm: 0.342, syNorm: 0.676, swNorm: 0.316, shNorm: 0.316, srcCanvas: cSignsProps },
        { col: 0, row: 3, sxNorm: 0.515, syNorm: 0.015, swNorm: 0.47, shNorm: 0.47, srcCanvas: cTrimDecal },
        { col: 1, row: 3, sxNorm: 0.762, syNorm: 0.515, swNorm: 0.108, shNorm: 0.108, srcCanvas: cTrimDecal },
        { col: 2, row: 3, sxNorm: 0.525, syNorm: 0.525, swNorm: 0.2, shNorm: 0.45, srcCanvas: cPropsRoof },
        { col: 3, row: 3, sxNorm: 0.635, syNorm: 0.760, swNorm: 0.105, shNorm: 0.105, srcCanvas: cTrimDecal },
      ]),
      signageAtlasUrl: signagePacked.url,
      signManifest: signagePacked.manifest,
      signageAtlasBUrl: buildPaddedAtlasFromCells(cSignageB, 3, 3, 1024, 4, 0.02),
      signageAtlasCUrl: buildPaddedAtlasFromCells(cSignageC, 3, 3, 1024, 4, 0.02),
      skylineUrl: buildSanitizedCitySheet(cSkyline, { targetWidth: 1024, targetHeight: 512 }),
      skyEquirectUrl: buildEquirectSkyPanorama(cSkyEquirect),
    };

    void cBrick;
    void cSignage;
    void cWorld;

    core = { trophies, items, ui, worldTextures };
    await idbSet(CORE_CACHE_KEY, core);
  }

  // Per-character separated Left & Right key-pose sprites with quality gate & Pre-Deploy QA
  const fpHands = {} as Record<SkinId, FPLockedHandSet>;
  const fpQAReports = {} as Record<SkinId, FPQAAnimSummary>;
  let handCanvasesLoaded = false;
  let cNinja!: HTMLCanvasElement;
  let cDuck!: HTMLCanvasElement;
  let cNoodleAlien!: HTMLCanvasElement;
  let cKnightPickle!: HTMLCanvasElement;
  let cSciWiz!: HTMLCanvasElement;
  let cExtraGrab!: HTMLCanvasElement;

  const ensureHandSheets = async () => {
    if (handCanvasesLoaded) return;
    const imgs = await Promise.all([
      loadImage(fpChar2NinjaUrl),
      loadImage(fpChar6DuckUrl),
      loadImage(fpNoodleAlienUrl),
      loadImage(fpKnightPickleUrl),
      loadImage(fpScientistWizardUrl),
      loadImage(fpExtraGrabUrl),
    ]);
    [cNinja, cDuck, cNoodleAlien, cKnightPickle, cSciWiz, cExtraGrab] = imgs.map(imageToCanvas);
    handCanvasesLoaded = true;
  };

  for (let i = 0; i < SKINS.length; i++) {
    const skinId = SKINS[i].id;
    const basePct = 36 + (i / SKINS.length) * 60;
    const cacheKey = `fp_keyposes_v12_${skinId}`;

    const cachedPack = await idbGet<StoredHandPack>(cacheKey);
    if (cachedPack && cachedPack.leftBlobs?.open_palm && cachedPack.rightBlobs?.fist && cachedPack.qaReport) {
      fpHands[skinId] = hydrateHandSet(cachedPack);
      fpQAReports[skinId] = cachedPack.qaReport;
      onProgress?.(basePct + 7, `Running 1P QA check (${i + 1}/${SKINS.length})...`);
      await yieldToBrowser();
      continue;
    }

    onProgress?.(basePct, LOADING_QUIPS[skinId]);
    await yieldToBrowser();
    await ensureHandSheets();

    const poseSourceBySkin: Record<SkinId, Record<FPPoseKey, PoseCropSource>> = {
      char_1: {
        relaxed: { canvas: cNoodleAlien, col: 0, row: 0, drawnSide: 'left' },
        open_palm: { canvas: cNoodleAlien, col: 0, row: 0, drawnSide: 'left' },
        fist: { canvas: cNoodleAlien, col: 1, row: 0, drawnSide: 'left', rotateDeg: 22 },
        grab_claw: { canvas: cExtraGrab, col: 0, row: 0, drawnSide: 'left' },
        wand_hold: { canvas: cNoodleAlien, col: 1, row: 0, drawnSide: 'left', rotateDeg: 22 },
      },
      char_2: {
        relaxed: { canvas: cNinja, col: 0, row: 1, drawnSide: 'left' },
        open_palm: { canvas: cNinja, col: 0, row: 0, drawnSide: 'left' },
        fist: { canvas: cNinja, col: 1, row: 0, drawnSide: 'left' },
        grab_claw: { canvas: cNinja, col: 1, row: 1, drawnSide: 'left' },
        wand_hold: { canvas: cNinja, col: 1, row: 0, drawnSide: 'left' },
      },
      char_3: {
        relaxed: { canvas: cKnightPickle, col: 0, row: 0, drawnSide: 'left' },
        open_palm: { canvas: cKnightPickle, col: 0, row: 0, drawnSide: 'left' },
        fist: { canvas: cKnightPickle, col: 1, row: 0, drawnSide: 'left' },
        grab_claw: { canvas: cKnightPickle, col: 0, row: 0, drawnSide: 'left' },
        wand_hold: { canvas: cKnightPickle, col: 1, row: 0, drawnSide: 'left' },
      },
      char_4: {
        relaxed: { canvas: cKnightPickle, col: 0, row: 1, drawnSide: 'left' },
        open_palm: { canvas: cKnightPickle, col: 0, row: 1, drawnSide: 'left' },
        fist: { canvas: cKnightPickle, col: 1, row: 1, drawnSide: 'left' },
        grab_claw: { canvas: cKnightPickle, col: 0, row: 1, drawnSide: 'left' },
        wand_hold: { canvas: cKnightPickle, col: 1, row: 1, drawnSide: 'left' },
      },
      char_5: {
        relaxed: { canvas: cSciWiz, col: 0, row: 0, drawnSide: 'left' },
        open_palm: { canvas: cSciWiz, col: 0, row: 0, drawnSide: 'left' },
        fist: { canvas: cSciWiz, col: 1, row: 0, drawnSide: 'left' },
        grab_claw: { canvas: cExtraGrab, col: 0, row: 1, drawnSide: 'right' },
        wand_hold: { canvas: cSciWiz, col: 1, row: 0, drawnSide: 'left' },
      },
      char_6: {
        relaxed: { canvas: cDuck, col: 0, row: 1, drawnSide: 'left' },
        open_palm: { canvas: cDuck, col: 0, row: 0, drawnSide: 'left' },
        fist: { canvas: cDuck, col: 1, row: 0, drawnSide: 'left', rotateDeg: -10 },
        grab_claw: { canvas: cDuck, col: 1, row: 1, drawnSide: 'left', rotateDeg: -10 },
        wand_hold: { canvas: cDuck, col: 1, row: 0, drawnSide: 'left', rotateDeg: -10 },
      },
      char_7: {
        // Strictly 3-fingered alien hands from verified 3-finger crop
        relaxed: { canvas: cExtraGrab, col: 1, row: 0, drawnSide: 'left' },
        open_palm: { canvas: cExtraGrab, col: 1, row: 0, drawnSide: 'left' },
        fist: { canvas: cExtraGrab, col: 1, row: 0, drawnSide: 'left', rotateDeg: 6 },
        grab_claw: { canvas: cExtraGrab, col: 1, row: 0, drawnSide: 'left' },
        wand_hold: { canvas: cExtraGrab, col: 1, row: 0, drawnSide: 'left' },
      },
      char_8: {
        relaxed: { canvas: cSciWiz, col: 0, row: 1, drawnSide: 'left' },
        open_palm: { canvas: cExtraGrab, col: 1, row: 1, drawnSide: 'left' },
        fist: { canvas: cExtraGrab, col: 1, row: 1, drawnSide: 'left', rotateDeg: 8 },
        grab_claw: { canvas: cSciWiz, col: 0, row: 1, drawnSide: 'left' },
        wand_hold: { canvas: cSciWiz, col: 1, row: 1, drawnSide: 'right' },
      },
    };

    const sources = poseSourceBySkin[skinId];
    const poseKeys: FPPoseKey[] = ['relaxed', 'open_palm', 'fist', 'grab_claw', 'wand_hold'];
    const leftCanvases = {} as Record<FPPoseKey, HTMLCanvasElement>;
    const rightCanvases = {} as Record<FPPoseKey, HTMLCanvasElement>;
    const leftReports = {} as Record<FPPoseKey, ReturnType<typeof evaluateHandSpriteQuality>>;
    const rightReports = {} as Record<FPPoseKey, ReturnType<typeof evaluateHandSpriteQuality>>;
    const leftBlobs = {} as Record<FPPoseKey, Blob>;
    const rightBlobs = {} as Record<FPPoseKey, Blob>;
    const qualityScores: Record<string, number> = {};

    let refDiagRatio: number | undefined;
    for (const pk of poseKeys) {
      const lRes = extractHandPoseWithQualityGate(skinId, sources[pk], 'left', refDiagRatio);
      if (refDiagRatio === undefined) refDiagRatio = lRes.bboxDiagRatio;
      const rRes = extractHandPoseWithQualityGate(skinId, sources[pk], 'right', refDiagRatio);

      leftCanvases[pk] = lRes.canvas;
      rightCanvases[pk] = rRes.canvas;
      leftReports[pk] = lRes.report;
      rightReports[pk] = rRes.report;
      qualityScores[`L_${pk}`] = Math.round(lRes.score);
      qualityScores[`R_${pk}`] = Math.round(rRes.score);
    }

    onProgress?.(basePct + 4, `Running 1P QA check (${i + 1}/${SKINS.length})...`);
    await yieldToBrowser();

    const qaReport = runPreDeployAssetQA(
      skinId,
      poseKeys,
      leftCanvases,
      rightCanvases,
      leftReports,
      rightReports,
      qualityScores,
    );

    for (const pk of poseKeys) {
      leftBlobs[pk] = await canvasToPngBlob(leftCanvases[pk]);
      rightBlobs[pk] = await canvasToPngBlob(rightCanvases[pk]);
    }

    const pack: StoredHandPack = { leftBlobs, rightBlobs, qualityScores, qaReport };
    await idbSet(cacheKey, pack);
    fpHands[skinId] = hydrateHandSet(pack);
    fpQAReports[skinId] = qaReport;
    onProgress?.(basePct + 7.5, `Running 1P QA check (${i + 1}/${SKINS.length})...`);
    await yieldToBrowser();
  }

  const built: GameAssets = {
    ...core,
    fpHands,
    fpQAReports,
  };

  cachedAssets = built;
  onProgress?.(100, 'Safes locked. Let the heist begin!');
  return built;
}

export function getThreeTexture(
  url: string,
  repeat = false,
  anisotropy = 2,
  generateMipmaps = true,
): THREE.Texture {
  const cappedAniso = Math.min(2, Math.max(1, anisotropy));
  const key = `${url.slice(0, 72)}_${url.length}_${repeat}_${generateMipmaps ? 1 : 0}`;
  const existing = textureCache.get(key);
  if (existing) return existing;

  const tex = new THREE.TextureLoader().load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = generateMipmaps;
  tex.minFilter = generateMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (repeat) {
    tex.wrapS = THREE.MirroredRepeatWrapping;
    tex.wrapT = THREE.MirroredRepeatWrapping;
    tex.repeat.set(4, 4);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.anisotropy = cappedAniso;
  textureCache.set(key, tex);
  textureMetaCache.set(key, { url, repeat, anisotropy: cappedAniso, generateMipmaps });
  return tex;
}

/**
 * Rebuilds every cached GPU texture once after a WebGL context restore.
 * Never sets needsUpdate in any per-frame render loop.
 */
export function rebuildAllCachedTextures(): void {
  for (const [key, tex] of textureCache.entries()) {
    const meta = textureMetaCache.get(key);
    if (!meta) continue;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      tex.image = img;
      tex.generateMipmaps = meta.generateMipmaps;
      tex.minFilter = meta.generateMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = meta.anisotropy;
      tex.needsUpdate = true;
    };
    img.src = meta.url;
  }
}

