import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  DEFAULT_SIGN_MANIFEST,
  getThreeTexture,
  SignManifestEntry,
  WorldTexturesAssets,
} from '../assets/assetLoader';
import {
  BuildingFootprintSpec,
  CatwalkSpec,
  LAYOUT,
  MAP_CONFIG,
  measureGreenCoveragePct,
  PropPlacement,
  RampVolume,
  TreeSpecies,
  getRampSkirtEndT,
  getRampSlabVertThick,
  getRampSupportPosts,
} from '../game/cityLayout';
import { GraphicsPreset } from '../types/game';
import {
  AnchorValidationReport,
  AnchorValidationTracker,
} from './anchorValidator';
import { createMangaToonMaterial } from './toonMaterials';

export interface CityArenaController {
  root: THREE.Group;
  update: (dt: number, elapsed: number, camera: THREE.Camera, playerPos?: { x: number; z: number } | null) => void;
  setActiveVaults: (activeIndices: number[], mySafeSlotIndex: number | null) => void;
  applyGraphicsPreset: (preset: GraphicsPreset) => void;
  setAdaptiveMultipliers: (lodScale: number, propDensityScale: number) => void;
  getAnchorReport: () => AnchorValidationReport;
  getGreenCoverage: () => ReturnType<typeof measureGreenCoveragePct>;
  auditPlaceholders: () => { placeholderCount: number; flaggedMeshes: string[] };
  dispose: () => void;
}

type UVRect = readonly [number, number, number, number]; // [u0, v0, u1, v1]

/**
 * Exact UV sub-rectangle matching assetLoader.ts 4px edge-extruded POT atlases.
 * Inset 5px (4px extruded gutter + 1px safety) so mipmaps never bleed adjacent cells.
 */
function gridCellRect(
  col: number,
  row: number,
  cols: number,
  rows: number,
  texW: number,
  texH: number,
  insetPx = 5,
): UVRect {
  const cw = texW / cols;
  const ch = texH / rows;
  const u0 = (col * cw + insetPx) / texW;
  const u1 = ((col + 1) * cw - insetPx) / texW;
  const v1 = 1 - (row * ch + insetPx) / texH;
  const v0 = 1 - ((row + 1) * ch - insetPx) / texH;
  return [u0, v0, u1, v1];
}

// 12 unique Concept-Art Hero Facade panels across HeroA (1024x1024, 4x2) & HeroB (1024x512, 4x1)
const HERO_A_PANELS: UVRect[] = [
  gridCellRect(0, 0, 4, 2, 1024, 1024), // 0: Brick + green/white striped awning
  gridCellRect(1, 0, 4, 2, 1024, 1024), // 1: Terracotta brick + fire escape
  gridCellRect(2, 0, 4, 2, 1024, 1024), // 2: Cream stucco + shutters + coral awning + balcony
  gridCellRect(3, 0, 4, 2, 1024, 1024), // 3: Mustard limestone + bay windows
  gridCellRect(0, 1, 4, 2, 1024, 1024), // 4: Brick arched corner tower
  gridCellRect(1, 1, 4, 2, 1024, 1024), // 5: Sage stucco + flower boxes + shutter
  gridCellRect(2, 1, 4, 2, 1024, 1024), // 6: NOODLE FISTS orange shopfront
  gridCellRect(3, 1, 4, 2, 1024, 1024), // 7: GAA ARCADE teal shopfront
];

const HERO_B_PANELS: UVRect[] = [
  gridCellRect(0, 0, 4, 1, 1024, 512), // 8: BAKERY & PASTRY
  gridCellRect(1, 0, 4, 1, 1024, 512), // 9: PHARMACY
  gridCellRect(2, 0, 4, 1, 1024, 512), // 10: LAUNDROMAT
  gridCellRect(3, 0, 4, 1, 1024, 512), // 11: Limestone arched shuttered windows
];

// Side/rear masonry + Clock Tower brick shaft (1024x1024, 2x2)
const BRICK_QUAD = {
  brickTile: gridCellRect(0, 0, 2, 2, 1024, 1024),
  upperFireEscape: gridCellRect(1, 0, 2, 2, 1024, 1024),
  stuccoQuoin: gridCellRect(0, 1, 2, 2, 1024, 1024),
  upperBay: gridCellRect(1, 1, 2, 2, 1024, 1024),
};

// Stucco quoins, arched windows, Clock Tower belfry louvers & Roman clock dial (1024x1024, 2x2)
const STUCCO_QUAD = {
  stuccoQuoin: gridCellRect(0, 0, 2, 2, 1024, 1024),
  limestoneArch: gridCellRect(1, 0, 2, 2, 1024, 1024),
  belfryLouvers: gridCellRect(0, 1, 2, 2, 1024, 1024),
  clockDial: gridCellRect(1, 1, 2, 2, 1024, 1024),
};

// Ground surface atlas (1024x1024, 4x2)
const GROUND_QUAD = {
  asphalt: gridCellRect(0, 0, 4, 2, 1024, 1024),
  cobble: gridCellRect(1, 0, 4, 2, 1024, 1024),
  sidewalk: gridCellRect(2, 0, 4, 2, 1024, 1024),
  grass: gridCellRect(3, 0, 4, 2, 1024, 1024),
  crosswalk: gridCellRect(0, 1, 4, 2, 1024, 1024),
  curb: gridCellRect(1, 1, 4, 2, 1024, 1024),
  asphaltDark: gridCellRect(2, 1, 4, 2, 1024, 1024),
  laneStripe: gridCellRect(3, 1, 4, 2, 1024, 1024),
};

// Props/roof/catwalk/decals atlas (1024x1024, 4x4)
const PROPS_QUAD = {
  terracotta: gridCellRect(0, 0, 4, 4, 1024, 1024),
  slate: gridCellRect(1, 0, 4, 4, 1024, 1024),
  wood: gridCellRect(2, 0, 4, 4, 1024, 1024),
  steel: gridCellRect(3, 0, 4, 4, 1024, 1024),
  awningGreen: gridCellRect(0, 1, 4, 4, 1024, 1024),
  vending: gridCellRect(1, 1, 4, 4, 1024, 1024),
  manhole: gridCellRect(2, 1, 4, 4, 1024, 1024),
  drain: gridCellRect(3, 1, 4, 4, 1024, 1024),
  crackDecal: gridCellRect(0, 2, 4, 4, 1024, 1024),
  brickPatchDecal: gridCellRect(1, 2, 4, 4, 1024, 1024),
  trampolineTop: gridCellRect(2, 2, 4, 4, 1024, 1024),
  crate: gridCellRect(3, 2, 4, 4, 1024, 1024),
  stuccoTrim: gridCellRect(0, 3, 4, 4, 1024, 1024),
  puddleDecal: gridCellRect(1, 3, 4, 4, 1024, 1024),
  awningCoral: gridCellRect(2, 3, 4, 4, 1024, 1024),
  woodAlt: gridCellRect(3, 3, 4, 4, 1024, 1024),
};

/**
 * Normalizes any BufferGeometry to non-indexed with position, normal, uv, and vertex color
 * with AO floor >= 0.72 so combined darkening stays >= 0.62.
 */
function finalizeSubGeo(
  src: THREE.BufferGeometry,
  uvRect: UVRect,
  tintHex = 0xffffff,
  bottomShade = 0.78,
  topShade = 1.0,
  worldMinY = 0,
  worldSpanY = 1,
): THREE.BufferGeometry {
  const geo = src.index ? src.toNonIndexed() : src.clone();
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  let uv = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) {
    uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
    geo.setAttribute('uv', uv);
  }

  const [u0, v0, u1, v1] = uvRect;
  const du = u1 - u0;
  const dv = v1 - v0;
  const col = new THREE.Color(tintHex);
  const colors = new Float32Array(pos.count * 3);
  const span = Math.max(0.01, worldSpanY);
  const clampedBot = Math.max(0.72, bottomShade);

  for (let i = 0; i < pos.count; i++) {
    const u = Math.max(0, Math.min(1, uv.getX(i)));
    const v = Math.max(0, Math.min(1, uv.getY(i)));
    uv.setXY(i, u0 + u * du, v0 + v * dv);

    const py = pos.getY(i);
    const t = Math.max(0, Math.min(1, (py - worldMinY) / span));
    const shade = clampedBot + (topShade - clampedBot) * t;
    colors[i * 3] = col.r * shade;
    colors[i * 3 + 1] = col.g * shade;
    colors[i * 3 + 2] = col.b * shade;
  }
  uv.needsUpdate = true;
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  for (const attrName of Object.keys(geo.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv' && attrName !== 'color') {
      geo.deleteAttribute(attrName);
    }
  }
  return geo;
}

function makeTranslatedBox(
  w: number,
  h: number,
  d: number,
  cx: number,
  cy: number,
  cz: number,
  uvRect: UVRect,
  tintHex = 0xffffff,
  bottomShade = 0.78,
  topShade = 1.0,
): THREE.BufferGeometry {
  const raw = new THREE.BoxGeometry(w, h, d);
  raw.translate(cx, cy, cz);
  return finalizeSubGeo(raw, uvRect, tintHex, bottomShade, topShade, cy - h * 0.5, h);
}

function normalizeBoxQuadUVs(geo: THREE.BufferGeometry): void {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let q = 0; q + 5 < uv.count; q += 6) {
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let k = 0; k < 6; k++) {
      const u = uv.getX(q + k);
      const v = uv.getY(q + k);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const spanU = Math.max(1e-4, maxU - minU);
    const spanV = Math.max(1e-4, maxV - minV);
    for (let k = 0; k < 6; k++) {
      uv.setXY(q + k, (uv.getX(q + k) - minU) / spanU, (uv.getY(q + k) - minV) / spanV);
    }
  }
  uv.needsUpdate = true;
}

function makeTiledBox(
  w: number,
  h: number,
  d: number,
  cx: number,
  cy: number,
  cz: number,
  uvRect: UVRect,
  tileW = 3.6,
  tileH = 3.6,
  tintHex = 0xffffff,
  bottomShade = 0.78,
  topShade = 1.0,
): THREE.BufferGeometry {
  const segX = Math.max(1, Math.min(8, Math.ceil(w / Math.max(0.5, tileW))));
  const segY = Math.max(1, Math.min(4, Math.ceil(h / Math.max(0.5, tileH))));
  const segZ = Math.max(1, Math.min(8, Math.ceil(d / Math.max(0.5, tileW))));
  const raw = new THREE.BoxGeometry(w, h, d, segX, segY, segZ);
  raw.translate(cx, cy, cz);
  const geo = raw.toNonIndexed();
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  normalizeBoxQuadUVs(geo);
  return finalizeSubGeo(geo, uvRect, tintHex, bottomShade, topShade, cy - h * 0.5, h);
}

/**
 * Builds a single crisp wall plane facing outward along (nx, 0, nz), subdivided into <= 7m tiles
 * so zero triangles exceed 20m and facades never overlap coplanar boxes.
 */
function makeWallQuad(
  cx: number,
  baseY: number,
  cz: number,
  width: number,
  height: number,
  yawRad: number,
  uvRect: UVRect,
  segU: number,
  segV: number,
  tintHex = 0xffffff,
  bottomShade = 0.76,
  topShade = 1.0,
): THREE.BufferGeometry {
  const raw = new THREE.PlaneGeometry(width, height, Math.max(1, segU), Math.max(1, segV));
  raw.rotateY(yawRad);
  raw.translate(cx, baseY + height * 0.5, cz);
  const geo = raw.toNonIndexed();
  return finalizeSubGeo(geo, uvRect, tintHex, bottomShade, topShade, baseY, height);
}

function makeRotatedBox(
  w: number,
  h: number,
  d: number,
  cx: number,
  cy: number,
  cz: number,
  rotX: number,
  rotY: number,
  rotZ: number,
  uvRect: UVRect,
  tintHex = 0xffffff,
  bottomShade = 0.8,
  topShade = 1.0,
  segX = 1,
  segZ = 1,
): THREE.BufferGeometry {
  const raw = new THREE.BoxGeometry(w, h, d, segX, 1, segZ);
  if (rotX) raw.rotateX(rotX);
  if (rotY) raw.rotateY(rotY);
  if (rotZ) raw.rotateZ(rotZ);
  raw.translate(cx, cy, cz);
  const geo = raw.toNonIndexed();
  if (segX > 1 || segZ > 1) {
    normalizeBoxQuadUVs(geo);
  }
  return finalizeSubGeo(geo, uvRect, tintHex, bottomShade, topShade, cy - h * 0.5, Math.max(1, h));
}

function makePitchedRoof(
  w: number,
  h: number,
  d: number,
  cx: number,
  baseY: number,
  cz: number,
  uvRect: UVRect,
  tintHex = 0xffffff,
): THREE.BufferGeometry {
  const raw = new THREE.CylinderGeometry(0.02, 1, 1, 4, 1);
  raw.rotateY(Math.PI / 4);
  raw.scale(w * 0.72, h, d * 0.72);
  raw.translate(cx, baseY + 0.05 + h * 0.5, cz);
  return finalizeSubGeo(raw, uvRect, tintHex, 0.90, 1.02, baseY, h);
}

function makeTiledPlane(
  w: number,
  d: number,
  cx: number,
  y: number,
  cz: number,
  segX: number,
  segZ: number,
  uvRect: UVRect,
  tintHex = 0xffffff,
  yawRad = 0,
): THREE.BufferGeometry {
  const nonIdx = new THREE.BufferGeometry();
  const cellW = w / segX;
  const cellD = d / segZ;
  const [u0, v0, u1, v1] = uvRect;
  const col = new THREE.Color(tintHex);

  const vertCount = segX * segZ * 6;
  const posArr = new Float32Array(vertCount * 3);
  const normArr = new Float32Array(vertCount * 3);
  const uvArr = new Float32Array(vertCount * 2);
  const colArr = new Float32Array(vertCount * 3);

  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);

  let ptr = 0;
  for (let ix = 0; ix < segX; ix++) {
    for (let iz = 0; iz < segZ; iz++) {
      const lx0 = -w * 0.5 + ix * cellW;
      const lx1 = lx0 + cellW;
      const lz0 = -d * 0.5 + iz * cellD;
      const lz1 = lz0 + cellD;

      const pts: Array<[number, number, number, number]> = [
        [lx0, lz1, u0, v0],
        [lx1, lz1, u1, v0],
        [lx1, lz0, u1, v1],
        [lx0, lz1, u0, v0],
        [lx1, lz0, u1, v1],
        [lx0, lz0, u0, v1],
      ];
      for (const [lx, lz, pu, pv] of pts) {
        const wx = cx + lx * cosY - lz * sinY;
        const wz = cz + lx * sinY + lz * cosY;
        posArr[ptr * 3] = wx;
        posArr[ptr * 3 + 1] = y;
        posArr[ptr * 3 + 2] = wz;
        normArr[ptr * 3] = 0;
        normArr[ptr * 3 + 1] = 1;
        normArr[ptr * 3 + 2] = 0;
        uvArr[ptr * 2] = pu;
        uvArr[ptr * 2 + 1] = pv;
        colArr[ptr * 3] = col.r;
        colArr[ptr * 3 + 1] = col.g;
        colArr[ptr * 3 + 2] = col.b;
        ptr++;
      }
    }
  }

  nonIdx.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  nonIdx.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  nonIdx.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  nonIdx.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  return nonIdx;
}

