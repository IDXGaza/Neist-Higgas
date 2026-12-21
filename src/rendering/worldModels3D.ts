import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ArenaPropKind } from '../game/arenaMap';
import { ItemId, SkinId, TrophyId } from '../types/game';
import {
  addInvertedHullOutline,
  countObjectTriangles,
  createMangaToonMaterial,
} from './toonMaterials';
import { CharacterRig, createCharacterRig } from './character3D';

export interface Safe3DModel {
  root: THREE.Group;
  bodyMesh: THREE.Mesh;
  doorPivot: THREE.Group;
  doorFaceMesh: THREE.Mesh;
  dialPivot: THREE.Group;
  handlePivot: THREE.Group;
  crackStages: THREE.Object3D[];
  innerTrophyPivot: THREE.Group;
  lockMesh: THREE.Group;
  lockMat: THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
  accentMat: THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
  signMesh: THREE.Mesh;
  signCanvas: HTMLCanvasElement | null;
  signTex: THREE.CanvasTexture | null;
  doorOpenAngle: number;
  lastHpRatio: number;
  lastOpen: boolean;
  lastLockStage: number;
  triangleCount: number;
}

export interface SafeEnclosure3DModel {
  root: THREE.Group;
  crateMesh: THREE.Mesh;
  accentMat: THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
  crackStages: THREE.Object3D[];
  hpFillMesh: THREE.Mesh;
  hpFillMat: THREE.MeshBasicMaterial;
  triangleCount: number;
}

let cachedSmokeCloudTex: THREE.CanvasTexture | null = null;
function getSmokeCloudTexture(): THREE.CanvasTexture | null {
  if (cachedSmokeCloudTex) return cachedSmokeCloudTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#141a29';
  ctx.fillRect(0, 0, 256, 256);

  // Soft overlapping smoke billows + wispy manga swirl highlights (tiled seamlessly across 256x256)
  for (let i = 0; i < 40; i++) {
    const px = ((i * 73) % 256);
    const py = ((i * 137) % 256);
    const r = 28 + (i % 5) * 12;
    const bright = i % 3 === 0 ? 'rgba(100,116,139,0.52)' : i % 2 === 0 ? 'rgba(51,65,85,0.65)' : 'rgba(15,23,42,0.78)';
    for (const ox of [-256, 0, 256]) {
      for (const oy of [-256, 0, 256]) {
        const cx = px + ox;
        const cy = py + oy;
        if (cx + r < 0 || cx - r > 256 || cy + r < 0 || cy - r > 256) continue;
        const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
        g.addColorStop(0, bright);
        g.addColorStop(0.65, 'rgba(30,41,59,0.35)');
        g.addColorStop(1, 'rgba(15,23,42,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Soft swirling manga smoke arcs (centered safely away from seam borders)
  ctx.strokeStyle = 'rgba(148,163,184,0.22)';
  ctx.lineWidth = 4;
  for (let k = 0; k < 12; k++) {
    ctx.beginPath();
    const sx = 44 + ((k * 43) % 168);
    const sy = 44 + ((k * 61) % 168);
    ctx.arc(sx, sy, 20 + (k % 3) * 8, 0.2, 2.3);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  cachedSmokeCloudTex = tex;
  return tex;
}

let cachedSecurityPlinthTex: THREE.CanvasTexture | null = null;
function getSecurityPlinthTexture(): THREE.CanvasTexture | null {
  if (cachedSecurityPlinthTex) return cachedSecurityPlinthTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 256, 256);
  // Crisp comic riveted steel deck plates + subtle hazard stripe border
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 248);
  ctx.fillStyle = '#475569';
  ctx.fillRect(16, 16, 224, 168);
  // Rivets
  ctx.fillStyle = '#94a3b8';
  for (let rx = 28; rx <= 228; rx += 40) {
    ctx.beginPath();
    ctx.arc(rx, 28, 4, 0, Math.PI * 2);
    ctx.arc(rx, 172, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Caution chevron band along bottom strip
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 196, 256, 56);
  ctx.fillStyle = '#1e293b';
  for (let x = -64; x < 320; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 252);
    ctx.lineTo(x + 18, 252);
    ctx.lineTo(x + 36, 196);
    ctx.lineTo(x + 18, 196);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 196);
  ctx.lineTo(256, 196);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  cachedSecurityPlinthTex = tex;
  return tex;
}

function createToonBox(
  w: number,
  h: number,
  d: number,
  color: number,
  map: THREE.Texture | null = null,
  outline = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    createMangaToonMaterial({ color, map }),
  );
  if (outline > 0) addInvertedHullOutline(m, outline);
  return m;
}

/**
 * Builds a 3D trophy model (<= 500 triangles including outlines).
 */
export function createTrophy3DModel(trophyId: TrophyId): THREE.Group {
  const group = new THREE.Group();
  const darkM = createMangaToonMaterial({ color: 0x1e293b });

  switch (trophyId) {
    case 'trophy_gold': {
      const goldM = createMangaToonMaterial({ color: 0xfacc15 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.14, 8), darkM);
      base.position.y = 0.07;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.24, 8), goldM);
      stem.position.y = 0.24;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.14, 0.34, 8), goldM);
      cup.position.y = 0.5;
      addInvertedHullOutline(cup, 0.024);
      const handleL = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.03, 5, 8), goldM);
      handleL.position.set(-0.26, 0.5, 0);
      const handleR = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.03, 5, 8), goldM);
      handleR.position.set(0.26, 0.5, 0);
      group.add(base, stem, cup, handleL, handleR);
      break;
    }

    case 'trophy_underpants': {
      const redM = createMangaToonMaterial({ color: 0xef4444 });
      const bandM = createMangaToonMaterial({ color: 0xfde047 });
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.28), bandM);
      band.position.y = 0.48;
      addInvertedHullOutline(band, 0.022);
      const brief = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.14, 0.32, 6), redM);
      brief.position.y = 0.26;
      addInvertedHullOutline(brief, 0.024);
      const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), bandM);
      badge.position.set(0, 0.3, 0.22);
      group.add(band, brief, badge);
      break;
    }

    case 'trophy_duck': {
      const duckM = createMangaToonMaterial({ color: 0xfde047 });
      const beakM = createMangaToonMaterial({ color: 0xf97316 });
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), duckM);
      body.scale.set(1.2, 0.88, 1);
      body.position.y = 0.24;
      addInvertedHullOutline(body, 0.022);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 7, 5), duckM);
      head.position.set(0.14, 0.48, 0);
      addInvertedHullOutline(head, 0.02);
      const beak = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.07, 0.14), beakM);
      beak.position.set(0.32, 0.45, 0);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.42), duckM);
      wing.position.set(-0.04, 0.27, 0);
      group.add(body, head, beak, wing);
      break;
    }

    case 'trophy_sandwich': {
      const breadM = createMangaToonMaterial({ color: 0xd97706 });
      const lettuceM = createMangaToonMaterial({ color: 0x22c55e });
      const cheeseM = createMangaToonMaterial({ color: 0xfacc15 });
      const meatM = createMangaToonMaterial({ color: 0xb91c1c });

      const bot = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.1, 0.46), breadM);
      bot.position.y = 0.14;
      const meat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.48), meatM);
      meat.position.y = 0.23;
      const cheese = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.05, 0.5), cheeseM);
      cheese.position.y = 0.3;
      cheese.rotation.y = 0.14;
      const letc = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.06, 0.5), lettuceM);
      letc.position.y = 0.36;
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, 0.46), breadM);
      top.position.y = 0.45;
      addInvertedHullOutline(top, 0.022);
      group.add(bot, meat, cheese, letc, top);
      break;
    }

    case 'trophy_disco': {
      const ballM = createMangaToonMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.25 });
      const crownM = createMangaToonMaterial({ color: 0xfacc15 });
      const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), ballM);
      ball.position.y = 0.34;
      addInvertedHullOutline(ball, 0.022);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.14, 6), crownM);
      crown.position.y = 0.65;
      group.add(ball, crown);
      break;
    }
  }

  return group;
}

/**
 * 3D Loot Carrier Overhead Marker (NO billboarding - spins in 3D above the thief).
 */
export function createLootCarrierMarker3D(trophyId: TrophyId): THREE.Group {
  const g = new THREE.Group();
  const ringM = createMangaToonMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.35,
  });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.06, 5, 10), ringM);
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 0.05;
  const trophy = createTrophy3DModel(trophyId);
  trophy.scale.setScalar(0.85);
  trophy.position.y = 0.12;
  g.add(halo, trophy);
  return g;
}

export function createGluePuddle3D(radius = 5.0): THREE.Group {
  const g = new THREE.Group();
  const limeM = createMangaToonMaterial({
    color: 0x84cc16,
    emissive: 0x4d7c0f,
    emissiveIntensity: 0.35,
  });
  const puddle = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.05, 0.08, 24), limeM);
  puddle.position.y = 0.04;
  g.add(puddle);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const blobR = radius * (0.8 + 0.15 * Math.sin(i * 3));
    const blob = new THREE.Mesh(new THREE.SphereGeometry(0.35, 6, 5), limeM);
    blob.position.set(Math.sin(ang) * blobR, 0.06, Math.cos(ang) * blobR);
    blob.scale.set(1.4, 0.3, 1.4);
    g.add(blob);
  }
  return g;
}

