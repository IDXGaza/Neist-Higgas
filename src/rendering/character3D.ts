import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PlayerState, SkinId } from '../types/game';
import {
  countObjectTriangles,
  createDynamicOutlineMaterial,
  createMangaToonMaterial,
} from './toonMaterials';

export type Character3DAnimState =
  | 'idle'
  | 'run'
  | 'sprint'
  | 'jump'
  | 'leap'
  | 'slide'
  | 'punch'
  | 'grab'
  | 'carryIdle'
  | 'carryRun'
  | 'carrySprint'
  | 'itemThrow'
  | 'itemAim'
  | 'itemSlam'
  | 'slip'
  | 'glued'
  | 'hit'
  | 'getupFaceUp'
  | 'getupFaceDown'
  | 'ultWindup'
  | 'whirlwind'
  | 'flex'
  | 'pickleRoll'
  | 'flexGuard'
  | 'rattleBash'
  | 'victory'
  | 'defeat';

export interface CharacterJoints {
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  handL: THREE.Group;
  handR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  accessoryPivot?: THREE.Group;
}

export interface CharacterRig {
  skinId: SkinId;
  root: THREE.Group;
  lod: THREE.LOD;
  highGroup: THREE.Group;
  lowGroup: THREE.Group;
  joints: CharacterJoints;
  spaceBootsGroup: THREE.Group;
  tintableMaterials: THREE.MeshToonMaterial[];
  baseColors: THREE.Color[];
  outlineMat: THREE.ShaderMaterial;
  outlineMeshes: THREE.Mesh[];
  identityColor: THREE.Color;
  baseOutlineThickness: number;
  activeState: Character3DAnimState;
  stateTime: number;
  phase: number;
  triangleCount: number;
}

interface TargetPose {
  hipsY: number;
  hipsRotX: number;
  hipsRotY: number;
  hipsRotZ: number;
  torsoRotX: number;
  torsoRotY: number;
  torsoRotZ: number;
  headRotX: number;
  headRotY: number;
  headRotZ: number;
  armLRotX: number;
  armLRotY: number;
  armLRotZ: number;
  armRRotX: number;
  armRRotY: number;
  armRRotZ: number;
  legLRotX: number;
  legLRotZ: number;
  legRRotX: number;
  legRRotZ: number;
  accRotX: number;
  accRotY: number;
  accRotZ: number;
}

const ZERO_POSE: TargetPose = {
  hipsY: 0,
  hipsRotX: 0,
  hipsRotY: 0,
  hipsRotZ: 0,
  torsoRotX: 0,
  torsoRotY: 0,
  torsoRotZ: 0,
  headRotX: 0,
  headRotY: 0,
  headRotZ: 0,
  armLRotX: 0,
  armLRotY: 0,
  armLRotZ: -0.16,
  armRRotX: 0,
  armRRotY: 0,
  armRRotZ: 0.16,
  legLRotX: 0,
  legLRotZ: 0,
  legRRotX: 0,
  legRRotZ: 0,
  accRotX: 0,
  accRotY: 0,
  accRotZ: 0,
};

function makeMat(
  color: number,
  tintableMaterials: THREE.MeshToonMaterial[],
  baseColors: THREE.Color[],
  halftone = 0.2,
): THREE.MeshToonMaterial {
  const mat = createMangaToonMaterial({ color, halftoneStrength: halftone });
  tintableMaterials.push(mat);
  baseColors.push(new THREE.Color(color));
  return mat;
}

function createEyePair(
  parent: THREE.Object3D,
  eyeWhiteMat: THREE.Material,
  pupilMat: THREE.Material,
  y: number,
  z: number,
  sep = 0.11,
  radius = 0.065,
  crossEyed = false,
  googly = false,
): void {
  const eyeGeo = new THREE.SphereGeometry(radius, 8, 6);
  const pupilGeo = new THREE.SphereGeometry(radius * 0.45, 6, 5);
  const l = new THREE.Mesh(eyeGeo, eyeWhiteMat);
  l.position.set(-sep, y, z);
  const r = new THREE.Mesh(eyeGeo, eyeWhiteMat);
  r.position.set(sep, y + (googly ? 0.025 : 0), z);
  if (googly) r.scale.setScalar(1.22);
  parent.add(l, r);

  const pl = new THREE.Mesh(pupilGeo, pupilMat);
  pl.position.set(crossEyed ? radius * 0.38 : googly ? -radius * 0.25 : 0, googly ? -0.01 : 0, radius * 0.72);
  l.add(pl);
  const pr = new THREE.Mesh(pupilGeo, pupilMat);
  pr.position.set(crossEyed ? -radius * 0.38 : googly ? 0.02 : 0, googly ? 0.02 : 0, radius * 0.72);
  r.add(pr);
}

/**
 * Builds a complete <= 2,000-triangle cel-shaded 3D character rig with LOD, hierarchical joints,
 * and thick identity-colored outline (~4px equivalent).
 */
