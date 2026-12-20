import { GraphicsPreset, SkinId } from '../types/game';

export const MAP_CONFIG = {
  sizeMeters: 162,
  halfSize: 81,
  plazaRadius: 16,
  ringRoadInnerRadius: 16,
  ringRoadOuterRadius: 28,
  spatialGridCellSize: 8,
  maxCollisionProxies: 450,
  minSolidPropSize: 1.2,
  minVaultSpacing: 40,
  maxItemBoxReachRadius: 30,
  trampolineLaunchHeight: 12,
  boostLaneSpeedMult: 1.25,
  boostLaneDurationSec: 2.0,
  trainCycleSec: 45,
  trainPassDurationSec: 9,
  lodDistances: {
    lod0Max: 34,
    lod1Max: 82,
  },
  budgets: {
    maxDrawCalls: 150,
    maxVisibleTriangles: 200000,
    maxTextureMemoryMB: 100,
    lowTextureMemoryMB: 70,
    maxPostFxMsMedium: 2.5,
    maxStringBulbs: 200,
    maxPigeons: 12,
    maxTrianglesPerBuilding: 1800,
  },
  graphicsPresets: {
    low: {
      maxDpr: 1.25,
      lodBias: 0.65,
      propDensity: 0.5,
      enableTrain: false,
      enablePigeons: false,
      shadowMapSize: 512,
      enableShadows: false,
      enablePostFx: true,
      enableBloom: false,
      enableHalftone: false,
    },
    medium: {
      maxDpr: 1.5,
      lodBias: 0.85,
      propDensity: 0.78,
      enableTrain: true,
      enablePigeons: true,
      shadowMapSize: 768,
      enableShadows: true,
      enablePostFx: true,
      enableBloom: false,
      enableHalftone: true,
    },
    high: {
      maxDpr: 2.0,
      lodBias: 1.0,
      propDensity: 1.0,
      enableTrain: true,
      enablePigeons: true,
      shadowMapSize: 1024,
      enableShadows: true,
      enablePostFx: true,
      enableBloom: true,
      enableHalftone: true,
    },
  } as Record<
    GraphicsPreset,
    {
      maxDpr: number;
      lodBias: number;
      propDensity: number;
      enableTrain: boolean;
      enablePigeons: boolean;
      shadowMapSize: number;
      enableShadows: boolean;
      enablePostFx: boolean;
      enableBloom: boolean;
      enableHalftone: boolean;
    }
  >,
} as const;

export const ARENA_HALF_SIZE = MAP_CONFIG.halfSize;
export const CLUTCH_PROXIMITY_RADIUS = 15.0;

/**
 * Top-down plan uses (xEast, yNorth) in meters relative to Central Clock Tower Plaza (0,0).
 * Engine 3D coordinates map X = xEast, Z = -yNorth.
 */
export function toWorldXZ(xEast: number, yNorth: number): { x: number; z: number } {
  return { x: xEast, z: -yNorth };
}

export type BoxSurfaceKind = 'building' | 'rooftop' | 'plaza' | 'crate' | 'wall';

export interface BoxVolume {
  id: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  baseY: number;
  topY: number;
  kind: BoxSurfaceKind;
  color: number;
  chunkId?: string;
}

export interface CylinderVolume {
  id: string;
  x: number;
  z: number;
  radius: number;
  baseY: number;
  topY: number;
  kind: 'plaza' | 'building' | 'wall';
}

export interface RampVolume {
  id: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  lowY: number;
  highY: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  color: number;
}

export type BuildingFacadeStyle = 'brick' | 'stucco' | 'stone' | 'shop';
export type BuildingRoofStyle = 'terracotta' | 'slate' | 'flat';

export interface BuildingFootprintSpec {
  id: string;
  chunkId: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  baseY: number;
  topY: number;
  stories: number;
  variant: number; // 0..9 modular kit variants
  facadeStyle: BuildingFacadeStyle;
  roofStyle: BuildingRoofStyle;
  walkableRoof: boolean;
  signIndex?: number; // index into 4x4 signage atlas manifest (0..13)
  hasCollisionProxy: boolean;
}

export interface CatwalkSpec {
  id: string;
  chunkId: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  y: number;
  thickness: number;
  axis: 'x' | 'z';
  style: 'rooftop_catwalk' | 'pedestrian_bridge' | 'pedestrian_landing';
  railHeight: number;
  openSides?: Array<'n' | 's' | 'e' | 'w'>;
}

export interface RoadSegmentSpec {
  id: string;
  kind: 'avenue' | 'diagonal' | 'alley' | 'outer_loop' | 'crosswalk';
  x: number;
  z: number;
  width: number;
  length: number;
  yawRad: number;
}

export interface BoostLaneSpec {
  id: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  y: number;
  dirX: number;
  dirZ: number;
}

export interface TrampolinePad {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  launchHeight: number;
  kind: 'trampoline';
}

export type VaultThemeId =
  | 'noodle'
  | 'dojo'
  | 'scrap'
  | 'pickle'
  | 'lab'
  | 'gym'
  | 'ufo'
  | 'cone';

export interface VaultDistrictSpec {
  vaultNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  slotIndex: number;
  id: string;
  name: string;
  theme: VaultThemeId;
  xEast: number;
  yNorth: number;
  safeX: number;
  safeY: number;
  safeZ: number;
  spawnX: number;
  spawnY: number;
  spawnZ: number;
  facingYaw: number;
  courtyardRadius: number;
  padRadius: number;
  approachCount: number;
  hidingCorners: number;
}

export type ArenaPropKind =
  | 'crate'
  | 'lamp'
  | 'bollard'
  | 'bench'
  | 'trash'
  | 'dumpster'
  | 'barrier'
  | 'barrel'
  | 'tree'
  | 'car'
  | 'awning'
  | 'sign'
  | 'market_stall'
  | 'fountain';

export interface PropPlacement {
  id: string;
  kind: ArenaPropKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  height: number; // used to enforce minSolidPropSize = 1.2m
  solid: boolean;
  yaw: number;
  colorTint?: number;
  vaultNumber?: number; // if set, only renders themed props when vault is active
  signIndex?: number;
}

export interface StringLightSpanSpec {
  id: string;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  bulbs: number;
  sag: number;
}

export interface DecorZoneSpec {
  id: string;
  kind: 'plaza' | 'park' | 'vault_courtyard' | 'train_corridor';
  x: number;
  z: number;
  radius: number;
}

export type VaultGardenPieceKind = 'planter' | 'bench' | 'post' | 'flower_bed' | 'tree';

export type TreeSpecies = 'oak' | 'cypress' | 'willow';
export type GreenZoneKind = 'park' | 'median' | 'courtyard' | 'vault_lawn' | 'curb_planter';

export interface GreenLawnPatchSpec {
  id: string;
  parkId: string;
  kind: GreenZoneKind;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  y: number;
  tint: number;
  chunkId: string;
}

export interface TreePlacementSpec {
  id: string;
  species: TreeSpecies;
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  tint: number;
  trunkRadius: number;
  context: 'park' | 'boulevard' | 'vault';
  chunkId: string;
}

export interface RooftopGardenSpec {
  id: string;
  buildingId: string;
  chunkId: string;
  x: number;
  y: number;
  z: number;
  halfW: number;
  halfD: number;
  yaw: number;
  flowerTint: number;
}

export interface GrassTuftSpec {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  isFlower: boolean;
  tint: number;
}

export interface VaultGardenPieceSpec {
  id: string;
  vaultNumber: number;
  kind: VaultGardenPieceKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  halfW: number;
  halfD: number;
  height: number;
  radius?: number;
  tint?: number;
  clearanceDistFromSafe: number;
}

export function deriveLaunchVelocity(height: number, gravity = 32): number {
  return Math.sqrt(2 * gravity * height);
}

// --- 1. 8 Vault Districts (from Top-Down Plan, converted via toWorldXZ, all adjacent pairs >= 42m >= 40m) ---
const RAW_VAULTS: Array<{
  num: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  name: string;
  theme: VaultThemeId;
  xEast: number;
  yNorth: number;
}> = [
  { num: 1, name: 'Vault 1 · NE Corner', theme: 'noodle', xEast: 61, yNorth: 59 },
  { num: 2, name: 'Vault 2 · East Row', theme: 'dojo', xEast: 68, yNorth: 11 },
  { num: 3, name: 'Vault 3 · SE Corner', theme: 'scrap', xEast: 62, yNorth: -62 },
  { num: 4, name: 'Vault 4 · South Plaza', theme: 'pickle', xEast: 0, yNorth: -66 },
  { num: 5, name: 'Vault 5 · SW Park', theme: 'lab', xEast: -60, yNorth: -64 },
  { num: 6, name: 'Vault 6 · West Rail', theme: 'gym', xEast: -66, yNorth: -2 },
  { num: 7, name: 'Vault 7 · NW Terrace', theme: 'ufo', xEast: -50, yNorth: 49 },
  { num: 8, name: 'Vault 8 · North Alcove', theme: 'cone', xEast: 19, yNorth: 60 },
];

export const VAULT_DISTRICTS: VaultDistrictSpec[] = RAW_VAULTS.map((v, idx) => {
  const { x: safeX, z: safeZ } = toWorldXZ(v.xEast, v.yNorth);
  const radial = Math.hypot(safeX, safeZ) || 1;
  const inX = -safeX / radial;
  const inZ = -safeZ / radial;
  const spawnX = Math.round((safeX + inX * 5.2) * 100) / 100;
  const spawnZ = Math.round((safeZ + inZ * 5.2) * 100) / 100;
  // Yaw convention: forward is (-sin(yaw), -cos(yaw)). Facing toward (0,0) from spawn uses atan2(spawnX, spawnZ).
  const facingYaw = Math.atan2(spawnX, spawnZ);
  return {
    vaultNumber: v.num,
    slotIndex: idx,
    id: `vault_${v.num}`,
    name: v.name,
    theme: v.theme,
    xEast: v.xEast,
    yNorth: v.yNorth,
    safeX,
    safeY: 0,
    safeZ,
    spawnX,
    spawnY: 0,
    spawnZ,
    facingYaw,
    courtyardRadius: 10,
    padRadius: 4.2,
    approachCount: 2,
    hidingCorners: 2,
  };
});

export const SAFE_SLOTS = VAULT_DISTRICTS;

const VAULT_SUBSET_BY_PLAYERS: Record<number, number[]> = {
  1: [2, 6],
  2: [2, 6],
  3: [2, 7, 4],
  4: [1, 7, 5, 3],
  5: [2, 8, 7, 5, 3],
  6: [2, 8, 7, 6, 4, 3],
  7: [2, 3, 4, 5, 6, 7, 8],
  8: [1, 2, 3, 4, 5, 6, 7, 8],
};

export function getActiveVaultIndices(playerCount: number): number[] {
  const clamped = Math.max(1, Math.min(8, Math.round(playerCount)));
  return [...VAULT_SUBSET_BY_PLAYERS[clamped]];
}

export function getActiveVaultSlots(playerCount: number): VaultDistrictSpec[] {
  const activeNums = getActiveVaultIndices(playerCount);
  return activeNums
    .map((num) => VAULT_DISTRICTS.find((v) => v.vaultNumber === num))
    .filter((v): v is VaultDistrictSpec => Boolean(v));
}

export function skinIdToVaultTheme(skinId: SkinId): VaultThemeId {
  switch (skinId) {
    case 'char_1':
      return 'noodle';
    case 'char_2':
      return 'dojo';
    case 'char_3':
      return 'scrap';
    case 'char_4':
      return 'pickle';
    case 'char_5':
      return 'lab';
    case 'char_6':
      return 'gym';
    case 'char_7':
      return 'ufo';
    case 'char_8':
    default:
      return 'cone';
  }
}

// --- 2. 8 Octagonal Inner Building Blocks + Outer Perimeter Buildings (56 visual buildings, <= 50 building collision proxies) ---
function makeBoxFromBounds(
  id: string,
  chunkId: string,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  baseY: number,
  topY: number,
  kind: BoxSurfaceKind,
  color: number,
): BoxVolume {
  return {
    id,
    chunkId,
    x: (minX + maxX) * 0.5,
    z: (minZ + maxZ) * 0.5,
    halfW: (maxX - minX) * 0.5,
    halfD: (maxZ - minZ) * 0.5,
    baseY,
    topY,
    kind,
    color,
  };
}

interface InnerOctantTemplate {
  chunkId: string;
  flipX: 1 | -1;
  flipY: 1 | -1;
  swapXY: boolean;
  startVariant: number;
}

const OCTANT_CONFIGS: InnerOctantTemplate[] = [
  { chunkId: 'chunk_n', flipX: 1, flipY: 1, swapXY: false, startVariant: 0 }, // 0: N-NE
  { chunkId: 'chunk_e', flipX: 1, flipY: 1, swapXY: true, startVariant: 2 }, // 1: E-NE
  { chunkId: 'chunk_e', flipX: -1, flipY: 1, swapXY: true, startVariant: 4 }, // 2: E-SE
  { chunkId: 'chunk_s', flipX: 1, flipY: -1, swapXY: false, startVariant: 6 }, // 3: S-SE
  { chunkId: 'chunk_s', flipX: -1, flipY: -1, swapXY: false, startVariant: 8 }, // 4: S-SW
  { chunkId: 'chunk_w', flipX: -1, flipY: -1, swapXY: true, startVariant: 1 }, // 5: W-SW
  { chunkId: 'chunk_w', flipX: 1, flipY: -1, swapXY: true, startVariant: 3 }, // 6: W-NW
  { chunkId: 'chunk_n', flipX: -1, flipY: 1, swapXY: false, startVariant: 5 }, // 7: N-NW
];