export function createHomingPickle3D(): THREE.Group {
  const g = new THREE.Group();
  const pickleM = createMangaToonMaterial({
    color: 0x15803d,
    emissive: 0x166534,
    emissiveIntensity: 0.4,
  });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.9, 8), pickleM);
  body.rotation.x = Math.PI / 2;
  addInvertedHullOutline(body, 0.02);
  const capF = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 5), pickleM);
  capF.position.z = 0.45;
  const capB = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), pickleM);
  capB.position.z = -0.45;
  const bumpM = createMangaToonMaterial({ color: 0x4ade80 });
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 4, 3), bumpM);
    b.position.set(Math.sin(ang) * 0.2, Math.cos(ang) * 0.2, (i - 2) * 0.16);
    g.add(b);
  }
  g.add(body, capF, capB);
  return g;
}

/**
 * Wizard Cone Pop trap: faint translucent 3D traffic cone with pulsing wireframe outline.
 */
export function createConeTrap3D(): THREE.Group {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshBasicMaterial({
    color: 0x3b82f6,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
  });

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.1, 1.05), baseMat);
  base.position.y = 0.05;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.25, 8), coneMat);
  cone.position.y = 0.72;

  const pulseRing = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.22, 24),
    new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  pulseRing.rotation.x = -Math.PI / 2;
  pulseRing.position.y = 0.04;
  pulseRing.name = 'pulseRing';

  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(cone.geometry),
    new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.85 }),
  );
  outline.position.copy(cone.position);

  g.add(base, cone, outline, pulseRing);
  return g;
}

/**
 * Pure 3D effect meshes for active character abilities (no billboards).
 */
export function createAbilityEffect3D(
  kind:
    | 'noodle_leap'
    | 'shadow_dash'
    | 'rattle_bash'
    | 'flex_guard'
    | 'tongue_snatch'
    | 'item_copier',
  colorHex: string | number,
): THREE.Group {
  const g = new THREE.Group();
  const col = new THREE.Color(colorHex);

  if (kind === 'noodle_leap') {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 1.35, 22),
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.12;
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.95, 1.6, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    cone.position.y = 0.85;
    g.add(ring, cone);
  } else if (kind === 'tongue_snatch') {
    const beamColor = 0xf472b6;
    const beamGeo = new THREE.CylinderGeometry(0.08, 0.08, 1, 8);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, 0.5);
    const beam = new THREE.Mesh(
      beamGeo,
      createMangaToonMaterial({
        color: beamColor,
        emissive: beamColor,
        emissiveIntensity: 0.4,
      }),
    );
    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 8, 6),
      createMangaToonMaterial({
        color: 0xec4899,
        emissive: beamColor,
        emissiveIntensity: 0.35,
      }),
    );
    tip.position.z = 1;
    g.add(beam, tip);
  } else if (kind === 'shadow_dash') {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 1.35, 20),
      new THREE.MeshBasicMaterial({
        color: 0xa855f7,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    g.add(ring);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.4, 7, 5),
        createMangaToonMaterial({ color: i % 2 === 0 ? 0x334155 : 0xa855f7 }),
      );
      puff.position.set(Math.cos(a) * 0.7, 0.6 + (i % 2) * 0.35, Math.sin(a) * 0.7);
      g.add(puff);
    }
  } else if (kind === 'rattle_bash') {
    const shieldWedge = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.35, 1.5, 10, 1, true, -0.9, 1.8),
      new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    shieldWedge.position.y = 0.95;
    shieldWedge.rotation.y = Math.PI;
    g.add(shieldWedge);
  } else if (kind === 'flex_guard') {
    // Sonic Quack expanding circular acoustic shockwave (unit base scaled to ae.radius = 6u)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.76, 1.0, 28),
      new THREE.MeshBasicMaterial({
        color: 0xf472b6,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.16;
    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.58, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.22;
    const dome = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.0, 1.4, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    dome.position.y = 0.72;
    g.add(ring, innerRing, dome);
  } else if (kind === 'item_copier') {
    const pulseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.35, 24),
      new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    pulseRing.rotation.x = -Math.PI / 2;
    pulseRing.position.y = 0.12;
    const holoCube = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.45, 0.45),
      createMangaToonMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 0.4 }),
    );
    holoCube.position.y = 1.85;
    g.add(pulseRing, holoCube);
  }

  return g;
}


let cachedNeonBoxTex: THREE.CanvasTexture | null = null;

export function getNeonItemBoxTexture(): THREE.CanvasTexture {
  if (cachedNeonBoxTex) return cachedNeonBoxTex;
  const doc = typeof document !== 'undefined' ? document : ({ createElement: () => ({ getContext: () => null }) } as any);
  const c = doc.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D | null;
  if (!ctx || typeof ctx.createLinearGradient !== 'function') {
    cachedNeonBoxTex = new THREE.CanvasTexture(c);
    return cachedNeonBoxTex;
  }

  // 1. Rich cobalt-teal to deep slate-indigo comic gradient (readable against brick & plaza cobbles)
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#06b6d4');
  grad.addColorStop(0.5, '#1d4ed8');
  grad.addColorStop(1, '#1e1b4b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // 2. Subtle comic diagonal sheen highlight band (clean, no noisy dots)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.beginPath();
  ctx.moveTo(0, 340);
  ctx.lineTo(340, 0);
  ctx.lineTo(440, 0);
  ctx.lineTo(0, 440);
  ctx.closePath();
  ctx.fill();

  // 3. Crisp dark ink outer border & warm gold inner bezel
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 36;
  ctx.strokeRect(18, 18, 476, 476);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 14;
  ctx.strokeRect(44, 44, 424, 424);

  // 4. Bold centered gold Question Mark ('?')
  ctx.font = '900 285px Impact, Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Crisp comic drop shadow + thick dark ink border
  ctx.fillStyle = '#0f172a';
  ctx.fillText('?', 266, 272);
  ctx.lineWidth = 34;
  ctx.strokeStyle = '#0f172a';
  ctx.strokeText('?', 256, 258);

  // Golden gradient fill
  const goldGrad = ctx.createLinearGradient(0, 115, 0, 395);
  goldGrad.addColorStop(0, '#fef08a');
  goldGrad.addColorStop(0.42, '#facc15');
  goldGrad.addColorStop(1, '#ea580c');
  ctx.fillStyle = goldGrad;
  ctx.fillText('?', 256, 258);

  // Clean specular highlight arc
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(256, 190, 44, -Math.PI * 0.72, -Math.PI * 0.14);
  ctx.stroke();

  cachedNeonBoxTex = new THREE.CanvasTexture(c);
  cachedNeonBoxTex.colorSpace = THREE.SRGBColorSpace;
  return cachedNeonBoxTex;
}

function colorizeBoxGeo(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
  }
  const count = g.getAttribute('position').count;
  const col = new THREE.Color(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv' && attr !== 'color') {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

export function createItemBoxCoreGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1.32, 1.32, 1.32);
}

export function createItemBoxFrameGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const railSpan = 1.12;
  const railThick = 0.14;
  const edgeOffset = 0.68;

  // 4 horizontal X rails, 4 horizontal Z rails, 4 vertical Y pillars (butt cleanly into 0.24 corner caps at +-0.56)
  for (const a of [-edgeOffset, edgeOffset]) {
    for (const b of [-edgeOffset, edgeOffset]) {
      parts.push(colorizeBoxGeo(new THREE.BoxGeometry(railSpan, railThick, railThick).translate(0, a, b), 0x1e293b));
      parts.push(colorizeBoxGeo(new THREE.BoxGeometry(railThick, railThick, railSpan).translate(a, b, 0), 0x1e293b));
      parts.push(colorizeBoxGeo(new THREE.BoxGeometry(railThick, railSpan, railThick).translate(a, 0, b), 0x1e293b));
    }
  }

  // 8 bold gold corner brackets
  for (const sx of [-edgeOffset, edgeOffset]) {
    for (const sy of [-edgeOffset, edgeOffset]) {
      for (const sz of [-edgeOffset, edgeOffset]) {
        parts.push(colorizeBoxGeo(new THREE.BoxGeometry(0.24, 0.24, 0.24).translate(sx, sy, sz), 0xfacc15));
      }
    }
  }

  return mergeGeometries(parts, false) ?? new THREE.BoxGeometry(1.56, 1.56, 1.56);
}

/**
 * Builds a 3D Item Box crate: recessed "?" glowing core inside an armored slate-and-gold
 * corner-capped frame + ground beacon ring (412 tris total, zero coplanar Z-fighting).
 */
export function createItemBox3DModel(_crateTex: THREE.Texture | null): THREE.Group {
  const g = new THREE.Group();

  const neonTex = getNeonItemBoxTexture();
  const boxMat = createMangaToonMaterial({
    color: 0xffffff,
    map: neonTex,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.16,
  });
  const boxMesh = new THREE.Mesh(createItemBoxCoreGeometry(), boxMat);
  boxMesh.position.y = 1.15;
  g.add(boxMesh);

  const frameMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const frameMesh = new THREE.Mesh(createItemBoxFrameGeometry(), frameMat);
  frameMesh.position.y = 1.15;
  g.add(frameMesh);

  // Glowing ground ring (radius 1.18)
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x06b6d4,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const groundRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.055, 5, 16), ringMat);
  groundRing.rotation.x = Math.PI / 2;
  groundRing.position.y = 0.04;
  g.add(groundRing);

  (g as THREE.Group & { userData: Record<string, unknown> }).userData = {
    boxMesh,
    frameMesh,
    groundRing,
  };

  return g;
}

/**
 * Builds all 12 heist items in 3D (<= 500 tris each), plus Ninja single 18u dark 'smoke' sphere.
 */
