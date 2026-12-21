import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GameAssets, getThreeTexture, rebuildAllCachedTextures } from '../assets/assetLoader';
import {
  ARENA_HALF_SIZE,
  LAYOUT,
  MAP_CONFIG,
  getDistrictAtPosition,
} from '../game/cityLayout';
import { CityArenaController, buildCityArena } from './cityBuilder';
import { STATIC_COLLISION_WORLD } from '../game/collision';
import { BenchmarkResult, sharedPerfProfiler } from '../game/perfProfiler';
import { AdaptiveQualityController } from '../game/adaptiveQuality';
import {
  ABILITY_CONFIG,
  ITEMS,
  PREMATCH_CONFIG,
  RAGDOLL_CONFIG,
  SAFE_ENCLOSURE_CONFIG,
  SAFE_VAULT_CONFIG,
  ZONE_COLORS,
  getPlayerIdentityColor,
} from '../game/constants';
import { MOVEMENT_CONFIG } from '../game/movement';
import { RagdollPhysicsWorld } from '../physics/ragdollPhysics';
import { SOUND } from '../audio/soundEngine';
import {
  findClosestClosedRivalSafe,
  isPlayerHiddenInSmoke,
  shouldPlayFootsteps,
} from '../game/rules';
import {
  ActiveAbilityEffectState,
  ActiveItemEffectState,
  ActiveUltEffectState,
  ComicEffectEvent,
  FpsCapOption,
  GameSnapshot,
  GraphicsPreset,
  ItemId,
  PlayerAnimAction,
  PlayerState,
  SafeState,
  SkinId,
} from '../types/game';
import {
  CharacterRig,
  createCharacterRig,
  resolvePlayer3DAnimState,
  setCharacterOutlineMode,
  setCharacterRigOpacity,
  setCharacterSpaceBoots,
  updateCharacterRigAnimation,
} from './character3D';
import { FirstPersonOverlay } from './firstPersonOverlay';
import { ComicPostProcessPipeline } from './postProcessing';
import {
  addInvertedHullOutline,
  createContactShadowBlob,
  createMangaToonMaterial,
  setToonHalftoneEnabled,
} from './toonMaterials';
import {
  SAVED_CONCEPT_VIEWPOINTS,
  analyzeCapturedImageMetrics,
  computeTexelSnappedShadowBounds,
  evaluateGrayCardCalibration,
  hFovToVFov,
} from './visualMetrics';
import {
  Safe3DModel,
  SafeEnclosure3DModel,
  createAbilityEffect3D,
  createComicTextPopup3D,
  createConeTrap3D,
  createCountdownNumber3D,
  createDroppedTrophyBeam3D,
  createDuckVictim3D,
  createExtrudedComicWord3D,
  createGluePuddle3D,
  createGroundTelegraph3D,
  createHomingPickle3D,
  createInstantUltEffect3D,
  createItem3DModel,
  createItemBoxCoreGeometry,
  createItemBoxFrameGeometry,
  createItemUseEffect3D,
  createLootCarrierMarker3D,
  createSafe3DModel,
  createSafeEnclosure3DModel,
  createTrophy3DModel,
  getNeonItemBoxTexture,
  redrawSafe3DPlaque,
  updateSafe3DAnimation,
  updateSafeEnclosure3DAnimation,
} from './worldModels3D';

export interface PreMatchCueEvent {
  type: 'flyover_safe' | 'tick_3' | 'tick_2' | 'tick_1' | 'go';
  safeOwnerId?: string;
  safeOwnerName?: string;
  slotIndex?: number;
}

export interface ProjectedPlayerMarker {
  id: string;
  name: string;
  color: string;
  xPct: number;
  yPct: number;
  visible: boolean;
  dist: number;
  isLocked: boolean;
  isThief: boolean;
  ultReady: boolean;
}

export interface EdgeArrowIndicator {
  id: string;
  kind: 'thief' | 'safe_attack' | 'dropped_trophy';
  label: string;
  distMeters: number;
  color: string;
  angleRad: number;
  xPct: number;
  yPct: number;
  onScreen: boolean;
}

export interface HeldItemStatus {
  itemId: ItemId | null;
  valid: boolean;
  label: string;
}

export interface ScannerMarker {
  id: string;
  kind: 'safe' | 'box' | 'loot' | 'carrier';
  label: string;
  sublabel: string;
  color: string;
  xPct: number;
  yPct: number;
  visible: boolean;
  dist: number;
}

export interface FocusedSafeHud {
  ownerId: string;
  ownerName: string;
  isMine: boolean;
  isOpen: boolean;
  enclosureBroken: boolean;
  enclosureHp: number;
  enclosureMaxHp: number;
  safeHp: number;
  safeMaxHp: number;
  securityLockStage: number;
  xPct: number;
  yPct: number;
}

export interface ArenaProjectionData {
  playerMarkers: ProjectedPlayerMarker[];
  lockedTarget: { id: string; name: string; color: string; dist: number } | null;
  edgeArrows: EdgeArrowIndicator[];
  heldItemStatus: HeldItemStatus;
  scannerMarkers: ScannerMarker[];
  currentDistrict: { name: string; accentHex: string; traitHint?: string };
  spaceBootsRemaining: number;
  focusedSafeHud?: FocusedSafeHud | null;
}

interface PlayerVisual {
  group: THREE.Group;
  skinId: SkinId;
  rig: CharacterRig;
  identityRing: THREE.Mesh;
  shadow: THREE.Mesh;
  shieldMesh: THREE.Mesh;
  lootMarkerPivot: THREE.Group;
  lootTrophyKey: string | null;
  heldItemGroup: THREE.Group | null;
  heldItemKey: string | null;
  duckMesh: THREE.Group;
  tractorBeamMesh: THREE.Mesh;
  wasRagdollActive: boolean;
  lastRagdollFace: 'faceUp' | 'faceDown';
  wasGettingUp: boolean;
  interpX: number;
  interpY: number;
  interpZ: number;
  interpYaw: number;
  dustCooldown: number;
}

interface DropVisual {
  group: THREE.Group;
  model: THREE.Group;
  beam: THREE.Mesh;
  throughWallHalo: THREE.Mesh;
  ownerId: string;
}

interface HazardVisual {
  group: THREE.Group;
  kind: 'banana' | 'dynamite' | 'smoke' | 'decoy' | 'clone' | 'glue_bottle' | 'glue_puddle';
  decoyRig?: CharacterRig;
  cloneRig?: CharacterRig;
  fuseRing?: THREE.Mesh;
}

interface BoxAnimState {
  wasAlive: boolean;
  spawnScaleTimer: number;
}

interface ComicPopup3D {
  group: THREE.Group;
  life: number;
  maxLife: number;
  baseScale: number;
  vy: number;
}

interface Particle3D {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  rz: number;
  gravity: number;
  rotSpeedX: number;
  rotSpeedZ: number;
  baseScale: number;
}

interface DebrisChunk3D {
  active: boolean;
  isSteel: boolean;
  poolIndex: number;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  rotVx: number;
  rotVy: number;
  rotVz: number;
  scale: number;
  halfH: number;
}

export interface LocalPredictedPose {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  sliding: boolean;
  sprinting: boolean;
}

