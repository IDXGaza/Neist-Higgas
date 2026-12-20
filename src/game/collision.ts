import {
  ARENA_BOXES,
  ARENA_CYLINDERS,
  ARENA_HALF_SIZE,
  ARENA_RAMPS,
  CylinderVolume,
  MAP_CONFIG,
  RAMP_OPEN_CLEARANCE_MIN,
  RAMP_SLAB_THICKNESS,
  RampVolume,
  getRampSkirtEndT,
  getRampSlabBoundsAt,
  getRampSlabVertThick,
  getRampSupportPosts,
} from './cityLayout';
import { SAFE_ENCLOSURE_CONFIG } from './constants';

export interface SolidBoxProxy {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  baseY: number;
  topY: number;
  layer: 'building' | 'rooftop' | 'plaza' | 'crate' | 'safe' | 'wall';
}

export interface SolidCylinderProxy {
  id: string;
  x: number;
  z: number;
  radius: number;
  baseY: number;
  topY: number;
  layer: 'plaza' | 'building' | 'wall';
}

export interface SolidRampProxy extends RampVolume {
  slopeAngleDeg: number;
  slopeRisePerMeter: number;
}

export interface CollisionConfig {
  capsuleRadius: number;
  capsuleHeight: number;
  capsuleSlideHeight: number;
  skinWidth: number;
  autoStepHeight: number;
  ledgeSnapHeight: number;
  vaultAssistHeight: number;
  vaultMaxHorizDist: number;
  ceilingCornerNudge: number;
  groundSnapMaxAngleDeg: number;
  depenetrationDuration: number;
  playerSoftPushMaxSpeed: number;
  minSolidPropSize: number;
}

export const DEFAULT_COLLISION_CONFIG: CollisionConfig = {
  capsuleRadius: 0.35,
  capsuleHeight: 1.8,
  capsuleSlideHeight: 0.9,
  skinWidth: 0.02,
  autoStepHeight: 0.8,
  ledgeSnapHeight: 0.5,
  vaultAssistHeight: 1.6,
  vaultMaxHorizDist: 0.5,
  ceilingCornerNudge: 0.3,
  groundSnapMaxAngleDeg: 50,
  depenetrationDuration: 0.1,
  playerSoftPushMaxSpeed: 3.0,
  minSolidPropSize: MAP_CONFIG.minSolidPropSize,
};

export const COMBAT_HITBOX_RANGES = {
  punchRange: 2.4,
  grabRange: 2.8,
  itemHitRadius: 1.8,
  itemBoxPickupRadius: 1.5,
};

export interface SafeProxyInput {
  ownerId: string;
  x: number;
  y: number;
  z: number;
  enclosureBroken?: boolean;
}

export interface SpatialCollisionGrid {
  cellSize: number;
  halfSize: number;
  cols: number;
  boxCells: Map<number, number[]>;
  cylCells: Map<number, number[]>;
  rampCells: Map<number, number[]>;
  boxStamps: Int32Array;
  cylStamps: Int32Array;
  rampStamps: Int32Array;
  stampCounter: number;
  scratchBoxesMain: SolidBoxProxy[];
  scratchBoxesAux: SolidBoxProxy[];
  scratchCylsMain: SolidCylinderProxy[];
  scratchCylsAux: SolidCylinderProxy[];
  scratchRamps: SolidRampProxy[];
}

export interface CollisionQueryStats {
  lastStepQueryCount: number;
  totalQueries: number;
  totalProxyChecks: number;
  stepSamples: number;
}

export interface CollisionWorld {
  boxes: SolidBoxProxy[];
  cylinders: SolidCylinderProxy[];
  ramps: SolidRampProxy[];
  arenaHalfSize: number;
  proxyCount: number;
  grid: SpatialCollisionGrid;
  stats: CollisionQueryStats;
}

function buildSpatialGrid(
  boxes: SolidBoxProxy[],
  cylinders: SolidCylinderProxy[],
  ramps: SolidRampProxy[],
  halfSize: number,
  cellSize: number,
): SpatialCollisionGrid {
  const cols = Math.ceil((halfSize * 2) / cellSize) + 2;
  const boxCells = new Map<number, number[]>();
  const cylCells = new Map<number, number[]>();
  const rampCells = new Map<number, number[]>();

  const toGrid = (v: number): number => Math.max(0, Math.min(cols - 1, Math.floor((v + halfSize) / cellSize)));

  const addIndex = (map: Map<number, number[]>, key: number, idx: number) => {
    let arr = map.get(key);
    if (!arr) {
      arr = [];
      map.set(key, arr);
    }
    arr.push(idx);
  };

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const gx0 = toGrid(b.minX);
    const gx1 = toGrid(b.maxX);
    const gz0 = toGrid(b.minZ);
    const gz1 = toGrid(b.maxZ);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        addIndex(boxCells, gx * cols + gz, i);
      }
    }
  }

  for (let i = 0; i < cylinders.length; i++) {
    const c = cylinders[i];
    const gx0 = toGrid(c.x - c.radius);
    const gx1 = toGrid(c.x + c.radius);
    const gz0 = toGrid(c.z - c.radius);
    const gz1 = toGrid(c.z + c.radius);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        addIndex(cylCells, gx * cols + gz, i);
      }
    }
  }

  for (let i = 0; i < ramps.length; i++) {
    const r = ramps[i];
    const gx0 = toGrid(r.x - r.halfW);
    const gx1 = toGrid(r.x + r.halfW);
    const gz0 = toGrid(r.z - r.halfD);
    const gz1 = toGrid(r.z + r.halfD);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        addIndex(rampCells, gx * cols + gz, i);
      }
    }
  }

  return {
    cellSize,
    halfSize,
    cols,
    boxCells,
    cylCells,
    rampCells,
    boxStamps: new Int32Array(boxes.length),
    cylStamps: new Int32Array(cylinders.length),
    rampStamps: new Int32Array(ramps.length),
    stampCounter: 1,
    scratchBoxesMain: [],
    scratchBoxesAux: [],
    scratchCylsMain: [],
    scratchCylsAux: [],
    scratchRamps: [],
  };
}

function nextStamp(grid: SpatialCollisionGrid): number {
  grid.stampCounter += 1;
  if (grid.stampCounter > 2_000_000_000) {
    grid.boxStamps.fill(0);
    grid.cylStamps.fill(0);
    grid.rampStamps.fill(0);
    grid.stampCounter = 1;
  }
  return grid.stampCounter;
}

export function queryGridBoxes(
  world: CollisionWorld,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  out: SolidBoxProxy[],
): SolidBoxProxy[] {
  const g = world.grid;
  out.length = 0;
  const stamp = nextStamp(g);
  const gx0 = Math.max(0, Math.min(g.cols - 1, Math.floor((minX + g.halfSize) / g.cellSize)));
  const gx1 = Math.max(0, Math.min(g.cols - 1, Math.floor((maxX + g.halfSize) / g.cellSize)));
  const gz0 = Math.max(0, Math.min(g.cols - 1, Math.floor((minZ + g.halfSize) / g.cellSize)));
  const gz1 = Math.max(0, Math.min(g.cols - 1, Math.floor((maxZ + g.halfSize) / g.cellSize)));

  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const list = g.boxCells.get(gx * g.cols + gz);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const idx = list[i];
        if (g.boxStamps[idx] !== stamp) {
          g.boxStamps[idx] = stamp;
          out.push(world.boxes[idx]);
        }
      }
    }
  }
  world.stats.totalQueries += 1;
  world.stats.totalProxyChecks += out.length;
  return out;
}

export function queryGridCylinders(
  world: CollisionWorld,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  out: SolidCylinderProxy[],
): SolidCylinderProxy[] {
  const g = world.grid;
  out.length = 0;
  if (world.cylinders.length === 0) return out;
  const stamp = nextStamp(g);
  const gx0 = Math.max(0, Math.min(g.cols - 1, Math.floor((minX + g.halfSize) / g.cellSize)));
  const gx1 = Math.max(0, Math.min(g.cols - 1, Math.floor((maxX + g.halfSize) / g.cellSize)));
  const gz0 = Math.max(0, Math.min(g.cols - 1, Math.floor((minZ + g.halfSize) / g.cellSize)));
  const gz1 = Math.max(0, Math.min(g.cols - 1, Math.floor((maxZ + g.halfSize) / g.cellSize)));

  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const list = g.cylCells.get(gx * g.cols + gz);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const idx = list[i];
        if (g.cylStamps[idx] !== stamp) {
          g.cylStamps[idx] = stamp;
          out.push(world.cylinders[idx]);
        }
      }
    }
  }
  return out;
}