function transformOctantRect(
  minA: number,
  maxA: number,
  minB: number,
  maxB: number,
  cfg: InnerOctantTemplate,
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const x0 = cfg.flipX * minA;
  const x1 = cfg.flipX * maxA;
  const y0 = cfg.flipY * minB;
  const y1 = cfg.flipY * maxB;
  const rawXMin = Math.min(x0, x1);
  const rawXMax = Math.max(x0, x1);
  const rawYMin = Math.min(y0, y1);
  const rawYMax = Math.max(y0, y1);

  const eMin = cfg.swapXY ? rawYMin : rawXMin;
  const eMax = cfg.swapXY ? rawYMax : rawXMax;
  const nMin = cfg.swapXY ? rawXMin : rawYMin;
  const nMax = cfg.swapXY ? rawXMax : rawYMax;

  const p0 = toWorldXZ(eMin, nMin);
  const p1 = toWorldXZ(eMax, nMax);
  return {
    minX: Math.min(p0.x, p1.x),
    maxX: Math.max(p0.x, p1.x),
    minZ: Math.min(p0.z, p1.z),
    maxZ: Math.max(p0.z, p1.z),
  };
}

const BUILDINGS: BuildingFootprintSpec[] = [];
const COLLISION_BOXES: BoxVolume[] = [];
const RAMPS: RampVolume[] = [];

// Populate 8 inner octagonal blocks (32 buildings, 1:1 exact proxies) + 8 courtyard staircases
OCTANT_CONFIGS.forEach((cfg, octIdx) => {
  const bSpecs: Array<{
    suffix: string;
    a0: number;
    a1: number;
    b0: number;
    b1: number;
    topY: number;
    stories: number;
    facade: BuildingFacadeStyle;
    roof: BuildingRoofStyle;
    walkable: boolean;
  }> = [
    // Spine South (walkable 7.2m flat rooftop connecting across cardinal avenue & courtyard!)
    {
      suffix: 'spine_s',
      a0: 6.5,
      a1: 13.5,
      b0: 33.5,
      b1: 40.5,
      topY: 7.2,
      stories: 2,
      facade: octIdx % 2 === 0 ? 'brick' : 'stucco',
      roof: 'flat',
      walkable: true,
    },
    // Spine North (4-story pitched landmark corner, 3.0m alley gap at b=[40.5, 43.5])
    {
      suffix: 'spine_n',
      a0: 6.5,
      a1: 13.5,
      b0: 43.5,
      b1: 50.0,
      topY: 12.6 + (octIdx % 2) * 0.9,
      stories: 4,
      facade: octIdx % 2 === 0 ? 'stucco' : 'brick',
      roof: octIdx % 3 === 0 ? 'slate' : 'terracotta',
      walkable: false,
    },
    // Outer Cap Building (3-story, 3.0m alley gap at a=[13.5, 16.5])
    {
      suffix: 'cap',
      a0: 16.5,
      a1: 29.0,
      b0: 43.5,
      b1: 50.0,
      topY: 10.2 + ((octIdx + 1) % 3) * 0.8,
      stories: 3,
      facade: octIdx % 3 === 0 ? 'stone' : 'brick',
      roof: octIdx % 2 === 0 ? 'terracotta' : 'slate',
      walkable: false,
    },
    // Courtyard Wing (walkable 7.2m flat rooftop facing inner courtyard & diagonal avenue)
    {
      suffix: 'wing',
      a0: 18.0,
      a1: 27.5,
      b0: 35.0,
      b1: 40.5,
      topY: 7.2,
      stories: 2,
      facade: 'shop',
      roof: 'flat',
      walkable: true,
    },
  ];

  bSpecs.forEach((bs, bi) => {
    const r = transformOctantRect(bs.a0, bs.a1, bs.b0, bs.b1, cfg);
    const id = `inner_${octIdx}_${bs.suffix}`;
    const bldg: BuildingFootprintSpec = {
      id,
      chunkId: cfg.chunkId,
      x: (r.minX + r.maxX) * 0.5,
      z: (r.minZ + r.maxZ) * 0.5,
      halfW: (r.maxX - r.minX) * 0.5,
      halfD: (r.maxZ - r.minZ) * 0.5,
      baseY: 0,
      topY: bs.topY,
      stories: bs.stories,
      variant: (cfg.startVariant + bi) % 10,
      facadeStyle: bs.facade,
      roofStyle: bs.roof,
      walkableRoof: bs.walkable,
      signIndex: (octIdx * 2 + bi) % 14,
      hasCollisionProxy: true,
    };
    BUILDINGS.push(bldg);
    COLLISION_BOXES.push({
      id,
      chunkId: cfg.chunkId,
      x: bldg.x,
      z: bldg.z,
      halfW: bldg.halfW,
      halfD: bldg.halfD,
      baseY: 0,
      topY: bldg.topY,
      kind: bs.walkable ? 'rooftop' : 'building',
      color: bs.facade === 'brick' ? 0xb5664c : 0xd8c3a5,
    });
    if (!bs.walkable) {
      const w = bldg.halfW * 2;
      const d = bldg.halfD * 2;
      const roofH = Math.min(2.6, Math.max(1.5, Math.min(w, d) * 0.24));
      COLLISION_BOXES.push({
        id: `${id}_roof`,
        chunkId: cfg.chunkId,
        x: bldg.x,
        z: bldg.z,
        halfW: bldg.halfW * 0.88,
        halfD: bldg.halfD * 0.88,
        baseY: bldg.topY - 0.05,
        topY: bldg.topY + roofH * 0.78,
        kind: 'wall',
        color: 0x000000,
      });
    }
  });

  // Courtyard staircase leading head-on up to Wing rooftop (y=7.2m) from front apron without clipping Spine or Wing
  // Local octant rect: a ∈ [18.0, 21.0] (3m wide), b ∈ [25.2, 35.0] (9.8m run -> 36.3 deg slope)
  const sr = transformOctantRect(18.0, 21.0, 25.2, 35.0, cfg);
  const axis: 'x' | 'z' = cfg.swapXY ? 'x' : 'z';
  // High end sits at b1=35.0 (north in base octant)
  const dir: 1 | -1 = cfg.swapXY
    ? cfg.flipY === 1
      ? 1
      : -1
    : cfg.flipY === 1
      ? -1
      : 1;
  RAMPS.push({
    id: `ramp_courtyard_${octIdx}`,
    x: (sr.minX + sr.maxX) * 0.5,
    z: (sr.minZ + sr.maxZ) * 0.5,
    halfW: (sr.maxX - sr.minX) * 0.5,
    halfD: (sr.maxZ - sr.minZ) * 0.5,
    lowY: 0,
    highY: 7.2,
    axis,
    dir,
    color: 0x94a3b8,
  });
});

// Outer Perimeter Building Rows (24 distinct visual rowhouses sharing 12 merged edge collision proxies)
interface PerimeterBlockSpec {
  id: string;
  chunkId: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
  subdivideAxis: 'x' | 'z';
  segments: number;
}

const PERIMETER_BLOCKS: PerimeterBlockSpec[] = [
  // North edge (z = -81..-72), leaving V7(-50,-49) courtyard open & V8(19,-60) courtyard open & V1(61,-59) open
  { id: 'perim_n_west', chunkId: 'chunk_nw', minX: -80.8, maxX: -24.0, minZ: -80.8, maxZ: -72.0, topY: 11.5, subdivideAxis: 'x', segments: 3 },
  { id: 'perim_n_mid', chunkId: 'chunk_n', minX: -20.0, maxX: 6.0, minZ: -80.8, maxZ: -72.0, topY: 12.2, subdivideAxis: 'x', segments: 2 },
  { id: 'perim_n_east', chunkId: 'chunk_ne', minX: 10.0, maxX: 80.8, minZ: -80.8, maxZ: -72.0, topY: 12.8, subdivideAxis: 'x', segments: 4 },

  // South edge (z = 73..80.8), leaving V5(-60,64) open, V4(0,66) open, V3(62,62) open
  { id: 'perim_s_west', chunkId: 'chunk_sw', minX: -80.8, maxX: -24.0, minZ: 74.0, maxZ: 80.8, topY: 11.2, subdivideAxis: 'x', segments: 3 },
  { id: 'perim_s_mid', chunkId: 'chunk_s', minX: -20.0, maxX: 20.0, minZ: 74.5, maxZ: 80.8, topY: 12.5, subdivideAxis: 'x', segments: 2 },
  { id: 'perim_s_east', chunkId: 'chunk_se', minX: 24.0, maxX: 80.8, minZ: 73.5, maxZ: 80.8, topY: 11.8, subdivideAxis: 'x', segments: 3 },

  // East edge (x = 73.5..80.8), leaving V1(61,-59), V2(68,-11), V3(62,62) clear
  { id: 'perim_e_north', chunkId: 'chunk_ne', minX: 73.5, maxX: 80.8, minZ: -72.0, maxZ: -24.0, topY: 11.6, subdivideAxis: 'z', segments: 2 },
  { id: 'perim_e_mid', chunkId: 'chunk_e', minX: 74.5, maxX: 80.8, minZ: -20.0, maxZ: 20.0, topY: 12.0, subdivideAxis: 'z', segments: 2 },
  { id: 'perim_e_south', chunkId: 'chunk_se', minX: 73.5, maxX: 80.8, minZ: 24.0, maxZ: 73.5, topY: 11.4, subdivideAxis: 'z', segments: 2 },

  // West edge (x = -80.8..-74.5), keeping west scenic train line clear around x = -72.0 & V6(-66, 2) clear
  { id: 'perim_w_north', chunkId: 'chunk_nw', minX: -80.8, maxX: -74.5, minZ: -72.0, maxZ: -24.0, topY: 11.8, subdivideAxis: 'z', segments: 2 },
  { id: 'perim_w_mid', chunkId: 'chunk_w', minX: -80.8, maxX: -74.5, minZ: -20.0, maxZ: 20.0, topY: 10.8, subdivideAxis: 'z', segments: 2 },
  { id: 'perim_w_south', chunkId: 'chunk_sw', minX: -80.8, maxX: -74.5, minZ: 24.0, maxZ: 74.0, topY: 12.2, subdivideAxis: 'z', segments: 2 },
];

PERIMETER_BLOCKS.forEach((pb, pbIdx) => {
  // Single merged collision proxy per perimeter row + invisible roof wall up to 32m
  COLLISION_BOXES.push(
    makeBoxFromBounds(
      pb.id,
      pb.chunkId,
      pb.minX,
      pb.maxX,
      pb.minZ,
      pb.maxZ,
      0,
      pb.topY,
      'building',
      0xa3644d,
    ),
    makeBoxFromBounds(
      `${pb.id}_roof_wall`,
      pb.chunkId,
      pb.minX,
      pb.maxX,
      pb.minZ,
      pb.maxZ,
      pb.topY - 0.2,
      32,
      'wall',
      0x000000,
    ),
  );
  // Subdivide visually into varied brick/stucco rowhouses sharing the exact same outer AABB faces
  for (let s = 0; s < pb.segments; s++) {
    const t0 = s / pb.segments;
    const t1 = (s + 1) / pb.segments;
    const sx0 = pb.subdivideAxis === 'x' ? pb.minX + (pb.maxX - pb.minX) * t0 : pb.minX;
    const sx1 = pb.subdivideAxis === 'x' ? pb.minX + (pb.maxX - pb.minX) * t1 : pb.maxX;
    const sz0 = pb.subdivideAxis === 'z' ? pb.minZ + (pb.maxZ - pb.minZ) * t0 : pb.minZ;
    const sz1 = pb.subdivideAxis === 'z' ? pb.minZ + (pb.maxZ - pb.minZ) * t1 : pb.maxZ;
    BUILDINGS.push({
      id: `${pb.id}_row_${s}`,
      chunkId: pb.chunkId,
      x: (sx0 + sx1) * 0.5,
      z: (sz0 + sz1) * 0.5,
      halfW: (sx1 - sx0) * 0.5,
      halfD: (sz1 - sz0) * 0.5,
      baseY: 0,
      topY: pb.topY,
      stories: pb.topY >= 12 ? 4 : 3,
      variant: (pbIdx * 3 + s) % 10,
      facadeStyle: (pbIdx + s) % 2 === 0 ? 'brick' : 'stucco',
      roofStyle: (pbIdx + s) % 3 === 0 ? 'slate' : 'terracotta',
      walkableRoof: false,
      signIndex: (pbIdx * 2 + s) % 14,
      hasCollisionProxy: false,
    });
  }
});