export function createItem3DModel(
  itemId: ItemId | 'banana' | 'dynamite' | 'smoke' | 'decoy' | 'glue_bottle' | 'glue_puddle',
  skinId: SkinId = 'char_1',
): THREE.Group {
  const g = new THREE.Group();

  switch (itemId) {
    case 'banana':
    case 'banana_peel': {
      const yelM = createMangaToonMaterial({ color: 0xfacc15 });
      const tipM = createMangaToonMaterial({ color: 0x713f12 });
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.09, 0.16, 6), tipM);
      hub.position.y = 0.2;
      g.add(hub);
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const petal = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.44), yelM);
        petal.position.set(Math.sin(ang) * 0.2, 0.08, Math.cos(ang) * 0.2);
        petal.rotation.y = ang;
        petal.rotation.x = 0.28;
        addInvertedHullOutline(petal, 0.018);
        const spot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.08), tipM);
        spot.position.set(Math.sin(ang) * 0.28, 0.06, Math.cos(ang) * 0.28);
        spot.rotation.y = ang;
        g.add(petal, spot);
      }
      break;
    }

    case 'dynamite': {
      const redM = createMangaToonMaterial({ color: 0xf97316 });
      const tapeM = createMangaToonMaterial({ color: 0x111118 });
      const sparkM = createMangaToonMaterial({ color: 0xfde047, emissive: 0xf97316, emissiveIntensity: 0.7 });
      for (const [ox, oz] of [
        [-0.09, 0],
        [0.09, 0],
        [0, 0.09],
      ]) {
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.56, 6), redM);
        stick.position.set(ox, 0.28, oz);
        addInvertedHullOutline(stick, 0.016);
        g.add(stick);
      }
      const strapBot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 8), tapeM);
      strapBot.position.y = 0.16;
      const strapTop = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 8), tapeM);
      strapTop.position.y = 0.4;
      const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.22, 5), tapeM);
      fuse.position.y = 0.64;
      fuse.rotation.z = 0.2;
      const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), sparkM);
      spark.name = 'dynamiteSpark';
      spark.position.set(-0.04, 0.76, 0);
      g.add(strapBot, strapTop, fuse, spark);
      break;
    }

    case 'smoke': {
      // Ninja 3-slide passive: textured 18u-diameter (radius 9.0) billowing dark smoke cloud
      const smokeTex = getSmokeCloudTexture();
      const outerMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x0f172a,
        emissiveIntensity: 0.45,
        roughness: 0.96,
        metalness: 0.0,
        map: smokeTex,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        side: THREE.FrontSide,
      });
      const outerShell = new THREE.Mesh(new THREE.SphereGeometry(9.0, 10, 7), outerMat);
      outerShell.name = 'smokeSphere';
      outerShell.position.set(0, 2.2, 0);

      const innerMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: 0x090d16,
        emissiveIntensity: 0.55,
        roughness: 1.0,
        metalness: 0.0,
        map: smokeTex,
        transparent: true,
        opacity: 0.90,
        depthWrite: false,
        side: THREE.FrontSide,
      });
      const innerCore = new THREE.Mesh(new THREE.SphereGeometry(7.5, 9, 6), innerMat);
      innerCore.name = 'smokeInner';
      innerCore.position.set(0, 2.1, 0);

      // Smooth untextured BackSide fog veil so players inside see murky smoke without UV stripes
      const interiorMat = new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: 0x0f172a,
        emissiveIntensity: 0.65,
        roughness: 1.0,
        metalness: 0.0,
        transparent: true,
        opacity: 0.80,
        depthWrite: false,
        side: THREE.BackSide,
      });
      const interiorVeil = new THREE.Mesh(new THREE.SphereGeometry(8.7, 10, 6), interiorMat);
      interiorVeil.name = 'smokeInterior';
      interiorVeil.position.set(0, 2.2, 0);

      const puffsGroup = new THREE.Group();
      puffsGroup.name = 'smokePuffs';
      puffsGroup.position.set(0, 1.9, 0);
      const puffMat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        emissive: 0x1e293b,
        emissiveIntensity: 0.4,
        roughness: 0.95,
        map: smokeTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(2.7, 0), puffMat);
        puff.position.set(Math.cos(ang) * 6.5, (i % 2 === 0 ? 0.6 : -0.4), Math.sin(ang) * 6.5);
        puffsGroup.add(puff);
      }

      const floorDisc = new THREE.Mesh(
        new THREE.CircleGeometry(9.0, 16),
        new THREE.MeshBasicMaterial({
          color: 0x1e293b,
          map: smokeTex,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      floorDisc.name = 'smokeFloor';
      floorDisc.rotation.x = -Math.PI / 2;
      floorDisc.position.y = 0.05;
      g.add(interiorVeil, innerCore, outerShell, puffsGroup, floorDisc);
      break;
    }

    case 'lockpick': {
      const metalM = createMangaToonMaterial({ color: 0xe2e8f0 });
      const brassM = createMangaToonMaterial({ color: 0xfacc15 });
      const handleM = createMangaToonMaterial({ color: 0x1e293b });
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.34, 0.08), handleM);
      grip.position.set(-0.03, 0.18, 0);
      addInvertedHullOutline(grip, 0.016);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.07, 6), brassM);
      collar.position.set(-0.03, 0.38, 0);
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.36, 0.038), metalM);
      shaft.position.set(-0.03, 0.58, 0);
      const hookTip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.038), metalM);
      hookTip.position.set(0.02, 0.75, 0);
      hookTip.rotation.z = 0.32;
      const tensionWrench = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.42, 0.032), brassM);
      tensionWrench.position.set(0.11, 0.26, 0.02);
      tensionWrench.rotation.z = -0.18;
      const tensionArm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.032), brassM);
      tensionArm.position.set(0.18, 0.45, 0.02);
      g.add(grip, collar, shaft, hookTip, tensionWrench, tensionArm);
      break;
    }

    case 'bat': {
      const woodM = createMangaToonMaterial({ color: 0xf59e0b });
      const tapeM = createMangaToonMaterial({ color: 0x0ea5e9 });
      const starM = createMangaToonMaterial({ color: 0xfef08a });
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.055, 0.62, 8), woodM);
      barrel.position.set(-0.06, 0.46, 0);
      barrel.rotation.z = -0.32;
      addInvertedHullOutline(barrel, 0.02);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.048, 0.24, 6), tapeM);
      handle.position.set(0.08, 0.14, 0);
      handle.rotation.z = -0.32;
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 5), tapeM);
      knob.position.set(0.13, 0.04, 0);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.095, 0.09, 8), starM);
      band.position.set(-0.11, 0.58, 0);
      band.rotation.z = -0.32;
      g.add(barrel, handle, knob, band);
      break;
    }

    case 'stethoscope': {
      const tealM = createMangaToonMaterial({ color: 0x22d3ee });
      const silverM = createMangaToonMaterial({ color: 0xe2e8f0 });
      const darkM = createMangaToonMaterial({ color: 0x1e293b });
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.035, 5, 10, Math.PI), silverM);
      arc.position.y = 0.46;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 6), darkM);
      stem.position.y = 0.28;
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.07, 8), tealM);
      disc.position.y = 0.14;
      disc.rotation.x = Math.PI / 2;
      addInvertedHullOutline(disc, 0.018);
      const budL = new THREE.Mesh(new THREE.SphereGeometry(0.055, 5, 4), darkM);
      budL.position.set(-0.19, 0.46, 0);
      const budR = new THREE.Mesh(new THREE.SphereGeometry(0.055, 5, 4), darkM);
      budR.position.set(0.19, 0.46, 0);
      g.add(arc, stem, disc, budL, budR);
      break;
    }

    case 'space_boots': {
      const whiteM = createMangaToonMaterial({ color: 0xf8fafc });
      const cyanM = createMangaToonMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 0.4 });
      const orangeM = createMangaToonMaterial({ color: 0xf97316 });
      const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.36), whiteM);
      bootL.position.set(-0.14, 0.18, 0);
      addInvertedHullOutline(bootL, 0.018);
      const bootR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.36), whiteM);
      bootR.position.set(0.14, 0.24, -0.06);
      addInvertedHullOutline(bootR, 0.018);
      const soleL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.38), orangeM);
      soleL.position.set(-0.14, 0.06, 0);
      const soleR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.38), orangeM);
      soleR.position.set(0.14, 0.12, -0.06);
      const cuffL = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 7), cyanM);
      cuffL.position.set(-0.14, 0.32, 0);
      const cuffR = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 7), cyanM);
      cuffR.position.set(0.14, 0.38, -0.06);
      g.add(bootL, bootR, soleL, soleR, cuffL, cuffR);
      break;
    }

    case 'glue_bottle':
    case 'glue_gun': {
      const limeM = createMangaToonMaterial({ color: 0x84cc16, emissive: 0x65a30d, emissiveIntensity: 0.3 });
      const glassM = createMangaToonMaterial({ color: 0xd9f99d, transparent: true, opacity: 0.85 });
      const orangeM = createMangaToonMaterial({ color: 0xf97316 });
      const gripM = createMangaToonMaterial({ color: 0x1e293b });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.4, 8), limeM);
      body.position.y = 0.24;
      addInvertedHullOutline(body, 0.02);
      const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.15, 0.14, 8), glassM);
      shoulder.position.y = 0.5;
      const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 6), orangeM);
      nozzle.position.y = 0.65;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 8), gripM);
      band.position.y = 0.22;
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.05, 5, 4), limeM);
      drop.name = 'glueDrop';
      drop.position.y = 0.74;
      g.add(body, shoulder, nozzle, band, drop);
      break;
    }

    case 'decoy':
    case 'decoy_dummy': {
      const rig: CharacterRig = createCharacterRig(skinId);
      if (itemId === 'decoy_dummy') {
        rig.root.scale.setScalar(0.32);
      }
      g.add(rig.root);
      (g as THREE.Group & { userData: { decoyRig?: CharacterRig } }).userData.decoyRig = rig;
      break;
    }

    case 'shield': {
      const cyanM = createMangaToonMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.3,
      });
      const rimM = createMangaToonMaterial({ color: 0x0e7490 });
      const bossM = createMangaToonMaterial({ color: 0xfacc15 });
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.2, 0.1, 6), cyanM);
      plate.rotation.x = Math.PI / 2;
      plate.position.y = 0.34;
      addInvertedHullOutline(plate, 0.02);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.04, 5, 6), rimM);
      rim.position.set(0, 0.34, 0.03);
      const boss = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), bossM);
      boss.position.set(0, 0.34, 0.07);
      g.add(plate, rim, boss);
      break;
    }

    case 'crowbar': {
      const redM = createMangaToonMaterial({ color: 0xea580c });
      const steelM = createMangaToonMaterial({ color: 0xe2e8f0 });
      const gripM = createMangaToonMaterial({ color: 0x1e293b });
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.62, 0.075), redM);
      shaft.position.set(0, 0.34, 0);
      shaft.rotation.z = -0.18;
      addInvertedHullOutline(shaft, 0.018);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.09), gripM);
      grip.position.set(0.03, 0.2, 0);
      grip.rotation.z = -0.18;
      const hookNeck = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.075), steelM);
      hookNeck.position.set(0.12, 0.64, 0);
      hookNeck.rotation.z = 0.38;
      addInvertedHullOutline(hookNeck, 0.015);
      const prongL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.045, 0.03), steelM);
      prongL.position.set(0.24, 0.61, 0.025);
      prongL.rotation.z = -0.45;
      const prongR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.045, 0.03), steelM);
      prongR.position.set(0.24, 0.61, -0.025);
      prongR.rotation.z = -0.45;
      const chisel = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.065, 0.075), steelM);
      chisel.position.set(-0.07, 0.05, 0);
      chisel.rotation.z = -0.5;
      g.add(shaft, grip, hookNeck, prongL, prongR, chisel);
      break;
    }

    case 'blowtorch': {
      const tankM = createMangaToonMaterial({ color: 0x0284c7 });
      const brassM = createMangaToonMaterial({ color: 0xfacc15 });
      const darkM = createMangaToonMaterial({ color: 0x1e293b });
      const flameM = createMangaToonMaterial({
        color: 0x38bdf8,
        emissive: 0x22d3ee,
        emissiveIntensity: 0.7,
      });
      const innerFlameM = createMangaToonMaterial({
        color: 0xfef08a,
        emissive: 0xf97316,
        emissiveIntensity: 0.75,
      });
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.145, 0.42, 8), tankM);
      tank.position.y = 0.22;
      addInvertedHullOutline(tank, 0.018);
      const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.08, 6), darkM);
      valve.position.y = 0.45;
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.05, 0.26, 6), brassM);
      nozzle.position.set(0.09, 0.52, 0);
      nozzle.rotation.z = -0.68;
      const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.04), darkM);
      trigger.position.set(-0.07, 0.42, 0);
      const flameGroup = new THREE.Group();
      flameGroup.name = 'torchFlame';
      flameGroup.position.set(0.24, 0.61, 0);
      flameGroup.rotation.z = -1.25;
      const outerCone = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.26, 6), flameM);
      outerCone.position.y = 0.08;
      const coreCone = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.14, 5), innerFlameM);
      coreCone.position.y = 0.03;
      flameGroup.add(outerCone, coreCone);
      g.add(tank, valve, nozzle, trigger, flameGroup);
      break;
    }

    case 'emp_jammer': {
      const cobaltM = createMangaToonMaterial({
        color: 0x2563eb,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.35,
      });
      const slateM = createMangaToonMaterial({ color: 0x1e293b });
      const copperM = createMangaToonMaterial({ color: 0xf59e0b });
      const sparkM = createMangaToonMaterial({
        color: 0x38bdf8,
        emissive: 0x22d3ee,
        emissiveIntensity: 0.75,
      });
      const basePuck = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.14, 8), slateM);
      basePuck.position.y = 0.12;
      addInvertedHullOutline(basePuck, 0.02);
      const topShell = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.12, 8), cobaltM);
      topShell.position.y = 0.24;
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.035, 5, 10), copperM);
      coil.rotation.x = Math.PI / 2;
      coil.position.y = 0.3;
      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.04, 0.3, 6), slateM);
      antenna.position.y = 0.44;
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), sparkM);
      tip.name = 'empCore';
      tip.position.y = 0.62;
      g.add(basePuck, topShell, coil, antenna, tip);
      break;
    }
  }

  return g;
}