export function queryGridRamps(
  world: CollisionWorld,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  out: SolidRampProxy[],
): SolidRampProxy[] {
  const g = world.grid;
  out.length = 0;
  if (world.ramps.length === 0) return out;
  const stamp = nextStamp(g);
  const gx0 = Math.max(0, Math.min(g.cols - 1, Math.floor((minX + g.halfSize) / g.cellSize)));
  const gx1 = Math.max(0, Math.min(g.cols - 1, Math.floor((maxX + g.halfSize) / g.cellSize)));
  const gz0 = Math.max(0, Math.min(g.cols - 1, Math.floor((minZ + g.halfSize) / g.cellSize)));
  const gz1 = Math.max(0, Math.min(g.cols - 1, Math.floor((maxZ + g.halfSize) / g.cellSize)));

  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const list = g.rampCells.get(gx * g.cols + gz);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const idx = list[i];
        if (g.rampStamps[idx] !== stamp) {
          g.rampStamps[idx] = stamp;
          out.push(world.ramps[idx]);
        }
      }
    }
  }
  return out;
}

export function getRampHeightAt(ramp: RampVolume, x: number, z: number): number | null {
  if (
    x < ramp.x - ramp.halfW ||
    x > ramp.x + ramp.halfW ||
    z < ramp.z - ramp.halfD ||
    z > ramp.z + ramp.halfD
  ) {
    return null;
  }
  let t = 0;
  if (ramp.axis === 'x') {
    const minX = ramp.x - ramp.halfW;
    const maxX = ramp.x + ramp.halfW;
    t = (x - minX) / (maxX - minX);
    if (ramp.dir === -1) t = 1 - t;
  } else {
    const minZ = ramp.z - ramp.halfD;
    const maxZ = ramp.z + ramp.halfD;
    t = (z - minZ) / (maxZ - minZ);
    if (ramp.dir === -1) t = 1 - t;
  }
  t = Math.max(0, Math.min(1, t));
  return ramp.lowY + (ramp.highY - ramp.lowY) * t;
}

export function buildCollisionWorld(
  safes?: SafeProxyInput[],
  minSolidPropSize = DEFAULT_COLLISION_CONFIG.minSolidPropSize,
): CollisionWorld {
  const boxes: SolidBoxProxy[] = [];

  for (const b of ARENA_BOXES) {
    const maxDim = Math.max(b.halfW * 2, b.halfD * 2, b.topY - b.baseY);
    if (b.kind === 'crate' && maxDim < minSolidPropSize) continue;
    boxes.push({
      id: b.id,
      minX: b.x - b.halfW,
      maxX: b.x + b.halfW,
      minZ: b.z - b.halfD,
      maxZ: b.z + b.halfD,
      baseY: b.baseY,
      topY: b.topY,
      layer: b.kind === 'wall' ? 'wall' : b.kind,
    });
  }

  if (safes) {
    for (const s of safes) {
      if (!s.enclosureBroken) {
        const half = SAFE_ENCLOSURE_CONFIG.halfExtent;
        boxes.push({
          id: `safe_enclosure_${s.ownerId}`,
          minX: s.x - half,
          maxX: s.x + half,
          minZ: s.z - half,
          maxZ: s.z + half,
          baseY: s.y,
          topY: s.y + SAFE_ENCLOSURE_CONFIG.height,
          layer: 'safe',
        });
      } else {
        const half = 0.9;
        boxes.push({
          id: `safe_${s.ownerId}`,
          minX: s.x - half,
          maxX: s.x + half,
          minZ: s.z - half,
          maxZ: s.z + half,
          baseY: s.y,
          topY: s.y + 1.8,
          layer: 'safe',
        });
      }
    }
  }

  const cylinders: SolidCylinderProxy[] = ARENA_CYLINDERS.map((c: CylinderVolume) => ({
    id: c.id,
    x: c.x,
    z: c.z,
    radius: c.radius,
    baseY: c.baseY,
    topY: c.topY,
    layer: c.kind,
  }));

  const ramps: SolidRampProxy[] = ARENA_RAMPS.map((r) => {
    const run = r.axis === 'x' ? r.halfW * 2 : r.halfD * 2;
    const rise = r.highY - r.lowY;
    const slopeRisePerMeter = run > 0 ? rise / run : 0;
    const slopeAngleDeg = (Math.atan2(rise, Math.max(0.001, run)) * 180) / Math.PI;
    return {
      ...r,
      slopeAngleDeg,
      slopeRisePerMeter,
    };
  });

  // Add real collision boxes for ramp support posts (3-4m intervals under open underside)
  for (const r of ARENA_RAMPS) {
    for (const post of getRampSupportPosts(r)) {
      boxes.push({
        id: post.id,
        minX: post.x - post.halfW,
        maxX: post.x + post.halfW,
        minZ: post.z - post.halfD,
        maxZ: post.z + post.halfD,
        baseY: post.baseY,
        topY: post.topY,
        layer: 'wall',
      });
    }
  }

  const grid = buildSpatialGrid(
    boxes,
    cylinders,
    ramps,
    ARENA_HALF_SIZE,
    MAP_CONFIG.spatialGridCellSize,
  );

  return {
    boxes,
    cylinders,
    ramps,
    arenaHalfSize: ARENA_HALF_SIZE,
    proxyCount: boxes.length + cylinders.length + ramps.length,
    grid,
    stats: {
      lastStepQueryCount: 0,
      totalQueries: 0,
      totalProxyChecks: 0,
      stepSamples: 0,
    },
  };
}

export function createCollisionWorldFromProxies(
  boxes: SolidBoxProxy[],
  ramps: SolidRampProxy[] = [],
  cylinders: SolidCylinderProxy[] = [],
  arenaHalfSize = ARENA_HALF_SIZE,
): CollisionWorld {
  const grid = buildSpatialGrid(
    boxes,
    cylinders,
    ramps,
    arenaHalfSize,
    MAP_CONFIG.spatialGridCellSize,
  );
  return {
    boxes,
    cylinders,
    ramps,
    arenaHalfSize,
    proxyCount: boxes.length + cylinders.length + ramps.length,
    grid,
    stats: {
      lastStepQueryCount: 0,
      totalQueries: 0,
      totalProxyChecks: 0,
      stepSamples: 0,
    },
  };
}

export const STATIC_COLLISION_WORLD: CollisionWorld = buildCollisionWorld();

function isRampCarryingOverBox(
  box: SolidBoxProxy,
  x: number,
  z: number,
  playerY: number,
  ramps: SolidRampProxy[],
  stepTol: number,
): boolean {
  for (let i = 0; i < ramps.length; i++) {
    const ramp = ramps[i];
    const ry = getRampHeightAt(ramp, x, z);
    if (ry === null) continue;
    if (ry >= playerY - 0.65 && box.topY <= ramp.highY + 0.18 && box.topY - ry <= stepTol + 0.1) {
      return true;
    }
  }
  return false;
}

export function hasHeadroomAt(
  x: number,
  z: number,
  feetY: number,
  capsuleRadius: number,
  capsuleHeight: number,
  world: CollisionWorld,
): boolean {
  const headY = feetY + capsuleHeight;
  const boxes = queryGridBoxes(
    world,
    x - capsuleRadius,
    x + capsuleRadius,
    z - capsuleRadius,
    z + capsuleRadius,
    world.grid.scratchBoxesAux,
  );
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (box.baseY <= feetY + 0.05) continue;
    if (headY <= box.baseY + 0.02 || feetY >= box.topY - 0.02) continue;
    const cx = Math.max(box.minX, Math.min(x, box.maxX));
    const cz = Math.max(box.minZ, Math.min(z, box.maxZ));
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz < (capsuleRadius - 0.02) * (capsuleRadius - 0.02)) {
      return false;
    }
  }

  const cyls = queryGridCylinders(
    world,
    x - capsuleRadius,
    x + capsuleRadius,
    z - capsuleRadius,
    z + capsuleRadius,
    world.grid.scratchCylsAux,
  );
  for (let i = 0; i < cyls.length; i++) {
    const cyl = cyls[i];
    if (cyl.baseY <= feetY + 0.05) continue;
    if (headY <= cyl.baseY + 0.02 || feetY >= cyl.topY - 0.02) continue;
    const dx = x - cyl.x;
    const dz = z - cyl.z;
    const lim = cyl.radius + capsuleRadius - 0.02;
    if (dx * dx + dz * dz < lim * lim) {
      return false;
    }
  }

  // Check overhead ramp slab undersides so standing up cannot clip into the slab
  const ramps = queryGridRamps(
    world,
    x - capsuleRadius,
    x + capsuleRadius,
    z - capsuleRadius,
    z + capsuleRadius,
    world.grid.scratchRamps,
  );
  for (let i = 0; i < ramps.length; i++) {
    const ramp = ramps[i];
    const cx = Math.max(ramp.x - ramp.halfW, Math.min(x, ramp.x + ramp.halfW));
    const cz = Math.max(ramp.z - ramp.halfD, Math.min(z, ramp.z + ramp.halfD));
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz >= (capsuleRadius - 0.02) * (capsuleRadius - 0.02)) continue;
    const b = getRampSlabBoundsAt(ramp, cx, cz);
    if (!b || b.isSkirt) continue;
    if (b.bottomY > feetY + 0.15 && headY > b.bottomY + 0.02 && feetY < b.topY - 0.02) {
      return false;
    }
  }
  return true;
}