// Outer-Belt City Buildings filling dead open spaces behind inner ring (clear of roads, vaults, and train line)
const OUTER_BELT_BUILDINGS: Array<{
  id: string;
  chunkId: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
  facade: BuildingFacadeStyle;
  roof: BuildingRoofStyle;
  variant: number;
}> = [
  { id: 'outer_bldg_n_west', chunkId: 'chunk_nw', minX: -32, maxX: -20, minZ: -70, maxZ: -61, topY: 10.5, facade: 'brick', roof: 'terracotta', variant: 1 },
  { id: 'outer_bldg_n_mid', chunkId: 'chunk_n', minX: -13, maxX: -7, minZ: -69.5, maxZ: -61.5, topY: 9.6, facade: 'shop', roof: 'slate', variant: 4 },
  { id: 'outer_bldg_n_east', chunkId: 'chunk_ne', minX: 30, maxX: 41, minZ: -70, maxZ: -61, topY: 11.0, facade: 'stucco', roof: 'terracotta', variant: 2 },
  { id: 'outer_bldg_e_north', chunkId: 'chunk_ne', minX: 61, maxX: 70, minZ: -43, maxZ: -31, topY: 10.2, facade: 'brick', roof: 'slate', variant: 5 },
  { id: 'outer_bldg_e_south', chunkId: 'chunk_se', minX: 61, maxX: 70, minZ: 29, maxZ: 41, topY: 10.8, facade: 'stucco', roof: 'terracotta', variant: 7 },
  { id: 'outer_bldg_s_east', chunkId: 'chunk_se', minX: 29, maxX: 41, minZ: 61, maxZ: 70, topY: 10.4, facade: 'brick', roof: 'terracotta', variant: 3 },
  { id: 'outer_bldg_s_mid', chunkId: 'chunk_s', minX: 8, maxX: 16, minZ: 61, maxZ: 70, topY: 9.8, facade: 'shop', roof: 'slate', variant: 6 },
  { id: 'outer_bldg_s_west', chunkId: 'chunk_sw', minX: -38, maxX: -26, minZ: 61, maxZ: 70, topY: 10.6, facade: 'stucco', roof: 'terracotta', variant: 8 },
  { id: 'outer_bldg_w_north', chunkId: 'chunk_w', minX: -67.5, maxX: -60.5, minZ: -36, maxZ: -24, topY: 9.8, facade: 'brick', roof: 'slate', variant: 0 },
  { id: 'outer_bldg_w_south', chunkId: 'chunk_sw', minX: -67.5, maxX: -60.5, minZ: 28, maxZ: 40, topY: 10.2, facade: 'stucco', roof: 'terracotta', variant: 9 },
];

OUTER_BELT_BUILDINGS.forEach((ob, idx) => {
  const bldg: BuildingFootprintSpec = {
    id: ob.id,
    chunkId: ob.chunkId,
    x: (ob.minX + ob.maxX) * 0.5,
    z: (ob.minZ + ob.maxZ) * 0.5,
    halfW: (ob.maxX - ob.minX) * 0.5,
    halfD: (ob.maxZ - ob.minZ) * 0.5,
    baseY: 0,
    topY: ob.topY,
    stories: 3,
    variant: ob.variant,
    facadeStyle: ob.facade,
    roofStyle: ob.roof,
    walkableRoof: false,
    signIndex: (idx * 3 + 2) % 14,
    hasCollisionProxy: true,
  };
  BUILDINGS.push(bldg);
  COLLISION_BOXES.push({
    id: ob.id,
    chunkId: ob.chunkId,
    x: bldg.x,
    z: bldg.z,
    halfW: bldg.halfW,
    halfD: bldg.halfD,
    baseY: 0,
    topY: bldg.topY,
    kind: 'building',
    color: ob.facade === 'brick' ? 0xb5664c : 0xd8c3a5,
  });
  const w = bldg.halfW * 2;
  const d = bldg.halfD * 2;
  const roofH = Math.min(2.6, Math.max(1.5, Math.min(w, d) * 0.24));
  COLLISION_BOXES.push({
    id: `${ob.id}_roof`,
    chunkId: ob.chunkId,
    x: bldg.x,
    z: bldg.z,
    halfW: bldg.halfW * 0.88,
    halfD: bldg.halfD * 0.88,
    baseY: bldg.topY - 0.05,
    topY: bldg.topY + roofH * 0.78,
    kind: 'wall',
    color: 0x000000,
  });
});

// Close perimeter alley gaps with solid brick fences + full-height invisible barriers so no perimeter escape is reachable
const PERIMETER_FENCES: BoxVolume[] = [
  makeBoxFromBounds('fence_n_w', 'chunk_nw', -24.0, -20.0, -80.8, -79.2, 0, 32, 'wall', 0x64748b),
  makeBoxFromBounds('fence_n_e', 'chunk_n', 6.0, 10.0, -80.8, -79.2, 0, 32, 'wall', 0x64748b),
  makeBoxFromBounds('fence_s_w', 'chunk_sw', -24.0, -20.0, 79.2, 80.8, 0, 32, 'wall', 0x64748b),
  makeBoxFromBounds('fence_s_e', 'chunk_se', 20.0, 24.0, 79.2, 80.8, 0, 32, 'wall', 0x64748b),
  makeBoxFromBounds('fence_e_n', 'chunk_ne', 79.2, 80.8, -24.0, -20.0, 0, 32, 'wall', 0x64748b),
  makeBoxFromBounds('fence_e_s', 'chunk_se', 79.2, 80.8, 20.0, 24.0, 0, 32, 'wall', 0x64748b),
  makeBoxFromBounds('fence_w_n', 'chunk_nw', -80.8, -79.2, -24.0, -20.0, 0, 32, 'wall', 0x64748b),
  makeBoxFromBounds('fence_w_s', 'chunk_sw', -80.8, -79.2, 20.0, 24.0, 0, 32, 'wall', 0x64748b),
];
COLLISION_BOXES.push(...PERIMETER_FENCES);

// 4 Invisible Perimeter Boundary Walls sitting just inside +-81m
const BOUNDARY_WALLS: BoxVolume[] = [
  { id: 'bound_north', chunkId: 'chunk_plaza', x: 0, z: -81.5, halfW: 82, halfD: 0.5, baseY: 0, topY: 32, kind: 'wall', color: 0x000000 },
  { id: 'bound_south', chunkId: 'chunk_plaza', x: 0, z: 81.5, halfW: 82, halfD: 0.5, baseY: 0, topY: 32, kind: 'wall', color: 0x000000 },
  { id: 'bound_east', chunkId: 'chunk_plaza', x: 81.5, z: 0, halfW: 0.5, halfD: 82, baseY: 0, topY: 32, kind: 'wall', color: 0x000000 },
  { id: 'bound_west', chunkId: 'chunk_plaza', x: -81.5, z: 0, halfW: 0.5, halfD: 82, baseY: 0, topY: 32, kind: 'wall', color: 0x000000 },
];
COLLISION_BOXES.push(...BOUNDARY_WALLS);

// --- 3. Central Clock Tower Plaza (Tower Cylinder + Cylindrical Fountains + Axis-Aligned Market Stalls) ---
const PLAZA_FOUNTAINS: Array<{ id: string; x: number; z: number }> = [
  { id: 'plaza_fountain_e', x: 11.4, z: 0 },
  { id: 'plaza_fountain_w', x: -11.4, z: 0 },
];

const CYLINDERS: CylinderVolume[] = [
  {
    id: 'clock_tower_base',
    x: 0,
    z: 0,
    radius: 4.2,
    baseY: 0,
    topY: 30.0,
    kind: 'plaza',
  },
  ...PLAZA_FOUNTAINS.flatMap((f) => [
    {
      id: f.id,
      x: f.x,
      z: f.z,
      radius: 1.62,
      baseY: 0,
      topY: 0.68,
      kind: 'plaza' as const,
    },
    {
      id: `${f.id}_tier`,
      x: f.x,
      z: f.z,
      radius: 0.55,
      baseY: 0.68,
      topY: 1.24,
      kind: 'plaza' as const,
    },
  ]),
];

const PLAZA_STALLS: Array<{ id: string; x: number; z: number; yaw: number }> = [
  { id: 'plaza_stall_ne', x: 8.2, z: -8.2, yaw: 0 },
  { id: 'plaza_stall_se', x: 8.2, z: 8.2, yaw: Math.PI },
  { id: 'plaza_stall_sw', x: -8.2, z: 8.2, yaw: Math.PI },
  { id: 'plaza_stall_nw', x: -8.2, z: -8.2, yaw: 0 },
];

const PLAZA_BOXES: BoxVolume[] = PLAZA_STALLS.map((s) => ({
  id: s.id,
  chunkId: 'chunk_plaza',
  x: s.x,
  z: s.z,
  halfW: 1.5,
  halfD: 1.05,
  baseY: 0,
  topY: 2.56,
  kind: 'plaza',
  color: 0xb45309,
}));
COLLISION_BOXES.push(...PLAZA_BOXES);

// West Elevated Rail Viaduct deck + support pillars (solid proxies matched 1:1 to cityBuilder)
COLLISION_BOXES.push({
  id: 'viaduct_deck',
  chunkId: 'chunk_w',
  x: -72.0,
  z: 0,
  halfW: 1.4,
  halfD: 78.0,
  baseY: 6.1,
  topY: 6.5,
  kind: 'rooftop',
  color: 0x475569,
});
for (let pz = -70; pz <= 70; pz += 14) {
  COLLISION_BOXES.push({
    id: `viaduct_pillar_${pz}`,
    chunkId: 'chunk_w',
    x: -72.0,
    z: pz,
    halfW: 0.45,
    halfD: 0.45,
    baseY: 0,
    topY: 6.1,
    kind: 'wall',
    color: 0x334155,
  });
}

// --- 4. 12 Rooftop Catwalks (7.2m high, 3m wide) + 2 Street Pedestrian Bridges (5.0m high, 3m wide) ---
// Each has deck proxy + 2 invisible 1.2m side rails so players don't accidentally slip off catwalks
const CATWALKS: CatwalkSpec[] = [
  // 4 Cardinal Avenue Rooftop Catwalks linking neighboring octants (7<->0, 1<->2, 3<->4, 5<->6)
  { id: 'catwalk_card_n', chunkId: 'chunk_n', x: 0, z: -37.0, halfW: 6.5, halfD: 1.5, y: 7.2, thickness: 0.35, axis: 'x', style: 'rooftop_catwalk', railHeight: 1.2 },
  { id: 'catwalk_card_s', chunkId: 'chunk_s', x: 0, z: 37.0, halfW: 6.5, halfD: 1.5, y: 7.2, thickness: 0.35, axis: 'x', style: 'rooftop_catwalk', railHeight: 1.2 },
  { id: 'catwalk_card_e', chunkId: 'chunk_e', x: 37.0, z: 0, halfW: 1.5, halfD: 6.5, y: 7.2, thickness: 0.35, axis: 'z', style: 'rooftop_catwalk', railHeight: 1.2 },
  { id: 'catwalk_card_w', chunkId: 'chunk_w', x: -37.0, z: 0, halfW: 1.5, halfD: 6.5, y: 7.2, thickness: 0.35, axis: 'z', style: 'rooftop_catwalk', railHeight: 1.2 },

  // 8 Intra-Block Courtyard Rooftop Catwalks linking Spine <-> Wing inside each block (a ∈ [13.5, 18.0])
  { id: 'catwalk_courtyard_0', chunkId: 'chunk_n', x: 15.75, z: -37.5, halfW: 2.25, halfD: 1.5, y: 7.2, thickness: 0.35, axis: 'x', style: 'rooftop_catwalk', railHeight: 1.2 },
  { id: 'catwalk_courtyard_1', chunkId: 'chunk_e', x: 37.5, z: -15.75, halfW: 1.5, halfD: 2.25, y: 7.2, thickness: 0.35, axis: 'z', style: 'rooftop_catwalk', railHeight: 1.2 },
  { id: 'catwalk_courtyard_2', chunkId: 'chunk_e', x: 37.5, z: 15.75, halfW: 1.5, halfD: 2.25, y: 7.2, thickness: 0.35, axis: 'z', style: 'rooftop_catwalk', railHeight: 1.2 },
  { id: 'catwalk_courtyard_3', chunkId: 'chunk_s', x: 15.75, z: 37.5, halfW: 2.25, halfD: 1.5, y: 7.2, thickness: 0.35, axis: 'x', style: 'rooftop_catwalk', railHeight: 1.2 },
  { id: 'catwalk_courtyard_4', chunkId: 'chunk_s', x: -15.75, z: 37.5, halfW: 2.25, halfD: 1.5, y: 7.2, thickness: 0.35, axis: 'x', style: 'rooftop_catwalk', railHeight: 1.2 },
  { id: 'catwalk_courtyard_5', chunkId: 'chunk_w', x: -37.5, z: 15.75, halfW: 1.5, halfD: 2.25, y: 7.2, thickness: 0.35, axis: 'z', style: 'rooftop_catwalk', railHeight: 1.2 },
  { id: 'catwalk_courtyard_6', chunkId: 'chunk_w', x: -37.5, z: -15.75, halfW: 1.5, halfD: 2.25, y: 7.2, thickness: 0.35, axis: 'z', style: 'rooftop_catwalk', railHeight: 1.2 },
  { id: 'catwalk_courtyard_7', chunkId: 'chunk_n', x: -15.75, z: -37.5, halfW: 2.25, halfD: 1.5, y: 7.2, thickness: 0.35, axis: 'x', style: 'rooftop_catwalk', railHeight: 1.2 },

  // 2 Street-Level Iron Pedestrian Bridges over East & West Outer Avenues (aligned to 3m z=+-15 alleys)
  { id: 'ped_bridge_east', chunkId: 'chunk_e', x: 54.5, z: -15.0, halfW: 4.3, halfD: 1.4, y: 5.0, thickness: 0.38, axis: 'x', style: 'pedestrian_bridge', railHeight: 1.2 },
  { id: 'ped_landing_east', chunkId: 'chunk_e', x: 60.2, z: -15.0, halfW: 1.4, halfD: 1.4, y: 5.0, thickness: 0.38, axis: 'x', style: 'pedestrian_landing', railHeight: 1.2, openSides: ['w', 'n'] },
  { id: 'ped_bridge_west', chunkId: 'chunk_w', x: -54.5, z: 15.0, halfW: 4.3, halfD: 1.4, y: 5.0, thickness: 0.38, axis: 'x', style: 'pedestrian_bridge', railHeight: 1.2 },
  { id: 'ped_landing_west', chunkId: 'chunk_w', x: -60.2, z: 15.0, halfW: 1.4, halfD: 1.4, y: 5.0, thickness: 0.38, axis: 'x', style: 'pedestrian_landing', railHeight: 1.2, openSides: ['e', 's'] },
];