/**
 * Builds a complete 3D Vault Safe (<= 3,000 triangles) with hinged door, spinning dial,
 * progressive dents & cracks, 3D trophy inside, and non-billboarded 3D plaque.
 */
export function createSafe3DModel(
  ownerName: string,
  isMine: boolean,
  trophyId: TrophyId,
  doorTex: THREE.Texture | null,
  damagedTex: THREE.Texture | null,
  accentHex: string,
): Safe3DModel {
  const root = new THREE.Group();
  const steelMat = createMangaToonMaterial({ color: 0x64748b });
  const darkTrimMat = createMangaToonMaterial({ color: 0x1e293b });
  const doorMat = createMangaToonMaterial({ color: 0xffffff, map: doorTex });
  const accentMat = createMangaToonMaterial({ color: new THREE.Color(accentHex) });

  const colorizeSafeGeo = (src: THREE.BufferGeometry, hex: number) => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    }
    const count = g.getAttribute('position').count;
    const c = new THREE.Color(hex);
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return g;
  };

  // Outer hollow-front vault cabinet + dark interior recess merged into 1 mesh (+ 1 outline)
  const bodyBlockGeo = colorizeSafeGeo(new THREE.BoxGeometry(2.1, 2.2, 1.4).translate(0, 1.1, -0.35), 0x64748b);
  const recessGeo = colorizeSafeGeo(new THREE.BoxGeometry(1.72, 1.78, 0.14).translate(0, 1.08, 0.34), 0x0f172a);
  const mergedBodyGeo = mergeGeometries([bodyBlockGeo, recessGeo], false) ?? bodyBlockGeo;
  const bodyVtxMat = createMangaToonMaterial({ color: 0xffffff, vertexColors: true });
  const bodyMesh = new THREE.Mesh(mergedBodyGeo, bodyVtxMat);
  addInvertedHullOutline(bodyMesh, 0.036);
  root.add(bodyMesh);

  // Accent roof band
  const crown = createToonBox(2.26, 0.18, 1.98, 0x111118);
  crown.material = accentMat;
  crown.position.set(0, 2.24, -0.05);
  root.add(crown);

  // Hinged door pivoted on left edge (-0.98, 1.1, 0.42)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-0.98, 1.1, 0.42);
  root.add(doorPivot);

  const doorFaceMesh = new THREE.Mesh(new THREE.BoxGeometry(1.96, 2.02, 0.22), doorMat);
  doorFaceMesh.position.set(0.98, 0, 0);
  addInvertedHullOutline(doorFaceMesh, 0.03);
  doorPivot.add(doorFaceMesh);

  // Spinning vault dial + 3 spokes merged into 1 vertex-colored mesh
  const dialPivot = new THREE.Group();
  dialPivot.position.set(0.98, 0.08, 0.14);
  doorPivot.add(dialPivot);

  const dialRimGeo = colorizeSafeGeo(
    new THREE.CylinderGeometry(0.28, 0.3, 0.1, 10).rotateX(Math.PI / 2),
    0x1e293b,
  );
  const dialParts: THREE.BufferGeometry[] = [dialRimGeo];
  for (let i = 0; i < 3; i++) {
    const sg = new THREE.BoxGeometry(0.06, 0.48, 0.06);
    sg.rotateZ((i * Math.PI) / 3);
    sg.translate(0, 0, 0.05);
    dialParts.push(colorizeSafeGeo(sg, 0x64748b));
  }
  const mergedDial = mergeGeometries(dialParts, false);
  if (mergedDial) {
    dialPivot.add(new THREE.Mesh(mergedDial, bodyVtxMat));
  }

  const handlePivot = new THREE.Group();
  handlePivot.position.set(1.62, -0.05, 0.14);
  doorPivot.add(handlePivot);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 0.12), accentMat);
  lever.position.y = -0.1;
  handlePivot.add(lever);

  // Progressive damage cracks / dents attached to door & body (appear as HP falls)
  const crackMat = createMangaToonMaterial({ color: 0x0f172a });
  const dentMat = createMangaToonMaterial({ color: 0x475569, map: damagedTex });
  const crackStages: THREE.Object3D[] = [];

  const stage1 = new THREE.Group();
  const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.05, 0.04), crackMat);
  c1.position.set(0.65, 0.45, 0.14);
  c1.rotation.z = -0.45;
  stage1.add(c1);
  stage1.visible = false;
  doorPivot.add(stage1);
  crackStages.push(stage1);

  const stage2 = new THREE.Group();
  const dentPlate = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.72, 0.04), dentMat);
  dentPlate.position.set(1.15, -0.4, 0.13);
  const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.06, 0.04), crackMat);
  c2.position.set(1.1, -0.35, 0.15);
  c2.rotation.z = 0.55;
  stage2.add(dentPlate, c2);
  stage2.visible = false;
  doorPivot.add(stage2);
  crackStages.push(stage2);

  const stage3 = new THREE.Group();
  const c3 = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.07, 0.05), crackMat);
  c3.position.set(0.95, 0.1, 0.16);
  c3.rotation.z = 0.18;
  stage3.add(c3);
  stage3.visible = false;
  doorPivot.add(stage3);
  crackStages.push(stage3);

  // Inner trophy resting inside the safe
  const innerTrophyPivot = new THREE.Group();
  innerTrophyPivot.position.set(0, 0.62, 0.56);
  const trophy3D = createTrophy3DModel(trophyId);
  trophy3D.scale.setScalar(1.25);
  innerTrophyPivot.add(trophy3D);
  root.add(innerTrophyPivot);

  // Non-billboarded 3D vault marquee & HP bar above roof
  let signCanvas: HTMLCanvasElement | null = null;
  let signTex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    signCanvas = document.createElement('canvas');
    signCanvas.width = 256;
    signCanvas.height = 64;
    signTex = new THREE.CanvasTexture(signCanvas);
    signTex.colorSpace = THREE.SRGBColorSpace;
  }
  const signGeo = new THREE.BoxGeometry(2.35, 0.58, 0.14);
  const signFaceMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signMesh = new THREE.Mesh(signGeo, signFaceMat);
  signMesh.position.set(0, 2.46, 0);
  root.add(signMesh);

  // Security Lock armored bar + padlock indicator on front door (visible when stage > 0)
  const lockMesh = new THREE.Group();
  const lockMat = createMangaToonMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.45,
  });
  const lockBar = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.18, 0.24), lockMat);
  lockBar.position.set(0.98, 0, 0.18);
  const padlockBody = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.24), lockMat);
  padlockBody.position.set(0.98, -0.08, 0.24);
  const padlockShackle = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.045, 5, 10, Math.PI),
    darkTrimMat,
  );
  padlockShackle.position.set(0.98, 0.18, 0.24);
  lockMesh.add(lockBar, padlockBody, padlockShackle);
  lockMesh.visible = false;
  doorPivot.add(lockMesh);

  const triangleCount = countObjectTriangles(root);

  const model: Safe3DModel = {
    root,
    bodyMesh,
    doorPivot,
    doorFaceMesh,
    dialPivot,
    handlePivot,
    crackStages,
    innerTrophyPivot,
    lockMesh,
    lockMat,
    accentMat,
    signMesh,
    signCanvas,
    signTex,
    doorOpenAngle: 0,
    lastHpRatio: -1,
    lastOpen: false,
    lastLockStage: 0,
    triangleCount,
  };
  redrawSafe3DPlaque(model, ownerName, isMine, 1, false, 0);
  return model;
}