export interface SurfaceSample {
  y: number;
  isRamp: boolean;
  rampSlopeAlongDir: number;
  rampSlopeUpward: number;
}

export function sampleGroundSurface(
  x: number,
  z: number,
  referenceY: number,
  dirX: number,
  dirZ: number,
  radius: number,
  stepHeight: number,
  world: CollisionWorld,
): SurfaceSample {
  let maxY = 0;
  let isRamp = false;
  let rampSlopeAlongDir = 0;
  let rampSlopeUpward = 0;

  let activeRamp: SolidRampProxy | null = null;
  let activeRampY = -Infinity;

  const ramps = queryGridRamps(
    world,
    x - radius,
    x + radius,
    z - radius,
    z + radius,
    world.grid.scratchRamps,
  );
  for (let i = 0; i < ramps.length; i++) {
    const ramp = ramps[i];
    const ry = getRampHeightAt(ramp, x, z);
    if (ry !== null && referenceY + stepHeight + 0.2 >= ry && ry > activeRampY) {
      activeRampY = ry;
      activeRamp = ramp;
    }
  }

  const boxes = queryGridBoxes(
    world,
    x - radius,
    x + radius,
    z - radius,
    z + radius,
    world.grid.scratchBoxesAux,
  );
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (
      x >= box.minX - radius * 0.7 &&
      x <= box.maxX + radius * 0.7 &&
      z >= box.minZ - radius * 0.7 &&
      z <= box.maxZ + radius * 0.7
    ) {
      if (
        activeRamp &&
        activeRampY < box.topY - 0.15 &&
        referenceY < box.topY - 0.15 &&
        box.topY <= activeRamp.highY + 0.18
      ) {
        continue;
      }
      if (referenceY + stepHeight >= box.topY && box.topY > maxY) {
        maxY = box.topY;
      }
    }
  }

  const cyls = queryGridCylinders(
    world,
    x - radius,
    x + radius,
    z - radius,
    z + radius,
    world.grid.scratchCylsAux,
  );
  for (let i = 0; i < cyls.length; i++) {
    const cyl = cyls[i];
    if (cyl.layer === 'wall') continue;
    const dx = x - cyl.x;
    const dz = z - cyl.z;
    const lim = cyl.radius + radius * 0.7;
    if (dx * dx + dz * dz <= lim * lim) {
      if (referenceY + stepHeight >= cyl.topY && cyl.topY > maxY) {
        maxY = cyl.topY;
      }
    }
  }

  if (activeRamp && activeRampY >= maxY) {
    maxY = activeRampY;
    isRamp = true;
    const gradX = activeRamp.axis === 'x' ? activeRamp.dir * activeRamp.slopeRisePerMeter : 0;
    const gradZ = activeRamp.axis === 'z' ? activeRamp.dir * activeRamp.slopeRisePerMeter : 0;
    rampSlopeAlongDir = gradX * dirX + gradZ * dirZ;
    rampSlopeUpward = Math.max(0, rampSlopeAlongDir);
  }

  return { y: maxY, isRamp, rampSlopeAlongDir, rampSlopeUpward };
}

export interface CapsuleMoveState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  sliding: boolean;
}

export interface CapsuleMoveResult {
  steppedUp: boolean;
  ledgeSnapped: boolean;
  vaulted: boolean;
  launchedOffRamp: boolean;
  wallSlideHit: boolean;
  ceilingBonked: boolean;
}

function resolveCircleVsBox2D(
  px: number,
  pz: number,
  radius: number,
  box: SolidBoxProxy,
): { hit: boolean; nx: number; nz: number; pen: number } {
  const closestX = Math.max(box.minX, Math.min(px, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(pz, box.maxZ));
  const dx = px - closestX;
  const dz = pz - closestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) {
    return { hit: false, nx: 0, nz: 0, pen: 0 };
  }

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    return {
      hit: true,
      nx: dx / dist,
      nz: dz / dist,
      pen: radius - dist,
    };
  }

  const penLeft = px - box.minX;
  const penRight = box.maxX - px;
  const penTop = pz - box.minZ;
  const penBottom = box.maxZ - pz;
  const minPen = Math.min(penLeft, penRight, penTop, penBottom);

  if (minPen === penLeft) return { hit: true, nx: -1, nz: 0, pen: radius + penLeft };
  if (minPen === penRight) return { hit: true, nx: 1, nz: 0, pen: radius + penRight };
  if (minPen === penTop) return { hit: true, nx: 0, nz: -1, pen: radius + penTop };
  return { hit: true, nx: 0, nz: 1, pen: radius + penBottom };
}

function resolveCircleVsCylinder2D(
  px: number,
  pz: number,
  radius: number,
  cyl: SolidCylinderProxy,
): { hit: boolean; nx: number; nz: number; pen: number } {
  const dx = px - cyl.x;
  const dz = pz - cyl.z;
  const sumR = radius + cyl.radius;
  const distSq = dx * dx + dz * dz;
  if (distSq >= sumR * sumR) {
    return { hit: false, nx: 0, nz: 0, pen: 0 };
  }
  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    return {
      hit: true,
      nx: dx / dist,
      nz: dz / dist,
      pen: sumR - dist,
    };
  }
  return { hit: true, nx: 1, nz: 0, pen: sumR };
}

function projectVelocityOnPlane(
  state: CapsuleMoveState,
  nx: number,
  nz: number,
): void {
  const vn = state.vx * nx + state.vz * nz;
  if (vn < 0) {
    state.vx -= vn * nx;
    state.vz -= vn * nz;
  }
}