for (const cw of CATWALKS) {
  COLLISION_BOXES.push({
    id: cw.id,
    chunkId: cw.chunkId,
    x: cw.x,
    z: cw.z,
    halfW: cw.halfW,
    halfD: cw.halfD,
    baseY: cw.y - cw.thickness,
    topY: cw.y,
    kind: 'rooftop',
    color: 0x78350f,
  });

  const open = new Set(cw.openSides ?? []);
  const closedSides: Array<'n' | 's' | 'e' | 'w'> =
    cw.style === 'pedestrian_landing'
      ? (['n', 's', 'e', 'w'] as const).filter((s) => !open.has(s))
      : cw.axis === 'x'
        ? (['n', 's'] as const).filter((s) => !open.has(s))
        : (['w', 'e'] as const).filter((s) => !open.has(s));

  for (const side of closedSides) {
    if (side === 'n' || side === 's') {
      COLLISION_BOXES.push({
        id: `${cw.id}_rail_${side}`,
        chunkId: cw.chunkId,
        x: cw.x,
        z: side === 'n' ? cw.z - cw.halfD + 0.08 : cw.z + cw.halfD - 0.08,
        halfW: cw.halfW,
        halfD: 0.08,
        baseY: cw.y,
        topY: cw.y + cw.railHeight,
        kind: 'wall',
        color: 0x475569,
      });
    } else {
      COLLISION_BOXES.push({
        id: `${cw.id}_rail_${side}`,
        chunkId: cw.chunkId,
        x: side === 'w' ? cw.x - cw.halfW + 0.08 : cw.x + cw.halfW - 0.08,
        z: cw.z,
        halfW: 0.08,
        halfD: cw.halfD,
        baseY: cw.y,
        topY: cw.y + cw.railHeight,
        kind: 'wall',
        color: 0x475569,
      });
    }
  }

  if (cw.style === 'pedestrian_landing') {
    const pierOffsets: Array<[number, number]> = [
      [-(cw.halfW - 0.16), -(cw.halfD - 0.16)],
      [cw.halfW - 0.16, -(cw.halfD - 0.16)],
      [-(cw.halfW - 0.16), cw.halfD - 0.16],
      [cw.halfW - 0.16, cw.halfD - 0.16],
    ];
    pierOffsets.forEach(([ox, oz], pIdx) => {
      COLLISION_BOXES.push({
        id: `${cw.id}_pier_${pIdx}`,
        chunkId: cw.chunkId,
        x: cw.x + ox,
        z: cw.z + oz,
        halfW: 0.12,
        halfD: 0.12,
        baseY: 0,
        topY: cw.y - cw.thickness,
        kind: 'wall',
        color: 0x334155,
      });
    });
  }
}

// 4 Ramps connecting East & West Street Pedestrian Bridges to courtyard alleys (inner end) and avenue curbs (outer landing)
RAMPS.push(
  { id: 'ramp_ped_e_w', x: 46.2, z: -15.0, halfW: 4.0, halfD: 1.35, lowY: 0, highY: 5.0, axis: 'x', dir: 1, color: 0x64748b },
  { id: 'ramp_ped_e_e', x: 60.2, z: -20.4, halfW: 1.4, halfD: 4.0, lowY: 0, highY: 5.0, axis: 'z', dir: 1, color: 0x64748b },
  { id: 'ramp_ped_w_e', x: -46.2, z: 15.0, halfW: 4.0, halfD: 1.35, lowY: 0, highY: 5.0, axis: 'x', dir: -1, color: 0x64748b },
  { id: 'ramp_ped_w_w', x: -60.2, z: 20.4, halfW: 1.4, halfD: 4.0, lowY: 0, highY: 5.0, axis: 'z', dir: -1, color: 0x64748b },
);

// --- 5. Climbable Wooden Parkour Crates (>= 1.2m height -> solid collision) + Solid Street Props ---
const SOLID_PARKOUR_CRATES: Array<{ id: string; x: number; z: number; size: number; height: number; chunkId: string }> = [
  { id: 'crate_ne_1', x: 27.6, z: -29.0, size: 1.6, height: 1.5, chunkId: 'chunk_n' },
  { id: 'crate_ne_2', x: 29.4, z: -29.0, size: 1.6, height: 2.3, chunkId: 'chunk_n' },
  { id: 'crate_se_1', x: 27.6, z: 29.0, size: 1.6, height: 1.5, chunkId: 'chunk_s' },
  { id: 'crate_se_2', x: 29.4, z: 29.0, size: 1.6, height: 2.3, chunkId: 'chunk_s' },
  { id: 'crate_sw_1', x: -27.6, z: 29.0, size: 1.6, height: 1.5, chunkId: 'chunk_s' },
  { id: 'crate_sw_2', x: -29.4, z: 29.0, size: 1.6, height: 2.3, chunkId: 'chunk_s' },
  { id: 'crate_nw_1', x: -27.6, z: -29.0, size: 1.6, height: 1.5, chunkId: 'chunk_n' },
  { id: 'crate_nw_2', x: -29.4, z: -29.0, size: 1.6, height: 2.3, chunkId: 'chunk_n' },

  // Outer avenue parkour crate stacks (all >= 1.2m tall, clear of outer-belt buildings & ramps)
  { id: 'crate_outer_n1', x: 10.5, z: -61.5, size: 1.6, height: 1.45, chunkId: 'chunk_n' },
  { id: 'crate_outer_n2', x: -25.0, z: -59.2, size: 1.6, height: 1.45, chunkId: 'chunk_nw' },
  { id: 'crate_outer_e1', x: 63.5, z: -26.5, size: 1.6, height: 1.45, chunkId: 'chunk_e' },
  { id: 'crate_outer_e2', x: 61.5, z: 26.0, size: 1.6, height: 1.45, chunkId: 'chunk_e' },
  { id: 'crate_outer_s1', x: -12.0, z: 61.5, size: 1.6, height: 1.45, chunkId: 'chunk_s' },
  { id: 'crate_outer_s2', x: 26.0, z: 61.5, size: 1.6, height: 1.45, chunkId: 'chunk_se' },
  { id: 'crate_outer_w1', x: -59.2, z: -22.5, size: 1.6, height: 1.45, chunkId: 'chunk_w' },
  { id: 'crate_outer_w2', x: -59.2, z: 42.5, size: 1.6, height: 1.45, chunkId: 'chunk_w' },
];

for (const c of SOLID_PARKOUR_CRATES) {
  const half = c.size * 0.5;
  COLLISION_BOXES.push({
    id: c.id,
    chunkId: c.chunkId,
    x: c.x,
    z: c.z,
    halfW: half,
    halfD: half,
    baseY: 0,
    topY: c.height,
    kind: 'crate',
    color: 0xb45309,
  });
}

// Functional world props with matched collision volumes
const PROPS: PropPlacement[] = [
  // Solid crates mirrored in props list for renderer instancing (all height >= 1.2m)
  ...SOLID_PARKOUR_CRATES.map((c) => ({
    id: c.id,
    kind: 'crate' as const,
    x: c.x,
    y: 0,
    z: c.z,
    scale: c.size,
    height: c.height,
    solid: true,
    yaw: 0,
  })),
  // Plaza fountains & axis-aligned market stalls
  ...PLAZA_FOUNTAINS.map((f) => ({
    id: f.id,
    kind: 'fountain' as ArenaPropKind,
    x: f.x,
    y: 0,
    z: f.z,
    scale: 3.24,
    height: 1.24,
    solid: true,
    yaw: 0,
  })),
  ...PLAZA_STALLS.map((s) => ({
    id: s.id,
    kind: 'market_stall' as ArenaPropKind,
    x: s.x,
    y: 0,
    z: s.z,
    scale: 3.0,
    height: 2.56,
    solid: true,
    yaw: s.yaw,
  })),
];

// Axis-aligned plaza park benches with real collision boxes
const PLAZA_BENCHES: Array<{ id: string; x: number; z: number; yaw: number }> = [
  { id: 'plaza_bench_0', x: 5.2, z: -13.6, yaw: 0 },
  { id: 'plaza_bench_1', x: -5.2, z: -13.6, yaw: 0 },
  { id: 'plaza_bench_2', x: 5.2, z: 13.6, yaw: Math.PI },
  { id: 'plaza_bench_3', x: -5.2, z: 13.6, yaw: Math.PI },
];
for (const b of PLAZA_BENCHES) {
  PROPS.push({
    id: b.id,
    kind: 'bench',
    x: b.x,
    y: 0,
    z: b.z,
    scale: 1.0,
    height: 1.2,
    solid: true,
    yaw: b.yaw,
  });
  COLLISION_BOXES.push({
    id: b.id,
    chunkId: 'chunk_plaza',
    x: b.x,
    z: b.z,
    halfW: 0.95,
    halfD: 0.32,
    baseY: 0,
    topY: 1.19,
    kind: 'plaza',
    color: 0x92400e,
  });
}

// Streetlamps along ring road & outer loop (real cylinder hitboxes matched to 0.14m shaft)
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2 + Math.PI / 16;
  const r = i % 2 === 0 ? 15.3 : 28.4;
  const lx = Math.round(Math.cos(a) * r * 100) / 100;
  const lz = Math.round(Math.sin(a) * r * 100) / 100;
  PROPS.push({
    id: `streetlamp_${i}`,
    kind: 'lamp',
    x: lx,
    y: 0,
    z: lz,
    scale: 1.0,
    height: 5.2,
    solid: true,
    yaw: -a,
  });
  CYLINDERS.push({
    id: `streetlamp_${i}`,
    x: lx,
    z: lz,
    radius: 0.14,
    baseY: 0,
    topY: 4.88,
    kind: 'wall',
  });
}

// Parked comic cars along wide outer roads (solid AABB cover matched 1:1 to bumpers & wheels)
const CAR_SPOTS: Array<[number, number, number, number]> = [
  [-32, -56.5, 0, 0x3b82f6],
  [32, -56.5, Math.PI, 0xeab308],
  [56.5, -34, Math.PI * 0.5, 0x14b8a6],
  [56.5, 34, -Math.PI * 0.5, 0xf97316],
  [-34, 56.5, 0, 0x64748b],
  [34, 56.5, Math.PI, 0x22c55e],
  [-56.5, -34, Math.PI * 0.5, 0xeab308],
  [-56.5, 34, -Math.PI * 0.5, 0x3b82f6],
];
CAR_SPOTS.forEach(([cx, cz, yaw, tint], idx) => {
  const id = `parked_car_${idx}`;
  const rotated90 = Math.abs(Math.sin(yaw)) > 0.7;
  PROPS.push({
    id,
    kind: 'car',
    x: cx,
    y: 0,
    z: cz,
    scale: 1.0,
    height: 1.40,
    solid: true,
    yaw,
    colorTint: tint,
  });
  COLLISION_BOXES.push({
    id,
    chunkId: cz < 0 ? 'chunk_n' : 'chunk_s',
    x: cx,
    z: cz,
    halfW: rotated90 ? 2.04 : 1.03,
    halfD: rotated90 ? 1.03 : 2.04,
    baseY: 0,
    topY: 1.40,
    kind: 'crate',
    color: tint,
  });
});