export function createCharacterRig(
  skinId: SkinId,
  identityColorHex: THREE.ColorRepresentation = 0x111118,
): CharacterRig {
  const root = new THREE.Group();
  const lod = new THREE.LOD();
  const highGroup = new THREE.Group();
  const lowGroup = new THREE.Group();

  const tintableMaterials: THREE.MeshToonMaterial[] = [];
  const baseColors: THREE.Color[] = [];
  const baseOutlineThickness = 0.048;
  const identityColor = new THREE.Color(identityColorHex);
  const outlineMat = createDynamicOutlineMaterial(baseOutlineThickness, identityColor, true);
  const outlineMeshes: THREE.Mesh[] = [];

  const addPart = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    outlineScale = 0,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (outlineScale > 0) {
      m.userData.needsOutline = true;
    }
    parent.add(m);
    return m;
  };

  const inkMat = makeMat(0x111118, tintableMaterials, baseColors, 0);
  const whiteMat = makeMat(0xffffff, tintableMaterials, baseColors, 0.1);

  const hips = new THREE.Group();
  hips.position.y = 0.56;
  highGroup.add(hips);

  const torso = new THREE.Group();
  hips.add(torso);

  const head = new THREE.Group();
  head.position.y = 0.62;
  torso.add(head);

  const armL = new THREE.Group();
  armL.position.set(-0.34, 0.48, 0);
  torso.add(armL);
  const handL = new THREE.Group();
  handL.position.set(0, -0.44, 0);
  armL.add(handL);

  const armR = new THREE.Group();
  armR.position.set(0.34, 0.48, 0);
  torso.add(armR);
  const handR = new THREE.Group();
  handR.position.set(0, -0.44, 0);
  armR.add(handR);

  const legL = new THREE.Group();
  legL.position.set(-0.16, 0, 0);
  hips.add(legL);

  const legR = new THREE.Group();
  legR.position.set(0.16, 0, 0);
  hips.add(legR);

  let accessoryPivot: THREE.Group | undefined;
  let primaryLodColor = 0xf97316;

  switch (skinId) {
    case 'char_1': {
      // Noodle surfer guy: yellow spiky hair, tiny sunglasses, smug grin, inflatable swim ring
      primaryLodColor = 0xf97316;
      const skinM = makeMat(0xf5b982, tintableMaterials, baseColors);
      const shirtM = makeMat(0x22c55e, tintableMaterials, baseColors);
      const shortsM = makeMat(0x38bdf8, tintableMaterials, baseColors);
      const ringM = makeMat(0xf97316, tintableMaterials, baseColors);
      const hairM = makeMat(0xfde047, tintableMaterials, baseColors);
      const lensM = makeMat(0x06b6d4, tintableMaterials, baseColors);

      addPart(torso, new THREE.CylinderGeometry(0.2, 0.17, 0.62, 8), shirtM, 0, 0.31, 0, 1);
      const ringG = new THREE.Group();
      addPart(ringG, new THREE.TorusGeometry(0.36, 0.12, 6, 12), ringM, 0, 0.08, 0, 1).rotation.x =
        Math.PI / 2;
      torso.add(ringG);
      accessoryPivot = ringG;

      addPart(head, new THREE.SphereGeometry(0.31, 10, 8), skinM, 0, 0.28, 0, 1);
      for (const [hx, hy, hz, rz] of [
        [0, 0.63, -0.02, 0],
        [-0.14, 0.58, -0.03, 0.38],
        [0.14, 0.58, -0.03, -0.38],
      ]) {
        addPart(head, new THREE.ConeGeometry(0.16, 0.32, 6), hairM, hx, hy, hz, 1).rotation.z = rz;
      }
      addPart(head, new THREE.BoxGeometry(0.42, 0.11, 0.09), inkMat, 0, 0.33, 0.315);
      addPart(head, new THREE.BoxGeometry(0.16, 0.075, 0.04), lensM, -0.1, 0.33, 0.352);
      addPart(head, new THREE.BoxGeometry(0.16, 0.075, 0.04), lensM, 0.1, 0.33, 0.352);
      addPart(head, new THREE.BoxGeometry(0.26, 0.09, 0.06), inkMat, 0, 0.16, 0.31);
      addPart(head, new THREE.BoxGeometry(0.21, 0.06, 0.05), whiteMat, 0, 0.16, 0.325);

      armL.position.set(-0.34, 0.54, 0);
      armR.position.set(0.34, 0.54, 0);
      handL.position.y = -0.58;
      handR.position.y = -0.58;
      addPart(armL, new THREE.CylinderGeometry(0.055, 0.048, 0.58, 6), skinM, 0, -0.29, 0, 1);
      addPart(armR, new THREE.CylinderGeometry(0.055, 0.048, 0.58, 6), skinM, 0, -0.29, 0, 1);
      addPart(handL, new THREE.SphereGeometry(0.115, 7, 5), skinM, 0, 0, 0, 1);
      addPart(handR, new THREE.SphereGeometry(0.115, 7, 5), skinM, 0, 0, 0, 1);

      addPart(legL, new THREE.CylinderGeometry(0.06, 0.05, 0.5, 6), shortsM, 0, -0.25, 0);
      addPart(legR, new THREE.CylinderGeometry(0.06, 0.05, 0.5, 6), shortsM, 0, -0.25, 0);
      addPart(legL, new THREE.BoxGeometry(0.16, 0.08, 0.28), shortsM, 0, -0.52, 0.06, 1);
      addPart(legR, new THREE.BoxGeometry(0.16, 0.08, 0.28), shortsM, 0, -0.52, 0.06, 1);
      break;
    }

    case 'char_2': {
      // Goofy Ninja: oversized head, black mask with huge wide eyes, headband with knot that keeps
      // falling off, pool-noodle ninja sword, tiny sandals, black cloth wrapped hands w/ mismatched tape
      primaryLodColor = 0xef4444;
      const maskM = makeMat(0x1f2430, tintableMaterials, baseColors, 0.15);
      const wrapM = makeMat(0x2d3444, tintableMaterials, baseColors, 0.15);
      const headbandM = makeMat(0xef4444, tintableMaterials, baseColors);
      const tapeYellowM = makeMat(0xfacc15, tintableMaterials, baseColors);
      const tapeRedM = makeMat(0xf43f5e, tintableMaterials, baseColors);
      const noodleSwordM = makeMat(0x22d3ee, tintableMaterials, baseColors);
      const skinM = makeMat(0xf2c094, tintableMaterials, baseColors);

      // Lean clumsy ninja tunic + mismatched tape chest patch
      addPart(torso, new THREE.CylinderGeometry(0.24, 0.27, 0.62, 8), maskM, 0, 0.31, 0, 1);
      addPart(torso, new THREE.BoxGeometry(0.34, 0.09, 0.56), headbandM, 0, 0.16, 0);
      addPart(torso, new THREE.BoxGeometry(0.18, 0.06, 0.06), tapeYellowM, -0.06, 0.36, 0.25).rotation.z = 0.28;

      // Giant bright foam pool-noodle ninja sword strapped diagonally across back + held/visible!
      const swordGroup = new THREE.Group();
      const noodleBlade = addPart(
        swordGroup,
        new THREE.CylinderGeometry(0.085, 0.085, 1.35, 8),
        noodleSwordM,
        0.15,
        0.58,
        -0.32,
        1,
      );
      noodleBlade.rotation.z = -0.52;
      const hilt = addPart(
        swordGroup,
        new THREE.CylinderGeometry(0.095, 0.095, 0.26, 7),
        tapeYellowM,
        0.48,
        0.1,
        -0.32,
      );
      hilt.rotation.z = -0.52;
      torso.add(swordGroup);

      // Oversized round masked head + huge wide startled eyes + crooked headband w/ flopping knot
      head.position.y = 0.64;
      addPart(head, new THREE.SphereGeometry(0.39, 10, 8), maskM, 0, 0.32, 0, 1);
      // Exposed eye-slit band
      addPart(head, new THREE.BoxGeometry(0.46, 0.16, 0.12), skinM, 0, 0.34, 0.32);
      createEyePair(head, whiteMat, inkMat, 0.35, 0.39, 0.12, 0.092);

      // Crooked headband tilted clumsily + dangling knot tails that keep falling off!
      const band = addPart(head, new THREE.CylinderGeometry(0.41, 0.41, 0.1, 10), headbandM, 0, 0.49, 0, 1);
      band.rotation.z = 0.16;
      const knotG = new THREE.Group();
      knotG.position.set(0.38, 0.46, -0.08);
      addPart(knotG, new THREE.SphereGeometry(0.075, 6, 5), headbandM, 0, 0, 0, 1);
      addPart(knotG, new THREE.BoxGeometry(0.07, 0.38, 0.04), headbandM, 0.08, -0.18, -0.05, 1).rotation.z = 0.36;
      addPart(knotG, new THREE.BoxGeometry(0.06, 0.3, 0.04), headbandM, 0.14, -0.14, 0.05, 1).rotation.z = 0.62;
      head.add(knotG);
      accessoryPivot = knotG;

      // Cloth-wrapped arms with mismatched red/yellow tape + bare fingertips
      addPart(armL, new THREE.CylinderGeometry(0.07, 0.065, 0.44, 6), wrapM, 0, -0.22, 0, 1);
      addPart(armR, new THREE.CylinderGeometry(0.07, 0.065, 0.44, 6), wrapM, 0, -0.22, 0, 1);
      addPart(armL, new THREE.CylinderGeometry(0.08, 0.08, 0.1, 6), tapeYellowM, 0, -0.26, 0);
      addPart(armR, new THREE.CylinderGeometry(0.08, 0.08, 0.1, 6), tapeRedM, 0, -0.18, 0);
      addPart(handL, new THREE.SphereGeometry(0.1, 7, 5), wrapM, 0, 0, 0, 1);
      addPart(handR, new THREE.SphereGeometry(0.1, 7, 5), wrapM, 0, 0, 0, 1);
      addPart(handL, new THREE.BoxGeometry(0.09, 0.05, 0.09), skinM, 0, -0.08, 0.03);
      addPart(handR, new THREE.BoxGeometry(0.09, 0.05, 0.09), skinM, 0, -0.08, 0.03);

      // Tiny sandals on tiny feet
      addPart(legL, new THREE.CylinderGeometry(0.06, 0.055, 0.46, 6), wrapM, 0, -0.23, 0);
      addPart(legR, new THREE.CylinderGeometry(0.06, 0.055, 0.46, 6), wrapM, 0, -0.23, 0);
      addPart(legL, new THREE.BoxGeometry(0.13, 0.06, 0.21), tapeYellowM, 0, -0.5, 0.04, 1);
      addPart(legR, new THREE.BoxGeometry(0.13, 0.06, 0.21), tapeYellowM, 0, -0.5, 0.04, 1);
      break;
    }

    case 'char_3': {
      // Tin-can knight: grey bucket helmet, crooked painted eyes, soup-can torso, eternal wobble
      primaryLodColor = 0x94a3b8;
      const tinM = makeMat(0xcbd5e1, tintableMaterials, baseColors);
      const rustM = makeMat(0xb45309, tintableMaterials, baseColors);
      const capeM = makeMat(0xef4444, tintableMaterials, baseColors);
      const plumeM = makeMat(0xfacc15, tintableMaterials, baseColors);

      addPart(torso, new THREE.CylinderGeometry(0.32, 0.28, 0.62, 8), tinM, 0, 0.31, 0, 1);
      addPart(torso, new THREE.CylinderGeometry(0.11, 0.11, 0.22, 6), rustM, -0.15, 0.18, 0.24);
      addPart(torso, new THREE.BoxGeometry(0.48, 0.56, 0.06), capeM, 0, 0.26, -0.29);

      head.position.y = 0.64;
      addPart(head, new THREE.CylinderGeometry(0.3, 0.33, 0.54, 9), tinM, 0, 0.27, 0, 1);
      createEyePair(head, whiteMat, inkMat, 0.33, 0.33, 0.115, 0.09, false, true);
      addPart(head, new THREE.BoxGeometry(0.22, 0.07, 0.06), inkMat, 0, 0.16, 0.335);

      const plumeG = new THREE.Group();
      addPart(plumeG, new THREE.ConeGeometry(0.12, 0.34, 6), plumeM, 0, 0.68, -0.04, 1);
      head.add(plumeG);
      accessoryPivot = plumeG;

      addPart(armL, new THREE.CylinderGeometry(0.08, 0.07, 0.44, 6), tinM, 0, -0.22, 0, 1);
      addPart(armR, new THREE.CylinderGeometry(0.08, 0.07, 0.44, 6), rustM, 0, -0.22, 0, 1);
      addPart(handL, new THREE.BoxGeometry(0.18, 0.18, 0.18), tinM, 0, 0, 0, 1);
      addPart(handR, new THREE.BoxGeometry(0.18, 0.18, 0.18), rustM, 0, 0, 0, 1);
      addPart(handR, new THREE.BoxGeometry(0.07, 0.52, 0.14), rustM, 0, -0.02, 0.24, 1).rotation.x =
        Math.PI * 0.42;

      addPart(legL, new THREE.CylinderGeometry(0.08, 0.07, 0.46, 6), tinM, 0, -0.23, 0);
      addPart(legR, new THREE.CylinderGeometry(0.08, 0.07, 0.46, 6), tinM, 0, -0.23, 0);
      addPart(legL, new THREE.BoxGeometry(0.18, 0.12, 0.26), tinM, 0, -0.49, 0.05, 1);
      addPart(legR, new THREE.BoxGeometry(0.18, 0.12, 0.26), tinM, 0, -0.49, 0.05, 1);
      break;
    }

    case 'char_4': {
      // Pickle suit: giant bumpy green pickle, bulging eyes, open mouth, stubby limbs
      primaryLodColor = 0x22c55e;
      const pickleM = makeMat(0x22c55e, tintableMaterials, baseColors);
      const wartM = makeMat(0x15803d, tintableMaterials, baseColors);
      const skinM = makeMat(0xf6bd96, tintableMaterials, baseColors);

      addPart(torso, new THREE.CapsuleGeometry(0.36, 0.72, 4, 9), pickleM, 0, 0.52, 0, 1);
      addPart(torso, new THREE.CylinderGeometry(0.05, 0.07, 0.16, 6), wartM, 0, 1.24, 0);
      for (const [bx, by, bz] of [
        [-0.31, 0.35, 0.16],
        [0.32, 0.6, 0.14],
        [-0.28, 0.85, -0.15],
        [0.24, 0.25, -0.22],
      ]) {
        addPart(torso, new THREE.SphereGeometry(0.06, 5, 4), wartM, bx, by, bz);
      }

      head.position.y = 0.72;
      addPart(head, new THREE.SphereGeometry(0.23, 8, 6), skinM, 0, 0, 0.24);
      createEyePair(head, whiteMat, inkMat, 0.06, 0.44, 0.075, 0.048);
      addPart(head, new THREE.BoxGeometry(0.15, 0.07, 0.05), inkMat, 0, -0.07, 0.445);
      createEyePair(head, whiteMat, inkMat, 0.36, 0.33, 0.14, 0.092);

      armL.position.set(-0.37, 0.48, 0);
      armR.position.set(0.37, 0.48, 0);
      handL.position.y = -0.26;
      handR.position.y = -0.26;
      addPart(armL, new THREE.CylinderGeometry(0.055, 0.05, 0.26, 6), skinM, 0, -0.13, 0);
      addPart(armR, new THREE.CylinderGeometry(0.055, 0.05, 0.26, 6), skinM, 0, -0.13, 0);
      addPart(handL, new THREE.SphereGeometry(0.09, 6, 5), skinM, 0, 0, 0, 1);
      addPart(handR, new THREE.SphereGeometry(0.09, 6, 5), skinM, 0, 0, 0, 1);

      hips.position.y = 0.42;
      addPart(legL, new THREE.CylinderGeometry(0.06, 0.05, 0.34, 6), skinM, 0, -0.17, 0);
      addPart(legR, new THREE.CylinderGeometry(0.06, 0.05, 0.34, 6), skinM, 0, -0.17, 0);
      addPart(legL, new THREE.BoxGeometry(0.15, 0.1, 0.24), wartM, 0, -0.37, 0.05, 1);
      addPart(legR, new THREE.BoxGeometry(0.15, 0.1, 0.24), wartM, 0, -0.37, 0.05, 1);
      break;
    }

    case 'char_5': {
      // Scientist: orange wild hair, mismatched goggles, one giant tooth, singed lab coat, yellow gloves
      primaryLodColor = 0xfacc15;
      const coatM = makeMat(0xf8fafc, tintableMaterials, baseColors);
      const scorchM = makeMat(0x451a03, tintableMaterials, baseColors);
      const hairM = makeMat(0xf97316, tintableMaterials, baseColors);
      const skinM = makeMat(0xf5c29b, tintableMaterials, baseColors);
      const gloveM = makeMat(0xfde047, tintableMaterials, baseColors);
      const goggleL = makeMat(0x22d3ee, tintableMaterials, baseColors);
      const goggleR = makeMat(0x84cc16, tintableMaterials, baseColors);

      addPart(torso, new THREE.CylinderGeometry(0.24, 0.32, 0.66, 8), coatM, 0, 0.32, 0, 1);
      addPart(torso, new THREE.SphereGeometry(0.08, 6, 5), scorchM, -0.15, 0.2, 0.26);
      addPart(torso, new THREE.SphereGeometry(0.07, 6, 5), scorchM, 0.18, 0.42, -0.24);

      addPart(head, new THREE.SphereGeometry(0.32, 9, 7), skinM, 0, 0.3, 0, 1);
      for (let i = -2; i <= 2; i++) {
        const spike = addPart(
          head,
          new THREE.ConeGeometry(0.12, 0.38, 5),
          hairM,
          i * 0.14,
          0.58 - Math.abs(i) * 0.05,
          -0.06,
          1,
        );
        spike.rotation.z = -i * 0.32;
      }
      addPart(head, new THREE.CylinderGeometry(0.115, 0.115, 0.09, 8), goggleL, -0.13, 0.36, 0.32, 1).rotation.x =
        Math.PI / 2;
      addPart(head, new THREE.CylinderGeometry(0.08, 0.08, 0.09, 8), goggleR, 0.13, 0.37, 0.32, 1).rotation.x =
        Math.PI / 2;
      addPart(head, new THREE.BoxGeometry(0.24, 0.12, 0.06), inkMat, 0, 0.15, 0.32);
      addPart(head, new THREE.BoxGeometry(0.095, 0.11, 0.07), whiteMat, 0.02, 0.17, 0.34);

      addPart(armL, new THREE.CylinderGeometry(0.07, 0.065, 0.44, 6), coatM, 0, -0.22, 0);
      addPart(armR, new THREE.CylinderGeometry(0.07, 0.065, 0.44, 6), coatM, 0, -0.22, 0);
      addPart(handL, new THREE.SphereGeometry(0.13, 7, 5), gloveM, 0, 0, 0, 1);
      addPart(handR, new THREE.SphereGeometry(0.13, 7, 5), gloveM, 0, 0, 0, 1);

      addPart(legL, new THREE.CylinderGeometry(0.07, 0.06, 0.48, 6), scorchM, 0, -0.24, 0);
      addPart(legR, new THREE.CylinderGeometry(0.07, 0.06, 0.48, 6), scorchM, 0, -0.24, 0);
      addPart(legL, new THREE.BoxGeometry(0.16, 0.11, 0.25), inkMat, 0, -0.5, 0.05, 1);
      addPart(legR, new THREE.BoxGeometry(0.16, 0.11, 0.25), inkMat, 0, -0.5, 0.05, 1);
      break;
    }

    case 'char_6': {
      // Duck bodybuilder: white duck head, orange beak, small tutu-pink bow, tan muscular arms, pink tutu
      primaryLodColor = 0xf472b6;
      const whiteDuckM = makeMat(0xf8fafc, tintableMaterials, baseColors);
      const tanMusclesM = makeMat(0xd69b70, tintableMaterials, baseColors);
      const tankM = makeMat(0x1e293b, tintableMaterials, baseColors);
      const tutuM = makeMat(0xf472b6, tintableMaterials, baseColors);
      const beakM = makeMat(0xf97316, tintableMaterials, baseColors);

      addPart(torso, new THREE.CylinderGeometry(0.42, 0.26, 0.64, 8), tankM, 0, 0.34, 0, 1);
      const tutuG = new THREE.Group();
      addPart(tutuG, new THREE.CylinderGeometry(0.28, 0.54, 0.22, 10), tutuM, 0, 0.05, 0, 1);
      torso.add(tutuG);
      accessoryPivot = tutuG;

      addPart(head, new THREE.SphereGeometry(0.3, 9, 7), whiteDuckM, 0, 0.3, 0, 1);
      addPart(head, new THREE.BoxGeometry(0.24, 0.09, 0.24), beakM, 0, 0.22, 0.35, 1);
      createEyePair(head, whiteMat, inkMat, 0.36, 0.3, 0.1, 0.06);
      // Small pink tutu bow on head
      addPart(head, new THREE.BoxGeometry(0.18, 0.09, 0.07), tutuM, 0.14, 0.58, 0.08, 1);

      // Tan muscular human arms + white feather cuffs + orange webbed gloves
      armL.position.set(-0.46, 0.52, 0);
      armR.position.set(0.46, 0.52, 0);
      addPart(armL, new THREE.SphereGeometry(0.17, 7, 5), tanMusclesM, 0, -0.14, 0, 1);
      addPart(armR, new THREE.SphereGeometry(0.17, 7, 5), tanMusclesM, 0, -0.14, 0, 1);
      addPart(armL, new THREE.CylinderGeometry(0.11, 0.09, 0.3, 6), tanMusclesM, 0, -0.32, 0);
      addPart(armR, new THREE.CylinderGeometry(0.11, 0.09, 0.3, 6), tanMusclesM, 0, -0.32, 0);
      addPart(handL, new THREE.CylinderGeometry(0.13, 0.13, 0.08, 7), whiteDuckM, 0, 0.06, 0);
      addPart(handR, new THREE.CylinderGeometry(0.13, 0.13, 0.08, 7), whiteDuckM, 0, 0.06, 0);
      addPart(handL, new THREE.SphereGeometry(0.14, 7, 5), beakM, 0, -0.02, 0, 1);
      addPart(handR, new THREE.SphereGeometry(0.14, 7, 5), beakM, 0, -0.02, 0, 1);

      addPart(legL, new THREE.CylinderGeometry(0.08, 0.06, 0.48, 6), tanMusclesM, 0, -0.24, 0);
      addPart(legR, new THREE.CylinderGeometry(0.08, 0.06, 0.48, 6), tanMusclesM, 0, -0.24, 0);
      addPart(legL, new THREE.BoxGeometry(0.2, 0.08, 0.28), beakM, 0, -0.5, 0.06, 1);
      addPart(legR, new THREE.BoxGeometry(0.2, 0.08, 0.28), beakM, 0, -0.5, 0.06, 1);
      break;
    }

    case 'char_7': {
      // Alien: green head, crossed eyes, tongue out, hoodie, strictly 3-finger hands
      primaryLodColor = 0x84cc16;
      const alienM = makeMat(0x84cc16, tintableMaterials, baseColors);
      const hoodieM = makeMat(0xa855f7, tintableMaterials, baseColors);
      const cuffM = makeMat(0x2dd4bf, tintableMaterials, baseColors);
      const tongueM = makeMat(0xf472b6, tintableMaterials, baseColors);

      addPart(torso, new THREE.CylinderGeometry(0.27, 0.3, 0.58, 8), hoodieM, 0, 0.3, 0, 1);
      addPart(torso, new THREE.BoxGeometry(0.28, 0.16, 0.08), cuffM, 0, 0.18, 0.29);

      addPart(head, new THREE.SphereGeometry(0.35, 9, 7), alienM, 0, 0.32, 0, 1);
      addPart(head, new THREE.CylinderGeometry(0.025, 0.03, 0.24, 5), alienM, -0.14, 0.68, 0).rotation.z = 0.25;
      addPart(head, new THREE.CylinderGeometry(0.025, 0.03, 0.24, 5), alienM, 0.14, 0.68, 0).rotation.z = -0.25;
      addPart(head, new THREE.SphereGeometry(0.06, 5, 4), alienM, -0.17, 0.8, 0, 1);
      addPart(head, new THREE.SphereGeometry(0.06, 5, 4), alienM, 0.17, 0.8, 0, 1);
      createEyePair(head, whiteMat, inkMat, 0.36, 0.34, 0.125, 0.082, true, false);
      addPart(head, new THREE.BoxGeometry(0.22, 0.09, 0.06), inkMat, 0, 0.16, 0.35);
      addPart(head, new THREE.BoxGeometry(0.095, 0.15, 0.06), tongueM, 0.05, 0.1, 0.385, 1).rotation.x = -0.25;

      addPart(armL, new THREE.CylinderGeometry(0.075, 0.085, 0.42, 6), hoodieM, 0, -0.21, 0, 1);
      addPart(armR, new THREE.CylinderGeometry(0.075, 0.085, 0.42, 6), hoodieM, 0, -0.21, 0, 1);
      for (const hGrp of [handL, handR]) {
        addPart(hGrp, new THREE.SphereGeometry(0.095, 6, 5), alienM, 0, 0, 0, 1);
        addPart(hGrp, new THREE.CapsuleGeometry(0.03, 0.08, 3, 5), alienM, -0.07, -0.09, 0.03);
        addPart(hGrp, new THREE.CapsuleGeometry(0.03, 0.09, 3, 5), alienM, 0, -0.11, 0.04);
        addPart(hGrp, new THREE.CapsuleGeometry(0.03, 0.08, 3, 5), alienM, 0.07, -0.09, 0.03);
      }

      addPart(legL, new THREE.CylinderGeometry(0.06, 0.055, 0.46, 6), alienM, 0, -0.23, 0);
      addPart(legR, new THREE.CylinderGeometry(0.06, 0.055, 0.46, 6), alienM, 0, -0.23, 0);
      addPart(legL, new THREE.BoxGeometry(0.16, 0.1, 0.24), hoodieM, 0, -0.48, 0.05, 1);
      addPart(legR, new THREE.BoxGeometry(0.16, 0.1, 0.24), hoodieM, 0, -0.48, 0.05, 1);
      break;
    }

    case 'char_8': {
      // Cone wizard: orange traffic cone hat, tired eyes, blue bathrobe, cardboard star wand
      primaryLodColor = 0x3b82f6;
      const robeM = makeMat(0x3b82f6, tintableMaterials, baseColors);
      const coneM = makeMat(0xf97316, tintableMaterials, baseColors);
      const skinM = makeMat(0xf5c29b, tintableMaterials, baseColors);
      const hairM = makeMat(0x78350f, tintableMaterials, baseColors);
      const cardboardM = makeMat(0xd97706, tintableMaterials, baseColors);

      addPart(torso, new THREE.CylinderGeometry(0.26, 0.34, 0.66, 8), robeM, 0, 0.32, 0, 1);
      addPart(torso, new THREE.BoxGeometry(0.56, 0.08, 0.62), whiteMat, 0, 0.22, 0);

      addPart(head, new THREE.SphereGeometry(0.3, 9, 7), skinM, 0, 0.28, 0, 1);
      addPart(head, new THREE.SphereGeometry(0.29, 7, 5), hairM, 0, 0.33, -0.05);
      createEyePair(head, whiteMat, inkMat, 0.31, 0.305, 0.095, 0.068);
      addPart(head, new THREE.BoxGeometry(0.12, 0.06, 0.05), inkMat, 0, 0.15, 0.31);

      const coneG = new THREE.Group();
      addPart(coneG, new THREE.BoxGeometry(0.54, 0.06, 0.54), coneM, 0, 0.52, 0, 1);
      addPart(coneG, new THREE.ConeGeometry(0.22, 0.52, 8), coneM, 0, 0.78, 0, 1);
      addPart(coneG, new THREE.CylinderGeometry(0.14, 0.17, 0.12, 8), whiteMat, 0, 0.72, 0);
      head.add(coneG);
      accessoryPivot = coneG;

      addPart(armL, new THREE.CylinderGeometry(0.08, 0.1, 0.44, 6), robeM, 0, -0.22, 0, 1);
      addPart(armR, new THREE.CylinderGeometry(0.08, 0.1, 0.44, 6), robeM, 0, -0.22, 0, 1);
      addPart(handL, new THREE.SphereGeometry(0.1, 6, 5), skinM, 0, 0, 0, 1);
      addPart(handR, new THREE.SphereGeometry(0.1, 6, 5), skinM, 0, 0, 0, 1);
      addPart(handR, new THREE.CylinderGeometry(0.02, 0.02, 0.42, 5), cardboardM, 0, 0.04, 0.2).rotation.x =
        Math.PI * 0.45;
      addPart(handR, new THREE.OctahedronGeometry(0.12, 0), cardboardM, 0, 0.09, 0.4, 1);

      addPart(legL, new THREE.CylinderGeometry(0.07, 0.06, 0.46, 6), robeM, 0, -0.23, 0);
      addPart(legR, new THREE.CylinderGeometry(0.07, 0.06, 0.46, 6), robeM, 0, -0.23, 0);
      addPart(legL, new THREE.BoxGeometry(0.16, 0.1, 0.25), whiteMat, 0, -0.49, 0.05, 1);
      addPart(legR, new THREE.BoxGeometry(0.16, 0.1, 0.25), whiteMat, 0, -0.49, 0.05, 1);
      break;
    }
  }

  // Batch static sub-meshes per animated joint into 1 vertex-colored Mesh + 1 merged Outline Mesh
  const charMat = createMangaToonMaterial({
    color: 0xffffff,
    halftoneStrength: 0.18,
    vertexColors: true,
  });
  tintableMaterials.length = 0;
  baseColors.length = 0;
  tintableMaterials.push(charMat);
  baseColors.push(new THREE.Color(0xffffff));

  const bakeSubGeo = (
    srcGeo: THREE.BufferGeometry,
    relMat: THREE.Matrix4,
    col: THREE.Color,
  ): THREE.BufferGeometry => {
    const g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
    g.applyMatrix4(relMat);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const count = g.getAttribute('position').count;
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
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
  };

  highGroup.updateMatrixWorld(true);
  const jointList: THREE.Group[] = [torso, head, armL, armR, handL, handR, legL, legR];
  if (accessoryPivot) jointList.push(accessoryPivot);
  const jointSet = new Set<THREE.Object3D>(jointList);
  const invJointWorld = new THREE.Matrix4();
  const relMat = new THREE.Matrix4();

  for (const jGrp of jointList) {
    invJointWorld.copy(jGrp.matrixWorld).invert();
    const mainGeos: THREE.BufferGeometry[] = [];
    const outlineGeos: THREE.BufferGeometry[] = [];
    const nonJointChildren = jGrp.children.filter((c) => !jointSet.has(c));

    const collectMeshes = (obj: THREE.Object3D) => {
      if (obj !== jGrp && jointSet.has(obj)) return;
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        relMat.multiplyMatrices(invJointWorld, mesh.matrixWorld);
        const mCol = (mesh.material as THREE.MeshToonMaterial).color ?? new THREE.Color(0xffffff);
        const baked = bakeSubGeo(mesh.geometry, relMat, mCol);
        mainGeos.push(baked);
        if (mesh.userData.needsOutline) {
          outlineGeos.push(baked.clone());
        }
      }
      for (const ch of obj.children) {
        collectMeshes(ch);
      }
    };

    for (const child of nonJointChildren) {
      collectMeshes(child);
      jGrp.remove(child);
    }

    if (mainGeos.length > 0) {
      const mergedMain = mainGeos.length === 1 ? mainGeos[0] : mergeGeometries(mainGeos, false);
      if (mergedMain) {
        jGrp.add(new THREE.Mesh(mergedMain, charMat));
      }
    }
    if (outlineGeos.length > 0) {
      const mergedOut = outlineGeos.length === 1 ? outlineGeos[0] : mergeGeometries(outlineGeos, false);
      if (mergedOut) {
        const outMesh = new THREE.Mesh(mergedOut, outlineMat);
        outMesh.name = 'joint_outline';
        outMesh.raycast = () => {};
        outlineMeshes.push(outMesh);
        jGrp.add(outMesh);
      }
    }
  }

  // Space Boots glowing hover pods & orbiting star trail (batched)
  const spaceBootsGroup = new THREE.Group();
  spaceBootsGroup.visible = false;
  const bootGlowMat = createMangaToonMaterial({
    color: 0x22d3ee,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.45,
  });
  const soleGlowMat = createMangaToonMaterial({
    color: 0xf97316,
    emissive: 0xf97316,
    emissiveIntensity: 0.45,
  });
  for (const leg of [legL, legR]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.14, 7), bootGlowMat);
    pod.position.set(0, -0.49, 0.04);
    const thruster = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.06, 0.1, 7), soleGlowMat);
    thruster.position.set(0, -0.57, 0.04);
    leg.add(pod, thruster);
    spaceBootsGroup.add(pod, thruster);
  }
  const starOrbit = new THREE.Group();
  starOrbit.name = 'spaceBootStars';
  const starMat = createMangaToonMaterial({
    color: 0xfde047,
    emissive: 0xfacc15,
    emissiveIntensity: 0.5,
  });
  const starGeos: THREE.BufferGeometry[] = [];
  for (let s = 0; s < 3; s++) {
    const a = (s / 3) * Math.PI * 2;
    const sg = new THREE.OctahedronGeometry(0.08, 0);
    sg.translate(Math.cos(a) * 0.58, 0.14, Math.sin(a) * 0.58);
    starGeos.push(sg);
  }
  const mergedStars = mergeGeometries(starGeos, false);
  if (mergedStars) {
    starOrbit.add(new THREE.Mesh(mergedStars, starMat));
  }
  highGroup.add(starOrbit);
  spaceBootsGroup.add(starOrbit);

  // Simplified distant LOD silhouette (1 merged mesh + 1 outline = 2 draw calls)
  const lodCol = new THREE.Color(primaryLodColor);
  const lowBodyGeo = bakeSubGeo(
    new THREE.CylinderGeometry(0.32, 0.34, 1.25, 6),
    new THREE.Matrix4().makeTranslation(0, 0.65, 0),
    lodCol,
  );
  const lowHeadGeo = bakeSubGeo(
    new THREE.SphereGeometry(0.34, 6, 5),
    new THREE.Matrix4().makeTranslation(0, 1.52, 0),
    lodCol,
  );
  const mergedLowGeo = mergeGeometries([lowBodyGeo, lowHeadGeo], false) ?? lowBodyGeo;
  const lowMesh = new THREE.Mesh(mergedLowGeo, charMat);
  const lowOut = new THREE.Mesh(mergedLowGeo, outlineMat);
  lowOut.name = 'low_lod_outline';
  lowOut.raycast = () => {};
  outlineMeshes.push(lowOut);
  lowGroup.add(lowMesh, lowOut);

  lod.addLevel(highGroup, 0);
  lod.addLevel(lowGroup, 14);
  root.add(lod);

  const triangleCount = countObjectTriangles(highGroup);

  return {
    skinId,
    root,
    lod,
    highGroup,
    lowGroup,
    joints: { hips, torso, head, armL, armR, handL, handR, legL, legR, accessoryPivot },
    spaceBootsGroup,
    tintableMaterials,
    baseColors,
    outlineMat,
    outlineMeshes,
    identityColor,
    baseOutlineThickness,
    activeState: 'idle',
    stateTime: 0,
    phase: Math.random() * Math.PI * 2,
    triangleCount,
  };
}