export function stepCapsuleCollideAndSlide(
  state: CapsuleMoveState,
  dt: number,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
  cfg: CollisionConfig = DEFAULT_COLLISION_CONFIG,
  wasOnRamp = false,
  prevRampSlopeUpward = 0,
): CapsuleMoveResult {
  const r = cfg.capsuleRadius;
  const h = state.sliding ? cfg.capsuleSlideHeight : cfg.capsuleHeight;
  const wasGrounded = state.grounded;
  const startY = state.y;
  const queriesAtStart = world.stats.totalQueries;

  const result: CapsuleMoveResult = {
    steppedUp: false,
    ledgeSnapped: false,
    vaulted: false,
    launchedOffRamp: false,
    wallSlideHit: false,
    ceilingBonked: false,
  };

  // 1. Horizontal swept collide-and-slide in safe substeps
  const totalDx = state.vx * dt;
  const totalDz = state.vz * dt;
  const totalDist = Math.hypot(totalDx, totalDz);
  const maxSubstep = r * 0.45;
  const substeps = Math.max(1, Math.min(12, Math.ceil(totalDist / maxSubstep)));
  const stepDt = dt / substeps;

  for (let s = 0; s < substeps; s++) {
    state.x += state.vx * stepDt;
    state.z += state.vz * stepDt;

    // Arena boundary walls
    const limit = world.arenaHalfSize - r;
    if (state.x < -limit) {
      state.x = -limit;
      projectVelocityOnPlane(state, 1, 0);
      result.wallSlideHit = true;
    } else if (state.x > limit) {
      state.x = limit;
      projectVelocityOnPlane(state, -1, 0);
      result.wallSlideHit = true;
    }
    if (state.z < -limit) {
      state.z = -limit;
      projectVelocityOnPlane(state, 0, 1);
      result.wallSlideHit = true;
    } else if (state.z > limit) {
      state.z = limit;
      projectVelocityOnPlane(state, 0, -1);
      result.wallSlideHit = true;
    }

    const queryPad = r + cfg.skinWidth + 0.6;
    const boxes = queryGridBoxes(
      world,
      state.x - queryPad,
      state.x + queryPad,
      state.z - queryPad,
      state.z + queryPad,
      world.grid.scratchBoxesMain,
    );
    const cyls = queryGridCylinders(
      world,
      state.x - queryPad,
      state.x + queryPad,
      state.z - queryPad,
      state.z + queryPad,
      world.grid.scratchCylsMain,
    );
    const ramps = queryGridRamps(
      world,
      state.x - queryPad,
      state.x + queryPad,
      state.z - queryPad,
      state.z + queryPad,
      world.grid.scratchRamps,
    );

    // Solve capsule vs solid boxes & cylinders (max 3 slide iterations)
    for (let iter = 0; iter < 3; iter++) {
      let anyHit = false;
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        if (state.y >= box.topY - 0.01) continue;
        if (state.y + h <= box.baseY + 0.01) continue;
        if (isRampCarryingOverBox(box, state.x, state.z, state.y, ramps, cfg.autoStepHeight)) {
          continue;
        }

        const hit = resolveCircleVsBox2D(state.x, state.z, r + cfg.skinWidth, box);
        if (!hit.hit) continue;

        const riseNeeded = box.topY - state.y;

        if (
          riseNeeded > 0 &&
          riseNeeded <= cfg.autoStepHeight &&
          (wasGrounded || state.grounded || state.vy <= 2.5) &&
          hasHeadroomAt(state.x, state.z, box.topY, r, h, world)
        ) {
          state.y = box.topY;
          if (state.vy < 0) state.vy = 0;
          state.grounded = true;
          result.steppedUp = true;
          continue;
        }

        if (
          !wasGrounded &&
          riseNeeded > cfg.autoStepHeight &&
          riseNeeded <= cfg.vaultAssistHeight &&
          state.vy > -12 &&
          hasHeadroomAt(state.x - hit.nx * 0.25, state.z - hit.nz * 0.25, box.topY, r, h, world)
        ) {
          state.y = box.topY;
          state.vy = Math.max(0, state.vy);
          state.grounded = true;
          result.vaulted = true;
          state.x -= hit.nx * 0.15;
          state.z -= hit.nz * 0.15;
          continue;
        }

        if (
          !wasGrounded &&
          riseNeeded > 0 &&
          riseNeeded <= cfg.ledgeSnapHeight &&
          state.vy > -10 &&
          hasHeadroomAt(state.x, state.z, box.topY, r, h, world)
        ) {
          state.y = box.topY;
          state.vy = Math.max(0, state.vy);
          state.grounded = true;
          result.ledgeSnapped = true;
          continue;
        }

        anyHit = true;
        result.wallSlideHit = true;

        const effectivePen = hit.pen + cfg.skinWidth;
        if (effectivePen > 0.18) {
          const maxOut = (effectivePen / Math.max(dt, cfg.depenetrationDuration)) * stepDt;
          const push = Math.min(effectivePen, Math.max(0.015, maxOut));
          state.x += hit.nx * push;
          state.z += hit.nz * push;
        } else {
          state.x += hit.nx * effectivePen;
          state.z += hit.nz * effectivePen;
        }

        projectVelocityOnPlane(state, hit.nx, hit.nz);
      }

      for (let i = 0; i < cyls.length; i++) {
        const cyl = cyls[i];
        if (state.y >= cyl.topY - 0.01) continue;
        if (state.y + h <= cyl.baseY + 0.01) continue;

        const hit = resolveCircleVsCylinder2D(state.x, state.z, r + cfg.skinWidth, cyl);
        if (!hit.hit) continue;

        if (cyl.layer !== 'wall') {
          const riseNeeded = cyl.topY - state.y;
          if (
            riseNeeded > 0 &&
            riseNeeded <= cfg.autoStepHeight &&
            (wasGrounded || state.grounded || state.vy <= 2.5) &&
            hasHeadroomAt(state.x, state.z, cyl.topY, r, h, world)
          ) {
            state.y = cyl.topY;
            if (state.vy < 0) state.vy = 0;
            state.grounded = true;
            result.steppedUp = true;
            continue;
          }

          if (
            !wasGrounded &&
            riseNeeded > cfg.autoStepHeight &&
            riseNeeded <= cfg.vaultAssistHeight &&
            state.vy > -12 &&
            hasHeadroomAt(state.x - hit.nx * 0.25, state.z - hit.nz * 0.25, cyl.topY, r, h, world)
          ) {
            state.y = cyl.topY;
            state.vy = Math.max(0, state.vy);
            state.grounded = true;
            result.vaulted = true;
            state.x -= hit.nx * 0.15;
            state.z -= hit.nz * 0.15;
            continue;
          }

          if (
            !wasGrounded &&
            riseNeeded > 0 &&
            riseNeeded <= cfg.ledgeSnapHeight &&
            state.vy > -10 &&
            hasHeadroomAt(state.x, state.z, cyl.topY, r, h, world)
          ) {
            state.y = cyl.topY;
            state.vy = Math.max(0, state.vy);
            state.grounded = true;
            result.ledgeSnapped = true;
            continue;
          }
        }

        anyHit = true;
        result.wallSlideHit = true;

        const effectivePen = hit.pen + cfg.skinWidth;
        state.x += hit.nx * effectivePen;
        state.z += hit.nz * effectivePen;
        projectVelocityOnPlane(state, hit.nx, hit.nz);
      }

      // Open-underside ramp collision: 0.25m thick sloped slab + solid skirt where clearance < 1.0m
      for (let i = 0; i < ramps.length; i++) {
        const ramp = ramps[i];
        if (state.y + h <= ramp.lowY + 0.01) continue;
        if (state.y >= ramp.highY - 0.02) continue;

        const rMinX = ramp.x - ramp.halfW;
        const rMaxX = ramp.x + ramp.halfW;
        const rMinZ = ramp.z - ramp.halfD;
        const rMaxZ = ramp.z + ramp.halfD;
        const closestX = Math.max(rMinX, Math.min(state.x, rMaxX));
        const closestZ = Math.max(rMinZ, Math.min(state.z, rMaxZ));
        const dx = state.x - closestX;
        const dz = state.z - closestZ;
        const rad = r + cfg.skinWidth;
        const distSq = dx * dx + dz * dz;
        if (distSq >= rad * rad) continue;

        const bounds = getRampSlabBoundsAt(ramp, closestX, closestZ);
        if (!bounds) continue;
        // Standing on or above top surface of slab
        if (state.y >= bounds.topY - 0.04) continue;
        // Walkable low-lip step onto ramp top
        if (bounds.topY - state.y <= cfg.autoStepHeight) continue;
        // Open underside clearance: allow walking/running/sliding freely beneath slab bottom
        if (!bounds.isSkirt && state.y + h <= bounds.bottomY + 0.04) continue;

        let nx = 0;
        let nz = 0;
        let pen = 0;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          nx = dx / dist;
          nz = dz / dist;
          pen = rad - dist;
        } else {
          // Inside ramp footprint against skirt or slab edge: push out toward nearest free face
          const penLeft = state.x - rMinX;
          const penRight = rMaxX - state.x;
          const penTop = state.z - rMinZ;
          const penBottom = rMaxZ - state.z;
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) {
            nx = -1;
            pen = rad + penLeft;
          } else if (minPen === penRight) {
            nx = 1;
            pen = rad + penRight;
          } else if (minPen === penTop) {
            nz = -1;
            pen = rad + penTop;
          } else {
            nz = 1;
            pen = rad + penBottom;
          }
        }

        anyHit = true;
        result.wallSlideHit = true;
        const effectivePen = pen + cfg.skinWidth;
        state.x += nx * effectivePen;
        state.z += nz * effectivePen;
        projectVelocityOnPlane(state, nx, nz);
      }

      if (!anyHit) break;
    }
  }

  // 2. Vertical movement + Ceiling collision with corner nudging
  const prevY = state.y;
  state.y += state.vy * dt;

  if (state.vy > 0) {
    const nextTop = state.y + h;
    const prevTop = prevY + h;
    const ceilBoxes = queryGridBoxes(
      world,
      state.x - r - 0.1,
      state.x + r + 0.1,
      state.z - r - 0.1,
      state.z + r + 0.1,
      world.grid.scratchBoxesMain,
    );
    for (let i = 0; i < ceilBoxes.length; i++) {
      const box = ceilBoxes[i];
      if (box.baseY <= prevY + 0.05) continue;
      if (nextTop > box.baseY && prevTop <= box.baseY + 0.25) {
        const hit = resolveCircleVsBox2D(state.x, state.z, r, box);
        if (!hit.hit) continue;

        const distLeft = state.x - (box.minX - r);
        const distRight = box.maxX + r - state.x;
        const distTop = state.z - (box.minZ - r);
        const distBottom = box.maxZ + r - state.z;
        const minClear = Math.min(distLeft, distRight, distTop, distBottom);

        if (minClear > 0 && minClear <= cfg.ceilingCornerNudge) {
          if (minClear === distLeft) state.x = box.minX - r - 0.01;
          else if (minClear === distRight) state.x = box.maxX + r + 0.01;
          else if (minClear === distTop) state.z = box.minZ - r - 0.01;
          else state.z = box.maxZ + r + 0.01;
        } else {
          state.y = Math.max(prevY, box.baseY - h);
          state.vy = 0;
          result.ceilingBonked = true;
        }
      }
    }

    // Ramp slab underside ceiling collision so jumping under a ramp never passes through
    const ceilRamps = queryGridRamps(
      world,
      state.x - r - 0.1,
      state.x + r + 0.1,
      state.z - r - 0.1,
      state.z + r + 0.1,
      world.grid.scratchRamps,
    );
    for (let i = 0; i < ceilRamps.length; i++) {
      const ramp = ceilRamps[i];
      const cx = Math.max(ramp.x - ramp.halfW, Math.min(state.x, ramp.x + ramp.halfW));
      const cz = Math.max(ramp.z - ramp.halfD, Math.min(state.z, ramp.z + ramp.halfD));
      const dx = state.x - cx;
      const dz = state.z - cz;
      if (dx * dx + dz * dz >= r * r) continue;
      const bounds = getRampSlabBoundsAt(ramp, cx, cz);
      if (!bounds || bounds.isSkirt) continue;
      if (bounds.bottomY > prevY + 0.05 && nextTop > bounds.bottomY && prevTop <= bounds.bottomY + 0.35) {
        state.y = Math.max(prevY, bounds.bottomY - h);
        state.vy = 0;
        result.ceilingBonked = true;
      }
    }
  }

  // 3. Ground detection, slope snap (<= 50 deg), and sprint ramp launch
  const horizSpeed = Math.hypot(state.vx, state.vz);
  const dirX = horizSpeed > 0.01 ? state.vx / horizSpeed : 0;
  const dirZ = horizSpeed > 0.01 ? state.vz / horizSpeed : 0;

  const surface = sampleGroundSurface(
    state.x,
    state.z,
    Math.max(startY, state.y),
    dirX,
    dirZ,
    r,
    cfg.autoStepHeight,
    world,
  );

  if (state.y <= surface.y + 0.001 && state.vy <= 0.1) {
    state.y = surface.y;
    state.vy = 0;
    state.grounded = true;
  } else if (wasGrounded && state.vy <= 0.1 && surface.y < state.y) {
    const maxSlopeDrop =
      Math.tan((cfg.groundSnapMaxAngleDeg * Math.PI) / 180) * totalDist + 0.16;
    if (state.y - surface.y <= maxSlopeDrop) {
      state.y = surface.y;
      state.vy = 0;
      state.grounded = true;
    } else {
      state.grounded = false;
      if (wasOnRamp && prevRampSlopeUpward > 0.02 && horizSpeed >= 17) {
        state.vy = Math.max(state.vy, prevRampSlopeUpward * horizSpeed * 0.65);
        result.launchedOffRamp = true;
      }
    }
  } else if (
    !wasGrounded &&
    state.vy <= 0 &&
    state.vy > -10 &&
    surface.y > state.y &&
    surface.y - state.y <= cfg.ledgeSnapHeight &&
    hasHeadroomAt(state.x, state.z, surface.y, r, h, world)
  ) {
    state.y = surface.y;
    state.vy = 0;
    state.grounded = true;
    result.ledgeSnapped = true;
  } else {
    state.grounded = false;
    if (wasGrounded && wasOnRamp && state.vy <= 0 && prevRampSlopeUpward > 0.02 && horizSpeed >= 17) {
      state.vy = Math.max(state.vy, prevRampSlopeUpward * horizSpeed * 0.65);
      result.launchedOffRamp = true;
    }
  }

  world.stats.lastStepQueryCount = world.stats.totalQueries - queriesAtStart;
  world.stats.stepSamples += 1;

  return result;
}