// Street obstacles with solid cover hitboxes matched 1:1 to rendered dumpsters & barriers
const STREET_CLUTTER: Array<[ArenaPropKind, number, number, number, number, number, number]> = [
  ['dumpster', 20.0, -42.0, 0, 0.96, 0.62, 1.20],
  ['dumpster', -20.0, 42.0, Math.PI, 0.96, 0.62, 1.20],
  ['dumpster', 42.0, 20.0, Math.PI * 0.5, 0.62, 0.96, 1.20],
  ['dumpster', -42.0, -20.0, -Math.PI * 0.5, 0.62, 0.96, 1.20],
  ['barrier', 25.0, -52.5, 0, 1.09, 0.22, 1.20],
  ['barrier', -25.0, 52.5, Math.PI, 1.09, 0.22, 1.20],
  ['barrier', 52.5, 27.0, Math.PI * 0.5, 0.22, 1.09, 1.20],
  ['barrier', -52.5, -27.0, -Math.PI * 0.5, 0.22, 1.09, 1.20],
];
STREET_CLUTTER.forEach(([kind, x, z, yaw, halfW, halfD, height], idx) => {
  const id = `clutter_${kind}_${idx}`;
  PROPS.push({
    id,
    kind,
    x,
    y: 0,
    z,
    scale: 1.0,
    height,
    solid: true,
    yaw,
  });
  COLLISION_BOXES.push({
    id,
    chunkId: z < 0 ? 'chunk_n' : 'chunk_s',
    x,
    z,
    halfW,
    halfD,
    baseY: 0,
    topY: height,
    kind: 'crate',
    color: kind === 'dumpster' ? 0x15803d : 0xf59e0b,
  });
});