export function setCharacterSpaceBoots(
  rig: CharacterRig,
  remainingSec: number,
  elapsed: number,
): void {
  const active = remainingSec > 0;
  const flickerShow = !active ? false : remainingSec > 1.5 || Math.floor(elapsed * 12) % 2 === 0;
  for (const child of rig.spaceBootsGroup.children) {
    child.visible = flickerShow;
    if (child.name === 'spaceBootStars' && flickerShow) {
      child.rotation.y = elapsed * 5.2;
      child.position.y = Math.sin(elapsed * 7) * 0.08;
    }
  }
}

export function setCharacterOutlineMode(
  rig: CharacterRig,
  opts: {
    colorHex?: THREE.ColorRepresentation;
    thickness?: number;
    throughWalls?: boolean;
  },
): void {
  const mat = rig.outlineMat;
  const targetCol = opts.colorHex !== undefined ? new THREE.Color(opts.colorHex) : rig.identityColor;
  mat.uniforms.uColor.value.copy(targetCol);
  mat.uniforms.uThickness.value = opts.thickness ?? rig.baseOutlineThickness;

  const wantDepthTest = !opts.throughWalls;
  if (mat.depthTest !== wantDepthTest) {
    mat.depthTest = wantDepthTest;
    mat.depthWrite = wantDepthTest;
    mat.needsUpdate = true;
    for (const m of rig.outlineMeshes) {
      m.renderOrder = opts.throughWalls ? 999 : 0;
    }
  }
}