export function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export class ArenaSceneRenderer {
  private container: HTMLElement;
  private assets: GameAssets;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private fpOverlay: FirstPersonOverlay;
  private isSoftwareGl: boolean;
  private maxAniso: number;

  private mode: 'title' | 'playing' = 'title';
  private snapshot: GameSnapshot | null = null;
  private myId = 'host';
  private localPredictedPos: LocalPredictedPose | null = null;

  private playerVisuals = new Map<string, PlayerVisual>();
  private safeVisuals = new Map<string, Safe3DModel>();
  private safeEnclosureVisuals = new Map<
    string,
    { model: SafeEnclosure3DModel; wasBroken: boolean; repairPopTimer: number; lastIsMine: boolean }
  >();
  private safeIsMineMap = new Map<string, boolean>();
  private boxAnimStates = new Map<string, BoxAnimState>();
  private itemBoxMainMesh!: THREE.InstancedMesh;
  private itemBoxOutlineMesh!: THREE.InstancedMesh;
  private itemBoxRingMesh!: THREE.InstancedMesh;
  private itemBoxDummy = new THREE.Object3D();
  private dropVisuals = new Map<string, DropVisual>();
  private hazardVisuals = new Map<string, HazardVisual>();
  private homingPickleVisuals = new Map<string, THREE.Group>();
  private titleActors: Array<{ rig: CharacterRig; baseX: number; baseZ: number; idx: number }> = [];

  private comicPopups: ComicPopup3D[] = [];
  private particlePool: Particle3D[] = [];
  private particleMesh: THREE.InstancedMesh | null = null;
  private particleCursor = 0;
  private debrisPool: DebrisChunk3D[] = [];
  private debrisPlankMesh: THREE.InstancedMesh | null = null;
  private debrisBraceMesh: THREE.InstancedMesh | null = null;
  private debrisCursor = 0;
  private fxDummy = new THREE.Object3D();
  private fxColor = new THREE.Color();
  private debugCollisionGroup = new THREE.Group();
  private debugSafeBoxes = new Map<string, { wire: THREE.LineSegments; wasBroken: boolean }>();

  // Active Stethoscope weak-point orb (post-use item effect)
  private stethoscopeWeakOrbMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.88,
  });
  private stethoscopeWeakOrbMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 10, 8),
    this.stethoscopeWeakOrbMat,
  );

  private shieldGeo = new THREE.SphereGeometry(1.18, 12, 10);
  private crateTex: THREE.Texture;
  private safeDoorTex: THREE.Texture;
  private safeDamagedTex: THREE.Texture;
  private halftoneTex: THREE.Texture | null = null;

  private ragdollWorld = new RagdollPhysicsWorld();
  private brineVisuals = new Map<string, { group: THREE.Group; bubbles: THREE.Mesh[]; puddleGeo: THREE.BufferGeometry; rimGeo: THREE.BufferGeometry }>();
  private brineBubbleGeo = new THREE.SphereGeometry(0.28, 7, 5);
  private brineBubbleMat = createMangaToonMaterial({ color: 0xa3e635, halftoneStrength: 0.1 });
  private brinePuddleMat = new THREE.MeshBasicMaterial({
    color: 0x22c55e,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private brineRimMat = new THREE.MeshBasicMaterial({
    color: 0x84cc16,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private coneBaseMesh: THREE.InstancedMesh | null = null;
  private coneBodyMesh: THREE.InstancedMesh | null = null;
  private coneStripeMesh: THREE.InstancedMesh | null = null;
  private activeDropsSet = new Set<string>();
  private activeHazardsSet = new Set<string>();
  private activeBrineSet = new Set<string>();
  private activeTelegraphsSet = new Set<string>();
  private activeEffectsSet = new Set<string>();
  private activeConeTrapsSet = new Set<string>();
  private activeAbEffectsSet = new Set<string>();
  private activeItemEffectsSet = new Set<string>();
  private activePicklesSet = new Set<string>();
  private coneTrapVisuals = new Map<string, THREE.Group>();
  private abilityEffectVisuals = new Map<
    string,
    { group: THREE.Group; kind: ActiveAbilityEffectState['kind']; maxTimer: number }
  >();
  private itemEffectVisuals = new Map<
    string,
    { group: THREE.Group; kind: ActiveItemEffectState['kind']; maxTimer: number }
  >();
  private telegraphVisuals = new Map<string, THREE.Group>();
  private ultEffectVisuals = new Map<
    string,
    { group: THREE.Group; kind: ActiveUltEffectState['kind']; maxTimer: number }
  >();
  private countdownMeshes: Record<'3' | '2' | '1', THREE.Group>;
  private localFootstepTimer = 0;

  private safeClutchBeacons = new Map<
    string,
    {
      beam: THREE.Mesh;
      ring: THREE.Mesh;
      beamMat: THREE.MeshBasicMaterial;
      ringMat: THREE.MeshBasicMaterial;
    }
  >();
  private safeGlowVisuals = new Map<
    string,
    {
      group: THREE.Group;
      coreMat: THREE.MeshBasicMaterial;
      haloMat: THREE.MeshBasicMaterial;
      edgeMat: THREE.LineBasicMaterial;
    }
  >();
  private cityArena!: CityArenaController;
  private postFx!: ComicPostProcessPipeline;
  private sunLight: THREE.DirectionalLight | null = null;
  private envTex: THREE.Texture | null = null;
  private graphicsPreset: GraphicsPreset = 'high';
  private adaptiveQuality = new AdaptiveQualityController('high', 120);
  private autoQualityEnabled = true;
  private fpsCap: FpsCapOption = 120;
  private batterySaver = false;
  private paused = false;
  private tabHidden = false;
  private lastRenderSubmittedAtMs = 0;
  private lastHudEmitAtMs = 0;
  private cachedTexMemMB = 0;
  private lastTexMemPollMs = -10000;
  private frameCounter = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly projScreenMatrix = new THREE.Matrix4();
  private readonly frustumSphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
  private currentDpr = 1;
  private readonly frameRing = new Float32Array(30);
  private frameRingHead = 0;
  private frameRingCount = 0;
  private overBudgetSec = 0;
  private autoDowngraded = false;
  private contextLostCount = 0;
  private forcedViewpointIndex: number | null = null;
  private customView: { pos: [number, number, number]; lookAt: [number, number, number] } | null = null;
  private lastLoggedVFov = 0;
  private mapBuildMs = 0;
  private currentFps = 60;
  private avgFrameMs = 16.7;

  private comfortMode = false;
  private clockOffsetMs = 0;
  private showFpOverlay = true;
  private preMatchLocalElapsed = 0;
  private prevMatchPhase: GameSnapshot['matchPhase'] | null = null;
  private lastFlyoverSafeId: string | null = null;
  private lastCountdownDigit: '3' | '2' | '1' | null = null;
  private countdownDigitTimer = 0;

  private localRagdolling = false;
  private localRagdollReason: 'punch' | 'banana' | 'ultimate' = 'punch';
  private localRagdollElapsed = 0;
  private localBananaYawTotal = Math.PI * 1.5;
  private localBananaRollTarget = Math.PI * 3.4;
  private localGetUpCamStartY = 0.35;
  private wasLocalGettingUp = false;
  private wasLocalWindup = false;
  private localHeadPos = new THREE.Vector3();
  private localHeadQuat = new THREE.Quaternion();
  private tmpQuatA = new THREE.Quaternion();
  private tmpQuatB = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private dizzySwayTimer = 0;

  private frameId = 0;
  private disposed = false;
  private lastTickTime = performance.now();
  private elapsed = 0;
  private tourAngle = 0;
  private trauma = 0;
  private hitstopTimer = 0;
  private mainDrawCalls = 0;
  private mainTriangles = 0;
  private currentFov = MOVEMENT_CONFIG.baseFov;
  private currentEyeHeight = MOVEMENT_CONFIG.eyeHeightStanding;
  private smoothedPlayerY = 0;
  private walkBobPhase = 0;
  private walkBobWeight = 0;
  private localDustCooldown = 0;
  private lastPlayerPos = new THREE.Vector3();

  private lockedTargetId: string | null = null;
  private lastProjEmitTime = 0;
  private lastProjKey = '';
  private projVec = new THREE.Vector3();

  private onFrameHook?: (dt: number) => void;
  private onHudProjection?: (proj: ArenaProjectionData) => void;
  private onPreMatchCue?: (cue: PreMatchCueEvent) => void;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    assets: GameAssets,
    onFrameHook?: (dt: number) => void,
    onHudProjection?: (proj: ArenaProjectionData) => void,
    onPreMatchCue?: (cue: PreMatchCueEvent) => void,
  ) {
    this.container = container;
    this.assets = assets;
    this.onFrameHook = onFrameHook;
    this.onHudProjection = onHudProjection;
    this.onPreMatchCue = onPreMatchCue;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.currentDpr = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio, MAP_CONFIG.graphicsPresets[this.graphicsPreset].maxDpr);
    this.renderer.setPixelRatio(this.currentDpr);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = true;
    this.renderer.shadowMap.needsUpdate = true;

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.maxAniso = this.isSoftwareGl
      ? 1
      : Math.min(2, this.renderer.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bdcff);
    this.scene.fog = new THREE.Fog(0xcce6f4, 90, 240);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTex;
    pmrem.dispose();

    const initialVFov = hFovToVFov(MOVEMENT_CONFIG.baseFov, w / h);
    this.lastLoggedVFov = Number(initialVFov.toFixed(2));
    console.log(`[CameraFOV] init hFOV=${MOVEMENT_CONFIG.baseFov} vFOV=${this.lastLoggedVFov} aspect=${(w / h).toFixed(3)}`);
    this.camera = new THREE.PerspectiveCamera(initialVFov, w / h, 0.15, 400);
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(0, 11.0, 25.0);
    this.camera.lookAt(0, 3.2, 0);

    this.fpOverlay = new FirstPersonOverlay(assets);
    this.fpOverlay.setAspect(w / h);

    this.crateTex = getThreeTexture(assets.worldTextures.crateUrl, false, this.maxAniso);
    this.safeDoorTex = getThreeTexture(assets.worldTextures.safeDoorUrl, false, this.maxAniso);
    this.safeDamagedTex = getThreeTexture(assets.worldTextures.safeDamagedUrl, false, this.maxAniso);
    if (assets.worldTextures.countdownHalftoneUrl) {
      this.halftoneTex = getThreeTexture(assets.worldTextures.countdownHalftoneUrl, false, this.maxAniso);
    }

    this.countdownMeshes = {
      '3': createCountdownNumber3D('3', this.halftoneTex),
      '2': createCountdownNumber3D('2', this.halftoneTex),
      '1': createCountdownNumber3D('1', this.halftoneTex),
    };
    for (const k of ['3', '2', '1'] as const) {
      this.countdownMeshes[k].visible = false;
      this.scene.add(this.countdownMeshes[k]);
    }

    this.setupLighting();
    const buildT0 = performance.now();
    this.cityArena = buildCityArena(this.scene, this.assets.worldTextures, this.maxAniso);
    this.mapBuildMs = Math.round(performance.now() - buildT0);
    this.buildDebugCollisionProxies();
    this.initParticlePool();
    this.initItemBoxInstancedMeshes();
    this.stethoscopeWeakOrbMesh.visible = false;
    this.scene.add(this.stethoscopeWeakOrbMesh);

    this.postFx = new ComicPostProcessPipeline(
      this.renderer,
      this.scene,
      this.camera,
      w,
      h,
      this.currentDpr,
      this.graphicsPreset,
    );
    setToonHalftoneEnabled(MAP_CONFIG.graphicsPresets[this.graphicsPreset].enableHalftone);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    sharedPerfProfiler.attachGpuContext(this.renderer.getContext());
    sharedPerfProfiler.setLoadTimeMs(this.mapBuildMs);

    (window as unknown as { __SAFE_SNATCHERS_DIAG__?: () => unknown }).__SAFE_SNATCHERS_DIAG__ = () =>
      this.getMapDiagnostics();
    (window as unknown as { __SAFE_SNATCHERS_PERF__?: unknown }).__SAFE_SNATCHERS_PERF__ = {
      getSnapshot: () => this.getPerfSnapshot(),
      runBenchmark: (opts?: { durationSec?: number; frames?: number; presets?: GraphicsPreset[] }) =>
        this.runPerfBenchmark(opts),
      captureAllViewpoints: () => this.captureAllViewpointsData(),
    };
    (window as unknown as { __SAFE_SNATCHERS_SCENE_TEST__?: unknown }).__SAFE_SNATCHERS_SCENE_TEST__ = {
      applyViewpoint: (idx: number | null) => this.applyViewpoint(idx),
      setCustomCameraView: (pos: [number, number, number], lookAt: [number, number, number]) =>
        this.setCustomCameraView(pos, lookAt),
      getViewpoints: () => SAVED_CONCEPT_VIEWPOINTS,
      captureFrame: () => this.captureCurrentFramePng(),
      runCatwalkFlickerCheck: () => this.runCatwalkFlickerCheck(),
      runVault8AngleCloseupQA: (slotIndex?: number) => this.runVault8AngleCloseupQA(slotIndex),
      runSignageCropQA: () => this.runSignageCropQA(),
      runAnchorValidation: () => this.runAnchorValidation(),
      auditScenePlaceholders: () => this.auditScenePlaceholders(),
      measureGreenCoverage: () => this.measureGreenCoverage(),
      runFullPass14QA: (opts?: { includeFlicker?: boolean; benchFrames?: number; presets?: GraphicsPreset[] }) =>
        this.runFullPass14QA(opts),
      setPreset: (preset: GraphicsPreset) => this.setGraphicsPreset(preset),
      getDiagnostics: () => this.getMapDiagnostics(),
    };

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.startLoop();
  }

  private handleVisibilityChange = () => {
    this.tabHidden = document.hidden;
    if (!this.tabHidden) {
      this.lastTickTime = performance.now();
    }
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLostCount++;
  };

  private handleContextRestored = () => {
    rebuildAllCachedTextures();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.graphicsPreset === 'low' ? null : this.envTex;
    pmrem.dispose();
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.postFx?.setSize(w, h, this.currentDpr, this.currentRenderScale);
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const aspect = w / h;
    const vFov = hFovToVFov(this.currentFov, aspect);
    this.camera.aspect = aspect;
    this.camera.fov = vFov;
    this.camera.updateProjectionMatrix();
    if (Math.abs(vFov - this.lastLoggedVFov) > 0.25) {
      this.lastLoggedVFov = Number(vFov.toFixed(2));
      console.log(`[CameraFOV] resize vFOV=${this.lastLoggedVFov} aspect=${aspect.toFixed(3)}`);
    }
    this.fpOverlay.setAspect(aspect);
    this.renderer.setSize(w, h);
    this.postFx?.setSize(w, h, this.currentDpr, this.currentRenderScale);
    this.postFx?.setCameraParams(this.camera.near, this.camera.far);
    this.renderer.shadowMap.needsUpdate = true;
  };

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xc8e9ff, 0x9aa8b8, 1.08);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff0d1, 1.44);
    sun.position.set(36, 54, 28);
    sun.castShadow = true;
    const smSize = this.isSoftwareGl
      ? 512
      : MAP_CONFIG.graphicsPresets[this.graphicsPreset].shadowMapSize;
    sun.shadow.mapSize.set(smSize, smSize);
    sun.shadow.camera.left = -30;
    sun.shadow.camera.right = 30;
    sun.shadow.camera.top = 30;
    sun.shadow.camera.bottom = -30;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 140;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = this.isSoftwareGl ? 0.10 : 0.065;
    this.sunLight = sun;
    this.scene.add(sun);
    this.scene.add(sun.target);

    // Subtle sky-tinted rim light so silhouettes separate cleanly
    const rim = new THREE.DirectionalLight(0xb8e6ff, 0.50);
    rim.position.set(-28, 28, -30);
    this.scene.add(rim);
  }

  public setGraphicsPreset(preset: GraphicsPreset): void {
    this.graphicsPreset = preset;
    this.overBudgetSec = 0;
    this.adaptiveQuality.setPreset(preset);
    this.currentRenderScale = this.adaptiveQuality.state.renderScale;
    this.cityArena?.applyGraphicsPreset(preset);
    const cfg = MAP_CONFIG.graphicsPresets[preset];
    this.scene.environment = preset === 'low' ? null : this.envTex;
    this.postFx?.setPreset(preset);
    this.postFx?.setAdaptiveFlags(
      this.adaptiveQuality.state.bloomEnabled,
      this.adaptiveQuality.state.edgeEnabled,
    );
    setToonHalftoneEnabled(cfg.enableHalftone);
    if (this.sunLight) {
      const shadowsOn = cfg.enableShadows && this.adaptiveQuality.state.shadowsEnabled;
      this.sunLight.castShadow = shadowsOn;
      this.renderer.shadowMap.enabled = shadowsOn;
      if (shadowsOn) {
        const targetSize = this.isSoftwareGl ? 512 : cfg.shadowMapSize;
        if (this.sunLight.shadow.mapSize.x !== targetSize) {
          this.sunLight.shadow.mapSize.set(targetSize, targetSize);
          this.sunLight.shadow.map?.dispose();
          this.sunLight.shadow.map = null;
          this.sunLight.shadow.needsUpdate = true;
        }
      }
    }
    this.camera.far = 400 * this.adaptiveQuality.state.drawDistanceScale;
    this.camera.updateProjectionMatrix();
    const maxDpr = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio, cfg.maxDpr);
    const dprChanged = Math.abs(maxDpr - this.currentDpr) > 0.02;
    this.currentDpr = maxDpr;
    if (dprChanged) {
      this.renderer.setPixelRatio(this.currentDpr);
      this.handleResize();
    } else {
      const w = Math.max(1, this.container.clientWidth || window.innerWidth);
      const h = Math.max(1, this.container.clientHeight || window.innerHeight);
      this.postFx?.setSize(w, h, this.currentDpr, this.currentRenderScale);
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  public setAutoQuality(enabled: boolean): void {
    this.autoQualityEnabled = enabled;
    this.adaptiveQuality.enabled = enabled;
  }

  public setFpsCap(cap: FpsCapOption): void {
    this.fpsCap = cap;
    this.adaptiveQuality.setTargetFps(this.batterySaver ? 30 : cap);
  }

  public setBatterySaver(enabled: boolean): void {
    this.batterySaver = enabled;
    this.adaptiveQuality.setTargetFps(enabled ? 30 : this.fpsCap);
    if (enabled && this.graphicsPreset === 'high') {
      this.setGraphicsPreset('low');
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.postFx?.setPaused(paused);
  }

  public getPerfSnapshot() {
    const now = performance.now();
    if (now - this.lastTexMemPollMs >= 2000) {
      this.cachedTexMemMB = this.computeTextureMemMB();
      this.lastTexMemPollMs = now;
    }
    const info = this.renderer.info;
    sharedPerfProfiler.setRenderInfo(
      this.mainDrawCalls || info.render.calls,
      this.mainTriangles || info.render.triangles,
      info.memory.geometries,
      info.memory.textures,
      info.programs ? info.programs.length : 0,
      this.postFx ? this.postFx.getRenderTargetCount() : 0,
      this.cachedTexMemMB,
    );
    return sharedPerfProfiler.getSnapshot(
      this.graphicsPreset,
      this.currentRenderScale,
      this.sunLight?.castShadow ? this.sunLight.shadow.mapSize.x : 0,
    );
  }

  private applyAdaptiveQualityState(): void {
    const s = this.adaptiveQuality.state;
    const cfg = MAP_CONFIG.graphicsPresets[this.graphicsPreset];
    if (Math.abs(s.renderScale - this.currentRenderScale) > 0.04) {
      this.currentRenderScale = s.renderScale;
      const w = Math.max(1, this.container.clientWidth || window.innerWidth);
      const h = Math.max(1, this.container.clientHeight || window.innerHeight);
      // Scale offscreen postFx render targets without resizing/wiping the main <canvas>
      this.postFx?.setSize(w, h, this.currentDpr, this.currentRenderScale);
    }
    if (this.sunLight) {
      const shadowsOn = cfg.enableShadows && s.shadowsEnabled;
      this.sunLight.castShadow = shadowsOn;
      this.renderer.shadowMap.enabled = shadowsOn;
      if (shadowsOn && !this.isSoftwareGl && this.sunLight.shadow.mapSize.x !== s.shadowRes) {
        this.sunLight.shadow.mapSize.set(s.shadowRes, s.shadowRes);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
        this.sunLight.shadow.needsUpdate = true;
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
    this.postFx?.setAdaptiveFlags(s.bloomEnabled, s.edgeEnabled);
    this.cityArena?.setAdaptiveMultipliers(s.detailLodScale, s.propDensityScale);
    const targetFar = 400 * s.drawDistanceScale;
    if (Math.abs(this.camera.far - targetFar) > 4) {
      this.camera.far = targetFar;
      this.camera.updateProjectionMatrix();
      this.postFx?.setCameraParams(this.camera.near, this.camera.far);
    }
  }

  private computeTextureMemMB(): number {
    const seen = new Set<string>();
    let totalBytes = 0;
    const addTex = (tex: unknown, isCube = false) => {
      if (!tex || typeof tex !== 'object') return;
      const t = tex as THREE.Texture & { image?: { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number } };
      if (!t.uuid || seen.has(t.uuid)) return;
      seen.add(t.uuid);
      const w = t.image?.width || t.image?.naturalWidth || 512;
      const h = t.image?.height || t.image?.naturalHeight || 512;
      totalBytes += w * h * 4 * 1.33 * (isCube ? 6 : 1);
    };
    if (this.scene.environment) addTex(this.scene.environment, true);
    this.scene.traverse((obj) => {
      const mat = (obj as THREE.Mesh).material;
      const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
      for (const m of mats) {
        const sm = m as THREE.MeshStandardMaterial;
        addTex(sm.map);
        addTex(sm.emissiveMap);
        addTex(sm.alphaMap);
      }
    });
    const trackedCount = seen.size;
    const gpuCount = this.renderer.info.memory.textures;
    if (gpuCount > trackedCount) {
      totalBytes += (gpuCount - trackedCount) * 256 * 256 * 4 * 1.33;
    }
    return Number((totalBytes / (1024 * 1024)).toFixed(1));
  }

  public verifyGrayCardCalibration() {
    return evaluateGrayCardCalibration(0.502, 1.0, 0.96);
  }

  public getMapDiagnostics() {
    const texCount = this.renderer.info.memory.textures;
    const queriesPerStep =
      STATIC_COLLISION_WORLD.stats.stepSamples > 0
        ? Math.round(STATIC_COLLISION_WORLD.stats.totalProxyChecks / STATIC_COLLISION_WORLD.stats.stepSamples)
        : 0;
    const gray = this.verifyGrayCardCalibration();
    return {
      drawCalls: this.mainDrawCalls || this.renderer.info.render.calls,
      triangles: this.mainTriangles || this.renderer.info.render.triangles,
      textures: texCount,
      textureMemMB: this.computeTextureMemMB(),
      proxyCount: STATIC_COLLISION_WORLD.proxyCount,
      queriesPerStep,
      loadTimeMs: this.mapBuildMs,
      fps: Math.round(this.currentFps),
      avgFrameMs: Number(this.avgFrameMs.toFixed(1)),
      dpr: Number((this.currentDpr * this.currentRenderScale).toFixed(2)),
      graphicsPreset: this.graphicsPreset,
      vFovDeg: Number(this.camera.fov.toFixed(2)),
      hFovDeg: Number(this.currentFov.toFixed(1)),
      postFxMs: this.postFx ? this.postFx.getLastPostFxMs() : 0,
      autoDowngraded: this.autoDowngraded,
      contextLostCount: this.contextLostCount,
      grayCardPassed: gray.passed,
      shadowMapSize: this.sunLight?.shadow.mapSize.x ?? 0,
      viewpointIndex: this.forcedViewpointIndex,
    };
  }

  public getViewpointCount(): number {
    return SAVED_CONCEPT_VIEWPOINTS.length;
  }

  public getCurrentViewpoint() {
    if (this.forcedViewpointIndex === null) return null;
    return SAVED_CONCEPT_VIEWPOINTS[this.forcedViewpointIndex] ?? null;
  }

  private renderSceneFrame(): void {
    const focus =
      this.forcedViewpointIndex !== null
        ? { x: this.camera.position.x, z: this.camera.position.z }
        : this.localPredictedPos ?? this.snapshot?.players[this.myId] ?? { x: 0, z: 0 };
    if (this.sunLight && !this.isSoftwareGl) {
      const smSize = MAP_CONFIG.graphicsPresets[this.graphicsPreset].shadowMapSize;
      const snapped = computeTexelSnappedShadowBounds(
        focus,
        { x: 36, y: 54, z: 28 },
        60,
        smSize,
      );
      this.sunLight.target.position.set(snapped.targetX, snapped.targetY, snapped.targetZ);
      this.sunLight.position.set(snapped.lightX, snapped.lightY, snapped.lightZ);
      this.sunLight.target.updateMatrixWorld();
    }
    this.camera.updateMatrixWorld();
    this.refreshSafeGlowOcclusion();
    this.cityArena.update(0.016, this.elapsed, this.camera, focus);
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.clear();
    this.postFx.render(this.renderer, this.scene, this.camera);
    this.mainDrawCalls = this.postFx.getLastSceneCalls() || this.renderer.info.render.calls;
    this.mainTriangles = this.postFx.getLastSceneTriangles() || this.renderer.info.render.triangles;
    if (this.mode === 'playing' && this.showFpOverlay && this.forcedViewpointIndex === null) {
      this.renderer.clearDepth();
      this.fpOverlay.render(this.renderer);
    }
  }

  private isSafeOccludedFromCamera(safe: SafeState): boolean {
    const camP = this.camera.position;
    const dx = safe.x - camP.x;
    const dz = safe.z - camP.z;
    if (dx * dx + dz * dz <= 12.25) return false;
    const dy = safe.y + 1.2 - camP.y;
    const boxes = STATIC_COLLISION_WORLD.boxes;
    const absDx = Math.abs(dx) < 1e-6;
    const absDy = Math.abs(dy) < 1e-6;
    const absDz = Math.abs(dz) < 1e-6;
    const invDx = absDx ? 0 : 1 / dx;
    const invDy = absDy ? 0 : 1 / dy;
    const invDz = absDz ? 0 : 1 / dz;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.topY < 1.5 || box.baseY > 3.2) continue;
      if (box.id.charCodeAt(0) === 115 && box.id.startsWith('safe_')) continue;
      let t0 = 0;
      let t1 = 1;
      if (absDx) {
        if (camP.x < box.minX || camP.x > box.maxX) continue;
      } else {
        let ta = (box.minX - camP.x) * invDx;
        let tb = (box.maxX - camP.x) * invDx;
        if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) continue;
      }
      if (absDy) {
        if (camP.y < box.baseY || camP.y > box.topY) continue;
      } else {
        let ta = (box.baseY - camP.y) * invDy;
        let tb = (box.topY - camP.y) * invDy;
        if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) continue;
      }
      if (absDz) {
        if (camP.z < box.minZ || camP.z > box.maxZ) continue;
      } else {
        let ta = (box.minZ - camP.z) * invDz;
        let tb = (box.maxZ - camP.z) * invDz;
        if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) continue;
      }
      if (t0 > 0.02 && t0 < 0.96) return true;
    }
    return false;
  }

  private refreshSafeGlowOcclusion(): void {
    if (!this.snapshot) return;
    for (const safe of Object.values(this.snapshot.safes)) {
      const glow = this.safeGlowVisuals.get(safe.ownerId);
      if (!glow) continue;
      const isMine = safe.ownerId === this.myId;
      glow.group.visible = isMine && this.isSafeOccludedFromCamera(safe);
    }
  }

  public setCustomCameraView(
    pos: [number, number, number],
    lookAt: [number, number, number],
  ): void {
    this.customView = { pos: [...pos] as [number, number, number], lookAt: [...lookAt] as [number, number, number] };
    this.forcedViewpointIndex = 0;
    this.currentFov = MOVEMENT_CONFIG.baseFov;
    this.camera.fov = hFovToVFov(MOVEMENT_CONFIG.baseFov, this.camera.aspect);
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    this.camera.updateProjectionMatrix();
    this.showFpOverlay = false;
    this.renderSceneFrame();
  }

  public applyViewpoint(index: number | null): void {
    this.customView = null;
    if (index === null || !Number.isFinite(index)) {
      this.forcedViewpointIndex = null;
      this.showFpOverlay = true;
      return;
    }
    const clamped = ((Math.round(index) % SAVED_CONCEPT_VIEWPOINTS.length) + SAVED_CONCEPT_VIEWPOINTS.length) % SAVED_CONCEPT_VIEWPOINTS.length;
    this.forcedViewpointIndex = clamped;
    const vp = SAVED_CONCEPT_VIEWPOINTS[clamped];
    this.currentFov = MOVEMENT_CONFIG.baseFov;
    this.camera.fov = hFovToVFov(MOVEMENT_CONFIG.baseFov, this.camera.aspect);
    this.camera.position.set(vp.pos[0], vp.pos[1], vp.pos[2]);
    this.camera.lookAt(vp.lookAt[0], vp.lookAt[1], vp.lookAt[2]);
    this.camera.updateProjectionMatrix();
    this.showFpOverlay = false;
    this.renderSceneFrame();
  }

  public captureCurrentFramePng() {
    this.renderSceneFrame();
    const glCanvas = this.renderer.domElement;
    const dataUrl = glCanvas.toDataURL('image/png');
    const sampleW = 320;
    const sampleH = 180;
    const off = document.createElement('canvas');
    off.width = sampleW;
    off.height = sampleH;
    const ctx = off.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context for visual metrics');
    }
    ctx.drawImage(glCanvas, 0, 0, sampleW, sampleH);
    const imgData = ctx.getImageData(0, 0, sampleW, sampleH);
    const metrics = analyzeCapturedImageMetrics(imgData.data, sampleW, sampleH);
    return {
      dataUrl,
      width: glCanvas.width,
      height: glCanvas.height,
      viewpoint: this.getCurrentViewpoint(),
      metrics,
    };
  }

  public runCatwalkFlickerCheck() {
    const targetIds = ['catwalk_card_n', 'catwalk_card_e', 'ped_bridge_east', 'ped_bridge_west'];
    const prevViewpoint = this.forcedViewpointIndex;
    const prevPos = this.camera.position.clone();
    const prevQuat = this.camera.quaternion.clone();
    const prevFov = this.camera.fov;

    const gl = this.renderer.getContext();
    const dbW = gl.drawingBufferWidth;
    const dbH = gl.drawingBufferHeight;
    const frameSize = dbW * dbH * 4;
    let prevBuf = new Uint8Array(frameSize);
    let currBuf = new Uint8Array(frameSize);

    const perCatwalk: Array<{ id: string; maxChangedPct: number; meanChangedPct: number; passed: boolean }> = [];
    let overallMax = 0;

    try {
      for (const id of targetIds) {
        const cw = LAYOUT.catwalks.find((c) => c.id === id);
        if (!cw) continue;
        this.forcedViewpointIndex = 0; // suppress player/overlay overwrite
        const alongX = cw.halfW >= cw.halfD;
        const camX = alongX ? cw.x - cw.halfW * 0.65 : cw.x;
        const camZ = alongX ? cw.z : cw.z - cw.halfD * 0.65;
        const lookX = alongX ? cw.x + cw.halfW * 0.65 : cw.x;
        const lookZ = alongX ? cw.z : cw.z + cw.halfD * 0.65;
        this.camera.fov = hFovToVFov(MOVEMENT_CONFIG.baseFov, this.camera.aspect);
        this.camera.position.set(camX, cw.y + 1.55, camZ);
        this.camera.lookAt(lookX, cw.y + 0.9, lookZ);
        this.camera.updateProjectionMatrix();

        // Warmup 1 frame then capture 30 consecutive fixed-camera frames
        this.renderSceneFrame();
        gl.readPixels(0, 0, dbW, dbH, gl.RGBA, gl.UNSIGNED_BYTE, prevBuf);

        let maxPct = 0;
        let sumPct = 0;
        const numPairs = 29;
        const pixelCount = dbW * dbH;
        for (let f = 1; f < 30; f++) {
          this.renderSceneFrame();
          gl.readPixels(0, 0, dbW, dbH, gl.RGBA, gl.UNSIGNED_BYTE, currBuf);
          let changed = 0;
          for (let i = 0; i < frameSize; i += 4) {
            const dr = Math.abs(currBuf[i] - prevBuf[i]);
            const dg = Math.abs(currBuf[i + 1] - prevBuf[i + 1]);
            const db = Math.abs(currBuf[i + 2] - prevBuf[i + 2]);
            if (dr > 8 || dg > 8 || db > 8) {
              changed++;
            }
          }
          const pct = (changed / Math.max(1, pixelCount)) * 100;
          if (pct > maxPct) maxPct = pct;
          sumPct += pct;
          const tmp = prevBuf;
          prevBuf = currBuf;
          currBuf = tmp;
        }
        const roundedMax = Number(maxPct.toFixed(4));
        const roundedMean = Number((sumPct / numPairs).toFixed(4));
        if (roundedMax > overallMax) overallMax = roundedMax;
        perCatwalk.push({
          id,
          maxChangedPct: roundedMax,
          meanChangedPct: roundedMean,
          passed: roundedMax <= 0.2,
        });
      }
    } finally {
      this.forcedViewpointIndex = prevViewpoint;
      this.camera.position.copy(prevPos);
      this.camera.quaternion.copy(prevQuat);
      this.camera.fov = prevFov;
      this.camera.updateProjectionMatrix();
    }

    return {
      passed: perCatwalk.every((p) => p.passed),
      maxChangedPct: overallMax,
      perCatwalk,
    };
  }

  public runVault8AngleCloseupQA(targetSlotIndex?: number) {
    // 1. Geometric clearance & max-height checks across all 8 vault gardens
    const clearanceViolations: string[] = [];
    let maxPlanterHeight = 0;
    for (const v of LAYOUT.vaults) {
      const pieces = LAYOUT.vaultGardens.filter((g) => g.vaultNumber === v.vaultNumber);
      for (const p of pieces) {
        if ((p.kind === 'planter' || p.kind === 'flower_bed' || p.kind === 'bench') && p.height > maxPlanterHeight) {
          maxPlanterHeight = p.height;
        }
        if ((p.kind === 'planter' || p.kind === 'flower_bed' || p.kind === 'bench') && p.y + p.height > 1.0) {
          clearanceViolations.push(`${p.id} exceeds 1.0m height (${(p.y + p.height).toFixed(2)}m)`);
        }
        // Safe outer face radius ~1.15m + 3.0m clear corridor = 4.15m center clearance check
        const maxExtent = Math.max(p.halfW, p.halfD);
        const innerDist = Math.hypot(p.x - v.safeX, p.z - v.safeZ) - maxExtent;
        if (innerDist < 3.85) {
          clearanceViolations.push(`${p.id} enters safe 3m clearance (innerDist=${innerDist.toFixed(2)}m)`);
        }
      }
    }

    // 2. Raycast 8-angle occlusion check against active safe bounding volume
    const activeSafes = this.snapshot ? Object.values(this.snapshot.safes) : [];
    const targetSafe =
      (targetSlotIndex !== undefined
        ? activeSafes.find((s) => s.slotIndex === targetSlotIndex)
        : undefined) ?? activeSafes[0];

    const center = targetSafe
      ? new THREE.Vector3(targetSafe.x, targetSafe.y, targetSafe.z)
      : new THREE.Vector3(LAYOUT.vaults[0].safeX, 0, LAYOUT.vaults[0].safeZ);
    const yaw = Math.atan2(-center.x, -center.z);

    const occluders: THREE.Object3D[] = [];
    this.cityArena.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const nm = obj.name || '';
        if (
          nm === 'vault_garden_brick' ||
          nm === 'vault_garden_props' ||
          nm === 'vault_garden_foliage' ||
          nm === 'vault_garden_tree_trunks' ||
          nm === 'vault_garden_tree_canopies'
        ) {
          occluders.push(obj);
        }
      }
    });
    for (const ev of this.safeEnclosureVisuals.values()) {
      if (ev.model.root.visible) occluders.push(ev.model.root);
    }

    const raycaster = new THREE.Raycaster();
    const safeBoxMin = new THREE.Vector3(-0.98, 0.15, -0.98);
    const safeBoxMax = new THREE.Vector3(0.98, 2.15, 0.98);
    const rotMat = new THREE.Matrix4().makeRotationY(yaw);
    const invRotMat = new THREE.Matrix4().makeRotationY(-yaw);

    const perAngle: Array<{ angleDeg: number; occlusionPct: number; camPos: [number, number, number] }> = [];
    let maxOcclusionPct = 0;

    for (let aIdx = 0; aIdx < 8; aIdx++) {
      const ang = (aIdx / 8) * Math.PI * 2;
      const camPos = new THREE.Vector3(
        center.x + Math.sin(ang) * 5.2,
        center.y + 1.55,
        center.z + Math.cos(ang) * 5.2,
      );
      let totalSamples = 0;
      let occludedSamples = 0;

      for (let gx = -3; gx <= 3; gx++) {
        for (let gy = 0; gy <= 6; gy++) {
          const localPt = new THREE.Vector3(gx * 0.28, 0.22 + (gy / 6) * 1.85, 0);
          localPt.applyMatrix4(rotMat).add(center);
          const dir = localPt.clone().sub(camPos);
          const distToSafeCenter = dir.length();
          dir.normalize();
          raycaster.set(camPos, dir);
          raycaster.near = 0.05;
          raycaster.far = Math.max(0.1, distToSafeCenter - 1.05);
          const hits = raycaster.intersectObjects(occluders, true);
          totalSamples++;
          if (hits.length > 0) {
            // Confirm hit point is genuinely outside safe inner volume
            const hitLocal = hits[0].point.clone().sub(center).applyMatrix4(invRotMat);
            const insideSafe =
              hitLocal.x >= safeBoxMin.x &&
              hitLocal.x <= safeBoxMax.x &&
              hitLocal.y >= safeBoxMin.y &&
              hitLocal.y <= safeBoxMax.y &&
              hitLocal.z >= safeBoxMin.z &&
              hitLocal.z <= safeBoxMax.z;
            if (!insideSafe) {
              occludedSamples++;
            }
          }
        }
      }
      const occPct = Number(((occludedSamples / Math.max(1, totalSamples)) * 100).toFixed(2));
      if (occPct > maxOcclusionPct) maxOcclusionPct = occPct;
      perAngle.push({
        angleDeg: aIdx * 45,
        occlusionPct: occPct,
        camPos: [Number(camPos.x.toFixed(2)), Number(camPos.y.toFixed(2)), Number(camPos.z.toFixed(2))],
      });
    }

    return {
      passed: clearanceViolations.length === 0 && maxOcclusionPct <= 5.0,
      maxPlanterHeight: Number(maxPlanterHeight.toFixed(3)),
      clearanceViolations,
      maxOcclusionPct,
      perAngle,
      vaultCenter: [center.x, center.y, center.z],
    };
  }

  public runSignageCropQA() {
    const manifest = this.assets.worldTextures.signManifest ?? [];
    const borderViolations = manifest.filter((m) => m.borderInkCount > 0).map((m) => `${m.id}:${m.borderInkCount}`);
    const aspectViolations = manifest.filter((m) => m.aspect < 0.65 || m.aspect > 2.1).map((m) => `${m.id}:${m.aspect}`);
    const distinctIds = new Set(manifest.map((m) => m.id));
    return {
      passed: manifest.length >= 10 && borderViolations.length === 0 && aspectViolations.length === 0 && distinctIds.size >= 10,
      signCount: manifest.length,
      distinctCount: distinctIds.size,
      borderViolations,
      aspectViolations,
      labels: manifest.map((m) => m.label),
    };
  }

  public runAnchorValidation() {
    return this.cityArena.getAnchorReport();
  }

  public auditScenePlaceholders() {
    const city = this.cityArena.auditPlaceholders();
    return {
      passed: city.placeholderCount === 0,
      placeholderCount: city.placeholderCount,
      flaggedMeshes: city.flaggedMeshes,
    };
  }

  public measureGreenCoverage() {
    return this.cityArena.getGreenCoverage();
  }

  public runFullPass14QA(opts?: { includeFlicker?: boolean; benchFrames?: number; presets?: GraphicsPreset[] }) {
    const includeFlicker = opts?.includeFlicker ?? false;
    const benchFrames = Math.max(1, opts?.benchFrames ?? 30);
    const presets: GraphicsPreset[] = opts?.presets ?? ['low', 'medium', 'high'];

    const anchorReport = this.runAnchorValidation();
    const signQA = this.runSignageCropQA();
    const placeholderReport = this.auditScenePlaceholders();
    const vaultQA = this.runVault8AngleCloseupQA();
    const greenCoverage = this.measureGreenCoverage();
    const greenPassed =
      greenCoverage.groundGreenPct >= 20 &&
      greenCoverage.parkCount >= 5 &&
      greenCoverage.rooftopGardenCount >= 6 &&
      greenCoverage.tuftCount <= 3000;
    const catwalkFlicker = includeFlicker ? this.runCatwalkFlickerCheck() : null;

    const prevPreset = this.graphicsPreset;
    const prevViewpoint = this.forcedViewpointIndex;
    const presetBenchmarks: Array<{
      preset: GraphicsPreset;
      frames: number;
      drawCalls: number;
      triangles: number;
      textureMemMB: number;
      postFxMs: number;
      avgRenderMs: number;
      passed: boolean;
      violations: string[];
    }> = [];

    try {
      this.applyViewpoint(0);
      for (const preset of presets) {
        this.setGraphicsPreset(preset);
        this.renderSceneFrame(); // warm shaders/targets
        const t0 = performance.now();
        let maxCalls = 0;
        let maxTris = 0;
        let maxPostMs = 0;
        for (let f = 0; f < benchFrames; f++) {
          this.renderSceneFrame();
          if (this.mainDrawCalls > maxCalls) maxCalls = this.mainDrawCalls;
          if (this.mainTriangles > maxTris) maxTris = this.mainTriangles;
          const pms = this.postFx ? this.postFx.getLastPostFxMs() : 0;
          if (pms > maxPostMs) maxPostMs = pms;
        }
        const avgRenderMs = Number(((performance.now() - t0) / benchFrames).toFixed(2));
        const textureMemMB = this.computeTextureMemMB();
        const maxTexMB = preset === 'low' ? 70 : 100;
        const violations: string[] = [];
        if (maxCalls > 160) violations.push(`drawCalls=${maxCalls}>160`);
        if (maxTris > 220000) violations.push(`triangles=${maxTris}>220000`);
        if (textureMemMB > maxTexMB) violations.push(`textureMemMB=${textureMemMB}>${maxTexMB}`);
        if (preset === 'medium' && !this.isSoftwareGl && maxPostMs > 2.5) {
          violations.push(`postFxMs=${maxPostMs.toFixed(2)}>2.5`);
        }
        presetBenchmarks.push({
          preset,
          frames: benchFrames,
          drawCalls: maxCalls,
          triangles: maxTris,
          textureMemMB,
          postFxMs: Number(maxPostMs.toFixed(2)),
          avgRenderMs,
          passed: violations.length === 0,
          violations,
        });
      }
    } finally {
      this.setGraphicsPreset(prevPreset);
      this.applyViewpoint(prevViewpoint);
    }

    const benchmarksPassed = presetBenchmarks.every((b) => b.passed);
    const flickerPassed = catwalkFlicker ? catwalkFlicker.passed : true;

    return {
      passed:
        anchorReport.passed &&
        signQA.passed &&
        placeholderReport.passed &&
        vaultQA.passed &&
        greenPassed &&
        flickerPassed &&
        benchmarksPassed,
      anchorReport: {
        passed: anchorReport.passed,
        totalChecked: anchorReport.totalChecked,
        floatingCount: anchorReport.floatingCount,
        misorientedCount: anchorReport.misorientedCount,
        depthOverflowCount: anchorReport.depthOverflowCount,
        coplanarCount: anchorReport.coplanarCount,
        sliverCount: anchorReport.sliverCount,
        groundPivotCount: anchorReport.groundPivotCount,
        sampleViolations: anchorReport.violations.slice(0, 6),
      },
      signQA: {
        passed: signQA.passed,
        signCount: signQA.signCount,
        distinctCount: signQA.distinctCount,
        borderViolations: signQA.borderViolations,
        aspectViolations: signQA.aspectViolations,
      },
      placeholderReport,
      vaultQA: {
        passed: vaultQA.passed,
        maxPlanterHeight: vaultQA.maxPlanterHeight,
        maxOcclusionPct: vaultQA.maxOcclusionPct,
        clearanceViolations: vaultQA.clearanceViolations,
      },
      greenCoverage: { ...greenCoverage, passed: greenPassed },
      catwalkFlicker,
      presetBenchmarks,
      isSoftwareGl: this.isSoftwareGl,
      proxyCount: STATIC_COLLISION_WORLD.proxyCount,
    };
  }

  private currentRenderScale = 1.0;

  public captureAllViewpointsData(): Array<{ index: number; label: string; rgbSample: number[] }> {
    const prevVp = this.forcedViewpointIndex;
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 64;
    sampleCanvas.height = 36;
    const sctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    const out: Array<{ index: number; label: string; rgbSample: number[] }> = [];
    try {
      for (let i = 0; i < SAVED_CONCEPT_VIEWPOINTS.length; i++) {
        this.applyViewpoint(i);
        this.renderSceneFrame();
        const rgbSample: number[] = [];
        if (sctx) {
          sctx.drawImage(this.renderer.domElement, 0, 0, 64, 36);
          const data = sctx.getImageData(0, 0, 64, 36).data;
          // Subsample 64x36 down to compact 192 values (64 grid pixels x RGB)
          for (let p = 0; p < data.length; p += 36 * 4) {
            rgbSample.push(data[p], data[p + 1], data[p + 2]);
          }
        }
        out.push({
          index: i,
          label: SAVED_CONCEPT_VIEWPOINTS[i].label ?? `vp_${i}`,
          rgbSample,
        });
      }
    } finally {
      this.applyViewpoint(prevVp);
    }
    return out;
  }

  public runPerfBenchmark(opts?: {
    durationSec?: number;
    frames?: number;
    presets?: GraphicsPreset[];
  }): BenchmarkResult[] {
    const durationSec = opts?.durationSec ?? 60;
    const frameCount = Math.max(12, opts?.frames ?? 60);
    const presets: GraphicsPreset[] = opts?.presets ?? ['low', 'medium', 'high'];
    const prevPreset = this.graphicsPreset;
    const prevVp = this.forcedViewpointIndex;
    const prevPos = this.camera.position.clone();
    const prevQuat = this.camera.quaternion.clone();

    const results: BenchmarkResult[] = [];
    // Deterministic camera path: plaza -> streets -> catwalks -> vault garden
    const waypoints: Array<[number, number, number, number, number, number]> = [
      [0, 11.0, 26.0, 0, 3.0, 0],         // plaza overview
      [24, 3.5, 22.0, 0, 4.0, 0],         // plaza street approach
      [42, 4.0, -8.0, 16, 4.0, -28],      // east street
      [44, 7.6, -15.0, 0, 5.0, -15],      // catwalk level
      [19.5, 5.2, -39.0, 19.5, 2.5, -24], // north courtyard ramp
      [34, 4.2, 34.0, 28, 2.0, 28],       // vault garden
    ];

    try {
      for (const preset of presets) {
        this.setGraphicsPreset(preset);
        this.forcedViewpointIndex = 0; // disable player camera override
        // Warmup frames so shaders/targets are hot before measuring heap baseline
        for (let w = 0; w < 3; w++) {
          this.renderSceneFrame();
        }
        const heapApi = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        const heapStart = heapApi ? heapApi.usedJSHeapSize : null;
        let prevHeap = heapStart;
        let gcPauseMaxMs = 0;

        const frameTimes = new Float32Array(frameCount);
        let maxCalls = 0;
        let maxTris = 0;
        let sumSim = 0;
        let sumAnim = 0;
        let sumVfx = 0;
        let sumRenderCpu = 0;
        const stepDt = durationSec / frameCount;

        for (let f = 0; f < frameCount; f++) {
          const tNorm = f / Math.max(1, frameCount - 1);
          const segF = tNorm * (waypoints.length - 1);
          const segIdx = Math.min(waypoints.length - 2, Math.floor(segF));
          const segT = segF - segIdx;
          const a = waypoints[segIdx];
          const b = waypoints[segIdx + 1];
          this.camera.position.set(
            a[0] + (b[0] - a[0]) * segT,
            a[1] + (b[1] - a[1]) * segT,
            a[2] + (b[2] - a[2]) * segT,
          );
          this.camera.lookAt(
            a[3] + (b[3] - a[3]) * segT,
            a[4] + (b[4] - a[4]) * segT,
            a[5] + (b[5] - a[5]) * segT,
          );
          this.elapsed += stepDt;

          const f0 = performance.now();
          const tSim0 = performance.now();
          if (this.mode === 'playing') this.syncWorldVisuals(0.016);
          sumSim += performance.now() - tSim0;

          const tVfx0 = performance.now();
          this.stepFxPools(0.016);
          sumVfx += performance.now() - tVfx0;

          const tAnim0 = performance.now();
          this.cityArena.update(0.016, this.elapsed, this.camera, {
            x: this.camera.position.x,
            z: this.camera.position.z,
          });
          sumAnim += performance.now() - tAnim0;

          const tRen0 = performance.now();
          this.renderer.clear();
          this.postFx.render(this.renderer, this.scene, this.camera);
          sumRenderCpu += performance.now() - tRen0;

          const calls = this.postFx.getLastSceneCalls() || this.renderer.info.render.calls;
          const tris = this.postFx.getLastSceneTriangles() || this.renderer.info.render.triangles;
          if (calls > maxCalls) maxCalls = calls;
          if (tris > maxTris) maxTris = tris;

          const fMs = performance.now() - f0;
          frameTimes[f] = fMs;

          const hNow = heapApi ? heapApi.usedJSHeapSize : null;
          if (hNow !== null && prevHeap !== null) {
            if (hNow < prevHeap - 128 * 1024 && fMs > gcPauseMaxMs) {
              gcPauseMaxMs = fMs;
            }
            prevHeap = hNow;
          }
        }

        const heapEnd = heapApi ? heapApi.usedJSHeapSize : null;
        frameTimes.sort();
        let sumMs = 0;
        for (let i = 0; i < frameCount; i++) sumMs += frameTimes[i];
        const avgMs = sumMs / frameCount;
        const p95Ms = frameTimes[Math.min(frameCount - 1, Math.floor(0.95 * (frameCount - 1)))];
        const p99Ms = frameTimes[Math.min(frameCount - 1, Math.floor(0.99 * (frameCount - 1)))];
        const worstMs = frameTimes[frameCount - 1];
        const info = this.renderer.info;
        const texMB = this.computeTextureMemMB();
        const netSnap = sharedPerfProfiler.getSnapshot(preset, this.currentRenderScale, 0);

        results.push({
          preset,
          durationSec,
          frames: frameCount,
          avgMs: Number(avgMs.toFixed(2)),
          p95Ms: Number(p95Ms.toFixed(2)),
          p99Ms: Number(p99Ms.toFixed(2)),
          worstMs: Number(worstMs.toFixed(2)),
          fps: avgMs > 0 ? Math.round(1000 / avgMs) : 0,
          drawCalls: maxCalls,
          triangles: maxTris,
          geometries: info.memory.geometries,
          textures: info.memory.textures,
          programs: info.programs ? info.programs.length : 0,
          renderTargets: this.postFx ? this.postFx.getRenderTargetCount() : 0,
          textureMemMB: texMB,
          heapStartMB: heapStart !== null ? Number((heapStart / (1024 * 1024)).toFixed(2)) : null,
          heapEndMB: heapEnd !== null ? Number((heapEnd / (1024 * 1024)).toFixed(2)) : null,
          heapGrowthMB:
            heapStart !== null && heapEnd !== null
              ? Number(((heapEnd - heapStart) / (1024 * 1024)).toFixed(2))
              : null,
          gcPauseMaxMs: Number(gcPauseMaxMs.toFixed(2)),
          loadTimeMs: this.mapBuildMs,
          networkBytesPerSec: netSnap.network.txBytesPerSec + netSnap.network.rxBytesPerSec,
          gpuTimerSupported: netSnap.sections.gpuTimerSupported,
          avgGpuMs: netSnap.sections.gpuMs,
          sectionsMs: {
            input: 0,
            sim: Number((sumSim / frameCount).toFixed(2)),
            physics: 0,
            anim: Number((sumAnim / frameCount).toFixed(2)),
            vfx: Number((sumVfx / frameCount).toFixed(2)),
            ui: 0,
            renderCpu: Number((sumRenderCpu / frameCount).toFixed(2)),
          },
        });
      }
    } finally {
      this.camera.position.copy(prevPos);
      this.camera.quaternion.copy(prevQuat);
      this.setGraphicsPreset(prevPreset);
      this.applyViewpoint(prevVp);
    }
    return results;
  }

  private initItemBoxInstancedMeshes(): void {
    const maxBoxes = 48;
    const neonTex = getNeonItemBoxTexture();
    const boxGeo = createItemBoxCoreGeometry();
    const boxMat = createMangaToonMaterial({
      color: 0xffffff,
      map: neonTex,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.16,
    });
    this.itemBoxMainMesh = new THREE.InstancedMesh(boxGeo, boxMat, maxBoxes);
    this.itemBoxMainMesh.frustumCulled = false;
    this.itemBoxMainMesh.count = 0;

    const frameGeo = createItemBoxFrameGeometry();
    const frameMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.itemBoxOutlineMesh = new THREE.InstancedMesh(frameGeo, frameMat, maxBoxes);
    this.itemBoxOutlineMesh.frustumCulled = false;
    this.itemBoxOutlineMesh.count = 0;

    const ringGeo = new THREE.TorusGeometry(1.18, 0.055, 5, 16);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.itemBoxRingMesh = new THREE.InstancedMesh(ringGeo, ringMat, maxBoxes);
    this.itemBoxRingMesh.frustumCulled = false;
    this.itemBoxRingMesh.count = 0;

    this.scene.add(
      this.itemBoxMainMesh,
      this.itemBoxOutlineMesh,
      this.itemBoxRingMesh,
    );
  }


  public setComfortMode(enabled: boolean): void {
    this.comfortMode = enabled;
  }

  public setClockOffsetMs(offsetMs: number): void {
    this.clockOffsetMs = offsetMs;
  }

  private buildDebugCollisionProxies(): void {
    this.debugCollisionGroup.visible = false;

    const boxLineMat = new THREE.LineBasicMaterial({ color: 0x22d3ee });
    for (const box of STATIC_COLLISION_WORLD.boxes) {
      const w = box.maxX - box.minX + 0.04;
      const h = box.topY - box.baseY + 0.04;
      const d = box.maxZ - box.minZ + 0.04;
      const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
      const wire = new THREE.LineSegments(edges, boxLineMat);
      wire.position.set(
        (box.minX + box.maxX) * 0.5,
        box.baseY + (box.topY - box.baseY) * 0.5,
        (box.minZ + box.maxZ) * 0.5,
      );
      this.debugCollisionGroup.add(wire);
    }

    const cylLineMat = new THREE.LineBasicMaterial({ color: 0xf472b6 });
    for (const cyl of STATIC_COLLISION_WORLD.cylinders) {
      const h = cyl.topY - cyl.baseY + 0.04;
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.CylinderGeometry(cyl.radius + 0.03, cyl.radius + 0.03, h, 16)),
        cylLineMat,
      );
      wire.position.set(cyl.x, cyl.baseY + (cyl.topY - cyl.baseY) * 0.5, cyl.z);
      this.debugCollisionGroup.add(wire);
    }

    const rampLineMat = new THREE.LineBasicMaterial({ color: 0x84cc16 });
    for (const ramp of STATIC_COLLISION_WORLD.ramps) {
      const run = ramp.axis === 'x' ? ramp.halfW * 2 : ramp.halfD * 2;
      const width = ramp.axis === 'x' ? ramp.halfD * 2 : ramp.halfW * 2;
      const rise = ramp.highY - ramp.lowY;
      const len = Math.hypot(run, rise);
      const angle = Math.atan2(rise, run);
      const edges = new THREE.EdgesGeometry(
        new THREE.BoxGeometry(ramp.axis === 'x' ? len : width + 0.04, 0.25, ramp.axis === 'z' ? len : width + 0.04),
      );
      const wire = new THREE.LineSegments(edges, rampLineMat);
      wire.position.set(ramp.x, (ramp.lowY + ramp.highY) * 0.5 - 0.125 / Math.max(0.1, Math.cos(angle)), ramp.z);
      if (ramp.axis === 'x') wire.rotation.z = ramp.dir * angle;
      else wire.rotation.x = -ramp.dir * angle;
      this.debugCollisionGroup.add(wire);
    }

    const wallMat = new THREE.LineBasicMaterial({ color: 0xfacc15 });
    const wallWire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(ARENA_HALF_SIZE * 2, 3.0, ARENA_HALF_SIZE * 2)),
      wallMat,
    );
    wallWire.position.set(0, 1.5, 0);
    this.debugCollisionGroup.add(wallWire);
    this.scene.add(this.debugCollisionGroup);
  }

  public setDebugCollisionVisible(visible: boolean): void {
    this.debugCollisionGroup.visible = visible;
  }

  private initParticlePool(): void {
    const MAX_PARTICLES = 64;
    const pGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    const pMat = createMangaToonMaterial({ color: 0xffffff, halftoneStrength: 0 });
    const pMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    pMesh.frustumCulled = false;
    pMesh.visible = false;
    this.fxDummy.scale.setScalar(0);
    this.fxDummy.updateMatrix();
    this.fxColor.setHex(0xffffff);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      pMesh.setMatrixAt(i, this.fxDummy.matrix);
      pMesh.setColorAt(i, this.fxColor);
      this.particlePool.push({
        active: false,
        life: 0,
        maxLife: 0.45,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        rz: 0,
        gravity: 0,
        rotSpeedX: 0,
        rotSpeedZ: 0,
        baseScale: 1,
      });
    }
    pMesh.instanceMatrix.needsUpdate = true;
    if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
    this.scene.add(pMesh);
    this.particleMesh = pMesh;

    // Instanced debris chunk pool (16 steel braces + 48 wood planks -> 2 draw calls total)
    const plankGeo = new THREE.BoxGeometry(0.75, 0.28, 0.36);
    const braceGeo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    const dMat = createMangaToonMaterial({ color: 0xffffff, halftoneStrength: 0 });
    const plankMesh = new THREE.InstancedMesh(plankGeo, dMat, 48);
    const braceMesh = new THREE.InstancedMesh(braceGeo, dMat, 16);
    plankMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    braceMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    plankMesh.frustumCulled = false;
    braceMesh.frustumCulled = false;
    plankMesh.visible = false;
    braceMesh.visible = false;
    let pIdx = 0;
    let bIdx = 0;
    for (let i = 0; i < 64; i++) {
      const isSteel = i % 4 === 0;
      const poolIndex = isSteel ? bIdx++ : pIdx++;
      const col = isSteel ? 0x334155 : i % 2 === 0 ? 0xd97706 : 0xb45309;
      this.fxColor.setHex(col);
      if (isSteel) {
        braceMesh.setMatrixAt(poolIndex, this.fxDummy.matrix);
        braceMesh.setColorAt(poolIndex, this.fxColor);
      } else {
        plankMesh.setMatrixAt(poolIndex, this.fxDummy.matrix);
        plankMesh.setColorAt(poolIndex, this.fxColor);
      }
      this.debrisPool.push({
        active: false,
        isSteel,
        poolIndex,
        life: 0,
        maxLife: 2.2,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        rotVx: 0,
        rotVy: 0,
        rotVz: 0,
        scale: 1,
        halfH: isSteel ? 0.21 : 0.14,
      });
    }
    plankMesh.instanceMatrix.needsUpdate = true;
    braceMesh.instanceMatrix.needsUpdate = true;
    if (plankMesh.instanceColor) plankMesh.instanceColor.needsUpdate = true;
    if (braceMesh.instanceColor) braceMesh.instanceColor.needsUpdate = true;
    this.scene.add(plankMesh);
    this.scene.add(braceMesh);
    this.debrisPlankMesh = plankMesh;
    this.debrisBraceMesh = braceMesh;

    // Instanced traffic cone pool for Grand Cone-Jurer ultimate (3 DC instead of ~120 DC)
    const MAX_CONES = 32;
    const orangeMat = createMangaToonMaterial({ color: 0xf97316, halftoneStrength: 0.18 });
    const stripeMat = createMangaToonMaterial({ color: 0xf8fafc, halftoneStrength: 0.05 });
    const cBase = new THREE.InstancedMesh(new THREE.BoxGeometry(1.15, 0.12, 1.15), orangeMat, MAX_CONES);
    const cBody = new THREE.InstancedMesh(new THREE.ConeGeometry(0.48, 1.45, 8), orangeMat, MAX_CONES);
    const cStripe = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.33, 0.28, 8), stripeMat, MAX_CONES);
    for (const cm of [cBase, cBody, cStripe]) {
      cm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      cm.frustumCulled = false;
      cm.count = 0;
      cm.visible = false;
      this.scene.add(cm);
    }
    this.coneBaseMesh = cBase;
    this.coneBodyMesh = cBody;
    this.coneStripeMesh = cStripe;
  }

  private spawnParticle3D(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale: number,
    life: number,
    colorHex: number,
    gravity = 0,
  ): void {
    const pMesh = this.particleMesh;
    if (!pMesh) return;
    const cap = Math.max(8, Math.round(this.particlePool.length * this.adaptiveQuality.state.particleCapScale));
    let idx = -1;
    for (let k = 0; k < cap; k++) {
      const candidate = (this.particleCursor + k) % cap;
      if (!this.particlePool[candidate].active) {
        idx = candidate;
        break;
      }
    }
    if (idx < 0) {
      idx = this.particleCursor % cap;
    }
    this.particleCursor = (idx + 1) % cap;
    const slot = this.particlePool[idx];
    slot.active = true;
    slot.life = life;
    slot.maxLife = life;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.rx = 0;
    slot.rz = 0;
    slot.gravity = gravity;
    slot.rotSpeedX = (Math.random() - 0.5) * 10;
    slot.rotSpeedZ = (Math.random() - 0.5) * 10;
    slot.baseScale = scale;
    this.fxDummy.position.set(x, y, z);
    this.fxDummy.rotation.set(0, 0, 0);
    this.fxDummy.scale.setScalar(scale);
    this.fxDummy.updateMatrix();
    pMesh.setMatrixAt(idx, this.fxDummy.matrix);
    this.fxColor.setHex(colorHex);
    pMesh.setColorAt(idx, this.fxColor);
    pMesh.instanceMatrix.needsUpdate = true;
    if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
    pMesh.visible = true;
  }

  private spawnCrateShatterChunks(x: number, y: number, z: number): void {
    const count = Math.max(4, Math.round(10 * this.adaptiveQuality.state.particleCapScale));
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.5 + Math.random() * 3.2;
      this.spawnParticle3D(
        x + (Math.random() - 0.5) * 0.6,
        y + 0.5 + Math.random() * 0.5,
        z + (Math.random() - 0.5) * 0.6,
        Math.cos(ang) * spd,
        3.5 + Math.random() * 3.5,
        Math.sin(ang) * spd,
        1.1,
        0.55,
        i % 3 === 0 ? 0xfacc15 : 0xb45309,
        14,
      );
    }
  }

  private spawnEnclosureShatterDebris(x: number, y: number, z: number): void {
    const half = SAFE_ENCLOSURE_CONFIG.halfExtent;
    const count = Math.max(6, Math.round(20 * this.adaptiveQuality.state.particleCapScale));
    for (let i = 0; i < count; i++) {
      const idx = this.debrisCursor % this.debrisPool.length;
      this.debrisCursor = (this.debrisCursor + 1) % this.debrisPool.length;
      const chunk = this.debrisPool[idx];
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const edgeR = half * (0.6 + Math.random() * 0.4);
      const speed = 5.5 + Math.random() * 6.5;
      chunk.active = true;
      chunk.life = 2.1 + Math.random() * 0.6;
      chunk.maxLife = chunk.life;
      chunk.x = x + Math.cos(ang) * edgeR;
      chunk.y = y + 0.6 + Math.random() * 2.0;
      chunk.z = z + Math.sin(ang) * edgeR;
      chunk.vx = Math.cos(ang) * speed;
      chunk.vy = 4.8 + Math.random() * 6.0;
      chunk.vz = Math.sin(ang) * speed;
      chunk.rx = Math.random() * 3;
      chunk.ry = Math.random() * 3;
      chunk.rz = Math.random() * 3;
      chunk.rotVx = (Math.random() - 0.5) * 14;
      chunk.rotVy = (Math.random() - 0.5) * 14;
      chunk.rotVz = (Math.random() - 0.5) * 14;
      chunk.scale = 0.85 + Math.random() * 0.55;
      this.fxDummy.position.set(chunk.x, chunk.y, chunk.z);
      this.fxDummy.rotation.set(chunk.rx, chunk.ry, chunk.rz);
      this.fxDummy.scale.setScalar(chunk.scale);
      this.fxDummy.updateMatrix();
      const target = chunk.isSteel ? this.debrisBraceMesh : this.debrisPlankMesh;
      if (target) {
        target.setMatrixAt(chunk.poolIndex, this.fxDummy.matrix);
        target.instanceMatrix.needsUpdate = true;
        target.visible = true;
      }
    }
  }

  public spawnComicFx(fx: ComicEffectEvent): void {
    if (fx.kind === 'smoke' || fx.kind === 'sparks') {
      const count = fx.kind === 'smoke' ? 8 : 10;
      const col = fx.kind === 'smoke' ? 0x94a3b8 : 0xfde047;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        this.spawnParticle3D(
          fx.x,
          fx.y,
          fx.z,
          Math.cos(ang) * (2.4 + Math.random() * 2.8),
          1.4 + Math.random() * 2.4,
          Math.sin(ang) * (2.4 + Math.random() * 2.8),
          fx.kind === 'smoke' ? 2.4 : 0.9,
          0.5,
          col,
          fx.kind === 'sparks' ? 9 : -0.5,
        );
      }
      return;
    }

    if (fx.kind === 'text') {
      if (fx.text === 'BONK!') {
        this.triggerJuice(0.32, 0.055);
      }
      const group = createComicTextPopup3D(fx.text ?? 'BOOM!', fx.color ?? '#facc15');
      group.position.set(fx.x, fx.y + 0.4, fx.z);
      group.lookAt(this.camera.position.x, fx.y + 0.4, this.camera.position.z);
      group.scale.setScalar(fx.scale * 0.38);
      this.scene.add(group);
      this.comicPopups.push({
        group,
        life: fx.ttl,
        maxLife: fx.ttl,
        baseScale: fx.scale * 0.4,
        vy: 1.35,
      });
      return;
    }

    const word: 'pow' | 'bam' | 'yoink' | 'crack' =
      fx.kind === 'pow' || fx.kind === 'bam' || fx.kind === 'yoink' ? fx.kind : 'crack';
    const group = createExtrudedComicWord3D(word);
    group.position.set(fx.x, fx.y + 0.4, fx.z);
    group.lookAt(this.camera.position.x, fx.y + 0.4, this.camera.position.z);
    group.scale.setScalar(fx.scale * 0.34);
    this.scene.add(group);
    this.comicPopups.push({
      group,
      life: fx.ttl,
      maxLife: fx.ttl,
      baseScale: fx.scale * 0.36,
      vy: 1.5,
    });
  }

  public triggerFirstPersonAction(action: PlayerAnimAction, usedItemId?: ItemId | null): void {
    this.fpOverlay.triggerOneShot(action, usedItemId);
  }

  public triggerJuice(traumaAmount: number, hitstopSec = 0): void {
    this.trauma = Math.min(1, this.trauma + traumaAmount);
    if (hitstopSec > 0) {
      this.hitstopTimer = Math.max(this.hitstopTimer, hitstopSec);
    }
  }

  public setMode(mode: 'title' | 'playing'): void {
    this.mode = mode;
    if (mode === 'title') {
      this.stethoscopeWeakOrbMesh.visible = false;
      this.clearDynamicEntities();
      this.spawnTitleShowcaseCharacters();
    } else {
      this.clearTitleShowcaseCharacters();
    }
  }

  private spawnTitleShowcaseCharacters(): void {
    this.clearTitleShowcaseCharacters();
    const skinIds: SkinId[] = [
      'char_1',
      'char_2',
      'char_3',
      'char_4',
      'char_5',
      'char_6',
      'char_7',
      'char_8',
    ];
    skinIds.forEach((sid, idx) => {
      const angle = (idx / skinIds.length) * Math.PI * 2;
      const r = 7.4;
      const rig = createCharacterRig(sid, getPlayerIdentityColor(idx));
      const bx = Math.cos(angle) * r;
      const bz = Math.sin(angle) * r;
      rig.root.position.set(bx, 0.02, bz);
      rig.root.rotation.y = Math.atan2(-bx, -bz) + Math.PI;
      const shadow = createContactShadowBlob(0.82);
      rig.root.add(shadow);
      this.scene.add(rig.root);
      this.titleActors.push({ rig, baseX: bx, baseZ: bz, idx });
    });
  }

  private clearTitleShowcaseCharacters(): void {
    for (const actor of this.titleActors) {
      this.scene.remove(actor.rig.root);
    }
    this.titleActors = [];
  }

  private clearDynamicEntities(): void {
    for (const [pid, pv] of this.playerVisuals.entries()) {
      this.ragdollWorld.deactivateRagdoll(pid);
      this.scene.remove(pv.group);
    }
    this.ragdollWorld.deactivateRagdoll(this.myId);
    this.playerVisuals.clear();

    for (const sv of this.safeVisuals.values()) {
      this.scene.remove(sv.root);
      sv.signTex?.dispose();
    }
    this.safeVisuals.clear();

    for (const ev of this.safeEnclosureVisuals.values()) {
      this.scene.remove(ev.model.root);
    }
    this.safeEnclosureVisuals.clear();

    for (const cb of this.safeClutchBeacons.values()) {
      this.scene.remove(cb.beam);
      this.scene.remove(cb.ring);
    }
    this.safeClutchBeacons.clear();

    for (const sg of this.safeGlowVisuals.values()) {
      this.scene.remove(sg.group);
    }
    this.safeGlowVisuals.clear();

    for (const entry of this.debugSafeBoxes.values()) {
      this.debugCollisionGroup.remove(entry.wire);
    }
    this.debugSafeBoxes.clear();

    this.boxAnimStates.clear();
    if (this.itemBoxMainMesh) this.itemBoxMainMesh.count = 0;
    if (this.itemBoxOutlineMesh) this.itemBoxOutlineMesh.count = 0;
    if (this.itemBoxRingMesh) this.itemBoxRingMesh.count = 0;

    for (const dv of this.dropVisuals.values()) this.scene.remove(dv.group);
    this.dropVisuals.clear();

    for (const hv of this.hazardVisuals.values()) this.scene.remove(hv.group);
    this.hazardVisuals.clear();

    for (const hp of this.homingPickleVisuals.values()) this.scene.remove(hp);
    this.homingPickleVisuals.clear();

    for (const bz of this.brineVisuals.values()) {
      this.scene.remove(bz.group);
      bz.puddleGeo.dispose();
      bz.rimGeo.dispose();
    }
    this.brineVisuals.clear();

    if (this.coneBaseMesh) { this.coneBaseMesh.count = 0; this.coneBaseMesh.visible = false; }
    if (this.coneBodyMesh) { this.coneBodyMesh.count = 0; this.coneBodyMesh.visible = false; }
    if (this.coneStripeMesh) { this.coneStripeMesh.count = 0; this.coneStripeMesh.visible = false; }

    for (const ct of this.coneTrapVisuals.values()) this.scene.remove(ct);
    this.coneTrapVisuals.clear();

    for (const ae of this.abilityEffectVisuals.values()) this.scene.remove(ae.group);
    this.abilityEffectVisuals.clear();

    for (const ie of this.itemEffectVisuals.values()) this.scene.remove(ie.group);
    this.itemEffectVisuals.clear();

    for (const tg of this.telegraphVisuals.values()) this.scene.remove(tg);
    this.telegraphVisuals.clear();

    for (const ef of this.ultEffectVisuals.values()) this.scene.remove(ef.group);
    this.ultEffectVisuals.clear();

    for (const k of ['3', '2', '1'] as const) {
      this.countdownMeshes[k].visible = false;
    }
    this.preMatchLocalElapsed = 0;
    this.prevMatchPhase = null;
    this.lastFlyoverSafeId = null;
    this.lastCountdownDigit = null;
    this.localRagdolling = false;
    this.wasLocalGettingUp = false;
    this.wasLocalWindup = false;
    this.dizzySwayTimer = 0;
  }

  public updateSnapshot(snapshot: GameSnapshot, myId: string): void {
    if (this.snapshot?.matchPhase !== 'countdown' && snapshot.matchPhase === 'countdown') {
      this.preMatchLocalElapsed = 0;
      this.lastFlyoverSafeId = null;
      this.lastCountdownDigit = null;
    }
    this.snapshot = snapshot;
    this.myId = myId;
  }

  public setLocalPrediction(pred: LocalPredictedPose | null): void {
    this.localPredictedPos = pred;
  }

  private syncWorldVisuals(dt: number): void {
    const snap = this.snapshot;
    if (!snap) return;

    // 1. Sync 3D Safes & Breakable Safe Enclosures (prune removed safes first)
    for (const [ownerId, sv] of this.safeVisuals.entries()) {
      if (!snap.safes[ownerId]) {
        this.scene.remove(sv.root);
        sv.signTex?.dispose();
        this.safeVisuals.delete(ownerId);
      }
    }
    for (const [ownerId, ev] of this.safeEnclosureVisuals.entries()) {
      if (!snap.safes[ownerId]) {
        this.scene.remove(ev.model.root);
        this.safeEnclosureVisuals.delete(ownerId);
      }
    }
    for (const [ownerId, entry] of this.debugSafeBoxes.entries()) {
      if (!snap.safes[ownerId]) {
        this.debugCollisionGroup.remove(entry.wire);
        this.debugSafeBoxes.delete(ownerId);
      }
    }

    const mySafe = snap.safes[this.myId];
    if (snap.activeVaultIndices) {
      this.cityArena.setActiveVaults(snap.activeVaultIndices, mySafe?.slotIndex ?? null);
    } else {
      const idxList: number[] = [];
      for (const ownerId in snap.safes) {
        idxList.push(snap.safes[ownerId].slotIndex + 1);
      }
      this.cityArena.setActiveVaults(idxList, mySafe?.slotIndex ?? null);
    }

    for (const ownerId in snap.safes) {
      const safe = snap.safes[ownerId];
      const isMine = safe.ownerId === this.myId;
      const accentHex = isMine ? '#22c55e' : ZONE_COLORS[safe.slotIndex % ZONE_COLORS.length];

      let sv = this.safeVisuals.get(safe.ownerId);
      if (!sv) {
        sv = this.createSafeVisual(safe);
        this.safeVisuals.set(safe.ownerId, sv);
      }
      const prevIsMine = this.safeIsMineMap.get(safe.ownerId);
      if (prevIsMine !== isMine) {
        this.safeIsMineMap.set(safe.ownerId, isMine);
        sv.accentMat.color.set(accentHex);
      }

      const broken = Boolean(safe.enclosureBroken);
      let ev = this.safeEnclosureVisuals.get(safe.ownerId);
      if (!ev) {
        const model = createSafeEnclosure3DModel(this.crateTex, accentHex);
        model.root.position.set(safe.x, safe.y, safe.z);
        this.scene.add(model.root);
        ev = { model, wasBroken: broken, repairPopTimer: 0, lastIsMine: isMine };
        this.safeEnclosureVisuals.set(safe.ownerId, ev);
      } else if (ev.lastIsMine !== isMine) {
        ev.lastIsMine = isMine;
        ev.model.accentMat.color.set(accentHex);
      }
      if (!ev.wasBroken && broken) {
        this.spawnEnclosureShatterDebris(safe.x, safe.y, safe.z);
        SOUND.play('boxBreak');
      } else if (ev.wasBroken && !broken) {
        ev.repairPopTimer = 0.45;
        SOUND.play('itemShield');
      }
      ev.wasBroken = broken;

      ev.model.root.position.set(safe.x, safe.y, safe.z);
      // Snap square crate rotation to 90-degree multiples so visuals match the axis-aligned hitbox 1:1
      ev.model.root.rotation.y =
        Math.round(Math.atan2(-safe.x, -safe.z) / (Math.PI * 0.5)) * (Math.PI * 0.5);
      if (ev.repairPopTimer > 0) {
        ev.repairPopTimer = Math.max(0, ev.repairPopTimer - dt);
        const u = 1 - ev.repairPopTimer / 0.45;
        const pop = Math.min(1.0, u * 1.25) + Math.sin(u * Math.PI * 3) * 0.14 * (1 - u);
        ev.model.root.scale.setScalar(Math.max(0.2, pop));
      } else {
        ev.model.root.scale.setScalar(1.0);
      }
      const encRatio = Math.max(
        0,
        (safe.enclosureHp ?? SAFE_ENCLOSURE_CONFIG.maxHp) /
          Math.max(1, safe.enclosureMaxHp ?? SAFE_ENCLOSURE_CONFIG.maxHp),
      );
      updateSafeEnclosure3DAnimation(
        ev.model,
        encRatio,
        broken,
        safe.enclosureHitTimer ?? 0,
        this.elapsed,
      );

      let dbg = this.debugSafeBoxes.get(safe.ownerId);
      if (!dbg || dbg.wasBroken !== broken) {
        if (dbg) this.debugCollisionGroup.remove(dbg.wire);
        const sizeX = broken ? 1.8 : SAFE_ENCLOSURE_CONFIG.halfExtent * 2;
        const sizeY = broken ? 1.8 : SAFE_ENCLOSURE_CONFIG.height;
        const sizeZ = broken ? 1.8 : SAFE_ENCLOSURE_CONFIG.halfExtent * 2;
        const wire = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(sizeX, sizeY, sizeZ)),
          new THREE.LineBasicMaterial({ color: broken ? 0xf97316 : 0xfacc15 }),
        );
        wire.position.set(safe.x, safe.y + sizeY * 0.5, safe.z);
        this.debugCollisionGroup.add(wire);
        dbg = { wire, wasBroken: broken };
        this.debugSafeBoxes.set(safe.ownerId, dbg);
      } else {
        const sizeY = broken ? 1.8 : SAFE_ENCLOSURE_CONFIG.height;
        dbg.wire.position.set(safe.x, safe.y + sizeY * 0.5, safe.z);
      }

      // Safe is ALWAYS visible from 360° in the open Vault Garden center
      sv.root.visible = true;
      sv.root.position.set(
        safe.x + (safe.underAttackTimer > 0 ? Math.sin(this.elapsed * 45) * 0.06 : 0),
        safe.y,
        safe.z,
      );
      sv.root.rotation.y = Math.atan2(-safe.x, -safe.z);

      const ratio = Math.max(0, safe.hp / Math.max(1, safe.maxHp));
      const lockStage = safe.securityLockStage ?? 0;
      updateSafe3DAnimation(sv, ratio, safe.isOpen, safe.hasTrophy, safe.underAttackTimer, dt, this.elapsed);

      sv.lockMesh.visible = !safe.isOpen && lockStage > 0;
      if (sv.lockMesh.visible) {
        sv.lockMat.color.setHex(lockStage >= 2 ? 0xef4444 : 0xf59e0b);
        sv.lockMesh.scale.setScalar(1 + Math.sin(this.elapsed * 8) * 0.04);
      }

      if (
        prevIsMine !== isMine ||
        Math.abs(ratio - sv.lastHpRatio) > 0.01 ||
        safe.isOpen !== sv.lastOpen ||
        lockStage !== sv.lastLockStage
      ) {
        sv.lastHpRatio = ratio;
        sv.lastOpen = safe.isOpen;
        sv.lastLockStage = lockStage;
        redrawSafe3DPlaque(
          sv,
          safe.ownerName,
          isMine,
          ratio,
          safe.isOpen,
          lockStage,
        );
      }

      const glow = this.safeGlowVisuals.get(safe.ownerId);
      if (glow) {
        glow.group.visible = isMine && this.isSafeOccludedFromCamera(safe);
        if (glow.group.visible) {
          glow.group.position.set(safe.x, safe.y, safe.z);
          glow.group.rotation.y = Math.atan2(-safe.x, -safe.z);
          glow.group.scale.set(1.02, 1.02, 1.02);
          const underAttack = safe.underAttackTimer > 0 || safe.hp <= safe.maxHp * 0.5;
          const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * (underAttack ? 8.5 : 3.2));
          glow.coreMat.opacity = 0.24 + pulse * 0.16;
          glow.haloMat.opacity = 0.34 + pulse * 0.20;
          glow.edgeMat.opacity = 0.85 + pulse * 0.15;
        }
      }

      const beacon = this.safeClutchBeacons.get(safe.ownerId);
      if (beacon) {
        const active = Boolean(safe.clutchProximityActive);
        beacon.beam.visible = active;
        beacon.ring.visible = active;
        if (active) {
          const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 10);
          beacon.beamMat.opacity = 0.24 + pulse * 0.26;
          beacon.ringMat.opacity = 0.45 + pulse * 0.45;
          beacon.ring.scale.setScalar(1.0 + pulse * 0.45);
        }
      }
    }

    // 2. Sync 3D "?" Item Boxes (3 shared InstancedMeshes across all 28 boxes = 3 draw calls total!)
    const camPos = this.camera.position;
    let mainCount = 0;
    let ringCount = 0;
    const maxBoxes = this.itemBoxMainMesh.instanceMatrix.count;
    const d = this.itemBoxDummy;

    for (const box of snap.itemBoxes) {
      let anim = this.boxAnimStates.get(box.id);
      if (!anim) {
        anim = { wasAlive: box.alive, spawnScaleTimer: 0 };
        this.boxAnimStates.set(box.id, anim);
      }

      if (anim.wasAlive && !box.alive) {
        this.spawnCrateShatterChunks(box.x, box.y, box.z);
        SOUND.play('boxBreak');
        SOUND.play('boxFanfare');
      } else if (!anim.wasAlive && box.alive) {
        anim.spawnScaleTimer = 0.45;
        for (let s = 0; s < 6; s++) {
          const sAng = (s / 6) * Math.PI * 2;
          this.spawnParticle3D(
            box.x,
            box.y + 1.2,
            box.z,
            Math.cos(sAng) * 2.4,
            2.0 + Math.random() * 1.5,
            Math.sin(sAng) * 2.4,
            0.7,
            0.4,
            s % 2 === 0 ? 0xfacc15 : 0x38bdf8,
            10,
          );
        }
      }
      anim.wasAlive = box.alive;

      if (box.alive) {
        if (mainCount >= maxBoxes) continue;
        const bobY = Math.sin(this.elapsed * 2.8 + box.x * 0.4) * 0.15;
        const rotY = this.elapsed * 1.65 + box.x * 0.25;
        const tiltZ = Math.sin(this.elapsed * 2.2 + box.z * 0.3) * 0.06;
        let scale = 1.0;
        if (anim.spawnScaleTimer > 0) {
          anim.spawnScaleTimer = Math.max(0, anim.spawnScaleTimer - dt);
          const u = 1 - anim.spawnScaleTimer / 0.45;
          const boing = Math.min(1.0, u * 1.25) + Math.sin(u * Math.PI * 3.5) * 0.2 * (1 - u);
          scale = Math.max(0.1, boing);
        }

        d.position.set(box.x, box.y + bobY + 1.15 * scale, box.z);
        d.rotation.set(0, rotY, tiltZ);
        d.scale.setScalar(scale);
        d.updateMatrix();
        this.itemBoxMainMesh.setMatrixAt(mainCount, d.matrix);
        this.itemBoxOutlineMesh.setMatrixAt(mainCount, d.matrix);
        mainCount++;

        d.position.set(box.x, box.y + 0.04, box.z);
        d.rotation.set(0, 0, 0);
        d.scale.setScalar(1);
        d.updateMatrix();
        this.itemBoxRingMesh.setMatrixAt(ringCount++, d.matrix);
      } else if (ringCount < maxBoxes) {
        const maxT = box.maxRespawnTimer || 12;
        const progress = 1 - Math.max(0, box.respawnTimer / maxT);
        d.position.set(box.x, box.y + 0.04, box.z);
        d.rotation.set(0, 0, 0);
        d.scale.setScalar(0.25 + progress * 0.75);
        d.updateMatrix();
        this.itemBoxRingMesh.setMatrixAt(ringCount++, d.matrix);
      }
    }

    this.itemBoxMainMesh.count = mainCount;
    this.itemBoxMainMesh.instanceMatrix.needsUpdate = true;
    this.itemBoxOutlineMesh.count = mainCount;
    this.itemBoxOutlineMesh.instanceMatrix.needsUpdate = true;
    this.itemBoxRingMesh.count = ringCount;
    this.itemBoxRingMesh.instanceMatrix.needsUpdate = true;

    // 3. Sync 3D Dropped Trophies with tall beam + through-wall highlight within 30u (or owner)
    const activeDrops = this.activeDropsSet;
    activeDrops.clear();
    for (const drop of snap.droppedLoot) {
      activeDrops.add(drop.id);
      let dv = this.dropVisuals.get(drop.id);
      if (!dv) {
        const ownerPlayer = snap.players[drop.ownerId];
        const ownerColor = getPlayerIdentityColor(ownerPlayer?.slotIndex ?? 0);
        const group = new THREE.Group();
        const model = createTrophy3DModel(drop.trophyId);
        model.scale.setScalar(1.35);
        const shadow = createContactShadowBlob(0.6);
        const beam = createDroppedTrophyBeam3D(ownerColor);
        const haloMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(ownerColor),
          transparent: true,
          opacity: 0.45,
          depthTest: false,
          depthWrite: false,
        });
        const throughWallHalo = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 8), haloMat);
        throughWallHalo.renderOrder = 998;
        throughWallHalo.position.y = 0.55;
        group.add(model, shadow, beam, throughWallHalo);
        this.scene.add(group);
        dv = { group, model, beam, throughWallHalo, ownerId: drop.ownerId };
        this.dropVisuals.set(drop.id, dv);
      }
      dv.group.position.set(drop.x, drop.y, drop.z);
      dv.model.position.y = 0.22 + Math.sin(this.elapsed * 4.5) * 0.16;
      dv.model.rotation.y = this.elapsed * 2.4;

      const dist = Math.hypot(drop.x - camPos.x, drop.z - camPos.z);
      const showBeacon = dist <= 30 || drop.ownerId === this.myId;
      dv.beam.visible = showBeacon;
      dv.throughWallHalo.visible = showBeacon;
      if (showBeacon) {
        const pulse = 1 + Math.sin(this.elapsed * 7) * 0.16;
        dv.throughWallHalo.scale.setScalar(pulse);
      }
    }
    for (const [id, dv] of this.dropVisuals.entries()) {
      if (!activeDrops.has(id)) {
        this.scene.remove(dv.group);
        this.dropVisuals.delete(id);
      }
    }

    // 4. Sync 3D World Hazards (banana, dynamite, smoke, decoy, ninja clones, glue bottle/puddle)
    const activeHazards = this.activeHazardsSet;
    activeHazards.clear();
    for (const h of snap.hazards) {
      activeHazards.add(h.id);
      let hv = this.hazardVisuals.get(h.id);
      if (hv && hv.kind !== h.kind) {
        this.scene.remove(hv.group);
        this.hazardVisuals.delete(h.id);
        hv = undefined;
      }
      if (!hv) {
        if (h.kind === 'clone') {
          const group = new THREE.Group();
          const cloneRig = createCharacterRig(
            h.skinId ?? 'char_2',
            getPlayerIdentityColor(h.cloneSlotIndex ?? 1),
          );
          const shadow = createContactShadowBlob(0.75);
          group.add(shadow, cloneRig.root);
          this.scene.add(group);
          hv = { group, kind: 'clone', cloneRig };
          this.hazardVisuals.set(h.id, hv);
        } else if (h.kind === 'glue_puddle') {
          const group = createGluePuddle3D(h.radius ?? 5.0);
          this.scene.add(group);
          hv = { group, kind: 'glue_puddle' };
          this.hazardVisuals.set(h.id, hv);
        } else {
          const group = createItem3DModel(h.kind, h.skinId ?? 'char_1');
          const decoyRig = (group as THREE.Group & { userData: { decoyRig?: CharacterRig } }).userData
            .decoyRig;
          let fuseRing: THREE.Mesh | undefined;
          if (h.kind === 'dynamite') {
            fuseRing = new THREE.Mesh(
              new THREE.RingGeometry(4.4, 4.75, 28),
              new THREE.MeshBasicMaterial({
                color: 0xef4444,
                transparent: true,
                opacity: 0.45,
                side: THREE.DoubleSide,
                depthWrite: false,
              }),
            );
            fuseRing.rotation.x = -Math.PI / 2;
            fuseRing.position.y = 0.06;
            group.add(fuseRing);
          }
          this.scene.add(group);
          hv = { group, kind: h.kind, decoyRig, fuseRing };
          this.hazardVisuals.set(h.id, hv);
        }
      }
      hv.group.position.set(h.x, h.y, h.z);
      if (h.kind === 'dynamite') {
        const pulse = Math.sin(this.elapsed * (h.timer < 1 ? 26 : 10));
        hv.group.scale.setScalar(1 + pulse * 0.08);
        if (hv.fuseRing) {
          const mat = hv.fuseRing.material as THREE.MeshBasicMaterial;
          mat.opacity = 0.35 + Math.abs(pulse) * 0.35;
        }
      } else if (h.kind === 'glue_bottle') {
        hv.group.rotation.x += dt * 9;
        hv.group.rotation.z += dt * 7;
      } else if (h.kind === 'glue_puddle') {
        const s = 1 + Math.sin(this.elapsed * 4 + h.x) * 0.03;
        hv.group.scale.set(s, 1, s);
      } else if (h.kind === 'decoy' && hv.decoyRig) {
        hv.decoyRig.root.rotation.y = Math.atan2(-h.vx, -h.vz) + Math.PI;
        updateCharacterRigAnimation(hv.decoyRig, 'sprint', dt, Math.hypot(h.vx, h.vz));
      } else if (h.kind === 'clone' && hv.cloneRig) {
        hv.cloneRig.root.rotation.y = Math.atan2(-h.vx, -h.vz) + Math.PI;
        hv.cloneRig.lod.update(this.camera);
        updateCharacterRigAnimation(hv.cloneRig, 'sprint', dt, Math.hypot(h.vx, h.vz));
      } else if (h.kind === 'smoke') {
        hv.group.visible = true;
        const maxDur = ABILITY_CONFIG.ninjaSmokeDurationSec;
        const age = Math.max(0, maxDur - h.timer);
        const appearDur = 0.45;
        const appearU = Math.min(1, age / appearDur);
        const easeOut = 1 - Math.pow(1 - appearU, 3);
        const fadeU = h.timer < 0.75 ? Math.max(0, h.timer / 0.75) : 1;

        const scaleXZ =
          appearU < 1
            ? 0.18 + easeOut * 0.88 + Math.sin(appearU * Math.PI) * 0.08
            : fadeU < 1
              ? 1.0 + (1 - fadeU) * 0.12
              : 1.0 + Math.sin(this.elapsed * 2.2 + h.x) * 0.03;
        const scaleY =
          appearU < 1
            ? 0.25 + easeOut * 0.78
            : 1.0 + Math.cos(this.elapsed * 2.6 + h.z) * 0.04;
        hv.group.scale.set(scaleXZ, scaleY, scaleXZ);
        if (fadeU < 1) {
          hv.group.position.y = h.y + (1 - fadeU) * 0.75;
        }

        const swirlRate = appearU < 1 ? 3.8 : 0.65;
        const outer = hv.group.getObjectByName('smokeSphere') as THREE.Mesh | undefined;
        const inner = hv.group.getObjectByName('smokeInner') as THREE.Mesh | undefined;
        const interior = hv.group.getObjectByName('smokeInterior') as THREE.Mesh | undefined;
        const puffs = hv.group.getObjectByName('smokePuffs') as THREE.Group | undefined;
        const floor = hv.group.getObjectByName('smokeFloor') as THREE.Mesh | undefined;
        const alphaMult = appearU < 1 ? 0.35 + easeOut * 0.65 : fadeU;

        if (outer) {
          outer.rotation.y += dt * swirlRate;
          (outer.material as THREE.MeshStandardMaterial).opacity = 0.88 * alphaMult;
        }
        if (inner) {
          inner.rotation.y -= dt * (swirlRate * 1.45);
          inner.rotation.x = Math.sin(this.elapsed * 1.4) * 0.16;
          (inner.material as THREE.MeshStandardMaterial).opacity = 0.90 * alphaMult;
        }
        if (interior) {
          (interior.material as THREE.MeshStandardMaterial).opacity = 0.80 * alphaMult;
        }
        if (puffs) {
          puffs.rotation.y += dt * (swirlRate * 1.2);
          puffs.children.forEach((child, idx) => {
            const puffMesh = child as THREE.Mesh;
            const pulse = 0.88 + Math.sin(this.elapsed * 3.2 + idx * 1.15) * 0.16;
            puffMesh.scale.setScalar(pulse);
            puffMesh.rotation.y += dt * 0.8;
            if (idx === 0 && puffMesh.material) {
              (puffMesh.material as THREE.MeshStandardMaterial).opacity = 0.72 * alphaMult;
            }
          });
        }
        if (floor) {
          floor.rotation.z += dt * 0.4;
          (floor.material as THREE.MeshBasicMaterial).opacity = 0.84 * alphaMult;
        }
      }
    }
    for (const [id, hv] of this.hazardVisuals.entries()) {
      if (!activeHazards.has(id)) {
        this.scene.remove(hv.group);
        this.hazardVisuals.delete(id);
      }
    }

    // 4b. Sync Brine Zones (Giant Jar Mech puddle) with shared materials & proper disposal
    const activeBrine = this.activeBrineSet;
    activeBrine.clear();
    for (const bz of snap.brineZones ?? []) {
      activeBrine.add(bz.id);
      let bv = this.brineVisuals.get(bz.id);
      if (!bv) {
        const group = new THREE.Group();
        const puddleGeo = new THREE.CircleGeometry(bz.radius, 24);
        const puddle = new THREE.Mesh(puddleGeo, this.brinePuddleMat);
        puddle.rotation.x = -Math.PI / 2;
        puddle.position.y = 0.05;
        const rimGeo = new THREE.RingGeometry(Math.max(0.2, bz.radius - 0.35), bz.radius, 24);
        const rim = new THREE.Mesh(rimGeo, this.brineRimMat);
        rim.rotation.x = -Math.PI / 2;
        rim.position.y = 0.06;
        group.add(puddle, rim);

        const bubbles: THREE.Mesh[] = [];
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          const r = (0.25 + (i % 3) * 0.25) * bz.radius;
          const bm = new THREE.Mesh(this.brineBubbleGeo, this.brineBubbleMat);
          bm.position.set(Math.cos(ang) * r, 0.2, Math.sin(ang) * r);
          group.add(bm);
          bubbles.push(bm);
        }
        group.position.set(bz.x, 0, bz.z);
        this.scene.add(group);
        bv = { group, bubbles, puddleGeo, rimGeo };
        this.brineVisuals.set(bz.id, bv);
      }
      for (let idx = 0; idx < bv.bubbles.length; idx++) {
        const bm = bv.bubbles[idx];
        const phase = (this.elapsed * 2.2 + idx * 0.37) % 1;
        bm.position.y = 0.12 + phase * 0.9;
        bm.scale.setScalar(0.65 + Math.sin(phase * Math.PI) * 0.65);
      }
    }
    for (const [id, bv] of this.brineVisuals.entries()) {
      if (!activeBrine.has(id)) {
        this.scene.remove(bv.group);
        bv.puddleGeo.dispose();
        bv.rimGeo.dispose();
        this.brineVisuals.delete(id);
      }
    }

    // 4c. Sync 24 Falling/Landed Traffic Cones via 3 InstancedMeshes (Grand Cone-Jurer ultimate)
    if (this.coneBaseMesh && this.coneBodyMesh && this.coneStripeMesh) {
      const cones = snap.coneObstacles ?? [];
      let visibleCount = 0;
      const maxCones = this.coneBaseMesh.instanceMatrix.count;
      for (let i = 0; i < cones.length && visibleCount < maxCones; i++) {
        const cone = cones[i];
        if (cone.spawnDelay > 0) continue;
        this.fxDummy.rotation.set(0, 0, 0);
        this.fxDummy.scale.setScalar(1);
        this.fxDummy.position.set(cone.x, cone.y + 0.06, cone.z);
        this.fxDummy.updateMatrix();
        this.coneBaseMesh.setMatrixAt(visibleCount, this.fxDummy.matrix);
        this.fxDummy.position.set(cone.x, cone.y + 0.78, cone.z);
        this.fxDummy.updateMatrix();
        this.coneBodyMesh.setMatrixAt(visibleCount, this.fxDummy.matrix);
        this.fxDummy.position.set(cone.x, cone.y + 0.76, cone.z);
        this.fxDummy.updateMatrix();
        this.coneStripeMesh.setMatrixAt(visibleCount, this.fxDummy.matrix);
        visibleCount += 1;
      }
      this.coneBaseMesh.count = visibleCount;
      this.coneBodyMesh.count = visibleCount;
      this.coneStripeMesh.count = visibleCount;
      const showCones = visibleCount > 0;
      this.coneBaseMesh.visible = showCones;
      this.coneBodyMesh.visible = showCones;
      this.coneStripeMesh.visible = showCones;
      if (showCones) {
        this.coneBaseMesh.instanceMatrix.needsUpdate = true;
        this.coneBodyMesh.instanceMatrix.needsUpdate = true;
        this.coneStripeMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 4d. Sync 3D Ground Telegraph Rings during 0.6s Ultimate Windup
    const activeTelegraphs = this.activeTelegraphsSet;
    activeTelegraphs.clear();
    for (const tg of snap.activeTelegraphs ?? []) {
      activeTelegraphs.add(tg.id);
      let group = this.telegraphVisuals.get(tg.id);
      if (!group) {
        const owner = snap.players[tg.ownerId];
        const col = getPlayerIdentityColor(owner?.slotIndex ?? 0);
        group = createGroundTelegraph3D(tg.radius, col, tg.coneHalfAngleRad);
        this.scene.add(group);
        this.telegraphVisuals.set(tg.id, group);
        SOUND.play('ultWindup');
      }
      group.position.set(tg.x, tg.y, tg.z);
      group.rotation.y = tg.yaw;
      const fill = group.getObjectByName('innerFill');
      if (fill) {
        const u = Math.max(0.05, Math.min(1, 1 - tg.timer / Math.max(0.05, tg.maxTimer)));
        fill.scale.setScalar(u);
      }
    }
    for (const [id, tg] of this.telegraphVisuals.entries()) {
      if (!activeTelegraphs.has(id)) {
        this.scene.remove(tg);
        this.telegraphVisuals.delete(id);
      }
    }

    // 4e. Sync Instant 3D Ultimate Effects (whirlwind, shockwave, duck cone ray, abduction ring)
    const activeEffects = this.activeEffectsSet;
    activeEffects.clear();
    for (const ef of snap.activeUltEffects ?? []) {
      activeEffects.add(ef.id);
      let ev = this.ultEffectVisuals.get(ef.id);
      if (!ev) {
        const owner = snap.players[ef.ownerId];
        const col = getPlayerIdentityColor(owner?.slotIndex ?? 0);
        const group = createInstantUltEffect3D(ef.kind, ef.radius, col);
        this.scene.add(group);
        ev = { group, kind: ef.kind, maxTimer: ef.maxTimer };
        this.ultEffectVisuals.set(ef.id, ev);
        SOUND.play('ultActivate');
      }
      ev.group.position.set(ef.x, ef.y, ef.z);
      if (ev.kind === 'whirlwind') {
        ev.group.rotation.y += dt * 14;
      } else if (ev.kind === 'can_nonball' || ev.kind === 'mega_flex') {
        const u = Math.max(0.15, Math.min(1.15, 1.15 - (ef.timer / Math.max(0.1, ev.maxTimer)) * 0.85));
        ev.group.scale.set(u, 1, u);
      } else if (ev.kind === 'duck_ray') {
        ev.group.rotation.y = ef.yaw;
      } else if (ev.kind === 'abduction') {
        ev.group.rotation.y += dt * 3;
      }
    }
    for (const [id, ev] of this.ultEffectVisuals.entries()) {
      if (!activeEffects.has(id)) {
        this.scene.remove(ev.group);
        this.ultEffectVisuals.delete(id);
      }
    }

    // 4f. Sync Wizard Cone Pop Traps
    const activeConeTraps = this.activeConeTrapsSet;
    activeConeTraps.clear();
    for (const trap of snap.coneTraps ?? []) {
      activeConeTraps.add(trap.id);
      let ctg = this.coneTrapVisuals.get(trap.id);
      if (!ctg) {
        ctg = createConeTrap3D();
        this.scene.add(ctg);
        this.coneTrapVisuals.set(trap.id, ctg);
      }
      ctg.position.set(trap.x, trap.y, trap.z);
      const pulseRing = ctg.getObjectByName('pulseRing');
      if (pulseRing) {
        const pScale = 1 + Math.sin(this.elapsed * 7 + trap.x) * 0.16;
        pulseRing.scale.setScalar(pScale);
      }
    }
    for (const [id, ctg] of this.coneTrapVisuals.entries()) {
      if (!activeConeTraps.has(id)) {
        this.scene.remove(ctg);
        this.coneTrapVisuals.delete(id);
      }
    }

    // 4g. Sync Active Character Ability 3D Effects
    const activeAbEffects = this.activeAbEffectsSet;
    activeAbEffects.clear();
    for (const ae of snap.activeAbilityEffects ?? []) {
      activeAbEffects.add(ae.id);
      let aev = this.abilityEffectVisuals.get(ae.id);
      if (!aev) {
        const owner = snap.players[ae.ownerId];
        const col = getPlayerIdentityColor(owner?.slotIndex ?? 0);
        const group = createAbilityEffect3D(ae.kind, col);
        this.scene.add(group);
        aev = { group, kind: ae.kind, maxTimer: ae.maxTimer };
        this.abilityEffectVisuals.set(ae.id, aev);
      }
      if (ae.kind === 'tongue_snatch') {
        const owner = snap.players[ae.ownerId];
        const sx = owner ? (owner.id === this.myId && this.localPredictedPos ? this.localPredictedPos.x : owner.x) : ae.x;
        const sy = (owner ? (owner.id === this.myId && this.localPredictedPos ? this.localPredictedPos.y : owner.y) : ae.y) + 1.05;
        const sz = owner ? (owner.id === this.myId && this.localPredictedPos ? this.localPredictedPos.z : owner.z) : ae.z;
        const tx = ae.targetX ?? ae.x;
        const ty = (ae.targetY ?? ae.y) + 0.8;
        const tz = ae.targetZ ?? ae.z;
        const len = Math.max(0.4, Math.hypot(tx - sx, ty - sy, tz - sz));
        aev.group.position.set(sx, sy, sz);
        aev.group.lookAt(tx, ty, tz);
        aev.group.scale.set(1, 1, len);
      } else if (ae.kind === 'item_copier') {
        const u = Math.max(0.15, 1 - ae.timer / Math.max(0.1, aev.maxTimer));
        aev.group.position.set(ae.x, ae.y, ae.z);
        aev.group.scale.setScalar(1 + u * 1.4);
        aev.group.rotation.y += dt * 4.5;
      } else if (ae.kind === 'flex_guard') {
        const owner = snap.players[ae.ownerId];
        const ox = owner ? (owner.id === this.myId && this.localPredictedPos ? this.localPredictedPos.x : owner.x) : ae.x;
        const oy = owner ? (owner.id === this.myId && this.localPredictedPos ? this.localPredictedPos.y : owner.y) : ae.y;
        const oz = owner ? (owner.id === this.myId && this.localPredictedPos ? this.localPredictedPos.z : owner.z) : ae.z;
        const u = Math.max(0, Math.min(1, 1 - ae.timer / Math.max(0.1, aev.maxTimer)));
        const blastR = Math.max(1.5, ae.radius ?? ABILITY_CONFIG.sonicQuackRadius);
        const curR = 1.2 + Math.sin(Math.min(1, u * 1.45) * (Math.PI / 2)) * (blastR - 1.2);
        aev.group.position.set(ox, oy, oz);
        aev.group.scale.set(curR, 1, curR);
      } else if (ae.kind === 'rattle_bash') {
        const owner = snap.players[ae.ownerId];
        const ox = owner ? (owner.id === this.myId && this.localPredictedPos ? this.localPredictedPos.x : owner.x) : ae.x;
        const oy = owner ? (owner.id === this.myId && this.localPredictedPos ? this.localPredictedPos.y : owner.y) : ae.y;
        const oz = owner ? (owner.id === this.myId && this.localPredictedPos ? this.localPredictedPos.z : owner.z) : ae.z;
        aev.group.position.set(ox, oy, oz);
        aev.group.rotation.y = owner?.yaw ?? ae.yaw;
      } else {
        aev.group.position.set(ae.x, ae.y, ae.z);
        const u = Math.max(0.2, 1 - ae.timer / Math.max(0.1, aev.maxTimer));
        aev.group.scale.setScalar(1 + u * 0.9);
      }
    }
    for (const [id, aev] of this.abilityEffectVisuals.entries()) {
      if (!activeAbEffects.has(id)) {
        this.scene.remove(aev.group);
        this.abilityEffectVisuals.delete(id);
      }
    }

    // 4g2. Sync Active Tool Use 3D Effects (bat, crowbar, blowtorch, emp, etc.)
    const activeItemEffects = this.activeItemEffectsSet;
    activeItemEffects.clear();
    for (const ie of snap.activeItemEffects ?? []) {
      activeItemEffects.add(ie.id);
      let iev = this.itemEffectVisuals.get(ie.id);
      if (!iev) {
        const group = createItemUseEffect3D(ie.kind, ie.radius);
        this.scene.add(group);
        iev = { group, kind: ie.kind, maxTimer: ie.maxTimer };
        this.itemEffectVisuals.set(ie.id, iev);
      }
      const owner = snap.players[ie.ownerId];
      const ox = owner
        ? owner.id === this.myId && this.localPredictedPos
          ? this.localPredictedPos.x
          : owner.x
        : ie.x;
      const oy = owner
        ? owner.id === this.myId && this.localPredictedPos
          ? this.localPredictedPos.y
          : owner.y
        : ie.y;
      const oz = owner
        ? owner.id === this.myId && this.localPredictedPos
          ? this.localPredictedPos.z
          : owner.z
        : ie.z;
      const u = Math.max(0, Math.min(1, 1 - ie.timer / Math.max(0.05, iev.maxTimer)));
      iev.group.position.set(ox, oy, oz);
      if (ie.kind === 'bat_swing' || ie.kind === 'crowbar_pry') {
        iev.group.rotation.y = ie.yaw + (u - 0.5) * 1.4;
        iev.group.scale.setScalar(0.85 + Math.sin(u * Math.PI) * 0.3);
      } else if (ie.kind === 'blowtorch_flame') {
        iev.group.rotation.y = owner?.yaw ?? ie.yaw;
        iev.group.scale.set(
          1 + Math.sin(u * Math.PI) * 0.25,
          1 + Math.sin(u * Math.PI) * 0.25,
          0.4 + Math.sin(u * Math.PI) * 0.8,
        );
      } else if (ie.kind === 'emp_pulse') {
        const s = 0.25 + u * 0.9;
        iev.group.scale.set(s, 1, s);
      } else {
        const s = 0.6 + u * 2.2;
        iev.group.scale.set(s, 1, s);
      }
    }
    for (const [id, iev] of this.itemEffectVisuals.entries()) {
      if (!activeItemEffects.has(id)) {
        this.scene.remove(iev.group);
        this.itemEffectVisuals.delete(id);
      }
    }

    // 4h. Sync Homing Pickles (char_4 ultimate)
    const activePickles = this.activePicklesSet;
    activePickles.clear();
    for (const hp of snap.homingPickles ?? []) {
      activePickles.add(hp.id);
      let pv = this.homingPickleVisuals.get(hp.id);
      if (!pv) {
        pv = createHomingPickle3D();
        this.scene.add(pv);
        this.homingPickleVisuals.set(hp.id, pv);
      }
      pv.position.set(hp.x, hp.y, hp.z);
      pv.lookAt(hp.x + hp.vx, hp.y + hp.vy, hp.z + hp.vz);
      pv.rotateZ(this.elapsed * 12);
    }
    for (const [id, pv] of this.homingPickleVisuals.entries()) {
      if (!activePickles.has(id)) {
        this.scene.remove(pv);
        this.homingPickleVisuals.delete(id);
      }
    }

    // 5. Step real cannon-es ragdoll world & sync 3D Players + Debuffs
    for (const p of Object.values(snap.players)) {
      if (!p.connected) continue;
      const isRagdolling = p.ragdollTimer > 0 || p.slipTimer > 0;
      if (isRagdolling) {
        if (!this.ragdollWorld.isRagdollActive(p.id)) {
          this.ragdollWorld.activateRagdoll(
            p.id,
            p.x,
            p.y,
            p.z,
            p.ragdollVx || p.vx,
            p.ragdollVy || p.vy,
            p.ragdollVz || p.vz,
            p.yaw,
            p.ragdollReason ?? (p.slipTimer > 0 ? 'banana' : 'punch'),
          );
        } else {
          this.ragdollWorld.syncFromHostRoot(p.id, p.x, p.y, p.z, p.vx, p.vy, p.vz);
        }
      } else if (this.ragdollWorld.isRagdollActive(p.id)) {
        const face = this.ragdollWorld.getRagdollFaceOrientation(p.id);
        const pv = this.playerVisuals.get(p.id);
        if (pv) pv.lastRagdollFace = face;
        this.ragdollWorld.deactivateRagdoll(p.id);
      }
    }
    this.ragdollWorld.step(dt);

    const alpha = 1 - Math.exp(-15 * dt);

    for (const [pid, pv] of this.playerVisuals.entries()) {
      if (!snap.players[pid]) {
        this.ragdollWorld.deactivateRagdoll(pid);
        this.scene.remove(pv.group);
        this.playerVisuals.delete(pid);
      }
    }

    for (const p of Object.values(snap.players)) {
      if (p.id === this.myId || !p.connected) {
        const existing = this.playerVisuals.get(p.id);
        if (existing) existing.group.visible = false;
        continue;
      }

      let pv = this.playerVisuals.get(p.id);
      if (pv && pv.skinId !== p.skinId) {
        this.ragdollWorld.deactivateRagdoll(p.id);
        this.scene.remove(pv.group);
        this.playerVisuals.delete(p.id);
        pv = undefined;
      }
      if (!pv) {
        pv = this.createPlayerVisual(p);
        this.playerVisuals.set(p.id, pv);
      }
      pv.group.visible = true;
      const snapDist = Math.hypot(p.x - pv.interpX, p.z - pv.interpZ);
      if (snapDist > 4.0) {
        pv.interpX = p.x;
        pv.interpY = p.y;
        pv.interpZ = p.z;
      } else {
        pv.interpX += (p.x - pv.interpX) * alpha;
        pv.interpY += (p.y - pv.interpY) * alpha;
        pv.interpZ += (p.z - pv.interpZ) * alpha;
      }
      pv.interpYaw = lerpAngle(pv.interpYaw, p.yaw, alpha);
      pv.group.position.set(pv.interpX, pv.interpY, pv.interpZ);

      const isStealingMine = p.carryingLoot?.ownerId === this.myId;
      const distToCam = Math.hypot(pv.interpX - camPos.x, pv.interpZ - camPos.z);
      const speed = Math.hypot(p.vx, p.vz);
      const hiddenInSmoke = isPlayerHiddenInSmoke(p, snap);
      const camInsideSameSmoke =
        hiddenInSmoke &&
        snap.hazards.some(
          (h) =>
            h.kind === 'smoke' &&
            Math.hypot(p.x - h.x, p.z - h.z) <= ABILITY_CONFIG.ninjaSmokeRadius &&
            Math.hypot(camPos.x - h.x, camPos.z - h.z) <= ABILITY_CONFIG.ninjaSmokeRadius,
        );
      const concealedBySmoke = hiddenInSmoke && !camInsideSameSmoke && !isStealingMine;

      const isHiddenInvisible = (p.invisibleTimer ?? 0) > 0 && !isStealingMine;
      const showInvisibleShimmer =
        isHiddenInvisible && distToCam <= ABILITY_CONFIG.shadowDashShimmerDist && speed > 1.2 && !concealedBySmoke;
      const completelyHidden = concealedBySmoke || (isHiddenInvisible && !showInvisibleShimmer);

      const isDuckActive = (p.duckStateTimer ?? 0) > 0;
      const isDuckFading = !isDuckActive && (p.duckFadeTimer ?? 0) > 0;
      const showDuckModel = isDuckActive || isDuckFading;

      // Duck swap vs normal/ragdoll rig
      pv.duckMesh.visible = showDuckModel && !completelyHidden;
      pv.rig.lod.visible = !isDuckActive && !completelyHidden;
      if (pv.duckMesh.visible) {
        pv.duckMesh.position.y = Math.abs(Math.sin(this.elapsed * 12)) * 0.22;
        pv.duckMesh.rotation.y = pv.interpYaw + Math.PI + Math.sin(this.elapsed * 16) * 0.25;
        const fadeScale = isDuckFading
          ? Math.max(0.1, (p.duckFadeTimer ?? 0) / ABILITY_CONFIG.duckRayFadeBackSec)
          : 1.0;
        pv.duckMesh.scale.setScalar(fadeScale);
      }

      setCharacterSpaceBoots(pv.rig, p.spaceBootsTimer ?? 0, this.elapsed);

      const ragdollState = this.ragdollWorld.getRagdollWorldState(p.id);
      if (ragdollState && !isDuckActive) {
        pv.wasRagdollActive = true;
        pv.wasGettingUp = false;
        pv.lastRagdollFace = this.ragdollWorld.getRagdollFaceOrientation(p.id);
        pv.rig.root.rotation.set(0, 0, 0);
        const j = pv.rig.joints;
        j.hips.position.set(
          ragdollState.torsoPos.x - pv.interpX,
          Math.max(0.28, ragdollState.torsoPos.y - pv.interpY),
          ragdollState.torsoPos.z - pv.interpZ,
        );
        j.hips.quaternion.copy(ragdollState.torsoQuat);
        const invTorso = this.tmpQuatA.copy(ragdollState.torsoQuat).invert();
        j.torso.quaternion.identity();
        j.head.quaternion.copy(invTorso).multiply(ragdollState.headQuat);
        j.armL.quaternion.copy(invTorso).multiply(ragdollState.armLQuat);
        j.armR.quaternion.copy(invTorso).multiply(ragdollState.armRQuat);
        j.legL.quaternion.copy(invTorso).multiply(ragdollState.legLQuat);
        j.legR.quaternion.copy(invTorso).multiply(ragdollState.legRQuat);
      } else {
        if (pv.wasRagdollActive) {
          pv.wasRagdollActive = false;
          const j = pv.rig.joints;
          j.hips.position.x = 0;
          j.hips.position.z = 0;
          j.hips.rotation.setFromQuaternion(j.hips.quaternion, 'XYZ');
          j.head.rotation.setFromQuaternion(j.head.quaternion, 'XYZ');
          j.armL.rotation.setFromQuaternion(j.armL.quaternion, 'XYZ');
          j.armR.rotation.setFromQuaternion(j.armR.quaternion, 'XYZ');
          j.legL.rotation.setFromQuaternion(j.legL.quaternion, 'XYZ');
          j.legR.rotation.setFromQuaternion(j.legR.quaternion, 'XYZ');
        }
        const isGettingUp = (p.ragdollGetUpTimer ?? 0) > 0;
        if (isGettingUp && !pv.wasGettingUp) {
          for (let d = 0; d < 6; d++) {
            const ang = (d / 6) * Math.PI * 2;
            this.spawnParticle3D(
              pv.interpX + Math.cos(ang) * 0.45,
              pv.interpY + 0.14,
              pv.interpZ + Math.sin(ang) * 0.45,
              Math.cos(ang) * 1.8,
              0.7,
              Math.sin(ang) * 1.8,
              0.9,
              0.35,
              0xf1f5f9,
              1.0,
            );
          }
        }
        pv.wasGettingUp = isGettingUp;

        pv.rig.root.rotation.y = pv.interpYaw + Math.PI;
        pv.rig.lod.update(this.camera);

        // Skip animation updates for off-screen remote players; throttle far players (>40m)
        const camDist = Math.hypot(
          pv.interpX - this.camera.position.x,
          pv.interpZ - this.camera.position.z,
        );
        this.frustumSphere.center.set(pv.interpX, pv.interpY + 1.0, pv.interpZ);
        const onScreen = camDist <= 4.0 || this.frustum.intersectsSphere(this.frustumSphere);
        const shouldAnimate =
          onScreen && (camDist <= 40.0 || (this.frameCounter + p.slotIndex) % 3 === 0);

        if (shouldAnimate) {
          const prevGetUp = p.getUpVariant;
          if (!prevGetUp) p.getUpVariant = pv.lastRagdollFace;
          const animState = resolvePlayer3DAnimState(p);
          if (!prevGetUp) p.getUpVariant = undefined;
          updateCharacterRigAnimation(pv.rig, animState, camDist > 40 ? dt * 3 : dt, speed, {
            hitFlash: p.hitFlashTimer > 0,
            glued: p.slowTimer > 0 || (p.dazedTimer ?? 0) > 0,
          });
        }
      }

      setCharacterRigOpacity(
        pv.rig,
        showInvisibleShimmer ? 0.14 : hiddenInSmoke && camInsideSameSmoke ? 0.72 : 1.0,
      );

      // Identity outline / Target Lock / Owner-only Thief through-wall outline
      const identityColor = getPlayerIdentityColor(p.slotIndex);
      const isLocked = this.lockedTargetId === p.id;
      if (isStealingMine) {
        setCharacterOutlineMode(pv.rig, {
          colorHex: 0xef4444,
          thickness: 0.088 + Math.sin(this.elapsed * 12) * 0.016,
          throughWalls: true,
        });
      } else if (isLocked && !isHiddenInvisible) {
        setCharacterOutlineMode(pv.rig, {
          colorHex: identityColor,
          thickness: 0.072 + Math.sin(this.elapsed * 10) * 0.014,
          throughWalls: false,
        });
      } else {
        setCharacterOutlineMode(pv.rig, {
          colorHex: identityColor,
          thickness: 0.048,
          throughWalls: false,
        });
      }

      pv.shadow.visible = !completelyHidden;
      pv.identityRing.visible = (!hiddenInSmoke && !isHiddenInvisible) || isStealingMine;
      const ringMat = pv.identityRing.material as THREE.MeshBasicMaterial;
      ringMat.color.set(isStealingMine ? '#ef4444' : identityColor);
      pv.identityRing.scale.setScalar(isLocked || isStealingMine ? 1.15 : 1.0);

      pv.tractorBeamMesh.visible = (p.abductedTimer ?? 0) > 0;
      if (pv.tractorBeamMesh.visible) {
        pv.tractorBeamMesh.rotation.y += dt * 3.4;
      }

      pv.dustCooldown = Math.max(0, pv.dustCooldown - dt);
      if ((p.sliding || (p.sprinting && p.grounded)) && !isHiddenInvisible && pv.dustCooldown <= 0) {
        pv.dustCooldown = p.sliding ? 0.06 : 0.14;
        this.spawnParticle3D(
          pv.interpX + (Math.random() - 0.5) * 0.35,
          pv.interpY + 0.12,
          pv.interpZ + (Math.random() - 0.5) * 0.35,
          (Math.random() - 0.5) * 0.9,
          0.6,
          (Math.random() - 0.5) * 0.9,
          p.sliding ? 1.15 : 0.78,
          0.32,
          0xf1f5f9,
          0.5,
        );
      }

      pv.shieldMesh.visible = p.shieldTimer > 0 && !completelyHidden;
      if (pv.shieldMesh.visible) {
        pv.shieldMesh.rotation.y += dt * 1.8;
      }

      const lootKey = p.carryingLoot ? p.carryingLoot.trophyId : null;
      if (lootKey !== pv.lootTrophyKey) {
        pv.lootMarkerPivot.clear();
        pv.lootTrophyKey = lootKey;
        if (p.carryingLoot) {
          pv.lootMarkerPivot.add(createLootCarrierMarker3D(p.carryingLoot.trophyId));
        }
      }
      pv.lootMarkerPivot.visible = Boolean(
        lootKey && ((!hiddenInSmoke && !isHiddenInvisible) || isStealingMine),
      );
      if (pv.lootMarkerPivot.visible) {
        pv.lootMarkerPivot.rotation.y = this.elapsed * 2.8;
        pv.lootMarkerPivot.position.y = 2.48 + Math.sin(this.elapsed * 5.2) * 0.14;
      }

      // 3rd-person held 3D tool attached to right hand
      const heldKey = p.heldItem ? `${p.heldItem}:${p.skinId}` : null;
      if (heldKey !== pv.heldItemKey) {
        if (pv.heldItemGroup) {
          pv.rig.joints.handR.remove(pv.heldItemGroup);
          pv.heldItemGroup = null;
        }
        pv.heldItemKey = heldKey;
        if (p.heldItem) {
          const itemMesh = createItem3DModel(p.heldItem, p.skinId);
          itemMesh.scale.setScalar(0.75);
          itemMesh.position.set(0, -0.05, 0.08);
          itemMesh.rotation.x = Math.PI * 0.34;
          pv.rig.joints.handR.add(itemMesh);
          pv.heldItemGroup = itemMesh;
        }
      }
      if (pv.heldItemGroup) {
        pv.heldItemGroup.visible = !completelyHidden && !isDuckActive && !p.carryingLoot;
        const torchFlame = pv.heldItemGroup.getObjectByName('torchFlame');
        if (torchFlame) {
          torchFlame.scale.set(1, 0.9 + Math.sin(this.elapsed * 26) * 0.2, 1);
        }
      }
    }
  }

  private createSafeVisual(safe: SafeState): Safe3DModel {
    const isMine = safe.ownerId === this.myId;
    const accent = isMine ? '#22c55e' : ZONE_COLORS[safe.slotIndex % ZONE_COLORS.length];
    const model = createSafe3DModel(
      safe.ownerName,
      isMine,
      safe.trophyId,
      this.safeDoorTex,
      this.safeDamagedTex,
      accent,
    );
    model.root.position.set(safe.x, safe.y, safe.z);
    model.root.rotation.y = Math.atan2(-safe.x, -safe.z);
    model.root.add(createContactShadowBlob(1.45));
    this.scene.add(model.root);

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.5, 26, 12, 1, true), beamMat);
    beam.position.set(safe.x, safe.y + 13.0, safe.z);
    beam.visible = false;
    this.scene.add(beam);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(4.2, 4.9, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(safe.x, safe.y + 0.08, safe.z);
    ring.visible = false;
    this.scene.add(ring);

    this.safeClutchBeacons.set(safe.ownerId, { beam, ring, beamMat, ringMat });

    const glowGroup = new THREE.Group();
    glowGroup.position.set(safe.x, safe.y, safe.z);
    const coreGeo = new THREE.BoxGeometry(2.35, 2.5, 2.35);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.24,
      depthTest: false,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.y = 1.25;
    coreMesh.renderOrder = 994;

    const haloGeo = new THREE.BoxGeometry(2.85, 2.95, 2.85);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.34,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.position.y = 1.32;
    haloMesh.renderOrder = 995;

    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x86efac,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      depthWrite: false,
    });
    const edgeMesh = new THREE.LineSegments(new THREE.EdgesGeometry(haloGeo), edgeMat);
    edgeMesh.position.y = 1.32;
    edgeMesh.renderOrder = 996;

    glowGroup.add(coreMesh, haloMesh, edgeMesh);
    glowGroup.visible = isMine;
    this.scene.add(glowGroup);
    this.safeGlowVisuals.set(safe.ownerId, { group: glowGroup, coreMat, haloMat, edgeMat });

    return model;
  }

  private createPlayerVisual(p: PlayerState): PlayerVisual {
    const group = new THREE.Group();
    group.position.set(p.x, p.y, p.z);

    const shadow = createContactShadowBlob(0.75);
    group.add(shadow);

    const identityColor = getPlayerIdentityColor(p.slotIndex);
    const rig = createCharacterRig(p.skinId, identityColor);
    rig.root.rotation.y = p.yaw + Math.PI;
    group.add(rig.root);

    const duckMesh = createDuckVictim3D();
    duckMesh.visible = false;
    group.add(duckMesh);

    const tractorBeamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 1.35, 14, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    tractorBeamMesh.position.y = 6.5;
    tractorBeamMesh.visible = false;
    group.add(tractorBeamMesh);

    const ringGeo = new THREE.RingGeometry(0.62, 0.86, 20);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(identityColor),
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const identityRing = new THREE.Mesh(ringGeo, ringMat);
    identityRing.rotation.x = -Math.PI / 2;
    identityRing.position.y = 0.04;
    group.add(identityRing);

    const shieldMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const shieldMesh = new THREE.Mesh(this.shieldGeo, shieldMat);
    shieldMesh.position.y = 1.05;
    shieldMesh.visible = false;
    group.add(shieldMesh);

    const lootMarkerPivot = new THREE.Group();
    lootMarkerPivot.position.y = 2.5;
    lootMarkerPivot.visible = false;
    group.add(lootMarkerPivot);

    this.scene.add(group);
    return {
      group,
      skinId: p.skinId,
      rig,
      identityRing,
      shadow,
      shieldMesh,
      lootMarkerPivot,
      lootTrophyKey: null,
      heldItemGroup: null,
      heldItemKey: null,
      duckMesh,
      tractorBeamMesh,
      wasRagdollActive: false,
      lastRagdollFace: 'faceUp',
      wasGettingUp: false,
      interpX: p.x,
      interpY: p.y,
      interpZ: p.z,
      interpYaw: p.yaw,
      dustCooldown: 0,
    };
  }

  private updateCameraAndEffects(dt: number): void {
    for (const k of ['3', '2', '1'] as const) {
      this.countdownMeshes[k].visible = false;
    }

    if (this.customView) {
      this.showFpOverlay = false;
      this.currentFov = MOVEMENT_CONFIG.baseFov;
      this.camera.fov = hFovToVFov(MOVEMENT_CONFIG.baseFov, this.camera.aspect);
      this.camera.position.set(this.customView.pos[0], this.customView.pos[1], this.customView.pos[2]);
      this.camera.lookAt(this.customView.lookAt[0], this.customView.lookAt[1], this.customView.lookAt[2]);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.forcedViewpointIndex !== null) {
      const vp = SAVED_CONCEPT_VIEWPOINTS[this.forcedViewpointIndex];
      if (vp) {
        this.showFpOverlay = false;
        this.currentFov = MOVEMENT_CONFIG.baseFov;
        this.camera.fov = hFovToVFov(MOVEMENT_CONFIG.baseFov, this.camera.aspect);
        this.camera.position.set(vp.pos[0], vp.pos[1], vp.pos[2]);
        this.camera.lookAt(vp.lookAt[0], vp.lookAt[1], vp.lookAt[2]);
        this.camera.updateProjectionMatrix();
        return;
      }
    }

    if (this.mode === 'title') {
      this.showFpOverlay = false;
      this.tourAngle += dt * 0.22;
      const r = 25.0;
      this.camera.position.set(
        Math.cos(this.tourAngle) * r,
        10.5 + Math.sin(this.tourAngle * 1.6) * 1.4,
        Math.sin(this.tourAngle) * r,
      );
      this.camera.lookAt(0, 3.2, 0);
      for (const actor of this.titleActors) {
        const danceState = actor.idx % 2 === 0 ? 'victory' : 'idle';
        updateCharacterRigAnimation(actor.rig, danceState, dt, 0);
      }
      return;
    }

    const me = this.snapshot?.players[this.myId];

    // Transition countdown -> playing cue
    if (
      this.prevMatchPhase === 'countdown' &&
      this.snapshot?.matchPhase === 'playing'
    ) {
      SOUND.play('countdownGo');
      this.triggerJuice(0.45, 0);
      this.onPreMatchCue?.({ type: 'go' });
    }
    if (this.snapshot) {
      this.prevMatchPhase = this.snapshot.matchPhase;
    }

    // 9-second Pre-Match Sequence Camera (0..2.5 VS Roster, 2.5..6.0 Safe Flyover, 6.0..9.0 3-2-1)
    if (this.snapshot?.matchPhase === 'countdown') {
      const snap = this.snapshot;
      const syncedNow = Date.now() + this.clockOffsetMs;
      const rawElapsed = (syncedNow - snap.preMatchStartAtMs) / 1000;
      const minByPhase =
        snap.preMatchPhase === 2
          ? PREMATCH_CONFIG.safeFlyoverEndSec
          : snap.preMatchPhase === 1
            ? PREMATCH_CONFIG.vsRosterEndSec
            : 0;
      this.preMatchLocalElapsed = Math.max(
        this.preMatchLocalElapsed,
        minByPhase,
        Math.min(PREMATCH_CONFIG.totalDurationSec, rawElapsed),
      );
      const t = this.preMatchLocalElapsed;

      if (snap.preMatchPhase === 0 || t < PREMATCH_CONFIG.vsRosterEndSec) {
        // Phase 0: Wide Arena sweep behind VS Roster (well above r=34 elevated train)
        this.showFpOverlay = false;
        const u = Math.min(1, t / PREMATCH_CONFIG.vsRosterEndSec);
        const ang = -0.35 + u * 0.55;
        this.camera.position.set(Math.sin(ang) * 38, 15.0 - u * 1.2, Math.cos(ang) * 38);
        this.camera.lookAt(0, 2.4, 0);
        return;
      }

      if (snap.preMatchPhase === 1 || t < PREMATCH_CONFIG.safeFlyoverEndSec) {
        // Phase 1: Smooth Safe Flyover (~0.6s per safe, ending behind local player)
        this.showFpOverlay = false;
        const flyT = Math.max(0, t - PREMATCH_CONFIG.vsRosterEndSec);
        const safes = Object.values(snap.safes).sort((a, b) => a.slotIndex - b.slotIndex);
        if (flyT < 2.9 && safes.length > 0) {
          const slice = 2.9 / safes.length;
          const idx = Math.min(safes.length - 1, Math.floor(flyT / slice));
          const safe = safes[idx];
          const localU = (flyT - idx * slice) / slice;
          if (safe.ownerId !== this.lastFlyoverSafeId) {
            this.lastFlyoverSafeId = safe.ownerId;
            this.onPreMatchCue?.({
              type: 'flyover_safe',
              safeOwnerId: safe.ownerId,
              safeOwnerName: safe.ownerName,
              slotIndex: safe.slotIndex,
            });
          }
          const toCenterX = -safe.x;
          const toCenterZ = -safe.z;
          const len = Math.hypot(toCenterX, toCenterZ) || 1;
          const nx = toCenterX / len;
          const nz = toCenterZ / len;
          const orbitYaw = (localU - 0.5) * 0.35;
          const rx = nx * Math.cos(orbitYaw) - nz * Math.sin(orbitYaw);
          const rz = nx * Math.sin(orbitYaw) + nz * Math.cos(orbitYaw);
          this.camera.position.set(safe.x + rx * 7.5, safe.y + 4.4, safe.z + rz * 7.5);
          this.camera.lookAt(safe.x, safe.y + 1.4, safe.z);
        } else if (me) {
          // Final swoop behind local player in home zone
          const u = Math.min(1, Math.max(0, (flyT - 2.9) / 0.6));
          const fwdX = -Math.sin(me.yaw);
          const fwdZ = -Math.cos(me.yaw);
          const backDist = (1 - u) * 5.2;
          this.camera.position.set(
            me.x - fwdX * backDist,
            THREE.MathUtils.lerp(4.2, me.y + MOVEMENT_CONFIG.eyeHeightStanding, u),
            me.z - fwdZ * backDist,
          );
          this.camera.lookAt(me.x + fwdX * 8, me.y + 1.5, me.z + fwdZ * 8);
        }
        return;
      }

      // Phase 2: 3-2-1 Look-around unlocked with giant extruded halftone numbers in 3D space
      this.showFpOverlay = true;
      const yaw = this.localPredictedPos?.yaw ?? me?.yaw ?? 0;
      const pitch = this.localPredictedPos?.pitch ?? me?.pitch ?? 0;
      const px = me?.x ?? 0;
      const py = me?.y ?? 0;
      const pz = me?.z ?? 0;

      const rem = Math.max(0.01, snap.countdownTimer);
      const digit: '3' | '2' | '1' = rem > 2.0 ? '3' : rem > 1.0 ? '2' : '1';
      if (digit !== this.lastCountdownDigit) {
        this.lastCountdownDigit = digit;
        this.countdownDigitTimer = 0;
        if (digit === '3') {
          SOUND.play('preMatchTick3');
          this.onPreMatchCue?.({ type: 'tick_3' });
          this.triggerJuice(0.24, 0);
          this.currentFov = MOVEMENT_CONFIG.baseFov + 5;
        } else if (digit === '2') {
          SOUND.play('preMatchTick2');
          this.onPreMatchCue?.({ type: 'tick_2' });
          this.triggerJuice(0.38, 0);
          this.currentFov = MOVEMENT_CONFIG.baseFov + 8;
        } else {
          SOUND.play('preMatchTick1');
          this.onPreMatchCue?.({ type: 'tick_1' });
          this.triggerJuice(0.56, 0);
          this.currentFov = MOVEMENT_CONFIG.baseFov + 13;
        }
      }
      this.countdownDigitTimer += dt;

      this.trauma = Math.max(0, this.trauma - dt * 2.2);
      const shake = this.trauma * this.trauma * (this.comfortMode ? 0.3 : 1.0);
      this.camera.position.set(
        px + (Math.random() - 0.5) * 0.25 * shake,
        py + MOVEMENT_CONFIG.eyeHeightStanding + (Math.random() - 0.5) * 0.25 * shake,
        pz,
      );
      this.camera.rotation.set(pitch, yaw, 0, 'YXZ');

      this.currentFov = THREE.MathUtils.lerp(
        this.currentFov,
        MOVEMENT_CONFIG.baseFov,
        1 - Math.exp(-8 * dt),
      );
      this.camera.fov = hFovToVFov(this.currentFov, this.camera.aspect);
      this.camera.updateProjectionMatrix();

      const numMesh = this.countdownMeshes[digit];
      numMesh.visible = true;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const dAge = this.countdownDigitTimer;
      const dropY = digit === '3' ? Math.max(0, (0.28 - dAge) * 7.5) : 0;
      const dist = digit === '1' ? 3.8 - Math.sin(Math.min(1, dAge * 2.2) * Math.PI) * 0.6 : 4.4;
      numMesh.position.set(px + fwdX * dist, py + 2.1 + dropY, pz + fwdZ * dist);
      numMesh.lookAt(this.camera.position);
      if (digit === '2') {
        numMesh.rotateY(Math.max(0, 1 - dAge * 3.2) * Math.PI * 1.4);
      }
      const popScale =
        digit === '1'
          ? 1.15 + Math.sin(dAge * 14) * 0.08
          : 0.95 + Math.max(0, 0.35 - dAge) * 1.1;
      numMesh.scale.setScalar(popScale);

      this.fpOverlay.update(
        {
          skinId: me?.skinId ?? 'char_1',
          grounded: true,
          sliding: false,
          sprinting: false,
          horizSpeed: 0,
          carryingLootTrophyId: null,
          heldItem: null,
          oneShotAction: 'none',
        },
        dt,
        this.elapsed,
      );
      return;
    }

    this.showFpOverlay = true;

    const pos: LocalPredictedPose | undefined =
      this.localPredictedPos ??
      (me
        ? {
            x: me.x,
            y: me.y,
            z: me.z,
            vx: me.vx,
            vz: me.vz,
            yaw: me.yaw,
            pitch: me.pitch,
            grounded: me.grounded,
            sliding: me.sliding,
            sprinting: me.sprinting,
          }
        : undefined);
    if (!pos) return;

    // Real Ragdoll + Banana Slip Camera (Section 1 & 2)
    const isLocalRagdoll = Boolean(me && (me.ragdollTimer > 0 || me.slipTimer > 0));
    const comfortScale = this.comfortMode ? 0.3 : 1.0;

    if (isLocalRagdoll && me) {
      if (!this.localRagdolling) {
        this.localRagdolling = true;
        this.localRagdollReason = me.ragdollReason ?? (me.slipTimer > 0 ? 'banana' : 'punch');
        this.localRagdollElapsed = 0;
        this.localBananaYawTotal =
          (Math.random() < 0.5 ? 1 : -1) * (Math.PI + Math.random() * Math.PI);
        this.localBananaRollTarget = (Math.random() < 0.5 ? 1 : -1) * Math.PI * 3.6;
        this.trauma = Math.min(1, this.trauma + (this.localRagdollReason === 'banana' ? 0.92 : 0.62));
        this.currentFov = this.localRagdollReason === 'banana' ? 112 : 104;
      }
      this.localRagdollElapsed += dt;

      const hasHead = this.ragdollWorld.getHeadCameraTransform(
        this.myId,
        this.localHeadPos,
        this.localHeadQuat,
      );

      this.trauma = Math.max(0, this.trauma - dt * 1.4);
      const shake = this.trauma * this.trauma * comfortScale;
      const sx = (Math.random() - 0.5) * 0.45 * shake;
      const sy = (Math.random() - 0.5) * 0.45 * shake;

      if (this.localRagdollReason === 'banana') {
        const u = Math.min(1, this.localRagdollElapsed / 0.9);
        const easeOut = 1 - Math.pow(1 - u, 3);
        const roll = this.localBananaRollTarget * easeOut * comfortScale;
        const yawSpin = this.localBananaYawTotal * easeOut * comfortScale;
        const pitchWhip = Math.sin(Math.min(1, this.localRagdollElapsed / 0.85) * Math.PI * 1.5) * 0.72 * comfortScale;

        // Drop to 0.3u above floor during the slide
        const floorDropY = me.y + RAGDOLL_CONFIG.bananaCameraDropHeight;
        const camX = hasHead ? THREE.MathUtils.lerp(me.x, this.localHeadPos.x, 0.55) : me.x;
        const camZ = hasHead ? THREE.MathUtils.lerp(me.z, this.localHeadPos.z, 0.55) : me.z;
        const camY = Math.max(floorDropY, hasHead ? Math.min(floorDropY + 0.35, this.localHeadPos.y) : floorDropY);

        this.camera.position.set(camX + sx, camY + sy, camZ);
        this.tmpEuler.set(pos.pitch + pitchWhip, pos.yaw + yawSpin, roll, 'YXZ');
        this.tmpQuatA.setFromEuler(this.tmpEuler);
        if (hasHead) {
          this.tmpQuatB.copy(this.localHeadQuat);
          this.tmpQuatA.slerp(this.tmpQuatB, 0.25 * comfortScale);
        }
        this.camera.quaternion.copy(this.tmpQuatA);
      } else {
        // Punch / Ultimate ragdoll camera attached to ragdoll head
        const camX = hasHead ? this.localHeadPos.x : me.x;
        const camY = hasHead ? Math.max(me.y + 0.35, this.localHeadPos.y) : me.y + 1.1;
        const camZ = hasHead ? this.localHeadPos.z : me.z;
        this.camera.position.set(camX + sx, camY + sy, camZ);

        this.tmpEuler.set(pos.pitch, pos.yaw, Math.sin(this.localRagdollElapsed * 10) * 0.4 * comfortScale, 'YXZ');
        this.tmpQuatA.setFromEuler(this.tmpEuler);
        if (hasHead) {
          this.tmpQuatA.slerp(this.localHeadQuat, 0.55 * comfortScale);
        }
        this.camera.quaternion.copy(this.tmpQuatA);
      }

      this.currentFov = THREE.MathUtils.lerp(
        this.currentFov,
        MOVEMENT_CONFIG.sprintSlideFov,
        1 - Math.exp(-3.5 * dt),
      );
      this.camera.fov = hFovToVFov(this.currentFov, this.camera.aspect);
      this.camera.updateProjectionMatrix();
      this.smoothedPlayerY = pos.y;
      return;
    } else if (this.localRagdolling) {
      this.localRagdolling = false;
      this.localGetUpCamStartY = Math.max(
        0.28,
        Math.min(1.4, this.camera.position.y - pos.y),
      );
      this.currentEyeHeight = this.localGetUpCamStartY;
      if (this.localRagdollReason === 'banana') {
        this.dizzySwayTimer =
          RAGDOLL_CONFIG.bananaDizzyDuration + RAGDOLL_CONFIG.bananaEaseBackDuration;
      }
    }

    let dizzyRollOffset = 0;
    let dizzyPitchOffset = 0;
    if (this.dizzySwayTimer > 0) {
      this.dizzySwayTimer = Math.max(0, this.dizzySwayTimer - dt);
      if (this.dizzySwayTimer > RAGDOLL_CONFIG.bananaEaseBackDuration) {
        const u =
          (this.dizzySwayTimer - RAGDOLL_CONFIG.bananaEaseBackDuration) /
          RAGDOLL_CONFIG.bananaDizzyDuration;
        dizzyRollOffset = Math.sin(this.elapsed * 13) * 0.28 * u * comfortScale;
        dizzyPitchOffset = Math.cos(this.elapsed * 9) * 0.09 * u * comfortScale;
      } else {
        const easeU = this.dizzySwayTimer / RAGDOLL_CONFIG.bananaEaseBackDuration;
        dizzyRollOffset = Math.sin(this.elapsed * 13) * 0.08 * easeU * comfortScale;
      }
    }

    // Vertical camera smoothing (lerp 0.1s) for auto-stepping and ledge snaps
    if (this.smoothedPlayerY === 0 || Math.abs(this.smoothedPlayerY - pos.y) > 4.5) {
      this.smoothedPlayerY = pos.y;
    } else {
      this.smoothedPlayerY = THREE.MathUtils.lerp(
        this.smoothedPlayerY,
        pos.y,
        1 - Math.exp(-22 * dt),
      );
    }

    const dx = pos.x - this.lastPlayerPos.x;
    const dz = pos.z - this.lastPlayerPos.z;
    const horizSpeed = Math.hypot(pos.vx, pos.vz);
    this.walkBobPhase += Math.hypot(dx, dz) * MOVEMENT_CONFIG.headBobFrequency;
    this.lastPlayerPos.set(pos.x, pos.y, pos.z);

    const getUpRem = me?.ragdollGetUpTimer ?? 0;
    const getUpDur = me?.ragdollGetUpDuration ?? RAGDOLL_CONFIG.getUpDuration;
    const isGettingUp = getUpRem > 0;
    if (isGettingUp && !this.wasLocalGettingUp) {
      for (let d = 0; d < 6; d++) {
        const ang = (d / 6) * Math.PI * 2;
        this.spawnParticle3D(
          pos.x + Math.cos(ang) * 0.5,
          pos.y + 0.14,
          pos.z + Math.sin(ang) * 0.5,
          Math.cos(ang) * 1.8,
          0.7,
          Math.sin(ang) * 1.8,
          0.85,
          0.35,
          0xf1f5f9,
          1.0,
        );
      }
    }
    this.wasLocalGettingUp = isGettingUp;

    const wantBob = pos.grounded && !pos.sliding && !isGettingUp && horizSpeed > 1.5 ? 1 : 0;
    this.walkBobWeight += (wantBob - this.walkBobWeight) * (1 - Math.exp(-12 * dt));
    const bobOffset = Math.sin(this.walkBobPhase) * MOVEMENT_CONFIG.headBobAmplitude * this.walkBobWeight;

    let getUpTiltPitch = 0;
    let getUpTiltRoll = 0;
    if (isGettingUp) {
      // Smooth 0.5s camera rise from ragdoll floor height to standing eye height (respecting Comfort mode)
      const riseElapsed = Math.max(0, getUpDur - getUpRem);
      const u = Math.min(1, riseElapsed / 0.5);
      const easeOut = 1 - Math.pow(1 - u, 3);
      this.currentEyeHeight = THREE.MathUtils.lerp(
        this.localGetUpCamStartY,
        MOVEMENT_CONFIG.eyeHeightStanding,
        easeOut,
      );
      getUpTiltPitch = -Math.sin(u * Math.PI) * 0.12 * comfortScale;
      getUpTiltRoll = Math.sin(u * Math.PI * 1.5) * 0.08 * comfortScale;
    } else {
      const targetEyeH = pos.sliding
        ? MOVEMENT_CONFIG.eyeHeightSliding
        : MOVEMENT_CONFIG.eyeHeightStanding;
      this.currentEyeHeight = THREE.MathUtils.lerp(
        this.currentEyeHeight,
        targetEyeH,
        1 - Math.exp(-18 * dt),
      );
    }

    this.localDustCooldown = Math.max(0, this.localDustCooldown - dt);
    if ((pos.sliding || (pos.sprinting && pos.grounded)) && this.localDustCooldown <= 0) {
      this.localDustCooldown = pos.sliding ? 0.045 : 0.14;
      const fwdX = -Math.sin(pos.yaw);
      const fwdZ = -Math.cos(pos.yaw);
      this.spawnParticle3D(
        pos.x - fwdX * 0.45 + (Math.random() - 0.5) * 0.45,
        pos.y + 0.12,
        pos.z - fwdZ * 0.45 + (Math.random() - 0.5) * 0.45,
        -pos.vx * 0.12 + (Math.random() - 0.5) * 0.8,
        0.65 + Math.random() * 0.4,
        -pos.vz * 0.12 + (Math.random() - 0.5) * 0.8,
        pos.sliding ? 1.15 : 0.72,
        0.35,
        0xf1f5f9,
        0.5,
      );
    }

    this.trauma = Math.max(0, this.trauma - dt * 2.4);
    const shake = this.trauma * this.trauma * (this.comfortMode ? 0.3 : 1.0);
    const shakeX = (Math.random() - 0.5) * 0.32 * shake;
    const shakeY = (Math.random() - 0.5) * 0.32 * shake;
    const shakeRoll = (Math.random() - 0.5) * 0.06 * shake;

    this.camera.position.set(
      pos.x + shakeX,
      this.smoothedPlayerY + this.currentEyeHeight + bobOffset + shakeY,
      pos.z,
    );
    this.camera.rotation.set(
      pos.pitch + dizzyPitchOffset + getUpTiltPitch,
      pos.yaw,
      shakeRoll + dizzyRollOffset + getUpTiltRoll,
      'YXZ',
    );

    this.localFootstepTimer = Math.max(0, this.localFootstepTimer - dt);
    if (
      this.snapshot?.matchPhase === 'playing' &&
      pos.grounded &&
      !pos.sliding &&
      !isGettingUp &&
      horizSpeed > 2.5 &&
      me &&
      shouldPlayFootsteps(me.skinId) &&
      this.localFootstepTimer <= 0
    ) {
      this.localFootstepTimer = pos.sprinting ? 0.25 : 0.34;
      SOUND.play('footstep');
    }

    const isBoosted = Boolean(
      me &&
        (me.speedBoostTimer > 0 ||
          (me.spaceBootsTimer ?? 0) > 0 ||
          (me.invisibleTimer ?? 0) > 0 ||
          (me.pickleRollTimer ?? 0) > 0 ||
          (me.rattleBashTimer ?? 0) > 0 ||
          (me.leapTimer ?? 0) > 0 ||
          (me.ultimateActiveId === 'brine_flood_inside' && me.ultimateActiveTimer > 0)),
    );
    const targetFov = pos.sliding
      ? MOVEMENT_CONFIG.slideFov
      : pos.sprinting || isBoosted
        ? MOVEMENT_CONFIG.sprintSlideFov
        : MOVEMENT_CONFIG.baseFov;
    if (Math.abs(this.currentFov - targetFov) > 0.05) {
      this.currentFov = THREE.MathUtils.lerp(
        this.currentFov,
        targetFov,
        1 - Math.exp(-MOVEMENT_CONFIG.fovLerpSpeed * dt),
      );
      this.camera.fov = hFovToVFov(this.currentFov, this.camera.aspect);
      this.camera.updateProjectionMatrix();
    }

    const isWindup = Boolean(me && (me.ultimateWindupTimer ?? 0) > 0);
    if (isWindup && !this.wasLocalWindup) {
      this.fpOverlay.triggerOneShot('ult_windup');
    }
    this.wasLocalWindup = isWindup;

    // Update 1P camera-locked L & R hands overlay
    this.fpOverlay.update(
      {
        skinId: me?.skinId ?? 'char_1',
        grounded: pos.grounded,
        sliding: pos.sliding,
        sprinting: pos.sprinting,
        horizSpeed,
        carryingLootTrophyId: me?.carryingLoot?.trophyId ?? null,
        heldItem: me?.heldItem ?? null,
        oneShotAction: 'none',
        ragdollGetUpTimer: getUpRem,
        ragdollGetUpDuration: getUpDur,
      },
      dt,
      this.elapsed,
    );
  }

  private evaluateHeldItemStatus(
    me: PlayerState,
    pose: LocalPredictedPose,
    snap: GameSnapshot,
  ): HeldItemStatus {
    const itemId = me.heldItem;
    if (!itemId) return { itemId: null, valid: false, label: 'PUNCH' };
    const meta = ITEMS[itemId];

    if (itemId === 'dynamite') {
      const nearSafe = findClosestClosedRivalSafe(
        { ...me, x: pose.x, y: pose.y, z: pose.z },
        snap,
        4.5,
      );
      return nearSafe
        ? { itemId, valid: true, label: `USE: ${meta.name}` }
        : { itemId, valid: false, label: 'NEEDS A SAFE' };
    }
    if (itemId === 'lockpick') {
      const nearSafe = findClosestClosedRivalSafe(
        { ...me, x: pose.x, y: pose.y, z: pose.z },
        snap,
        4.0,
      );
      if (!nearSafe) return { itemId, valid: false, label: 'GET CLOSER TO A SAFE' };
      if (!nearSafe.enclosureBroken) return { itemId, valid: true, label: 'HIT BOX TO UNCOVER' };
      return { itemId, valid: true, label: `USE: ${meta.name}` };
    }
    if (itemId === 'glue_gun') {
      return { itemId, valid: true, label: `THROW: ${meta.name}` };
    }
    if (itemId === 'crowbar') {
      const nearSafe = findClosestClosedRivalSafe(
        { ...me, x: pose.x, y: pose.y, z: pose.z },
        snap,
        SAFE_VAULT_CONFIG.crowbarReach,
      );
      if (nearSafe) {
        return {
          itemId,
          valid: true,
          label: (nearSafe.securityLockStage ?? 0) > 0 ? 'PRY LOCK!' : 'PRY SAFE!',
        };
      }
      return { itemId, valid: true, label: `USE: ${meta.name}` };
    }
    if (itemId === 'blowtorch') {
      const nearSafe = findClosestClosedRivalSafe(
        { ...me, x: pose.x, y: pose.y, z: pose.z },
        snap,
        SAFE_VAULT_CONFIG.blowtorchReach,
      );
      return nearSafe
        ? { itemId, valid: true, label: 'TORCH SAFE!' }
        : { itemId, valid: true, label: `USE: ${meta.name}` };
    }
    if (itemId === 'emp_jammer') {
      return { itemId, valid: true, label: 'EMP PULSE (5u)' };
    }
    if (itemId === 'decoy_dummy') {
      return { itemId, valid: true, label: 'USE: Decoy' };
    }

    return { itemId, valid: true, label: `USE: ${meta.name}` };
  }

  private updateStethoscopeWeakOrb(
    me: PlayerState | undefined,
    snap: GameSnapshot | null,
  ): void {
    this.stethoscopeWeakOrbMesh.visible = false;
    if (this.mode !== 'playing' || !me || !snap) return;
    if (me.stethoscopeCharges > 0 && me.stethoscopeTargetSafeId) {
      const targetSafe = snap.safes[me.stethoscopeTargetSafeId];
      if (targetSafe && !targetSafe.isOpen) {
        this.stethoscopeWeakOrbMesh.visible = true;
        this.stethoscopeWeakOrbMesh.position.set(
          targetSafe.x,
          targetSafe.y + 1.35 + Math.sin(this.elapsed * 8) * 0.14,
          targetSafe.z,
        );
        this.stethoscopeWeakOrbMesh.scale.setScalar(1 + Math.sin(this.elapsed * 12) * 0.2);
      }
    }
  }

  private computeAndEmitHudProjection(): void {
    const snap = this.snapshot;
    if (this.mode !== 'playing' || !snap) {
      this.lockedTargetId = null;
      return;
    }

    const me = snap.players[this.myId];
    if (!me) return;

    const pose: LocalPredictedPose = this.localPredictedPos ?? {
      x: me.x,
      y: me.y,
      z: me.z,
      vx: me.vx,
      vz: me.vz,
      yaw: me.yaw,
      pitch: me.pitch,
      grounded: me.grounded,
      sliding: me.sliding,
      sprinting: me.sprinting,
    };

    const cam = this.camera;
    cam.updateMatrixWorld();

    let bestLock: { id: string; name: string; color: string; dist: number; ndcDist: number } | null =
      null;
    const rawMarkers: Array<{
      p: PlayerState;
      dist: number;
      xPct: number;
      yPct: number;
      onScreen: boolean;
      ndcDist: number;
      isThief: boolean;
    }> = [];

    for (const p of Object.values(snap.players)) {
      if (p.id === this.myId || !p.connected) continue;
      const pv = this.playerVisuals.get(p.id);
      const px = pv ? pv.interpX : p.x;
      const py = pv ? pv.interpY : p.y;
      const pz = pv ? pv.interpZ : p.z;
      const hiddenInSmoke = isPlayerHiddenInSmoke(p, snap);
      const camInsideSameSmoke =
        hiddenInSmoke &&
        snap.hazards.some(
          (h) =>
            h.kind === 'smoke' &&
            Math.hypot(p.x - h.x, p.z - h.z) <= ABILITY_CONFIG.ninjaSmokeRadius &&
            Math.hypot(cam.position.x - h.x, cam.position.z - h.z) <= ABILITY_CONFIG.ninjaSmokeRadius,
        );
      const hidden = (hiddenInSmoke && !camInsideSameSmoke) || (p.invisibleTimer ?? 0) > 0;
      const isThief = p.carryingLoot?.ownerId === this.myId;
      if (hidden && !isThief) continue;

      const dist = Math.hypot(px - cam.position.x, py - cam.position.y, pz - cam.position.z);
      this.projVec.set(px, py + 2.35, pz).project(cam);
      const inFront = this.projVec.z >= -1 && this.projVec.z <= 1;
      const xPct = (this.projVec.x * 0.5 + 0.5) * 100;
      const yPct = (-this.projVec.y * 0.5 + 0.5) * 100;
      const onScreen = inFront && xPct >= 2 && xPct <= 98 && yPct >= 2 && yPct <= 98;

      // Center cone check against torso
      this.projVec.set(px, py + 1.05, pz).project(cam);
      const centerFront = this.projVec.z >= -1 && this.projVec.z <= 1;
      const ndcDist = centerFront ? Math.hypot(this.projVec.x, this.projVec.y) : 99;

      if (!hidden && dist <= 25 && centerFront && ndcDist <= 0.19) {
        if (!bestLock || ndcDist < bestLock.ndcDist) {
          bestLock = {
            id: p.id,
            name: p.name,
            color: getPlayerIdentityColor(p.slotIndex),
            dist,
            ndcDist,
          };
        }
      }

      rawMarkers.push({ p, dist, xPct, yPct, onScreen, ndcDist, isThief });
    }

    this.lockedTargetId = bestLock ? bestLock.id : null;

    const playerMarkers: ProjectedPlayerMarker[] = rawMarkers.map((m) => ({
      id: m.p.id,
      name: m.p.name,
      color: m.isThief ? '#ef4444' : getPlayerIdentityColor(m.p.slotIndex),
      xPct: m.xPct,
      yPct: m.yPct,
      visible: m.onScreen,
      dist: m.dist,
      isLocked: m.p.id === this.lockedTargetId,
      isThief: m.isThief,
      ultReady: Boolean(m.p.objective?.unlocked),
    }));

    // Add projected nametags for Ninja clones so they wear matching name + color
    for (const h of snap.hazards) {
      if (h.kind !== 'clone' || h.ownerId === this.myId) continue;
      const dist = Math.hypot(h.x - cam.position.x, h.y - cam.position.y, h.z - cam.position.z);
      this.projVec.set(h.x, h.y + 2.35, h.z).project(cam);
      const inFront = this.projVec.z >= -1 && this.projVec.z <= 1;
      const xPct = (this.projVec.x * 0.5 + 0.5) * 100;
      const yPct = (-this.projVec.y * 0.5 + 0.5) * 100;
      const onScreen = inFront && xPct >= 2 && xPct <= 98 && yPct >= 2 && yPct <= 98;
      if (!onScreen) continue;
      playerMarkers.push({
        id: h.id,
        name: h.cloneName ?? 'Runner',
        color: getPlayerIdentityColor(h.cloneSlotIndex ?? 1),
        xPct,
        yPct,
        visible: true,
        dist,
        isLocked: false,
        isThief: false,
        ultReady: false,
      });
    }

    // Edge directional arrows (stolen thief, safe under attack, owner dropped trophy)
    const edgeArrows: EdgeArrowIndicator[] = [];
    const pushWorldArrow = (
      id: string,
      kind: EdgeArrowIndicator['kind'],
      label: string,
      wx: number,
      wy: number,
      wz: number,
      color: string,
    ) => {
      const distMeters = Math.round(Math.hypot(wx - cam.position.x, wz - cam.position.z));
      this.projVec.set(wx, wy + 1.2, wz).project(cam);
      const inFront = this.projVec.z >= -1 && this.projVec.z <= 1;
      let sx = this.projVec.x;
      let sy = this.projVec.y;
      if (!inFront) {
        sx = -sx;
        sy = -sy;
      }
      const onScreen = inFront && Math.abs(sx) <= 0.9 && Math.abs(sy) <= 0.85;
      const angle = Math.atan2(-sy, sx);
      const clampedMag = Math.max(Math.abs(sx) / 0.86, Math.abs(sy) / 0.8, 1);
      const ex = sx / clampedMag;
      const ey = sy / clampedMag;
      edgeArrows.push({
        id,
        kind,
        label,
        distMeters,
        color,
        angleRad: angle,
        xPct: (ex * 0.5 + 0.5) * 100,
        yPct: (-ey * 0.5 + 0.5) * 100,
        onScreen,
      });
    };

    for (const m of rawMarkers) {
      if (m.isThief) {
        const pv = this.playerVisuals.get(m.p.id);
        pushWorldArrow(
          `thief_${m.p.id}`,
          'thief',
          m.p.name,
          pv ? pv.interpX : m.p.x,
          pv ? pv.interpY : m.p.y,
          pv ? pv.interpZ : m.p.z,
          '#ef4444',
        );
      }
    }

    const mySafe = snap.safes[this.myId];
    if (mySafe && mySafe.underAttackTimer > 0) {
      pushWorldArrow(
        'safe_attack',
        'safe_attack',
        'YOUR SAFE',
        mySafe.x,
        mySafe.y,
        mySafe.z,
        '#f97316',
      );
    }

    for (const drop of snap.droppedLoot) {
      if (drop.ownerId === this.myId) {
        pushWorldArrow(
          `drop_${drop.id}`,
          'dropped_trophy',
          'YOUR TROPHY',
          drop.x,
          drop.y,
          drop.z,
          '#facc15',
        );
      }
    }

    const heldItemStatus = this.evaluateHeldItemStatus(me, pose, snap);
    this.updateStethoscopeWeakOrb(me, snap);

    // Focused Safe HP bar directly above the safe the player is standing closely in front of
    let focusedSafeHud: FocusedSafeHud | null = null;
    const fwdX = -Math.sin(pose.yaw);
    const fwdZ = -Math.cos(pose.yaw);
    let bestSafeScore = Infinity;
    let bestSafe: SafeState | null = null;
    for (const safe of Object.values(snap.safes)) {
      const dx = safe.x - pose.x;
      const dz = safe.z - pose.z;
      const horizDist = Math.hypot(dx, dz);
      if (horizDist > 9.5 || Math.abs(safe.y - pose.y) > 4.5) continue;
      const dot = horizDist > 0.05 ? (fwdX * dx + fwdZ * dz) / horizDist : 1;
      if (dot < 0.55) continue;
      const score = horizDist - dot * 2.0;
      if (score < bestSafeScore) {
        bestSafeScore = score;
        bestSafe = safe;
      }
    }
    if (bestSafe) {
      const broken = Boolean(bestSafe.enclosureBroken);
      this.projVec.set(bestSafe.x, bestSafe.y + (broken ? 2.95 : 3.35), bestSafe.z).project(cam);
      if (this.projVec.z >= -1 && this.projVec.z <= 1) {
        const rawXPct = (this.projVec.x * 0.5 + 0.5) * 100;
        const rawYPct = (-this.projVec.y * 0.5 + 0.5) * 100;
        focusedSafeHud = {
          ownerId: bestSafe.ownerId,
          ownerName: bestSafe.ownerName,
          isMine: bestSafe.ownerId === this.myId,
          isOpen: bestSafe.isOpen,
          enclosureBroken: broken,
          enclosureHp: Math.max(0, Math.ceil(bestSafe.enclosureHp ?? SAFE_ENCLOSURE_CONFIG.maxHp)),
          enclosureMaxHp: bestSafe.enclosureMaxHp ?? SAFE_ENCLOSURE_CONFIG.maxHp,
          safeHp: Math.max(0, Math.ceil(bestSafe.hp)),
          safeMaxHp: bestSafe.maxHp,
          securityLockStage: bestSafe.securityLockStage ?? 0,
          xPct: Math.max(14, Math.min(86, rawXPct)),
          yPct: Math.max(13, Math.min(64, rawYPct)),
        };
      }
    }

    const distMeta = getDistrictAtPosition(pose.x, pose.z, pose.y);
    const accentHex =
      distMeta.id === 'plaza'
        ? '#f59e0b'
        : distMeta.id === 'rooftops'
          ? '#38bdf8'
          : distMeta.id.startsWith('vault_')
            ? '#0284c7'
            : '#eab308';
    const traitHint =
      distMeta.id === 'plaza'
        ? 'Central Hub'
        : distMeta.id === 'rooftops'
          ? 'Catwalks & High Ground'
          : distMeta.id.startsWith('vault_')
            ? 'Vault Courtyard'
            : 'City Streets';
    const currentDistrict = {
      name: distMeta.name,
      accentHex,
      traitHint,
    };
    const spaceBootsRemaining = me.spaceBootsTimer ?? 0;

    if (!this.onHudProjection) return;
    const now = performance.now();
    const safeHudKey = focusedSafeHud
      ? `${focusedSafeHud.ownerId}:${focusedSafeHud.enclosureBroken ? 1 : 0}:${focusedSafeHud.enclosureHp}:${focusedSafeHud.safeHp}:${focusedSafeHud.isOpen ? 1 : 0}:${focusedSafeHud.securityLockStage}:${Math.round(focusedSafeHud.xPct)}:${Math.round(focusedSafeHud.yPct)}`
      : '';
    const stateKey = `${this.lockedTargetId ?? ''}|${heldItemStatus.itemId ?? ''}|${heldItemStatus.valid}|${heldItemStatus.label}|${edgeArrows.length}|${currentDistrict.name}|${spaceBootsRemaining > 0 ? 1 : 0}|${safeHudKey}`;
    if (stateKey !== this.lastProjKey || now - this.lastProjEmitTime >= 100) {
      this.lastProjKey = stateKey;
      this.lastProjEmitTime = now;
      this.onHudProjection({
        playerMarkers,
        lockedTarget: bestLock
          ? { id: bestLock.id, name: bestLock.name, color: bestLock.color, dist: bestLock.dist }
          : null,
        edgeArrows,
        heldItemStatus,
        scannerMarkers: [],
        currentDistrict,
        spaceBootsRemaining,
        focusedSafeHud,
      });
    }
  }

  private stepFxPools(dt: number): void {
    for (let i = this.comicPopups.length - 1; i >= 0; i--) {
      const p = this.comicPopups[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.group);
        this.comicPopups.splice(i, 1);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      const pop = t < 0.2 ? 0.5 + (t / 0.2) * 0.7 : 1.2 - (t - 0.2) * 0.3;
      p.group.scale.setScalar(p.baseScale * Math.max(0.1, pop));
      p.group.position.y += p.vy * dt;
    }

    let pDirty = false;
    let pActive = 0;
    const pMesh = this.particleMesh;
    for (let i = 0; i < this.particlePool.length; i++) {
      const d = this.particlePool[i];
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        if (pMesh) {
          this.fxDummy.scale.setScalar(0);
          this.fxDummy.updateMatrix();
          pMesh.setMatrixAt(i, this.fxDummy.matrix);
          pDirty = true;
        }
        continue;
      }
      pActive += 1;
      const t = 1 - d.life / d.maxLife;
      d.vy -= d.gravity * dt;
      d.x += d.vx * dt;
      d.y = Math.max(0.08, d.y + d.vy * dt);
      d.z += d.vz * dt;
      d.rx += d.rotSpeedX * dt;
      d.rz += d.rotSpeedZ * dt;
      if (pMesh) {
        this.fxDummy.position.set(d.x, d.y, d.z);
        this.fxDummy.rotation.set(d.rx, 0, d.rz);
        this.fxDummy.scale.setScalar(d.baseScale * Math.max(0.15, 1 - t * 0.7));
        this.fxDummy.updateMatrix();
        pMesh.setMatrixAt(i, this.fxDummy.matrix);
        pDirty = true;
      }
    }
    if (pMesh) {
      if (pDirty) pMesh.instanceMatrix.needsUpdate = true;
      pMesh.visible = pActive > 0;
    }

    let plankDirty = false;
    let braceDirty = false;
    let plankActive = 0;
    let braceActive = 0;
    for (let i = 0; i < this.debrisPool.length; i++) {
      const c = this.debrisPool[i];
      if (!c.active) continue;
      c.life -= dt;
      const target = c.isSteel ? this.debrisBraceMesh : this.debrisPlankMesh;
      if (c.life <= 0) {
        c.active = false;
        if (target) {
          this.fxDummy.scale.setScalar(0);
          this.fxDummy.updateMatrix();
          target.setMatrixAt(c.poolIndex, this.fxDummy.matrix);
          if (c.isSteel) braceDirty = true;
          else plankDirty = true;
        }
        continue;
      }
      if (c.isSteel) braceActive += 1;
      else plankActive += 1;
      c.vy -= 24 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      if (c.y <= c.halfH) {
        c.y = c.halfH;
        c.vy = c.vy < -1.2 ? -c.vy * 0.42 : 0;
        c.vx *= 0.86;
        c.vz *= 0.86;
        c.rotVx *= 0.84;
        c.rotVz *= 0.84;
      }
      c.rx += c.rotVx * dt;
      c.ry += c.rotVy * dt;
      c.rz += c.rotVz * dt;
      if (target) {
        const fadeScale = c.life < 0.5 ? Math.max(0.01, c.life / 0.5) : 1.0;
        this.fxDummy.position.set(c.x, c.y, c.z);
        this.fxDummy.rotation.set(c.rx, c.ry, c.rz);
        this.fxDummy.scale.setScalar(c.scale * fadeScale);
        this.fxDummy.updateMatrix();
        target.setMatrixAt(c.poolIndex, this.fxDummy.matrix);
        if (c.isSteel) braceDirty = true;
        else plankDirty = true;
      }
    }
    if (this.debrisPlankMesh) {
      if (plankDirty) this.debrisPlankMesh.instanceMatrix.needsUpdate = true;
      this.debrisPlankMesh.visible = plankActive > 0;
    }
    if (this.debrisBraceMesh) {
      if (braceDirty) this.debrisBraceMesh.instanceMatrix.needsUpdate = true;
      this.debrisBraceMesh.visible = braceActive > 0;
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;

      // Pause rendering cleanly when tab is hidden
      if (this.tabHidden) {
        this.frameId = window.setTimeout(tick, 250);
        return;
      }

      const now = performance.now();
      const effCap = this.batterySaver ? 30 : this.fpsCap;
      // Only throttle below native refresh (30/45/60); never skip rAF frames on 120/MAX
      if (!this.isSoftwareGl && effCap > 0 && effCap <= 60) {
        const minGap = 1000 / effCap - 2.0;
        if (now - this.lastRenderSubmittedAtMs < minGap) {
          this.frameId = requestAnimationFrame(tick);
          return;
        }
      }
      this.lastRenderSubmittedAtMs = now;

      const rawDt = (now - this.lastTickTime) / 1000;
      this.lastTickTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.1);
      this.elapsed += dt;
      this.frameCounter += 1;

      const rawMs = Math.min(200, Math.max(0.5, rawDt * 1000));
      this.frameRing[this.frameRingHead] = rawMs;
      this.frameRingHead = (this.frameRingHead + 1) % this.frameRing.length;
      if (this.frameRingCount < this.frameRing.length) this.frameRingCount += 1;
      let sumMs = 0;
      for (let i = 0; i < this.frameRingCount; i++) sumMs += this.frameRing[i];
      this.avgFrameMs = sumMs / Math.max(1, this.frameRingCount);
      this.currentFps = 1000 / Math.max(1, this.avgFrameMs);

      if (!this.isSoftwareGl && this.autoQualityEnabled && !this.paused) {
        const stepEv = this.adaptiveQuality.recordFrame(rawMs, rawDt);
        if (stepEv) {
          this.autoDowngraded = stepEv.direction === 'down' || this.autoDowngraded;
          sharedPerfProfiler.pushAdaptiveLog(stepEv.message);
          this.applyAdaptiveQualityState();
        }
      }

      // Compute camera frustum once per frame for off-screen animation culling
      this.camera.updateMatrixWorld();
      this.projScreenMatrix.multiplyMatrices(
        this.camera.projectionMatrix,
        this.camera.matrixWorldInverse,
      );
      this.frustum.setFromProjectionMatrix(this.projScreenMatrix);

      const tSim0 = performance.now();
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else if (this.onFrameHook && !this.paused) {
        this.onFrameHook(dt);
      }
      if (this.mode === 'playing' && !this.paused) {
        this.syncWorldVisuals(dt);
      }
      sharedPerfProfiler.setSectionMs('sim', performance.now() - tSim0);

      const localPlayer = this.localPredictedPos ?? this.snapshot?.players[this.myId] ?? null;
      const focusPos =
        this.forcedViewpointIndex !== null
          ? { x: this.camera.position.x, z: this.camera.position.z }
          : localPlayer;

      const tAnim0 = performance.now();
      this.cityArena.update(dt, this.elapsed, this.camera, focusPos);
      sharedPerfProfiler.setSectionMs('anim', performance.now() - tAnim0);

      const tVfx0 = performance.now();
      this.stepFxPools(dt);
      this.updateCameraAndEffects(dt);
      sharedPerfProfiler.setSectionMs('vfx', performance.now() - tVfx0);

      if (this.mode === 'playing' && now - this.lastHudEmitAtMs >= 16) {
        const tUi0 = performance.now();
        this.lastHudEmitAtMs = now;
        this.computeAndEmitHudProjection();
        sharedPerfProfiler.setSectionMs('ui', performance.now() - tUi0);
      }

      if (this.sunLight && !this.isSoftwareGl && this.sunLight.castShadow) {
        const smSize = this.sunLight.shadow.mapSize.x;
        const snapped = computeTexelSnappedShadowBounds(
          focusPos ?? { x: 0, z: 0 },
          { x: 36, y: 54, z: 28 },
          60,
          smSize,
        );
        this.sunLight.target.position.set(snapped.targetX, snapped.targetY, snapped.targetZ);
        this.sunLight.position.set(snapped.lightX, snapped.lightY, snapped.lightZ);
        this.sunLight.target.updateMatrixWorld();
        this.renderer.shadowMap.needsUpdate = true;
      }

      const tRen0 = performance.now();
      sharedPerfProfiler.beginGpuTimer();
      this.postFx.render(this.renderer, this.scene, this.camera);
      this.mainDrawCalls = this.postFx.getLastSceneCalls() || this.renderer.info.render.calls;
      this.mainTriangles = this.postFx.getLastSceneTriangles() || this.renderer.info.render.triangles;
      if (this.mode === 'playing' && this.showFpOverlay && this.forcedViewpointIndex === null) {
        this.renderer.clearDepth();
        this.fpOverlay.render(this.renderer);
      }
      sharedPerfProfiler.endGpuTimer();
      sharedPerfProfiler.setSectionMs('renderCpu', performance.now() - tRen0);
      sharedPerfProfiler.commitFrame(rawMs);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    sharedPerfProfiler.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    delete (window as unknown as { __SAFE_SNATCHERS_DIAG__?: () => unknown }).__SAFE_SNATCHERS_DIAG__;
    delete (window as unknown as { __SAFE_SNATCHERS_PERF__?: unknown }).__SAFE_SNATCHERS_PERF__;
    delete (window as unknown as { __SAFE_SNATCHERS_SCENE_TEST__?: unknown }).__SAFE_SNATCHERS_SCENE_TEST__;
    this.clearDynamicEntities();
    this.clearTitleShowcaseCharacters();
    this.cityArena?.dispose();
    this.postFx?.dispose();
    this.ragdollWorld.dispose();
    for (const p of this.comicPopups) this.scene.remove(p.group);
    this.comicPopups = [];
    this.stethoscopeWeakOrbMesh.geometry.dispose();
    this.stethoscopeWeakOrbMat.dispose();
    this.fpOverlay.dispose();
    this.shieldGeo.dispose();
    this.brineBubbleGeo.dispose();
    this.brineBubbleMat.dispose();
    this.brinePuddleMat.dispose();
    this.brineRimMat.dispose();
    for (const im of [
      this.itemBoxMainMesh,
      this.itemBoxOutlineMesh,
      this.itemBoxRingMesh,
      this.particleMesh,
      this.debrisPlankMesh,
      this.debrisBraceMesh,
      this.coneBaseMesh,
      this.coneBodyMesh,
      this.coneStripeMesh,
    ]) {
      im?.geometry?.dispose();
      if (im && !Array.isArray(im.material)) im.material?.dispose();
    }
    this.renderer.dispose();
  }
}