// --- 6. 16 Trampoline Jump Pads (launchHeight = 12, matching top-down dots & courtyards) ---
export const ARENA_TRAMPOLINES: TrampolinePad[] = [
  // 4 Ring Road corner trampolines (launch onto rooftops or across plaza approaches)
  { id: 'tramp_ring_ne', x: 18.0, y: 0, z: -18.0, radius: 1.75, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_ring_se', x: 18.0, y: 0, z: 18.0, radius: 1.75, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_ring_sw', x: -18.0, y: 0, z: 18.0, radius: 1.75, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_ring_nw', x: -18.0, y: 0, z: -18.0, radius: 1.75, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },

  // 4 Diagonal Avenue trampolines linking adjacent rooftops
  { id: 'tramp_diag_ne', x: 31.5, y: 0, z: -31.5, radius: 1.75, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_diag_se', x: 31.5, y: 0, z: 31.5, radius: 1.75, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_diag_sw', x: -31.5, y: 0, z: 31.5, radius: 1.75, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_diag_nw', x: -31.5, y: 0, z: -31.5, radius: 1.75, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },

  // 4 Inner Block courtyard trampolines (even blocks)
  { id: 'tramp_court_n', x: 16.0, y: 0, z: -41.5, radius: 1.65, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_court_e', x: 41.5, y: 0, z: 16.0, radius: 1.65, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_court_s', x: -16.0, y: 0, z: 41.5, radius: 1.65, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_court_w', x: -41.5, y: 0, z: -16.0, radius: 1.65, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },

  // 4 Outer loop trampolines near perimeter avenues
  { id: 'tramp_outer_n', x: 42.0, y: 0, z: -55.0, radius: 1.65, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_outer_e', x: 55.0, y: 0, z: 42.0, radius: 1.65, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_outer_s', x: -42.0, y: 0, z: 55.0, radius: 1.65, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
  { id: 'tramp_outer_w', x: -55.0, y: 0, z: -42.0, radius: 1.65, launchHeight: MAP_CONFIG.trampolineLaunchHeight, kind: 'trampoline' },
];

// --- 7. Boost Lanes removed ---
export const BOOST_LANES: BoostLaneSpec[] = [];

export function getBoostLaneAt(_x: number, _y: number, _z: number): BoostLaneSpec | null {
  return null;
}

// --- 8. 28 Item Box Spawn Points (ordered for optimal spatial spread so EVERY spot is <= 30m from an item box) ---
export const ITEM_BOX_SPAWN_POINTS: Array<{ x: number; y: number; z: number }> = [
  // First 8 (always active even on Low frequency — covers Plaza + 4 quadrants + 4 outer sectors)
  { x: 0, y: 0, z: -13.5 },
  { x: 0, y: 0, z: 13.5 },
  { x: 38.0, y: 0, z: -38.0 },
  { x: 38.0, y: 0, z: 38.0 },
  { x: -38.0, y: 0, z: 38.0 },
  { x: -38.0, y: 0, z: -38.0 },
  { x: 54.5, y: 0, z: 0 },
  { x: -54.5, y: 0, z: 0 },

  // Next 6 (Normal frequency = 14 active — fills N/S outer + Plaza E/W + 2 rooftop catwalk hubs)
  { x: 13.5, y: 0, z: 0 },
  { x: -13.5, y: 0, z: 0 },
  { x: 0, y: 0, z: -54.5 },
  { x: 0, y: 0, z: 54.5 },
  { x: 0, y: 7.2, z: -37.0 },
  { x: 0, y: 7.2, z: 37.0 },

  // Next 6 (High frequency = 20 active — diagonal ring road & outer corner approaches)
  { x: 22.0, y: 0, z: -22.0 },
  { x: 22.0, y: 0, z: 22.0 },
  { x: -22.0, y: 0, z: 22.0 },
  { x: -22.0, y: 0, z: -22.0 },
  { x: 52.0, y: 0, z: -52.0 },
  { x: -52.0, y: 0, z: 52.0 },

  // Final 8 (Chaos frequency = 28 active — rooftop wings, pedestrian bridges & vault courtyards)
  { x: 52.0, y: 0, z: 52.0 },
  { x: -52.0, y: 0, z: -52.0 },
  { x: 37.0, y: 7.2, z: 0 },
  { x: -37.0, y: 7.2, z: 0 },
  { x: 54.5, y: 5.0, z: -15.0 },
  { x: -54.5, y: 5.0, z: 15.0 },
  { x: 24.5, y: 7.2, z: -37.5 },
  { x: -24.5, y: 7.2, z: 37.5 },
];

export function selectItemBoxSpawns(count: number): Array<{ x: number; y: number; z: number }> {
  const capped = Math.max(1, Math.min(ITEM_BOX_SPAWN_POINTS.length, count));
  return ITEM_BOX_SPAWN_POINTS.slice(0, capped);
}

// --- 9. Road Markings, String Lights & Decor Zones ---
const ROADS: RoadSegmentSpec[] = [
  { id: 'ave_ns', kind: 'avenue', x: 0, z: 0, width: 12, length: 146, yawRad: 0 },
  { id: 'ave_ew', kind: 'avenue', x: 0, z: 0, width: 12, length: 146, yawRad: Math.PI * 0.5 },
  { id: 'diag_ne_sw', kind: 'diagonal', x: 0, z: 0, width: 9.2, length: 164, yawRad: -Math.PI * 0.25 },
  { id: 'diag_nw_se', kind: 'diagonal', x: 0, z: 0, width: 9.2, length: 164, yawRad: Math.PI * 0.25 },
  { id: 'outer_loop_n', kind: 'outer_loop', x: 0, z: -54.5, width: 8.5, length: 118, yawRad: Math.PI * 0.5 },
  { id: 'outer_loop_s', kind: 'outer_loop', x: 0, z: 54.5, width: 8.5, length: 118, yawRad: Math.PI * 0.5 },
  { id: 'outer_loop_e', kind: 'outer_loop', x: 54.5, z: 0, width: 8.5, length: 118, yawRad: 0 },
  { id: 'outer_loop_w', kind: 'outer_loop', x: -54.5, z: 0, width: 8.5, length: 118, yawRad: 0 },
];

// Festoon string light spans across main street intersections (capped <= 200 total bulbs!)
const STRING_LIGHTS: StringLightSpanSpec[] = [
  { id: 'sl_n1', x1: -6.5, y1: 6.4, z1: -34.0, x2: 6.5, y2: 6.4, z2: -34.0, bulbs: 12, sag: 0.7 },
  { id: 'sl_n2', x1: -6.5, y1: 6.4, z1: -44.0, x2: 6.5, y2: 6.4, z2: -44.0, bulbs: 12, sag: 0.7 },
  { id: 'sl_s1', x1: -6.5, y1: 6.4, z1: 34.0, x2: 6.5, y2: 6.4, z2: 34.0, bulbs: 12, sag: 0.7 },
  { id: 'sl_s2', x1: -6.5, y1: 6.4, z1: 44.0, x2: 6.5, y2: 6.4, z2: 44.0, bulbs: 12, sag: 0.7 },
  { id: 'sl_e1', x1: 34.0, y1: 6.4, z1: -6.5, x2: 34.0, y2: 6.4, z2: 6.5, bulbs: 12, sag: 0.7 },
  { id: 'sl_e2', x1: 44.0, y1: 6.4, z1: -6.5, x2: 44.0, y2: 6.4, z2: 6.5, bulbs: 12, sag: 0.7 },
  { id: 'sl_w1', x1: -34.0, y1: 6.4, z1: -6.5, x2: -34.0, y2: 6.4, z2: 6.5, bulbs: 12, sag: 0.7 },
  { id: 'sl_w2', x1: -44.0, y1: 6.4, z1: -6.5, x2: -44.0, y2: 6.4, z2: 6.5, bulbs: 12, sag: 0.7 },
  { id: 'sl_plaza_ne', x1: 10.5, y1: 5.5, z1: -10.5, x2: 3.8, y2: 7.5, z2: -3.8, bulbs: 10, sag: 0.5 },
  { id: 'sl_plaza_nw', x1: -10.5, y1: 5.5, z1: -10.5, x2: -3.8, y2: 7.5, z2: -3.8, bulbs: 10, sag: 0.5 },
  { id: 'sl_plaza_se', x1: 10.5, y1: 5.5, z1: 10.5, x2: 3.8, y2: 7.5, z2: 3.8, bulbs: 10, sag: 0.5 },
  { id: 'sl_plaza_sw', x1: -10.5, y1: 5.5, z1: 10.5, x2: -3.8, y2: 7.5, z2: 3.8, bulbs: 10, sag: 0.5 },
]; // 136 street/plaza bulbs (leaving 64 bulbs inside 200 budget for vault pergola garlands)

// --- 9b. Open Vault Gardens around all 8 vault pads (>= 3m safe clearance, <= 1.0m planters/benches) ---
const VAULT_GARDENS: VaultGardenPieceSpec[] = [];

function isVaultGardenSpotClear(
  x: number,
  z: number,
  clearanceR: number,
  vault: VaultDistrictSpec,
  avoidRoads = false,
): boolean {
  if (Math.abs(x) > MAP_CONFIG.halfSize - 1.4 - clearanceR || Math.abs(z) > MAP_CONFIG.halfSize - 1.4 - clearanceR) {
    return false;
  }
  const distSafe = Math.hypot(x - vault.safeX, z - vault.safeZ);
  // Safe center-to-face ~0.95m + 3.0m mandatory clearance = 3.95m; keep pieces outside 4.25m inner boundary
  if (distSafe - clearanceR < 4.22) return false;
  if (Math.hypot(x - vault.spawnX, z - vault.spawnZ) < clearanceR + 1.45) return false;

  for (const b of BUILDINGS) {
    if (
      Math.abs(x - b.x) < b.halfW + clearanceR + 0.55 &&
      Math.abs(z - b.z) < b.halfD + clearanceR + 0.55
    ) {
      return false;
    }
  }
  for (const cb of COLLISION_BOXES) {
    if (cb.kind === 'wall' && cb.id.endsWith('_roof')) continue;
    if (cb.id.startsWith('bound_') || cb.id.endsWith('_roof_wall')) continue;
    if (
      cb.baseY < 3.4 &&
      Math.abs(x - cb.x) < cb.halfW + clearanceR + 0.4 &&
      Math.abs(z - cb.z) < cb.halfD + clearanceR + 0.4
    ) {
      return false;
    }
  }
  for (const r of RAMPS) {
    if (
      Math.abs(x - r.x) < r.halfW + clearanceR + 0.85 &&
      Math.abs(z - r.z) < r.halfD + clearanceR + 0.85
    ) {
      return false;
    }
  }
  for (const tp of ARENA_TRAMPOLINES) {
    if (Math.hypot(x - tp.x, z - tp.z) < tp.radius + clearanceR + 1.0) return false;
  }
  for (const sp of ITEM_BOX_SPAWN_POINTS) {
    if (sp.y < 1.5 && Math.hypot(x - sp.x, z - sp.z) < clearanceR + 1.55) return false;
  }
  if (avoidRoads && distSafe > 6.2) {
    if (Math.abs(x) < 6.0 + clearanceR || Math.abs(z) < 6.0 + clearanceR) return false;
    if (distSafe > 7.4) {
      const dDiag1 = Math.abs(x + z) / Math.SQRT2;
      const dDiag2 = Math.abs(x - z) / Math.SQRT2;
      if (dDiag1 < 4.6 + clearanceR || dDiag2 < 4.6 + clearanceR) return false;
    }
    if (Math.abs(Math.abs(x) - 54.5) < 4.25 + clearanceR || Math.abs(Math.abs(z) - 54.5) < 4.25 + clearanceR) {
      return false;
    }
  }
  return true;
}

const TREE_CANOPY_TINTS = [0x4ade80, 0x22c55e, 0x16a34a, 0x86efac];

for (const v of VAULT_DISTRICTS) {
  const baseYaw = v.facingYaw; // points roughly from vault toward central plaza
  const diagOffsets = [Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.75, -Math.PI * 0.25];
  const cornerPosts: Array<{ x: number; z: number }> = [];

  // 1. 4 segmented low brick-and-timber planter beds + flower beds at diagonal corners (tall gaps on all 4 cardinal directions!)
  diagOffsets.forEach((relAng, idx) => {
    const ang = baseYaw + relAng;
    const dirX = -Math.sin(ang);
    const dirZ = -Math.cos(ang);
    const planterR = 4.95;
    const px = Math.round((v.safeX + dirX * planterR) * 100) / 100;
    const pz = Math.round((v.safeZ + dirZ * planterR) * 100) / 100;
    const yaw = Math.atan2(-dirX, -dirZ);
    if (isVaultGardenSpotClear(px, pz, 0.56, v, false)) {
      VAULT_GARDENS.push({
        id: `vg_v${v.vaultNumber}_planter_${idx}`,
        vaultNumber: v.vaultNumber,
        kind: 'planter',
        x: px,
        y: 0,
        z: pz,
        yaw,
        halfW: 1.05,
        halfD: 0.36,
        height: 0.52,
        clearanceDistFromSafe: Math.hypot(px - v.safeX, pz - v.safeZ) - 0.52,
      });
      // Sitting 4cm inset inside top soil of planter -> zero coplanar face overlap, <= 0.86m total height
      VAULT_GARDENS.push({
        id: `vg_v${v.vaultNumber}_flowers_${idx}`,
        vaultNumber: v.vaultNumber,
        kind: 'flower_bed',
        x: px,
        y: 0.44,
        z: pz,
        yaw,
        halfW: 0.90,
        halfD: 0.26,
        height: 0.38,
        tint: idx % 2 === 0 ? 0xfbbf24 : 0xfb7185,
        clearanceDistFromSafe: Math.hypot(px - v.safeX, pz - v.safeZ) - 0.44,
      });
    }

    // Corner pergola post placed slightly further out at r = 5.65m (clear of planter outer edge 5.31m!)
    const postR = 5.68;
    const postX = Math.round((v.safeX + dirX * postR) * 100) / 100;
    const postZ = Math.round((v.safeZ + dirZ * postR) * 100) / 100;
    if (isVaultGardenSpotClear(postX, postZ, 0.22, v, true)) {
      VAULT_GARDENS.push({
        id: `vg_v${v.vaultNumber}_post_${idx}`,
        vaultNumber: v.vaultNumber,
        kind: 'post',
        x: postX,
        y: 0,
        z: postZ,
        yaw,
        halfW: 0.13,
        halfD: 0.13,
        height: 3.35,
        clearanceDistFromSafe: Math.hypot(postX - v.safeX, postZ - v.safeZ) - 0.18,
      });
      COLLISION_BOXES.push({
        id: `vg_v${v.vaultNumber}_post_${idx}`,
        chunkId: v.safeZ < 0 ? 'chunk_n' : 'chunk_s',
        x: postX,
        z: postZ,
        halfW: 0.14,
        halfD: 0.14,
        baseY: 0,
        topY: 3.35,
        kind: 'wall',
        color: 0x78350f,
      });
      cornerPosts.push({ x: postX, z: postZ });
    }
  });

  // Overhead pergola string light spans connecting opposite/adjacent valid posts (y = 3.22m, high above safe)
  if (cornerPosts.length >= 2) {
    const pA = cornerPosts[0];
    const pB = cornerPosts[Math.min(2, cornerPosts.length - 1)];
    if (Math.hypot(pA.x - pB.x, pA.z - pB.z) > 4.0) {
      STRING_LIGHTS.push({
        id: `sl_vault_${v.vaultNumber}_a`,
        x1: pA.x,
        y1: 3.24,
        z1: pA.z,
        x2: pB.x,
        y2: 3.24,
        z2: pB.z,
        bulbs: 4,
        sag: 0.24,
      });
    }
    if (cornerPosts.length >= 4) {
      STRING_LIGHTS.push({
        id: `sl_vault_${v.vaultNumber}_b`,
        x1: cornerPosts[1].x,
        y1: 3.24,
        z1: cornerPosts[1].z,
        x2: cornerPosts[3].x,
        y2: 3.24,
        z2: cornerPosts[3].z,
        bulbs: 4,
        sag: 0.24,
      });
    }
  }

  // 2. Two low wooden park benches flanking side planters (r = 5.75m, height = 0.86m <= 1.0m)
  for (const [bIdx, bAngOff] of [Math.PI * 0.42, -Math.PI * 0.42].entries()) {
    const ang = baseYaw + bAngOff;
    const dirX = -Math.sin(ang);
    const dirZ = -Math.cos(ang);
    const bx = Math.round((v.safeX + dirX * 5.82) * 100) / 100;
    const bz = Math.round((v.safeZ + dirZ * 5.82) * 100) / 100;
    const clearOther = VAULT_GARDENS.every(
      (g) => Math.hypot(g.x - bx, g.z - bz) > 1.35,
    );
    if (clearOther && isVaultGardenSpotClear(bx, bz, 0.72, v, true)) {
      VAULT_GARDENS.push({
        id: `vg_v${v.vaultNumber}_bench_${bIdx}`,
        vaultNumber: v.vaultNumber,
        kind: 'bench',
        x: bx,
        y: 0,
        z: bz,
        yaw: Math.atan2(-dirX, -dirZ),
        halfW: 0.90,
        halfD: 0.30,
        height: 0.86,
        clearanceDistFromSafe: Math.hypot(bx - v.safeX, bz - v.safeZ) - 0.60,
      });
    }
  }

  // 3. Up to 3 perimeter garden trees around the vault edge (r = 6.3m..7.1m, trunk cylinder colliders)
  const treeCandidateAngles = [
    baseYaw + Math.PI * 0.65,
    baseYaw - Math.PI * 0.65,
    baseYaw + Math.PI * 0.96,
    baseYaw + Math.PI * 0.36,
    baseYaw - Math.PI * 0.36,
  ];
  let placedTrees = 0;
  for (let ti = 0; ti < treeCandidateAngles.length && placedTrees < 3; ti++) {
    const ang = treeCandidateAngles[ti];
    const dirX = -Math.sin(ang);
    const dirZ = -Math.cos(ang);
    const tr = 6.55 + (ti % 2) * 0.45;
    const tx = Math.round((v.safeX + dirX * tr) * 100) / 100;
    const tz = Math.round((v.safeZ + dirZ * tr) * 100) / 100;
    const clearGarden = VAULT_GARDENS.every(
      (g) => Math.hypot(g.x - tx, g.z - tz) > 1.45,
    );
    if (clearGarden && isVaultGardenSpotClear(tx, tz, 0.75, v, true)) {
      const treeId = `vg_v${v.vaultNumber}_tree_${placedTrees}`;
      VAULT_GARDENS.push({
        id: treeId,
        vaultNumber: v.vaultNumber,
        kind: 'tree',
        x: tx,
        y: 0,
        z: tz,
        yaw: ((v.vaultNumber * 1.7 + placedTrees * 2.1) % (Math.PI * 2)),
        halfW: 0.30,
        halfD: 0.30,
        height: 4.9,
        radius: 0.30,
        tint: TREE_CANOPY_TINTS[(v.vaultNumber + placedTrees) % TREE_CANOPY_TINTS.length],
        clearanceDistFromSafe: Math.hypot(tx - v.safeX, tz - v.safeZ) - 0.55,
      });
      CYLINDERS.push({
        id: treeId,
        x: tx,
        z: tz,
        radius: 0.30,
        baseY: 0,
        topY: 4.2,
        kind: 'wall',
      });
      placedTrees++;
    }
  }
}

// --- 9c. Expanded Parks, Planted Medians, Vault Lawns, 3-Species Cel Trees, Rooftop Gardens & Grass Tufts ---
function pointOnArenaRoadSurface(x: number, z: number, pad = 0.4): boolean {
  const r = Math.hypot(x, z);
  if (r <= MAP_CONFIG.plazaRadius + 0.35) return true;
  if (r >= MAP_CONFIG.ringRoadInnerRadius - 0.25 && r <= MAP_CONFIG.ringRoadOuterRadius + 0.45) return true;
  for (const rd of ROADS) {
    const c = Math.cos(-rd.yawRad);
    const s = Math.sin(-rd.yawRad);
    const dx = x - rd.x;
    const dz = z - rd.z;
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) <= rd.width * 0.5 + pad && Math.abs(lz) <= rd.length * 0.5 + pad) {
      return true;
    }
  }
  return false;
}

function pointBlockedForGreen(x: number, z: number, bldgPad = 0.55): boolean {
  for (const b of BUILDINGS) {
    if (Math.abs(x - b.x) <= b.halfW + bldgPad && Math.abs(z - b.z) <= b.halfD + bldgPad) {
      return true;
    }
  }
  for (const bx of COLLISION_BOXES) {
    if (
      (bx.id.startsWith('perim_') || bx.id.startsWith('fence_') || bx.id.startsWith('clutter_')) &&
      !bx.id.endsWith('_roof') &&
      !bx.id.endsWith('_roof_wall') &&
      Math.abs(x - bx.x) <= bx.halfW + 0.5 &&
      Math.abs(z - bx.z) <= bx.halfD + 0.5
    ) {
      return true;
    }
  }
  for (const rm of RAMPS) {
    if (Math.abs(x - rm.x) <= rm.halfW + 0.7 && Math.abs(z - rm.z) <= rm.halfD + 0.7) {
      return true;
    }
  }
  for (const tp of ARENA_TRAMPOLINES) {
    if (Math.hypot(x - tp.x, z - tp.z) <= tp.radius + 0.65) {
      return true;
    }
  }
  for (const v of VAULT_DISTRICTS) {
    // Keep inner 4.2m vault safe medallion & 2x2m tile corners crystal clear; outer pockets turn lush green
    if (Math.hypot(x - v.safeX, z - v.safeZ) <= 5.65) {
      return true;
    }
  }
  return false;
}

function classifyGreenCell(x: number, z: number): { parkId: string; kind: GreenZoneKind; chunkId: string; y: number } {
  for (const v of VAULT_DISTRICTS) {
    if (Math.hypot(x - v.safeX, z - v.safeZ) <= v.courtyardRadius + 0.6) {
      return {
        parkId: `vault_lawn_${v.vaultNumber}`,
        kind: 'vault_lawn',
        chunkId: z < 0 ? 'chunk_n' : 'chunk_s',
        y: 0.034,
      };
    }
  }
  const distC = Math.hypot(x, z);
  if (distC > 28.5 && distC < 50.2) {
    if (Math.abs(x) < 10.0 || Math.abs(z) < 10.0) {
      return {
        parkId: x >= 0 ? (z < 0 ? 'median_ne' : 'median_se') : z < 0 ? 'median_nw' : 'median_sw',
        kind: 'median',
        chunkId: z < 0 ? 'chunk_n' : 'chunk_s',
        y: 0.006,
      };
    }
    return {
      parkId: `courtyard_${x >= 0 ? 'e' : 'w'}_${z < 0 ? 'n' : 's'}`,
      kind: 'courtyard',
      chunkId: z < 0 ? 'chunk_n' : 'chunk_s',
      y: 0.006,
    };
  }
  if (x < -58.5 && z < -22) return { parkId: 'park_nw_grove', kind: 'park', chunkId: 'chunk_nw', y: 0.006 };
  if (x < -22 && z < -58.5) return { parkId: 'park_nw_grove', kind: 'park', chunkId: 'chunk_nw', y: 0.006 };
  if (x > 58.5 && z < -22) return { parkId: 'park_ne_terrace', kind: 'park', chunkId: 'chunk_ne', y: 0.006 };
  if (x > 22 && z < -58.5) return { parkId: 'park_ne_terrace', kind: 'park', chunkId: 'chunk_ne', y: 0.006 };
  if (x < -58.5 && z > 22) return { parkId: 'park_sw_meadow', kind: 'park', chunkId: 'chunk_sw', y: 0.006 };
  if (x < -22 && z > 58.5) return { parkId: 'park_sw_meadow', kind: 'park', chunkId: 'chunk_sw', y: 0.006 };
  if (x > 58.5 && z > 22) return { parkId: 'park_se_commons', kind: 'park', chunkId: 'chunk_se', y: 0.006 };
  if (x > 22 && z > 58.5) return { parkId: 'park_se_commons', kind: 'park', chunkId: 'chunk_se', y: 0.006 };
  if (z < -58.5) return { parkId: 'park_north_promenade', kind: 'park', chunkId: 'chunk_n', y: 0.006 };
  if (z > 58.5) return { parkId: 'park_south_commons', kind: 'park', chunkId: 'chunk_s', y: 0.006 };
  if (x < -58.5) return { parkId: 'park_west_greenway', kind: 'park', chunkId: 'chunk_w', y: 0.006 };
  if (x > 58.5) return { parkId: 'park_east_botanical', kind: 'park', chunkId: 'chunk_e', y: 0.006 };
  return { parkId: 'median_avenues', kind: 'median', chunkId: 'chunk_plaza', y: 0.006 };
}

const GREEN_LAWNS: GreenLawnPatchSpec[] = [];
const LAWN_TINTS = [0xcee0b2, 0xd8e8bc, 0xc6daaa, 0xdfeac6];

// Generate crisp merged turf rectangles over all open parkland/courtyard/median cells (2m grid -> RLE row-merged)
{
  const cellStep = 2.0;
  for (let cz = -79; cz <= 79; cz += cellStep) {
    let runStartX: number | null = null;
    let runEndX = 0;
    let runInfo: { parkId: string; kind: GreenZoneKind; chunkId: string; y: number } | null = null;

    const flushRun = () => {
      if (runStartX !== null && runInfo !== null) {
        const w = runEndX - runStartX;
        const idx = GREEN_LAWNS.length;
        GREEN_LAWNS.push({
          id: `green_${idx}_${runInfo.parkId}`,
          parkId: runInfo.parkId,
          kind: runInfo.kind,
          x: (runStartX + runEndX) * 0.5,
          z: cz,
          halfW: w * 0.5,
          halfD: cellStep * 0.5,
          y: runInfo.y,
          tint: LAWN_TINTS[idx % LAWN_TINTS.length],
          chunkId: runInfo.chunkId,
        });
      }
      runStartX = null;
      runInfo = null;
    };

    for (let cx = -79; cx <= 79; cx += cellStep) {
      const valid = !pointOnArenaRoadSurface(cx, cz, 0.45) && !pointBlockedForGreen(cx, cz, 0.65);
      if (!valid) {
        flushRun();
        continue;
      }
      const info = classifyGreenCell(cx, cz);
      // Leave crisp paved sidewalk pockets periodically along medians
      if (info.kind === 'median' && Math.abs((Math.round(cx + cz) % 10)) <= 1) {
        flushRun();
        continue;
      }
      if (runInfo && runInfo.parkId === info.parkId && runInfo.kind === info.kind) {
        runEndX = cx + cellStep * 0.5;
      } else {
        flushRun();
        runStartX = cx - cellStep * 0.5;
        runEndX = cx + cellStep * 0.5;
        runInfo = info;
      }
    }
    flushRun();
  }
}

// Curated Avenue Curb Planters (small raised 3D green borders along main avenue aprons)
const CURB_PLANTER_SPOTS: Array<{ x: number; z: number; hw: number; hd: number; parkId: string }> = [
  { x: 7.4, z: -30.5, hw: 0.75, hd: 1.6, parkId: 'curb_ave_n1' },
  { x: -7.4, z: -30.5, hw: 0.75, hd: 1.6, parkId: 'curb_ave_n2' },
  { x: 7.4, z: 30.5, hw: 0.75, hd: 1.6, parkId: 'curb_ave_s1' },
  { x: -7.4, z: 30.5, hw: 0.75, hd: 1.6, parkId: 'curb_ave_s2' },
  { x: 30.5, z: -7.4, hw: 1.6, hd: 0.75, parkId: 'curb_ave_e1' },
  { x: 30.5, z: 7.4, hw: 1.6, hd: 0.75, parkId: 'curb_ave_e2' },
  { x: -30.5, z: -7.4, hw: 1.6, hd: 0.75, parkId: 'curb_ave_w1' },
  { x: -30.5, z: 7.4, hw: 1.6, hd: 0.75, parkId: 'curb_ave_w2' },
];
for (const cp of CURB_PLANTER_SPOTS) {
  GREEN_LAWNS.push({
    id: cp.parkId,
    parkId: cp.parkId,
    kind: 'curb_planter',
    x: cp.x,
    z: cp.z,
    halfW: cp.hw,
    halfD: cp.hd,
    y: 0.04,
    tint: 0xd4e6b5,
    chunkId: cp.z < 0 ? 'chunk_n' : 'chunk_s',
  });
}

// 3 Distinct 2-Tone Cel Tree Species (Oak, Cypress, Willow) across Parks, Courtyards & Boulevards
const TREE_PLACEMENTS: TreePlacementSpec[] = [];
const TREE_SPECIES_LIST: TreeSpecies[] = ['oak', 'cypress', 'willow'];
const PARK_TREE_TINTS: Record<TreeSpecies, number[]> = {
  oak: [0x6ea84f, 0x7cb558, 0x5f9944],
  cypress: [0x4c8549, 0x589454, 0x41753f],
  willow: [0x82b35e, 0x92c26d, 0x73a452],
};

function isTreeSpotClear(x: number, z: number): boolean {
  if (Math.abs(x) > MAP_CONFIG.halfSize - 3.0 || Math.abs(z) > MAP_CONFIG.halfSize - 3.0) return false;
  if (pointOnArenaRoadSurface(x, z, 1.3)) return false;
  if (pointBlockedForGreen(x, z, 1.45)) return false;
  for (const v of VAULT_DISTRICTS) {
    if (Math.hypot(x - v.safeX, z - v.safeZ) < 6.0) return false;
    if (Math.hypot(x - v.spawnX, z - v.spawnZ) < 2.2) return false;
  }
  for (const sp of ITEM_BOX_SPAWN_POINTS) {
    if (sp.y < 1.5 && Math.hypot(x - sp.x, z - sp.z) < 2.1) return false;
  }
  for (const vg of VAULT_GARDENS) {
    if (Math.hypot(x - vg.x, z - vg.z) < 2.3) return false;
  }
  for (const t of TREE_PLACEMENTS) {
    if (Math.hypot(x - t.x, z - t.z) < 5.2) return false;
  }
  // Keep clear of viaduct pillars/deck corridor (-72 +- 2.2m)
  if (Math.abs(x - -72.0) < 2.35) return false;
  return true;
}

const CANDIDATE_TREE_SPOTS: Array<{ x: number; z: number; context: 'park' | 'boulevard' }> = [
  // NW Grove
  { x: -65.0, z: -66.0, context: 'park' },
  { x: -57.0, z: -66.0, context: 'park' },
  { x: -45.0, z: -66.0, context: 'park' },
  { x: -66.0, z: -46.0, context: 'park' },
  { x: -66.0, z: -57.0, context: 'park' },
  // North Promenade
  { x: -16.5, z: -66.0, context: 'park' },
  { x: 4.5, z: -66.0, context: 'park' },
  { x: 25.0, z: -66.0, context: 'park' },
  // NE Terrace
  { x: 45.5, z: -66.0, context: 'park' },
  { x: 66.0, z: -47.0, context: 'park' },
  { x: 66.0, z: -28.0, context: 'park' },
  // East Botanical
  { x: 66.5, z: -9.5, context: 'park' },
  { x: 66.5, z: 24.0, context: 'park' },
  { x: 66.5, z: 45.0, context: 'park' },
  // SE Commons
  { x: 45.5, z: 66.0, context: 'park' },
  { x: 24.0, z: 66.0, context: 'park' },
  { x: 4.0, z: 66.0, context: 'park' },
  // South Commons & SW Meadow
  { x: -20.5, z: 66.0, context: 'park' },
  { x: -44.0, z: 66.0, context: 'park' },
  { x: -66.0, z: 46.0, context: 'park' },
  { x: -66.0, z: 23.0, context: 'park' },
  // West Greenway
  { x: -65.0, z: -18.0, context: 'park' },
  { x: -65.0, z: 9.0, context: 'park' },
  // Boulevard & Courtyard Shade Trees
  { x: 15.8, z: -32.0, context: 'boulevard' },
  { x: -15.8, z: -32.0, context: 'boulevard' },
  { x: 15.8, z: 32.0, context: 'boulevard' },
  { x: -15.8, z: 32.0, context: 'boulevard' },
  { x: 32.0, z: -15.8, context: 'boulevard' },
  { x: 32.0, z: 15.8, context: 'boulevard' },
  { x: -32.0, z: -15.8, context: 'boulevard' },
  { x: -32.0, z: 15.8, context: 'boulevard' },
  { x: 43.0, z: -26.0, context: 'boulevard' },
  { x: 43.0, z: 26.0, context: 'boulevard' },
  { x: -43.0, z: -26.0, context: 'boulevard' },
  { x: -43.0, z: 26.0, context: 'boulevard' },
  { x: 26.0, z: -43.0, context: 'boulevard' },
  { x: -26.0, z: -43.0, context: 'boulevard' },
  { x: 26.0, z: 43.0, context: 'boulevard' },
  { x: -26.0, z: 43.0, context: 'boulevard' },
];

for (const cand of CANDIDATE_TREE_SPOTS) {
  const currentProxyCount = COLLISION_BOXES.length + CYLINDERS.length + RAMPS.length;
  if (currentProxyCount >= MAP_CONFIG.maxCollisionProxies - 4) break;
  if (!isTreeSpotClear(cand.x, cand.z)) continue;
  const idx = TREE_PLACEMENTS.length;
  const species = TREE_SPECIES_LIST[idx % TREE_SPECIES_LIST.length];
  const palette = PARK_TREE_TINTS[species];
  const id = `park_tree_${species}_${idx}`;
  const trunkRadius = species === 'cypress' ? 0.24 : 0.30;
  TREE_PLACEMENTS.push({
    id,
    species,
    x: cand.x,
    y: 0,
    z: cand.z,
    scale: 0.92 + ((idx * 7) % 5) * 0.06,
    yaw: ((idx * 1.93) % (Math.PI * 2)),
    tint: palette[idx % palette.length],
    trunkRadius,
    context: cand.context,
    chunkId: cand.z < 0 ? 'chunk_n' : 'chunk_s',
  });
  CYLINDERS.push({
    id,
    x: cand.x,
    z: cand.z,
    radius: trunkRadius,
    baseY: 0,
    topY: 4.2,
    kind: 'wall',
  });
}

// 8 Walkable Rooftop Gardens (>= 6) tucked neatly at outer corners of inner_*_wing flat roofs (y = 7.2m)
const ROOFTOP_GARDENS: RooftopGardenSpec[] = BUILDINGS.filter(
  (b) => b.walkableRoof && b.id.endsWith('_wing'),
).map((b, idx) => {
  // Position planter along the side farthest from the ramp & catwalk bridge so parkour path remains wide open
  const outX = b.x >= 0 ? 1 : -1;
  const outZ = b.z >= 0 ? 1 : -1;
  const widerX = b.halfW >= b.halfD;
  const gx = Math.round((b.x + outX * Math.max(0.4, b.halfW - (widerX ? 1.4 : 0.9))) * 100) / 100;
  const gz = Math.round((b.z + outZ * Math.max(0.4, b.halfD - (widerX ? 0.9 : 1.4))) * 100) / 100;
  return {
    id: `rooftop_garden_${b.id}`,
    buildingId: b.id,
    chunkId: b.chunkId,
    x: gx,
    y: b.topY,
    z: gz,
    halfW: widerX ? 1.05 : 0.56,
    halfD: widerX ? 0.56 : 1.05,
    yaw: 0,
    flowerTint: idx % 3 === 0 ? 0xfbbf24 : idx % 3 === 1 ? 0xfb7185 : 0xa78bfa,
  };
});

// Deterministic Swaying Grass Tufts & Wildflowers across parks, vault lawns, and rooftops (strictly <= 3,000)
const GRASS_TUFTS: GrassTuftSpec[] = [];
const TUFT_MAX = 2200;
const TUFT_LEAF_TINTS = [0x6ca34c, 0x7cb558, 0x5d9142, 0x8bc367];
const TUFT_FLOWER_TINTS = [0xfef08a, 0xfda4af, 0xfde047, 0xe9d5ff];

for (let li = 0; li < GREEN_LAWNS.length && GRASS_TUFTS.length < TUFT_MAX - 80; li++) {
  const lawn = GREEN_LAWNS[li];
  const step = lawn.kind === 'curb_planter' ? 0.95 : lawn.kind === 'vault_lawn' ? 1.45 : 2.35;
  for (let px = lawn.x - lawn.halfW + 0.45; px <= lawn.x + lawn.halfW - 0.45; px += step) {
    for (let pz = lawn.z - lawn.halfD + 0.45; pz <= lawn.z + lawn.halfD - 0.45; pz += step) {
      if (GRASS_TUFTS.length >= TUFT_MAX - 80) break;
      const hash = Math.abs(Math.sin(px * 12.9898 + pz * 78.233) * 43758.5453);
      const frac = hash - Math.floor(hash);
      if (frac < 0.24) continue;
      const jx = px + (frac - 0.5) * 0.65;
      const jz = pz + (((hash * 7) % 1) - 0.5) * 0.65;
      // Keep tufts off trees & tight safe perimeter
      if (VAULT_DISTRICTS.some((v) => Math.hypot(jx - v.safeX, jz - v.safeZ) < 4.55)) continue;
      if (TREE_PLACEMENTS.some((t) => Math.hypot(jx - t.x, jz - t.z) < 0.65)) continue;
      const isFlower = frac > 0.84;
      const tintPool = isFlower ? TUFT_FLOWER_TINTS : TUFT_LEAF_TINTS;
      GRASS_TUFTS.push({
        x: Math.round(jx * 100) / 100,
        y: lawn.y,
        z: Math.round(jz * 100) / 100,
        scale: isFlower ? 0.95 + (frac - 0.84) * 2.1 : 0.78 + frac * 0.55,
        yaw: frac * Math.PI * 2,
        isFlower,
        tint: tintPool[Math.floor(frac * 97) % tintPool.length],
      });
    }
  }
}
for (const rg of ROOFTOP_GARDENS) {
  for (let ti = -1; ti <= 1 && GRASS_TUFTS.length < TUFT_MAX; ti++) {
    const offX = rg.halfW > rg.halfD ? ti * 0.48 : 0;
    const offZ = rg.halfW > rg.halfD ? 0 : ti * 0.48;
    GRASS_TUFTS.push({
      x: rg.x + offX,
      y: rg.y + 0.36,
      z: rg.z + offZ,
      scale: 0.9,
      yaw: ti * 1.1,
      isFlower: ti === 0,
      tint: ti === 0 ? rg.flowerTint : 0x6ca34c,
    });
  }
}

export function measureGreenCoveragePct(): {
  groundGreenPct: number;
  totalGreenPct: number;
  groundAreaM2: number;
  rooftopAreaM2: number;
  totalArenaAreaM2: number;
  parkCount: number;
  rooftopGardenCount: number;
  treeCount: number;
  tuftCount: number;
} {
  let groundAreaM2 = 0;
  const distinctParks = new Set<string>();
  for (const lawn of GREEN_LAWNS) {
    groundAreaM2 += lawn.halfW * 2 * (lawn.halfD * 2);
    if (lawn.kind === 'park') distinctParks.add(lawn.parkId);
  }
  let rooftopAreaM2 = 0;
  for (const rg of ROOFTOP_GARDENS) {
    rooftopAreaM2 += rg.halfW * 2 * (rg.halfD * 2);
  }
  const totalArenaAreaM2 = MAP_CONFIG.sizeMeters * MAP_CONFIG.sizeMeters;
  const groundGreenPct = Math.round((groundAreaM2 / totalArenaAreaM2) * 10000) / 100;
  const totalGreenPct = Math.round(((groundAreaM2 + rooftopAreaM2) / totalArenaAreaM2) * 10000) / 100;
  const vaultTreeCount = VAULT_GARDENS.filter((vg) => vg.kind === 'tree').length;
  return {
    groundGreenPct,
    totalGreenPct,
    groundAreaM2: Math.round(groundAreaM2),
    rooftopAreaM2: Math.round(rooftopAreaM2),
    totalArenaAreaM2,
    parkCount: distinctParks.size,
    rooftopGardenCount: ROOFTOP_GARDENS.length,
    treeCount: TREE_PLACEMENTS.length + vaultTreeCount,
    tuftCount: GRASS_TUFTS.length,
  };
}

const DECOR_ZONES: DecorZoneSpec[] = [
  { id: 'zone_plaza', kind: 'plaza', x: 0, z: 0, radius: 16 },
  { id: 'zone_park_nw', kind: 'park', x: -62, z: -62, radius: 12 },
  { id: 'zone_park_ne', kind: 'park', x: 62, z: -62, radius: 12 },
  { id: 'zone_park_sw', kind: 'park', x: -62, z: 62, radius: 12 },
  { id: 'zone_park_se', kind: 'park', x: 62, z: 62, radius: 12 },
  { id: 'zone_park_north', kind: 'park', x: -4, z: -66, radius: 10 },
  { id: 'zone_park_south', kind: 'park', x: -16, z: 66, radius: 10 },
  { id: 'zone_train_west', kind: 'train_corridor', x: -72.0, z: 0, radius: 75 },
  ...VAULT_DISTRICTS.map((v) => ({
    id: `zone_vault_${v.vaultNumber}`,
    kind: 'vault_courtyard' as const,
    x: v.safeX,
    z: v.safeZ,
    radius: v.courtyardRadius,
  })),
];

export interface CityLayoutData {
  sizeMeters: number;
  halfSize: number;
  plaza: {
    x: number;
    z: number;
    radius: number;
    ringRoadInner: number;
    ringRoadOuter: number;
    clockTower: CylinderVolume & { width: number; depth: number; height: number };
  };
  buildings: BuildingFootprintSpec[];
  catwalks: CatwalkSpec[];
  roads: RoadSegmentSpec[];
  boostLanes: BoostLaneSpec[];
  trampolines: TrampolinePad[];
  vaults: VaultDistrictSpec[];
  vaultGardens: VaultGardenPieceSpec[];
  greenLawns: GreenLawnPatchSpec[];
  trees: TreePlacementSpec[];
  rooftopGardens: RooftopGardenSpec[];
  grassTufts: GrassTuftSpec[];
  itemBoxSpawns: Array<{ x: number; y: number; z: number }>;
  collisionBoxes: BoxVolume[];
  collisionCylinders: CylinderVolume[];
  ramps: RampVolume[];
  props: PropPlacement[];
  stringLights: StringLightSpanSpec[];
  decorZones: DecorZoneSpec[];
  trainLine: { x: number; y: number; minZ: number; maxZ: number };
}

export const LAYOUT: CityLayoutData = {
  sizeMeters: MAP_CONFIG.sizeMeters,
  halfSize: MAP_CONFIG.halfSize,
  plaza: {
    x: 0,
    z: 0,
    radius: MAP_CONFIG.plazaRadius,
    ringRoadInner: MAP_CONFIG.ringRoadInnerRadius,
    ringRoadOuter: MAP_CONFIG.ringRoadOuterRadius,
    clockTower: {
      ...CYLINDERS[0],
      width: 8,
      depth: 8,
      height: 30,
    },
  },
  buildings: BUILDINGS,
  catwalks: CATWALKS,
  roads: ROADS,
  boostLanes: BOOST_LANES,
  trampolines: ARENA_TRAMPOLINES,
  vaults: VAULT_DISTRICTS,
  vaultGardens: VAULT_GARDENS,
  greenLawns: GREEN_LAWNS,
  trees: TREE_PLACEMENTS,
  rooftopGardens: ROOFTOP_GARDENS,
  grassTufts: GRASS_TUFTS,
  itemBoxSpawns: ITEM_BOX_SPAWN_POINTS,
  collisionBoxes: COLLISION_BOXES,
  collisionCylinders: CYLINDERS,
  ramps: RAMPS,
  props: PROPS,
  stringLights: STRING_LIGHTS,
  decorZones: DECOR_ZONES,
  trainLine: {
    x: -72.0,
    y: 6.5,
    minZ: -78,
    maxZ: 78,
  },
};

export const ARENA_BOXES: BoxVolume[] = LAYOUT.collisionBoxes;
export const ARENA_CYLINDERS: CylinderVolume[] = LAYOUT.collisionCylinders;
export const ARENA_RAMPS: RampVolume[] = LAYOUT.ramps;
export const ARENA_PROPS: PropPlacement[] = LAYOUT.props;

export const RAMP_SLAB_THICKNESS = 0.25;
export const RAMP_OPEN_CLEARANCE_MIN = 1.0;

export interface RampSupportPostSpec {
  id: string;
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  baseY: number;
  topY: number;
}

export function getRampSlabVertThick(ramp: RampVolume): number {
  const run = ramp.axis === 'x' ? ramp.halfW * 2 : ramp.halfD * 2;
  const rise = Math.max(0, ramp.highY - ramp.lowY);
  const cosAngle = run / Math.max(0.001, Math.hypot(run, rise));
  return RAMP_SLAB_THICKNESS / Math.max(0.1, cosAngle);
}

export function getRampSkirtEndT(ramp: RampVolume): number {
  const rise = ramp.highY - ramp.lowY;
  if (rise <= 0.001) return 1;
  const slabVertThick = getRampSlabVertThick(ramp);
  return Math.max(0, Math.min(1, (slabVertThick + RAMP_OPEN_CLEARANCE_MIN) / rise));
}

export function getRampSlabBoundsAt(
  ramp: RampVolume,
  x: number,
  z: number,
): { topY: number; bottomY: number; t: number; isSkirt: boolean } | null {
  if (
    x < ramp.x - ramp.halfW ||
    x > ramp.x + ramp.halfW ||
    z < ramp.z - ramp.halfD ||
    z > ramp.z + ramp.halfD
  ) {
    return null;
  }
  let t: number;
  if (ramp.axis === 'x') {
    t = (x - (ramp.x - ramp.halfW)) / Math.max(0.001, ramp.halfW * 2);
    if (ramp.dir === -1) t = 1 - t;
  } else {
    t = (z - (ramp.z - ramp.halfD)) / Math.max(0.001, ramp.halfD * 2);
    if (ramp.dir === -1) t = 1 - t;
  }
  t = Math.max(0, Math.min(1, t));
  const topY = ramp.lowY + (ramp.highY - ramp.lowY) * t;
  const slabVertThick = getRampSlabVertThick(ramp);
  const rawBottomY = topY - slabVertThick;
  const bottomY = Math.max(ramp.lowY, rawBottomY);
  const isSkirt = rawBottomY - ramp.lowY < RAMP_OPEN_CLEARANCE_MIN;
  return { topY, bottomY, t, isSkirt };
}

export function getRampSupportPosts(ramp: RampVolume): RampSupportPostSpec[] {
  const run = ramp.axis === 'x' ? ramp.halfW * 2 : ramp.halfD * 2;
  const width = ramp.axis === 'x' ? ramp.halfD * 2 : ramp.halfW * 2;
  const rise = ramp.highY - ramp.lowY;
  const slabVertThick = getRampSlabVertThick(ramp);
  const skirtEndU = getRampSkirtEndT(ramp) * run;
  const highMargin = 0.38;
  const highU = run - highMargin;
  const openSpan = highU - skirtEndU;
  if (openSpan <= 1.2) return [];

  // Place support post stations at ~3.0-4.0m intervals across the open underside
  const stationCount = Math.max(1, Math.ceil(openSpan / 3.9));
  const postUs: number[] = [];
  for (let s = 1; s <= stationCount; s++) {
    const u = skirtEndU + (openSpan * s) / stationCount;
    if (u >= skirtEndU + 1.0 && u <= highU + 0.01) {
      postUs.push(u);
    }
  }
  if (postUs.length === 0) postUs.push(highU);

  const postHalf = 0.11;
  const sideOffset = Math.max(0.35, width * 0.5 - 0.15);
  const coordLow =
    ramp.axis === 'x'
      ? ramp.dir === 1
        ? ramp.x - ramp.halfW
        : ramp.x + ramp.halfW
      : ramp.dir === 1
        ? ramp.z - ramp.halfD
        : ramp.z + ramp.halfD;

  const out: RampSupportPostSpec[] = [];
  for (let si = 0; si < postUs.length; si++) {
    const u = postUs[si];
    const t = Math.max(0, Math.min(1, u / Math.max(0.001, run)));
    const topY = ramp.lowY + rise * t - slabVertThick + 0.05;
    if (topY <= ramp.lowY + 0.4) continue;
    const coord = coordLow + ramp.dir * u;
    for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
      const sSign = sideIdx === 0 ? -1 : 1;
      const px = ramp.axis === 'x' ? coord : ramp.x + sSign * sideOffset;
      const pz = ramp.axis === 'z' ? coord : ramp.z + sSign * sideOffset;
      out.push({
        id: `${ramp.id}_post_${si}_${sideIdx === 0 ? 'l' : 'r'}`,
        x: px,
        z: pz,
        halfW: postHalf,
        halfD: postHalf,
        baseY: ramp.lowY,
        topY,
      });
    }
  }
  return out;
}

export function groundHeightAt(x: number, z: number, referenceY = 2.0): number {
  let maxY = 0;

  for (const r of LAYOUT.ramps) {
    if (
      x >= r.x - r.halfW &&
      x <= r.x + r.halfW &&
      z >= r.z - r.halfD &&
      z <= r.z + r.halfD
    ) {
      let t = r.axis === 'x' ? (x - (r.x - r.halfW)) / (r.halfW * 2) : (z - (r.z - r.halfD)) / (r.halfD * 2);
      if (r.dir === -1) t = 1 - t;
      t = Math.max(0, Math.min(1, t));
      const ry = r.lowY + (r.highY - r.lowY) * t;
      if (referenceY + 0.8 >= ry && ry > maxY) {
        maxY = ry;
      }
    }
  }

  for (const b of LAYOUT.collisionBoxes) {
    if (
      b.topY <= referenceY + 0.8 &&
      x >= b.x - b.halfW &&
      x <= b.x + b.halfW &&
      z >= b.z - b.halfD &&
      z <= b.z + b.halfD
    ) {
      if (b.topY > maxY) {
        maxY = b.topY;
      }
    }
  }

  for (const c of LAYOUT.collisionCylinders) {
    if (c.kind === 'wall') continue;
    const dx = x - c.x;
    const dz = z - c.z;
    if (c.topY <= referenceY + 0.8 && dx * dx + dz * dz <= c.radius * c.radius) {
      if (c.topY > maxY) {
        maxY = c.topY;
      }
    }
  }

  return maxY;
}

export function getDistrictAtPosition(x: number, z: number, y = 0): { id: string; name: string } {
  if (Math.hypot(x, z) <= LAYOUT.plaza.radius + 2) {
    return { id: 'plaza', name: 'Clock Tower Plaza' };
  }
  if (y >= 6.8) {
    return { id: 'rooftops', name: 'Rooftop Catwalks' };
  }
  for (const v of LAYOUT.vaults) {
    if (Math.hypot(x - v.safeX, z - v.safeZ) <= v.courtyardRadius + 2) {
      return { id: v.id, name: v.name };
    }
  }
  if (x >= 0 && z < 0) return { id: 'ne_district', name: 'Terracotta NE' };
  if (x < 0 && z < 0) return { id: 'nw_district', name: 'West Rail NW' };
  if (x >= 0 && z >= 0) return { id: 'se_district', name: 'Brick Quarter SE' };
  return { id: 'sw_district', name: 'Parkside SW' };
}