export function resolvePlayer3DAnimState(
  p: Pick<
    PlayerState,
    | 'grounded'
    | 'sliding'
    | 'sprinting'
    | 'carryingLoot'
    | 'slipTimer'
    | 'slowTimer'
    | 'hitFlashTimer'
    | 'vx'
    | 'vz'
    | 'animAction'
    | 'animActionTimer'
    | 'ragdollGetUpTimer'
    | 'getUpVariant'
    | 'ultimateWindupTimer'
    | 'ultimateChannelTimer'
    | 'ultimateActiveId'
    | 'pickleRollTimer'
    | 'flexGuardTimer'
    | 'rattleBashTimer'
    | 'leapTimer'
  >,
): Character3DAnimState {
  if (p.slipTimer > 0) return 'slip';
  if ((p.ragdollGetUpTimer ?? 0) > 0) {
    return p.getUpVariant === 'faceDown' ? 'getupFaceDown' : 'getupFaceUp';
  }
  if ((p.ultimateWindupTimer ?? 0) > 0) return 'ultWindup';
  if ((p.ultimateChannelTimer ?? 0) > 0) {
    if (p.ultimateActiveId === 'mega_flex') return 'flex';
    if (p.ultimateActiveId === 'noodle_whirlwind') return 'whirlwind';
  }
  if ((p.leapTimer ?? 0) > 0) return 'leap';
  if ((p.pickleRollTimer ?? 0) > 0) return 'pickleRoll';
  if ((p.flexGuardTimer ?? 0) > 0) return 'flexGuard';
  if ((p.rattleBashTimer ?? 0) > 0) return 'rattleBash';
  if (p.hitFlashTimer > 0.04) return 'hit';
  if (p.animActionTimer && p.animActionTimer > 0 && p.animAction && p.animAction !== 'none') {
    if (p.animAction === 'punch') return 'punch';
    if (p.animAction === 'grab') return 'grab';
    if (p.animAction === 'item_throw') return 'itemThrow';
    if (p.animAction === 'item_aim') return 'itemAim';
    if (p.animAction === 'item_slam') return 'itemSlam';
    if (p.animAction === 'ult_windup') return 'ultWindup';
  }
  if (p.sliding) return 'slide';
  if (!p.grounded) return 'jump';
  if (p.slowTimer > 0) return 'glued';

  const speed = Math.hypot(p.vx, p.vz);
  if (p.carryingLoot) {
    if (p.sprinting) return 'carrySprint';
    if (speed > 1.2) return 'carryRun';
    return 'carryIdle';
  }
  if (p.sprinting) return 'sprint';
  if (speed > 1.2) return 'run';
  return 'idle';
}