export function validateSpawnPosition(
  x: number,
  y: number,
  z: number,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
  radius = DEFAULT_COLLISION_CONFIG.capsuleRadius,
  height = DEFAULT_COLLISION_CONFIG.capsuleHeight,
): { x: number; y: number; z: number } {
  let curX = x;
  let curZ = z;

  const boxes = queryGridBoxes(
    world,
    curX - 4,
    curX + 4,
    curZ - 4,
    curZ + 4,
    world.grid.scratchBoxesMain,
  );
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (y + height <= box.baseY || y >= box.topY) continue;
    const hit = resolveCircleVsBox2D(curX, curZ, radius + 0.1, box);
    if (hit.hit) {
      curX += hit.nx * (hit.pen + 0.2);
      curZ += hit.nz * (hit.pen + 0.2);
    }
  }

  const cyls = queryGridCylinders(
    world,
    curX - 4,
    curX + 4,
    curZ - 4,
    curZ + 4,
    world.grid.scratchCylsMain,
  );
  for (let i = 0; i < cyls.length; i++) {
    const cyl = cyls[i];
    if (y + height <= cyl.baseY || y >= cyl.topY) continue;
    const hit = resolveCircleVsCylinder2D(curX, curZ, radius + 0.1, cyl);
    if (hit.hit) {
      curX += hit.nx * (hit.pen + 0.2);
      curZ += hit.nz * (hit.pen + 0.2);
    }
  }

  const surf = sampleGroundSurface(curX, curZ, y + 0.5, 0, 0, radius, 1.0, world);
  return {
    x: curX,
    y: Math.max(y, surf.y),
    z: curZ,
  };
}

export function checkSweptSpherePickup(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  sphereX: number,
  sphereY: number,
  sphereZ: number,
  pickupRadius = COMBAT_HITBOX_RANGES.itemBoxPickupRadius,
): boolean {
  const segDx = x2 - x1;
  const segDy = y2 - y1;
  const segDz = z2 - z1;
  const segLenSq = segDx * segDx + segDy * segDy + segDz * segDz;

  let t = 0;
  if (segLenSq > 1e-6) {
    const pDx = sphereX - x1;
    const pDy = sphereY - y1;
    const pDz = sphereZ - z1;
    t = (pDx * segDx + pDy * segDy + pDz * segDz) / segLenSq;
    t = Math.max(0, Math.min(1, t));
  }

  const closestX = x1 + segDx * t;
  const closestY = y1 + segDy * t;
  const closestZ = z1 + segDz * t;

  const dx = sphereX - closestX;
  const dy = sphereY - closestY;
  const dz = sphereZ - closestZ;
  return dx * dx + dy * dy + dz * dz <= pickupRadius * pickupRadius;
}

export interface SoftPushPlayer {
  id: string;
  x: number;
  y: number;
  z: number;
  connected: boolean;
}

export function applyPlayerSoftSeparation(
  players: SoftPushPlayer[],
  dt: number,
  radius = DEFAULT_COLLISION_CONFIG.capsuleRadius,
  maxPushSpeed = DEFAULT_COLLISION_CONFIG.playerSoftPushMaxSpeed,
  arenaHalfSize = ARENA_HALF_SIZE,
): void {
  const minDist = radius * 2;
  const maxStep = maxPushSpeed * dt;

  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    if (!a.connected) continue;
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      if (!b.connected) continue;
      if (Math.abs(a.y - b.y) > 1.65) continue;

      let dx = a.x - b.x;
      let dz = a.z - b.z;
      let dist = Math.hypot(dx, dz);
      if (dist >= minDist) continue;

      if (dist < 1e-4) {
        dx = 1;
        dz = 0;
        dist = 1;
      } else {
        dx /= dist;
        dz /= dist;
      }

      const overlap = minDist - dist;
      const pushEach = Math.min(overlap * 0.5, maxStep);
      const limit = arenaHalfSize - radius;
      a.x = Math.max(-limit, Math.min(limit, a.x + dx * pushEach));
      a.z = Math.max(-limit, Math.min(limit, a.z + dz * pushEach));
      b.x = Math.max(-limit, Math.min(limit, b.x - dx * pushEach));
      b.z = Math.max(-limit, Math.min(limit, b.z - dz * pushEach));
    }
  }
}

export interface GrappleRaycastHit {
  x: number;
  y: number;
  z: number;
  dist: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
}

function intersectRayAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  maxDist: number,
): number | null {
  let tmin = 0;
  let tmax = maxDist;

  const axes: Array<[number, number, number, number]> = [
    [ox, dx, minX, maxX],
    [oy, dy, minY, maxY],
    [oz, dz, minZ, maxZ],
  ];

  for (const [o, d, bmin, bmax] of axes) {
    if (Math.abs(d) < 1e-6) {
      if (o < bmin || o > bmax) return null;
    } else {
      let t1 = (bmin - o) / d;
      let t2 = (bmax - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }

  return tmin > 0.35 && tmin <= maxDist ? tmin : null;
}

function intersectRayCylinder(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cyl: SolidCylinderProxy,
  padRadius: number,
  maxDist: number,
): number | null {
  const rx = ox - cyl.x;
  const rz = oz - cyl.z;
  const r = cyl.radius + padRadius;
  const a = dx * dx + dz * dz;
  if (a < 1e-8) return null;
  const b = 2 * (rx * dx + rz * dz);
  const c = rx * rx + rz * rz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  const t = t1 >= 0.35 ? t1 : t2;
  if (t < 0.35 || t > maxDist) return null;
  const hitY = oy + dy * t;
  if (hitY < cyl.baseY - padRadius || hitY > cyl.topY + padRadius) return null;
  return t;
}

function castSingleGrappleRay(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxRange: number,
  world: CollisionWorld,
): GrappleRaycastHit | null {
  let bestT = maxRange + 1;
  let bestTopY: number | null = null;

  const endX = ox + dx * maxRange;
  const endZ = oz + dz * maxRange;
  const boxes = queryGridBoxes(
    world,
    Math.min(ox, endX) - 1,
    Math.max(ox, endX) + 1,
    Math.min(oz, endZ) - 1,
    Math.max(oz, endZ) + 1,
    world.grid.scratchBoxesAux,
  );
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    const t = intersectRayAABB(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      box.minX,
      box.baseY,
      box.minZ,
      box.maxX,
      box.topY,
      box.maxZ,
      maxRange,
    );
    if (t !== null && t < bestT && t >= 1.2) {
      bestT = t;
      bestTopY = box.topY;
    }
  }

  const cyls = queryGridCylinders(
    world,
    Math.min(ox, endX) - 1,
    Math.max(ox, endX) + 1,
    Math.min(oz, endZ) - 1,
    Math.max(oz, endZ) + 1,
    world.grid.scratchCylsAux,
  );
  for (let i = 0; i < cyls.length; i++) {
    const cyl = cyls[i];
    const t = intersectRayCylinder(ox, oy, oz, dx, dy, dz, cyl, 0, maxRange);
    if (t !== null && t < bestT && t >= 1.2) {
      bestT = t;
      bestTopY = cyl.topY;
    }
  }

  const wallLimit = world.arenaHalfSize;
  const wallTests: Array<{ axis: 'x' | 'z'; val: number }> = [
    { axis: 'x', val: -wallLimit },
    { axis: 'x', val: wallLimit },
    { axis: 'z', val: -wallLimit },
    { axis: 'z', val: wallLimit },
  ];
  for (const wt of wallTests) {
    const dAxis = wt.axis === 'x' ? dx : dz;
    const oAxis = wt.axis === 'x' ? ox : oz;
    if (Math.abs(dAxis) < 1e-6) continue;
    const t = (wt.val - oAxis) / dAxis;
    if (t >= 1.2 && t <= maxRange && t < bestT) {
      const hx = ox + dx * t;
      const hy = oy + dy * t;
      const hz = oz + dz * t;
      if (hy >= 0.1 && hy <= 12 && Math.abs(hx) <= wallLimit + 0.1 && Math.abs(hz) <= wallLimit + 0.1) {
        bestT = t;
        bestTopY = null;
      }
    }
  }

  if (bestT > maxRange) return null;

  const ax = ox + dx * bestT;
  const ay = oy + dy * bestT;
  const az = oz + dz * bestT;

  const pullBack = Math.max(0.45, bestT - 0.65);
  let tx = Math.max(-(wallLimit - 0.5), Math.min(wallLimit - 0.5, ox + dx * pullBack));
  let tz = Math.max(-(wallLimit - 0.5), Math.min(wallLimit - 0.5, oz + dz * pullBack));
  let ty = Math.max(0.1, oy + dy * pullBack - 0.9);
  if (bestTopY !== null && ay >= bestTopY - 1.35) {
    ty = bestTopY + 0.15;
    tx = Math.max(-(wallLimit - 0.5), Math.min(wallLimit - 0.5, ax - dx * 0.15));
    tz = Math.max(-(wallLimit - 0.5), Math.min(wallLimit - 0.5, az - dz * 0.15));
  }

  return {
    x: tx,
    y: ty,
    z: tz,
    dist: bestT,
    anchorX: ax,
    anchorY: ay,
    anchorZ: az,
  };
}

export function raycastGrappleTarget(
  originX: number,
  originY: number,
  originZ: number,
  yaw: number,
  pitch: number,
  maxRange = 18,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): GrappleRaycastHit | null {
  const cosP = Math.cos(pitch);
  const dx = -Math.sin(yaw) * cosP;
  const dy = Math.sin(pitch);
  const dz = -Math.cos(yaw) * cosP;

  const direct = castSingleGrappleRay(originX, originY, originZ, dx, dy, dz, maxRange, world);
  if (direct) return direct;

  const offsets: Array<[number, number]> = [
    [0, 0.09],
    [0.08, 0],
    [-0.08, 0],
    [0, -0.07],
    [0.12, 0.08],
    [-0.12, 0.08],
  ];
  for (const [dYaw, dPitch] of offsets) {
    const p2 = Math.max(-1.1, Math.min(1.1, pitch + dPitch));
    const cp = Math.cos(p2);
    const rx = -Math.sin(yaw + dYaw) * cp;
    const ry = Math.sin(p2);
    const rz = -Math.cos(yaw + dYaw) * cp;
    const hit = castSingleGrappleRay(originX, originY, originZ, rx, ry, rz, maxRange, world);
    if (hit) return hit;
  }

  return null;
}

export type CollisionHitLayer =
  | 'building'
  | 'rooftop'
  | 'plaza'
  | 'crate'
  | 'safe'
  | 'wall'
  | 'ramp'
  | 'ground'
  | 'bound';

export interface CollisionLayerMask {
  includeBuilding?: boolean;
  includeRooftop?: boolean;
  includePlaza?: boolean;
  includeCrate?: boolean;
  includeWall?: boolean;
  includeSafe?: boolean;
  includeRamp?: boolean;
  includeGround?: boolean;
  includeArenaBounds?: boolean;
  ignoreBoxId?: string;
}

export interface CollisionHit {
  hit: boolean;
  t: number;
  dist: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  proxyId: string;
  layer: CollisionHitLayer;
}

function shouldIncludeLayer(
  layer: SolidBoxProxy['layer'] | SolidCylinderProxy['layer'],
  mask?: CollisionLayerMask,
): boolean {
  if (!mask) return true;
  if (layer === 'building' && mask.includeBuilding === false) return false;
  if (layer === 'rooftop' && mask.includeRooftop === false) return false;
  if (layer === 'plaza' && mask.includePlaza === false) return false;
  if (layer === 'crate' && mask.includeCrate === false) return false;
  if (layer === 'wall' && mask.includeWall === false) return false;
  if (layer === 'safe' && mask.includeSafe === false) return false;
  return true;
}

function intersectRayAABBExact(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  maxDist: number,
): { dist: number; nx: number; ny: number; nz: number } | null {
  let tmin = 0;
  let tmax = maxDist;
  let hitNx = 0;
  let hitNy = 0;
  let hitNz = 0;

  const axes: Array<[number, number, number, number, number, number, number]> = [
    [ox, dx, minX, maxX, 1, 0, 0],
    [oy, dy, minY, maxY, 0, 1, 0],
    [oz, dz, minZ, maxZ, 0, 0, 1],
  ];

  for (const [o, d, bmin, bmax, ax, ay, az] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < bmin || o > bmax) return null;
    } else {
      const invD = 1 / d;
      let t1 = (bmin - o) * invD;
      let t2 = (bmax - o) * invD;
      let nSign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        nSign = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        hitNx = ax * nSign;
        hitNy = ay * nSign;
        hitNz = az * nSign;
      }
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }

  if (tmin < 0 || tmin > maxDist) return null;

  if (tmin === 0 && hitNx === 0 && hitNy === 0 && hitNz === 0) {
    const dMinX = Math.abs(ox - minX);
    const dMaxX = Math.abs(maxX - ox);
    const dMinY = Math.abs(oy - minY);
    const dMaxY = Math.abs(maxY - oy);
    const dMinZ = Math.abs(oz - minZ);
    const dMaxZ = Math.abs(maxZ - oz);
    const m = Math.min(dMinX, dMaxX, dMinY, dMaxY, dMinZ, dMaxZ);
    if (m === dMinX) hitNx = -1;
    else if (m === dMaxX) hitNx = 1;
    else if (m === dMinY) hitNy = -1;
    else if (m === dMaxY) hitNy = 1;
    else if (m === dMinZ) hitNz = -1;
    else hitNz = 1;
  }

  return { dist: tmin, nx: hitNx, ny: hitNy, nz: hitNz };
}