export function redrawSafe3DPlaque(
  model: Safe3DModel,
  ownerName: string,
  isMine: boolean,
  ratio: number,
  isOpen: boolean,
  securityLockStage = 0,
): void {
  if (!model.signCanvas || !model.signTex) return;
  const ctx = model.signCanvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = securityLockStage > 0 ? '#9a3412' : isMine ? '#14532d' : '#111118';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = isMine && securityLockStage <= 0 ? '#166534' : '#1e293b';
  ctx.fillRect(4, 4, 248, 56);

  ctx.font = 'bold 21px Impact, Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = securityLockStage > 0 ? '#fed7aa' : isMine ? '#86efac' : '#ffffff';
  const title =
    securityLockStage > 0
      ? `LOCKED (STAGE ${securityLockStage})`
      : isMine
        ? 'YOUR SAFE'
        : ownerName.toUpperCase();
  ctx.fillText(title, 128, 25);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(20, 35, 216, 18);
  ctx.fillStyle =
    securityLockStage > 0
      ? '#f59e0b'
      : isOpen
        ? '#22c55e'
        : ratio > 0.45
          ? '#38bdf8'
          : '#fb923c';
  ctx.fillRect(24, 39, Math.round(208 * Math.max(0, Math.min(1, ratio))), 10);
  model.signTex.needsUpdate = true;
}

/**
 * Updates safe door swing, dial spin, damage dents/cracks, and inner trophy spin.
 */
export function updateSafe3DAnimation(
  model: Safe3DModel,
  hpRatio: number,
  isOpen: boolean,
  hasTrophy: boolean,
  underAttackTimer: number,
  dt: number,
  elapsed: number,
): void {
  // Target hinge open angle (-1.85 rad opens outward-left cleanly)
  const targetAngle = isOpen ? -1.85 : 0;
  const speed = isOpen ? 8.5 : 18.0; // Slam shut faster when resetting!
  model.doorOpenAngle += (targetAngle - model.doorOpenAngle) * (1 - Math.exp(-speed * dt));
  model.doorPivot.rotation.y = model.doorOpenAngle;

  // Dial spins when under attack or unlocking
  if (underAttackTimer > 0 && !isOpen) {
    model.dialPivot.rotation.z += dt * 14;
    model.handlePivot.rotation.z = Math.sin(elapsed * 22) * 0.28;
  } else {
    model.dialPivot.rotation.z += dt * 0.4;
    model.handlePivot.rotation.z = isOpen ? -0.6 : 0;
  }

  // Progressive cracks & dents
  model.crackStages[0].visible = !isOpen && hpRatio < 0.78;
  model.crackStages[1].visible = !isOpen && hpRatio < 0.52;
  model.crackStages[2].visible = !isOpen && hpRatio < 0.25;

  // Inner trophy visibility & gentle spin
  model.innerTrophyPivot.visible = isOpen && hasTrophy;
  if (model.innerTrophyPivot.visible) {
    model.innerTrophyPivot.rotation.y = elapsed * 2.1;
    model.innerTrophyPivot.position.y = 0.62 + Math.sin(elapsed * 4.0) * 0.08;
  }
}

/**
 * Full-height slatted wooden cargo crate matching SAFE_ENCLOSURE_CONFIG (4.4m x 2.8m x 4.4m).
 * Sturdy timber corner posts, open horizontal slats, diagonal cross-braces, and team-colored
 * steel corner brackets keep the crate unmistakably visible and readable as breakable cover
 * while leaving clear gaps to spot the glowing safe inside. Zero coplanar Z-fighting.
 */
export function createSafeEnclosure3DModel(
  crateTex: THREE.Texture | null,
  accentHex: string,
): SafeEnclosure3DModel {
  const root = new THREE.Group();
  const timberTex = crateTex ?? getSecurityPlinthTexture();
  const woodMat = createMangaToonMaterial({
    color: 0xfff3de,
    map: timberTex,
    halftoneStrength: 0.08,
  });
  const trimWoodMat = createMangaToonMaterial({
    color: 0xdcb88a,
    map: timberTex,
    halftoneStrength: 0.08,
  });
  const steelMat = createMangaToonMaterial({
    color: 0x334155,
    halftoneStrength: 0.06,
  });
  const accentMat = createMangaToonMaterial({
    color: new THREE.Color(accentHex),
    halftoneStrength: 0.06,
  });
  const crackMat = createMangaToonMaterial({ color: 0xf97316, halftoneStrength: 0.04 });

  const H = 2.8;
  const HALF = 2.2;
  const postW = 0.32;
  const postOff = HALF - postW * 0.5; // 2.04 -> outer face flush at ±2.20
  const span = (postOff - postW * 0.5) * 2; // 3.76 -> fits cleanly between posts

  // 1. Primary timber frame: 4 corner posts + bottom/top/slat rails (merged -> 1 draw call)
  const woodGeos: THREE.BufferGeometry[] = [];
  const corners: Array<[number, number]> = [
    [-postOff, -postOff],
    [postOff, -postOff],
    [-postOff, postOff],
    [postOff, postOff],
  ];
  for (const [cx, cz] of corners) {
    woodGeos.push(new THREE.BoxGeometry(postW, H, postW).translate(cx, H * 0.5, cz).toNonIndexed());
  }

  // Bottom (y=0.20), mid-low (y=0.92), mid-high (y=1.90), and top (y=2.62) slats on all 4 sides
  const railLevels: Array<{ y: number; h: number; d: number }> = [
    { y: 0.20, h: 0.28, d: 0.22 },
    { y: 0.92, h: 0.22, d: 0.16 },
    { y: 1.90, h: 0.22, d: 0.16 },
    { y: 2.62, h: 0.28, d: 0.22 },
  ];
  for (const lvl of railLevels) {
    const off = HALF - lvl.d * 0.5 - 0.03; // inset 3cm from outer face to avoid coplanar overlap with posts
    // North & South (+Z, -Z)
    woodGeos.push(new THREE.BoxGeometry(span, lvl.h, lvl.d).translate(0, lvl.y, off).toNonIndexed());
    woodGeos.push(new THREE.BoxGeometry(span, lvl.h, lvl.d).translate(0, lvl.y, -off).toNonIndexed());
    // East & West (+X, -X)
    woodGeos.push(new THREE.BoxGeometry(lvl.d, lvl.h, span).translate(off, lvl.y, 0).toNonIndexed());
    woodGeos.push(new THREE.BoxGeometry(lvl.d, lvl.h, span).translate(-off, lvl.y, 0).toNonIndexed());
  }
  const mergedWood = mergeGeometries(woodGeos, false)!;
  const crateMesh = new THREE.Mesh(mergedWood, woodMat);
  crateMesh.name = 'safe_wooden_crate';
  addInvertedHullOutline(crateMesh, 0.02);
  root.add(crateMesh);

  // 2. Diagonal wooden cross-braces inset 6cm behind the outer face (zero Z-fighting with slats)
  const braceGeos: THREE.BufferGeometry[] = [];
  const braceLen = 4.0;
  const braceAngle = Math.atan2(2.1, span);
  const braceOff = HALF - 0.26;
  // Front (+Z) & Back (-Z)
  for (const sgn of [1, -1]) {
    const g = new THREE.BoxGeometry(braceLen, 0.18, 0.10);
    g.rotateZ(sgn * braceAngle);
    g.translate(0, 1.41, sgn * braceOff);
    braceGeos.push(g.toNonIndexed());
  }
  // Right (+X) & Left (-X)
  for (const sgn of [1, -1]) {
    const g = new THREE.BoxGeometry(0.10, 0.18, braceLen);
    g.rotateX(sgn * braceAngle);
    g.translate(sgn * braceOff, 1.41, 0);
    braceGeos.push(g.toNonIndexed());
  }
  const mergedBraces = mergeGeometries(braceGeos, false);
  if (mergedBraces) {
    const braceMesh = new THREE.Mesh(mergedBraces, trimWoodMat);
    braceMesh.name = 'safe_crate_braces';
    root.add(braceMesh);
  }

  // 3. Steel dark backing plate for front HP gauge bar (proud at z = +2.22)
  const steelGeos: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(2.18, 0.22, 0.08).translate(0, 0.56, HALF + 0.01).toNonIndexed(),
  ];
  const mergedSteel = mergeGeometries(steelGeos, false);
  if (mergedSteel) {
    const steelMesh = new THREE.Mesh(mergedSteel, steelMat);
    root.add(steelMesh);
  }

  // 4. Team-colored corner metal bracket caps (top & bottom, proud 3cm past timber)
  const accentGeos: THREE.BufferGeometry[] = [];
  for (const [cx, cz] of corners) {
    accentGeos.push(new THREE.BoxGeometry(0.38, 0.16, 0.38).translate(cx, 0.08, cz).toNonIndexed());
    accentGeos.push(new THREE.BoxGeometry(0.38, 0.16, 0.38).translate(cx, H - 0.08, cz).toNonIndexed());
  }
  const mergedAccents = mergeGeometries(accentGeos, false);
  if (mergedAccents) {
    const accMesh = new THREE.Mesh(mergedAccents, accentMat);
    accMesh.name = 'safe_crate_corner_brackets';
    root.add(accMesh);
  }

  // 5. Progressive orange damage cracks across faces (visible < 78%, < 52%, < 26% HP)
  const crackStages: THREE.Object3D[] = [];
  for (let stage = 0; stage < 3; stage++) {
    const stageBars: THREE.BufferGeometry[] = [];
    const cy = 0.7 + stage * 0.68;
    const tilt = stage % 2 === 0 ? 0.36 : -0.36;
    const front = new THREE.BoxGeometry(1.15, 0.09, 0.06);
    front.rotateZ(tilt);
    front.translate((stage - 1) * 0.45, cy, HALF + 0.02);
    stageBars.push(front.toNonIndexed());
    const side = new THREE.BoxGeometry(0.06, 0.09, 1.15);
    side.rotateX(-tilt);
    side.translate(HALF + 0.02, cy, (1 - stage) * 0.45);
    stageBars.push(side.toNonIndexed());
    const merged = mergeGeometries(stageBars, false);
    const sg = merged ? new THREE.Mesh(merged, crackMat) : new THREE.Group();
    sg.visible = false;
    root.add(sg);
    crackStages.push(sg);
  }

  // 6. Crisp front HP gauge fill bar (proud 4cm in front of steel plate -> zero Z-fighting)
  const hpFillMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const hpFillMesh = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.12, 0.07), hpFillMat);
  hpFillMesh.position.set(0, 0.56, HALF + 0.065);
  root.add(hpFillMesh);

  return {
    root,
    crateMesh,
    accentMat,
    crackStages,
    hpFillMesh,
    hpFillMat,
    triangleCount: countObjectTriangles(root),
  };
}