export function computeTargetPose(
  skinId: SkinId,
  state: Character3DAnimState,
  t: number,
  speedRatio: number,
): TargetPose {
  const pose: TargetPose = { ...ZERO_POSE };
  const baseHipsY = skinId === 'char_4' ? 0.42 : 0.56;
  pose.hipsY = baseHipsY;

  const wobble = skinId === 'char_3' ? 1.55 : skinId === 'char_1' || skinId === 'char_2' ? 1.28 : 1.0;

  switch (state) {
    case 'idle': {
      pose.hipsY = baseHipsY + Math.sin(t * 2.8) * 0.035;
      pose.torsoRotZ = Math.sin(t * 2.2) * 0.05 * wobble;
      pose.headRotY = Math.sin(t * 1.4) * 0.14;
      pose.armLRotX = Math.sin(t * 2.8) * 0.1;
      pose.armRRotX = -Math.sin(t * 2.8) * 0.1;
      if (skinId === 'char_1') {
        pose.armLRotZ = -0.36;
        pose.armRRotZ = 0.36;
      }
      break;
    }

    case 'run':
    case 'glued': {
      const freq = state === 'glued' ? 6.5 : 10.5 * Math.max(0.6, speedRatio);
      const amp = state === 'glued' ? 0.45 : 0.82;
      const s = Math.sin(t * freq);
      pose.hipsY = baseHipsY + Math.abs(Math.cos(t * freq)) * 0.11;
      pose.torsoRotX = state === 'glued' ? 0.12 : 0.18;
      pose.torsoRotZ = s * 0.09 * wobble;
      pose.headRotZ = -s * 0.06 * wobble;
      pose.legLRotX = s * amp;
      pose.legRRotX = -s * amp;
      pose.armLRotX = -s * amp * 1.05;
      pose.armRRotX = s * amp * 1.05;
      if (skinId === 'char_1') {
        pose.armLRotZ = -0.35 - Math.cos(t * freq) * 0.22;
        pose.armRRotZ = 0.35 + Math.cos(t * freq) * 0.22;
      }
      break;
    }

    case 'sprint': {
      const freq = 14;
      const s = Math.sin(t * freq);
      pose.hipsY = baseHipsY + Math.abs(Math.cos(t * freq)) * 0.15;
      pose.torsoRotX = 0.32;
      pose.torsoRotZ = s * 0.12 * wobble;
      pose.legLRotX = s * 1.1;
      pose.legRRotX = -s * 1.1;
      pose.armLRotX = -s * 1.2;
      pose.armRRotX = s * 1.2;
      pose.armLRotZ = -0.22;
      pose.armRRotZ = 0.22;
      break;
    }

    case 'jump': {
      pose.hipsY = baseHipsY + 0.08;
      pose.torsoRotX = -0.1;
      pose.armLRotX = -1.7;
      pose.armRRotX = -1.7;
      pose.armLRotZ = -0.48;
      pose.armRRotZ = 0.48;
      pose.legLRotX = -0.55;
      pose.legRRotX = 0.35;
      break;
    }

    case 'leap': {
      pose.hipsY = baseHipsY + 0.14;
      pose.torsoRotX = 0.55;
      pose.armLRotX = -2.4;
      pose.armRRotX = -2.4;
      pose.armLRotZ = -0.22;
      pose.armRRotZ = 0.22;
      pose.legLRotX = 0.65;
      pose.legRRotX = 0.35;
      break;
    }

    case 'slide': {
      pose.hipsY = baseHipsY * 0.45;
      pose.hipsRotX = -0.92;
      pose.headRotX = 0.68;
      pose.armLRotX = 0.7;
      pose.armLRotZ = -0.45;
      pose.armRRotX = 0.55;
      pose.armRRotZ = 0.45;
      pose.legLRotX = -0.35;
      pose.legRRotX = 0.15;
      break;
    }

    case 'punch': {
      const p = Math.sin(Math.min(1, t * 3.0) * Math.PI);
      pose.torsoRotY = p * 0.75;
      pose.torsoRotX = 0.25 * p;
      pose.armRRotX = -1.55 * p - 0.3;
      pose.armRRotY = -0.4 * p;
      pose.armLRotX = 0.5 * p;
      break;
    }

    case 'grab': {
      const g = Math.sin(Math.min(1, t * 2.8) * Math.PI);
      pose.torsoRotX = 0.28 * g;
      pose.armLRotX = -1.45 * g - 0.2;
      pose.armRRotX = -1.45 * g - 0.2;
      pose.armLRotZ = 0.22 * g;
      pose.armRRotZ = -0.22 * g;
      break;
    }

    case 'carryIdle':
    case 'carryRun':
    case 'carrySprint': {
      const moving = state !== 'carryIdle';
      const freq = state === 'carrySprint' ? 12 : 9.5;
      const s = moving ? Math.sin(t * freq) : 0;
      pose.hipsY = baseHipsY + (moving ? Math.abs(Math.cos(t * freq)) * 0.1 : Math.sin(t * 2.5) * 0.03);
      pose.torsoRotX = state === 'carrySprint' ? 0.18 : 0.06;
      pose.torsoRotZ = s * 0.08 * wobble;
      pose.armLRotX = -2.25;
      pose.armRRotX = -2.25;
      pose.armLRotZ = 0.22;
      pose.armRRotZ = -0.22;
      pose.legLRotX = s * 0.85;
      pose.legRRotX = -s * 0.85;
      break;
    }

    case 'itemThrow': {
      const sw = Math.sin(Math.min(1, t * 2.6) * Math.PI);
      pose.torsoRotY = 0.55 * sw;
      pose.armRRotX = -2.3 + sw * 2.1;
      pose.armLRotX = 0.3;
      break;
    }

    case 'itemAim': {
      pose.torsoRotY = -0.25;
      pose.armRRotX = -1.42;
      pose.armLRotX = -1.25;
      pose.armLRotZ = 0.32;
      break;
    }

    case 'itemSlam': {
      const sl = Math.min(1, t * 2.6);
      const arc = sl < 0.4 ? -sl * 2.5 : Math.sin(((sl - 0.4) / 0.6) * Math.PI * 0.7);
      pose.torsoRotX = Math.max(0, arc) * 0.55;
      pose.armLRotX = -2.4 + arc * 1.9;
      pose.armRRotX = -2.4 + arc * 1.9;
      break;
    }

    case 'slip': {
      pose.hipsY = baseHipsY * 0.65;
      pose.hipsRotX = -0.85;
      pose.hipsRotZ = Math.sin(t * 18) * 0.55;
      pose.armLRotX = -1.8 + Math.sin(t * 22) * 0.6;
      pose.armRRotX = -1.8 - Math.sin(t * 22) * 0.6;
      pose.legLRotX = -1.2;
      pose.legRRotX = -0.9;
      break;
    }

    case 'hit': {
      pose.torsoRotX = -0.45;
      pose.headRotX = -0.35;
      pose.armLRotZ = -0.9;
      pose.armRRotZ = 0.9;
      break;
    }

    case 'getupFaceUp': {
      // 0.6s push-up from lying on back -> spring bounce into ready stance
      const u = Math.min(1, t / 0.6);
      const sit = u < 0.45 ? u / 0.45 : 1;
      const bounce = u > 0.6 ? Math.sin(((u - 0.6) / 0.4) * Math.PI) * 0.14 : 0;
      pose.hipsY = baseHipsY * (0.28 + 0.72 * sit) + bounce;
      pose.hipsRotX = -1.25 * (1 - sit);
      pose.torsoRotX = 0.35 * (1 - Math.abs(u - 0.5) * 2);
      pose.armLRotX = u < 0.5 ? 0.75 : -0.4 * (1 - u);
      pose.armRRotX = u < 0.5 ? 0.75 : -0.4 * (1 - u);
      pose.legLRotX = -0.65 * (1 - sit);
      pose.legRRotX = -0.45 * (1 - sit);
      if (skinId === 'char_1') {
        pose.armLRotZ = -0.65;
        pose.armRRotZ = 0.65;
      } else if (skinId === 'char_3') {
        pose.torsoRotZ = Math.sin(u * 26) * 0.22 * (1 - u);
      } else if (skinId === 'char_6') {
        pose.armLRotZ = -0.4 - Math.sin(u * 22) * 0.45;
        pose.armRRotZ = 0.4 + Math.sin(u * 22) * 0.45;
      }
      break;
    }

    case 'getupFaceDown': {
      // 0.6s push off floor face-down -> hop up with comic bounce
      const u = Math.min(1, t / 0.6);
      const push = u < 0.5 ? u / 0.5 : 1;
      const bounce = u > 0.58 ? Math.sin(((u - 0.58) / 0.42) * Math.PI) * 0.16 : 0;
      pose.hipsY = baseHipsY * (0.24 + 0.76 * push) + bounce;
      pose.hipsRotX = 1.3 * (1 - push);
      pose.headRotX = -0.45 * (1 - u);
      pose.armLRotX = u < 0.5 ? -1.15 : -0.3 * (1 - u);
      pose.armRRotX = u < 0.5 ? -1.15 : -0.3 * (1 - u);
      pose.legLRotX = 0.5 * (1 - push);
      pose.legRRotX = 0.35 * (1 - push);
      if (skinId === 'char_1') {
        pose.armLRotZ = -0.65;
        pose.armRRotZ = 0.65;
      } else if (skinId === 'char_3') {
        pose.torsoRotZ = Math.sin(u * 26) * 0.22 * (1 - u);
      } else if (skinId === 'char_6') {
        pose.armLRotZ = -0.4 - Math.sin(u * 22) * 0.45;
        pose.armRRotZ = 0.4 + Math.sin(u * 22) * 0.45;
      }
      break;
    }

    case 'ultWindup': {
      // 0.6s charge crouch with arms raised ready to slam
      const p = Math.min(1, t / 0.6);
      pose.hipsY = baseHipsY * (0.85 - p * 0.12);
      pose.torsoRotX = -0.18 + p * 0.35;
      pose.armLRotX = -2.2 + p * 0.4;
      pose.armRRotX = -2.2 + p * 0.4;
      pose.armLRotZ = -0.38;
      pose.armRRotZ = 0.38;
      break;
    }

    case 'whirlwind': {
      // 2s spinning noodle helicopter tornado
      pose.hipsY = baseHipsY + 0.14;
      pose.hipsRotY = t * 18;
      pose.armLRotZ = -1.45;
      pose.armRRotZ = 1.45;
      pose.legLRotX = Math.sin(t * 14) * 0.35;
      pose.legRRotX = -Math.sin(t * 14) * 0.35;
      break;
    }

    case 'flex': {
      // 2s Mega Flex double-bicep bodybuilder pose with rhythmic pulse
      const pulse = Math.sin(t * 10) * 0.08;
      pose.hipsY = baseHipsY + 0.06;
      pose.torsoRotX = -0.14;
      pose.armLRotX = -1.25;
      pose.armRRotX = -1.25;
      pose.armLRotZ = -1.15 - pulse;
      pose.armRRotZ = 1.15 + pulse;
      pose.headRotY = Math.sin(t * 4) * 0.2;
      break;
    }

    case 'pickleRoll': {
      pose.hipsY = baseHipsY * 0.72;
      pose.hipsRotX = t * 14.0;
      pose.armLRotX = -0.7;
      pose.armRRotX = -0.7;
      pose.legLRotX = -0.8;
      pose.legRRotX = -0.8;
      break;
    }

    case 'flexGuard': {
      const pulse = Math.sin(t * 14) * 0.06;
      pose.hipsY = baseHipsY * 0.9;
      pose.torsoRotX = 0.08;
      pose.armLRotX = -1.35;
      pose.armRRotX = -1.35;
      pose.armLRotZ = 0.28 + pulse;
      pose.armRRotZ = -0.28 - pulse;
      break;
    }

    case 'rattleBash': {
      const s = Math.sin(t * 16);
      pose.hipsY = baseHipsY * 0.88 + Math.abs(Math.cos(t * 16)) * 0.08;
      pose.torsoRotX = 0.44;
      pose.armRRotX = -1.5;
      pose.armLRotX = 0.45;
      pose.legLRotX = s * 1.1;
      pose.legRRotX = -s * 1.1;
      break;
    }

    case 'victory': {
      const hop = Math.abs(Math.sin(t * 6.5));
      pose.hipsY = baseHipsY + hop * 0.34;
      pose.torsoRotZ = Math.sin(t * 6.5) * 0.16;
      pose.armLRotX = -2.35 + Math.sin(t * 13) * 0.35;
      pose.armRRotX = -2.35 - Math.sin(t * 13) * 0.35;
      pose.legLRotX = hop * 0.35;
      pose.legRRotX = -hop * 0.25;
      break;
    }

    case 'defeat': {
      pose.hipsY = baseHipsY * 0.25;
      pose.hipsRotX = 1.35;
      pose.headRotZ = 0.4;
      pose.armLRotZ = -0.75;
      pose.armRRotZ = 0.75;
      break;
    }
  }

  // Secondary accessory wobble (ninja unravelling knot flops extra!)
  pose.accRotZ = Math.sin(t * (skinId === 'char_2' ? 11 : 7)) * (skinId === 'char_2' ? 0.28 : 0.08 * wobble);
  return pose;
}

