import * as THREE from 'three';
import { GameAssets } from '../assets/assetLoader';
import {
  FPAnimState,
  FPPoseKey,
  FP_ANIM_SPECS,
  evaluateFPKeyframeRig,
} from '../assets/firstPersonSprites';
import { ItemId, PlayerAnimAction, PlayerState, SkinId, TrophyId } from '../types/game';
import { createItem3DModel, createTrophy3DModel } from './worldModels3D';

export interface FirstPersonRenderInput {
  skinId: SkinId;
  grounded: boolean;
  sliding: boolean;
  sprinting: boolean;
  horizSpeed: number;
  carryingLootTrophyId: TrophyId | null;
  heldItem: ItemId | null;
  oneShotAction: PlayerAnimAction;
  ragdollGetUpTimer?: number;
  ragdollGetUpDuration?: number;
}

const POSE_KEYS: FPPoseKey[] = ['relaxed', 'open_palm', 'fist', 'grab_claw', 'wand_hold'];

function createImpactStarTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.translate(96, 96);
  ctx.fillStyle = '#fde047';
  ctx.strokeStyle = '#111118';
  ctx.lineWidth = 7;
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const r = i % 2 === 0 ? 82 : 38;
    const a = (i / 12) * Math.PI * 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Dedicated camera-locked first-person overlay pass.
 * Renders the ONLY billboarded visual in the game (local player's L & R 1P hands)
 * using two independent forearm-anchored billboard meshes driven by keyframed transforms.
 */
export class FirstPersonOverlay {
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;

  private leftPivot: THREE.Group;
  private leftMesh: THREE.Mesh;
  private leftMat: THREE.MeshBasicMaterial;

  private rightPivot: THREE.Group;
  private rightMesh: THREE.Mesh;
  private rightMat: THREE.MeshBasicMaterial;

  private impactStarMesh: THREE.Mesh;
  private impactStarMat: THREE.MeshBasicMaterial;

  private itemAnchor: THREE.Group;
  private lootAnchor: THREE.Group;

  private assets: GameAssets;
  private textures = new Map<string, THREE.Texture>();
  private currentSkinId: SkinId = 'char_1';
  private currentState: FPAnimState = 'idle';
  private oneShotState: FPAnimState | null = null;
  private oneShotTime = 0;
  private loopTime = 0;
  private safeAspect = 16 / 9;

  private activeItemId: ItemId | null = null;
  private activeItemGroup: THREE.Group | null = null;
  private oneShotItemId: ItemId | null = null;
  private activeLootTrophyId: TrophyId | null = null;
  private activeLootGroup: THREE.Group | null = null;

  constructor(assets: GameAssets) {
    this.assets = assets;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    this.camera.position.set(0, 0, 5);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 1.3);
    const dir = new THREE.DirectionalLight(0xfff1d0, 1.1);
    dir.position.set(1.5, 2.5, 3);
    this.scene.add(hemi, dir);

    // Bottom-center anchored unit plane: local y in [0, 1] so pivot is wrist-to-elbow bottom base!
    const armGeo = new THREE.PlaneGeometry(1, 1);
    armGeo.translate(0, 0.5, 0);

    this.leftMat = new THREE.MeshBasicMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      alphaTest: 0.12,
    });
    this.leftMesh = new THREE.Mesh(armGeo, this.leftMat);
    this.leftPivot = new THREE.Group();
    this.leftPivot.renderOrder = 1;
    this.leftMesh.renderOrder = 1;
    this.leftPivot.add(this.leftMesh);
    this.scene.add(this.leftPivot);

    this.rightMat = new THREE.MeshBasicMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      alphaTest: 0.12,
    });
    this.rightMesh = new THREE.Mesh(armGeo, this.rightMat);
    this.rightPivot = new THREE.Group();
    this.rightPivot.renderOrder = 3;
    this.rightMesh.renderOrder = 3;
    this.rightPivot.add(this.rightMesh);
    this.scene.add(this.rightPivot);

    this.impactStarMat = new THREE.MeshBasicMaterial({
      map: createImpactStarTexture(),
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.impactStarMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.impactStarMat);
    this.impactStarMesh.visible = false;
    this.impactStarMesh.renderOrder = 4;
    this.impactStarMesh.position.z = -0.1;
    this.scene.add(this.impactStarMesh);

    this.itemAnchor = new THREE.Group();
    this.itemAnchor.renderOrder = 2;
    this.itemAnchor.position.set(0.52, -0.48, 0.05);
    this.scene.add(this.itemAnchor);

    this.lootAnchor = new THREE.Group();
    this.lootAnchor.renderOrder = 2;
    this.lootAnchor.position.set(0, -0.64, 0.05);
    this.scene.add(this.lootAnchor);

    this.preloadSkin('char_1');
    this.setAspect(16 / 9);
  }

  public setAspect(aspect: number): void {
    this.safeAspect = Math.max(0.6, aspect);
    this.camera.left = -this.safeAspect;
    this.camera.right = this.safeAspect;
    this.camera.top = 1;
    this.camera.bottom = -1;
    this.camera.updateProjectionMatrix();

    this.itemAnchor.position.set(Math.min(0.52, this.safeAspect * 0.28), -0.46, 0.05);
  }

  public triggerOneShot(action: PlayerAnimAction, usedItemId?: ItemId | null): void {
    if (action === 'punch') {
      this.oneShotState = 'punch';
      this.oneShotItemId = null;
      this.oneShotTime = 0;
    } else if (action === 'grab') {
      this.oneShotState = 'grab';
      this.oneShotItemId = null;
      this.oneShotTime = 0;
    } else if (action === 'item_throw') {
      this.oneShotState = 'itemThrow';
      this.oneShotItemId = usedItemId ?? this.activeItemId;
      this.oneShotTime = 0;
    } else if (action === 'item_aim') {
      this.oneShotState = 'itemAim';
      this.oneShotItemId = usedItemId ?? this.activeItemId;
      this.oneShotTime = 0;
    } else if (action === 'item_slam' || action === 'ult_windup') {
      this.oneShotState = 'itemSlam';
      this.oneShotItemId = action === 'item_slam' ? (usedItemId ?? this.activeItemId) : null;
      this.oneShotTime = 0;
    } else if (action === 'ability') {
      this.oneShotState = 'ability';
      this.oneShotItemId = null;
      this.oneShotTime = 0;
    }
  }

  private getPoseTexture(skinId: SkinId, side: 'left' | 'right', pose: FPPoseKey): THREE.Texture {
    const key = `${skinId}_${side}_${pose}`;
    let tex = this.textures.get(key);
    if (!tex) {
      const url = this.assets.fpHands[skinId][side][pose];
      tex = new THREE.TextureLoader().load(url);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      this.textures.set(key, tex);
    }
    return tex;
  }

  public preloadSkin(skinId: SkinId): void {
    for (const pose of POSE_KEYS) {
      this.getPoseTexture(skinId, 'left', pose);
      this.getPoseTexture(skinId, 'right', pose);
    }
  }

  private resolveLocomotionState(input: FirstPersonRenderInput): FPAnimState {
    if (input.oneShotAction !== 'none') {
      this.triggerOneShot(input.oneShotAction);
    }

    if (this.oneShotState) {
      const duration = FP_ANIM_SPECS[this.oneShotState].durationSec;
      if (this.oneShotTime < duration) {
        return this.oneShotState;
      }
      this.oneShotState = null;
      this.oneShotItemId = null;
    }

    if ((input.ragdollGetUpTimer ?? 0) > 0) {
      this.oneShotState = null;
      this.oneShotItemId = null;
      return 'getup';
    }
    if (input.sliding) return 'slide';
    if (!input.grounded) return 'jump';

    const moving = input.horizSpeed > 1.2;
    if (input.carryingLootTrophyId) {
      if (input.sprinting) return 'carrySprint';
      return moving ? 'carryRun' : 'carryIdle';
    }
    if (input.sprinting) return 'sprint';
    return moving ? 'run' : 'idle';
  }

  private syncForeground3DProps(input: FirstPersonRenderInput, normTime: number, elapsed: number): void {
    const displayItemId =
      this.oneShotState && this.oneShotItemId ? this.oneShotItemId : input.heldItem;

    if (displayItemId !== this.activeItemId) {
      if (this.activeItemGroup) {
        this.itemAnchor.remove(this.activeItemGroup);
        this.activeItemGroup = null;
      }
      this.activeItemId = displayItemId;
      if (displayItemId) {
        this.activeItemGroup = createItem3DModel(displayItemId, input.skinId);
        this.activeItemGroup.scale.setScalar(0.25);
        this.activeItemGroup.traverse((obj) => {
          obj.renderOrder = 2;
        });
        this.itemAnchor.add(this.activeItemGroup);
      }
    }

    const baseAnchorX = Math.min(0.52, this.safeAspect * 0.28);
    const baseAnchorY = -0.46;
    if (this.activeItemGroup && displayItemId) {
      const hideForNonItemAction =
        this.oneShotState === 'punch' ||
        this.oneShotState === 'grab' ||
        this.oneShotState === 'ability';
      this.activeItemGroup.visible = !hideForNonItemAction;
      this.activeItemGroup.position.set(0, 0, 0);
      this.activeItemGroup.rotation.set(0.26, -0.48, -0.22);
      this.activeItemGroup.scale.setScalar(0.25);

      // Idle live micro-details on torch flame / spark / emp core
      const torchFlame = this.activeItemGroup.getObjectByName('torchFlame');
      if (torchFlame) {
        const flicker = 0.88 + Math.sin(elapsed * 28) * 0.2;
        torchFlame.scale.set(1, flicker, 1);
      }
      const empCore = this.activeItemGroup.getObjectByName('empCore');
      if (empCore) {
        empCore.rotation.y = elapsed * 5;
        empCore.scale.setScalar(1 + Math.sin(elapsed * 9) * 0.14);
      }
      const dynSpark = this.activeItemGroup.getObjectByName('dynamiteSpark');
      if (dynSpark) {
        dynSpark.rotation.z = elapsed * 10;
        dynSpark.scale.setScalar(0.9 + Math.sin(elapsed * 24) * 0.25);
      }

      if (
        this.oneShotState === 'itemSlam' ||
        this.oneShotState === 'itemAim' ||
        this.oneShotState === 'itemThrow'
      ) {
        const u = Math.max(0, Math.min(1, normTime));
        if (displayItemId === 'bat' || displayItemId === 'crowbar') {
          // Overhead windup then fierce diagonal swing across center screen
          const swing = u < 0.25 ? -u * 4 : Math.sin(((u - 0.25) / 0.75) * Math.PI);
          this.itemAnchor.position.set(
            baseAnchorX - swing * 0.42,
            baseAnchorY + 0.1 - Math.abs(swing) * 0.1,
            0.05,
          );
          this.activeItemGroup.rotation.set(-swing * 0.75, -0.4 + swing * 0.65, swing * 1.35);
          this.activeItemGroup.scale.setScalar(0.29 + swing * 0.05);
        } else if (displayItemId === 'blowtorch') {
          // Thrust blowtorch nozzle forward + ignite intense flame jet
          const thrust = Math.sin(u * Math.PI);
          this.itemAnchor.position.set(
            baseAnchorX - thrust * 0.26,
            baseAnchorY + thrust * 0.1,
            0.05,
          );
          this.activeItemGroup.rotation.set(-0.22, -0.75, -0.35);
          if (torchFlame) {
            torchFlame.scale.set(1.5, 1.8 + Math.sin(elapsed * 42) * 0.35, 1.5);
          }
        } else if (displayItemId === 'emp_jammer') {
          // Raise EMP puck and slam pulse downward
          const raise = u < 0.45 ? u / 0.45 : 1 - (u - 0.45) / 0.55;
          this.itemAnchor.position.set(
            baseAnchorX - raise * 0.24,
            baseAnchorY + raise * 0.22,
            0.05,
          );
          this.activeItemGroup.rotation.set(raise * 0.35, -0.35, 0);
          if (empCore) {
            empCore.scale.setScalar(1.3 + raise * 0.9);
          }
        } else if (displayItemId === 'stethoscope' || displayItemId === 'lockpick') {
          const jiggle = Math.sin(u * Math.PI * 4) * 0.16;
          this.itemAnchor.position.set(baseAnchorX - 0.2, baseAnchorY + 0.14, 0.05);
          this.activeItemGroup.rotation.set(0.18, -0.35, jiggle);
        } else if (displayItemId === 'shield' || displayItemId === 'space_boots') {
          const boost = Math.sin(u * Math.PI);
          this.itemAnchor.position.set(baseAnchorX - boost * 0.28, baseAnchorY + boost * 0.18, 0.05);
          this.activeItemGroup.rotation.set(-boost * 0.4, -0.3, boost * 0.3);
          this.activeItemGroup.scale.setScalar(0.27 + boost * 0.08);
        } else {
          // Throw/launch whip (banana_peel, glue_gun, dynamite, decoy_dummy charger)
          const whip = u < 0.3 ? -u / 0.3 : Math.sin(((u - 0.3) / 0.7) * Math.PI);
          this.itemAnchor.position.set(
            baseAnchorX - Math.max(0, whip) * 0.26,
            baseAnchorY + (u < 0.3 ? 0.14 : -whip * 0.18),
            0.05,
          );
          this.activeItemGroup.rotation.set(whip * 0.85, -0.25, -whip * 0.35);
        }
      } else {
        const bobY = Math.sin(elapsed * 3.2) * 0.016;
        const palmX = this.rightPivot.position.x - 0.11;
        const palmY = this.rightPivot.position.y + 0.26 + bobY;
        this.itemAnchor.position.set(palmX, palmY, 0.05);
        this.activeItemGroup.rotation.set(0.24, -0.48, -0.22);
      }
    } else {
      this.itemAnchor.position.set(baseAnchorX, baseAnchorY, 0.05);
    }

    if (input.carryingLootTrophyId !== this.activeLootTrophyId) {
      if (this.activeLootGroup) {
        this.lootAnchor.remove(this.activeLootGroup);
        this.activeLootGroup = null;
      }
      this.activeLootTrophyId = input.carryingLootTrophyId;
      if (input.carryingLootTrophyId) {
        this.activeLootGroup = createTrophy3DModel(input.carryingLootTrophyId);
        this.activeLootGroup.scale.setScalar(0.54);
        this.lootAnchor.add(this.activeLootGroup);
      }
    }
    if (this.activeLootGroup) {
      this.activeLootGroup.rotation.y = Math.sin(elapsed * 2.2) * 0.35;
    }
  }

  private applyRigFrame(skinId: SkinId, state: FPAnimState, normTime: number, horizSpeed: number): void {
    const frame = evaluateFPKeyframeRig(skinId, state, normTime, horizSpeed);
    const aspectScale = Math.min(1.0, this.safeAspect * 0.62);
    const xSpread = Math.min(1.05, this.safeAspect * 0.72);

    const lTex = this.getPoseTexture(skinId, 'left', frame.left.pose);
    if (this.leftMat.map !== lTex) {
      this.leftMat.map = lTex;
      this.leftMat.needsUpdate = true;
    }
    this.leftPivot.position.set(frame.left.x * xSpread, -1.02 + frame.left.y, 0.02);
    this.leftPivot.rotation.z = frame.left.rot;
    this.leftPivot.scale.set(
      frame.left.scaleX * aspectScale,
      frame.left.scaleY * aspectScale,
      1,
    );

    const rTex = this.getPoseTexture(skinId, 'right', frame.right.pose);
    if (this.rightMat.map !== rTex) {
      this.rightMat.map = rTex;
      this.rightMat.needsUpdate = true;
    }
    this.rightPivot.position.set(frame.right.x * xSpread, -1.02 + frame.right.y, 0.04);
    this.rightPivot.rotation.z = frame.right.rot;
    this.rightPivot.scale.set(
      frame.right.scaleX * aspectScale,
      frame.right.scaleY * aspectScale,
      1,
    );

    if (frame.impactStar) {
      this.impactStarMesh.visible = true;
      this.impactStarMesh.position.set(frame.impactStar.x * xSpread, frame.impactStar.y, -0.05);
      this.impactStarMesh.scale.setScalar(frame.impactStar.scale * aspectScale);
      this.impactStarMesh.rotation.z = normTime * 6;
    } else {
      this.impactStarMesh.visible = false;
    }
  }

  public update(input: FirstPersonRenderInput, dt: number, elapsed: number): void {
    if (this.currentSkinId !== input.skinId) {
      this.currentSkinId = input.skinId;
      this.preloadSkin(input.skinId);
    }

    const nextState = this.resolveLocomotionState(input);
    if (nextState !== this.currentState) {
      this.currentState = nextState;
      this.loopTime = 0;
    }

    if (this.oneShotState) {
      this.oneShotTime += dt;
    }

    const spec = FP_ANIM_SPECS[this.currentState];
    let speedScale = 1;
    if (
      this.currentState === 'run' ||
      this.currentState === 'sprint' ||
      this.currentState === 'carryRun' ||
      this.currentState === 'carrySprint'
    ) {
      speedScale = Math.max(0.78, Math.min(1.22, input.horizSpeed / 16));
    }

    this.loopTime += dt * speedScale;
    const rawT =
      this.currentState === 'getup' && (input.ragdollGetUpTimer ?? 0) > 0
        ? 1 - (input.ragdollGetUpTimer ?? 0) / Math.max(0.1, input.ragdollGetUpDuration ?? 0.6)
        : this.oneShotState
          ? this.oneShotTime / Math.max(0.05, spec.durationSec)
          : this.loopTime / Math.max(0.05, spec.durationSec);
    const normTime = spec.loop ? rawT % 1 : Math.max(0, Math.min(1, rawT));

    this.applyRigFrame(input.skinId, this.currentState, normTime, input.horizSpeed);
    this.syncForeground3DProps(input, normTime, elapsed);
  }

  /**
   * Used exclusively by the hidden ?gallery=1 Animation Gallery & Profile 1P preview
   * to play any of the 14 keyframed states for any character.
   */
  public renderGalleryFrame(
    skinId: SkinId,
    state: FPAnimState,
    normTime: number,
    renderer: THREE.WebGLRenderer,
  ): void {
    if (this.currentSkinId !== skinId) {
      this.currentSkinId = skinId;
      this.preloadSkin(skinId);
    }
    this.itemAnchor.visible = false;
    this.lootAnchor.visible = false;
    const simSpeed = state === 'sprint' || state === 'carrySprint' ? 18 : 16;
    this.applyRigFrame(skinId, state, normTime, simSpeed);
    this.render(renderer);
  }

  public render(renderer: THREE.WebGLRenderer): void {
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.leftMesh.geometry.dispose();
    this.leftMat.dispose();
    this.rightMat.dispose();
    this.impactStarMesh.geometry.dispose();
    this.impactStarMat.map?.dispose();
    this.impactStarMat.dispose();
    for (const tex of this.textures.values()) {
      tex.dispose();
    }
    this.textures.clear();
  }
}

export function buildFPInputFromPlayer(
  me: PlayerState | undefined,
  pred: {
    skinId?: SkinId;
    grounded: boolean;
    sliding: boolean;
    sprinting: boolean;
    vx: number;
    vz: number;
  } | null,
): FirstPersonRenderInput {
  return {
    skinId: me?.skinId ?? pred?.skinId ?? 'char_1',
    grounded: pred ? pred.grounded : Boolean(me?.grounded ?? true),
    sliding: pred ? pred.sliding : Boolean(me?.sliding ?? false),
    sprinting: pred ? pred.sprinting : Boolean(me?.sprinting ?? false),
    horizSpeed: pred ? Math.hypot(pred.vx, pred.vz) : me ? Math.hypot(me.vx, me.vz) : 0,
    carryingLootTrophyId: me?.carryingLoot?.trophyId ?? null,
    heldItem: me?.heldItem ?? null,
    oneShotAction: 'none',
    ragdollGetUpTimer: me?.ragdollGetUpTimer ?? 0,
    ragdollGetUpDuration: me?.ragdollGetUpDuration ?? 0.6,
  };
}