export function updateSafeEnclosure3DAnimation(
  model: SafeEnclosure3DModel,
  hpRatio: number,
  broken: boolean,
  hitTimer: number,
  elapsed: number,
): void {
  model.root.visible = !broken;
  if (broken) return;

  model.crackStages[0].visible = hpRatio < 0.78;
  model.crackStages[1].visible = hpRatio < 0.52;
  model.crackStages[2].visible = hpRatio < 0.26;

  const clamped = Math.max(0.04, Math.min(1, hpRatio));
  model.hpFillMesh.scale.x = clamped;
  model.hpFillMesh.position.x = -(1 - clamped) * 0.97;
  model.hpFillMat.color.setHex(
    hpRatio > 0.5 ? 0x38bdf8 : hpRatio > 0.25 ? 0xfacc15 : 0xf97316,
  );

  if (hitTimer > 0) {
    const k = Math.min(1, hitTimer / 0.28);
    model.root.rotation.z = Math.sin(elapsed * 52) * 0.045 * k;
    const sq = 1.0 + Math.sin(elapsed * 60) * 0.035 * k;
    model.root.scale.set(sq, 1.0 - (sq - 1.0) * 0.7, sq);
    model.hpFillMat.color.setHex(0xffffff);
  } else {
    model.root.rotation.z = 0;
  }
}

/**
 * 3D in-world usage effect meshes for all interactive tools (bat, crowbar, blowtorch, emp, etc.).
 */
export function createItemUseEffect3D(
  kind:
    | 'bat_swing'
    | 'crowbar_pry'
    | 'blowtorch_flame'
    | 'emp_pulse'
    | 'stethoscope_scan'
    | 'shield_pop'
    | 'boots_burst'
    | 'lockpick_spark',
  radius: number,
): THREE.Group {
  const g = new THREE.Group();

  switch (kind) {
    case 'bat_swing': {
      const slashMat = new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(Math.max(1.3, radius * 0.65), 0.14, 5, 16, Math.PI * 0.85),
        slashMat,
      );
      arc.rotation.x = Math.PI / 2;
      arc.rotation.z = Math.PI * 0.58;
      arc.position.y = 1.1;
      g.add(arc);
      break;
    }

    case 'crowbar_pry': {
      const pryMat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(Math.max(1.4, radius * 0.55), 0.12, 5, 14, Math.PI * 0.7),
        pryMat,
      );
      arc.rotation.x = Math.PI / 2;
      arc.rotation.z = Math.PI * 0.65;
      arc.position.y = 1.05;
      const spark = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        new THREE.MeshBasicMaterial({ color: 0xfef08a }),
      );
      spark.position.set(0, 1.15, -Math.min(2.2, radius * 0.55));
      g.add(arc, spark);
      break;
    }

    case 'blowtorch_flame': {
      const len = Math.max(2.2, radius);
      const coneGeo = new THREE.ConeGeometry(0.45, len, 12, 1, true);
      coneGeo.translate(0, -len * 0.5, 0);
      coneGeo.rotateX(Math.PI / 2);
      const outer = new THREE.Mesh(
        coneGeo,
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      outer.position.y = 1.12;
      const coreGeo = new THREE.ConeGeometry(0.22, len * 0.65, 10, 1, true);
      coreGeo.translate(0, -len * 0.325, 0);
      coreGeo.rotateX(Math.PI / 2);
      const core = new THREE.Mesh(
        coreGeo,
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      core.position.y = 1.12;
      g.add(outer, core);
      break;
    }

    case 'emp_pulse': {
      const r = Math.max(2.0, radius);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r * 0.78, r, 28),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.14;
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
        new THREE.MeshBasicMaterial({
          color: 0x2563eb,
          transparent: true,
          opacity: 0.25,
          wireframe: true,
          depthWrite: false,
        }),
      );
      dome.position.y = 0.05;
      g.add(ring, dome);
      break;
    }

    default: {
      const color =
        kind === 'stethoscope_scan'
          ? 0x22d3ee
          : kind === 'shield_pop'
            ? 0x38bdf8
            : kind === 'boots_burst'
              ? 0xf97316
              : 0xfacc15;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.55, 1.0, 24),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.78,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.14;
      g.add(ring);
      break;
    }
  }

  return g;
}

/**
 * Builds composite 3D geometry for all 14 city arena prop types (zero billboarding,
 * zero #ef4444 red, zero cyan/magenta, zero outlines on static street props).
 */