/**
 * Updates skeletal joints with smooth 0.1s cross-state blending (~95% blend in 0.1s).
 */
export function updateCharacterRigAnimation(
  rig: CharacterRig,
  state: Character3DAnimState,
  dt: number,
  speed = 0,
  options?: { hitFlash?: boolean; glued?: boolean },
): void {
  if (rig.activeState !== state) {
    rig.activeState = state;
    rig.stateTime = 0;
  } else {
    const isMoving = state === 'run' || state === 'sprint';
    const rate = isMoving && speed > 0.2 ? Math.max(0.4, Math.min(2.0, speed / 16)) : 1.0;
    rig.stateTime += dt * rate;
  }
  rig.phase += dt;

  const target = computeTargetPose(
    rig.skinId,
    state,
    rig.stateTime,
    Math.min(1.5, speed / 16),
  );

  const blendRate = state === 'getupFaceUp' || state === 'getupFaceDown' ? 20 : 30;
  const k = 1 - Math.exp(-blendRate * Math.min(dt, 0.05));
  const j = rig.joints;

  j.hips.position.y += (target.hipsY - j.hips.position.y) * k;
  j.hips.rotation.x += (target.hipsRotX - j.hips.rotation.x) * k;
  j.hips.rotation.y += (target.hipsRotY - j.hips.rotation.y) * k;
  j.hips.rotation.z += (target.hipsRotZ - j.hips.rotation.z) * k;

  j.torso.rotation.x += (target.torsoRotX - j.torso.rotation.x) * k;
  j.torso.rotation.y += (target.torsoRotY - j.torso.rotation.y) * k;
  j.torso.rotation.z += (target.torsoRotZ - j.torso.rotation.z) * k;

  j.head.rotation.x += (target.headRotX - j.head.rotation.x) * k;
  j.head.rotation.y += (target.headRotY - j.head.rotation.y) * k;
  j.head.rotation.z += (target.headRotZ - j.head.rotation.z) * k;

  j.armL.rotation.x += (target.armLRotX - j.armL.rotation.x) * k;
  j.armL.rotation.y += (target.armLRotY - j.armL.rotation.y) * k;
  j.armL.rotation.z += (target.armLRotZ - j.armL.rotation.z) * k;

  j.armR.rotation.x += (target.armRRotX - j.armR.rotation.x) * k;
  j.armR.rotation.y += (target.armRRotY - j.armR.rotation.y) * k;
  j.armR.rotation.z += (target.armRRotZ - j.armR.rotation.z) * k;

  j.legL.rotation.x += (target.legLRotX - j.legL.rotation.x) * k;
  j.legL.rotation.z += (target.legLRotZ - j.legL.rotation.z) * k;
  j.legR.rotation.x += (target.legRRotX - j.legR.rotation.x) * k;
  j.legR.rotation.z += (target.legRRotZ - j.legR.rotation.z) * k;

  if (j.accessoryPivot) {
    j.accessoryPivot.rotation.z += (target.accRotZ - j.accessoryPivot.rotation.z) * k;
  }

  for (let i = 0; i < rig.tintableMaterials.length; i++) {
    const mat = rig.tintableMaterials[i];
    const base = rig.baseColors[i];
    if (options?.hitFlash) {
      mat.color.copy(base).lerp(new THREE.Color(0xff5555), 0.65);
    } else if (options?.glued) {
      mat.color.copy(base).lerp(new THREE.Color(0x84cc16), 0.55);
    } else {
      mat.color.copy(base);
    }
  }
}

export function setCharacterRigOpacity(rig: CharacterRig, opacity: number): void {
  const transparent = opacity < 0.99;
  for (const mat of rig.tintableMaterials) {
    if (mat.transparent !== transparent || Math.abs(mat.opacity - opacity) > 0.02) {
      mat.transparent = transparent;
      mat.opacity = opacity;
      mat.needsUpdate = true;
    }
  }
}