function makeTiledDiscGeo(
  radius: number,
  tileSize: number,
  cx: number,
  y: number,
  cz: number,
  uvRect: UVRect,
  tintHex = 0xffffff,
): THREE.BufferGeometry {
  const [u0, v0, u1, v1] = uvRect;
  const du = u1 - u0;
  const dv = v1 - v0;
  const col = new THREE.Color(tintHex);
  const steps = Math.max(2, Math.ceil((radius * 2) / tileSize));
  const step = (radius * 2) / steps;

  const posList: number[] = [];
  const normList: number[] = [];
  const uvList: number[] = [];
  const colList: number[] = [];

  const clampToDisc = (lx: number, lz: number): [number, number] => {
    const r = Math.hypot(lx, lz);
    if (r <= radius) return [lx, lz];
    const s = radius / r;
    return [lx * s, lz * s];
  };

  const pushVert = (px: number, pz: number, u: number, v: number) => {
    posList.push(cx + px, y, cz + pz);
    normList.push(0, 1, 0);
    uvList.push(u, v);
    colList.push(col.r, col.g, col.b);
  };

  for (let ix = 0; ix < steps; ix++) {
    for (let iz = 0; iz < steps; iz++) {
      const lx0 = -radius + ix * step;
      const lx1 = lx0 + step;
      const lz0 = -radius + iz * step;
      const lz1 = lz0 + step;

      const corners: Array<[number, number]> = [
        [lx0, lz1],
        [lx1, lz1],
        [lx1, lz0],
        [lx0, lz0],
      ];
      let insideCount = 0;
      for (const [kx, kz] of corners) {
        if (Math.hypot(kx, kz) <= radius) insideCount++;
      }
      if (insideCount === 0) continue;

      const c0 = clampToDisc(lx0, lz1);
      const c1 = clampToDisc(lx1, lz1);
      const c2 = clampToDisc(lx1, lz0);
      const c3 = clampToDisc(lx0, lz0);

      const mapUV = (px: number, pz: number): [number, number] => [
        u0 + ((px - lx0) / step) * du,
        v1 - ((pz - lz0) / step) * dv,
      ];

      const uv0 = mapUV(c0[0], c0[1]);
      const uv1 = mapUV(c1[0], c1[1]);
      const uv2 = mapUV(c2[0], c2[1]);
      const uv3 = mapUV(c3[0], c3[1]);

      pushVert(c0[0], c0[1], uv0[0], uv0[1]);
      pushVert(c1[0], c1[1], uv1[0], uv1[1]);
      pushVert(c2[0], c2[1], uv2[0], uv2[1]);

      pushVert(c0[0], c0[1], uv0[0], uv0[1]);
      pushVert(c2[0], c2[1], uv2[0], uv2[1]);
      pushVert(c3[0], c3[1], uv3[0], uv3[1]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posList, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normList, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvList, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colList, 3));
  return geo;
}

/**
 * Curved annular road ring with clean tile mapping and raised stone curb bands.
 */
function makeRingBandGeo(
  innerR: number,
  outerR: number,
  y: number,
  thetaSegs: number,
  uvRect: UVRect,
  tintHex = 0xffffff,
): THREE.BufferGeometry {
  const [u0, v0, u1, v1] = uvRect;
  const col = new THREE.Color(tintHex);
  const pos: number[] = [];
  const norm: number[] = [];
  const uvs: number[] = [];
  const cols: number[] = [];

  for (let i = 0; i < thetaSegs; i++) {
    const a0 = (i / thetaSegs) * Math.PI * 2;
    const a1 = ((i + 1) / thetaSegs) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const p00: [number, number] = [c0 * innerR, s0 * innerR];
    const p01: [number, number] = [c0 * outerR, s0 * outerR];
    const p10: [number, number] = [c1 * innerR, s1 * innerR];
    const p11: [number, number] = [c1 * outerR, s1 * outerR];

    const tris: Array<[number, number, number, number]> = [
      [p00[0], p00[1], u0, v0],
      [p01[0], p01[1], u1, v0],
      [p11[0], p11[1], u1, v1],
      [p00[0], p00[1], u0, v0],
      [p11[0], p11[1], u1, v1],
      [p10[0], p10[1], u0, v1],
    ];
    for (const [px, pz, u, v] of tris) {
      pos.push(px, y, pz);
      norm.push(0, 1, 0);
      uvs.push(u, v);
      cols.push(col.r, col.g, col.b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return geo;
}

function makeCurvedCurbRingGeo(
  radius: number,
  width: number,
  height: number,
  thetaSegs: number,
  uvRect: UVRect,
  tintHex = 0xe2e8f0,
): THREE.BufferGeometry {
  const halfW = width * 0.5;
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < thetaSegs; i++) {
    const aMid = ((i + 0.5) / thetaSegs) * Math.PI * 2;
    const arcLen = ((Math.PI * 2) / thetaSegs) * radius + 0.04;
    const cx = Math.sin(aMid) * radius;
    const cz = Math.cos(aMid) * radius;
    geos.push(
      makeRotatedBox(
        arcLen,
        height,
        halfW * 2,
        cx,
        height * 0.5,
        cz,
        0,
        aMid,
        0,
        uvRect,
        tintHex,
        0.78,
        1.0,
      ),
    );
  }
  return safeMerge(geos)!;
}

function safeMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geos.length === 0) return null;
  if (geos.length === 1) return geos[0];
  return mergeGeometries(geos, false);
}

type MaterialBucketKey = 'heroA' | 'heroB' | 'brick' | 'stucco' | 'props' | 'signage' | 'foliage';

class ChunkBuilder {
  buckets: Record<MaterialBucketKey, THREE.BufferGeometry[]> = {
    heroA: [],
    heroB: [],
    brick: [],
    stucco: [],
    props: [],
    signage: [],
    foliage: [],
  };

  push(key: MaterialBucketKey, ...geos: THREE.BufferGeometry[]): void {
    this.buckets[key].push(...geos);
  }

  buildGroup(mats: Record<MaterialBucketKey, THREE.Material>, castShadow = true): THREE.Group {
    const g = new THREE.Group();
    (Object.keys(this.buckets) as MaterialBucketKey[]).forEach((key) => {
      const merged = safeMerge(this.buckets[key]);
      if (merged) {
        const mesh = new THREE.Mesh(merged, mats[key]);
        mesh.castShadow = castShadow && key !== 'signage';
        mesh.receiveShadow = true;
        g.add(mesh);
      }
    });
    return g;
  }
}

function addFireEscapeRelief(
  cb: ChunkBuilder,
  wallX: number,
  wallZ: number,
  normalX: number,
  normalZ: number,
  baseY: number,
  topY: number,
  ox = 0,
  oz = 0,
  b?: BuildingFootprintSpec,
  tracker?: AnchorValidationTracker,
): void {
  const stepH = 3.2;
  const ironTint = 0x334155;
  const perpX = -normalZ;
  const perpZ = normalX;
  const alongX = Math.abs(normalZ) > 0.5;
  const bw = alongX ? 2.5 : 0.78;
  const bd = alongX ? 0.78 : 2.5;
  for (let fy = baseY + 3.5; fy < topY - 1.4; fy += stepH) {
    // Balcony anchored -0.06m inside wall plane (zero floating gap)
    const bx = wallX + normalX * 0.36;
    const bz = wallZ + normalZ * 0.36;
    cb.push(
      'props',
      makeTranslatedBox(bw, 0.12, bd, bx, fy, bz, PROPS_QUAD.steel, ironTint, 0.84, 1.0),
      // Supporting iron brackets under landing anchored into wall
      makeTranslatedBox(
        alongX ? 0.08 : 0.68,
        0.18,
        alongX ? 0.68 : 0.08,
        wallX + normalX * 0.32 - perpX * 0.95,
        fy - 0.12,
        wallZ + normalZ * 0.32 - perpZ * 0.95,
        PROPS_QUAD.steel,
        ironTint,
        0.84,
        1.0,
      ),
      makeTranslatedBox(
        alongX ? 0.08 : 0.68,
        0.18,
        alongX ? 0.68 : 0.08,
        wallX + normalX * 0.32 + perpX * 0.95,
        fy - 0.12,
        wallZ + normalZ * 0.32 + perpZ * 0.95,
        PROPS_QUAD.steel,
        ironTint,
        0.84,
        1.0,
      ),
      makeTranslatedBox(
        alongX ? 2.5 : 0.08,
        0.08,
        alongX ? 0.08 : 2.5,
        wallX + normalX * 0.72,
        fy + 0.84,
        wallZ + normalZ * 0.72,
        PROPS_QUAD.steel,
        ironTint,
        0.84,
        1.0,
      ),
      makeTranslatedBox(0.08, 0.84, 0.08, bx - perpX * 1.18, fy + 0.42, bz - perpZ * 1.18, PROPS_QUAD.steel, ironTint, 0.84, 1.0),
      makeTranslatedBox(0.08, 0.84, 0.08, bx + perpX * 1.18, fy + 0.42, bz + perpZ * 1.18, PROPS_QUAD.steel, ironTint, 0.84, 1.0),
    );
    if (fy + stepH < topY - 1.4) {
      cb.push(
        'props',
        makeRotatedBox(
          alongX ? 2.0 : 0.24,
          0.1,
          alongX ? 0.24 : 2.0,
          bx,
          fy + stepH * 0.5,
          bz,
          alongX ? 0 : -0.95,
          0,
          alongX ? 0.95 : 0,
          PROPS_QUAD.steel,
          ironTint,
          0.84,
          1.0,
        ),
      );
    }
    if (tracker && b && fy < baseY + 4.0) {
      tracker.record({
        id: `${b.id}_fire_escape`,
        kind: 'fire_escape',
        anchorType: 'wall',
        boundsMin: [ox + bx - bw * 0.5, fy - 0.18, oz + bz - bd * 0.5],
        boundsMax: [ox + bx + bw * 0.5, fy + 0.88, oz + bz + bd * 0.5],
        wallAnchor: {
          buildingId: b.id,
          wallCenter: [ox + wallX, (b.baseY + b.topY) * 0.5, oz + wallZ],
          normal: [normalX, 0, normalZ],
          maxLateralSpan: Math.abs(normalX) > 0.5 ? b.halfD * 2 : b.halfW * 2,
          baseY: b.baseY,
          topY: b.topY,
        },
      });
    }
  }
}

function addBuildingToChunk(
  b: BuildingFootprintSpec,
  ox: number,
  oz: number,
  lodLevel: 0 | 1 | 2,
  cb: ChunkBuilder,
  signManifest: SignManifestEntry[] = DEFAULT_SIGN_MANIFEST,
  tracker?: AnchorValidationTracker,
): void {
  const lx = b.x - ox;
  const lz = b.z - oz;
  const w = b.halfW * 2;
  const d = b.halfD * 2;
  const h = b.topY - b.baseY;
  const isBrick = b.facadeStyle === 'brick' || (b.facadeStyle === 'shop' && b.variant % 2 === 0);
  const sideBucket: MaterialBucketKey = isBrick ? 'brick' : 'stucco';
  // Rich limestone/brick masonry on all side walls (no blank lower stucco quads!)
  const sideQuad = isBrick ? BRICK_QUAD.brickTile : STUCCO_QUAD.limestoneArch;
  const roofTint = b.roofStyle === 'slate' ? 0xdbe4ef : 0xffffff;
  const roofQuad = b.roofStyle === 'slate' ? PROPS_QUAD.slate : PROPS_QUAD.terracotta;
  const wallTint =
    b.facadeStyle === 'stone'
      ? 0xeef2f7
      : b.variant % 3 === 1
        ? 0xfef7e0
        : 0xffffff;

  const heroIdx = Math.abs(b.variant * 3 + Math.round(b.x * 0.1 + b.z * 0.1)) % 12;
  const heroBucket: MaterialBucketKey = heroIdx < 8 ? 'heroA' : 'heroB';
  const heroRect = heroIdx < 8 ? HERO_A_PANELS[heroIdx] : HERO_B_PANELS[heroIdx - 8];

  // LOD2: Grounded masonry + upper window band + cornice + roof cap
  if (lodLevel === 2) {
    const bodyTop2 = b.topY - 0.28;
    const lowerH2 = Math.min(bodyTop2 - b.baseY, 5.6);
    cb.push(
      sideBucket,
      makeTiledBox(w, lowerH2 + 0.06, d, lx, b.baseY - 0.03 + lowerH2 * 0.5, lz, sideQuad, 4.8, 4.8, wallTint, 0.80, 1.0),
    );
    const upperH2 = Math.max(0, bodyTop2 - (b.baseY + lowerH2));
    if (upperH2 > 0.2) {
      const upperQuad2 = isBrick ? BRICK_QUAD.upperBay : STUCCO_QUAD.limestoneArch;
      cb.push(
        sideBucket,
        makeTiledBox(w * 0.992, upperH2, d * 0.992, lx, b.baseY + lowerH2 + upperH2 * 0.5, lz, upperQuad2, 4.4, 3.8, wallTint, 0.86, 1.0),
      );
    }
    cb.push(
      'stucco',
      makeTiledBox(w + 0.22, 0.28, d + 0.22, lx, b.topY - 0.14, lz, STUCCO_QUAD.stuccoQuoin, 4.0, 1.0, 0xe2e8f0, 0.90, 1.0),
    );
    if (b.roofStyle !== 'flat' && !b.walkableRoof) {
      cb.push('stucco', makeTiledBox(w + 0.34, 0.08, d + 0.34, lx, b.topY + 0.04, lz, STUCCO_QUAD.stuccoQuoin, 4.0, 0.5, 0xf1f5f9, 0.94, 1.0));
      cb.push('props', makePitchedRoof(w + 0.32, 1.9, d + 0.32, lx, b.topY + 0.04, lz, roofQuad, roofTint));
    }
    return;
  }

  // Lower Hero Story Band (ground .. min(top-0.28, 7.4m))
  const heroBandH = Math.min(h - 0.28, 7.4);
  const bodyTopY = b.topY - 0.28;
  const upperBandH = Math.max(0, bodyTopY - (b.baseY + heroBandH));

  // Core interior masonry box sunk 6cm into ground slab so street/wall seams never tear
  cb.push(
    sideBucket,
    makeTiledBox(w, heroBandH + 0.06, d, lx, b.baseY - 0.03 + heroBandH * 0.5, lz, sideQuad, 4.2, 3.8, wallTint, 0.78, 0.98),
  );

  if (upperBandH > 0.12) {
    const upperQuad = isBrick
      ? b.variant % 2 === 0
        ? BRICK_QUAD.upperFireEscape
        : BRICK_QUAD.upperBay
      : STUCCO_QUAD.limestoneArch;
    cb.push(
      sideBucket,
      makeTiledBox(
        w * 0.998,
        upperBandH,
        d * 0.998,
        lx,
        b.baseY + heroBandH + upperBandH * 0.5,
        lz,
        upperQuad,
        4.2,
        3.6,
        wallTint,
        0.84,
        1.0,
      ),
    );
  }

  const faceX = Math.abs(b.x) >= Math.abs(b.z);
  const dirX = b.x === 0 ? 1 : -Math.sign(b.x);
  const dirZ = b.z === 0 ? 1 : -Math.sign(b.z);
  const wallOffset = 0.03; // >= 2cm proud of masonry box -> zero Z-fighting
  const normalX = faceX ? dirX : 0;
  const normalZ = faceX ? 0 : dirZ;
  const wallPlaneX = lx + (faceX ? dirX * b.halfW : 0);
  const wallPlaneZ = lz + (faceX ? 0 : dirZ * b.halfD);
  const facadeSpan = faceX ? d : w;
  const halfSpan = facadeSpan * 0.5;
  const wallAnchorSpec = {
    buildingId: b.id,
    wallCenter: [ox + wallPlaneX, (b.baseY + b.topY) * 0.5, oz + wallPlaneZ] as [number, number, number],
    normal: [normalX, 0, normalZ] as [number, number, number],
    maxLateralSpan: facadeSpan,
    baseY: b.baseY,
    topY: b.topY,
  };

  // Street-facing hero panel on primary facade
  const maxPanelW = 7.8;
  if (faceX) {
    const yaw = dirX > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    const panelD = Math.min(d, maxPanelW);
    cb.push(
      heroBucket,
      makeWallQuad(
        lx + dirX * (b.halfW + wallOffset),
        b.baseY,
        lz,
        panelD,
        heroBandH,
        yaw,
        heroRect,
        Math.max(1, Math.ceil(panelD / 4.0)),
        1,
        wallTint,
        0.78,
        1.0,
      ),
    );
    if (lodLevel === 0 && Math.abs(b.z) > 10 && Math.abs(b.x) > 10) {
      const secYaw = dirZ > 0 ? 0 : Math.PI;
      const panelW = Math.min(w, maxPanelW);
      cb.push(
        heroBucket,
        makeWallQuad(
          lx,
          b.baseY,
          lz + dirZ * (b.halfD + wallOffset),
          panelW,
          heroBandH,
          secYaw,
          heroRect,
          Math.max(1, Math.ceil(panelW / 4.0)),
          1,
          wallTint,
          0.78,
          1.0,
        ),
      );
    }
  } else {
    const yaw = dirZ > 0 ? 0 : Math.PI;
    const panelW = Math.min(w, maxPanelW);
    cb.push(
      heroBucket,
      makeWallQuad(
        lx,
        b.baseY,
        lz + dirZ * (b.halfD + wallOffset),
        panelW,
        heroBandH,
        yaw,
        heroRect,
        Math.max(1, Math.ceil(panelW / 4.0)),
        1,
        wallTint,
        0.78,
        1.0,
      ),
    );
  }

  // Separated cornice, bright eave soffit & roof cap + real 3D parapet walls (>= 0.28m)
  if (b.walkableRoof || b.roofStyle === 'flat') {
    cb.push(
      'props',
      makeTiledBox(w + 0.18, 0.28, d + 0.18, lx, b.topY - 0.14, lz, PROPS_QUAD.slate, 2.8, 1.0, 0xcbd5e1, 0.92, 1.0),
    );
    if (!b.walkableRoof && lodLevel <= 1) {
      const pH = 0.34;
      const pT = 0.24;
      cb.push(
        'stucco',
        makeTiledBox(w, pH, pT, lx, b.topY + pH * 0.5, lz - b.halfD + pT * 0.5, STUCCO_QUAD.stuccoQuoin, 3.6, 0.4, 0xe2e8f0, 0.88, 1.0),
        makeTiledBox(w, pH, pT, lx, b.topY + pH * 0.5, lz + b.halfD - pT * 0.5, STUCCO_QUAD.stuccoQuoin, 3.6, 0.4, 0xe2e8f0, 0.88, 1.0),
        makeTiledBox(pT, pH, Math.max(0.2, d - pT * 2), lx - b.halfW + pT * 0.5, b.topY + pH * 0.5, lz, STUCCO_QUAD.stuccoQuoin, 3.6, 0.4, 0xe2e8f0, 0.88, 1.0),
        makeTiledBox(pT, pH, Math.max(0.2, d - pT * 2), lx + b.halfW - pT * 0.5, b.topY + pH * 0.5, lz, STUCCO_QUAD.stuccoQuoin, 3.6, 0.4, 0xe2e8f0, 0.88, 1.0),
      );
      if (tracker) {
        tracker.record({
          id: `${b.id}_parapet`,
          kind: 'parapet',
          anchorType: 'roof',
          boundsMin: [b.x - b.halfW, b.topY, b.z - b.halfD],
          boundsMax: [b.x + b.halfW, b.topY + pH, b.z + b.halfD],
          roofTopY: b.topY,
          roofBoundsMin: [b.x - b.halfW, b.z - b.halfD],
          roofBoundsMax: [b.x + b.halfW, b.z + b.halfD],
        });
      }
    }
  } else {
    // Non-walkable roof parapet + projecting cornice + pitched cap
    cb.push(
      'stucco',
      makeTiledBox(w + 0.28, 0.30, d + 0.28, lx, b.topY - 0.15, lz, STUCCO_QUAD.stuccoQuoin, 4.0, 1.0, 0xe2e8f0, 0.90, 1.0),
      makeTiledBox(w + 0.42, 0.10, d + 0.42, lx, b.topY + 0.05, lz, STUCCO_QUAD.stuccoQuoin, 4.0, 0.5, 0xf1f5f9, 0.94, 1.0),
    );
    const pH = 0.28;
    const pT = 0.22;
    if (lodLevel <= 1) {
      cb.push(
        'stucco',
        makeTiledBox(w + 0.16, pH, pT, lx, b.topY + 0.10 + pH * 0.5, lz - b.halfD, STUCCO_QUAD.stuccoQuoin, 3.6, 0.4, 0xe2e8f0, 0.9, 1.0),
        makeTiledBox(w + 0.16, pH, pT, lx, b.topY + 0.10 + pH * 0.5, lz + b.halfD, STUCCO_QUAD.stuccoQuoin, 3.6, 0.4, 0xe2e8f0, 0.9, 1.0),
      );
    }
    const roofH = Math.min(2.7, Math.max(1.5, Math.min(w, d) * 0.24));
    cb.push(
      'props',
      makePitchedRoof(w + 0.40, roofH, d + 0.40, lx, b.topY + 0.08, lz, roofQuad, roofTint),
    );
  }

  // Track occupied Y bands on street wall so details never coplanar-overlap!
  const hasAwning = b.facadeStyle === 'shop' || b.variant % 3 === 0;
  let fasciaTopY = 0;

  // 3D Pleated Awnings above shop doorways with diagonal wall-anchored iron support rods
  if (hasAwning) {
    const awLat = Math.min(3.8, facadeSpan * 0.56);
    const awProj = 0.94;
    const awW = faceX ? awProj : awLat;
    const awD = faceX ? awLat : awProj;
    // Anchor -0.06m inside wall plane (zero floating!)
    const awX = lx + (faceX ? dirX * (b.halfW + awProj * 0.5 - 0.06) : 0);
    const awZ = lz + (faceX ? 0 : dirZ * (b.halfD + awProj * 0.5 - 0.06));
    const awQuad = b.variant % 2 === 0 ? PROPS_QUAD.awningGreen : PROPS_QUAD.awningCoral;
    cb.push(
      'props',
      makeRotatedBox(
        awW,
        0.16,
        awD,
        awX,
        3.22,
        awZ,
        faceX ? 0 : dirZ * 0.24,
        0,
        faceX ? -dirX * 0.24 : 0,
        awQuad,
        0xffffff,
        0.92,
        1.0,
      ),
      // Front scalloped valance strip along outer awning lip
      makeTranslatedBox(
        faceX ? 0.07 : awLat,
        0.18,
        faceX ? awLat : 0.07,
        lx + (faceX ? dirX * (b.halfW + awProj - 0.12) : 0),
        3.02,
        lz + (faceX ? 0 : dirZ * (b.halfD + awProj - 0.12)),
        awQuad,
        0xffffff,
        0.90,
        1.0,
      ),
    );
    // Twin forged-iron wall tie struts
    for (const sSign of [-1, 1]) {
      const tieLat = sSign * Math.max(0.4, awLat * 0.42);
      const tx = lx + (faceX ? dirX * (b.halfW + 0.34) : tieLat);
      const tz = lz + (faceX ? tieLat : dirZ * (b.halfD + 0.34));
      cb.push(
        'props',
        makeRotatedBox(
          faceX ? 0.80 : 0.06,
          0.06,
          faceX ? 0.06 : 0.80,
          tx,
          3.48,
          tz,
          faceX ? 0 : -dirZ * 0.42,
          0,
          faceX ? dirX * 0.42 : 0,
          PROPS_QUAD.slate,
          0x1e293b,
          0.90,
          1.0,
        ),
      );
    }
    if (tracker && lodLevel === 0) {
      tracker.record({
        id: `${b.id}_awning`,
        kind: 'awning',
        anchorType: 'wall',
        boundsMin: [ox + awX - awW * 0.5, 2.94, oz + awZ - awD * 0.5],
        boundsMax: [ox + awX + awW * 0.5, 3.68, oz + awZ + awD * 0.5],
        wallAnchor: wallAnchorSpec,
      });
    }
  }

  // Storefront Signs: exact aspect ratio from SIGN_MANIFEST, wall-anchored 3D frame, zero cropping & zero floating corners.
  if (b.signIndex !== undefined) {
    const entry = signManifest[((b.signIndex % signManifest.length) + signManifest.length) % signManifest.length];
    const useBlade = entry.style === 'blade' && facadeSpan >= 4.2 && lodLevel < 2;
    const streetYaw = faceX ? (dirX > 0 ? Math.PI * 0.5 : -Math.PI * 0.5) : dirZ > 0 ? 0 : Math.PI;

    if (!useBlade) {
      const maxW = Math.max(1.2, Math.min(3.1, facadeSpan * 0.62));
      let signH = 1.04;
      let signW = signH * entry.aspect;
      if (signW > maxW) {
        signW = maxW;
        signH = signW / Math.max(0.5, entry.aspect);
      }
      const sy = Math.min(b.topY - 0.95, hasAwning ? 4.65 : 4.25);
      if (sy - signH * 0.5 > b.baseY + 0.4) {
        fasciaTopY = sy + signH * 0.5 + 0.08;
        const backOff = 0.045;
        const bx = lx + (faceX ? dirX * (b.halfW + backOff) : 0);
        const bz = lz + (faceX ? 0 : dirZ * (b.halfD + backOff));
        const bw = faceX ? 0.09 : signW + 0.16;
        const bd = faceX ? signW + 0.16 : 0.09;
        cb.push(
          'props',
          makeTranslatedBox(bw, signH + 0.12, bd, bx, sy, bz, PROPS_QUAD.steel, 0x1e293b, 0.88, 1.0),
        );
        const px = lx + (faceX ? dirX * (b.halfW + 0.105) : 0);
        const pz = lz + (faceX ? 0 : dirZ * (b.halfD + 0.105));
        cb.push(
          'signage',
          makeWallQuad(px, sy - signH * 0.5, pz, signW, signH, streetYaw, entry.uvRect, 1, 1, 0xffffff, 0.96, 1.0),
        );
        if (tracker && lodLevel === 0) {
          tracker.record({
            id: `${b.id}_sign_fascia`,
            kind: 'sign',
            anchorType: 'wall',
            boundsMin: [ox + bx - bw * 0.5, sy - signH * 0.5 - 0.06, oz + bz - bd * 0.5],
            boundsMax: [ox + bx + bw * 0.5, sy + signH * 0.5 + 0.06, oz + bz + bd * 0.5],
            normal: [normalX, 0, normalZ],
            expectedNormal: [normalX, 0, normalZ],
            wallAnchor: wallAnchorSpec,
          });
        }
      }
    } else {
      const sideSign = b.variant % 2 === 0 ? 1 : -1;
      const pierOffset = Math.max(0.35, Math.min(halfSpan - 1.25, halfSpan * 0.52)) * sideSign;
      const bladeH = 0.96;
      const bladeW = Math.min(1.32, Math.max(0.84, bladeH * entry.aspect));
      const sy = Math.min(b.topY - 1.15, hasAwning ? 4.85 : 4.45);
      const projCenter = 0.24 + bladeW * 0.5;
      const bx = lx + (faceX ? dirX * (b.halfW + projCenter) : pierOffset);
      const bz = lz + (faceX ? pierOffset : dirZ * (b.halfD + projCenter));

      cb.push(
        'props',
        makeTranslatedBox(faceX ? bladeW : 0.08, bladeH, faceX ? 0.08 : bladeW, bx, sy, bz, PROPS_QUAD.slate, 0x1e293b, 0.90, 1.0),
      );
      const faceYawA = faceX ? 0 : Math.PI * 0.5;
      const faceYawB = faceX ? Math.PI : -Math.PI * 0.5;
      const nx = faceX ? 0 : 1;
      const nz = faceX ? 1 : 0;
      const faceDelta = 0.052;
      cb.push(
        'signage',
        makeWallQuad(bx + nx * faceDelta, sy - bladeH * 0.5, bz + nz * faceDelta, bladeW, bladeH, faceYawA, entry.uvRect, 1, 1, 0xffffff, 0.96, 1.0),
        makeWallQuad(bx - nx * faceDelta, sy - bladeH * 0.5, bz - nz * faceDelta, bladeW, bladeH, faceYawB, entry.uvRect, 1, 1, 0xffffff, 0.96, 1.0),
      );
      const armLen = 0.28 + bladeW;
      const armCX = lx + (faceX ? dirX * (b.halfW + armLen * 0.5 - 0.03) : pierOffset);
      const armCZ = lz + (faceX ? pierOffset : dirZ * (b.halfD + armLen * 0.5 - 0.03));
      const plateCX = lx + (faceX ? dirX * (b.halfW + 0.03) : pierOffset);
      const plateCZ = lz + (faceX ? pierOffset : dirZ * (b.halfD + 0.03));
      cb.push(
        'props',
        makeTranslatedBox(faceX ? armLen : 0.07, 0.07, faceX ? 0.07 : armLen, armCX, sy + bladeH * 0.44, armCZ, PROPS_QUAD.slate, 0x1e293b, 0.92, 1.0),
        makeTranslatedBox(faceX ? armLen : 0.07, 0.07, faceX ? 0.07 : armLen, armCX, sy - bladeH * 0.44, armCZ, PROPS_QUAD.slate, 0x1e293b, 0.92, 1.0),
        makeTranslatedBox(faceX ? 0.10 : 0.16, bladeH + 0.16, faceX ? 0.16 : 0.10, plateCX, sy, plateCZ, PROPS_QUAD.slate, 0x1e293b, 0.92, 1.0),
      );
      if (tracker && lodLevel === 0) {
        const minX = ox + Math.min(plateCX - 0.05, bx - (faceX ? bladeW * 0.5 : 0.08));
        const maxX = ox + Math.max(plateCX + 0.05, bx + (faceX ? bladeW * 0.5 : 0.08));
        const minZ = oz + Math.min(plateCZ - 0.05, bz - (faceX ? 0.08 : bladeW * 0.5));
        const maxZ = oz + Math.max(plateCZ + 0.05, bz + (faceX ? 0.08 : bladeW * 0.5));
        tracker.record({
          id: `${b.id}_sign_blade`,
          kind: 'sign',
          anchorType: 'wall',
          boundsMin: [minX, sy - bladeH * 0.5 - 0.08, minZ],
          boundsMax: [maxX, sy + bladeH * 0.5 + 0.08, maxZ],
          wallAnchor: wallAnchorSpec,
        });
      }
    }
  }

  // LOD0 real 3D architectural depth (windows, sills, shutters, doorway frames, balconies, drainpipes, roof vents, fire escapes)
  if (lodLevel === 0) {
    // 1. Stone corner pilasters / quoins on primary facade corners
    const pilSpanLat = Math.max(0.2, halfSpan - 0.14);
    for (const sSign of [-1, 1]) {
      const pPos = pilSpanLat * sSign;
      const px = lx + (faceX ? dirX * (b.halfW + 0.02) : pPos);
      const pz = lz + (faceX ? pPos : dirZ * (b.halfD + 0.02));
      cb.push(
        'stucco',
        makeTranslatedBox(0.24, bodyTopY - b.baseY, 0.24, px, b.baseY + (bodyTopY - b.baseY) * 0.5, pz, STUCCO_QUAD.stuccoQuoin, 0xe2e8f0, 0.80, 1.0),
      );
    }

    // 2. Ground entrance stone step & side door jamb pilasters on wide street storefronts
    if (facadeSpan >= 5.2 && (b.facadeStyle === 'shop' || b.variant % 2 === 0)) {
      const stW = faceX ? 0.48 : 1.78;
      const stD = faceX ? 1.78 : 0.48;
      const stX = lx + (faceX ? dirX * (b.halfW + 0.19) : 0);
      const stZ = lz + (faceX ? 0 : dirZ * (b.halfD + 0.19));
      cb.push(
        'stucco',
        makeTranslatedBox(stW, 0.16, stD, stX, b.baseY + 0.08, stZ, STUCCO_QUAD.stuccoQuoin, 0xd6d3d1, 0.86, 1.0),
      );
      for (const jSign of [-1, 1]) {
        const jLat = jSign * 0.82;
        const jx = lx + (faceX ? dirX * (b.halfW + 0.06) : jLat);
        const jz = lz + (faceX ? jLat : dirZ * (b.halfD + 0.06));
        cb.push(
          'props',
          makeTranslatedBox(faceX ? 0.16 : 0.16, 2.52, faceX ? 0.16 : 0.16, jx, b.baseY + 1.26, jz, PROPS_QUAD.wood, 0x78350f, 0.86, 1.0),
        );
      }
      // Glowing entrance wall sconce lantern next to shop door
      const scLat = 1.15;
      const scX = lx + (faceX ? dirX * (b.halfW + 0.14) : scLat);
      const scZ = lz + (faceX ? scLat : dirZ * (b.halfD + 0.14));
      cb.push(
        'props',
        makeTranslatedBox(0.18, 0.28, 0.18, scX, b.baseY + 2.38, scZ, PROPS_QUAD.stuccoTrim, 0xfef08a, 0.96, 1.0),
      );
      if (tracker) {
        tracker.record({
          id: `${b.id}_entry_step`,
          kind: 'curb',
          anchorType: 'wall',
          boundsMin: [ox + stX - stW * 0.5, b.baseY, oz + stZ - stD * 0.5],
          boundsMax: [ox + stX + stW * 0.5, b.baseY + 0.16, oz + stZ + stD * 0.5],
          wallAnchor: wallAnchorSpec,
        });
      }
    }

    // 3. Fire escape (only on brick >= 7.2m, clear of signs)
    const hasFireEscape = h >= 7.2 && isBrick && b.variant % 3 === 0;
    if (hasFireEscape) {
      if (faceX) {
        addFireEscapeRelief(cb, lx + dirX * b.halfW, lz, dirX, 0, b.baseY, bodyTopY, ox, oz, b, tracker);
      } else {
        addFireEscapeRelief(cb, lx, lz + dirZ * b.halfD, 0, dirZ, b.baseY, bodyTopY, ox, oz, b, tracker);
      }
    }

    // 4. Story-divider stone belt course cleanly ABOVE heroBandH
    if (h >= 8.2 && upperBandH > 0.25) {
      cb.push(
        'stucco',
        makeTiledBox(w + 0.18, 0.20, d + 0.18, lx, b.baseY + heroBandH, lz, STUCCO_QUAD.stuccoQuoin, 4.0, 0.5, 0xf1f5f9, 0.90, 1.0),
      );
    }

    // 5. Protruding 3D Upper-Story Window Sills, Sky-Glazed Panes, Frames, Lintels & Shutters
    const winStartY = Math.max(b.baseY + heroBandH + 0.60, fasciaTopY + 0.38);
    const winCols = facadeSpan >= 9.0 ? 3 : facadeSpan >= 5.2 ? 2 : 0;
    const hasBalcony = !hasFireEscape && b.stories >= 3 && facadeSpan >= 6.4 && b.variant % 2 === 0 && winStartY + 1.2 < bodyTopY - 0.6;
    if (!hasFireEscape && winCols > 0 && winStartY + 1.45 < bodyTopY - 0.55) {
      const colSpacing = Math.min(3.1, (facadeSpan - 1.8) / Math.max(1, winCols));
      const floorStepY = 3.2;
      for (let wy = winStartY + 0.68; wy + 0.85 < bodyTopY - 0.45; wy += floorStepY) {
        for (let ci = 0; ci < winCols; ci++) {
          const lat = (ci - (winCols - 1) * 0.5) * colSpacing;
          const fx = lx + (faceX ? dirX * (b.halfW + 0.03) : lat);
          const fz = lz + (faceX ? lat : dirZ * (b.halfD + 0.03));
          // Outer cream/timber window frame + sky-tinted reflective glass pane + center crossbar
          cb.push(
            'props',
            makeTranslatedBox(faceX ? 0.08 : 0.96, 1.22, faceX ? 0.96 : 0.08, fx, wy, fz, PROPS_QUAD.wood, 0x78350f, 0.86, 1.0),
          );
          const gx = lx + (faceX ? dirX * (b.halfW + 0.055) : lat);
          const gz = lz + (faceX ? lat : dirZ * (b.halfD + 0.055));
          cb.push(
            'props',
            makeTranslatedBox(faceX ? 0.05 : 0.78, 1.04, faceX ? 0.78 : 0.05, gx, wy, gz, PROPS_QUAD.puddleDecal, 0x7da2c8, 0.90, 1.0),
            makeTranslatedBox(faceX ? 0.07 : 0.80, 0.06, faceX ? 0.80 : 0.07, gx, wy + 0.05, gz, PROPS_QUAD.wood, 0x92400e, 0.88, 1.0),
          );
          const sx = lx + (faceX ? dirX * (b.halfW + 0.075) : lat);
          const sz = lz + (faceX ? lat : dirZ * (b.halfD + 0.075));
          cb.push(
            'stucco',
            makeTranslatedBox(faceX ? 0.19 : 1.12, 0.12, faceX ? 1.12 : 0.19, sx, wy - 0.65, sz, STUCCO_QUAD.stuccoQuoin, 0xf1f5f9, 0.88, 1.0),
            makeTranslatedBox(faceX ? 0.17 : 1.12, 0.12, faceX ? 1.12 : 0.17, sx, wy + 0.65, sz, STUCCO_QUAD.stuccoQuoin, 0xf1f5f9, 0.90, 1.0),
          );
          // Hinged wooden shutters on stucco buildings
          if (!isBrick && ci === 0) {
            for (const shSign of [-1, 1]) {
              const shLat = lat + shSign * 0.60;
              const shX = lx + (faceX ? dirX * (b.halfW + 0.04) : shLat);
              const shZ = lz + (faceX ? shLat : dirZ * (b.halfD + 0.04));
              cb.push(
                'props',
                makeTranslatedBox(faceX ? 0.08 : 0.22, 1.14, faceX ? 0.22 : 0.08, shX, wy, shZ, PROPS_QUAD.awningGreen, 0x15803d, 0.86, 1.0),
              );
            }
          }
          if (tracker && ci === 0 && wy < winStartY + 1.5) {
            tracker.record({
              id: `${b.id}_win_sill`,
              kind: 'window_trim',
              anchorType: 'wall',
              boundsMin: [ox + sx - (faceX ? 0.095 : 0.56), wy - 0.71, oz + sz - (faceX ? 0.56 : 0.095)],
              boundsMax: [ox + sx + (faceX ? 0.095 : 0.56), wy + 0.71, oz + sz + (faceX ? 0.56 : 0.095)],
              wallAnchor: wallAnchorSpec,
            });
          }
          // Window Flower Boxes (attached onto masonry wall directly atop stone sill, never overlapping ci=0 win_sill bounds)
          if (ci > 0 && (b.variant + ci) % 2 === 0) {
            const fbW = faceX ? 0.22 : 0.86;
            const fbD = faceX ? 0.86 : 0.22;
            const fbX = lx + (faceX ? dirX * (b.halfW + 0.09) : lat);
            const fbZ = lz + (faceX ? lat : dirZ * (b.halfD + 0.09));
            const fbY = wy - 0.50;
            cb.push(
              'props',
              makeTranslatedBox(fbW, 0.16, fbD, fbX, fbY, fbZ, PROPS_QUAD.woodAlt, 0xb45309, 0.84, 1.0),
            );
            const bushCol = 0x4d8a3f;
            const bloomCol = (b.variant + ci) % 3 === 0 ? 0xfbbf24 : 0xf472b6;
            for (const bi of [-0.24, 0, 0.24]) {
              const bx = fbX + (faceX ? dirX * 0.02 : bi);
              const bz = fbZ + (faceX ? bi : dirZ * 0.02);
              cb.push(
                'foliage',
                finalizeSubGeo(
                  new THREE.IcosahedronGeometry(0.11, 0).translate(bx, fbY + 0.13, bz),
                  GROUND_QUAD.grass,
                  bushCol,
                  0.82,
                  1.0,
                  fbY + 0.02,
                  0.22,
                ),
                finalizeSubGeo(
                  new THREE.IcosahedronGeometry(0.055, 0).translate(bx, fbY + 0.21, bz),
                  GROUND_QUAD.grass,
                  bloomCol,
                  0.90,
                  1.04,
                  fbY + 0.15,
                  0.12,
                ),
              );
            }
            if (tracker && wy < winStartY + 1.5 && ci === 1) {
              tracker.record({
                id: `${b.id}_win_flower_box`,
                kind: 'flower_box',
                anchorType: 'wall',
                boundsMin: [ox + fbX - fbW * 0.5, fbY - 0.08, oz + fbZ - fbD * 0.5],
                boundsMax: [ox + fbX + fbW * 0.5, fbY + 0.24, oz + fbZ + fbD * 0.5],
                wallAnchor: wallAnchorSpec,
              });
            }
          }
        }
      }
    }

    // 5b. Anchored 3D French Balconies w/ stone corbels & forged-iron guardrails (placed in own vertical band clear of windows)
    if (hasBalcony) {
      const balY = b.baseY + heroBandH + 0.18;
      const balSpan = Math.min(2.1, facadeSpan * 0.32);
      const balProj = 0.72;
      const balW = faceX ? balProj : balSpan;
      const balD = faceX ? balSpan : balProj;
      const balX = lx + (faceX ? dirX * (b.halfW + balProj * 0.5 - 0.06) : 0);
      const balZ = lz + (faceX ? 0 : dirZ * (b.halfD + balProj * 0.5 - 0.06));
      if (balY - 0.22 > fasciaTopY + 0.12) {
        cb.push(
          'stucco',
          makeTranslatedBox(balW, 0.14, balD, balX, balY, balZ, STUCCO_QUAD.stuccoQuoin, 0xf1f5f9, 0.86, 1.0),
        );
        for (const cSign of [-1, 1]) {
          const cLat = cSign * (balSpan * 0.36);
          const cx = lx + (faceX ? dirX * (b.halfW + 0.24) : cLat);
          const cz = lz + (faceX ? cLat : dirZ * (b.halfD + 0.24));
          cb.push(
            'stucco',
            makeTranslatedBox(faceX ? 0.52 : 0.18, 0.22, faceX ? 0.18 : 0.52, cx, balY - 0.18, cz, STUCCO_QUAD.stuccoQuoin, 0xcbd5e1, 0.84, 1.0),
          );
        }
        const outerOff = b.halfW + balProj - 0.10;
        const outerOffZ = b.halfD + balProj - 0.10;
        cb.push(
          'props',
          makeTranslatedBox(
            faceX ? 0.08 : balSpan,
            0.08,
            faceX ? balSpan : 0.08,
            lx + (faceX ? dirX * outerOff : 0),
            balY + 0.82,
            lz + (faceX ? 0 : dirZ * outerOffZ),
            PROPS_QUAD.steel,
            0x334155,
            0.86,
            1.0,
          ),
        );
        for (const pSign of [-1, 0, 1]) {
          const pLat = pSign * (balSpan * 0.46);
          const px = lx + (faceX ? dirX * outerOff : pLat);
          const pz = lz + (faceX ? pLat : dirZ * outerOffZ);
          cb.push(
            'props',
            makeTranslatedBox(0.07, 0.78, 0.07, px, balY + 0.43, pz, PROPS_QUAD.steel, 0x334155, 0.84, 1.0),
          );
        }
        if (tracker) {
          tracker.record({
            id: `${b.id}_balcony`,
            kind: 'balcony',
            anchorType: 'wall',
            boundsMin: [ox + balX - balW * 0.5, balY - 0.29, oz + balZ - balD * 0.5],
            boundsMax: [ox + balX + balW * 0.5, balY + 0.86, oz + balZ + balD * 0.5],
            wallAnchor: wallAnchorSpec,
          });
        }
      }
    }

    // 6. Wall-mounted vertical downspout pipe anchored cleanly along outer pier
    if (facadeSpan >= 4.5) {
      const pipeLat = (halfSpan - 0.42) * (b.variant % 2 === 0 ? -1 : 1);
      const px = lx + (faceX ? dirX * (b.halfW + 0.05) : pipeLat);
      const pz = lz + (faceX ? pipeLat : dirZ * (b.halfD + 0.05));
      const pipeH = Math.max(2.0, bodyTopY - b.baseY - 0.2);
      cb.push(
        'props',
        makeTranslatedBox(0.11, pipeH, 0.11, px, b.baseY + pipeH * 0.5, pz, PROPS_QUAD.steel, 0x475569, 0.84, 1.0),
      );
      if (tracker) {
        tracker.record({
          id: `${b.id}_drain_pipe`,
          kind: 'pipe',
          anchorType: 'wall',
          boundsMin: [ox + px - 0.055, b.baseY, oz + pz - 0.055],
          boundsMax: [ox + px + 0.055, b.baseY + pipeH, oz + pz + 0.055],
          wallAnchor: wallAnchorSpec,
        });
      }
    }

    // 7. Wall-mounted AC unit accent (mounted just below story-divider belt course, clear of upper windows/shutters)
    if (h >= 8.4 && b.variant % 2 === 1 && !hasBalcony && b.baseY + heroBandH - 0.55 > fasciaTopY + 0.25) {
      const acLat = -Math.min(2.0, halfSpan * 0.42);
      const acX = lx + (faceX ? dirX * (b.halfW + 0.20) : acLat);
      const acZ = lz + (faceX ? acLat : dirZ * (b.halfD + 0.20));
      const acY = b.baseY + heroBandH - 0.36;
      cb.push(
        'props',
        makeTranslatedBox(0.54, 0.42, 0.48, acX, acY, acZ, PROPS_QUAD.stuccoTrim, 0xe2e8f0, 0.90, 1.0),
      );
      if (tracker) {
        tracker.record({
          id: `${b.id}_ac_wall`,
          kind: 'ac_unit',
          anchorType: 'wall',
          boundsMin: [ox + acX - 0.27, acY - 0.21, oz + acZ - 0.24],
          boundsMax: [ox + acX + 0.27, acY + 0.21, oz + acZ + 0.24],
          wallAnchor: wallAnchorSpec,
        });
      }
    }

    // 8. Vending machine tucked tight against shopfront wall on select inner buildings
    if (b.facadeStyle === 'shop' && b.variant % 4 === 1) {
      const vmLat = Math.min(halfSpan - 0.75, halfSpan * 0.56);
      const vmW = faceX ? 0.58 : 0.95;
      const vmD = faceX ? 0.95 : 0.58;
      const vmX = lx + (faceX ? dirX * (b.halfW + 0.26) : vmLat);
      const vmZ = lz + (faceX ? vmLat : dirZ * (b.halfD + 0.26));
      cb.push(
        'props',
        makeTranslatedBox(vmW, 1.85, vmD, vmX, b.baseY + 0.925, vmZ, PROPS_QUAD.vending, 0xffffff, 0.88, 1.0),
      );
      if (tracker) {
        tracker.record({
          id: `${b.id}_vending`,
          kind: 'prop',
          anchorType: 'wall',
          boundsMin: [ox + vmX - vmW * 0.5, b.baseY, oz + vmZ - vmD * 0.5],
          boundsMax: [ox + vmX + vmW * 0.5, b.baseY + 1.85, oz + vmZ + vmD * 0.5],
          wallAnchor: wallAnchorSpec,
        });
      }
    }

    // 8b. Balcony Rail Flower Planter + Corner-Flank Climbing Wall Ivy (grounded greenery)
    if (hasBalcony && Math.min(2.1, facadeSpan * 0.32) >= 1.6) {
      const balY = b.baseY + heroBandH + 0.18;
      if (balY - 0.22 > fasciaTopY + 0.12) {
        const bfW = faceX ? 0.22 : 0.92;
        const bfD = faceX ? 0.92 : 0.22;
        const bfX = lx + (faceX ? dirX * (b.halfW + 0.09) : 0);
        const bfZ = lz + (faceX ? 0 : dirZ * (b.halfD + 0.09));
        const bfY = balY + 0.20;
        cb.push(
          'props',
          makeTranslatedBox(bfW, 0.16, bfD, bfX, bfY, bfZ, PROPS_QUAD.woodAlt, 0xb45309, 0.84, 1.0),
        );
        for (const bi of [-0.26, 0, 0.26]) {
          const bfx = bfX + (faceX ? dirX * 0.02 : bi);
          const bfz = bfZ + (faceX ? bi : dirZ * 0.02);
          cb.push(
            'foliage',
            finalizeSubGeo(
              new THREE.IcosahedronGeometry(0.11, 0).translate(bfx, bfY + 0.13, bfz),
              GROUND_QUAD.grass,
              0x589454,
              0.82,
              1.0,
              bfY + 0.02,
              0.22,
            ),
            finalizeSubGeo(
              new THREE.IcosahedronGeometry(0.055, 0).translate(bfx, bfY + 0.22, bfz),
              GROUND_QUAD.grass,
              b.variant % 4 === 0 ? 0xfda4af : 0xfef08a,
              0.92,
              1.04,
              bfY + 0.16,
              0.11,
            ),
          );
        }
      }
    }

    const flankFaceX = !faceX;
    const flankSpan = flankFaceX ? d : w;
    if (b.variant % 2 === 0 && h >= 6.8 && flankSpan >= 4.4) {
      const fNormX = flankFaceX ? dirX : 0;
      const fNormZ = flankFaceX ? 0 : dirZ;
      const fWallX = lx + (flankFaceX ? dirX * b.halfW : 0);
      const fWallZ = lz + (flankFaceX ? 0 : dirZ * b.halfD);
      const ivyLat = (flankSpan * 0.5 - 1.35) * (flankFaceX ? dirZ : dirX);
      const planterX = fWallX + fNormX * 0.11 + (flankFaceX ? 0 : ivyLat);
      const planterZ = fWallZ + fNormZ * 0.11 + (flankFaceX ? ivyLat : 0);
      const pW = flankFaceX ? 0.28 : 1.15;
      const pD = flankFaceX ? 1.15 : 0.28;
      cb.push(
        'props',
        makeTranslatedBox(pW, 0.30, pD, planterX, b.baseY + 0.15, planterZ, PROPS_QUAD.woodAlt, 0x92400e, 0.82, 1.0),
      );
      const climbTop = Math.min(b.baseY + 5.3, bodyTopY - 0.85);
      let ivyMinX = planterX - pW * 0.5;
      let ivyMaxX = planterX + pW * 0.5;
      let ivyMinZ = planterZ - pD * 0.5;
      let ivyMaxZ = planterZ + pD * 0.5;
      // Organic curving woody vine stem anchored into planter soil + overlapping rounded leaf puffs
      let stepIdx = 0;
      for (let iy = b.baseY + 0.42; iy <= climbTop; iy += 0.52) {
        const tClimb = (iy - (b.baseY + 0.42)) / Math.max(0.5, climbTop - (b.baseY + 0.42));
        const sway = Math.sin(stepIdx * 0.95 + b.variant) * 0.24;
        const leafLat = ivyLat + sway;
        const px = fWallX + fNormX * 0.055 + (flankFaceX ? 0 : leafLat);
        const pz = fWallZ + fNormZ * 0.055 + (flankFaceX ? leafLat : 0);
        // Short woody stem segment running behind leaves up from planter
        cb.push(
          'props',
          makeTranslatedBox(0.06, 0.58, 0.06, fWallX + fNormX * 0.025 + (flankFaceX ? 0 : leafLat), iy, fWallZ + fNormZ * 0.025 + (flankFaceX ? leafLat : 0), PROPS_QUAD.woodAlt, 0x6b4226, 0.80, 0.95),
        );
        const rBase = (0.30 - tClimb * 0.11) * (stepIdx % 2 === 0 ? 1.08 : 0.92);
        const leafCluster = new THREE.IcosahedronGeometry(rBase, 0);
        if (flankFaceX) {
          leafCluster.scale(0.32, 0.92, 1.32);
        } else {
          leafCluster.scale(1.32, 0.92, 0.32);
        }
        leafCluster.translate(px, iy, pz);
        const leafTint = stepIdx % 3 === 0 ? 0x528f44 : stepIdx % 3 === 1 ? 0x68a352 : 0x437c39;
        cb.push(
          'foliage',
          finalizeSubGeo(leafCluster, GROUND_QUAD.grass, leafTint, 0.82, 1.02, iy - rBase, rBase * 2),
        );
        // Side sprig leaf cluster for lush natural silhouette
        if (stepIdx % 2 === 1 && tClimb < 0.88) {
          const sSign = stepIdx % 4 === 1 ? 1 : -1;
          const sOff = leafLat + sSign * (0.28 + (1 - tClimb) * 0.12);
          const sx = fWallX + fNormX * 0.06 + (flankFaceX ? 0 : sOff);
          const sz = fWallZ + fNormZ * 0.06 + (flankFaceX ? sOff : 0);
          const sprig = new THREE.IcosahedronGeometry(rBase * 0.78, 0);
          if (flankFaceX) sprig.scale(0.30, 0.88, 1.2);
          else sprig.scale(1.2, 0.88, 0.30);
          sprig.translate(sx, iy + 0.08, sz);
          cb.push(
            'foliage',
            finalizeSubGeo(sprig, GROUND_QUAD.grass, 0x76b05e, 0.84, 1.04, iy - rBase, rBase * 2),
          );
          ivyMinX = Math.min(ivyMinX, sx - rBase);
          ivyMaxX = Math.max(ivyMaxX, sx + rBase);
          ivyMinZ = Math.min(ivyMinZ, sz - rBase);
          ivyMaxZ = Math.max(ivyMaxZ, sz + rBase);
        }
        ivyMinX = Math.min(ivyMinX, px - rBase);
        ivyMaxX = Math.max(ivyMaxX, px + rBase);
        ivyMinZ = Math.min(ivyMinZ, pz - rBase);
        ivyMaxZ = Math.max(ivyMaxZ, pz + rBase);
        stepIdx++;
      }
      if (tracker) {
        tracker.record({
          id: `${b.id}_wall_ivy`,
          kind: 'ivy',
          anchorType: 'wall',
          boundsMin: [ox + ivyMinX, b.baseY, oz + ivyMinZ],
          boundsMax: [ox + ivyMaxX, climbTop + 0.42, oz + ivyMaxZ],
          wallAnchor: {
            buildingId: b.id,
            wallCenter: [ox + fWallX, (b.baseY + b.topY) * 0.5, oz + fWallZ],
            normal: [fNormX, 0, fNormZ],
            maxLateralSpan: flankSpan,
            baseY: b.baseY,
            topY: b.topY,
          },
        });
      }
    }

    // 9. Rooftop mechanical units / brick chimneys on non-walkable roofs
    if (!b.walkableRoof) {
      if (b.variant % 2 === 0) {
        const chX = lx - w * 0.22;
        const chZ = lz + d * 0.18;
        cb.push(
          'brick',
          makeTranslatedBox(0.72, 1.35, 0.72, chX, b.topY + 0.68, chZ, BRICK_QUAD.brickTile, 0xd6b4a1, 0.84, 1.0),
          makeTranslatedBox(0.84, 0.14, 0.84, chX, b.topY + 1.38, chZ, STUCCO_QUAD.stuccoQuoin, 0xe2e8f0, 0.90, 1.0),
        );
      }
      if (b.variant % 3 === 1) {
        cb.push(
          'props',
          makeTranslatedBox(1.1, 0.85, 0.9, lx + w * 0.18, b.topY + 0.44, lz - d * 0.16, PROPS_QUAD.steel, 0x94a3b8),
        );
      }
    }
  }
}

function addCatwalkToChunk(cw: CatwalkSpec, ox: number, oz: number, cb: ChunkBuilder): void {
  const lx = cw.x - ox;
  const lz = cw.z - oz;
  const w = cw.halfW * 2;
  const d = cw.halfD * 2;
  const isPed = cw.style === 'pedestrian_bridge' || cw.style === 'pedestrian_landing';
  const deckQuad = isPed ? PROPS_QUAD.steel : PROPS_QUAD.wood;
  const deckTint = isPed ? 0xe2e8f0 : 0xfef3c7;

  // Subdivided plank/steel deck with bright bottomShade >= 0.86 (no pitch black underside!)
  cb.push(
    'props',
    makeTiledBox(w, cw.thickness, d, lx, cw.y - cw.thickness * 0.5, lz, deckQuad, 2.2, 1.2, deckTint, 0.86, 1.0),
  );

  // Twin side structural I-beams + transverse floor cross-joists + diagonal truss members on spans!
  const beamColor = 0x64748b;
  const braceColor = 0x475569;
  const underY = cw.y - cw.thickness - 0.16;
  if (cw.axis === 'x') {
    for (const szSign of [-1, 1]) {
      const bz = lz + szSign * (cw.halfD - 0.14);
      cb.push(
        'props',
        makeTiledBox(w, 0.24, 0.16, lx, underY, bz, PROPS_QUAD.steel, 2.4, 0.5, beamColor, 0.84, 1.0),
      );
    }
    const joistCount = Math.max(2, Math.floor(w / 2.6));
    for (let ji = 0; ji <= joistCount; ji++) {
      const jx = lx - cw.halfW + (w * ji) / joistCount;
      cb.push(
        'props',
        makeTranslatedBox(0.14, 0.18, Math.max(0.4, d - 0.24), jx, underY + 0.02, lz, PROPS_QUAD.steel, braceColor, 0.84, 1.0),
      );
      if (isPed && ji < joistCount) {
        const bayW = w / joistCount;
        const midX = jx + bayW * 0.5;
        const diagAngle = Math.min(0.10, Math.atan2(0.14, Math.max(1.0, bayW * 0.85)));
        for (const szSign of [-1, 1]) {
          const bz = lz + szSign * (cw.halfD - 0.14);
          cb.push(
            'props',
            makeRotatedBox(bayW * 0.82, 0.06, 0.06, midX, underY, bz, 0, 0, diagAngle, PROPS_QUAD.steel, braceColor, 0.84, 1.0),
          );
        }
      }
    }
  } else {
    for (const sxSign of [-1, 1]) {
      const bx = lx + sxSign * (cw.halfW - 0.14);
      cb.push(
        'props',
        makeTiledBox(0.16, 0.24, d, bx, underY, lz, PROPS_QUAD.steel, 2.4, 0.5, beamColor, 0.84, 1.0),
      );
    }
    const joistCount = Math.max(2, Math.floor(d / 2.6));
    for (let ji = 0; ji <= joistCount; ji++) {
      const jz = lz - cw.halfD + (d * ji) / joistCount;
      cb.push(
        'props',
        makeTranslatedBox(Math.max(0.4, w - 0.24), 0.18, 0.14, lx, underY + 0.02, jz, PROPS_QUAD.steel, braceColor, 0.84, 1.0),
      );
      if (isPed && ji < joistCount) {
        const bayD = d / joistCount;
        const midZ = jz + bayD * 0.5;
        const diagAngle = Math.min(0.10, Math.atan2(0.14, Math.max(1.0, bayD * 0.85)));
        for (const sxSign of [-1, 1]) {
          const bx = lx + sxSign * (cw.halfW - 0.14);
          cb.push(
            'props',
            makeRotatedBox(0.06, 0.06, bayD * 0.82, bx, underY, midZ, diagAngle, 0, 0, PROPS_QUAD.steel, braceColor, 0.84, 1.0),
          );
        }
      }
    }
  }

  // Visible guardrails strictly on closed sides matching collision rail proxies 1:1
  const railH = cw.railHeight;
  const open = new Set(cw.openSides ?? []);
  const closedSides: Array<'n' | 's' | 'e' | 'w'> =
    cw.style === 'pedestrian_landing'
      ? (['n', 's', 'e', 'w'] as const).filter((s) => !open.has(s))
      : cw.axis === 'x'
        ? (['n', 's'] as const).filter((s) => !open.has(s))
        : (['w', 'e'] as const).filter((s) => !open.has(s));

  for (const side of closedSides) {
    if (side === 'n' || side === 's') {
      const rz = side === 'n' ? lz - cw.halfD + 0.08 : lz + cw.halfD - 0.08;
      cb.push(
        'props',
        makeTiledBox(w, 0.12, 0.14, lx, cw.y + railH - 0.06, rz, PROPS_QUAD.steel, 2.4, 0.5, 0x64748b, 0.84, 1.0),
      );
      if (isPed) {
        cb.push(
          'props',
          makeTiledBox(w, 0.08, 0.08, lx, cw.y + railH * 0.5, rz, PROPS_QUAD.steel, 2.4, 0.5, 0x475569, 0.84, 1.0),
        );
      }
      const posts = Math.max(2, Math.round(w / 2.2));
      for (let i = 0; i <= posts; i++) {
        const px = lx - cw.halfW + (w * i) / posts;
        cb.push(
          'props',
          makeTranslatedBox(0.12, railH, 0.12, px, cw.y + railH * 0.5, rz, PROPS_QUAD.steel, 0x94a3b8, 0.86, 1.0),
        );
      }
    } else {
      const rx = side === 'w' ? lx - cw.halfW + 0.08 : lx + cw.halfW - 0.08;
      cb.push(
        'props',
        makeTiledBox(0.14, 0.12, d, rx, cw.y + railH - 0.06, lz, PROPS_QUAD.steel, 2.4, 0.5, 0x64748b, 0.84, 1.0),
      );
      if (isPed) {
        cb.push(
          'props',
          makeTiledBox(0.08, 0.08, d, rx, cw.y + railH * 0.5, lz, PROPS_QUAD.steel, 2.4, 0.5, 0x475569, 0.84, 1.0),
        );
      }
      const posts = Math.max(2, Math.round(d / 2.2));
      for (let i = 0; i <= posts; i++) {
        const pz = lz - cw.halfD + (d * i) / posts;
        cb.push(
          'props',
          makeTranslatedBox(0.12, railH, 0.12, rx, cw.y + railH * 0.5, pz, PROPS_QUAD.steel, 0x94a3b8, 0.86, 1.0),
        );
      }
    }
  }

  // Structural corner piers under elevated pedestrian landings so bridges never float
  if (cw.style === 'pedestrian_landing') {
    const colH = Math.max(0.5, cw.y - cw.thickness);
    for (const sxSign of [-1, 1]) {
      for (const szSign of [-1, 1]) {
        cb.push(
          'props',
          makeTranslatedBox(
            0.26,
            colH,
            0.26,
            lx + sxSign * (cw.halfW - 0.18),
            colH * 0.5,
            lz + szSign * (cw.halfD - 0.18),
            PROPS_QUAD.steel,
            0x475569,
            0.84,
            1.0,
          ),
        );
      }
    }
  }
}

function addRampToChunk(r: RampVolume, ox: number, oz: number, cb: ChunkBuilder): void {
  const lx = r.x - ox;
  const lz = r.z - oz;
  const run = r.axis === 'x' ? r.halfW * 2 : r.halfD * 2;
  const width = r.axis === 'x' ? r.halfD * 2 : r.halfW * 2;
  const rise = r.highY - r.lowY;
  const len = Math.hypot(run, rise);
  const angle = Math.atan2(rise, run);
  const midY = (r.lowY + r.highY) * 0.5;

  // Side steel stringer beams under staircase (bright underside shade >= 0.84 -> zero dark streaks)
  const strLen = len;
  for (const sSign of [-1, 1]) {
    const off = sSign * Math.max(0.2, width * 0.5 - 0.10);
    const sx = r.axis === 'x' ? lx : lx + off;
    const sz = r.axis === 'z' ? lz : lz + off;
    cb.push(
      'props',
      makeRotatedBox(
        r.axis === 'x' ? strLen : 0.14,
        0.28,
        r.axis === 'z' ? strLen : 0.14,
        sx,
        midY - 0.18,
        sz,
        r.axis === 'z' ? -r.dir * angle : 0,
        0,
        r.axis === 'x' ? r.dir * angle : 0,
        PROPS_QUAD.steel,
        0x64748b,
        0.84,
        1.0,
        r.axis === 'x' ? 4 : 1,
        r.axis === 'z' ? 4 : 1,
      ),
      // Sloped side safety handrail above stringer
      makeRotatedBox(
        r.axis === 'x' ? strLen : 0.08,
        0.08,
        r.axis === 'z' ? strLen : 0.08,
        sx,
        midY + 0.88,
        sz,
        r.axis === 'z' ? -r.dir * angle : 0,
        0,
        r.axis === 'x' ? r.dir * angle : 0,
        PROPS_QUAD.steel,
        0x94a3b8,
        0.88,
        1.0,
      ),
    );
  }

  // Real 3D stepped horizontal stair treads + handrail stanchion posts
  const stepCount = Math.min(18, Math.max(8, Math.round(rise / 0.40)));
  const treadWidth = Math.max(0.4, width - 0.20);
  const treadRun = run / stepCount + 0.08;
  const treadH = rise / stepCount;
  for (let si = 0; si < stepCount; si++) {
    const tCenter = (si + 0.5) / stepCount - 0.5;
    const coordOff = r.dir * tCenter * run;
    const tx = r.axis === 'x' ? lx + coordOff : lx;
    const tz = r.axis === 'z' ? lz + coordOff : lz;
    const topY = r.lowY + ((si + 1) / stepCount) * rise;
    cb.push(
      'props',
      makeTranslatedBox(
        r.axis === 'x' ? treadRun : treadWidth,
        Math.min(0.20, treadH * 0.65),
        r.axis === 'z' ? treadRun : treadWidth,
        tx,
        topY - 0.09,
        tz,
        PROPS_QUAD.steel,
        0xdbe4ef,
        0.86,
        1.0,
      ),
    );
    if (si % 3 === 0 || si === stepCount - 1) {
      for (const sSign of [-1, 1]) {
        const off = sSign * Math.max(0.2, width * 0.5 - 0.10);
        const px = r.axis === 'x' ? tx : lx + off;
        const pz = r.axis === 'z' ? tz : lz + off;
        cb.push(
          'props',
          makeTranslatedBox(0.09, 0.90, 0.09, px, topY + 0.42, pz, PROPS_QUAD.steel, 0x94a3b8, 0.86, 1.0),
        );
      }
    }
  }

  // Support posts at 3-4m intervals under open underside (1:1 with collision proxies) + cross-beams
  const posts = getRampSupportPosts(r);
  const postedStations = new Set<string>();
  for (const post of posts) {
    const postH = Math.max(0.4, post.topY - post.baseY);
    const px = post.x - ox;
    const pz = post.z - oz;
    cb.push(
      'props',
      makeTranslatedBox(
        post.halfW * 2,
        postH,
        post.halfD * 2,
        px,
        post.baseY + postH * 0.5,
        pz,
        PROPS_QUAD.steel,
        0x64748b,
        0.84,
        1.0,
      ),
    );
    const stationKey = post.id.replace(/_[lr]$/, '');
    if (!postedStations.has(stationKey)) {
      postedStations.add(stationKey);
      const beamY = post.topY - 0.14;
      cb.push(
        'props',
        makeTranslatedBox(
          r.axis === 'x' ? 0.22 : Math.max(0.4, width - 0.24),
          0.18,
          r.axis === 'z' ? 0.22 : Math.max(0.4, width - 0.24),
          r.axis === 'x' ? px : lx,
          beamY,
          r.axis === 'z' ? pz : lz,
          PROPS_QUAD.steel,
          0x475569,
          0.84,
          1.0,
        ),
      );
    }
  }

  // Solid low-clearance skirt fill where clearance under the slab is < 1.0m (stepped slices tucked strictly under treads)
  const skirtEndT = getRampSkirtEndT(r);
  if (skirtEndT > 0.02) {
    const skirtLen = run * skirtEndT;
    const slabVertThick = getRampSlabVertThick(r);
    const sliceCount = 4;
    const sliceLen = skirtLen / sliceCount;
    for (let si = 0; si < sliceCount; si++) {
      const tLow = skirtEndT * (si / sliceCount);
      const tMid = skirtEndT * ((si + 0.5) / sliceCount);
      const topAtSlice = Math.max(r.lowY + 0.08, r.lowY + rise * tLow - 0.04);
      const sliceH = Math.max(0.08, Math.min(rise * skirtEndT - slabVertThick + 0.08, topAtSlice - r.lowY));
      const uMid = run * tMid;
      const offset = -r.dir * run * 0.5 + r.dir * uMid;
      const sx = r.axis === 'x' ? lx + offset : lx;
      const sz = r.axis === 'z' ? lz + offset : lz;
      cb.push(
        'props',
        makeTranslatedBox(
          r.axis === 'x' ? sliceLen + 0.02 : Math.max(0.4, width - 0.14),
          sliceH,
          r.axis === 'z' ? sliceLen + 0.02 : Math.max(0.4, width - 0.14),
          sx,
          r.lowY + sliceH * 0.5,
          sz,
          PROPS_QUAD.steel,
          0x64748b,
          0.82,
          1.0,
        ),
      );
    }
  }
}

export function buildCityArena(
  scene: THREE.Scene,
  assets: WorldTexturesAssets,
  maxAniso: number,
): CityArenaController {
  const root = new THREE.Group();
  root.name = 'city_arena_root';

  const cappedAniso = Math.min(2, maxAniso);
  const heroATex = getThreeTexture(assets.heroFacadeAtlasAUrl, false, cappedAniso);
  const heroBTex = getThreeTexture(assets.heroFacadeAtlasBUrl, false, cappedAniso);
  const brickTex = getThreeTexture(assets.brickAtlasUrl, false, cappedAniso);
  const stuccoTex = getThreeTexture(assets.stuccoAtlasUrl, false, cappedAniso);
  const propsTex = getThreeTexture(assets.propsAtlasUrl, false, cappedAniso);
  const groundTex = getThreeTexture(assets.groundAtlasUrl, false, cappedAniso);
  const signageTex = getThreeTexture(assets.signageAtlasUrl, false, cappedAniso);
  const skyTex = getThreeTexture(assets.skyEquirectUrl, false, cappedAniso, false);
  skyTex.generateMipmaps = false;
  skyTex.minFilter = THREE.LinearFilter;

  const heroAMat = createMangaToonMaterial({ map: heroATex, vertexColors: true, halftoneStrength: 0.03, colorGrade: false });
  const heroBMat = createMangaToonMaterial({ map: heroBTex, vertexColors: true, halftoneStrength: 0.03, colorGrade: false });
  const brickMat = createMangaToonMaterial({ map: brickTex, vertexColors: true, halftoneStrength: 0.03, colorGrade: false });
  const stuccoMat = createMangaToonMaterial({ map: stuccoTex, vertexColors: true, halftoneStrength: 0.03, colorGrade: false });
  const propsMat = createMangaToonMaterial({ map: propsTex, vertexColors: true, halftoneStrength: 0.04, colorGrade: false });
  const groundMat = createMangaToonMaterial({ map: groundTex, vertexColors: true, halftoneStrength: 0.02, colorGrade: false });
  const decalMat = createMangaToonMaterial({
    map: propsTex,
    vertexColors: true,
    halftoneStrength: 0.02,
    colorGrade: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const signageMat = createMangaToonMaterial({
    map: signageTex,
    vertexColors: true,
    emissive: 0xfff3d6,
    emissiveMap: signageTex,
    emissiveIntensity: 0.28,
    halftoneStrength: 0,
    colorGrade: false,
    alphaTest: 0.42,
  });
  const skySphereMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    color: 0xe8f1f8,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const mats: Record<MaterialBucketKey, THREE.Material> = {
    heroA: heroAMat,
    heroB: heroBMat,
    brick: brickMat,
    stucco: stuccoMat,
    props: propsMat,
    signage: signageMat,
    foliage: groundMat,
  };

  // --- 1. Ground, Curved Ring Road, Raised Curbs, Sidewalks, Plaza Cobbles, Decals ---
  const groundGeos: THREE.BufferGeometry[] = [];
  // Base 164x164 surface subdivided into 16x16 grid (~10.25m quads <= 20m limit)
  groundGeos.push(makeTiledPlane(164, 164, 0, 0, 0, 16, 16, GROUND_QUAD.sidewalk, 0xdbe2ea));

  // Cardinal, diagonal & outer-loop streets strictly separated by height (zero coplanar intersection tearing!)
  for (const road of LAYOUT.roads) {
    const segLen = Math.max(1, Math.round(road.length / 8));
    const roadY = road.kind === 'diagonal' ? 0.008 : road.kind === 'outer_loop' ? 0.020 : 0.014;
    groundGeos.push(
      makeTiledPlane(
        road.width,
        road.length,
        road.x,
        roadY,
        road.z,
        1,
        segLen,
        GROUND_QUAD.asphalt,
        0xdbe4ef,
        road.yawRad,
      ),
    );
    // Dashed center lane line along street
    const dashStep = 6.5;
    const numDashes = Math.floor((road.length - 8) / dashStep);
    const cosY = Math.cos(road.yawRad);
    const sinY = Math.sin(road.yawRad);
    for (let di = 0; di < numDashes; di++) {
      const ld = -road.length * 0.5 + 4 + (di + 0.5) * dashStep;
      groundGeos.push(
        makeTiledPlane(
          0.32,
          2.6,
          road.x - ld * sinY,
          0.036,
          road.z + ld * cosY,
          1,
          1,
          GROUND_QUAD.laneStripe,
          0xf8fafc,
          road.yawRad,
        ),
      );
    }
  }

  // Curved Ring Road (r = 16..28m) + raised curbs at r=16 & r=28 + curved dashed ring lane
  groundGeos.push(makeRingBandGeo(16.0, 28.0, 0.025, 48, GROUND_QUAD.asphaltDark, 0xdbe4ef));
  groundGeos.push(makeCurvedCurbRingGeo(16.0, 0.42, 0.14, 36, GROUND_QUAD.curb, 0xe2e8f0));
  groundGeos.push(makeCurvedCurbRingGeo(28.0, 0.42, 0.14, 48, GROUND_QUAD.curb, 0xe2e8f0));
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2;
    groundGeos.push(
      makeTiledPlane(0.32, 2.4, Math.sin(a) * 22, 0.038, Math.cos(a) * 22, 1, 1, GROUND_QUAD.laneStripe, 0xf8fafc, a),
    );
  }

  // Central Plaza cobblestone disc (r=15.8m, 3.2m cobblestone tile cells)
  groundGeos.push(makeTiledDiscGeo(LAYOUT.plaza.radius - 0.15, 3.2, 0, 0.031, 0, GROUND_QUAD.cobble, 0xfef3c7));
  // Vault courtyards (3.2m tiled cobbles)
  for (const dz of LAYOUT.decorZones) {
    if (dz.kind === 'vault_courtyard') {
      groundGeos.push(makeTiledDiscGeo(dz.radius, 3.2, dz.x, 0.032, dz.z, GROUND_QUAD.cobble, 0xede9dc));
    }
  }
  // Parks, Octant Courtyards, Planted Medians, Curb Planters & Outer Vault Lawns (>= 20% arena turf coverage)
  for (const lawn of LAYOUT.greenLawns) {
    const segX = Math.max(1, Math.min(8, Math.round((lawn.halfW * 2) / 3.8)));
    const segZ = Math.max(1, Math.min(4, Math.round((lawn.halfD * 2) / 3.8)));
    const lawnY = lawn.kind === 'vault_lawn' ? 0.035 : lawn.y;
    groundGeos.push(
      makeTiledPlane(
        lawn.halfW * 2,
        lawn.halfD * 2,
        lawn.x,
        lawnY,
        lawn.z,
        segX,
        segZ,
        GROUND_QUAD.grass,
        lawn.tint,
      ),
    );
  }
  // Zebra crosswalks at cardinal + diagonal plaza entry points
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const cwDist = 27.5;
    groundGeos.push(
      makeTiledPlane(
        8.6,
        3.2,
        Math.sin(ang) * cwDist,
        0.042,
        Math.cos(ang) * cwDist,
        4,
        1,
        GROUND_QUAD.crosswalk,
        0xffffff,
        ang,
      ),
    );
  }

  const mergedGround = safeMerge(groundGeos);
  if (mergedGround) {
    const groundMesh = new THREE.Mesh(mergedGround, groundMat);
    groundMesh.castShadow = false;
    groundMesh.receiveShadow = true;
    root.add(groundMesh);
  }

  // Street Decals (manhole covers, storm grates, cracks, asphalt puddles) with polygonOffset -> zero Z-fighting
  const decalGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.14;
    const r = i % 2 === 0 ? 20.5 : 24.5;
    const quad = i % 3 === 0 ? PROPS_QUAD.manhole : i % 3 === 1 ? PROPS_QUAD.drain : PROPS_QUAD.puddleDecal;
    const sz = i % 3 === 2 ? 2.4 : 1.15;
    decalGeos.push(makeTiledPlane(sz, sz, Math.sin(a) * r, 0.046, Math.cos(a) * r, 1, 1, quad, 0xe2e8f0, a));
  }
  for (const v of LAYOUT.vaults) {
    decalGeos.push(makeTiledPlane(1.4, 1.4, v.safeX * 0.85, 0.046, v.safeZ * 0.85, 1, 1, PROPS_QUAD.drain, 0xe2e8f0));
  }
  const mergedDecals = safeMerge(decalGeos);
  if (mergedDecals) {
    const decalMesh = new THREE.Mesh(mergedDecals, decalMat);
    decalMesh.castShadow = false;
    decalMesh.receiveShadow = true;
    root.add(decalMesh);
  }

  const anchorTracker = new AnchorValidationTracker();

  // --- 2. Central Clock Tower (0, 0, octagonal profile aligned 1:1 with radius=4.2m collider, 30m tall) ---
  const towerBuilder = new ChunkBuilder();
  const makeOctCyl = (
    rTop: number,
    rBot: number,
    h: number,
    cy: number,
    uvRect: UVRect,
    tint = 0xffffff,
    botShade = 0.78,
    topShade = 1.0,
    tileH = 3.4,
  ) => {
    const hSegs = Math.max(1, Math.min(6, Math.round(h / Math.max(0.8, tileH))));
    const raw = new THREE.CylinderGeometry(rTop, rBot, h, 8, hSegs);
    raw.rotateY(Math.PI / 8);
    raw.translate(0, cy, 0);
    const geo = raw.toNonIndexed();
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    normalizeBoxQuadUVs(geo);
    return finalizeSubGeo(geo, uvRect, tint, botShade, topShade, cy - h * 0.5, h);
  };
  // Stepped stone plinth (0..1.4m, r=4.2m)
  towerBuilder.push('stucco', makeOctCyl(4.14, 4.20, 1.4, 0.7, STUCCO_QUAD.limestoneArch, 0xd6d3d1, 0.78, 0.96, 1.4));
  // Lower terracotta brick shaft + corner buttress pilasters
  towerBuilder.push('brick', makeOctCyl(4.02, 4.08, 5.6, 4.2, BRICK_QUAD.upperBay, 0xf7e4da, 0.76, 0.98, 2.8));
  for (let bi = 0; bi < 4; bi++) {
    const ba = (bi / 4) * Math.PI * 2 + Math.PI / 4;
    towerBuilder.push(
      'stucco',
      makeRotatedBox(0.46, 11.4, 0.46, Math.cos(ba) * 3.88, 7.1, Math.sin(ba) * 3.88, 0, ba, 0, STUCCO_QUAD.stuccoQuoin, 0xe2e8f0, 0.84, 1.0),
    );
  }
  towerBuilder.push('stucco', makeOctCyl(4.18, 4.16, 0.6, 7.3, STUCCO_QUAD.stuccoQuoin, 0xe2e8f0, 0.84, 1.0, 0.6));
  towerBuilder.push('brick', makeOctCyl(3.94, 4.02, 5.2, 10.2, BRICK_QUAD.upperBay, 0xffffff, 0.82, 1.0, 3.0));
  towerBuilder.push('stucco', makeOctCyl(4.24, 4.18, 0.7, 13.15, STUCCO_QUAD.stuccoQuoin, 0xf1f5f9, 0.86, 1.0, 0.7));
  // Octagonal Belfry with louvers (13.5..18.5m) + 4 proud recessed Roman Clock Dials & hood moldings at N/S/E/W
  towerBuilder.push('stucco', makeOctCyl(3.84, 3.84, 5.0, 16.0, STUCCO_QUAD.belfryLouvers, 0xf8fafc, 0.88, 1.0, 2.6));
  const dialOffsets: Array<[number, number, number, number]> = [
    [0, 3.74, 3.3, 0.24],
    [0, -3.74, 3.3, 0.24],
    [3.74, 0, 0.24, 3.3],
    [-3.74, 0, 0.24, 3.3],
  ];
  for (const [dx, dz, fw, fd] of dialOffsets) {
    towerBuilder.push('stucco', makeTranslatedBox(fw, 3.3, fd, dx, 16.0, dz, STUCCO_QUAD.stuccoQuoin, 0xe2e8f0));
    towerBuilder.push('stucco', makeTranslatedBox(fw * 1.08, 0.28, fd * 1.4, dx * 1.02, 17.72, dz * 1.02, STUCCO_QUAD.stuccoQuoin, 0xf1f5f9));
    const faceOffX = dx === 0 ? 0 : Math.sign(dx) * 0.14;
    const faceOffZ = dz === 0 ? 0 : Math.sign(dz) * 0.14;
    towerBuilder.push(
      'stucco',
      makeTranslatedBox(
        dx === 0 ? 2.95 : 0.08,
        2.95,
        dz === 0 ? 2.95 : 0.08,
        dx + faceOffX,
        16.0,
        dz + faceOffZ,
        STUCCO_QUAD.clockDial,
        0xffffff,
        0.92,
        1.0,
      ),
    );
  }
  towerBuilder.push('props', makeOctCyl(0.12, 4.22, 5.3, 21.15, PROPS_QUAD.terracotta, 0xffffff, 0.84, 1.02, 5.3));
  towerBuilder.push('props', makeTranslatedBox(0.58, 1.0, 0.58, 0, 24.3, 0, PROPS_QUAD.awningCoral, 0xfacc15));
  const clockTowerGroup = towerBuilder.buildGroup(mats, true);
  clockTowerGroup.name = 'central_clock_tower';
  root.add(clockTowerGroup);

  // --- 3. 5 Spatial District Chunks (THREE.LOD: Plaza + 4 Quadrants) ---
  const chunkGroups: Array<{ id: string; members: string[] }> = [
    { id: 'chunk_plaza', members: ['chunk_plaza'] },
    { id: 'chunk_n_ne', members: ['chunk_n', 'chunk_ne'] },
    { id: 'chunk_e_se', members: ['chunk_e', 'chunk_se'] },
    { id: 'chunk_s_sw', members: ['chunk_s', 'chunk_sw'] },
    { id: 'chunk_w_nw', members: ['chunk_w', 'chunk_nw'] },
  ];
  const chunkLods: THREE.LOD[] = [];

  for (const cg of chunkGroups) {
    const memberSet = new Set(cg.members);
    const bldgs = LAYOUT.buildings.filter((b) => memberSet.has(b.chunkId));
    const cats = LAYOUT.catwalks.filter((c) => memberSet.has(c.chunkId));
    const fences = LAYOUT.collisionBoxes.filter((b) => Boolean(b.chunkId && memberSet.has(b.chunkId)) && b.id.startsWith('fence_'));
    const ramps = LAYOUT.ramps.filter((r) => {
      if (memberSet.has('chunk_e') && r.id.startsWith('ramp_ped_e')) return true;
      if (memberSet.has('chunk_w') && r.id.startsWith('ramp_ped_w')) return true;
      if (r.id.startsWith('ramp_courtyard_')) {
        const idx = Number(r.id.split('_').pop());
        const mapChunks = ['chunk_n', 'chunk_e', 'chunk_e', 'chunk_s', 'chunk_s', 'chunk_w', 'chunk_w', 'chunk_n'];
        return memberSet.has(mapChunks[idx]);
      }
      return false;
    });

    if (bldgs.length === 0 && cats.length === 0 && fences.length === 0 && ramps.length === 0) {
      continue;
    }

    let sumX = 0;
    let sumZ = 0;
    let cnt = 0;
    for (const b of bldgs) {
      sumX += b.x;
      sumZ += b.z;
      cnt++;
    }
    for (const c of cats) {
      sumX += c.x;
      sumZ += c.z;
      cnt++;
    }
    const cx = cnt > 0 ? sumX / cnt : 0;
    const cz = cnt > 0 ? sumZ / cnt : 0;

    const lod = new THREE.LOD();
    lod.name = cg.id;
    lod.position.set(cx, 0, cz);

    const lodSpecs: Array<{ level: 0 | 1 | 2; dist: number }> = [
      { level: 0, dist: 0 },
      { level: 1, dist: MAP_CONFIG.lodDistances.lod0Max },
      { level: 2, dist: MAP_CONFIG.lodDistances.lod1Max },
    ];

    for (const { level, dist } of lodSpecs) {
      const cb = new ChunkBuilder();
      const signManifest = assets.signManifest ?? DEFAULT_SIGN_MANIFEST;
      for (const b of bldgs) {
        addBuildingToChunk(b, cx, cz, level, cb, signManifest, level === 0 ? anchorTracker : undefined);
      }
      for (const cw of cats) {
        addCatwalkToChunk(cw, cx, cz, cb);
      }
      for (const f of fences) {
        const visH = Math.min(4.2, f.topY - f.baseY);
        cb.push(
          'brick',
          makeTiledBox(
            f.halfW * 2,
            visH,
            f.halfD * 2,
            f.x - cx,
            f.baseY + visH * 0.5,
            f.z - cz,
            BRICK_QUAD.brickTile,
            4.0,
            3.2,
            0xcbd5e1,
          ),
        );
      }
      for (const r of ramps) {
        addRampToChunk(r, cx, cz, cb);
      }
      lod.addLevel(cb.buildGroup(mats, true), dist);
    }

    chunkLods.push(lod);
    root.add(lod);
  }

  // --- 4. Equirectangular Painted Sky Sphere Panorama (Zero Curved Bands, Fog Off, DepthWrite Off) ---
  const skyGeo = new THREE.SphereGeometry(320, 32, 20);
  const skyMesh = new THREE.Mesh(skyGeo, skySphereMat);
  skyMesh.name = 'painted_sky_sphere';
  skyMesh.castShadow = false;
  skyMesh.receiveShadow = false;
  root.add(skyMesh);

  // --- 5. 8 Vault Courtyards & Open Vault Gardens (Textured Medallions + Merged Planters/Posts/Benches + Instanced Trees) ---
  const createVaultMedallionTex = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 512);

    // Outer cobble rim band
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(256, 256, 252, 0, Math.PI * 2);
    ctx.fill();

    // Inner bright pad ring
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(256, 256, 224, 0, Math.PI * 2);
    ctx.fill();

    // Concentric radial paver stones + ink lines
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 5;
    for (const r of [250, 224, 176, 118]) {
      ctx.beginPath();
      ctx.arc(256, 256, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let s = 0; s < 16; s++) {
      const a = (s / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(256 + Math.cos(a) * 118, 256 + Math.sin(a) * 118);
      ctx.lineTo(256 + Math.cos(a) * 250, 256 + Math.sin(a) * 250);
      ctx.stroke();
    }

    // Center platform fill + 4 cardinal safe arrows
    ctx.fillStyle = '#bae6fd';
    ctx.beginPath();
    ctx.arc(256, 256, 116, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0284c7';
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      ctx.save();
      ctx.translate(256 + Math.cos(a) * 148, 256 + Math.sin(a) * 148);
      ctx.rotate(a + Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 14);
      ctx.lineTo(-14, -10);
      ctx.lineTo(14, -10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  const createVaultRingTex = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 10;
    for (const r of [118, 92]) {
      ctx.beginPath();
      ctx.arc(128, 128, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#38bdf8';
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(128 + Math.cos(a) * 105, 128 + Math.sin(a) * 105, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  const vaultMedallionTex = createVaultMedallionTex();
  const vaultRingTex = createVaultRingTex();

  const maxVaults = LAYOUT.vaults.length;
  const padCircleGeo = new THREE.CircleGeometry(1, 28);
  padCircleGeo.rotateX(-Math.PI / 2);
  const neutralPadMesh = new THREE.InstancedMesh(
    padCircleGeo,
    createMangaToonMaterial({ map: vaultMedallionTex, color: 0xcbd5e1, halftoneStrength: 0.04, colorGrade: false }),
    maxVaults,
  );
  neutralPadMesh.receiveShadow = true;
  const activePadMesh = new THREE.InstancedMesh(
    padCircleGeo,
    createMangaToonMaterial({ map: vaultMedallionTex, color: 0xffffff, halftoneStrength: 0.04, colorGrade: false }),
    maxVaults,
  );
  activePadMesh.receiveShadow = true;

  const ringPadGeo = new THREE.RingGeometry(0.90, 1.06, 28);
  ringPadGeo.rotateX(-Math.PI / 2);
  // Map planar circular UVs onto ring vertices so vaultRingTex wraps cleanly around the ring
  const ringPosAttr = ringPadGeo.getAttribute('position') as THREE.BufferAttribute;
  const ringUvAttr = ringPadGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < ringPosAttr.count; i++) {
    const px = ringPosAttr.getX(i);
    const pz = ringPosAttr.getZ(i);
    ringUvAttr.setXY(i, 0.5 + px * 0.44, 0.5 + pz * 0.44);
  }
  ringUvAttr.needsUpdate = true;
  const activeRingMesh = new THREE.InstancedMesh(
    ringPadGeo,
    new THREE.MeshBasicMaterial({
      map: vaultRingTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    maxVaults,
  );
  neutralPadMesh.count = 0;
  activePadMesh.count = 0;
  activeRingMesh.count = 0;
  root.add(neutralPadMesh, activePadMesh, activeRingMesh);
  let activeVaultList: typeof LAYOUT.vaults = [];

  // Open Vault Garden 3D geometry (all planters <= 1.0m, wide cardinal openings, >= 3m safe clearance)
  const vgBrickGeos: THREE.BufferGeometry[] = [];
  const vgPropsGeos: THREE.BufferGeometry[] = [];
  const vgFoliageGeos: THREE.BufferGeometry[] = [];
  const vgTreeSpecs: typeof LAYOUT.vaultGardens = [];

  for (const piece of LAYOUT.vaultGardens) {
    if (piece.kind === 'planter') {
      const w = piece.halfW * 2;
      const d = piece.halfD * 2;
      // Brick wall base (y = 0..0.44)
      const brickBox = makeTiledBox(w, 0.44, d, 0, 0.22, 0, BRICK_QUAD.brickTile, 1.4, 0.6, 0xe7d6c3);
      brickBox.rotateY(piece.yaw);
      brickBox.translate(piece.x, 0, piece.z);
      vgBrickGeos.push(brickBox);

      // Overhanging timber cap rim sitting cleanly above brick wall (y = 0.44..0.52, wider by 6cm)
      const rimBox = makeTiledBox(w + 0.08, 0.08, d + 0.08, 0, 0.48, 0, PROPS_QUAD.wood, 1.2, 0.4, 0xfef3c7);
      rimBox.rotateY(piece.yaw);
      rimBox.translate(piece.x, 0, piece.z);
      vgPropsGeos.push(rimBox);

      // Dark rich soil mound inset cleanly below rim (y = 0.43..0.47, narrower by 12cm -> zero coplanar face overlap)
      const soilBox = makeTranslatedBox(w - 0.14, 0.05, d - 0.14, 0, 0.455, 0, GROUND_QUAD.grass, 0x714423, 0.85, 0.95);
      soilBox.rotateY(piece.yaw);
      soilBox.translate(piece.x, 0, piece.z);
      vgFoliageGeos.push(soilBox);
    } else if (piece.kind === 'flower_bed') {
      // Three lush leafy shrub cushions + colorful blossoms sitting at y = 0.46..0.82 (<= 1.0m)
      const offsets = [-piece.halfW * 0.58, 0, piece.halfW * 0.58];
      const flowerTint = piece.tint ?? 0xfbbf24;
      for (let fi = 0; fi < offsets.length; fi++) {
        const ox = offsets[fi];
        const bush = finalizeSubGeo(
          new THREE.IcosahedronGeometry(0.24, 0).scale(1.25, 0.72, 1.0).translate(ox, 0.58, 0),
          GROUND_QUAD.grass,
          0x4ade80,
          0.8,
          1.0,
          0.45,
          0.35,
        );
        bush.rotateY(piece.yaw);
        bush.translate(piece.x, 0, piece.z);
        vgFoliageGeos.push(bush);

        const bloom = finalizeSubGeo(
          new THREE.IcosahedronGeometry(0.11, 0).translate(ox + (fi === 1 ? 0.05 : -0.04), 0.73, fi === 0 ? 0.05 : -0.04),
          GROUND_QUAD.grass,
          flowerTint,
          0.9,
          1.05,
          0.62,
          0.22,
        );
        bloom.rotateY(piece.yaw);
        bloom.translate(piece.x, 0, piece.z);
        vgFoliageGeos.push(bloom);
      }
    } else if (piece.kind === 'post') {
      // Brick plinth base (0..0.38) + wooden pergola post (0.38..3.35) + top cap beam bracket
      const plinth = makeTranslatedBox(0.38, 0.38, 0.38, 0, 0.19, 0, BRICK_QUAD.brickTile, 0xd6d3d1);
      plinth.rotateY(piece.yaw);
      plinth.translate(piece.x, 0, piece.z);
      vgBrickGeos.push(plinth);

      const post = makeTiledBox(0.22, 2.94, 0.22, 0, 1.85, 0, PROPS_QUAD.wood, 0.5, 1.6, 0xfef3c7);
      post.rotateY(piece.yaw);
      post.translate(piece.x, 0, piece.z);
      vgPropsGeos.push(post);

      const cap = makeTranslatedBox(0.34, 0.12, 0.34, 0, 3.30, 0, PROPS_QUAD.woodAlt, 0xb45309);
      cap.rotateY(piece.yaw);
      cap.translate(piece.x, 0, piece.z);
      vgPropsGeos.push(cap);
    } else if (piece.kind === 'bench') {
      // Low garden bench (<= 0.86m tall, textured timber + dark steel legs)
      const seat = makeTranslatedBox(1.78, 0.09, 0.54, 0, 0.44, 0, PROPS_QUAD.wood, 0xfef3c7);
      const back = makeTranslatedBox(1.78, 0.36, 0.09, 0, 0.68, -0.22, PROPS_QUAD.woodAlt, 0xfef3c7);
      const legL = makeTranslatedBox(0.11, 0.46, 0.52, -0.74, 0.23, 0, PROPS_QUAD.steel, 0x475569);
      const legR = makeTranslatedBox(0.11, 0.46, 0.52, 0.74, 0.23, 0, PROPS_QUAD.steel, 0x475569);
      const mergedBench = safeMerge([seat, back, legL, legR]);
      if (mergedBench) {
        mergedBench.rotateY(piece.yaw);
        mergedBench.translate(piece.x, 0, piece.z);
        vgPropsGeos.push(mergedBench);
      }
    } else if (piece.kind === 'tree') {
      vgTreeSpecs.push(piece);
    }
  }

  const mergedVgBrick = safeMerge(vgBrickGeos);
  if (mergedVgBrick) {
    const m = new THREE.Mesh(mergedVgBrick, brickMat);
    m.name = 'vault_garden_brick';
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }
  const mergedVgProps = safeMerge(vgPropsGeos);
  if (mergedVgProps) {
    const m = new THREE.Mesh(mergedVgProps, propsMat);
    m.name = 'vault_garden_props';
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }
  const mergedVgFoliage = safeMerge(vgFoliageGeos);
  if (mergedVgFoliage) {
    const m = new THREE.Mesh(mergedVgFoliage, groundMat);
    m.name = 'vault_garden_foliage';
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }

  if (vgTreeSpecs.length > 0) {
    // 2-tone cel garden trees (tapered trunk + 3 canopy clusters, instanced in 2 draw calls)
    const trunkGeo = safeMerge([
      finalizeSubGeo(new THREE.CylinderGeometry(0.18, 0.28, 2.25, 7).translate(0, 1.125, 0), PROPS_QUAD.woodAlt, 0x8b5a2b, 0.78, 0.96, 0, 2.25),
      finalizeSubGeo(new THREE.CylinderGeometry(0.28, 0.42, 0.36, 7).translate(0, 0.18, 0), PROPS_QUAD.woodAlt, 0x6b4226, 0.75, 0.9, 0, 0.36),
    ])!;
    const canopyGeo = safeMerge([
      finalizeSubGeo(new THREE.IcosahedronGeometry(1.18, 1).scale(1.05, 0.92, 1.05).translate(0, 3.15, 0), GROUND_QUAD.grass, 0xffffff, 0.76, 1.04, 2.0, 2.4),
      finalizeSubGeo(new THREE.IcosahedronGeometry(0.86, 1).translate(0.62, 2.75, 0.36), GROUND_QUAD.grass, 0xdcfce7, 0.76, 1.02, 1.9, 1.8),
      finalizeSubGeo(new THREE.IcosahedronGeometry(0.82, 1).translate(-0.56, 2.85, -0.42), GROUND_QUAD.grass, 0xbbf7d0, 0.76, 1.02, 2.0, 1.7),
    ])!;
    const treeTrunks = new THREE.InstancedMesh(trunkGeo, propsMat, vgTreeSpecs.length);
    const treeCanopies = new THREE.InstancedMesh(canopyGeo, groundMat, vgTreeSpecs.length);
    treeTrunks.name = 'vault_garden_tree_trunks';
    treeCanopies.name = 'vault_garden_tree_canopies';
    treeTrunks.castShadow = true;
    treeTrunks.receiveShadow = true;
    treeCanopies.castShadow = true;
    treeCanopies.receiveShadow = true;
    const tCol = new THREE.Color();
    const tDummy = new THREE.Object3D();
    vgTreeSpecs.forEach((tr, idx) => {
      tDummy.position.set(tr.x, tr.y, tr.z);
      tDummy.rotation.set(0, tr.yaw, 0);
      const s = 0.92 + ((tr.vaultNumber + idx) % 3) * 0.08;
      tDummy.scale.set(s, s, s);
      tDummy.updateMatrix();
      treeTrunks.setMatrixAt(idx, tDummy.matrix);
      treeCanopies.setMatrixAt(idx, tDummy.matrix);
      tCol.setHex(tr.tint ?? 0x4ade80);
      treeCanopies.setColorAt(idx, tCol);
    });
    treeTrunks.instanceMatrix.needsUpdate = true;
    treeCanopies.instanceMatrix.needsUpdate = true;
    if (treeCanopies.instanceColor) treeCanopies.instanceColor.needsUpdate = true;
    root.add(treeTrunks, treeCanopies);
  }

  // --- 6. 16 Trampoline Jump Pads (Textured body via propsMat + 1-call BackSide ink outline) ---
  const trampDummy = new THREE.Object3D();
  const tLegGeos: THREE.BufferGeometry[] = [];
  for (let li = 0; li < 6; li++) {
    const la = (li / 6) * Math.PI * 2;
    tLegGeos.push(
      finalizeSubGeo(
        new THREE.CylinderGeometry(0.06, 0.07, 0.24, 6).translate(Math.cos(la) * 1.56, 0.12, Math.sin(la) * 1.56),
        PROPS_QUAD.steel,
        0x334155,
        0.84,
        1.0,
        0,
        0.24,
      ),
    );
  }
  const tBaseGeo = finalizeSubGeo(new THREE.CylinderGeometry(1.68, 1.76, 0.18, 16).translate(0, 0.26, 0), PROPS_QUAD.steel, 0xfacc15, 0.88, 1.0, 0.17, 0.18);
  const tDeckGeo = finalizeSubGeo(new THREE.CylinderGeometry(1.36, 1.36, 0.22, 16).translate(0, 0.26, 0), PROPS_QUAD.trampolineTop, 0xffffff, 0.90, 1.0, 0.15, 0.22);
  const tRimGeo = finalizeSubGeo(new THREE.TorusGeometry(1.7 * 0.96, 0.08, 6, 18).rotateX(Math.PI / 2).translate(0, 0.35, 0), PROPS_QUAD.stuccoTrim, 0xfde047, 0.88, 1.0, 0.27, 0.16);
  const mergedTrampGeo = safeMerge([...tLegGeos, tBaseGeo, tDeckGeo, tRimGeo])!;
  const trampBodyMesh = new THREE.InstancedMesh(
    mergedTrampGeo,
    propsMat,
    LAYOUT.trampolines.length,
  );
  trampBodyMesh.name = 'trampoline_bodies';
  trampBodyMesh.castShadow = true;
  trampBodyMesh.receiveShadow = true;
  const trampRimOutlineGeo = new THREE.TorusGeometry(1.7 * 0.96, 0.105, 6, 18);
  trampRimOutlineGeo.rotateX(Math.PI / 2);
  trampRimOutlineGeo.translate(0, 0.35, 0);
  const trampRimOutlineMesh = new THREE.InstancedMesh(
    trampRimOutlineGeo,
    new THREE.MeshBasicMaterial({ color: 0x161214, side: THREE.BackSide }),
    LAYOUT.trampolines.length,
  );
  trampRimOutlineMesh.name = 'trampoline_outlines';

  LAYOUT.trampolines.forEach((tp, idx) => {
    const rScale = tp.radius / 1.7;
    trampDummy.position.set(tp.x, tp.y, tp.z);
    trampDummy.scale.set(rScale, 1, rScale);
    trampDummy.rotation.set(0, 0, 0);
    trampDummy.updateMatrix();
    trampBodyMesh.setMatrixAt(idx, trampDummy.matrix);
    trampRimOutlineMesh.setMatrixAt(idx, trampDummy.matrix);
  });
  trampBodyMesh.instanceMatrix.needsUpdate = true;
  trampRimOutlineMesh.instanceMatrix.needsUpdate = true;
  root.add(trampBodyMesh, trampRimOutlineMesh);

  // --- 7. Instanced Props Pools (ALL textured via propsMat/lampMat -> placeholderCount === 0!) ---
  const dummy = new THREE.Object3D();
  const byKind = new Map<string, PropPlacement[]>();
  for (const p of LAYOUT.props) {
    const arr = byKind.get(p.kind) ?? [];
    arr.push(p);
    byKind.set(p.kind, arr);
  }

  interface InstancedPoolEntry {
    mesh: THREE.InstancedMesh;
    maxCount: number;
    essential: boolean;
    vaultScoped?: PropPlacement[];
  }
  const instancedPools: InstancedPoolEntry[] = [];

  const registerInstanced = (
    kind: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    yOffset: number,
    essential: boolean,
    scaleFn?: (p: PropPlacement) => [number, number, number],
    useTint = false,
  ) => {
    const items = byKind.get(kind) ?? [];
    if (items.length === 0) return;
    const im = new THREE.InstancedMesh(geo, mat, items.length);
    im.name = `prop_pool_${kind}`;
    im.castShadow = true;
    im.receiveShadow = true;
    const col = new THREE.Color();
    items.forEach((p, idx) => {
      const [sx, sy, sz] = scaleFn ? scaleFn(p) : [p.scale, p.scale, p.scale];
      dummy.position.set(p.x, p.y + yOffset * sy, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      im.setMatrixAt(idx, dummy.matrix);
      if (useTint) {
        col.setHex(p.colorTint ?? 0xffffff);
        im.setColorAt(idx, col);
      }
      anchorTracker.recordGroundProp(p, Math.max(0.25, 0.5 * sx), p.height, Math.max(0.25, 0.5 * sz));
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    root.add(im);
    instancedPools.push({
      mesh: im,
      maxCount: items.length,
      essential,
      vaultScoped: items.some((i) => i.vaultNumber !== undefined) ? items : undefined,
    });
  };

  // Solid parkour crates + Plaza Market Stalls + Rail Viaduct
  const staticEssentialPropsGeos: THREE.BufferGeometry[] = [];
  for (const p of byKind.get('crate') ?? []) {
    const g = finalizeSubGeo(
      new THREE.BoxGeometry(p.scale, p.height, p.scale),
      PROPS_QUAD.crate,
      0xffffff,
      0.85,
      1.0,
      -p.height * 0.5,
      p.height,
    );
    g.rotateY(p.yaw);
    g.translate(p.x, p.y + p.height * 0.5, p.z);
    staticEssentialPropsGeos.push(g);
    anchorTracker.recordGroundProp(p, p.scale * 0.5, p.height, p.scale * 0.5);
  }
  const stallTemplate = safeMerge([
    finalizeSubGeo(new THREE.BoxGeometry(2.8, 0.95, 1.9).translate(0, 0.475, 0), PROPS_QUAD.wood, 0xffffff, 0.82, 1.0, 0, 0.95),
    finalizeSubGeo(new THREE.BoxGeometry(0.14, 2.38, 0.14).translate(-1.32, 1.19, -0.86), PROPS_QUAD.wood, 0x92400e, 0.85, 1.0, 0, 2.38),
    finalizeSubGeo(new THREE.BoxGeometry(0.14, 2.38, 0.14).translate(1.32, 1.19, -0.86), PROPS_QUAD.wood, 0x92400e, 0.85, 1.0, 0, 2.38),
    finalizeSubGeo(new THREE.BoxGeometry(0.14, 2.38, 0.14).translate(-1.32, 1.19, 0.86), PROPS_QUAD.wood, 0x92400e, 0.85, 1.0, 0, 2.38),
    finalizeSubGeo(new THREE.BoxGeometry(0.14, 2.38, 0.14).translate(1.32, 1.19, 0.86), PROPS_QUAD.wood, 0x92400e, 0.85, 1.0, 0, 2.38),
    finalizeSubGeo(new THREE.BoxGeometry(3.0, 0.22, 2.1).translate(0, 2.45, 0), PROPS_QUAD.awningGreen, 0xffffff, 0.92, 1.0, 2.34, 0.22),
  ])!;
  for (const p of byKind.get('market_stall') ?? []) {
    const g = stallTemplate.clone();
    g.rotateY(p.yaw);
    g.translate(p.x, p.y, p.z);
    staticEssentialPropsGeos.push(g);
    anchorTracker.recordGroundProp(p, 1.5, 2.56, 1.05);
  }

  const lampGlowMat = createMangaToonMaterial({
    map: propsTex,
    vertexColors: true,
    emissive: 0x423812,
    emissiveMap: propsTex,
    emissiveIntensity: 0.42,
    halftoneStrength: 0,
    colorGrade: false,
  });

  registerInstanced(
    'fountain',
    safeMerge([
      finalizeSubGeo(new THREE.CylinderGeometry(1.52, 1.62, 0.52, 14).translate(0, 0.26, 0), PROPS_QUAD.stuccoTrim, 0xd6d3d1, 0.82, 1.0, 0, 0.52),
      finalizeSubGeo(new THREE.TorusGeometry(1.48, 0.14, 6, 16).rotateX(Math.PI / 2).translate(0, 0.54, 0), PROPS_QUAD.stuccoTrim, 0xa8a29e, 0.84, 1.0, 0.4, 0.28),
      finalizeSubGeo(new THREE.CylinderGeometry(1.42, 1.42, 0.1, 14).translate(0, 0.52, 0), PROPS_QUAD.puddleDecal, 0x7dd3fc, 0.92, 1.0, 0.47, 0.1),
      finalizeSubGeo(new THREE.CylinderGeometry(0.32, 0.42, 0.68, 10).translate(0, 0.86, 0), PROPS_QUAD.stuccoTrim, 0xd6d3d1, 0.84, 1.0, 0.52, 0.68),
      finalizeSubGeo(new THREE.CylinderGeometry(0.55, 0.48, 0.12, 12).translate(0, 1.18, 0), PROPS_QUAD.puddleDecal, 0x7dd3fc, 0.94, 1.0, 1.12, 0.12),
    ])!,
    propsMat,
    0,
    true,
    () => [1, 1, 1],
  );

  registerInstanced(
    'bench',
    safeMerge([
      finalizeSubGeo(new THREE.BoxGeometry(1.9, 0.12, 0.62).translate(0, 0.46, 0), PROPS_QUAD.wood, 0xfef3c7, 0.84, 1.0, 0.40, 0.12),
      finalizeSubGeo(new THREE.BoxGeometry(1.9, 0.62, 0.12).translate(0, 0.88, -0.25), PROPS_QUAD.woodAlt, 0xfef3c7, 0.84, 1.0, 0.57, 0.62),
      finalizeSubGeo(new THREE.BoxGeometry(0.1, 0.66, 0.6).translate(-0.84, 0.33, 0), PROPS_QUAD.steel, 0x475569, 0.84, 1.0, 0, 0.66),
      finalizeSubGeo(new THREE.BoxGeometry(0.1, 0.66, 0.6).translate(0.84, 0.33, 0), PROPS_QUAD.steel, 0x475569, 0.84, 1.0, 0, 0.66),
    ])!,
    propsMat,
    0,
    true,
  );
  registerInstanced(
    'lamp',
    safeMerge([
      finalizeSubGeo(new THREE.CylinderGeometry(0.08, 0.12, 4.6, 6).translate(0, 2.3, 0), PROPS_QUAD.steel, 0x475569, 0.84, 1.0, 0, 4.6),
      finalizeSubGeo(new THREE.SphereGeometry(0.24, 6, 5).translate(0, 4.65, 0), PROPS_QUAD.stuccoTrim, 0xfef08a, 0.96, 1.0, 4.41, 0.48),
    ])!,
    lampGlowMat,
    0,
    true,
  );
  registerInstanced(
    'dumpster',
    safeMerge([
      finalizeSubGeo(new THREE.BoxGeometry(1.84, 0.94, 1.18).translate(0, 0.56, 0), PROPS_QUAD.steel, 0x16a34a, 0.84, 1.0, 0.09, 0.94),
      finalizeSubGeo(new THREE.BoxGeometry(1.92, 0.16, 1.24).translate(0, 1.12, 0), PROPS_QUAD.slate, 0x334155, 0.86, 1.0, 1.04, 0.16),
      finalizeSubGeo(new THREE.BoxGeometry(1.92, 0.14, 0.12).translate(0, 0.58, 0.58), PROPS_QUAD.steel, 0x15803d, 0.84, 1.0, 0.51, 0.14),
      finalizeSubGeo(new THREE.BoxGeometry(1.92, 0.14, 0.12).translate(0, 0.58, -0.58), PROPS_QUAD.steel, 0x15803d, 0.84, 1.0, 0.51, 0.14),
      finalizeSubGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 6).rotateZ(Math.PI / 2).translate(-0.7, 0.09, 0.45), PROPS_QUAD.slate, 0x1e293b, 0.82, 0.95, 0, 0.18),
      finalizeSubGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 6).rotateZ(Math.PI / 2).translate(0.7, 0.09, 0.45), PROPS_QUAD.slate, 0x1e293b, 0.82, 0.95, 0, 0.18),
      finalizeSubGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 6).rotateZ(Math.PI / 2).translate(-0.7, 0.09, -0.45), PROPS_QUAD.slate, 0x1e293b, 0.82, 0.95, 0, 0.18),
      finalizeSubGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 6).rotateZ(Math.PI / 2).translate(0.7, 0.09, -0.45), PROPS_QUAD.slate, 0x1e293b, 0.82, 0.95, 0, 0.18),
    ])!,
    propsMat,
    0,
    true,
  );
  registerInstanced(
    'barrier',
    safeMerge([
      finalizeSubGeo(new THREE.BoxGeometry(2.18, 0.28, 0.16).translate(0, 1.06, 0), PROPS_QUAD.awningCoral, 0xf59e0b, 0.90, 1.0, 0.92, 0.28),
      finalizeSubGeo(new THREE.BoxGeometry(2.18, 0.22, 0.16).translate(0, 0.62, 0), PROPS_QUAD.wood, 0xfef08a, 0.90, 1.0, 0.51, 0.22),
      finalizeSubGeo(new THREE.BoxGeometry(0.14, 1.20, 0.44).translate(-0.88, 0.60, 0), PROPS_QUAD.steel, 0x475569, 0.84, 1.0, 0, 1.20),
      finalizeSubGeo(new THREE.BoxGeometry(0.14, 1.20, 0.44).translate(0.88, 0.60, 0), PROPS_QUAD.steel, 0x475569, 0.84, 1.0, 0, 1.20),
    ])!,
    propsMat,
    0,
    true,
  );
  registerInstanced(
    'car',
    safeMerge([
      finalizeSubGeo(new THREE.BoxGeometry(1.88, 0.64, 3.86).translate(0, 0.58, 0), PROPS_QUAD.stuccoTrim, 0xffffff, 0.86, 1.0, 0.26, 0.64),
      finalizeSubGeo(new THREE.BoxGeometry(1.56, 0.52, 1.92).translate(0, 1.14, -0.1), PROPS_QUAD.stuccoTrim, 0xe2e8f0, 0.90, 1.0, 0.88, 0.52),
      finalizeSubGeo(new THREE.BoxGeometry(1.6, 0.34, 1.68).translate(0, 1.12, -0.1), PROPS_QUAD.slate, 0x1e293b, 0.84, 1.0, 0.95, 0.34),
      finalizeSubGeo(new THREE.BoxGeometry(1.92, 0.18, 0.24).translate(0, 0.34, 1.92), PROPS_QUAD.steel, 0xe2e8f0, 0.88, 1.0, 0.25, 0.18),
      finalizeSubGeo(new THREE.BoxGeometry(1.92, 0.18, 0.24).translate(0, 0.34, -1.92), PROPS_QUAD.steel, 0xe2e8f0, 0.88, 1.0, 0.25, 0.18),
      finalizeSubGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10).rotateZ(Math.PI / 2).translate(-0.92, 0.32, 1.18), PROPS_QUAD.slate, 0x1e293b, 0.82, 0.95, 0, 0.64),
      finalizeSubGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10).rotateZ(Math.PI / 2).translate(0.92, 0.32, 1.18), PROPS_QUAD.slate, 0x1e293b, 0.82, 0.95, 0, 0.64),
      finalizeSubGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10).rotateZ(Math.PI / 2).translate(-0.92, 0.32, -1.18), PROPS_QUAD.slate, 0x1e293b, 0.82, 0.95, 0, 0.64),
      finalizeSubGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10).rotateZ(Math.PI / 2).translate(0.92, 0.32, -1.18), PROPS_QUAD.slate, 0x1e293b, 0.82, 0.95, 0, 0.64),
    ])!,
    propsMat,
    0,
    true,
    () => [1, 1, 1],
    true,
  );

  // --- 8. Festoon String Lights (1 merged LineSegments + 1 InstancedMesh of warm glowing textured bulbs) ---
  const linePts: number[] = [];
  const bulbCoords: Array<[number, number, number]> = [];
  for (const span of LAYOUT.stringLights) {
    const steps = span.bulbs + 1;
    let prevX = span.x1;
    let prevY = span.y1;
    let prevZ = span.z1;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const sx = span.x1 + (span.x2 - span.x1) * t;
      const sz = span.z1 + (span.z2 - span.z1) * t;
      const sy = span.y1 + (span.y2 - span.y1) * t - Math.sin(t * Math.PI) * span.sag;
      linePts.push(prevX, prevY, prevZ, sx, sy, sz);
      if (i < steps && bulbCoords.length < MAP_CONFIG.budgets.maxStringBulbs) {
        bulbCoords.push([sx, sy - 0.1, sz]);
      }
      prevX = sx;
      prevY = sy;
      prevZ = sz;
    }
  }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
  const wireMesh = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x161214 }));
  wireMesh.name = 'festoon_wires';
  root.add(wireMesh);

  const bulbTexCanvas = document.createElement('canvas');
  bulbTexCanvas.width = 64;
  bulbTexCanvas.height = 64;
  const bctx = bulbTexCanvas.getContext('2d')!;
  const bgrad = bctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  bgrad.addColorStop(0, '#ffffff');
  bgrad.addColorStop(0.55, '#fef08a');
  bgrad.addColorStop(1, '#f59e0b');
  bctx.fillStyle = bgrad;
  bctx.fillRect(0, 0, 64, 64);
  const bulbGlowTex = new THREE.CanvasTexture(bulbTexCanvas);
  bulbGlowTex.colorSpace = THREE.SRGBColorSpace;

  const bulbGeo = new THREE.SphereGeometry(0.11, 5, 4);
  const bulbMat = new THREE.MeshBasicMaterial({ map: bulbGlowTex, color: 0xffffff });
  const bulbMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbCoords.length);
  bulbMesh.name = 'festoon_bulbs';
  bulbCoords.forEach(([bx, by, bz], idx) => {
    dummy.position.set(bx, by, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bulbMesh.setMatrixAt(idx, dummy.matrix);
  });
  bulbMesh.instanceMatrix.needsUpdate = true;
  root.add(bulbMesh);

  // --- 9b. Curb Planter Stone/Timber Borders, 8 Walkable Rooftop Gardens, 3 Cel Tree Species & Swaying Grass Tufts ---
  for (const lawn of LAYOUT.greenLawns) {
    if (lawn.kind === 'curb_planter') {
      const w = lawn.halfW * 2;
      const d = lawn.halfD * 2;
      const cH = 0.16;
      const cT = 0.14;
      staticEssentialPropsGeos.push(
        makeTranslatedBox(w + 0.16, cH, cT, lawn.x, cH * 0.5, lawn.z - lawn.halfD - cT * 0.4, PROPS_QUAD.woodAlt, 0xb45309, 0.84, 1.0),
        makeTranslatedBox(w + 0.16, cH, cT, lawn.x, cH * 0.5, lawn.z + lawn.halfD + cT * 0.4, PROPS_QUAD.woodAlt, 0xb45309, 0.84, 1.0),
        makeTranslatedBox(cT, cH, d, lawn.x - lawn.halfW - cT * 0.4, cH * 0.5, lawn.z, PROPS_QUAD.woodAlt, 0xb45309, 0.84, 1.0),
        makeTranslatedBox(cT, cH, d, lawn.x + lawn.halfW + cT * 0.4, cH * 0.5, lawn.z, PROPS_QUAD.woodAlt, 0xb45309, 0.84, 1.0),
      );
    }
  }

  const rgBrickGeos: THREE.BufferGeometry[] = [];
  const rgPropsGeos: THREE.BufferGeometry[] = [];
  const rgFoliageGeos: THREE.BufferGeometry[] = [];
  for (const rg of LAYOUT.rooftopGardens) {
    const rw = rg.halfW * 2;
    const rd = rg.halfD * 2;
    rgBrickGeos.push(makeTiledBox(rw, 0.34, rd, rg.x, rg.y + 0.17, rg.z, BRICK_QUAD.brickTile, 1.4, 0.6, 0xe7d6c3));
    rgPropsGeos.push(makeTiledBox(rw + 0.10, 0.08, rd + 0.10, rg.x, rg.y + 0.38, rg.z, PROPS_QUAD.woodAlt, 1.4, 0.4, 0xfef3c7));
    rgFoliageGeos.push(makeTranslatedBox(rw - 0.14, 0.06, rd - 0.14, rg.x, rg.y + 0.38, rg.z, GROUND_QUAD.grass, 0x6f8e52, 0.86, 1.0));
    for (const bi of [-0.45, 0, 0.45]) {
      const bx = rg.x + (rg.halfW > rg.halfD ? bi : 0);
      const bz = rg.z + (rg.halfW > rg.halfD ? 0 : bi);
      rgFoliageGeos.push(
        finalizeSubGeo(
          new THREE.IcosahedronGeometry(0.24, 0).scale(1.15, 0.8, 1.15).translate(bx, rg.y + 0.55, bz),
          GROUND_QUAD.grass,
          bi === 0 ? 0x589454 : 0x6ca34c,
          0.82,
          1.0,
          rg.y + 0.38,
          0.35,
        ),
      );
      if (bi !== 0) {
        rgFoliageGeos.push(
          finalizeSubGeo(
            new THREE.IcosahedronGeometry(0.10, 0).translate(bx, rg.y + 0.72, bz),
            GROUND_QUAD.grass,
            rg.flowerTint,
            0.90,
            1.05,
            rg.y + 0.62,
            0.20,
          ),
        );
      }
    }
    // Corner dwarf potted cypress on walkable roof
    const sapX = rg.x + (rg.halfW > rg.halfD ? rg.halfW * 0.65 : 0);
    const sapZ = rg.z + (rg.halfW > rg.halfD ? 0 : rg.halfD * 0.65);
    rgFoliageGeos.push(
      finalizeSubGeo(
        new THREE.ConeGeometry(0.30, 0.96, 7).translate(sapX, rg.y + 0.92, sapZ),
        GROUND_QUAD.grass,
        0x4c8549,
        0.80,
        1.02,
        rg.y + 0.44,
        0.96,
      ),
    );
  }
  const mergedRgBrick = safeMerge(rgBrickGeos);
  if (mergedRgBrick) {
    const m = new THREE.Mesh(mergedRgBrick, brickMat);
    m.name = 'rooftop_garden_brick';
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }
  const mergedRgProps = safeMerge(rgPropsGeos);
  if (mergedRgProps) {
    const m = new THREE.Mesh(mergedRgProps, propsMat);
    m.name = 'rooftop_garden_props';
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }
  const mergedRgFoliage = safeMerge(rgFoliageGeos);
  if (mergedRgFoliage) {
    const m = new THREE.Mesh(mergedRgFoliage, groundMat);
    m.name = 'rooftop_garden_foliage';
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }

  // Re-merge essential props so curb planter borders are included cleanly (already above in staticEssentialPropsGeos, so place this BEFORE epMesh or add directly)
  const makeSpeciesGeos = (species: TreeSpecies): { trunk: THREE.BufferGeometry; canopy: THREE.BufferGeometry } => {
    if (species === 'cypress') {
      const trunk = safeMerge([
        finalizeSubGeo(new THREE.CylinderGeometry(0.14, 0.24, 1.9, 7).translate(0, 0.95, 0), PROPS_QUAD.woodAlt, 0x6b4226, 0.78, 0.95, 0, 1.9),
      ])!;
      const canopy = safeMerge([
        finalizeSubGeo(new THREE.ConeGeometry(0.98, 2.35, 8).translate(0, 2.55, 0), GROUND_QUAD.grass, 0xffffff, 0.78, 1.0, 1.38, 2.35),
        finalizeSubGeo(new THREE.ConeGeometry(0.76, 2.15, 8).translate(0, 3.85, 0), GROUND_QUAD.grass, 0xe2f5d8, 0.80, 1.02, 2.75, 2.15),
        finalizeSubGeo(new THREE.ConeGeometry(0.46, 1.55, 7).translate(0, 5.05, 0), GROUND_QUAD.grass, 0xf0fae8, 0.84, 1.04, 4.25, 1.55),
      ])!;
      return { trunk, canopy };
    }
    if (species === 'willow') {
      const trunk = safeMerge([
        finalizeSubGeo(new THREE.CylinderGeometry(0.20, 0.34, 2.35, 7).translate(0, 1.175, 0), PROPS_QUAD.woodAlt, 0x7c4d2b, 0.76, 0.95, 0, 2.35),
        finalizeSubGeo(new THREE.CylinderGeometry(0.10, 0.16, 1.15, 6).rotateZ(0.46).translate(-0.42, 2.35, 0.14), PROPS_QUAD.woodAlt, 0x8b5a2b, 0.80, 0.96, 1.8, 1.15),
        finalizeSubGeo(new THREE.CylinderGeometry(0.10, 0.16, 1.15, 6).rotateZ(-0.44).translate(0.42, 2.35, -0.14), PROPS_QUAD.woodAlt, 0x8b5a2b, 0.80, 0.96, 1.8, 1.15),
      ])!;
      const frondGeos: THREE.BufferGeometry[] = [
        finalizeSubGeo(new THREE.IcosahedronGeometry(1.42, 1).scale(1.22, 0.76, 1.22).translate(0, 3.55, 0), GROUND_QUAD.grass, 0xffffff, 0.80, 1.04, 2.5, 2.1),
      ];
      for (let fi = 0; fi < 6; fi++) {
        const ang = (fi / 6) * Math.PI * 2;
        frondGeos.push(
          finalizeSubGeo(
            new THREE.CylinderGeometry(0.28, 0.10, 1.75, 5).translate(Math.cos(ang) * 1.12, 2.45, Math.sin(ang) * 1.12),
            GROUND_QUAD.grass,
            0xeaf7dc,
            0.78,
            1.0,
            1.55,
            1.75,
          ),
        );
      }
      return { trunk, canopy: safeMerge(frondGeos)! };
    }
    // Oak (broad multi-lobe broadleaf crown)
    const trunk = safeMerge([
      finalizeSubGeo(new THREE.CylinderGeometry(0.20, 0.34, 2.3, 7).translate(0, 1.15, 0), PROPS_QUAD.woodAlt, 0x8b5a2b, 0.78, 0.96, 0, 2.3),
      finalizeSubGeo(new THREE.CylinderGeometry(0.32, 0.46, 0.42, 7).translate(0, 0.21, 0), PROPS_QUAD.woodAlt, 0x6b4226, 0.75, 0.90, 0, 0.42),
    ])!;
    const canopy = safeMerge([
      finalizeSubGeo(new THREE.IcosahedronGeometry(1.28, 1).scale(1.08, 0.88, 1.08).translate(0, 3.35, 0), GROUND_QUAD.grass, 0xffffff, 0.78, 1.04, 2.2, 2.2),
      finalizeSubGeo(new THREE.IcosahedronGeometry(0.92, 1).translate(0.72, 2.95, 0.42), GROUND_QUAD.grass, 0xe8f7de, 0.78, 1.02, 2.0, 1.9),
      finalizeSubGeo(new THREE.IcosahedronGeometry(0.88, 1).translate(-0.68, 3.05, -0.44), GROUND_QUAD.grass, 0xd8efc8, 0.78, 1.02, 2.1, 1.8),
      finalizeSubGeo(new THREE.IcosahedronGeometry(0.72, 1).translate(0.08, 4.10, -0.18), GROUND_QUAD.grass, 0xf2fae9, 0.82, 1.04, 3.4, 1.4),
    ])!;
    return { trunk, canopy };
  };

  for (const species of ['oak', 'cypress', 'willow'] as const) {
    const specs = LAYOUT.trees.filter((t) => t.species === species);
    if (specs.length === 0) continue;
    const { trunk, canopy } = makeSpeciesGeos(species);
    const trunkIm = new THREE.InstancedMesh(trunk, propsMat, specs.length);
    const canopyIm = new THREE.InstancedMesh(canopy, groundMat, specs.length);
    trunkIm.name = `trees_${species}_trunks`;
    canopyIm.name = `trees_${species}_canopies`;
    trunkIm.castShadow = true;
    trunkIm.receiveShadow = true;
    canopyIm.castShadow = true;
    canopyIm.receiveShadow = true;
    const col = new THREE.Color();
    specs.forEach((tr, idx) => {
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(0, tr.yaw, 0);
      dummy.scale.setScalar(tr.scale);
      dummy.updateMatrix();
      trunkIm.setMatrixAt(idx, dummy.matrix);
      canopyIm.setMatrixAt(idx, dummy.matrix);
      col.setHex(tr.tint);
      canopyIm.setColorAt(idx, col);
    });
    trunkIm.instanceMatrix.needsUpdate = true;
    canopyIm.instanceMatrix.needsUpdate = true;
    if (canopyIm.instanceColor) canopyIm.instanceColor.needsUpdate = true;
    root.add(trunkIm, canopyIm);
  }

  // Dedicated alpha-cutout procedural comic grass blade & wildflower textures (zero square edges!)
  const createTuftTex = (withFlower: boolean): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);

    const drawBlade = (baseX: number, tipX: number, tipY: number, width: number, fill: string) => {
      const ctrlX = (baseX + tipX) * 0.5 + (tipX > baseX ? -6 : 6);
      const ctrlY = (126 + tipY) * 0.5;
      ctx.beginPath();
      ctx.moveTo(baseX - width * 0.5, 128);
      ctx.quadraticCurveTo(ctrlX - width * 0.3, ctrlY, tipX, tipY);
      ctx.quadraticCurveTo(ctrlX + width * 0.3, ctrlY, baseX + width * 0.5, 128);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = '#334d27';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    };

    // 7 organic fanning curved grass blades with warm cel tips
    drawBlade(42, 10, 56, 15, '#739e4e');
    drawBlade(86, 118, 58, 15, '#739e4e');
    drawBlade(52, 26, 30, 16, '#84b05a');
    drawBlade(76, 102, 34, 16, '#84b05a');
    drawBlade(60, 48, 14, 15, '#96c268');
    drawBlade(70, 82, 18, 15, '#96c268');
    drawBlade(64, 63, 24, 18, '#a4cf74');

    if (withFlower) {
      // Cute 5-petal comic wildflower cluster at blade tips
      const drawBloom = (cx: number, cy: number, r: number) => {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#2d3748';
        ctx.lineWidth = 2;
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * r * 0.65, cy + Math.sin(a) * r * 0.65, r * 0.48, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
      };
      drawBloom(64, 24, 14);
      drawBloom(34, 48, 10);
      drawBloom(94, 52, 9);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  };

  const grassTuftTex = createTuftTex(false);
  const flowerTuftTex = createTuftTex(true);

  const windUniforms = {
    uWindTime: { value: 0 },
    uWindFocus: { value: new THREE.Vector2(0, 0) },
  };
  const makeWindMat = (tex: THREE.CanvasTexture, key: string): THREE.MeshToonMaterial => {
    const mat = createMangaToonMaterial({
      map: tex,
      vertexColors: true,
      halftoneStrength: 0,
      colorGrade: false,
      side: THREE.DoubleSide,
      alphaTest: 0.45,
    });
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = windUniforms.uWindTime;
      shader.uniforms.uWindFocus = windUniforms.uWindFocus;
      shader.vertexShader = `uniform float uWindTime;\nuniform vec2 uWindFocus;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `
        vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          float distFocus = length(instanceMatrix[3].xz - uWindFocus);
          float tuftScale = 1.0 - smoothstep(34.0, 48.0, distFocus);
          float tipWeight = clamp(position.y / 0.45, 0.0, 1.0);
          float phase = instanceMatrix[3].x * 0.45 + instanceMatrix[3].z * 0.37;
          float sway = sin(uWindTime * 2.6 + phase) * 0.085 * tipWeight * tuftScale;
          mvPosition.xyz *= tuftScale;
          mvPosition = instanceMatrix * mvPosition;
          mvPosition.x += sway;
          mvPosition.z += cos(uWindTime * 2.1 + phase * 1.3) * 0.048 * tipWeight * tuftScale;
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;
        `,
      );
    };
    return mat;
  };
  const windGrassMat = makeWindMat(grassTuftTex, 'manga_toon_wind_grass_cutout_v2');
  const windFlowerMat = makeWindMat(flowerTuftTex, 'manga_toon_wind_flower_cutout_v2');

  const FULL_UV: UVRect = [0, 0, 1, 1];
  const makeCrossTuftGeo = (isFlower: boolean): THREE.BufferGeometry => {
    const blades: THREE.BufferGeometry[] = [];
    const planeW = isFlower ? 0.50 : 0.46;
    const planeH = isFlower ? 0.48 : 0.38;
    const planes = isFlower ? 2 : 2;
    for (let bi = 0; bi < planes; bi++) {
      const ang = (bi / planes) * Math.PI + (isFlower ? 0.35 : 0);
      const g = new THREE.PlaneGeometry(planeW, planeH, 1, 1);
      g.translate(0, planeH * 0.5, 0);
      g.rotateY(ang);
      blades.push(finalizeSubGeo(g, FULL_UV, 0xffffff, 0.86, 1.04, 0, planeH));
    }
    return safeMerge(blades)!;
  };

  const grassTufts = LAYOUT.grassTufts.filter((t) => !t.isFlower);
  const flowerTufts = LAYOUT.grassTufts.filter((t) => t.isFlower);
  const windTuftPools: Array<{ mesh: THREE.InstancedMesh; maxCount: number }> = [];

  if (grassTufts.length > 0) {
    const gGeo = makeCrossTuftGeo(false);
    const gMesh = new THREE.InstancedMesh(gGeo, windGrassMat, grassTufts.length);
    gMesh.name = 'grass_tufts_instanced';
    gMesh.castShadow = false;
    gMesh.receiveShadow = true;
    const col = new THREE.Color();
    grassTufts.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      gMesh.setMatrixAt(idx, dummy.matrix);
      col.setHex(0xedf7dd).lerp(new THREE.Color(t.tint), 0.25);
      gMesh.setColorAt(idx, col);
    });
    gMesh.instanceMatrix.needsUpdate = true;
    if (gMesh.instanceColor) gMesh.instanceColor.needsUpdate = true;
    gMesh.computeBoundingSphere();
    root.add(gMesh);
    windTuftPools.push({ mesh: gMesh, maxCount: grassTufts.length });
  }
  if (flowerTufts.length > 0) {
    const fGeo = makeCrossTuftGeo(true);
    const fMesh = new THREE.InstancedMesh(fGeo, windFlowerMat, flowerTufts.length);
    fMesh.name = 'wildflower_tufts_instanced';
    fMesh.castShadow = false;
    fMesh.receiveShadow = true;
    const col = new THREE.Color();
    flowerTufts.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();
      fMesh.setMatrixAt(idx, dummy.matrix);
      col.setHex(0xffffff).lerp(new THREE.Color(t.tint), 0.35);
      fMesh.setColorAt(idx, col);
    });
    fMesh.instanceMatrix.needsUpdate = true;
    if (fMesh.instanceColor) fMesh.instanceColor.needsUpdate = true;
    fMesh.computeBoundingSphere();
    root.add(fMesh);
    windTuftPools.push({ mesh: fMesh, maxCount: flowerTufts.length });
  }

  // --- 9. Scenic West Elevated Rail Viaduct & Passing Train (Textured via propsMat) ---
  const tx = LAYOUT.trainLine.x;
  const ty = LAYOUT.trainLine.y;
  staticEssentialPropsGeos.push(makeTiledBox(2.8, 0.4, 156, tx, ty - 0.2, 0, PROPS_QUAD.steel, 2.8, 1.0, 0x64748b, 0.84, 1.0));
  for (let pz = -70; pz <= 70; pz += 14) {
    staticEssentialPropsGeos.push(makeTranslatedBox(0.9, ty - 0.2, 0.9, tx, (ty - 0.2) * 0.5, pz, PROPS_QUAD.steel, 0x475569, 0.84, 1.0));
  }
  const mergedEssentialProps = safeMerge(staticEssentialPropsGeos);
  if (mergedEssentialProps) {
    const epMesh = new THREE.Mesh(mergedEssentialProps, propsMat);
    epMesh.name = 'viaduct_and_crates';
    epMesh.castShadow = true;
    epMesh.receiveShadow = true;
    root.add(epMesh);
  }

  const trainGroup = new THREE.Group();
  trainGroup.name = 'scenic_train';
  const trainCarGeos: THREE.BufferGeometry[] = [];
  for (let c = -1; c <= 1; c++) {
    trainCarGeos.push(
      finalizeSubGeo(new THREE.BoxGeometry(2.3, 2.2, 8.6).translate(0, 1.2, c * 9.5), PROPS_QUAD.steel, 0x0284c7, 0.84, 1.0, 0.1, 2.2),
      finalizeSubGeo(new THREE.BoxGeometry(2.36, 0.35, 8.65).translate(0, 1.35, c * 9.5), PROPS_QUAD.stuccoTrim, 0xfacc15, 0.92, 1.0, 1.17, 0.35),
      finalizeSubGeo(new THREE.BoxGeometry(2.34, 0.56, 6.8).translate(0, 1.75, c * 9.5), PROPS_QUAD.slate, 0x1e293b, 0.86, 1.0, 1.47, 0.56),
    );
  }
  const mergedTrain = safeMerge(trainCarGeos);
  if (mergedTrain) {
    const tcMesh = new THREE.Mesh(mergedTrain, propsMat);
    tcMesh.name = 'scenic_train_cars';
    tcMesh.castShadow = true;
    trainGroup.add(tcMesh);
  }
  trainGroup.position.set(tx, ty, LAYOUT.trainLine.minZ - 20);
  trainGroup.visible = false;
  root.add(trainGroup);

  // Static matrix freeze: update once and stop recomputing static transforms every frame
  root.traverse((obj) => {
    if (obj === trainGroup || obj.parent === trainGroup) return;
    if ((obj as THREE.Mesh).isMesh || (obj as THREE.LOD).isLOD) {
      obj.updateMatrix();
      obj.matrixAutoUpdate = false;
    }
  });
  for (const entry of instancedPools) {
    entry.mesh.computeBoundingSphere();
  }

  scene.add(root);

  let activePreset: GraphicsPreset = 'high';
  let trainEnabled = true;
  let adaptiveLodScale = 1.0;
  let adaptivePropScale = 1.0;
  let lastRingPulseAt = -1;

  const syncPresetAndAdaptive = () => {
    const cfg = MAP_CONFIG.graphicsPresets[activePreset];
    const effLodBias = cfg.lodBias * adaptiveLodScale;
    for (const lod of chunkLods) {
      if (lod.levels.length >= 3) {
        lod.levels[1].distance = MAP_CONFIG.lodDistances.lod0Max * effLodBias;
        lod.levels[2].distance = MAP_CONFIG.lodDistances.lod1Max * effLodBias;
      }
    }
    const effPropDensity = cfg.propDensity * adaptivePropScale;
    for (const entry of instancedPools) {
      entry.mesh.count = entry.essential
        ? entry.maxCount
        : Math.max(1, Math.round(entry.maxCount * effPropDensity));
    }
    const baseTuft = activePreset === 'low' ? 0.48 : activePreset === 'medium' ? 0.78 : 1.0;
    const effTuft = baseTuft * adaptivePropScale;
    for (const tp of windTuftPools) {
      tp.mesh.count = Math.max(1, Math.round(tp.maxCount * effTuft));
    }
    trainEnabled = cfg.enableTrain;
    if (!trainEnabled) trainGroup.visible = false;
  };

  const applyGraphicsPreset = (preset: GraphicsPreset) => {
    activePreset = preset;
    adaptiveLodScale = 1.0;
    adaptivePropScale = 1.0;
    syncPresetAndAdaptive();
  };

  const setAdaptiveMultipliers = (lodScale: number, propDensityScale: number) => {
    const nl = Math.max(0.5, Math.min(1.0, lodScale));
    const np = Math.max(0.45, Math.min(1.0, propDensityScale));
    if (Math.abs(nl - adaptiveLodScale) < 0.01 && Math.abs(np - adaptivePropScale) < 0.01) return;
    adaptiveLodScale = nl;
    adaptivePropScale = np;
    syncPresetAndAdaptive();
  };

  const instColor = new THREE.Color();
  let lastVaultKey = '';
  const setActiveVaults = (activeIndices: number[], mySafeSlotIndex: number | null) => {
    const key = `${activeIndices.join(',')}|${mySafeSlotIndex ?? 'none'}`;
    if (key === lastVaultKey) return;
    lastVaultKey = key;

    const activeSet = new Set(activeIndices);
    let neutralCount = 0;
    let activeCount = 0;
    activeVaultList = [];

    for (const v of LAYOUT.vaults) {
      if (activeSet.has(v.vaultNumber)) {
        dummy.position.set(v.safeX, 0.046, v.safeZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(v.padRadius, 1, v.padRadius);
        dummy.updateMatrix();
        activePadMesh.setMatrixAt(activeCount, dummy.matrix);

        const isMine = mySafeSlotIndex !== null && v.slotIndex === mySafeSlotIndex;
        instColor.setHex(isMine ? 0x22c55e : 0x38bdf8);
        activePadMesh.setColorAt(activeCount, instColor);
        activeRingMesh.setColorAt(activeCount, instColor);

        dummy.position.set(v.safeX, 0.052, v.safeZ);
        dummy.updateMatrix();
        activeRingMesh.setMatrixAt(activeCount, dummy.matrix);

        activeVaultList.push(v);
        activeCount++;
      } else {
        dummy.position.set(v.safeX, 0.042, v.safeZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(v.padRadius, 1, v.padRadius);
        dummy.updateMatrix();
        neutralPadMesh.setMatrixAt(neutralCount, dummy.matrix);
        neutralCount++;
      }
    }
    neutralPadMesh.count = neutralCount;
    neutralPadMesh.instanceMatrix.needsUpdate = true;
    activePadMesh.count = activeCount;
    activePadMesh.instanceMatrix.needsUpdate = true;
    if (activePadMesh.instanceColor) activePadMesh.instanceColor.needsUpdate = true;
    activeRingMesh.count = activeCount;
    activeRingMesh.instanceMatrix.needsUpdate = true;
    if (activeRingMesh.instanceColor) activeRingMesh.instanceColor.needsUpdate = true;
  };

  applyGraphicsPreset(activePreset);
  setActiveVaults([2, 6], null);

  const update = (
    dt: number,
    elapsed: number,
    camera: THREE.Camera,
    playerPos?: { x: number; z: number } | null,
  ) => {
    void dt;
    windUniforms.uWindTime.value = elapsed;
    const fx = playerPos ? playerPos.x : camera.position.x;
    const fz = playerPos ? playerPos.z : camera.position.z;
    windUniforms.uWindFocus.value.set(fx, fz);

    for (const lod of chunkLods) {
      lod.update(camera);
    }

    if (activeVaultList.length > 0 && elapsed - lastRingPulseAt >= 0.05) {
      lastRingPulseAt = elapsed;
      for (let i = 0; i < activeVaultList.length; i++) {
        const v = activeVaultList[i];
        const pulse = (1 + Math.sin(elapsed * 3.6 + v.vaultNumber) * 0.04) * v.padRadius;
        dummy.position.set(v.safeX, 0.052, v.safeZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(pulse, 1, pulse);
        dummy.updateMatrix();
        activeRingMesh.setMatrixAt(i, dummy.matrix);
      }
      activeRingMesh.instanceMatrix.needsUpdate = true;
    }

    if (trainEnabled) {
      const cyclePos = elapsed % MAP_CONFIG.trainCycleSec;
      if (cyclePos <= MAP_CONFIG.trainPassDurationSec) {
        const t = cyclePos / MAP_CONFIG.trainPassDurationSec;
        trainGroup.visible = true;
        trainGroup.position.z = THREE.MathUtils.lerp(LAYOUT.trainLine.minZ - 20, LAYOUT.trainLine.maxZ + 20, t);
      } else {
        trainGroup.visible = false;
      }
    }
  };

  let cachedAnchorReport: AnchorValidationReport | null = null;
  const getAnchorReport = (): AnchorValidationReport => {
    cachedAnchorReport ??= anchorTracker.validate();
    return cachedAnchorReport;
  };

  const getGreenCoverage = () => measureGreenCoveragePct();

  const auditPlaceholders = (): { placeholderCount: number; flaggedMeshes: string[] } => {
    const flaggedMeshes: string[] = [];
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.Line).isLine) return;
      if (m.name === 'trampoline_outlines') return;
      const matsArr = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of matsArr) {
        if (!mat || mat.side === THREE.BackSide) continue;
        const stdMat = mat as THREE.MeshStandardMaterial;
        if (!stdMat.map) {
          flaggedMeshes.push(m.name || `unnamed_mesh_${m.id}`);
        }
      }
    });
    return {
      placeholderCount: flaggedMeshes.length,
      flaggedMeshes,
    };
  };

  const dispose = () => {
    vaultMedallionTex.dispose();
    vaultRingTex.dispose();
    bulbGlowTex.dispose();
    grassTuftTex.dispose();
    flowerTuftTex.dispose();
    windGrassMat.dispose();
    windFlowerMat.dispose();
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
    scene.remove(root);
  };

  return {
    root,
    update,
    setActiveVaults,
    applyGraphicsPreset,
    setAdaptiveMultipliers,
    getAnchorReport,
    getGreenCoverage,
    auditPlaceholders,
    dispose,
  };
}