export function createArenaProp3D(
  kind: ArenaPropKind,
  textures: { decal: THREE.Texture | null; grass: THREE.Texture | null; crate: THREE.Texture | null },
  colorTint?: number,
): THREE.Group {
  const g = new THREE.Group();

  switch (kind) {
    case 'crate': {
      const base = createToonBox(1.0, 1.0, 1.0, 0xd97706, textures.crate);
      base.position.y = 0.5;
      g.add(base);
      break;
    }

    case 'dumpster': {
      const bin = createToonBox(1.85, 1.15, 1.2, 0x15803d);
      bin.position.y = 0.575;
      const lid = createToonBox(1.94, 0.16, 1.28, 0x1e293b);
      lid.position.y = 1.22;
      lid.rotation.x = 0.08;
      g.add(bin, lid);
      break;
    }

    case 'lamp': {
      const poleM = createMangaToonMaterial({ color: 0x334155, halftoneStrength: 0.08 });
      const glowM = createMangaToonMaterial({
        color: 0xfef08a,
        emissive: 0xfacc15,
        emissiveIntensity: 0.38,
        halftoneStrength: 0,
      });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 4.6, 6), poleM);
      pole.position.y = 2.3;
      const arm = createToonBox(0.75, 0.1, 0.12, 0x334155);
      arm.position.set(0.32, 4.55, 0);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), glowM);
      bulb.position.set(0.62, 4.42, 0);
      g.add(pole, arm, bulb);
      break;
    }

    case 'bollard': {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.13, 0.85, 7),
        createMangaToonMaterial({ color: 0x475569, halftoneStrength: 0.08 }),
      );
      post.position.y = 0.425;
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 0.16, 7),
        createMangaToonMaterial({ color: 0xfacc15, halftoneStrength: 0 }),
      );
      band.position.y = 0.65;
      g.add(post, band);
      break;
    }

    case 'bench': {
      const woodM = createMangaToonMaterial({ color: 0x92400e, halftoneStrength: 0.1 });
      const ironM = createMangaToonMaterial({ color: 0x334155, halftoneStrength: 0.08 });
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 0.52), woodM);
      seat.position.y = 0.44;
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.36, 0.09), woodM);
      back.position.set(0, 0.72, -0.22);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.44, 0.48), ironM);
      legL.position.set(-0.72, 0.22, 0);
      const legR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.44, 0.48), ironM);
      legR.position.set(0.72, 0.22, 0);
      g.add(seat, back, legL, legR);
      break;
    }

    case 'trash': {
      const can = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.23, 0.78, 8),
        createMangaToonMaterial({ color: 0x64748b, halftoneStrength: 0.1 }),
      );
      can.position.y = 0.39;
      const lid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.29, 0.29, 0.1, 8),
        createMangaToonMaterial({ color: 0x475569, halftoneStrength: 0.1 }),
      );
      lid.position.y = 0.82;
      g.add(can, lid);
      break;
    }

    case 'tree': {
      const trunkM = createMangaToonMaterial({ color: 0x78350f, halftoneStrength: 0.08 });
      const leafM = createMangaToonMaterial({ color: 0x4d7c0f, map: textures.grass, halftoneStrength: 0.08 });
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.52, 6), trunkM);
      trunk.position.y = 0.26;
      const crown1 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1), leafM);
      crown1.position.y = 0.78;
      const crown2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), leafM);
      crown2.position.set(0.18, 1.02, 0.1);
      g.add(trunk, crown1, crown2);
      break;
    }

    case 'barrier': {
      const bar = createToonBox(2.2, 0.92, 0.34, 0xf59e0b);
      bar.position.y = 0.46;
      const stripe = createToonBox(1.9, 0.22, 0.37, 0x1e293b);
      stripe.position.y = 0.62;
      g.add(bar, stripe);
      break;
    }

    case 'barrel': {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.42, 1.05, 9),
        createMangaToonMaterial({ color: colorTint ?? 0xb45309, halftoneStrength: 0.08 }),
      );
      body.position.y = 0.525;
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.44, 0.44, 0.14, 9),
        createMangaToonMaterial({ color: 0x334155, halftoneStrength: 0.08 }),
      );
      band.position.y = 0.72;
      g.add(body, band);
      break;
    }

    case 'car': {
      const paint = colorTint ?? 0x3b82f6;
      const body = createToonBox(1.9, 0.68, 3.9, paint);
      body.position.y = 0.56;
      const cabin = createToonBox(1.62, 0.56, 2.0, 0xf8fafc);
      cabin.position.set(0, 1.15, -0.15);
      const wheelMat = createMangaToonMaterial({ color: 0x1e293b, halftoneStrength: 0 });
      const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 8);
      wheelGeo.rotateZ(Math.PI / 2);
      for (const [wx, wz] of [
        [-0.95, -1.2],
        [0.95, -1.2],
        [-0.95, 1.2],
        [0.95, 1.2],
      ]) {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.position.set(wx, 0.34, wz);
        g.add(w);
      }
      g.add(body, cabin);
      break;
    }

    case 'awning': {
      const cloth = createToonBox(2.6, 0.14, 1.25, colorTint ?? 0xd97706);
      cloth.position.y = 2.6;
      cloth.rotation.x = 0.28;
      g.add(cloth);
      break;
    }

    case 'sign': {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.09, 2.1, 6),
        createMangaToonMaterial({ color: 0x334155, halftoneStrength: 0.08 }),
      );
      post.position.y = 1.05;
      const board = createToonBox(1.5, 0.85, 0.14, colorTint ?? 0xfacc15, textures.decal);
      board.position.y = 1.85;
      g.add(post, board);
      break;
    }

    case 'market_stall': {
      const counter = createToonBox(2.8, 0.95, 1.9, 0x92400e, textures.crate);
      counter.position.y = 0.475;
      const roof = createToonBox(3.0, 0.22, 2.1, 0xf59e0b);
      roof.position.y = 2.45;
      roof.rotation.x = 0.12;
      for (const [px, pz] of [
        [-1.3, -0.85],
        [1.3, -0.85],
        [-1.3, 0.85],
        [1.3, 0.85],
      ]) {
        const post = createToonBox(0.12, 2.35, 0.12, 0x78350f);
        post.position.set(px, 1.175, pz);
        g.add(post);
      }
      g.add(counter, roof);
      break;
    }

    case 'fountain': {
      const stoneM = createMangaToonMaterial({ color: 0xcbd5e1, halftoneStrength: 0.08 });
      const waterM = createMangaToonMaterial({ color: 0x38bdf8, halftoneStrength: 0 });
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.65, 0.65, 10), stoneM);
      basin.position.y = 0.325;
      const water = new THREE.Mesh(new THREE.CylinderGeometry(1.36, 1.36, 0.56, 10), waterM);
      water.position.y = 0.36;
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 1.25, 8), stoneM);
      spire.position.y = 0.88;
      g.add(basin, water, spire);
      break;
    }
  }

  return g;
}

// =========================================================================
// Extruded 3D Comic Popups ("POW!", "BAM!", "YOINK!", "CRACK!")
// Uses crisp extruded vector shapes so zero external typeface JSON is needed.
// =========================================================================
const WORD_COLORS: Record<'pow' | 'bam' | 'yoink' | 'crack', number> = {
  pow: 0xfacc15,
  bam: 0xf97316,
  yoink: 0x22d3ee,
  crack: 0xf59e0b,
};

function makeGlyphBlocks(ch: string): Array<[number, number, number, number]> {
  // Normalized blocks [x, y, w, h] in [-0.4..0.4] x [-0.5..0.5]
  switch (ch) {
    case 'P':
      return [
        [-0.25, 0, 0.18, 1.0],
        [0.02, 0.35, 0.45, 0.22],
        [0.02, 0.02, 0.45, 0.2],
        [0.2, 0.18, 0.16, 0.45],
      ];
    case 'O':
      return [
        [-0.24, 0, 0.16, 0.96],
        [0.24, 0, 0.16, 0.96],
        [0, 0.4, 0.64, 0.18],
        [0, -0.4, 0.64, 0.18],
      ];
    case 'W':
      return [
        [-0.28, 0, 0.15, 0.98],
        [0.28, 0, 0.15, 0.98],
        [0, -0.1, 0.14, 0.68],
        [-0.14, -0.4, 0.26, 0.18],
        [0.14, -0.4, 0.26, 0.18],
      ];
    case 'B':
      return [
        [-0.24, 0, 0.18, 1.0],
        [0.02, 0.4, 0.44, 0.18],
        [0.02, 0, 0.44, 0.18],
        [0.02, -0.4, 0.44, 0.18],
        [0.2, 0.2, 0.16, 0.42],
        [0.2, -0.2, 0.16, 0.42],
      ];
    case 'A':
      return [
        [-0.24, -0.04, 0.16, 0.9],
        [0.24, -0.04, 0.16, 0.9],
        [0, 0.4, 0.56, 0.18],
        [0, -0.02, 0.48, 0.18],
      ];
    case 'M':
      return [
        [-0.28, 0, 0.16, 1.0],
        [0.28, 0, 0.16, 1.0],
        [0, 0.08, 0.16, 0.65],
        [-0.14, 0.34, 0.24, 0.18],
        [0.14, 0.34, 0.24, 0.18],
      ];
    case 'Y':
      return [
        [-0.2, 0.24, 0.16, 0.5],
        [0.2, 0.24, 0.16, 0.5],
        [0, -0.2, 0.18, 0.58],
      ];
    case 'I':
      return [
        [0, 0, 0.18, 0.98],
        [0, 0.41, 0.44, 0.16],
        [0, -0.41, 0.44, 0.16],
      ];
    case 'N':
      return [
        [-0.24, 0, 0.16, 1.0],
        [0.24, 0, 0.16, 1.0],
        [0, 0.02, 0.22, 0.72],
      ];
    case 'K':
      return [
        [-0.22, 0, 0.18, 1.0],
        [0.08, 0.22, 0.34, 0.22],
        [0.08, -0.22, 0.34, 0.22],
      ];
    case 'C':
      return [
        [-0.24, 0, 0.16, 0.96],
        [0.02, 0.4, 0.54, 0.18],
        [0.02, -0.4, 0.54, 0.18],
      ];
    case 'R':
      return [
        [-0.24, 0, 0.18, 1.0],
        [0.02, 0.4, 0.44, 0.18],
        [0.02, 0.02, 0.44, 0.18],
        [0.2, 0.2, 0.16, 0.4],
        [0.18, -0.26, 0.18, 0.46],
      ];
    case '!':
      return [
        [0, 0.16, 0.18, 0.66],
        [0, -0.38, 0.18, 0.18],
      ];
    default:
      return [[0, 0, 0.2, 0.8]];
  }
}