function intersectRayCylinderExact(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cyl: SolidCylinderProxy,
  padRadius: number,
  maxDist: number,
): { dist: number; nx: number; ny: number; nz: number } | null {
  const r = cyl.radius + padRadius;
  const y0 = cyl.baseY - padRadius;
  const y1 = cyl.topY + padRadius;
  let bestDist = Infinity;
  let bestNx = 0;
  let bestNy = 0;
  let bestNz = 0;

  // 1. Curved side wall
  const rx = ox - cyl.x;
  const rz = oz - cyl.z;
  const a = dx * dx + dz * dz;
  if (a >= 1e-8) {
    const b = 2 * (rx * dx + rz * dz);
    const c = rx * rx + rz * rz - r * r;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sqrtD = Math.sqrt(disc);
      const candidates = [(-b - sqrtD) / (2 * a), (-b + sqrtD) / (2 * a)];
      for (const t of candidates) {
        if (t >= 0 && t <= maxDist && t < bestDist) {
          const hy = oy + dy * t;
          if (hy >= y0 && hy <= y1) {
            const hx = ox + dx * t - cyl.x;
            const hz = oz + dz * t - cyl.z;
            const hLen = Math.hypot(hx, hz) || 1;
            bestDist = t;
            bestNx = hx / hLen;
            bestNy = 0;
            bestNz = hz / hLen;
          }
        }
      }
    }
  }

  // 2. Top & bottom circular caps
  if (Math.abs(dy) >= 1e-8) {
    const capTests: Array<[number, number]> = [
      [y1, 1],
      [y0, -1],
    ];
    for (const [capY, capNy] of capTests) {
      const t = (capY - oy) / dy;
      if (t >= 0 && t <= maxDist && t < bestDist) {
        const hx = ox + dx * t - cyl.x;
        const hz = oz + dz * t - cyl.z;
        if (hx * hx + hz * hz <= r * r + 1e-5) {
          bestDist = t;
          bestNx = 0;
          bestNy = capNy;
          bestNz = 0;
        }
      }
    }
  }

  if (bestDist <= maxDist) {
    return { dist: bestDist, nx: bestNx, ny: bestNy, nz: bestNz };
  }
  return null;
}

function intersectConvexPlanes(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  planes: Array<[number, number, number, number]>,
  maxDist: number,
): { dist: number; nx: number; ny: number; nz: number } | null {
  let tmin = 0;
  let tmax = maxDist;
  let hitNx = 0;
  let hitNy = 1;
  let hitNz = 0;

  for (const [nx, ny, nz, d] of planes) {
    const num = d - (nx * ox + ny * oy + nz * oz);
    const denom = nx * dx + ny * dy + nz * dz;
    if (Math.abs(denom) < 1e-8) {
      if (num < 0) return null;
    } else {
      const t = num / denom;
      if (denom < 0) {
        if (t > tmin) {
          tmin = t;
          hitNx = nx;
          hitNy = ny;
          hitNz = nz;
        }
      } else {
        if (t < tmax) tmax = t;
      }
      if (tmin > tmax) return null;
    }
  }

  if (tmin < 0 || tmin > maxDist) return null;
  return { dist: tmin, nx: hitNx, ny: hitNy, nz: hitNz };
}

export function intersectRayRampWedge(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  ramp: SolidRampProxy,
  padRadius: number,
  maxDist: number,
): { dist: number; nx: number; ny: number; nz: number } | null {
  const minX = ramp.x - ramp.halfW - padRadius;
  const maxX = ramp.x + ramp.halfW + padRadius;
  const minZ = ramp.z - ramp.halfD - padRadius;
  const maxZ = ramp.z + ramp.halfD + padRadius;
  const minY = ramp.lowY - padRadius;
  const maxY = ramp.highY + padRadius;

  const slope = ramp.dir * ramp.slopeRisePerMeter;
  const coord0 =
    ramp.axis === 'x'
      ? ramp.dir === 1
        ? ramp.x - ramp.halfW
        : ramp.x + ramp.halfW
      : ramp.dir === 1
        ? ramp.z - ramp.halfD
        : ramp.z + ramp.halfD;

  const invSlopeLen = 1 / Math.hypot(slope, 1);
  const sNx = ramp.axis === 'x' ? -slope * invSlopeLen : 0;
  const sNy = 1 * invSlopeLen;
  const sNz = ramp.axis === 'z' ? -slope * invSlopeLen : 0;
  const sDTop = (ramp.lowY - slope * coord0) * invSlopeLen;
  const sDBot = sDTop - RAMP_SLAB_THICKNESS;

  // Check if ray starts strictly inside slab or skirt (skip self-hit just like AABBs)
  const originBounds = getRampSlabBoundsAt(ramp, ox, oz);
  const insideSlab =
    originBounds !== null &&
    oy > originBounds.bottomY + 1e-4 &&
    oy < originBounds.topY - 1e-4;
  const insideSkirt =
    originBounds !== null &&
    originBounds.isSkirt &&
    oy > ramp.lowY + 1e-4 &&
    oy < originBounds.topY - 1e-4;

  let best: { dist: number; nx: number; ny: number; nz: number } | null = null;

  // 1. Sloped 0.25m thick solid slab (solid from top, underside, and all side edges)
  if (!insideSlab) {
    const slabPlanes: Array<[number, number, number, number]> = [
      [-1, 0, 0, -minX],
      [1, 0, 0, maxX],
      [0, 0, -1, -minZ],
      [0, 0, 1, maxZ],
      [0, -1, 0, -minY],
      [0, 1, 0, maxY],
      [sNx, sNy, sNz, sDTop + padRadius],
      [-sNx, -sNy, -sNz, -sDBot + padRadius],
    ];
    best = intersectConvexPlanes(ox, oy, oz, dx, dy, dz, slabPlanes, maxDist);
  }

  // 2. Solid low-clearance skirt wedge (where underside clearance < 1.0m)
  const skirtEndT = getRampSkirtEndT(ramp);
  if (!insideSkirt && skirtEndT > 0.001) {
    const run = ramp.axis === 'x' ? ramp.halfW * 2 : ramp.halfD * 2;
    const skirtEndCoord = coord0 + ramp.dir * (skirtEndT * run);
    const sMinX =
      ramp.axis === 'x' && ramp.dir === -1 ? skirtEndCoord - padRadius : minX;
    const sMaxX =
      ramp.axis === 'x' && ramp.dir === 1 ? skirtEndCoord + padRadius : maxX;
    const sMinZ =
      ramp.axis === 'z' && ramp.dir === -1 ? skirtEndCoord - padRadius : minZ;
    const sMaxZ =
      ramp.axis === 'z' && ramp.dir === 1 ? skirtEndCoord + padRadius : maxZ;
    const skirtMaxY = Math.min(maxY, ramp.lowY + RAMP_OPEN_CLEARANCE_MIN + getRampSlabVertThick(ramp) + padRadius);
    const skirtPlanes: Array<[number, number, number, number]> = [
      [-1, 0, 0, -sMinX],
      [1, 0, 0, sMaxX],
      [0, 0, -1, -sMinZ],
      [0, 0, 1, sMaxZ],
      [0, -1, 0, -minY],
      [0, 1, 0, skirtMaxY],
      [sNx, sNy, sNz, sDTop + padRadius],
    ];
    const skirtHit = intersectConvexPlanes(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      skirtPlanes,
      best ? best.dist : maxDist,
    );
    if (skirtHit && (!best || skirtHit.dist < best.dist)) {
      best = skirtHit;
    }
  }

  return best;
}