export function createExtrudedComicWord3D(word: 'pow' | 'bam' | 'yoink' | 'crack'): THREE.Group {
  const g = new THREE.Group();
  const label = `${word.toUpperCase()}!`;
  const fillM = createMangaToonMaterial({
    color: WORD_COLORS[word],
    emissive: WORD_COLORS[word],
    emissiveIntensity: 0.25,
  });

  // Comic burst backing polygon (ExtrudeGeometry)
  const starShape = new THREE.Shape();
  const points = 12;
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const rx = i % 2 === 0 ? 1.55 : 0.98;
    const ry = i % 2 === 0 ? 0.88 : 0.56;
    if (i === 0) starShape.moveTo(Math.cos(a) * rx, Math.sin(a) * ry);
    else starShape.lineTo(Math.cos(a) * rx, Math.sin(a) * ry);
  }
  starShape.closePath();
  const burstGeo = new THREE.ExtrudeGeometry(starShape, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  const burstMesh = new THREE.Mesh(
    burstGeo,
    createMangaToonMaterial({ color: 0xf97316 }),
  );
  burstMesh.position.z = -0.14;
  addInvertedHullOutline(burstMesh, 0.028);
  g.add(burstMesh);

  // Extruded chunky 3D letters
  const spacing = 0.46;
  const startX = -((label.length - 1) * spacing) * 0.5;
  for (let idx = 0; idx < label.length; idx++) {
    const ch = label[idx];
    const blocks = makeGlyphBlocks(ch);
    const letterGroup = new THREE.Group();
    letterGroup.position.set(startX + idx * spacing, Math.sin(idx * 1.3) * 0.05, 0.06);
    letterGroup.rotation.z = (idx - label.length * 0.5) * 0.05;
    for (const [bx, by, bw, bh] of blocks) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.52, bh * 0.58, 0.18), fillM);
      m.position.set(bx * 0.52, by * 0.58, 0);
      addInvertedHullOutline(m, 0.02);
      letterGroup.add(m);
    }
    g.add(letterGroup);
  }

  return g;
}

export function createComicTextPopup3D(text: string, colorHex = '#facc15'): THREE.Group {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 160);
    // Comic burst pill behind text
    ctx.fillStyle = '#111118';
    ctx.beginPath();
    ctx.roundRect(18, 26, 476, 108, 22);
    ctx.fill();
    ctx.fillStyle = colorHex;
    ctx.beginPath();
    ctx.roundRect(24, 32, 464, 96, 18);
    ctx.fill();

    ctx.font = '900 54px Impact, Arial Black, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#111118';
    ctx.strokeText(text.toUpperCase(), 256, 82);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text.toUpperCase(), 256, 82);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.1,
    side: THREE.DoubleSide,
  });
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.0), mat);
  g.add(plaque);
  return g;
}

export function createDroppedTrophyBeam3D(colorHex: string): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(0.28, 0.54, 18, 10, 1, true);
  geo.translate(0, 9, 0);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0.3,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Giant extruded halftone 3D number ('3' | '2' | '1') for Pre-Match Phase 2.
 */
export function createCountdownNumber3D(
  digit: '3' | '2' | '1',
  halftoneTex: THREE.Texture | null,
): THREE.Group {
  const g = new THREE.Group();
  const colorMap: Record<'3' | '2' | '1', number> = {
    '3': 0x38bdf8,
    '2': 0xfacc15,
    '1': 0xf97316,
  };
  const mat = createMangaToonMaterial({
    color: colorMap[digit],
    map: halftoneTex,
    emissive: colorMap[digit],
    emissiveIntensity: 0.25,
    halftoneStrength: 0.28,
  });

  const blocks: Record<'3' | '2' | '1', Array<[number, number, number, number]>> = {
    '3': [
      [0, 0.72, 0.92, 0.26],
      [0.08, 0.02, 0.76, 0.24],
      [0, -0.72, 0.92, 0.26],
      [0.34, 0.36, 0.26, 0.54],
      [0.34, -0.36, 0.26, 0.54],
    ],
    '2': [
      [0, 0.72, 0.92, 0.26],
      [0.33, 0.36, 0.26, 0.5],
      [0, 0.0, 0.92, 0.24],
      [-0.33, -0.36, 0.26, 0.5],
      [0, -0.72, 0.96, 0.28],
    ],
    '1': [
      [0.02, 0, 0.3, 1.68],
      [-0.2, 0.58, 0.34, 0.24],
      [0, -0.74, 0.86, 0.24],
    ],
  };

  for (const [bx, by, bw, bh] of blocks[digit]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.42), mat);
    mesh.position.set(bx, by, 0);
    addInvertedHullOutline(mesh, 0.045, 0x111118);
    g.add(mesh);
  }
  return g;
}

/**
 * Tiny yellow comic duck model replacing opponents hit by Scientist's DUCK RAY ult (3s).
 */
export function createDuckVictim3D(): THREE.Group {
  const g = new THREE.Group();
  const yellowMat = createMangaToonMaterial({ color: 0xfde047, halftoneStrength: 0.18 });
  const orangeMat = createMangaToonMaterial({ color: 0xf97316, halftoneStrength: 0.15 });
  const whiteMat = createMangaToonMaterial({ color: 0xffffff, halftoneStrength: 0 });
  const blackMat = createMangaToonMaterial({ color: 0x0f172a, halftoneStrength: 0 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 9, 7), yellowMat);
  body.scale.set(1.05, 0.88, 1.28);
  body.position.y = 0.32;
  addInvertedHullOutline(body, 0.024);

  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 5), yellowMat);
  tail.rotation.x = -0.9;
  tail.position.set(0, 0.42, -0.38);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), yellowMat);
  head.position.set(0, 0.68, 0.14);
  addInvertedHullOutline(head, 0.022);

  // Broad flat orange duck bill
  const bill = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.22), orangeMat);
  bill.position.set(0, 0.63, 0.37);
  addInvertedHullOutline(bill, 0.016);

  // Webbed orange feet
  for (const fx of [-0.14, 0.14]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.24), orangeMat);
    foot.position.set(fx, 0.03, 0.08);
    g.add(foot);
  }

  const eyeGeo = new THREE.SphereGeometry(0.06, 7, 5);
  const pupilGeo = new THREE.SphereGeometry(0.028, 5, 4);
  const l = new THREE.Mesh(eyeGeo, whiteMat);
  l.position.set(-0.09, 0.74, 0.31);
  const pl = new THREE.Mesh(pupilGeo, blackMat);
  pl.position.set(0, 0, 0.045);
  l.add(pl);

  const r = new THREE.Mesh(eyeGeo, whiteMat);
  r.position.set(0.09, 0.75, 0.31);
  const pr = new THREE.Mesh(pupilGeo, blackMat);
  pr.position.set(0, 0.01, 0.045);
  r.add(pr);

  g.add(body, tail, head, bill, l, r);
  return g;
}

/**
 * Expanding 3D ground telegraph ring (circle or forward sector cone) during 0.6s ultimate windup.
 */
export function createGroundTelegraph3D(
  radius: number,
  colorHex: string | number,
  coneHalfAngleRad?: number,
): THREE.Group {
  const g = new THREE.Group();
  const col = new THREE.Color(colorHex);
  const thetaStart = coneHalfAngleRad ? Math.PI / 2 - coneHalfAngleRad : 0;
  const thetaLen = coneHalfAngleRad ? coneHalfAngleRad * 2 : Math.PI * 2;

  const fillMesh = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 32, thetaStart, thetaLen),
    new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  fillMesh.rotation.x = -Math.PI / 2;
  fillMesh.position.y = 0.05;

  const rimMesh = new THREE.Mesh(
    new THREE.RingGeometry(Math.max(0.2, radius - 0.35), radius, 32, 1, thetaStart, thetaLen),
    new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  rimMesh.rotation.x = -Math.PI / 2;
  rimMesh.position.y = 0.06;

  // Inner progress disk that grows from 0 to 1 over the 0.6s windup
  const innerFill = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 32, thetaStart, thetaLen),
    new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  innerFill.rotation.x = -Math.PI / 2;
  innerFill.position.y = 0.055;
  innerFill.scale.setScalar(0.05);
  innerFill.name = 'innerFill';

  g.add(fillMesh, rimMesh, innerFill);
  return g;
}

/**
 * 3D mesh group for instant in-world ultimate effects (whirlwind rings, shockwave, chicken cone).
 */
export function createInstantUltEffect3D(
  kind: 'whirlwind' | 'can_nonball' | 'duck_ray' | 'mega_flex' | 'abduction',
  radius: number,
  colorHex: string | number,
): THREE.Group {
  const g = new THREE.Group();
  const col = new THREE.Color(colorHex);

  if (kind === 'whirlwind') {
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(
        new THREE.TorusGeometry(radius * (0.45 + i * 0.25), 0.16, 6, 24),
        createMangaToonMaterial({
          color: i % 2 === 0 ? 0xf97316 : 0xfacc15,
          emissive: 0xf97316,
          emissiveIntensity: 0.3,
        }),
      );
      r.rotation.x = Math.PI / 2 + (i - 1) * 0.12;
      r.position.y = 0.8 + i * 0.45;
      g.add(r);
    }
  } else if (kind === 'can_nonball' || kind === 'mega_flex') {
    const wave = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.2, radius * 0.72), radius, 32),
      new THREE.MeshBasicMaterial({
        color: kind === 'mega_flex' ? 0xf472b6 : 0x38bdf8,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    wave.rotation.x = -Math.PI / 2;
    wave.position.y = 0.14;
    const dome = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.92, radius, 1.4, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    dome.position.y = 0.7;
    g.add(wave, dome);
  } else if (kind === 'duck_ray') {
    const coneLen = radius;
    const coneRadius = Math.tan((22.5 * Math.PI) / 180) * coneLen;
    const coneGeo = new THREE.ConeGeometry(coneRadius, coneLen, 20, 1, true);
    // Point forward along -Z from apex at origin
    coneGeo.translate(0, -coneLen * 0.5, 0);
    coneGeo.rotateX(Math.PI / 2);
    const beam = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beam.position.y = 1.1;
    g.add(beam);
  } else if (kind === 'abduction') {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.5, radius, 32),
      new THREE.MeshBasicMaterial({
        color: 0x84cc16,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    g.add(ring);
  }

  return g;
}