function queryWorldRayOrSweep(
  ox: number,
  oy: number,
  oz: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDist: number,
  radius: number,
  mask: CollisionLayerMask | undefined,
  world: CollisionWorld,
): CollisionHit | null {
  if (maxDist <= 1e-6) return null;
  const endX = ox + dirX * maxDist;
  const endZ = oz + dirZ * maxDist;
  const minQx = Math.min(ox, endX) - radius - 0.5;
  const maxQx = Math.max(ox, endX) + radius + 0.5;
  const minQz = Math.min(oz, endZ) - radius - 0.5;
  const maxQz = Math.max(oz, endZ) + radius + 0.5;

  let bestDist = maxDist + 1;
  let bestNx = 0;
  let bestNy = 1;
  let bestNz = 0;
  let bestId = '';
  let bestLayer: CollisionHitLayer = 'wall';

  const boxes = queryGridBoxes(world, minQx, maxQx, minQz, maxQz, world.grid.scratchBoxesAux);
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (mask?.ignoreBoxId && box.id === mask.ignoreBoxId) continue;
    if (!shouldIncludeLayer(box.layer, mask)) continue;
    if (
      ox > box.minX + 1e-4 &&
      ox < box.maxX - 1e-4 &&
      oy > box.baseY + 1e-4 &&
      oy < box.topY - 1e-4 &&
      oz > box.minZ + 1e-4 &&
      oz < box.maxZ - 1e-4
    ) {
      continue;
    }
    const hit = intersectRayAABBExact(
      ox,
      oy,
      oz,
      dirX,
      dirY,
      dirZ,
      box.minX - radius,
      box.baseY - radius,
      box.minZ - radius,
      box.maxX + radius,
      box.topY + radius,
      box.maxZ + radius,
      maxDist,
    );
    if (hit && hit.dist < bestDist) {
      bestDist = hit.dist;
      bestNx = hit.nx;
      bestNy = hit.ny;
      bestNz = hit.nz;
      bestId = box.id;
      bestLayer = box.layer;
    }
  }

  const cyls = queryGridCylinders(world, minQx, maxQx, minQz, maxQz, world.grid.scratchCylsAux);
  for (let i = 0; i < cyls.length; i++) {
    const cyl = cyls[i];
    if (!shouldIncludeLayer(cyl.layer, mask)) continue;
    const innerR = Math.max(0, cyl.radius - 1e-4);
    if (
      oy > cyl.baseY + 1e-4 &&
      oy < cyl.topY - 1e-4 &&
      (ox - cyl.x) * (ox - cyl.x) + (oz - cyl.z) * (oz - cyl.z) < innerR * innerR
    ) {
      continue;
    }
    const hit = intersectRayCylinderExact(ox, oy, oz, dirX, dirY, dirZ, cyl, radius, maxDist);
    if (hit && hit.dist < bestDist) {
      bestDist = hit.dist;
      bestNx = hit.nx;
      bestNy = hit.ny;
      bestNz = hit.nz;
      bestId = cyl.id;
      bestLayer = cyl.layer;
    }
  }

  if (mask?.includeRamp !== false) {
    const ramps = queryGridRamps(world, minQx, maxQx, minQz, maxQz, world.grid.scratchRamps);
    for (let i = 0; i < ramps.length; i++) {
      const ramp = ramps[i];
      const hit = intersectRayRampWedge(ox, oy, oz, dirX, dirY, dirZ, ramp, radius, maxDist);
      if (hit && hit.dist < bestDist) {
        bestDist = hit.dist;
        bestNx = hit.nx;
        bestNy = hit.ny;
        bestNz = hit.nz;
        bestId = ramp.id;
        bestLayer = 'ramp';
      }
    }
  }

  if (mask?.includeGround && dirY < -1e-6) {
    const groundY = radius;
    const tGround = oy <= groundY ? 0 : (groundY - oy) / dirY;
    if (tGround >= 0 && tGround <= maxDist && tGround < bestDist) {
      bestDist = tGround;
      bestNx = 0;
      bestNy = 1;
      bestNz = 0;
      bestId = 'arena_ground';
      bestLayer = 'ground';
    }
  }

  if (mask?.includeArenaBounds) {
    const lim = world.arenaHalfSize - radius;
    const walls: Array<[number, number, number, number, string]> = [
      [ox, dirX, -lim, 1, 'arena_bound_w'],
      [ox, dirX, lim, -1, 'arena_bound_e'],
      [oz, dirZ, -lim, 1, 'arena_bound_n'],
      [oz, dirZ, lim, -1, 'arena_bound_s'],
    ];
    for (const [oAxis, dAxis, planeVal, nVal, bId] of walls) {
      if (dAxis * nVal >= -1e-6) continue;
      const tWall = (planeVal - oAxis) / dAxis;
      if (tWall >= 0 && tWall <= maxDist && tWall < bestDist) {
        bestDist = tWall;
        bestNx = bId.endsWith('_w') || bId.endsWith('_e') ? nVal : 0;
        bestNy = 0;
        bestNz = bId.endsWith('_n') || bId.endsWith('_s') ? nVal : 0;
        bestId = bId;
        bestLayer = 'bound';
      }
    }
  }

  if (bestDist > maxDist) return null;

  return {
    hit: true,
    t: bestDist / maxDist,
    dist: bestDist,
    x: ox + dirX * bestDist,
    y: oy + dirY * bestDist,
    z: oz + dirZ * bestDist,
    nx: bestNx,
    ny: bestNy,
    nz: bestNz,
    proxyId: bestId,
    layer: bestLayer,
  };
}

export function raycastWorld(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  mask?: CollisionLayerMask,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): CollisionHit | null {
  const len = Math.hypot(dx, dy, dz);
  if (len <= 1e-8 || maxDist <= 0) return null;
  const hit = queryWorldRayOrSweep(ox, oy, oz, dx / len, dy / len, dz / len, maxDist, 0, mask, world);
  if (!hit) return null;
  return { ...hit, t: hit.dist };
}

export function sphereSweepWorld(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  radius: number,
  mask?: CollisionLayerMask,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): CollisionHit | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dy, dz);
  if (dist <= 1e-6) return null;
  return queryWorldRayOrSweep(
    x1,
    y1,
    z1,
    dx / dist,
    dy / dist,
    dz / dist,
    dist,
    Math.max(0, radius),
    mask,
    world,
  );
}

export function isPathClear(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  radius = 0.08,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
  options?: { ignoreSafeOwnerId?: string; includeSafe?: boolean },
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dy, dz);
  if (dist <= 0.12) return true;
  const hit = queryWorldRayOrSweep(
    x1,
    y1,
    z1,
    dx / dist,
    dy / dist,
    dz / dist,
    dist,
    Math.max(0, radius),
    {
      includeSafe: options?.includeSafe ?? false,
      ignoreBoxId: options?.ignoreSafeOwnerId
        ? `safe_enclosure_${options.ignoreSafeOwnerId}`
        : undefined,
      includeGround: false,
      includeArenaBounds: false,
    },
    world,
  );
  return hit === null;
}

export function checkConeLineOfSight(
  ox: number,
  oy: number,
  oz: number,
  dirX: number,
  dirZ: number,
  tx: number,
  ty: number,
  tz: number,
  range: number,
  halfAngleRad: number,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
  radius = 0.08,
): boolean {
  const dx = tx - ox;
  const dz = tz - oz;
  const horizDist = Math.hypot(dx, dz);
  if (horizDist > range) return false;
  if (horizDist > 0.05) {
    const dirLen = Math.hypot(dirX, dirZ) || 1;
    const dot = (dx / horizDist) * (dirX / dirLen) + (dz / horizDist) * (dirZ / dirLen);
    if (dot < Math.cos(halfAngleRad)) return false;
  }
  return isPathClear(ox, oy, oz, tx, ty, tz, radius, world, { includeSafe: false });
}

export function checkSegmentBlockedBySolidBox(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
  padRadius = 0.25,
): SolidBoxProxy | null {
  const hit = sphereSweepWorld(
    x1,
    y1,
    z1,
    x2,
    y2,
    z2,
    padRadius,
    {
      includeSafe: false,
      includeGround: false,
      includeArenaBounds: false,
    },
    world,
  );
  if (!hit) return null;
  const box = world.boxes.find((b) => b.id === hit.proxyId);
  if (box) return box;
  return {
    id: hit.proxyId,
    minX: hit.x - padRadius,
    maxX: hit.x + padRadius,
    minZ: hit.z - padRadius,
    maxZ: hit.z + padRadius,
    baseY: Math.max(0, hit.y - padRadius),
    topY: hit.y + padRadius,
    layer: hit.layer === 'ramp' || hit.layer === 'ground' || hit.layer === 'bound' ? 'wall' : hit.layer,
  };
}
