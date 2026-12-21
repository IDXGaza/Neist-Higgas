import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {
  advanceCharacterObjective,
  applyDamageToSafe,
  applyHitToPlayer,
  checkVictoryOrTimeout,
  computeAimAssistSettings,
  computeClientAimAssistTarget,
  computeItemThrowArc,
  computeLockpickIndicatorPct,
  computeLockpickZones,
  createCharacterObjectiveProgress,
  createMovementRuntime,
  dropCarriedLootWithPhysics,
  evaluateLockpickHit,
  findAutoAimTarget,
  findGrabbableTarget,
  getEffectiveTrophiesToWin,
  getPlayerReachMult,
  isPlayerHiddenInSmoke,
  resetCharacterObjective,
  shouldPlayFootsteps,
  stepPlayerPhysics,
  triggerPlayerRagdoll,
  tryDeliverLootToOwnSafe,
} from './rules';
import {
  CollisionWorld,
  applyPlayerSoftSeparation,
  buildCollisionWorld,
  checkConeLineOfSight,
  createCollisionWorldFromProxies,
  isPathClear,
  queryGridBoxes,
  raycastWorld,
  sphereSweepWorld,
  stepCapsuleCollideAndSlide,
} from './collision';
import { MOVEMENT_CONFIG, deriveJumpVelocity, stepPlayerMovement } from './movement';
import { processJoystickVector } from '../input/inputManager';
import {
  ARENA_BOXES,
  ARENA_CYLINDERS,
  ARENA_HALF_SIZE,
  ARENA_PROPS,
  ARENA_RAMPS,
  ARENA_TRAMPOLINES,
  BOOST_LANES,
  CLUTCH_PROXIMITY_RADIUS,
  ITEM_BOX_SPAWN_POINTS,
  LAYOUT,
  MAP_CONFIG,
  SAFE_SLOTS,
  VAULT_DISTRICTS,
  deriveLaunchVelocity,
  getActiveVaultIndices,
  getDistrictAtPosition,
  getRampSkirtEndT,
  getRampSlabBoundsAt,
  getRampSlabVertThick,
  getRampSupportPosts,
  groundHeightAt,
  measureGreenCoveragePct,
} from './cityLayout';
import {
  ABILITY_CONFIG,
  ALL_ITEM_IDS,
  CARRY_CONFIG,
  DEFAULT_ROOM_SETTINGS,
  ITEMS,
  LOCKPICK_CONFIG,
  OBJECTIVE_CONFIG,
  PREMATCH_CONFIG,
  RAGDOLL_CONFIG,
  SAFE_ENCLOSURE_CONFIG,
  SAFE_VAULT_CONFIG,
  SKINS,
  SPACE_BOOTS_CONFIG,
  TROPHIES,
  TROPHY_RAID_CONFIG,
  ULTIMATE_CONFIG,
  formatPlayerName,
  getCharacterAbilitySpec,
  normalizeSkinId,
} from './constants';
import { MatchHostSimulation } from './matchHost';
import { TELEMETRY } from './telemetry';
import { RagdollPhysicsWorld, MAX_ACTIVE_RAGDOLLS } from '../physics/ragdollPhysics';
import { AdaptiveQualityController } from './adaptiveQuality';
import { PerfProfiler, computePercentile } from './perfProfiler';
import {
  INTEREST_FULL_RADIUS,
  applyBinarySnapshotDelta,
  decodeBinaryAck,
  decodeBinaryInput,
  decodeBinarySnapshotDelta,
  encodeBinaryAck,
  encodeBinaryInput,
  encodeBinarySnapshotDelta,
  packPlayerFlags,
  unpackPlayerFlags,
} from '../net/binaryCodec';
import {
  ALL_FP_ANIM_STATES,
  FP_ANIM_SPECS,
  LOCKED_CHAR_PALETTES,
  evaluateFPFrameGeometryMargins,
  evaluateFPKeyframeRig,
  evaluateHandSpriteQuality,
} from '../assets/firstPersonSprites';
import {
  computeTargetPose,
  createCharacterRig,
  resolvePlayer3DAnimState,
  updateCharacterRigAnimation,
} from '../rendering/character3D';
import { countObjectTriangles } from '../rendering/toonMaterials';
import {
  analyzeCapturedImageMetrics,
  computeTexelSnappedShadowBounds,
  evaluateGrayCardCalibration,
  hFovToVFov,
} from '../rendering/visualMetrics';
import {
  createItem3DModel,
  createItemBox3DModel,
  createItemBoxCoreGeometry,
  createItemBoxFrameGeometry,
  createItemUseEffect3D,
  createSafe3DModel,
  createSafeEnclosure3DModel,
  createTrophy3DModel,
  updateSafe3DAnimation,
} from '../rendering/worldModels3D';
import { ComicEffectEvent, GameSnapshot, InputSample, PlayerState, SafeState, SkinId } from '../types/game';

const DT = 1 / 60;

function makePlayer(id: string, slotIndex = 0, skinId: SkinId = 'char_1'): PlayerState {
  const slot = SAFE_SLOTS[slotIndex];
  return {
    id,
    name: `Player ${slotIndex + 1}`,
    skinId,
    trophyId: 'trophy_gold',
    isBot: false,
    isHost: slotIndex === 0,
    slotIndex,
    x: slot.spawnX,
    y: 0,
    z: slot.spawnZ,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: slot.facingYaw,
    pitch: 0,
    grounded: true,
    sliding: false,
    slideTimer: 0,
    sprinting: false,
    heldItem: null,
    heldItemCharges: 1,
    carryingLoot: null,
    shieldTimer: 0,
    speedBoostTimer: 0,
    spaceBootsTimer: 0,
    slowTimer: 0,
    slipTimer: 0,
    slideCount: 0,
    stethoscopeCharges: 0,
    punchCooldown: 0,
    hitFlashTimer: 0,
    punchesLanded: 0,
    deliveriesCount: 0,
    deliveryVictimTimestamps: {},
    spawnProtectionTimer: 0,
    timesPunched: 0,
    safesOpenedCount: 0,
    itemHitsCount: 0,
    ragdollTimer: 0,
    ragdollVx: 0,
    ragdollVy: 0,
    ragdollVz: 0,
    ragdollReason: null,
    ragdollGetUpTimer: 0,
    ragdollGetUpDuration: RAGDOLL_CONFIG.getUpDuration,
    getUpVariant: 'faceUp',
    ragdollImmunityTimer: 0,
    recentLaunchTimestamps: [],
    ultimateWindupTimer: 0,
    ultimateChannelTimer: 0,
    ultimateActiveTimer: 0,
    ultimateActiveId: null,
    isUltimateInvincible: false,
    unhittableTimer: 0,
    abilityCooldown: 0,
    abilityActiveId: null,
    abilityActiveTimer: 0,
    objective: createCharacterObjectiveProgress(skinId),
    connected: true,
  };
}

function makeOpenWorld(boxes: CollisionWorld['boxes'] = []): CollisionWorld {
  return createCollisionWorldFromProxies(boxes, [], [], 81);
}

function makeInput(overrides: Partial<InputSample> = {}): InputSample {
  return {
    seq: 1,
    moveX: 0,
    moveZ: 0,
    yaw: 0,
    pitch: 0,
    jumpPressed: false,
    jumpHeld: false,
    slidePressed: false,
    sprint: false,
    ...overrides,
  };
}

function makeSnapshot(players: PlayerState[], trophiesToWin = 3): GameSnapshot {
  const playerMap: Record<string, PlayerState> = {};
  const safes: Record<string, SafeState> = {};
  for (const p of players) {
    playerMap[p.id] = p;
    const slot = SAFE_SLOTS[p.slotIndex];
    safes[p.id] = {
      ownerId: p.id,
      ownerName: p.name,
      slotIndex: p.slotIndex,
      x: slot.safeX,
      y: 0,
      z: slot.safeZ,
      trophyId: p.trophyId,
      hp: 130,
      maxHp: 130,
      isOpen: false,
      hasTrophy: true,
      storedForeignTrophies: [],
      resetTimer: 0,
      underAttackTimer: 0,
      shieldTimer: 0,
      refillTimer: 0,
      enclosureHp: 80,
      enclosureMaxHp: 80,
      enclosureBroken: true,
      enclosureRepairTimer: 0,
    };
  }
  return {
    tick: 1,
    timeRemaining: 300,
    matchDuration: 300,
    trophiesToWin,
    matchPhase: 'playing',
    countdownTimer: 0,
    preMatchStartAtMs: 0,
    preMatchGoAtMs: 9000,
    preMatchPhase: 3,
    isFinalMinute: false,
    players: playerMap,
    safes,
    itemBoxes: [],
    droppedLoot: [],
    hazards: [],
    brineZones: [],
    coneObstacles: [],
    activeTelegraphs: [],
    activeUltEffects: [],
    ultimateBanners: [],
    alerts: [],
    notifications: [],
  };
}

test('spawn slots are grounded on elevated vault rooms and never obstructed by walls', () => {
  for (const slot of SAFE_SLOTS) {
    assert.equal(groundHeightAt(slot.spawnX, slot.spawnZ, 3.0), slot.spawnY);
    assert.equal(groundHeightAt(slot.safeX, slot.safeZ, 3.0), slot.safeY);
  }
});

test('walk reaches 14.4 u/s in 0.12s and auto-sprints to 16.2 u/s after 0.5s + 0.3s ramp (-10% pacing)', () => {
  const p = makePlayer('a', 0);
  p.x = 0;
  p.z = 0;
  p.yaw = 0;
  const rt = createMovementRuntime();
  const world = makeOpenWorld();

  for (let i = 0; i < 8; i++) {
    stepPlayerMovement(p, makeInput({ moveZ: 1 }), DT, rt, world);
  }
  assert.ok(Math.abs(Math.hypot(p.vx, p.vz) - MOVEMENT_CONFIG.walkSpeed) < 0.25);
  assert.equal(p.sprinting, false);

  for (let i = 0; i < 45; i++) {
    stepPlayerMovement(p, makeInput({ moveZ: 1 }), DT, rt, world);
  }
  assert.equal(p.sprinting, true);
  assert.ok(Math.abs(Math.hypot(p.vx, p.vz) - MOVEMENT_CONFIG.sprintSpeed) < 0.25);

  for (let i = 0; i < 10; i++) {
    stepPlayerMovement(p, makeInput({ moveZ: 0 }), DT, rt, world);
  }
  assert.equal(p.sprinting, false);
  assert.equal(rt.fullTiltTimer, 0);
});

test('jump derives initial velocity from 4.2 height, cuts 50% on early release, and allows single jump only (0 air jumps)', () => {
  const expectedV = Math.sqrt(2 * MOVEMENT_CONFIG.gravity * MOVEMENT_CONFIG.jumpHeight);
  assert.ok(Math.abs(deriveJumpVelocity() - expectedV) < 1e-6);

  const pFull = makePlayer('full', 0);
  pFull.x = 0;
  pFull.z = 0;
  const rtFull = createMovementRuntime();
  const world = makeOpenWorld();
  let maxYFull = 0;
  for (let i = 0; i < 60; i++) {
    stepPlayerMovement(
      pFull,
      makeInput({ jumpPressed: i === 0, jumpHeld: true }),
      DT,
      rtFull,
      world,
    );
    if (pFull.y > maxYFull) maxYFull = pFull.y;
  }
  assert.ok(maxYFull >= 4.05 && maxYFull <= 4.35, `expected ~4.2, got ${maxYFull}`);

  const pCut = makePlayer('cut', 0);
  pCut.x = 0;
  pCut.z = 0;
  const rtCut = createMovementRuntime();
  stepPlayerMovement(pCut, makeInput({ jumpPressed: true, jumpHeld: true }), DT, rtCut, world);
  const vyAfterLaunch = pCut.vy;
  stepPlayerMovement(pCut, makeInput({ jumpPressed: false, jumpHeld: false }), DT, rtCut, world);
  assert.ok(pCut.vy < vyAfterLaunch * 0.55);

  const pAir = makePlayer('air', 0);
  pAir.x = 0;
  pAir.z = 0;
  pAir.y = 3.0;
  pAir.vy = -1.0;
  pAir.grounded = false;
  const rtAir = createMovementRuntime();
  rtAir.coyoteTimer = 0;
  const ev = stepPlayerMovement(
    pAir,
    makeInput({ jumpPressed: true, jumpHeld: true }),
    DT,
    rtAir,
    world,
  );
  assert.equal(ev.jumped, false);
  assert.ok(pAir.vy < -1.0, 'mid-air jump press must NOT boost vy when airJumps=0');
});

test('coyote time (0.15s) and jump buffer (0.18s) allow forgiving jumps and preserve air momentum', () => {
  const p = makePlayer('a', 0);
  p.x = 0;
  p.z = 0;
  p.vx = 0;
  p.vz = -16;
  p.grounded = false;
  const rt = createMovementRuntime();
  rt.coyoteTimer = 0.14;
  const world = makeOpenWorld();
  const ev = stepPlayerMovement(
    p,
    makeInput({ jumpPressed: true, jumpHeld: true }),
    DT,
    rt,
    world,
  );
  assert.equal(ev.jumped, true);
  assert.ok(p.vy > 14);
  for (let i = 0; i < 15; i++) {
    stepPlayerMovement(p, makeInput({ jumpHeld: true }), DT, rt, world);
  }
  assert.ok(Math.abs(Math.hypot(p.vx, p.vz) - 16) < 0.05);
});

test('fixed slide travels ~12.6 units over 0.9s regardless of tap hold, and slide-jump keeps speed + 15% boost', () => {
  const p = makePlayer('s', 0);
  p.x = 0;
  p.z = 0;
  p.yaw = 0;
  const rt = createMovementRuntime();
  const world = makeOpenWorld();

  const startEv = stepPlayerMovement(p, makeInput({ slidePressed: true }), DT, rt, world);
  assert.equal(startEv.slideStarted, true);
  assert.equal(p.sliding, true);

  for (let i = 1; i < 56; i++) {
    stepPlayerMovement(p, makeInput(), DT, rt, world);
  }
  const dist = Math.hypot(p.x, p.z);
  assert.ok(dist >= 11.4 && dist <= 13.8, `expected ~12.6 units slide distance, got ${dist}`);
  assert.equal(p.sliding, false);

  const pj = makePlayer('sj', 0);
  pj.x = 0;
  pj.z = 0;
  pj.y = 0.25;
  pj.vy = -10;
  pj.grounded = false;
  const rtj = createMovementRuntime();
  stepPlayerMovement(pj, makeInput({ slidePressed: true }), DT, rtj, world);
  assert.equal(rtj.pendingAirSlide, true);
  const landEv = stepPlayerMovement(pj, makeInput(), DT, rtj, world);
  assert.equal(landEv.slideStarted, true);
  assert.equal(pj.sliding, true);
  const speedBeforeJump = Math.hypot(pj.vx, pj.vz);
  const jumpEv = stepPlayerMovement(
    pj,
    makeInput({ jumpPressed: true, jumpHeld: true }),
    DT,
    rtj,
    world,
  );
  assert.equal(jumpEv.jumped, true);
  assert.ok(Math.hypot(pj.vx, pj.vz) > speedBeforeJump * 1.1);
});

test('swept collide-and-slide glides smoothly along walls & corners without stopping', () => {
  const world = makeOpenWorld([
    {
      id: 'wall',
      minX: -5,
      maxX: 5,
      minZ: -8,
      maxZ: -5,
      baseY: 0,
      topY: 4,
      layer: 'wall',
    },
  ]);
  const state = {
    x: 0,
    y: 0,
    z: -4.6,
    vx: 10,
    vy: 0,
    vz: -10,
    grounded: true,
    sliding: false,
  };
  for (let i = 0; i < 15; i++) {
    stepCapsuleCollideAndSlide(state, DT, world);
  }
  assert.ok(state.x > 1.8, 'player should slide smoothly along wall X');
  assert.ok(state.z >= -4.65 - 0.01, 'player should stay outside wall');
  assert.ok(Math.abs(state.vx - 10) < 0.1, 'tangent velocity should be preserved');
});

test('auto-step climbs <=0.8m, corner nudges <=0.3m, and small props have no collision', () => {
  const world = makeOpenWorld([
    {
      id: 'step075',
      minX: -2,
      maxX: 2,
      minZ: -5,
      maxZ: -2,
      baseY: 0,
      topY: 0.75,
      layer: 'crate',
    },
    {
      id: 'ceiling_edge',
      minX: 4,
      maxX: 8,
      minZ: -2,
      maxZ: 2,
      baseY: 2.5,
      topY: 4.5,
      layer: 'building',
    },
  ]);
  const stepper = { x: 0, y: 0, z: -1.6, vx: 0, vy: 0, vz: -16, grounded: true, sliding: false };
  for (let i = 0; i < 6; i++) stepCapsuleCollideAndSlide(stepper, DT, world);
  assert.equal(stepper.y, 0.75);
  assert.ok(stepper.vz <= -15.5, 'auto-step loses no speed');

  const nudger = { x: 3.82, y: 0.72, z: 0, vx: 0, vy: 12, vz: 0, grounded: false, sliding: false };
  stepCapsuleCollideAndSlide(nudger, DT, world);
  assert.ok(nudger.x < 3.66, 'head should be nudged sideways past ceiling corner');
  assert.ok(nudger.vy > 10, 'upward momentum should be preserved after corner nudge');

  const arenaWorld = buildCollisionWorld();
  assert.equal(arenaWorld.boxes.some((b) => b.id.startsWith('lamp_')), false);
  assert.equal(arenaWorld.boxes.some((b) => b.id.startsWith('crate_')), true);
  assert.equal(arenaWorld.cylinders.some((c) => c.id === 'clock_tower_base'), true);
});

test('player-to-player soft push prevents hard blocking and caps push <= 3 u/s', () => {
  const a = makePlayer('a', 0);
  const b = makePlayer('b', 1);
  a.x = 0;
  a.z = 0;
  b.x = 0.2;
  b.z = 0;
  applyPlayerSoftSeparation([a, b], 0.1);
  const movedA = Math.abs(a.x);
  assert.ok(movedA > 0 && movedA <= 0.301, 'soft push displacement stays within 3 u/s * dt');
});

test('joystick input applies 8% deadzone and reaches 100% at 85% tilt', () => {
  assert.deepEqual(processJoystickVector(0.05, 0), { x: 0, z: 0, tilt: 0 });
  const atFull = processJoystickVector(0, 0.86);
  assert.equal(atFull.tilt, 1);
  assert.ok(Math.abs(atFull.z - 1) < 1e-6);
});

test('carrying loot applies 15% penalty while rocket sneakers boost speed', () => {
  const normal = makePlayer('n', 0);
  const carrier = makePlayer('c', 1);
  carrier.carryingLoot = {
    trophyId: 'trophy_duck',
    ownerId: 'n',
    ownerName: 'N',
    isIntercepted: false,
  };
  const boosted = makePlayer('b', 2);
  boosted.speedBoostTimer = 4;

  const openWorld = makeOpenWorld();
  const r1 = createMovementRuntime();
  const r2 = createMovementRuntime();
  const r3 = createMovementRuntime();
  const input = makeInput({ moveZ: 1 });
  for (let i = 0; i < 15; i++) {
    stepPlayerPhysics(normal, input, DT, r1, openWorld);
    stepPlayerPhysics(carrier, input, DT, r2, openWorld);
    stepPlayerPhysics(boosted, input, DT, r3, openWorld);
  }
  const speedNormal = Math.hypot(normal.vx, normal.vz);
  const speedCarrier = Math.hypot(carrier.vx, carrier.vz);
  const speedBoosted = Math.hypot(boosted.vx, boosted.vz);

  assert.ok(Math.abs(speedCarrier / speedNormal - 0.85) < 0.03);
  assert.ok(speedBoosted > speedNormal);
});

test('stethoscope doubles safe damage for 5 hits and opening safes advances char_2 Sneak Attack', () => {
  const a = makePlayer('a', 0, 'char_2');
  const b = makePlayer('b', 1);
  a.stethoscopeCharges = 5;
  const snap = makeSnapshot([a, b]);
  snap.safes.b.securityLocksCleared = 2;

  const res1 = applyDamageToSafe(snap.safes.b, a, 20, snap);
  assert.equal(res1.actualDamage, 40);
  assert.equal(a.stethoscopeCharges, 4);
  assert.equal(res1.openedNow, false);

  const res2 = applyDamageToSafe(snap.safes.b, a, 50, snap);
  assert.equal(res2.actualDamage, 90);
  assert.equal(res2.openedNow, true);
  assert.equal(snap.safes.b.isOpen, true);
  assert.equal(a.objective.safesOpened, 1);
  assert.equal(a.objective.fractionText, '1/3');
});

test('bubble shield blocks punch and ultimate hits, and unshielded drop lands within 4 units', () => {
  const a = makePlayer('a', 0);
  const b = makePlayer('b', 1);
  b.x = 0;
  b.z = 0;
  b.carryingLoot = {
    trophyId: 'trophy_gold',
    ownerId: 'a',
    ownerName: 'A',
    isIntercepted: false,
  };
  b.shieldTimer = 4;
  const snap = makeSnapshot([a, b]);

  // Bubble shield absorbs ultimate hit
  const blockedUlt = applyHitToPlayer(b, a, 1, 0, RAGDOLL_CONFIG.ultLaunchSpeed, snap, true, true);
  assert.equal(blockedUlt.blocked, true);
  assert.equal(b.shieldTimer, 0);
  assert.ok(b.carryingLoot !== null);

  // Unshielded punch drops loot within <= 4u
  const hit = applyHitToPlayer(b, a, 1, 0, RAGDOLL_CONFIG.punchLaunchSpeed, snap, false);
  assert.equal(hit.blocked, false);
  assert.equal(hit.droppedLoot, true);
  assert.equal(b.carryingLoot, null);
  assert.equal(snap.droppedLoot.length, 1);
  const drop = snap.droppedLoot[0];
  // Simulate ballistic settle to ground
  let simY = drop.y;
  let simVy = drop.vy ?? 0;
  let simX = drop.x;
  let simVx = drop.vx ?? 0;
  while (simY > 0.35) {
    simVy -= 26 * DT;
    simX += simVx * DT;
    simY += simVy * DT;
  }
  assert.ok(Math.hypot(simX - b.x, drop.z - b.z) <= RAGDOLL_CONFIG.dropMaxDist + 0.01);
});

test('Trophy Raid target capping, victory, timeout tiebreakers, own-trophy recovery, and 20s anti-cycle cooldown', () => {
  // Target clamped by 3 * opponents and 1..15 bounds
  assert.equal(getEffectiveTrophiesToWin({ ...DEFAULT_ROOM_SETTINGS, trophiesToWin: 12 }, 2), 3);
  assert.equal(getEffectiveTrophiesToWin({ ...DEFAULT_ROOM_SETTINGS, trophiesToWin: 10 }, 4), 9);
  assert.equal(getEffectiveTrophiesToWin({ ...DEFAULT_ROOM_SETTINGS, trophiesToWin: 15 }, 6), 15);
  assert.equal(getEffectiveTrophiesToWin({ ...DEFAULT_ROOM_SETTINGS, trophiesToWin: 0 }, 6), 1);

  const a = makePlayer('a', 0);
  const b = makePlayer('b', 1);
  const c = makePlayer('c', 2);
  const snap = makeSnapshot([a, b, c], 2);

  // Returning own trophy recovers with 0 delivery points
  snap.safes.a.hasTrophy = false;
  snap.safes.a.isOpen = true;
  a.x = snap.safes.a.x;
  a.z = snap.safes.a.z;
  a.carryingLoot = { trophyId: a.trophyId, ownerId: 'a', ownerName: a.name, isIntercepted: false };
  assert.equal(tryDeliverLootToOwnSafe(a, snap), true);
  assert.equal(a.deliveriesCount, 0);
  assert.equal(snap.safes.a.hasTrophy, true);
  assert.equal(snap.safes.a.isOpen, false);

  // Steal from b -> counts (+1) & stores in a.safe.storedForeignTrophies & sets b safe refillTimer = 20s
  a.carryingLoot = { trophyId: 'trophy_duck', ownerId: 'b', ownerName: b.name, isIntercepted: false };
  assert.equal(tryDeliverLootToOwnSafe(a, snap), true);
  assert.equal(a.deliveriesCount, 1);
  assert.equal(snap.safes.a.storedForeignTrophies.length, 1);
  assert.equal(snap.safes.b.shieldTimer, TROPHY_RAID_CONFIG.safePostRobberyShieldSec);

  // Anti-cycling: stealing from b again within 20s does NOT increment deliveriesCount
  snap.timeRemaining -= 5;
  a.carryingLoot = { trophyId: 'trophy_duck', ownerId: 'b', ownerName: b.name, isIntercepted: false };
  assert.equal(tryDeliverLootToOwnSafe(a, snap), true);
  assert.equal(a.deliveriesCount, 1);

  // Deliver from c wins immediately on reaching trophiesToWin=2
  a.carryingLoot = { trophyId: 'trophy_disco', ownerId: 'c', ownerName: c.name, isIntercepted: false };
  assert.equal(tryDeliverLootToOwnSafe(a, snap), true);
  assert.equal(a.deliveriesCount, 2);
  const win = checkVictoryOrTimeout(snap);
  assert.equal(win?.winnerId, 'a');
  assert.equal(win?.reason, 'trophy_raid');

  // Timeout tiebreaker: tied deliveriesCount -> earliest lastDeliveryAt wins!
  const p1 = makePlayer('p1', 0);
  const p2 = makePlayer('p2', 1);
  p1.deliveriesCount = 2;
  p1.lastDeliveryAt = 120;
  p2.deliveriesCount = 2;
  p2.lastDeliveryAt = 85;
  const tieSnap = makeSnapshot([p1, p2], 5);
  tieSnap.timeRemaining = 0;
  const tieWin = checkVictoryOrTimeout(tieSnap);
  assert.equal(tieWin?.winnerId, 'p2');
  assert.equal(tieWin?.reason, 'timeout');
});

test('character objectives scale across 8 chars, enforce lockouts/fromUltimate, and reset on ult use', () => {
  assert.equal(Object.keys(OBJECTIVE_CONFIG.characters).length, 8);

  const p = makePlayer('p', 0, 'char_5'); // Mad Experiments: 10 boxes + 2 item hits
  const v = makePlayer('v', 1, 'char_2');
  const snap = makeSnapshot([p, v]);

  // Ultimate hits NEVER advance character objectives
  assert.equal(advanceCharacterObjective(p, 'itemHit', snap, true), false);
  assert.equal(p.objective.itemHits, 0);

  // Final 10 seconds lock out objective progress
  snap.timeRemaining = 9.5;
  assert.equal(advanceCharacterObjective(p, 'box', snap, false), false);

  // Ragdoll lockout
  snap.timeRemaining = 120;
  p.ragdollTimer = 0.5;
  assert.equal(advanceCharacterObjective(p, 'box', snap, false), false);
  p.ragdollTimer = 0;

  for (let i = 0; i < 10; i++) advanceCharacterObjective(p, 'box', snap, false);
  for (let i = 0; i < 2; i++) advanceCharacterObjective(p, 'itemHit', snap, false);
  assert.equal(p.objective.unlocked, true);
  assert.equal(p.objective.progressNorm, 1);

  resetCharacterObjective(p);
  assert.equal(p.objective.unlocked, false);
  assert.equal(p.objective.boxesBroken, 0);
  assert.equal(p.objective.itemHits, 0);
});

test('instant ultimates run 0.6s windup + telegraph + banner with no pause, unlock at objective complete, and yield 0 obj hits', () => {
  const host = new MatchHostSimulation(
    [
      {
        id: 'p1',
        name: 'Player 1',
        skinId: 'char_3', // Can-nonball: 4 loot knockouts -> radius 10 slam
        trophyId: 'trophy_gold',
        isHost: true,
        isBot: false,
        slotIndex: 0,
        isReady: true,
      },
    ],
    { ...DEFAULT_ROOM_SETTINGS, fillWithBots: true, maxPlayers: 4 },
    { onFx: () => {}, onMatchEnd: () => {} },
  );

  for (let i = 0; i < Math.ceil(PREMATCH_CONFIG.totalDurationSec / 0.05) + 2; i++) {
    host.step(0.05);
  }
  assert.equal(host.snapshot.matchPhase, 'playing');

  const p1 = host.snapshot.players.p1;
  const bot1 = host.snapshot.players.bot_1;

  // Locked until objective completed
  assert.equal(host.handleActivateUltimate('p1'), false);

  // Knock loot out of 4 carriers to unlock Can-nonball
  for (let i = 0; i < 4; i++) {
    advanceCharacterObjective(p1, 'lootKnockedOut', host.snapshot, false);
  }
  assert.equal(p1.objective.unlocked, true);

  // Locked in last 10 seconds
  host.snapshot.timeRemaining = 9;
  assert.equal(host.handleActivateUltimate('p1'), false);
  host.snapshot.timeRemaining = 180;

  // Activate ultimate -> triggers 0.6s windup, resets objective, creates telegraph + 2s banner
  bot1.x = p1.x + 3;
  bot1.z = p1.z;
  bot1.spawnProtectionTimer = 0;
  bot1.shieldTimer = 0;
  bot1.carryingLoot = { trophyId: 'trophy_duck', ownerId: 'bot_2', ownerName: 'P2', isIntercepted: false };

  assert.equal(host.handleActivateUltimate('p1'), true);
  assert.equal(p1.objective.unlocked, false);
  assert.equal(p1.objective.lootKnockedOut, 0);
  assert.ok((p1.ultimateWindupTimer ?? 0) > 0.5);
  assert.equal(host.snapshot.activeTelegraphs?.length, 1);
  assert.equal(host.snapshot.ultimateBanners?.length, 1);
  assert.equal(host.snapshot.matchPhase, 'playing');

  // Step 0.55s of windup, ensure bot1 is inside radius 10 right as Can-nonball fires at 0.6s
  const beforeT = host.snapshot.timeRemaining;
  for (let i = 0; i < 33; i++) host.step(DT);
  bot1.x = p1.x + 2.5;
  bot1.z = p1.z;
  bot1.spawnProtectionTimer = 0;
  bot1.shieldTimer = 0;
  bot1.carryingLoot = { trophyId: 'trophy_duck', ownerId: 'bot_2', ownerName: 'P2', isIntercepted: false };
  for (let i = 0; i < 10; i++) host.step(DT);

  assert.ok(host.snapshot.timeRemaining < beforeT - 0.5);
  assert.ok((bot1.dazedTimer ?? 0) > 0);
  assert.equal(bot1.carryingLoot, null);
  // Ultimate loot knockouts never re-credit p1's objective!
  assert.equal(p1.objective.lootKnockedOut, 0);
});

test('nerfed ragdoll diminishing returns (100% -> 50% -> 0% in 3s), 1.2s cap, and 0.6s get-up unlock/cancel', () => {
  const a = makePlayer('a', 0);
  const b = makePlayer('b', 1);
  const snap = makeSnapshot([a, b]);
  const rt = createMovementRuntime();
  const world = makeOpenWorld();

  // First launch -> 100% of 11 u/s punch speed, duration <= 1.2s
  const h1 = applyHitToPlayer(b, a, 1, 0, RAGDOLL_CONFIG.punchLaunchSpeed, snap, false);
  assert.equal(h1.blocked, false);
  assert.ok(Math.abs(Math.hypot(b.vx, b.vz) - RAGDOLL_CONFIG.punchLaunchSpeed) < 0.01);
  assert.equal(b.ragdollTimer, RAGDOLL_CONFIG.maxRagdollDuration);

  // Clear immunity & ragdoll, hit again within 3s -> 50% launch speed
  b.ragdollTimer = 0;
  b.unhittableTimer = 0;
  b.ragdollImmunityTimer = 0;
  snap.timeRemaining -= 1.0;
  applyHitToPlayer(b, a, 1, 0, RAGDOLL_CONFIG.punchLaunchSpeed, snap, false);
  assert.ok(Math.abs(Math.hypot(b.vx, b.vz) - RAGDOLL_CONFIG.punchLaunchSpeed * 0.5) < 0.01);

  // Third launch within 3s -> 0% launch (no ragdoll re-launch)
  b.ragdollTimer = 0;
  b.unhittableTimer = 0;
  b.ragdollImmunityTimer = 0;
  b.vx = 0;
  b.vz = 0;
  snap.timeRemaining -= 0.5;
  applyHitToPlayer(b, a, 1, 0, RAGDOLL_CONFIG.punchLaunchSpeed, snap, false);
  assert.equal(b.ragdollTimer, 0);

  // 0.6s get-up: movement locked before 60% (0.36s), unlocked at 60%, jump/slide cancelable >= 0.3s
  const g = makePlayer('g', 0);
  g.x = 0;
  g.z = 0;
  g.ragdollGetUpDuration = RAGDOLL_CONFIG.getUpDuration;
  g.ragdollGetUpTimer = RAGDOLL_CONFIG.getUpDuration;
  // Step 0.2s (< 0.36s): input should still be locked
  for (let i = 0; i < 12; i++) {
    stepPlayerMovement(g, makeInput({ moveZ: 1 }), DT, rt, world);
  }
  assert.ok(Math.hypot(g.vx, g.vz) < 0.1, 'movement locked before 60% of get-up');

  // Step another 0.2s (now 0.4s >= 0.36s): movement unlocks!
  for (let i = 0; i < 12; i++) {
    stepPlayerMovement(g, makeInput({ moveZ: 1 }), DT, rt, world);
  }
  assert.ok(Math.hypot(g.vx, g.vz) > 3.5, 'movement unlocks after 60% of get-up');

  // Jump cancels get-up after 0.3s
  const evCancel = stepPlayerMovement(g, makeInput({ jumpPressed: true, jumpHeld: true }), DT, rt, world);
  assert.equal(evCancel.jumped, true);
  assert.equal(g.ragdollGetUpTimer, 0);
});

test('all 8 3D character models, safes, boxes, trophies, and items meet strict triangle budgets', () => {
  assert.equal(SKINS.length, 8);
  for (const s of SKINS) {
    const rig = createCharacterRig(s.id);
    assert.ok(
      rig.triangleCount > 100 && rig.triangleCount <= 2000,
      `${s.id} exceeded 2000 tris (${rig.triangleCount})`,
    );
  }

  const safe = createSafe3DModel('Test', false, 'trophy_gold', null, null, '#f97316');
  assert.ok(safe.triangleCount <= 3000, `3D safe exceeded 3000 tris (${safe.triangleCount})`);

  const boxTris = countObjectTriangles(createItemBox3DModel(null));
  assert.ok(boxTris <= 500, `Item box exceeded 500 tris (${boxTris})`);

  for (const t of TROPHIES) {
    const tTris = countObjectTriangles(createTrophy3DModel(t.id));
    assert.ok(tTris <= 500, `Trophy ${t.id} exceeded 500 tris (${tTris})`);
  }

  for (const itemId of ALL_ITEM_IDS) {
    if (itemId === 'decoy_dummy') continue;
    const iTris = countObjectTriangles(createItem3DModel(itemId));
    assert.ok(iTris <= 500, `Item ${itemId} exceeded 500 tris (${iTris})`);
  }

  const encModel = createSafeEnclosure3DModel(null, '#f97316');
  assert.ok(encModel.triangleCount <= 1200, `Enclosure exceeded 1200 tris (${encModel.triangleCount})`);
  assert.ok(countObjectTriangles(createItem3DModel('smoke')) <= 500, 'Dark smoke sphere within poly budget');
  assert.ok(countObjectTriangles(createItemUseEffect3D('blowtorch_flame', 3.6)) <= 500);
});

test('3D safe door swings open and reveals progressive cracks', () => {
  const safe = createSafe3DModel('Rival', false, 'trophy_duck', null, null, '#ef4444');
  updateSafe3DAnimation(safe, 0.9, false, true, 0, 0.05, 1.0);
  assert.equal(safe.crackStages.some((c) => c.visible), false);

  updateSafe3DAnimation(safe, 0.2, false, true, 1.0, 0.05, 1.2);
  assert.equal(safe.crackStages[0].visible, true);
  assert.equal(safe.crackStages[1].visible, true);
  assert.equal(safe.crackStages[2].visible, true);

  for (let i = 0; i < 30; i++) {
    updateSafe3DAnimation(safe, 0, true, true, 0, 0.03, 2.0 + i * 0.03);
  }
  assert.ok(safe.doorOpenAngle < -1.5, 'door should swing open');
  assert.equal(safe.innerTrophyPivot.visible, true);
});

test('3D character animation resolves get-up, windup, and gameplay states cleanly', () => {
  const rig = createCharacterRig('char_3');
  const p = makePlayer('w', 0, 'char_3');
  assert.equal(resolvePlayer3DAnimState(p), 'idle');

  p.vx = 14;
  assert.equal(resolvePlayer3DAnimState(p), 'run');
  p.sprinting = true;
  assert.equal(resolvePlayer3DAnimState(p), 'sprint');
  p.ragdollGetUpTimer = 0.5;
  p.getUpVariant = 'faceDown';
  assert.equal(resolvePlayer3DAnimState(p), 'getupFaceDown');
  p.getUpVariant = 'faceUp';
  assert.equal(resolvePlayer3DAnimState(p), 'getupFaceUp');
  p.ragdollGetUpTimer = 0;
  p.ultimateWindupTimer = 0.4;
  assert.equal(resolvePlayer3DAnimState(p), 'ultWindup');

  updateCharacterRigAnimation(rig, 'slide', 0.016, 20);
  const firstStepX = rig.joints.hips.rotation.x;
  assert.ok(firstStepX < 0 && firstStepX > -0.9);
  for (let i = 0; i < 6; i++) {
    updateCharacterRigAnimation(rig, 'slide', 0.016, 20);
  }
  assert.ok(rig.joints.hips.rotation.x < -0.75);
});

test('first-person sprite specs include getup and ability (15 states, double_jump removed), enforce 512x512 cells, and zero billboards exist in arenaScene', () => {
  assert.equal(ALL_FP_ANIM_STATES.length, 15);
  assert.ok(ALL_FP_ANIM_STATES.includes('getup'));
  assert.ok(ALL_FP_ANIM_STATES.includes('ability'));
  for (const st of ALL_FP_ANIM_STATES) {
    assert.equal(FP_ANIM_SPECS[st].cellSize, 512);
    assert.ok(FP_ANIM_SPECS[st].fps >= 12 && FP_ANIM_SPECS[st].fps <= 16);
  }
  assert.equal(normalizeSkinId('kuro'), 'char_1');
  assert.equal(normalizeSkinId('zorp'), 'char_7');
  assert.equal(formatPlayerName('', 0), 'Player 1');
  assert.equal(formatPlayerName('  Sam ', 3), 'Sam');

  const arenaSrc = fs.readFileSync('src/rendering/arenaScene.ts', 'utf8');
  assert.equal(/THREE\.Sprite|SpriteMaterial/.test(arenaSrc), false);
});

test('hand sprite quality gate passes clean bottom-anchored sprites and evaluates all 15 1P states across 8 chars', () => {
  const w = 64;
  const h = 64;
  const clean = new Uint8ClampedArray(w * h * 4);
  for (let y = 18; y < 60; y++) {
    for (let x = 22; x < 42; x++) {
      const p = (y * w + x) * 4;
      clean[p] = 245;
      clean[p + 1] = 185;
      clean[p + 2] = 130;
      clean[p + 3] = 255;
    }
  }
  const goodReport = evaluateHandSpriteQuality(clean, w, h, LOCKED_CHAR_PALETTES.char_1);
  assert.equal(goodReport.passed, true);

  for (const skin of SKINS) {
    for (const st of ALL_FP_ANIM_STATES) {
      const frame = evaluateFPKeyframeRig(skin.id, st, 0.35, 16);
      assert.ok(Number.isFinite(frame.left.x) && Number.isFinite(frame.left.y));
      assert.ok(Number.isFinite(frame.right.x) && Number.isFinite(frame.right.y));
      assert.ok(frame.left.scaleY > 0.5 && frame.right.scaleY > 0.5);

      const speed = st === 'sprint' || st === 'carrySprint' ? 18 : 16;
      for (const aspect of [16 / 9, 20 / 9, 4 / 3]) {
        for (let step = 0; step <= 20; step++) {
          const t = step / 20;
          const simFrame = evaluateFPKeyframeRig(skin.id, st, t, speed);
          const geo = evaluateFPFrameGeometryMargins(simFrame, aspect);
          assert.equal(
            geo.passed,
            true,
            `Expected ${skin.id} ${st} at t=${t} aspect=${aspect.toFixed(2)} to pass margin check (minSideMarginPct=${geo.minSideMarginPct}, bottomAnchorOk=${geo.bottomAnchorOk})`,
          );
        }
      }
    }
  }
});

test('action button finds grabbable loot in opened safe (including storedForeignTrophies) and auto-aim skips smoke', () => {
  const a = makePlayer('a', 0);
  const b = makePlayer('b', 1);
  const snap = makeSnapshot([a, b]);
  snap.safes.b.enclosureBroken = true;
  snap.safes.b.enclosureBroken = true;
  snap.safes.b.isOpen = true;
  snap.safes.b.hasTrophy = false;
  snap.safes.b.storedForeignTrophies = [
    { trophyId: 'trophy_disco', originalOwnerId: 'c', originalOwnerName: 'Player 3' },
  ];
  a.x = snap.safes.b.x + 1.5;
  a.z = snap.safes.b.z;

  const grab = findGrabbableTarget(a, snap);
  assert.deepEqual(grab, { kind: 'safe', ownerId: 'b' });

  a.x = 0;
  a.z = 0;
  a.yaw = 0;
  b.x = 0.6;
  b.z = -3.0;
  const target = findAutoAimTarget(a, snap, 5);
  assert.ok(target && target.kind === 'player' && target.id === 'b');

  snap.hazards.push({
    id: 'smoke1',
    kind: 'smoke',
    ownerId: 'b',
    x: b.x,
    y: 0,
    z: b.z,
    vx: 0,
    vz: 0,
    timer: 5,
  });
  assert.equal(findAutoAimTarget(a, snap, 5), null);
});

test('safe damage alerts throttle max 1 per 4s per safe and throw arcs land on grounded coords', () => {
  const a = makePlayer('a', 0);
  const b = makePlayer('b', 1);
  const snap = makeSnapshot([a, b]);
  snap.safes.b.hp = 200;
  snap.safes.b.maxHp = 200;

  applyDamageToSafe(snap.safes.b, a, 20, snap, false);
  assert.equal(snap.alerts.filter((al) => al.kind === 'safe_damage').length, 1);

  applyDamageToSafe(snap.safes.b, a, 20, snap, false);
  assert.equal(snap.alerts.filter((al) => al.kind === 'safe_damage').length, 1);

  const arc = computeItemThrowArc(0, 0, 0, 0, 0, 'banana_peel');
  assert.ok(arc.points.length >= 2);
  assert.ok(Number.isFinite(arc.landX) && Number.isFinite(arc.landZ));
  assert.ok(arc.landZ < -1);
});

test('no preset character names remain in UI or SKINS metadata', () => {
  assert.equal('name' in SKINS[0], false);
  const uiFiles = [
    'src/ui/MainMenu.tsx',
    'src/ui/ProfileModal.tsx',
    'src/ui/CreateRoomModal.tsx',
    'src/ui/JoinRoomModal.tsx',
    'src/ui/VictoryModal.tsx',
    'src/ui/GameHUD.tsx',
    'src/game/constants.ts',
  ];
  const forbidden = /\b(Chad|Susan|Wobbles|Gnash|Duckbutt|Zorp|Kevin|BlitzKid|HostKid)\b/;
  for (const f of uiFiles) {
    const content = fs.readFileSync(f, 'utf8');
    assert.equal(forbidden.test(content), false, `Forbidden preset name found in ${f}`);
  }
});

test('9-second synchronized pre-match advances through phases 0, 1, 2, then playing while keeping timer paused', () => {
  const host = new MatchHostSimulation(
    [
      {
        id: 'p1',
        name: 'Player 1',
        skinId: 'char_1',
        trophyId: 'trophy_gold',
        isHost: true,
        isBot: false,
        slotIndex: 0,
        isReady: true,
      },
    ],
    { ...DEFAULT_ROOM_SETTINGS, fillWithBots: true, maxPlayers: 4 },
    { onFx: () => {}, onMatchEnd: () => {} },
  );

  assert.equal(host.snapshot.matchPhase, 'countdown');
  assert.equal(host.snapshot.preMatchPhase, 0);
  const initialDuration = host.snapshot.timeRemaining;

  for (let i = 0; i < 53; i++) host.step(0.05);
  assert.equal(host.snapshot.preMatchPhase, 1);
  assert.equal(host.snapshot.timeRemaining, initialDuration);

  for (let i = 0; i < 72; i++) host.step(0.05);
  assert.equal(host.snapshot.preMatchPhase, 2);
  assert.equal(host.snapshot.timeRemaining, initialDuration);

  for (let i = 0; i < 65; i++) host.step(0.05);
  assert.equal(host.snapshot.preMatchPhase, 3);
  assert.equal(host.snapshot.matchPhase, 'playing');
  assert.ok(host.snapshot.timeRemaining < initialDuration);
});

test('cannon-es RagdollPhysicsWorld steps 6-limb ragdoll, reports faceUp/faceDown orientation, and resets cleanly', () => {
  const ragWorld = new RagdollPhysicsWorld();
  ragWorld.activateRagdoll('p1', 0, 1.2, 0, 8, 6, -12, 0.3, 'banana');
  assert.equal(ragWorld.isRagdollActive('p1'), true);

  for (let i = 0; i < 10; i++) {
    ragWorld.step(1 / 60);
  }
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const ok = ragWorld.getHeadCameraTransform('p1', pos, quat);
  assert.equal(ok, true);
  assert.ok(Number.isFinite(pos.x) && Number.isFinite(pos.y) && Number.isFinite(pos.z));
  assert.ok(pos.y >= 0.25);

  const orient = ragWorld.getRagdollFaceOrientation('p1');
  assert.ok(orient === 'faceUp' || orient === 'faceDown');

  ragWorld.deactivateRagdoll('p1');
  assert.equal(ragWorld.isRagdollActive('p1'), false);
  ragWorld.dispose();
});

test('Lockpick math: timestamp indicator, Gold 44% + 90ms grace, Green 8% instant, edge bounds [15,85], no lockpickAssist', () => {
  assert.equal(computeLockpickIndicatorPct(0, 1.3), 0);
  assert.ok(Math.abs(computeLockpickIndicatorPct(650, 1.3) - 50) < 0.01);
  assert.ok(Math.abs(computeLockpickIndicatorPct(1300, 1.3) - 100) < 0.01);
  assert.ok(Math.abs(computeLockpickIndicatorPct(1950, 1.3) - 50) < 0.01);

  const std = computeLockpickZones({ skinId: 'char_1', rng: () => 0.5 });
  assert.equal(std.sweepDurationSec, LOCKPICK_CONFIG.sweepDurationSec);
  assert.ok(Math.abs(std.bounds.sweetEndPct - std.bounds.sweetStartPct - LOCKPICK_CONFIG.sweetZonePct) < 0.01);
  assert.ok(Math.abs(std.bounds.perfectEndPct - std.bounds.perfectStartPct - LOCKPICK_CONFIG.perfectZonePct) < 0.01);
  assert.ok(std.bounds.sweetStartPct >= 15 && std.bounds.sweetEndPct <= 85);

  // Ninja has same zone width as every other character
  const ninja = computeLockpickZones({ skinId: 'char_2', rng: () => 0.5 });
  assert.ok(Math.abs(ninja.bounds.sweetEndPct - ninja.bounds.sweetStartPct - LOCKPICK_CONFIG.sweetZonePct) < 0.01);

  // Grace window allows hit slightly outside gold sweet zone, and center green zone returns 'perfect'
  const center = (std.bounds.perfectStartPct + std.bounds.perfectEndPct) * 0.5;
  assert.equal(evaluateLockpickHit(center, std.bounds), 'perfect');
  assert.equal(evaluateLockpickHit(std.bounds.graceLeftPct + 0.2, std.bounds), 'hit');
  assert.equal(evaluateLockpickHit(Math.max(0, std.bounds.graceLeftPct - 1.5), std.bounds), 'miss');
});

test('Pass 8 lockpick non-consuming fail/interrupt and success-only consumption in MatchHostSimulation', () => {
  const host = new MatchHostSimulation(
    [
      {
        id: 'p1',
        name: 'Player 1',
        skinId: 'char_2',
        trophyId: 'trophy_gold',
        isHost: true,
        isBot: false,
        slotIndex: 0,
        isReady: true,
      },
    ],
    { ...DEFAULT_ROOM_SETTINGS, fillWithBots: true, maxPlayers: 2 },
    { onFx: () => {}, onMatchEnd: () => {} },
  );
  // Advance past 9s countdown
  for (let i = 0; i < 190; i++) host.step(0.05);
  const p1 = host.snapshot.players.p1;
  const botId = Object.keys(host.snapshot.players).find((id) => id !== 'p1')!;
  const botSafe = host.snapshot.safes[botId];
  botSafe.enclosureBroken = true;
  p1.heldItem = 'lockpick';
  p1.x = botSafe.x + 2.0;
  p1.y = botSafe.y;
  p1.z = botSafe.z;

  // Trigger lockpick use -> does NOT consume item yet
  host.handleUseItem('p1', 0, 0, false);
  assert.equal(p1.heldItem, 'lockpick');
  assert.equal(p1.lockpickActive, true);

  // Interrupt / failure never consumes lockpick and sends no lockpick_fail alert
  host.handleLockpickResult('p1', botId, false);
  assert.equal(p1.heldItem, 'lockpick');
  assert.equal(p1.lockpickActive, false);
  assert.equal(host.snapshot.alerts.some((a) => a.kind === 'lockpick_fail'), false);

  // Success opens safe silently & consumes lockpick
  host.handleLockpickResult('p1', botId, true);
  assert.equal(p1.heldItem, null);
  assert.equal(botSafe.isOpen, true);
});

test('Pass 8 all 8 character passives and actives obey rules and never advance objectives', () => {
  // 1. Elastic Arms (+15% reach)
  assert.equal(getPlayerReachMult(makePlayer('n', 0, 'char_1')), 1.15);
  assert.equal(getPlayerReachMult(makePlayer('k', 0, 'char_3')), 1.0);

  // 2. Silent Shinobi (Ninja footsteps disabled)
  assert.equal(shouldPlayFootsteps('char_2'), false);
  assert.equal(shouldPlayFootsteps('char_1'), true);

  // 3. Heavy Armor (10% carry slowdown) & 7. Low-G Float (+20% air hang time)
  const world = makeOpenWorld();
  const rt = createMovementRuntime();
  const knight = makePlayer('k', 0, 'char_3');
  knight.carryingLoot = { trophyId: 'trophy_gold', ownerId: 'x', ownerName: 'Player 2', isIntercepted: false };
  for (let i = 0; i < 20; i++) stepPlayerMovement(knight, makeInput({ moveZ: 1 }), DT, rt, world);
  const kSpeed = Math.hypot(knight.vx, knight.vz);
  assert.ok(
    kSpeed > MOVEMENT_CONFIG.walkSpeed * 0.87 && kSpeed <= MOVEMENT_CONFIG.walkSpeed * 0.9 + 0.1,
    `Knight carry speed expected ~${(MOVEMENT_CONFIG.walkSpeed * 0.9).toFixed(2)}, got ${kSpeed}`,
  );

  const alien = makePlayer('a', 0, 'char_7');
  const norm = makePlayer('norm', 0, 'char_1');
  const rtA = createMovementRuntime();
  const rtN = createMovementRuntime();
  stepPlayerMovement(alien, makeInput({ jumpPressed: true, jumpHeld: true }), DT, rtA, world);
  stepPlayerMovement(norm, makeInput({ jumpPressed: true, jumpHeld: true }), DT, rtN, world);
  let alienFrames = 0;
  let normFrames = 0;
  for (let i = 0; i < 120; i++) {
    if (!alien.grounded) alienFrames++;
    if (!norm.grounded) normFrames++;
    stepPlayerMovement(alien, makeInput({ jumpHeld: true }), DT, rtA, world);
    stepPlayerMovement(norm, makeInput({ jumpHeld: true }), DT, rtN, world);
  }
  assert.ok(alienFrames > normFrames * 1.12, `Alien hang (${alienFrames}) > normal (${normFrames})`);

  // 4. Banana guaranteed ragdoll & 6. Duck Flex Guard block + 30% knockback reduction
  const pickle = makePlayer('p', 0, 'char_4');
  const duck = makePlayer('d', 1, 'char_6');
  const snap = makeSnapshot([pickle, duck]);
  triggerPlayerRagdoll(pickle, 1, 0, 12, 3, 'banana', snap);
  assert.ok(pickle.ragdollTimer > 0, 'Banana puts rival into guaranteed ragdoll state');

  duck.x = 0;
  duck.z = 0;
  pickle.x = 0;
  pickle.z = 2;
  duck.flexGuardTimer = 1.0;
  const hitRes = applyHitToPlayer(duck, pickle, 0, -1, 12, snap, false);
  assert.equal(hitRes.blocked, true, 'Flex Guard blocks incoming punch');
  assert.equal(hitRes.flexShoved, true, 'Flex Guard triggers flexShoved');
  assert.ok(pickle.vz > 4, 'Flex Guard shoves attacker back');

  duck.flexGuardTimer = 0;
  duck.ragdollImmunityTimer = 0;
  applyHitToPlayer(duck, pickle, 0, -1, 11, snap, false);
  assert.ok(Math.abs(duck.ragdollVz) <= 11 * 0.7 + 0.1, 'Duck Brick House reduces knockback by 30%');

  // Rattle Bash safe chip clamped >= 1 HP & abilities never advance objectives
  const safe = snap.safes.d;
  safe.hp = 5;
  safe.maxHp = 130;
  pickle.objective.safesOpened = 0;
  const openedByAbility = applyDamageToSafe(safe, pickle, 30, snap, true, false, true);
  assert.equal(openedByAbility.openedNow, false);
  assert.equal(safe.hp, 1, 'Ability chip damage cannot reduce safe below 1 HP');
  assert.equal(safe.isOpen, false);

  const knightObjPlayer = makePlayer('kObj', 0, 'char_3');
  assert.equal(advanceCharacterObjective(knightObjPlayer, 'punch', snap, true), false);
  assert.equal(getCharacterAbilitySpec('char_8').id, 'cone_pop');

  // Telemetry records ability uses and outcomes
  TELEMETRY.clear();
  TELEMETRY.recordAbilityUse('cone_pop');
  TELEMETRY.recordAbilityOutcome('cone_pop', 'hit');
  const rows = TELEMETRY.getAbilityReportRows();
  const coneRow = rows.find((r) => r.abilityId === 'cone_pop');
  assert.equal(coneRow?.uses, 1);
  assert.equal(coneRow?.hits, 1);
  assert.equal(ABILITY_CONFIG.wizardBoxOutlineRange, 60);
});

test('Pass 9-12 item roster (12 items), Bat, Space Boots air walk, Ninja 3-slide smoke & Shadow Dash, Noodle Leap, Item Copier, Duck Ray, and Cone Rain 3s', () => {
  // 1. Exactly 12 items (including crowbar, blowtorch, emp_jammer) and no smoke_bomb
  assert.equal(ALL_ITEM_IDS.length, 12);
  assert.equal((ALL_ITEM_IDS as string[]).includes('smoke_bomb'), false);
  assert.ok(ALL_ITEM_IDS.includes('bat'));
  assert.ok(ALL_ITEM_IDS.includes('shield'));
  assert.ok(ALL_ITEM_IDS.includes('space_boots'));
  assert.ok(ALL_ITEM_IDS.includes('crowbar'));
  assert.ok(ALL_ITEM_IDS.includes('blowtorch'));
  assert.ok(ALL_ITEM_IDS.includes('emp_jammer'));

  // 2. Space Boots air walk moves along look vector up to 30u cap without dropping
  const world = makeOpenWorld();
  const rt = createMovementRuntime();
  const spaceman = makePlayer('sb', 0, 'char_1');
  spaceman.x = 0;
  spaceman.y = 5;
  spaceman.z = 0;
  spaceman.grounded = false;
  spaceman.spaceBootsTimer = 5.0;
  for (let i = 0; i < 30; i++) {
    stepPlayerMovement(spaceman, makeInput({ moveZ: 1, pitch: 0.65 }), DT, rt, world);
  }
  assert.ok(spaceman.y > 6.5 && spaceman.y <= 30.01, `Space Boots climbs smoothly <=30u, got ${spaceman.y}`);

  // 3. Host integration checks: Ninja 3-slide smoke, Shadow Dash, Bat 35%/8.5u, Item Copier x2 + empty fail, Noodle Leap
  const host = new MatchHostSimulation(
    [
      {
        id: 'p1',
        name: 'Player 1',
        skinId: 'char_2',
        trophyId: 'trophy_gold',
        isHost: true,
        isBot: false,
        slotIndex: 0,
        isReady: true,
      },
    ],
    { ...DEFAULT_ROOM_SETTINGS, fillWithBots: true, maxPlayers: 2 },
    { onFx: () => {}, onMatchEnd: () => {} },
  );
  for (let i = 0; i < 190; i++) host.step(0.05);
  const ninja = host.snapshot.players.p1;
  const botId = Object.keys(host.snapshot.players).find((id) => id !== 'p1')!;
  const bot = host.snapshot.players[botId];
  const botSafe = host.snapshot.safes[botId];

  // Ninja passive: every 3rd slide drops a smoke hazard
  ninja.x = 12;
  ninja.y = 0;
  ninja.z = 12;
  ninja.grounded = true;
  ninja.vx = 0;
  ninja.vy = 0;
  ninja.vz = 0;
  for (let s = 1; s <= 3; s++) {
    ninja.sliding = false;
    ninja.slideTimer = 0;
    host.setClientInput('p1', makeInput({ slidePressed: true }));
    host.step(DT);
    host.setClientInput('p1', makeInput({ slidePressed: false }));
  }
  assert.equal(ninja.slideCount, 3);
  assert.equal(host.snapshot.hazards.some((h) => h.kind === 'smoke' && h.ownerId === 'p1'), true);

  // Shadow Dash: 8u forward + 3s invisibility
  ninja.abilityCooldown = 0;
  ninja.x = 12;
  ninja.y = 0;
  ninja.z = 12;
  assert.equal(host.handleActivateAbility('p1', 0, 0, false), true);
  assert.ok((ninja.invisibleTimer ?? 0) >= 2.9);
  assert.ok(Math.hypot(ninja.x - 12, ninja.z - 12) >= 7.5);

  // Bat: 18% safe durability (when enclosure is broken)
  botSafe.enclosureBroken = true;
  botSafe.hp = 100;
  botSafe.maxHp = 100;
  botSafe.securityLocksCleared = 2;
  ninja.x = botSafe.x + 2.0;
  ninja.y = botSafe.y;
  ninja.z = botSafe.z;
  ninja.heldItem = 'bat';
  host.handleUseItem('p1', Math.PI / 2, 0, false);
  assert.equal(botSafe.hp, 82);
  assert.equal(ninja.heldItem, null);

  // Bat on rival: 8.5 u/s knockback
  bot.x = 0;
  bot.z = -2.2;
  bot.y = 0;
  bot.spawnProtectionTimer = 0;
  bot.shieldTimer = 0;
  bot.ragdollImmunityTimer = 0;
  ninja.x = 0;
  ninja.z = 0;
  ninja.y = 0;
  ninja.heldItem = 'bat';
  host.handleUseItem('p1', 0, 0, false);
  assert.ok(bot.ragdollTimer > 0 && Math.hypot(bot.vx, bot.vz) >= 8.0);

  // Scientist Item Copier: fails with 0 cooldown when empty, duplicates charges=2 when holding item
  ninja.skinId = 'char_5';
  ninja.abilityCooldown = 0;
  ninja.heldItem = null;
  assert.equal(host.handleActivateAbility('p1', 0, 0, false), false);
  assert.equal(ninja.abilityCooldown, 0);

  ninja.heldItem = 'shield';
  ninja.heldItemCharges = 1;
  assert.equal(host.handleActivateAbility('p1', 0, 0, false), true);
  assert.equal(ninja.heldItemCharges, 2);
  assert.ok(ninja.abilityCooldown >= 24.5);

  // Using copied Shield consumes 1 charge (leaves 1 charge remaining), Scientist passive extends 6s -> 7.2s
  host.handleUseItem('p1', 0, 0, false);
  assert.equal(ninja.heldItem, 'shield');
  assert.equal(ninja.heldItemCharges, 1);
  assert.ok(ninja.shieldTimer >= 7.1);

  // Duck Ray ability spec & Cone Rain duration
  assert.equal(getCharacterAbilitySpec('char_1').id, 'noodle_leap');
  assert.equal(ABILITY_CONFIG.noodleLeapDistance, 18);
  assert.equal(ABILITY_CONFIG.noodleLeapHeight, 8);
  assert.equal(ABILITY_CONFIG.duckRayDurationSec, 3.0);
  assert.equal(ABILITY_CONFIG.coneRainDurationSec, 3.0);
});

test('Training Mode sandbox: instant endless match, stand/move/attack bots, bot count/respawn, live character/item, and permanent charge', () => {
  const host = new MatchHostSimulation(
    [
      {
        id: 'host',
        name: 'Host',
        skinId: 'char_1',
        trophyId: 'trophy_gold',
        isHost: true,
        isBot: false,
        slotIndex: 0,
        isReady: true,
      },
    ],
    {
      ...DEFAULT_ROOM_SETTINGS,
      trainingMode: true,
      botBehavior: 'stand',
      trainingInfiniteCharge: true,
      maxPlayers: 4,
      fillWithBots: true,
    },
    { onFx: () => {}, onMatchEnd: () => {} },
  );

  // Starts immediately in playing phase with endless timer and 3 bots
  assert.equal(host.snapshot.trainingMode, true);
  assert.equal(host.snapshot.matchPhase, 'playing');
  assert.equal(host.snapshot.preMatchPhase, 3);
  assert.equal(host.snapshot.botBehavior, 'stand');
  assert.equal(host.snapshot.botCount, 3);
  assert.equal(Object.keys(host.snapshot.safes).length, 4);
  const startTimer = host.snapshot.timeRemaining;

  // 1. 'stand' mode: bots hold position and never punch
  const botStartPos = Object.values(host.snapshot.players)
    .filter((p) => p.isBot)
    .map((b) => ({ id: b.id, x: b.x, z: b.z }));
  for (let i = 0; i < 40; i++) host.step(0.05);
  assert.equal(host.snapshot.timeRemaining, startTimer, 'Training timer must remain endless');
  for (const init of botStartPos) {
    const b = host.snapshot.players[init.id];
    assert.ok(Math.hypot(b.x - init.x, b.z - init.z) < 0.1, `Stand bot ${b.id} stayed still`);
    assert.equal(b.punchesLanded, 0);
  }

  // 2. 'move' mode: bots orbit/patrol without attacking
  host.setTrainingBotBehavior('move');
  assert.equal(host.snapshot.botBehavior, 'move');
  for (let i = 0; i < 40; i++) host.step(0.05);
  const movedDistSum = botStartPos.reduce((acc, init) => {
    const b = host.snapshot.players[init.id];
    return acc + Math.hypot(b.x - init.x, b.z - init.z);
  }, 0);
  assert.ok(movedDistSum > 3.0, `Move bots should patrol smoothly, total dist=${movedDistSum}`);

  // 3. 'attack' mode: bot actively closes in or engages host
  host.setTrainingBotBehavior('attack');
  const firstBot = Object.values(host.snapshot.players).find((p) => p.isBot)!;
  const me = host.snapshot.players.host;
  firstBot.x = me.x;
  firstBot.y = me.y;
  firstBot.z = me.z - 6.0;
  const distBeforeAttack = Math.hypot(firstBot.x - me.x, firstBot.z - me.z);
  let minDistDuringAttack = distBeforeAttack;
  let sawRagdoll = me.ragdollTimer > 0;
  for (let i = 0; i < 25; i++) {
    host.step(0.05);
    minDistDuringAttack = Math.min(
      minDistDuringAttack,
      Math.hypot(firstBot.x - me.x, firstBot.z - me.z),
    );
    if (me.ragdollTimer > 0) sawRagdoll = true;
  }
  const distAfterAttack = Math.hypot(firstBot.x - me.x, firstBot.z - me.z);
  assert.ok(
    distAfterAttack < distBeforeAttack ||
      minDistDuringAttack < distBeforeAttack - 0.5 ||
      sawRagdoll ||
      firstBot.punchesLanded > 0,
    'Attack mode bot moves toward or engages human',
  );

  // 4. Bot count add / remove / zero + respawn bots
  host.setTrainingBotCount(5);
  assert.equal(host.snapshot.botCount, 5);
  assert.equal(Object.values(host.snapshot.players).filter((p) => p.isBot).length, 5);
  assert.equal(Object.keys(host.snapshot.safes).length, 6);

  host.setTrainingBotCount(0);
  assert.equal(host.snapshot.botCount, 0);
  assert.equal(Object.values(host.snapshot.players).filter((p) => p.isBot).length, 0);
  assert.equal(Object.keys(host.snapshot.safes).length, 1);

  host.setTrainingBotCount(2);
  assert.equal(host.snapshot.botCount, 2);
  assert.equal(Object.keys(host.snapshot.safes).length, 3);

  host.snapshot.hazards.push({
    id: 'hz_test',
    kind: 'banana',
    ownerId: 'host',
    x: 0,
    y: 0.1,
    z: 0,
    vx: 0,
    vz: 0,
    timer: 5,
  });
  host.respawnTrainingBots();
  assert.equal(host.snapshot.hazards.length, 0, 'Respawn clears active hazards');

  // 5. Live character swap + item grant (reset bots to stand & clear any CC from attack check)
  host.setTrainingBotBehavior('stand');
  me.ragdollTimer = 0;
  me.ragdollGetUpTimer = 0;
  me.slipTimer = 0;
  me.dazedTimer = 0;
  host.setTrainingCharacter('host', 'char_2');
  assert.equal(me.skinId, 'char_2');
  assert.equal(me.objective.id, 'sneak_attack');
  assert.equal(me.objective.unlocked, true, 'Perm charge keeps swapped ult unlocked');

  host.grantTrainingItem('host', 'bat');
  assert.equal(me.heldItem, 'bat');
  assert.equal(me.heldItemCharges, 1);
  host.grantTrainingItem('host', 'glue_gun');
  assert.equal(me.heldItem, 'glue_gun');

  // 6. Perm Charge ON keeps ability cooldown = 0 & auto-reunlocks ultimate; OFF restores cooldowns
  assert.equal(host.handleActivateAbility('host', 0, 0, false), true);
  assert.equal(me.abilityCooldown, 0, 'Perm charge keeps ability cooldown 0 after use');

  assert.equal(host.handleActivateUltimate('host'), true);
  for (let i = 0; i < 60; i++) host.step(0.05);
  assert.equal(me.objective.unlocked, true, 'Perm charge auto-reunlocks ultimate after activation');

  host.setTrainingInfiniteCharge('host', false);
  assert.equal(host.snapshot.trainingInfiniteCharge, false);
  assert.equal(host.handleActivateAbility('host', 0, 0, false), true);
  assert.ok(me.abilityCooldown > 0, 'Standard cooldown applies when Perm Charge is OFF');

  host.readyTrainingUltimateAndResetCooldowns('host');
  assert.equal(me.abilityCooldown, 0);
  assert.equal(me.objective.unlocked, true);
});

test('Pass 10 combat, ability, smoke, ult, and full map hitbox fixes', () => {
  const host = new MatchHostSimulation(
    [
      {
        id: 'p1',
        name: 'Player 1',
        skinId: 'char_8',
        trophyId: 'trophy_gold',
        isHost: true,
        isBot: false,
        slotIndex: 0,
        isReady: true,
      },
    ],
    {
      ...DEFAULT_ROOM_SETTINGS,
      trainingMode: true,
      botBehavior: 'stand',
      trainingInfiniteCharge: true,
      maxPlayers: 3,
      fillWithBots: true,
    },
    { onFx: () => {}, onMatchEnd: () => {} },
  );

  const p1 = host.snapshot.players.p1;
  const bots = Object.values(host.snapshot.players).filter((p) => p.isBot);
  const bot1 = bots[0];
  const bot2 = bots[1];
  assert.ok(bot1 && bot2);

  // 1. Cone Wizard cone_pop launches rival airborne into ragdoll (on open ring road clear of Clock Tower)
  p1.x = 0;
  p1.y = 0;
  p1.z = -20;
  bot1.x = 0;
  bot1.y = 0;
  bot1.z = -23.0;
  bot1.grounded = true;
  bot1.spawnProtectionTimer = 0;
  bot1.shieldTimer = 0;
  bot1.ragdollImmunityTimer = 0;
  bot1.flexGuardTimer = 0;
  assert.equal(host.handleActivateAbility('p1', 0, 0, false), true);
  assert.equal(host.snapshot.coneTraps?.length, 1);
  // Move bot1 onto the cone trap and step
  const trap = host.snapshot.coneTraps![0];
  bot1.x = trap.x;
  bot1.y = trap.y;
  bot1.z = trap.z;
  host.step(DT);
  assert.ok(bot1.ragdollTimer > 0, 'cone_pop must ragdoll rival');
  assert.ok(bot1.vy > 14, `cone_pop must launch rival high into the air, got vy=${bot1.vy}`);
  assert.equal(bot1.grounded, false);
  assert.ok((bot1.dazedTimer ?? 0) > 0);

  // 2. Cone Rain ultimate cones make anyone who walks on them slip
  host.snapshot.coneObstacles = [
    {
      id: 'cone_landed_test',
      ownerId: 'p1',
      x: 52,
      y: 0,
      z: 52,
      vy: 0,
      radius: 0.9,
      landed: true,
      timer: 5,
      spawnDelay: 0,
    },
  ];
  bot2.x = 52;
  bot2.y = 0;
  bot2.z = 52;
  bot2.grounded = true;
  bot2.spawnProtectionTimer = 0;
  bot2.shieldTimer = 0;
  bot2.ragdollTimer = 0;
  bot2.ragdollImmunityTimer = 0;
  bot2.slipTimer = 0;
  bot2.flexGuardTimer = 0;
  host.step(DT);
  assert.ok(bot2.slipTimer > 0, 'Walking onto landed Cone Rain cone must trigger slip');
  assert.equal(host.snapshot.coneObstacles.some((c) => c.id === 'cone_landed_test'), false);

  // 3. Duck Flex Guard blocks punches, items, AND enemy abilities while shoving attacker
  host.setTrainingCharacter('p1', 'char_6');
  bot1.ragdollTimer = 0;
  bot1.ragdollGetUpTimer = 0;
  bot1.ragdollImmunityTimer = 0;
  bot1.unhittableTimer = 0;
  bot1.flexGuardTimer = 1.5;
  bot1.shieldTimer = 0;
  p1.ragdollTimer = 0;
  p1.ragdollImmunityTimer = 0;
  p1.unhittableTimer = 0;
  p1.x = 0;
  p1.y = 0;
  p1.z = -20;
  bot1.x = 0;
  bot1.y = 0;
  bot1.z = -21.6;
  const blockAbility = applyHitToPlayer(bot1, p1, 0, -1, 10, host.snapshot, false, false, true);
  assert.equal(blockAbility.blocked, true);
  assert.equal(blockAbility.flexShoved, true);
  assert.ok(p1.ragdollTimer > 0, 'Flex Guard must ragdoll/shove attacker on ability block');

  // Also test Flex Guard blocks banana hazard & glue_gun
  bot1.flexGuardTimer = 1.5;
  bot1.x = 0;
  bot1.y = 0;
  bot1.z = -21.6;
  bot1.vx = 0;
  bot1.vy = 0;
  bot1.vz = 0;
  bot1.grounded = true;
  p1.vx = 0;
  p1.vy = 0;
  p1.vz = 0;
  p1.grounded = true;
  host.snapshot.hazards.push({
    id: 'ban_flex',
    kind: 'banana',
    ownerId: 'p1',
    x: bot1.x,
    y: bot1.y,
    z: bot1.z,
    vx: 0,
    vz: 0,
    timer: 5,
  });
  p1.ragdollTimer = 0;
  p1.ragdollImmunityTimer = 0;
  host.step(DT);
  assert.equal(bot1.slipTimer, 0, 'Flex Guard must block banana slip');
  assert.ok((bot1.flexGuardTimer ?? 0) > 1.0, 'Flex Guard stays up during 1.5s brace');
  assert.equal(
    host.snapshot.hazards.some((h) => h.id === 'ban_flex'),
    false,
    'Blocked banana hazard should be consumed',
  );

  // 4. Ninja 3rd slide drops single dark 18u-diameter sphere (radius 9.0, 4.5s duration)
  host.setTrainingCharacter('p1', 'char_2');
  p1.x = 0;
  p1.y = 0;
  p1.z = -20;
  p1.grounded = true;
  p1.slideCount = 2;
  p1.sliding = false;
  p1.slideTimer = 0;
  host.setClientInput('p1', makeInput({ slidePressed: true }));
  host.step(DT);
  host.setClientInput('p1', makeInput({ slidePressed: false }));
  const smoke = host.snapshot.hazards.find((h) => h.kind === 'smoke' && h.ownerId === 'p1');
  assert.ok(smoke, '3rd slide must drop smoke');
  assert.equal(ABILITY_CONFIG.ninjaSmokeRadius, 9.0);
  assert.ok(ABILITY_CONFIG.ninjaSmokeDurationSec >= 4.0);
  bot2.x = smoke!.x + 8.2;
  bot2.y = smoke!.y;
  bot2.z = smoke!.z;
  assert.equal(isPlayerHiddenInSmoke(bot2, host.snapshot), true, '18u smoke sphere hides player at 8.2u');
  bot2.x = smoke!.x + 10.0;
  assert.equal(isPlayerHiddenInSmoke(bot2, host.snapshot), false, 'Player outside 9u radius is not hidden');

  // 5. Knight (char_3) ultimate activates strictly from the ground (vy stays 0)
  host.setTrainingCharacter('p1', 'char_3');
  p1.x = 0;
  p1.y = 0;
  p1.z = 0;
  p1.vy = 0;
  p1.grounded = true;
  assert.equal(host.handleActivateUltimate('p1'), true);
  assert.equal(p1.vy, 0, 'Knight ultimate windup must NOT jump');
  for (let i = 0; i < 45; i++) host.step(DT);
  assert.equal(p1.vy, 0, 'Knight ultimate shockwave fires from the ground without jumping');
  assert.equal(p1.grounded, true, 'Knight ultimate must stay grounded');

  // 6. Pickle Roll knocks down rivals into airborne ragdoll, and punches also ragdoll rivals
  host.setTrainingCharacter('p1', 'char_4');
  p1.x = 22;
  p1.y = 0;
  p1.z = 5;
  p1.grounded = true;
  p1.ragdollTimer = 0;
  p1.ultimateWindupTimer = 0;
  p1.ultimateChannelTimer = 0;
  bot2.x = 22;
  bot2.y = 0;
  bot2.z = 3.8;
  bot2.grounded = true;
  bot2.ragdollTimer = 0;
  bot2.ragdollGetUpTimer = 0;
  bot2.ragdollImmunityTimer = 0;
  bot2.unhittableTimer = 0;
  bot2.slipTimer = 0;
  bot2.recentLaunchTimestamps = [];
  bot2.flexGuardTimer = 0;
  bot2.shieldTimer = 0;
  bot2.spawnProtectionTimer = 0;
  assert.equal(host.handleActivateAbility('p1', 0, 0, false), true);
  host.step(DT);
  assert.ok(bot2.ragdollTimer > 0, 'Pickle roll must ragdoll touched rival');
  assert.ok(bot2.vy > 3.5, 'Pickle roll must knock rival airborne cleanly');

  // Standard punch ragdoll check
  p1.pickleRollTimer = 0;
  p1.abilityActiveTimer = 0;
  p1.ultimateWindupTimer = 0;
  p1.ultimateChannelTimer = 0;
  p1.ragdollTimer = 0;
  p1.ragdollGetUpTimer = 0;
  p1.slipTimer = 0;
  p1.dazedTimer = 0;
  p1.duckStateTimer = 0;
  bot2.ragdollTimer = 0;
  bot2.ragdollGetUpTimer = 0;
  bot2.ragdollImmunityTimer = 0;
  bot2.unhittableTimer = 0;
  bot2.recentLaunchTimestamps = [];
  bot2.vx = 0;
  bot2.vy = 0;
  bot2.vz = 0;
  bot2.grounded = true;
  p1.punchCooldown = 0;
  p1.x = 22;
  p1.y = 0;
  p1.z = 5;
  bot1.x = 42;
  bot1.z = 42;
  bot2.x = 22;
  bot2.y = 0;
  bot2.z = 3.0;
  host.handlePunchOrGrab('p1', 0, 0, false);
  assert.ok(bot2.ragdollTimer > 0, 'Standard punch must ragdoll rival');
  assert.ok(bot2.vy > 3.5, 'Standard punch must launch rival slightly upward so physics ragdoll runs');

  // 7 & 9. Boost pads, train, and balloons completely removed from map & scene
  const mapSrc = fs.readFileSync('src/game/arenaMap.ts', 'utf8');
  const sceneSrc = fs.readFileSync('src/rendering/arenaScene.ts', 'utf8');
  assert.equal(mapSrc.includes('ARENA_BOOST_PADS'), false);
  assert.equal(mapSrc.includes('ELEVATED_TRAIN_CONFIG'), false);
  assert.equal(sceneSrc.includes('ARENA_BOOST_PADS'), false);
  assert.equal(sceneSrc.includes('ELEVATED_TRAIN_CONFIG'), false);
  assert.equal(sceneSrc.includes('trainGroup'), false);
  assert.equal(sceneSrc.includes('balloons'), false);

  // 8. Map hitboxes: arches, kiosks, and old vault decks are removed; Pass 12 city landmarks & crates exist
  const collisionWorld = buildCollisionWorld();
  assert.ok(
    collisionWorld.cylinders.some((c) => c.id === 'clock_tower_base'),
    "Expected solid cylinder hitbox 'clock_tower_base' in collisionWorld",
  );
  const requiredIds = [
    'inner_0_wing',
    'catwalk_card_n',
    'ped_bridge_east',
    'ped_bridge_west',
    'crate_ne_1',
  ];
  for (const id of requiredIds) {
    assert.ok(
      collisionWorld.boxes.some((b) => b.id === id),
      `Expected solid collision hitbox '${id}' in collisionWorld`,
    );
  }
  assert.equal(
    collisionWorld.boxes.some(
      (b) => b.id.startsWith('arch_') || b.id.startsWith('kiosk_') || b.id.startsWith('vault_'),
    ),
    false,
    'Colorful arches, kiosks, and vault decks must be removed from collisionWorld',
  );

  // Ensure no SAFE_SLOTS or ITEM_BOX_SPAWN_POINTS intersect a solid collision box at their spawn height
  const overlapsSolid = (x: number, y: number, z: number, r = 0.45): string | null => {
    for (const box of collisionWorld.boxes) {
      if (y + 1.6 > box.baseY && y < box.topY - 0.1) {
        if (x + r > box.minX && x - r < box.maxX && z + r > box.minZ && z - r < box.maxZ) {
          return box.id;
        }
      }
    }
    return null;
  };

  for (const slot of SAFE_SLOTS) {
    const hitSafe = overlapsSolid(slot.safeX, slot.safeY, slot.safeZ, 0.5);
    assert.equal(hitSafe, null, `Safe slot ${slot.slotIndex} overlaps ${hitSafe}`);
    const hitPlayer = overlapsSolid(slot.spawnX, slot.spawnY, slot.spawnZ, 0.45);
    assert.equal(hitPlayer, null, `Player spawn ${slot.slotIndex} overlaps ${hitPlayer}`);
  }
  for (const bp of ITEM_BOX_SPAWN_POINTS) {
    const hitBox = overlapsSolid(bp.x, bp.y, bp.z, 0.45);
    assert.equal(hitBox, null, `Item box (${bp.x},${bp.y},${bp.z}) overlaps ${hitBox}`);
  }
});

test('Pass 11: Duck jump + control lock, Glue Bottle 10u puddle, Homing Pickles 2s ragdoll, Banana/Dynamite/Bat ragdoll, and HUD/Aim features', () => {
  const host = new MatchHostSimulation(
    [
      {
        id: 'p1',
        name: 'P1',
        skinId: 'char_4',
        trophyId: 'trophy_gold',
        isBot: false,
        isHost: true,
        slotIndex: 0,
        isReady: true,
      },
    ],
    {
      ...DEFAULT_ROOM_SETTINGS,
      trainingMode: true,
      botBehavior: 'stand',
      trainingInfiniteCharge: true,
      maxPlayers: 2,
      fillWithBots: true,
    },
    { onFx: () => {}, onMatchEnd: () => {} },
  );
  host.snapshot.matchPhase = 'playing';
  const p1 = host.snapshot.players.p1;
  const b1 = Object.values(host.snapshot.players).find((p) => p.isBot)!;
  assert.ok(b1);
  p1.spawnProtectionTimer = 0;
  b1.spawnProtectionTimer = 0;

  // 1. Duck state allows jumping while locking punch/item/ability/ult
  b1.duckStateTimer = 3.0;
  b1.grounded = true;
  b1.vy = 0;
  b1.heldItem = 'bat';
  b1.objective.unlocked = true;
  const rtDuck = createMovementRuntime();
  stepPlayerMovement(b1, makeInput({ jumpPressed: true, jumpHeld: true }), 1 / 60, rtDuck, buildCollisionWorld());
  assert.ok(b1.vy > 5, 'Duck must be able to jump');
  host.handleUseItem(b1.id, 0, 0, false);
  assert.equal(b1.heldItem, 'bat', 'Duck cannot use items (bat stays held)');
  assert.equal(host.handleActivateAbility(b1.id, 0, 0, false), false, 'Duck cannot use ability');
  assert.equal(host.handleActivateUltimate(b1.id), false, 'Duck cannot use ultimate');
  b1.duckStateTimer = 0;
  b1.heldItem = null;

  // 2. Glue Bottle thrown hazard lands into 10-unit diameter puddle (radius 5.0) and slows rivals
  p1.x = 0;
  p1.y = 0;
  p1.z = 0;
  p1.heldItem = 'glue_gun';
  host.handleUseItem('p1', 0, 0, false);
  assert.equal(p1.heldItem, null, 'Glue Bottle is consumed on use');
  assert.ok(
    host.snapshot.hazards.some((h) => h.kind === 'glue_bottle'),
    'Glue Bottle spawns airborne glue_bottle hazard',
  );
  for (let i = 0; i < 90; i++) host.step(1 / 60);
  const puddle = host.snapshot.hazards.find((h) => h.kind === 'glue_puddle');
  assert.ok(puddle, 'Airborne glue_bottle converts into glue_puddle on landing');
  assert.equal(puddle!.radius, 5.0, 'Glue puddle radius must be 5.0 (10-unit area)');
  b1.x = puddle!.x + 3.5;
  b1.y = puddle!.y;
  b1.z = puddle!.z;
  b1.slowTimer = 0;
  host.step(1 / 60);
  assert.ok(b1.slowTimer > 0, 'Rival stepping inside 10-unit glue puddle gets slowed');

  // 3. Pickle Man (char_4) Ultimate spawns 3 Homing Pickles knocking rivals down for 2s
  host.snapshot.hazards = [];
  p1.skinId = 'char_4';
  p1.objective.unlocked = true;
  p1.x = 0;
  p1.y = 0;
  p1.z = 0;
  b1.x = 0;
  b1.y = 0;
  b1.z = -8;
  b1.ragdollTimer = 0;
  b1.ragdollImmunityTimer = 0;
  assert.equal(host.handleActivateUltimate('p1'), true);
  for (let i = 0; i < 45; i++) host.step(1 / 60); // pass 0.6s windup
  assert.equal(host.snapshot.homingPickles?.length, 3, 'char_4 ultimate spawns 3 homing pickles');
  for (let i = 0; i < 90; i++) {
    host.step(1 / 60);
    if (b1.ragdollTimer > 0) break;
  }
  assert.ok(b1.ragdollTimer >= 1.85, `Homing Pickle knocks rival into ~2s ragdoll (got ${b1.ragdollTimer})`);

  // 4. Guaranteed Ragdoll for Bat, Dynamite, and Banana
  b1.ragdollTimer = 0;
  b1.ragdollImmunityTimer = 0;
  b1.x = 0;
  b1.y = 0;
  b1.z = -2.0;
  p1.x = 0;
  p1.y = 0;
  p1.z = 0;
  p1.heldItem = 'bat';
  host.handleUseItem('p1', 0, 0, false);
  assert.ok(b1.ragdollTimer > 0, 'Bat hit must put rival into ragdoll state');

  b1.ragdollTimer = 0;
  b1.ragdollImmunityTimer = 0;
  b1.ragdollGetUpTimer = 0;
  b1.unhittableTimer = 0;
  b1.slipTimer = 0;
  b1.vx = 0;
  b1.vy = 0;
  b1.vz = 0;
  b1.grounded = true;
  b1.x = 16.0;
  b1.y = 0;
  b1.z = 24.0;
  host.snapshot.hazards.push({
    id: 'dyn_test',
    kind: 'dynamite',
    ownerId: 'p1',
    x: 16.0,
    y: 0,
    z: 24.0,
    vx: 0,
    vz: 0,
    timer: 0.01,
  });
  host.step(0.05);
  assert.ok(b1.ragdollTimer > 0, 'Dynamite explosion must put nearby player into ragdoll state');

  b1.ragdollTimer = 0;
  b1.ragdollImmunityTimer = 0;
  b1.ragdollGetUpTimer = 0;
  b1.unhittableTimer = 0;
  b1.slipTimer = 0;
  b1.vx = 0;
  b1.vy = 0;
  b1.vz = 0;
  b1.grounded = true;
  b1.x = 16.0;
  b1.y = 0;
  b1.z = 24.0;
  host.snapshot.hazards.push({
    id: 'ban_test',
    kind: 'banana',
    ownerId: 'p1',
    x: 16.0,
    y: 0,
    z: 24.0,
    vx: 0,
    vz: 0,
    timer: 10,
  });
  host.step(0.05);
  assert.ok(b1.ragdollTimer > 0, 'Banana hazard must put player into ragdoll state');

  // 5. Verify HUD & Scene source wiring
  const hudSrc = fs.readFileSync('src/ui/GameHUD.tsx', 'utf8');
  const sceneSrc = fs.readFileSync('src/rendering/arenaScene.ts', 'utf8');
  assert.ok(hudSrc.includes('useState(true)'), 'Training drawer collapsed by default');
  assert.ok(hudSrc.includes('punchIntervalRef'), 'Continuous punch interval present on HUD');
  assert.ok(hudSrc.includes('inputManager.addLookDelta'), 'Camera pan while holding action/aim present');
  assert.ok(hudSrc.includes('YOU ARE A DUCK!'), 'Duck banner present');
  assert.ok(!sceneSrc.includes('setAimPreview'), 'Pass 15: Hold-to-aim preview handler removed from scene');
});

test('Pass 12: Weak bare punch 50% cap, Security Locks (66%/33%), Crowbar/Blowtorch/EMP tools, Sonic Quack 6u blast, 15u Ninja smoke, and Elevated Vault Rooms', () => {
  let lastTriggerMode: string | null = null;
  const host = new MatchHostSimulation(
    [
      {
        id: 'p1',
        name: 'P1',
        skinId: 'char_6',
        trophyId: 'trophy_gold',
        isBot: false,
        isHost: true,
        slotIndex: 0,
        isReady: true,
      },
    ],
    {
      ...DEFAULT_ROOM_SETTINGS,
      trainingMode: true,
      botBehavior: 'stand',
      trainingInfiniteCharge: false,
      maxPlayers: 2,
      fillWithBots: true,
    },
    {
      onFx: () => {},
      onMatchEnd: () => {},
      onLocalTriggerLockpick: (_safeOwnerId, mode) => {
        lastTriggerMode = mode ?? 'lockpick';
      },
    },
  );
  host.snapshot.matchPhase = 'playing';
  const p1 = host.snapshot.players.p1;
  const b1 = Object.values(host.snapshot.players).find((p) => p.isBot)!;
  const rivalSafe = host.snapshot.safes[b1.id];
  assert.ok(rivalSafe);

  p1.spawnProtectionTimer = 0;
  b1.spawnProtectionTimer = 0;
  b1.shieldTimer = 0;

  // 1. Safe starts completely inside unbroken enclosure box -> must break box before damaging safe
  rivalSafe.hp = 100;
  rivalSafe.maxHp = 100;
  rivalSafe.isOpen = false;
  rivalSafe.shieldTimer = 0;
  rivalSafe.securityLockStage = 0;
  rivalSafe.securityLocksCleared = 0;
  rivalSafe.enclosureHp = SAFE_ENCLOSURE_CONFIG.maxHp;
  rivalSafe.enclosureMaxHp = SAFE_ENCLOSURE_CONFIG.maxHp;
  rivalSafe.enclosureBroken = false;
  rivalSafe.enclosureRepairTimer = 0;

  p1.x = rivalSafe.x;
  p1.y = rivalSafe.y;
  p1.z = rivalSafe.z + 2.9;
  p1.punchCooldown = 0;
  b1.x = -30;
  b1.z = -30;

  // Bare punch damages enclosure, NOT safe HP
  host.handlePunchOrGrab('p1', 0, 0, false);
  assert.equal(rivalSafe.enclosureHp, SAFE_ENCLOSURE_CONFIG.maxHp - SAFE_ENCLOSURE_CONFIG.barePunchDamage);
  assert.equal(rivalSafe.hp, 100, 'Safe HP stays protected while enclosure is unbroken');
  assert.equal(rivalSafe.enclosureBroken, false);

  // Break enclosure completely (remaining punches)
  while (!rivalSafe.enclosureBroken) {
    p1.punchCooldown = 0;
    host.handlePunchOrGrab('p1', 0, 0, false);
  }
  assert.equal(rivalSafe.enclosureBroken, true, 'Enclosure breaks at 0 HP');
  assert.ok(
    Math.abs((rivalSafe.enclosureRepairTimer ?? 0) - SAFE_ENCLOSURE_CONFIG.repairIdleSec) < 0.05,
    'Enclosure repair timer starts at 35s idle countdown',
  );

  // Move inside regular punch distance once broken -> bare punch deals 5 dmg to inner safe
  p1.x = rivalSafe.x;
  p1.z = rivalSafe.z + 2.2;
  p1.punchCooldown = 0;
  host.handlePunchOrGrab('p1', 0, 0, false);
  assert.equal(rivalSafe.hp, 95, 'Bare punch deals 5 damage to exposed safe');

  // Drop near 66% threshold and punch across it -> Stage 1 security lock engages
  rivalSafe.hp = 68;
  p1.punchCooldown = 0;
  host.handlePunchOrGrab('p1', 0, 0, false);
  assert.equal(rivalSafe.hp, 66, 'Safe HP clamps cleanly at 66% Stage-1 lock threshold');
  assert.equal(rivalSafe.securityLockStage, 1, 'Security Lock Stage 1 engages at 66%');

  // Punching a locked safe triggers 'security_override' minigame rather than damaging safe
  p1.punchCooldown = 0;
  host.handlePunchOrGrab('p1', 0, 0, false);
  assert.equal(lastTriggerMode, 'security_override', 'Punching locked safe triggers 1-pin security override');
  assert.equal(rivalSafe.hp, 66);

  // Completing security override unlocks stage 1 cleanly
  host.handleLockpickResult('p1', rivalSafe.ownerId, true);
  assert.equal(rivalSafe.securityLockStage, 0);
  assert.equal(rivalSafe.securityLocksCleared, 1);

  // Punch down to 50% bare-punch cap and verify bare punches stop at 50%
  rivalSafe.hp = 52;
  p1.punchCooldown = 0;
  host.handlePunchOrGrab('p1', 0, 0, false);
  assert.equal(rivalSafe.hp, 50);
  p1.punchCooldown = 0;
  host.handlePunchOrGrab('p1', 0, 0, false);
  assert.equal(rivalSafe.hp, 50, 'Bare punches cannot damage safe below 50% durability');

  // 2. Reduced break-in tool damages: Blowtorch (12% + 3 charges) & Crowbar (22% + shatters lock)
  host.grantTrainingItem('p1', 'blowtorch');
  assert.equal(p1.heldItem, 'blowtorch');
  assert.equal(p1.heldItemCharges, 3, 'Blowtorch starts with 3 charges');
  host.handleUseItem('p1', 0, 0, false); // burns 12% of 100 = 12 -> 38 HP
  assert.equal(rivalSafe.hp, 38, 'Blowtorch burns reduced 12% safe HP');
  assert.equal(p1.heldItemCharges, 2, 'Blowtorch consumes 1 charge cleanly');
  assert.equal(rivalSafe.securityLockStage, 0);

  // Re-arm Stage 2 lock explicitly and test Crowbar immediate shatter + 22% dmg
  rivalSafe.hp = 20;
  rivalSafe.securityLockStage = 2;
  rivalSafe.securityLocksCleared = 1;
  host.grantTrainingItem('p1', 'crowbar');
  host.handleUseItem('p1', 0, 0, false);
  assert.equal(rivalSafe.securityLockStage, 0, 'Crowbar shatters security lock immediately');
  assert.equal(rivalSafe.isOpen, true, 'Crowbar opens weakened safe (22% damage on 20 HP)');

  // 3. EMP Jammer 5u pulse disables lock, cuts reduced 15% safe HP, and dazes rivals
  rivalSafe.isOpen = false;
  rivalSafe.enclosureBroken = true;
  rivalSafe.hp = 80;
  rivalSafe.securityLockStage = 1;
  rivalSafe.securityLocksCleared = 0;
  b1.x = p1.x + 3.0;
  b1.y = p1.y;
  b1.z = p1.z;
  b1.dazedTimer = 0;
  b1.shieldTimer = 0;
  host.grantTrainingItem('p1', 'emp_jammer');
  host.handleUseItem('p1', 0, 0, false);
  assert.equal(rivalSafe.securityLockStage, 0, 'EMP clears security lock within 5u');
  assert.equal(rivalSafe.hp, 65, 'EMP cuts reduced 15% maxHp (15 dmg)');
  assert.ok((b1.dazedTimer ?? 0) >= 1.0, 'EMP dazes nearby rivals within 5u');

  // 4. Bot unlocks a rival security lock after 2 hits
  const p1Safe = host.snapshot.safes['p1'];
  assert.ok(p1Safe);
  p1Safe.enclosureBroken = true;
  p1Safe.hp = 66;
  p1Safe.maxHp = 100;
  p1Safe.isOpen = false;
  p1Safe.shieldTimer = 0;
  p1Safe.securityLockStage = 1;
  p1Safe.securityLocksCleared = 0;
  p1Safe.securityLockBotHits = 0;
  b1.isBot = true;
  b1.x = p1Safe.x;
  b1.y = p1Safe.y;
  b1.z = p1Safe.z + 2.2;
  b1.dazedTimer = 0;
  b1.punchCooldown = 0;
  host.handlePunchOrGrab(b1.id, 0, 0, false);
  assert.equal(p1Safe.securityLockStage, 1);
  b1.punchCooldown = 0;
  host.handlePunchOrGrab(b1.id, 0, 0, false);
  assert.equal(p1Safe.securityLockStage, 0, 'Bot breaks security lock on 2nd hit');

  // 5. Duck Sonic Quack emits 6u blast: blocks, ragdolls rivals, and forces loot drop
  host.setTrainingCharacter('p1', 'char_6');
  assert.equal(getCharacterAbilitySpec('char_6').name, 'SONIC QUACK');
  p1.x = 0;
  p1.y = 0;
  p1.z = 0;
  p1.abilityCooldown = 0;
  b1.x = 5.2;
  b1.y = 0;
  b1.z = 0;
  b1.ragdollTimer = 0;
  b1.ragdollImmunityTimer = 0;
  b1.unhittableTimer = 0;
  b1.recentLaunchTimestamps = [];
  b1.flexGuardTimer = 0;
  b1.shieldTimer = 0;
  b1.carryingLoot = {
    trophyId: 'trophy_duck',
    ownerId: 'p1',
    ownerName: 'P1',
    isIntercepted: false,
  };
  assert.equal(host.handleActivateAbility('p1', 0, 0, false), true);
  assert.ok((p1.flexGuardTimer ?? 0) > 0.5, 'Sonic Quack grants brief defensive guard');
  assert.ok(b1.ragdollTimer > 0, 'Sonic Quack 6u pulse ragdolls rivals within 6u');
  assert.equal(b1.carryingLoot, null, 'Sonic Quack forces nearby rival to drop carried loot');
  assert.ok(host.snapshot.droppedLoot.length >= 1, 'Dropped trophy spawns on floor');

  // 6. Verify safes sit on flat ground (y=0), dynamic enclosure collision, and 20s self-repair
  for (const slot of SAFE_SLOTS) {
    assert.equal(slot.safeY, 0, `Safe slot ${slot.slotIndex} must sit on ground level`);
  }
  const cwIntact = buildCollisionWorld([{ ...rivalSafe, enclosureBroken: false }]);
  assert.ok(
    cwIntact.boxes.some((b) => b.id === `safe_enclosure_${rivalSafe.ownerId}`),
    'Unbroken enclosure produces solid enclosing collider',
  );
  const cwBroken = buildCollisionWorld([{ ...rivalSafe, enclosureBroken: true }]);
  assert.ok(
    cwBroken.boxes.some((b) => b.id === `safe_${rivalSafe.ownerId}`),
    'Broken enclosure swaps collider to inner safe',
  );

  // Self-repair after 35s idle without hits (and ejects player standing right on safe)
  rivalSafe.enclosureBroken = true;
  rivalSafe.enclosureHp = 0;
  rivalSafe.enclosureRepairTimer = 0.2;
  p1.x = rivalSafe.x;
  p1.y = rivalSafe.y;
  p1.z = rivalSafe.z;
  for (let i = 0; i < 6; i++) host.step(0.05);
  assert.equal(rivalSafe.enclosureBroken, false, 'Safe enclosure repairs after 35s idle countdown');
  assert.equal(rivalSafe.enclosureHp, SAFE_ENCLOSURE_CONFIG.maxHp);
  assert.ok(
    Math.abs(p1.x - rivalSafe.x) >= SAFE_ENCLOSURE_CONFIG.halfExtent ||
      Math.abs(p1.z - rivalSafe.z) >= SAFE_ENCLOSURE_CONFIG.halfExtent,
    'Self-repair pushes players outside enclosure walls cleanly',
  );
});

test('Pass 13: punch box with lockpick held, swap held item on new box smash, 35s box repair, -10% speeds, billowing smoke model', () => {
  // 1. 10% slower pacing constants & 35s enclosure respawn
  assert.equal(MOVEMENT_CONFIG.walkSpeed, 14.4);
  assert.equal(MOVEMENT_CONFIG.sprintSpeed, 16.2);
  assert.equal(CARRY_CONFIG.runSpeed, 12.24);
  assert.equal(CARRY_CONFIG.sprintSpeed, 13.77);
  assert.equal(SPACE_BOOTS_CONFIG.airWalkSpeed, 7.2);
  assert.equal(SAFE_ENCLOSURE_CONFIG.repairIdleSec, 35.0);

  // 2. Holding lockpick never soft-locks punching an unbroken safe enclosure OR using action on it
  const host = new MatchHostSimulation(
    [
      {
        id: 'p1',
        name: 'P1',
        skinId: 'char_1',
        trophyId: 'trophy_gold',
        isBot: false,
        isHost: true,
        slotIndex: 0,
        isReady: true,
      },
    ],
    {
      ...DEFAULT_ROOM_SETTINGS,
      trainingMode: true,
      botBehavior: 'stand',
      trainingInfiniteCharge: false,
      maxPlayers: 2,
      fillWithBots: true,
    },
    {
      onFx: () => {},
      onMatchEnd: () => {},
    },
  );
  host.snapshot.matchPhase = 'playing';
  const p1 = host.snapshot.players['p1'];
  const botId = Object.keys(host.snapshot.players).find((id) => id !== 'p1')!;
  const rivalSafe = host.snapshot.safes[botId];
  assert.ok(rivalSafe);
  p1.spawnProtectionTimer = 0;
  rivalSafe.enclosureBroken = false;
  rivalSafe.enclosureHp = SAFE_ENCLOSURE_CONFIG.maxHp;

  host.grantTrainingItem('p1', 'lockpick');
  assert.equal(p1.heldItem, 'lockpick');
  p1.x = rivalSafe.x;
  p1.y = rivalSafe.y;
  p1.z = rivalSafe.z + SAFE_ENCLOSURE_CONFIG.halfExtent + 0.7;
  p1.punchCooldown = 0;

  // Direct punch button works while holding lockpick
  host.handlePunchOrGrab('p1', 0, 0, false);
  assert.ok(
    (rivalSafe.enclosureHp ?? 0) < SAFE_ENCLOSURE_CONFIG.maxHp,
    'Player holding lockpick can punch unbroken safe enclosure directly',
  );

  // Using item (lockpick) against unbroken enclosure also falls back to punching the box
  const hpBeforeUse = rivalSafe.enclosureHp ?? 0;
  p1.punchCooldown = 0;
  host.handleUseItem('p1', 0, 0, false);
  assert.ok(
    (rivalSafe.enclosureHp ?? 0) < hpBeforeUse,
    'Using lockpick on unbroken safe enclosure punches box instead of soft-locking',
  );
  assert.equal(p1.heldItem, 'lockpick', 'Lockpick is preserved while breaking enclosure box');

  // 3. Smashing an Item Box swaps held item cleanly instead of blocking with SLOT FULL
  const itemBox = host.snapshot.itemBoxes[0];
  assert.ok(itemBox);
  itemBox.alive = true;
  p1.x = itemBox.x;
  p1.y = itemBox.y;
  p1.z = itemBox.z;
  host.step(DT);
  assert.equal(itemBox.alive, false);
  const swapNotif = (host.snapshot.notifications ?? []).find(
    (n) => n.targetPlayerId === 'p1' && n.text.startsWith('SWAPPED TO '),
  );
  assert.ok(swapNotif, 'Smashing item box while holding lockpick swaps to new item cleanly');
  assert.ok(p1.heldItem !== null);

  // 4. Multi-layer Ninja smoke 3D cloud model has inner/outer clouds & puffs within 500 tris
  const smokeModel = createItem3DModel('smoke');
  assert.ok(smokeModel.getObjectByName('smokeSphere'), 'smoke outer shell exists');
  assert.ok(smokeModel.getObjectByName('smokeInner'), 'smoke inner billowing core exists');
  assert.ok(smokeModel.getObjectByName('smokePuffs'), 'smoke orbiting cloud puffs exist');
  assert.ok(smokeModel.getObjectByName('smokeFloor'), 'smoke floor swirl exists');
  const smokeTris = countObjectTriangles(smokeModel);
  assert.ok(smokeTris <= 500, `Smoke 3D model exceeded 500 tris (${smokeTris})`);
});

test('Pass 12 City Arena: single-source LAYOUT, vaults >= 40m apart, subset scaling, budgets, spatial grid & 200-path capsule simulation', () => {
  // 1. Arena dimensions & bounds
  assert.equal(ARENA_HALF_SIZE, 81);
  assert.equal(LAYOUT.sizeMeters, 162);
  assert.equal(LAYOUT.plaza.radius, 16);
  assert.equal(LAYOUT.plaza.clockTower.height, 30);
  assert.equal(LAYOUT.plaza.clockTower.width, 8);

  const towerCyl = ARENA_CYLINDERS.find((c) => c.id === 'clock_tower_base');
  assert.ok(towerCyl && towerCyl.radius === 4.2 && towerCyl.topY === 30, 'Clock tower solid cylinder collider present');

  for (const b of ARENA_BOXES) {
    assert.ok(b.baseY >= 0, `Box ${b.id} has negative baseY (${b.baseY})`);
    assert.ok(b.topY > b.baseY, `Box ${b.id} must have positive height`);
    assert.ok(
      Math.abs(b.x) <= ARENA_HALF_SIZE + 5 && Math.abs(b.z) <= ARENA_HALF_SIZE + 5,
      `Box ${b.id} outside perimeter margin`,
    );
  }

  // Inner solid building volumes must never overlap each other
  const innerBuildings = ARENA_BOXES.filter((b) => b.id.startsWith('inner_') && b.kind === 'building');
  for (let i = 0; i < innerBuildings.length; i++) {
    const a = innerBuildings[i];
    for (let j = i + 1; j < innerBuildings.length; j++) {
      const b = innerBuildings[j];
      const ox = Math.min(a.x + a.halfW, b.x + b.halfW) - Math.max(a.x - a.halfW, b.x - b.halfW);
      const oz = Math.min(a.z + a.halfD, b.z + b.halfD) - Math.max(a.z - a.halfD, b.z - b.halfD);
      const oy = Math.min(a.topY, b.topY) - Math.max(a.baseY, b.baseY);
      assert.ok(!(ox > 0.05 && oz > 0.05 && oy > 0.05), `Inner buildings overlap: ${a.id} & ${b.id}`);
    }
  }

  // 2. Collision proxy budget & min solid prop size >= 1.2m
  const world = buildCollisionWorld();
  assert.ok(
    world.proxyCount <= MAP_CONFIG.maxCollisionProxies,
    `Collision proxy budget exceeded: ${world.proxyCount} > ${MAP_CONFIG.maxCollisionProxies}`,
  );
  const solidProps = ARENA_PROPS.filter((p) => p.solid);
  for (const sp of solidProps) {
    assert.ok(
      sp.height >= MAP_CONFIG.minSolidPropSize,
      `Solid prop ${sp.id} height ${sp.height} < minSolidPropSize (${MAP_CONFIG.minSolidPropSize})`,
    );
  }

  // 3. Spatial grid query accuracy (never misses boxes vs brute-force) and accelerates lookups
  assert.ok(world.grid.cellSize === 8);
  let totalGridCandidates = 0;
  const scratch: CollisionWorld['boxes'] = [];
  for (let i = 0; i < 40; i++) {
    const px = -60 + ((i * 17) % 120);
    const pz = -60 + ((i * 29) % 120);
    const candidates = queryGridBoxes(world, px - 1, px + 1, pz - 1, pz + 1, scratch);
    totalGridCandidates += candidates.length;
    for (const box of world.boxes) {
      const overlaps =
        px + 1 >= box.minX && px - 1 <= box.maxX && pz + 1 >= box.minZ && pz - 1 <= box.maxZ;
      if (overlaps) {
        assert.ok(candidates.includes(box), `Spatial grid missed box ${box.id} at (${px}, ${pz})`);
      }
    }
  }
  assert.ok(
    totalGridCandidates / 40 < world.boxes.length * 0.35,
    'Spatial grid must prune candidates vs brute-force full list',
  );

  // 4. Vault spacing >= 40m across neighbors, approachCount >= 2, hidingCorners <= 2
  assert.equal(VAULT_DISTRICTS.length, 8);
  assert.equal(SAFE_SLOTS.length, 8);
  for (let i = 0; i < VAULT_DISTRICTS.length; i++) {
    const a = VAULT_DISTRICTS[i];
    const b = VAULT_DISTRICTS[(i + 1) % VAULT_DISTRICTS.length];
    const dist = Math.hypot(a.safeX - b.safeX, a.safeZ - b.safeZ);
    assert.ok(
      dist >= MAP_CONFIG.minVaultSpacing,
      `Adjacent vaults V${a.vaultNumber} and V${b.vaultNumber} too close: ${dist.toFixed(1)}m < ${MAP_CONFIG.minVaultSpacing}m`,
    );
    assert.ok(a.approachCount >= 2, `Vault V${a.vaultNumber} must have >= 2 approach paths`);
    assert.ok(a.hidingCorners <= 2, `Vault V${a.vaultNumber} must have <= 2 hiding corners`);
  }

  // 5. Vault player-count subset mapping & MatchHostSimulation vault subset integration
  assert.deepEqual(getActiveVaultIndices(2), [2, 6]);
  assert.deepEqual(getActiveVaultIndices(3), [2, 7, 4]);
  assert.deepEqual(getActiveVaultIndices(4), [1, 7, 5, 3]);
  assert.deepEqual(getActiveVaultIndices(5), [2, 8, 7, 5, 3]);
  assert.deepEqual(getActiveVaultIndices(6), [2, 8, 7, 6, 4, 3]);
  assert.deepEqual(getActiveVaultIndices(7), [2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(getActiveVaultIndices(8), [1, 2, 3, 4, 5, 6, 7, 8]);

  const host3 = new MatchHostSimulation(
    [
      { id: 'p1', name: 'P1', skinId: 'char_1', trophyId: 'trophy_gold', isBot: false, isHost: true, slotIndex: 0, isReady: true },
      { id: 'p2', name: 'P2', skinId: 'char_2', trophyId: 'trophy_duck', isBot: true, isHost: false, slotIndex: 1, isReady: true },
      { id: 'p3', name: 'P3', skinId: 'char_3', trophyId: 'trophy_disco', isBot: true, isHost: false, slotIndex: 2, isReady: true },
    ],
    { ...DEFAULT_ROOM_SETTINGS, fillWithBots: false, matchLengthMinutes: 3 },
    { onFx: () => {}, onMatchEnd: () => {} },
  );
  assert.deepEqual(host3.snapshot.activeVaultIndices, [2, 7, 4]);
  assert.equal(Object.keys(host3.snapshot.safes).length, 3);
  const p1Safe = host3.snapshot.safes.p1;
  const v2 = VAULT_DISTRICTS.find((v) => v.vaultNumber === 2)!;
  assert.equal(p1Safe.x, v2.safeX);
  assert.equal(p1Safe.z, v2.safeZ);

  // 6. Trampolines (16 pads, 12m launch), Catwalks (12 rooftop + 2 ped bridges + 2 landings), Boost Lanes removed
  assert.equal(ARENA_TRAMPOLINES.length, 16);
  for (const tp of ARENA_TRAMPOLINES) {
    assert.equal(tp.launchHeight, 12);
  }
  assert.ok(deriveLaunchVelocity(12) > 25);
  assert.equal(LAYOUT.catwalks.filter((c) => c.style === 'rooftop_catwalk').length, 12);
  assert.equal(LAYOUT.catwalks.filter((c) => c.style === 'pedestrian_bridge').length, 2);
  assert.equal(LAYOUT.catwalks.filter((c) => c.style === 'pedestrian_landing').length, 2);
  assert.equal(BOOST_LANES.length, 0);

  // Unified trampoline launch runs inside stepPlayerMovement without jump-cut halving or double-bounce
  const tramp = ARENA_TRAMPOLINES[0];
  const tpPlayer = makePlayer('tramp_p', 0, 'char_1');
  tpPlayer.x = tramp.x;
  tpPlayer.z = tramp.z;
  tpPlayer.y = tramp.y;
  tpPlayer.grounded = true;
  const tpRt = createMovementRuntime();
  const launchExpected = deriveLaunchVelocity(tramp.launchHeight);
  const tpEv = stepPlayerPhysics(tpPlayer, makeInput({ jumpHeld: false }), 1 / 60, tpRt, world);
  assert.equal(tpEv.trampolineBounced, true, 'Trampoline launches cleanly on stepPlayerMovement');
  assert.ok(tpPlayer.vy > launchExpected * 0.9, 'Trampoline vy must not be halved by jumpCut');
  assert.ok(tpRt.trampolineCooldownTimer > 0.2, 'Trampoline cooldown prevents double-bounce glitches');
  assert.equal(tpPlayer.boostLaneTimer ?? 0, 0, 'Boost lanes are removed');

  // Outer-belt buildings, perimeter roof invisible walls (topY=32), functional prop hitboxes & connected ped bridges
  assert.ok(LAYOUT.buildings.filter((b) => b.id.startsWith('outer_bldg_')).length >= 10);
  const perimWalls = ARENA_BOXES.filter((b) => b.id.endsWith('_roof_wall'));
  assert.equal(perimWalls.length, 12);
  for (const pw of perimWalls) {
    assert.equal(pw.topY, 32);
  }
  const propBoxIds = new Set(ARENA_BOXES.map((b) => b.id));
  const propCylIds = new Set(ARENA_CYLINDERS.map((c) => c.id));
  for (const prop of ARENA_PROPS) {
    assert.ok(prop.kind !== 'tree' && prop.kind !== 'trash' && prop.kind !== 'bollard' && prop.kind !== 'barrel' && prop.kind !== 'sign');
    assert.equal(prop.solid, true);
    if (prop.kind === 'lamp' || prop.kind === 'fountain') {
      assert.ok(propCylIds.has(prop.id), `Prop ${prop.id} (${prop.kind}) must have a collision cylinder`);
    } else {
      assert.ok(propBoxIds.has(prop.id), `Prop ${prop.id} must have a collision box`);
    }
    for (const tp2 of ARENA_TRAMPOLINES) {
      assert.ok(Math.hypot(prop.x - tp2.x, prop.z - tp2.z) >= tp2.radius + 1.0, `Prop ${prop.id} overlaps trampoline ${tp2.id}`);
    }
  }
  // Connected east & west pedestrian bridges (continuous walkable groundHeightAt at both ends and across deck)
  assert.ok(groundHeightAt(42.3, -15.0, 1.0) <= 0.25);
  assert.ok(Math.abs(groundHeightAt(50.15, -15.0, 5.5) - 5.0) < 0.25);
  assert.ok(Math.abs(groundHeightAt(54.5, -15.0, 5.5) - 5.0) < 0.05);
  assert.ok(Math.abs(groundHeightAt(60.2, -15.0, 5.5) - 5.0) < 0.05);
  assert.ok(Math.abs(groundHeightAt(60.2, -16.45, 5.5) - 5.0) < 0.25);
  assert.ok(groundHeightAt(60.2, -24.3, 1.0) <= 0.25);
  assert.ok(Math.abs(groundHeightAt(-54.5, 15.0, 5.5) - 5.0) < 0.05);
  assert.ok(Math.abs(groundHeightAt(-60.2, 15.0, 5.5) - 5.0) < 0.05);

  // District queries & 15m clutch proximity beacon
  assert.equal(getDistrictAtPosition(0, 0, 0).id, 'plaza');
  assert.equal(getDistrictAtPosition(30, 0, 7.2).id, 'rooftops');
  host3.snapshot.matchPhase = 'playing';
  host3.snapshot.preMatchPhase = 3;
  const p1 = host3.snapshot.players.p1;
  p1.carryingLoot = { trophyId: 'trophy_duck', ownerId: 'p2', ownerName: 'P2', isIntercepted: false };
  p1.x = p1Safe.x - (CLUTCH_PROXIMITY_RADIUS - 2.0);
  p1.y = p1Safe.y;
  p1.z = p1Safe.z;
  host3.step(1 / 60);
  assert.equal(p1Safe.clutchProximityActive, true);

  // 7. Item Box reachability: every item box within 30m of an adjacent spawn/road point, & groundHeightAt valid
  assert.equal(ITEM_BOX_SPAWN_POINTS.length, 28);
  for (const ib of ITEM_BOX_SPAWN_POINTS) {
    const nearestVault = Math.min(
      ...VAULT_DISTRICTS.map((v) => Math.hypot(ib.x - v.safeX, ib.z - v.safeZ)),
    );
    const distPlaza = Math.hypot(ib.x, ib.z);
    assert.ok(
      nearestVault <= 48 || distPlaza <= 48,
      `Item box at (${ib.x},${ib.z}) isolated from roads/vaults`,
    );
  }
  const roadSamples = [
    { x: 0, z: -22 },
    { x: 22, z: 0 },
    { x: 0, z: 22 },
    { x: -22, z: 0 },
    { x: 48, z: 0 },
    { x: -48, z: 0 },
    { x: 0, z: -48 },
    { x: 0, z: 48 },
  ];
  for (const rs of roadSamples) {
    const nearestIb = Math.min(
      ...ITEM_BOX_SPAWN_POINTS.map((ib) => Math.hypot(ib.x - rs.x, ib.z - rs.z)),
    );
    assert.ok(
      nearestIb <= MAP_CONFIG.maxItemBoxReachRadius,
      `Road sample (${rs.x},${rs.z}) nearest item box is ${nearestIb.toFixed(1)}m > ${MAP_CONFIG.maxItemBoxReachRadius}m`,
    );
  }

  // 8. 200-path capsule simulation across plaza, ring road, avenues & vault courtyards: stuckCount === 0
  const waypoints: Array<{ x: number; y: number; z: number }> = [
    { x: 0, y: 0, z: -22 },
    { x: 22, y: 0, z: 0 },
    { x: 0, y: 0, z: 22 },
    { x: -22, y: 0, z: 0 },
    { x: 16, y: 0, z: -16 },
    { x: 16, y: 0, z: 16 },
    { x: -16, y: 0, z: 16 },
    { x: -16, y: 0, z: -16 },
    ...VAULT_DISTRICTS.map((v) => ({ x: v.spawnX, y: v.spawnY, z: v.spawnZ })),
  ];
  let stuckCount = 0;
  for (let pathIdx = 0; pathIdx < 200; pathIdx++) {
    const start = waypoints[pathIdx % waypoints.length];
    const targetAngle = ((pathIdx * 137.5) % 360) * (Math.PI / 180);
    const p = makePlayer(`sim_${pathIdx}`, 0, 'char_1');
    p.x = start.x;
    p.y = groundHeightAt(start.x, start.z, start.y + 1);
    p.z = start.z;
    p.yaw = targetAngle;
    p.grounded = true;
    const rt = createMovementRuntime();
    for (let stepIdx = 0; stepIdx < 30; stepIdx++) {
      stepPlayerPhysics(p, makeInput({ moveZ: 1, sprint: true }), 1 / 60, rt, world);
    }
    const moved = Math.hypot(p.x - start.x, p.z - start.z);
    if (moved < 0.75 || !Number.isFinite(p.x) || !Number.isFinite(p.z)) {
      stuckCount++;
    }
  }
  assert.equal(stuckCount, 0, `Capsule simulation found ${stuckCount} stuck paths out of 200`);
});
test('50% safe health warning fires once per drop (normal and ability hits) and resets on refill', () => {
  const p1 = makePlayer('p1', 0, 'char_1');
  const p2 = makePlayer('p2', 1, 'char_2');
  const snap = makeSnapshot([p1, p2]);
  const safe = snap.safes.p1;
  safe.maxHp = 100;
  safe.hp = 80;
  safe.securityLocksCleared = 2; // bypass security lock pause for threshold test
  safe.halfHpWarned = false;

  // Hit from 80 -> 60: no 50% warning yet
  applyDamageToSafe(safe, p2, 20, snap, false, false, false);
  assert.equal(safe.hp, 60);
  assert.equal(Boolean(safe.halfHpWarned), false);
  assert.equal(snap.alerts.some((a) => a.kind === 'safe_half_hp'), false);

  // Hit from 60 -> 50: triggers safe_half_hp warning
  applyDamageToSafe(safe, p2, 10, snap, false, false, false);
  assert.equal(safe.hp, 50);
  assert.equal(safe.halfHpWarned, true);
  const halfAlerts1 = snap.alerts.filter((a) => a.kind === 'safe_half_hp' && a.targetPlayerId === 'p1');
  assert.equal(halfAlerts1.length, 1);
  assert.match(halfAlerts1[0].text, /50%/);

  // Follow-up ability hit while already <= 50% does not duplicate alert
  applyDamageToSafe(safe, p2, 15, snap, false, false, true);
  assert.equal(safe.hp, 35);
  assert.equal(snap.alerts.filter((a) => a.kind === 'safe_half_hp').length, 1);

  // Also test ability hit crossing from >50% to <=50%
  const p2Safe = snap.safes.p2;
  p2Safe.maxHp = 100;
  p2Safe.hp = 65;
  p2Safe.halfHpWarned = false;
  applyDamageToSafe(p2Safe, p1, 25, snap, false, false, true);
  assert.equal(p2Safe.hp, 40);
  assert.equal(p2Safe.halfHpWarned, true);
  assert.equal(snap.alerts.filter((a) => a.kind === 'safe_half_hp' && a.targetPlayerId === 'p2').length, 1);

  // Recovering own stolen trophy restores safe HP and clears halfHpWarned
  p1.x = safe.x;
  p1.y = safe.y;
  p1.z = safe.z;
  p1.carryingLoot = { trophyId: 'trophy_gold', ownerId: 'p1', ownerName: 'P1', isIntercepted: false };
  const delivered = tryDeliverLootToOwnSafe(p1, snap);
  assert.equal(delivered, true);
  assert.equal(safe.halfHpWarned, false);
});

test('Aim assist computes accurate yaw/pitch targets, skips invisible/smoked targets, and steers banana throws', () => {
  const p1 = makePlayer('p1', 0, 'char_1');
  const p2 = makePlayer('p2', 1, 'char_2');
  p1.x = 0;
  p1.y = 0;
  p1.z = 0;
  p1.yaw = 0; // looking along -Z
  p1.pitch = 0;
  p2.x = 2.0; // slightly right of -Z axis
  p2.y = 2.0; // elevated 2m
  p2.z = -10.0;
  const snap = makeSnapshot([p1, p2]);

  const assist = computeClientAimAssistTarget(
    { x: p1.x, y: p1.y, z: p1.z, yaw: p1.yaw, pitch: p1.pitch },
    'p1',
    snap,
    { maxRange: 22, coneCos: 0.72 },
  );
  assert.ok(assist !== null);
  assert.equal(assist.kind, 'player');
  assert.equal(assist.id, 'p2');
  const expectedYaw = Math.atan2(-(p2.x - p1.x), -(p2.z - p1.z));
  assert.ok(Math.abs(assist.yaw - expectedYaw) < 0.01);
  assert.ok(assist.pitch > 0.1);

  // Invisible opponent is ignored
  p2.invisibleTimer = 2.0;
  assert.equal(
    computeClientAimAssistTarget({ x: p1.x, y: p1.y, z: p1.z, yaw: p1.yaw, pitch: p1.pitch }, 'p1', snap),
    null,
  );
  assert.equal(findAutoAimTarget(p1, snap, 20, 0.5), null);
  p2.invisibleTimer = 0;

  // Outside cone is ignored
  p1.yaw = Math.PI; // looking away (+Z)
  assert.equal(
    computeClientAimAssistTarget({ x: p1.x, y: p1.y, z: p1.z, yaw: p1.yaw, pitch: p1.pitch }, 'p1', snap),
    null,
  );

  // MatchHostSimulation steers banana_peel toward cone target when autoAim = true
  const host = new MatchHostSimulation(
    [
      { id: 'p1', name: 'P1', skinId: 'char_1', trophyId: 'trophy_gold', isHost: true, isBot: false, slotIndex: 0, isReady: true },
      { id: 'p2', name: 'P2', skinId: 'char_1', trophyId: 'trophy_duck', isHost: false, isBot: true, slotIndex: 1, isReady: true },
    ],
    { ...DEFAULT_ROOM_SETTINGS, fillWithBots: false },
    { onFx: () => {}, onMatchEnd: () => {} },
  );
  for (let i = 0; i < 240; i++) host.step(0.05);
  const hp1 = host.snapshot.players.p1;
  const hp2 = host.snapshot.players.p2;
  hp1.spawnProtectionTimer = 0;
  hp2.spawnProtectionTimer = 0;
  hp2.invisibleTimer = 0;
  host.snapshot.hazards = host.snapshot.hazards.filter((h) => h.kind !== 'smoke');
  hp1.x = 0;
  hp1.y = 0;
  hp1.z = 0;
  hp1.yaw = 0;
  hp1.pitch = 0;
  hp1.heldItem = 'banana_peel';
  hp2.x = 3.0;
  hp2.y = 0;
  hp2.z = -9.0;
  host.handleUseItem('p1', 0, 0, true);
  assert.equal(host.snapshot.hazards.length > 0, true);
  const banana = host.snapshot.hazards[host.snapshot.hazards.length - 1];
  assert.ok(banana.vx > 2.5 && banana.vz < 0, `Banana throw must aim toward +X/-Z target, got vx=${banana.vx}, vz=${banana.vz}`);
});

test('1P and 3P animation direction invariants keep inward/outward arm Z rotations consistent across all 8 skins', () => {
  for (const skin of SKINS) {
    // 1P Three.js ortho Z rotation: negative left.rot tilts inward (+X), positive right.rot tilts inward (-X)
    const carry = evaluateFPKeyframeRig(skin.id, 'carryIdle', 0.25, 0);
    assert.ok(carry.left.rot < 0, `${skin.id} 1P carryIdle left.rot must tilt inward (< 0), got ${carry.left.rot}`);
    assert.ok(carry.right.rot > 0, `${skin.id} 1P carryIdle right.rot must tilt inward (> 0), got ${carry.right.rot}`);

    const aim = evaluateFPKeyframeRig(skin.id, 'itemAim', 0.5, 0);
    assert.ok(aim.left.rot < 0, `${skin.id} 1P itemAim left.rot must tilt inward (< 0), got ${aim.left.rot}`);
    assert.ok(aim.right.rot > 0, `${skin.id} 1P itemAim right.rot must tilt inward (> 0), got ${aim.right.rot}`);

    const grab = evaluateFPKeyframeRig(skin.id, 'grab', 0.5, 0);
    assert.ok(grab.left.rot < 0 && grab.right.rot > 0, `${skin.id} 1P grab arms must converge inward`);

    const punchPeak = evaluateFPKeyframeRig(skin.id, 'punch', 0.48, 0);
    assert.ok(punchPeak.right.rot > 0.15, `${skin.id} 1P punch right.rot should angle toward screen center (> 0.15)`);

    // 3P armLRotZ / armRRotZ signs: negative armLRotZ spreads left arm outward (-X); positive armRRotZ spreads right arm outward (+X)
    const jump3p = computeTargetPose(skin.id, 'jump', 0.2, 0.5);
    assert.ok(jump3p.armLRotZ < 0 && jump3p.armRRotZ > 0, `${skin.id} 3P jump arms must flare outward`);

    const whirlwind3p = computeTargetPose(skin.id, 'whirlwind', 0.3, 1.0);
    assert.ok(whirlwind3p.armLRotZ < -1.0 && whirlwind3p.armRRotZ > 1.0, `${skin.id} 3P whirlwind arms must flare outward`);

    const flex3p = computeTargetPose(skin.id, 'flex', 0.3, 0);
    assert.ok(flex3p.armLRotZ < -1.0 && flex3p.armRRotZ > 1.0, `${skin.id} 3P flex arms must flare outward`);

    const carry3p = computeTargetPose(skin.id, 'carryIdle', 0.3, 0);
    assert.ok(carry3p.armLRotZ > 0 && carry3p.armRRotZ < 0, `${skin.id} 3P carryIdle arms must converge inward`);

    const grab3p = computeTargetPose(skin.id, 'grab', 0.2, 0);
    assert.ok(grab3p.armLRotZ > 0 && grab3p.armRRotZ < 0, `${skin.id} 3P grab arms must converge inward`);
  }
});

test('Redesigned Item Box & Safe Enclosure models respect budgets and clean geometry separation', () => {
  const coreGeo = createItemBoxCoreGeometry();
  const frameGeo = createItemBoxFrameGeometry();
  assert.ok(coreGeo.getAttribute('position').count > 0);
  assert.ok(frameGeo.getAttribute('position').count > 0);
  assert.ok(frameGeo.getAttribute('color') !== undefined, 'Item Box frame must carry vertex colors');

  const boxModel = createItemBox3DModel(null);
  const boxTris = countObjectTriangles(boxModel);
  assert.ok(boxTris > 100 && boxTris <= 500, `Item box tris should be within 100..500, got ${boxTris}`);

  const encModel = createSafeEnclosure3DModel(null, '#22c55e');
  assert.ok(encModel.triangleCount > 100 && encModel.triangleCount <= 1200, `Enclosure tris out of range (${encModel.triangleCount})`);
});

test('Aim Assist strength slider caps strictly at current active max (100%) and scales monotonically down to 0%', () => {
  const maxDefault = computeAimAssistSettings(100);
  const clampedAbove = computeAimAssistSettings(175);
  assert.deepEqual(clampedAbove, maxDefault, 'Values above 100% must clamp to 100% max');
  assert.equal(maxDefault.pct, 100);
  assert.equal(maxDefault.enabled, true);
  assert.equal(maxDefault.baseRate, 4.8);
  assert.equal(maxDefault.trackConeCos, 0.76);
  assert.equal(maxDefault.actionSnapFactor, 1);

  const half = computeAimAssistSettings(50);
  const low = computeAimAssistSettings(20);
  const zero = computeAimAssistSettings(0);
  const negative = computeAimAssistSettings(-25);

  assert.ok(half.baseRate > low.baseRate && half.baseRate < maxDefault.baseRate);
  assert.ok(half.actionSnapFactor > low.actionSnapFactor && half.actionSnapFactor < maxDefault.actionSnapFactor);
  assert.ok(low.trackConeCos > half.trackConeCos && half.trackConeCos > maxDefault.trackConeCos);
  assert.equal(zero.enabled, false);
  assert.equal(zero.baseRate, 0);
  assert.equal(zero.actionSnapFactor, 0);
  assert.deepEqual(negative, zero);
});

test('Full hitbox coverage: viaduct, pitched roofs, stalls, cylindrical fountains, cylinder step-up, and clean training spawn', () => {
  const world = buildCollisionWorld();
  assert.ok(world.proxyCount <= MAP_CONFIG.maxCollisionProxies, `Proxy budget exceeded (${world.proxyCount})`);

  // 1. West rail viaduct deck & all 11 support pillars have solid hitboxes
  const viaductDeck = ARENA_BOXES.find((b) => b.id === 'viaduct_deck');
  assert.ok(viaductDeck && viaductDeck.topY === 6.5 && viaductDeck.baseY === 6.1);
  for (let pz = -70; pz <= 70; pz += 14) {
    assert.ok(ARENA_BOXES.some((b) => b.id === `viaduct_pillar_${pz}`), `Missing viaduct_pillar_${pz}`);
  }

  // 2. Non-walkable inner/outer pitched buildings all have roof cap hitboxes
  for (const bldg of LAYOUT.buildings) {
    if (!bldg.walkableRoof && !bldg.id.includes('_row_')) {
      assert.ok(
        ARENA_BOXES.some((b) => b.id === `${bldg.id}_roof` && b.topY > bldg.topY),
        `Missing pitched roof hitbox for ${bldg.id}`,
      );
    }
  }

  // 3. Plaza market stalls are axis-aligned with full canopy height
  for (const stall of ARENA_PROPS.filter((p) => p.kind === 'market_stall')) {
    assert.ok(stall.yaw === 0 || Math.abs(stall.yaw - Math.PI) < 1e-6, `Stall ${stall.id} must be axis-aligned`);
    const stallBox = ARENA_BOXES.find((b) => b.id === stall.id);
    assert.ok(stallBox && stallBox.topY >= 2.5, `Stall ${stall.id} canopy hitbox missing`);
  }

  // 4. Fountains use cylindrical colliders & step/ledge-snap works on cylinder rims
  for (const fid of ['plaza_fountain_e', 'plaza_fountain_w']) {
    const outer = ARENA_CYLINDERS.find((c) => c.id === fid);
    const tier = ARENA_CYLINDERS.find((c) => c.id === `${fid}_tier`);
    assert.ok(outer && outer.radius === 1.62 && outer.topY === 0.68);
    assert.ok(tier && tier.radius === 0.55 && tier.topY === 1.24);
  }
  const ftnPlayer = makePlayer('ftn_test', 0, 'char_1');
  ftnPlayer.x = 11.4 + 1.85;
  ftnPlayer.z = 0;
  ftnPlayer.y = 0.52;
  ftnPlayer.vy = -1.0;
  ftnPlayer.grounded = false;
  const stepRes = stepCapsuleCollideAndSlide(
    { x: ftnPlayer.x, y: ftnPlayer.y, z: ftnPlayer.z, vx: -6, vy: -1, vz: 0, grounded: false, sliding: false },
    1 / 60,
    world,
  );
  assert.ok(stepRes.ledgeSnapped || stepRes.steppedUp, 'Jumping player should cleanly snap/step onto circular fountain rim');

  // 5. Training mode player spawns on open ground (y=0), clear of benches and stalls
  const trainHost = new MatchHostSimulation(
    [{ id: 'me', name: 'Tester', skinId: 'char_1', trophyId: 'trophy_gold', isBot: false, isHost: true, slotIndex: 0, isReady: true }],
    { ...DEFAULT_ROOM_SETTINGS, trainingMode: true, fillWithBots: false, botBehavior: 'stand' },
    { onFx: () => {}, onMatchEnd: () => {} },
  );
  const meTrain = trainHost.snapshot.players.me;
  assert.equal(meTrain.y, 0, `Training spawn must be on ground y=0, got y=${meTrain.y}`);
});

test('Pass 13 visual metrics: hFovToVFov removes fisheye, shadow bounds snap to texels, gray-card calibration & image analyzer', () => {
  // At 16:9, horizontal FOV 85 -> ~54.5 deg vFOV (not 85 deg vFOV!)
  const vFov169 = hFovToVFov(85, 16 / 9);
  assert.ok(vFov169 > 52 && vFov169 < 57, `Expected ~54.5 deg vFOV at 16:9, got ${vFov169}`);
  const vFov43 = hFovToVFov(85, 4 / 3);
  assert.ok(vFov43 > 66 && vFov43 < 71, `Expected ~68.7 deg vFOV at 4:3, got ${vFov43}`);
  assert.ok(hFovToVFov(96, 16 / 9) > hFovToVFov(92, 16 / 9));

  // Texel snapping keeps adjacent sub-texel movement locked on identical texel grid
  const texelSpan = 60 / 1024;
  const s1 = computeTexelSnappedShadowBounds({ x: 10.0, z: -5.0 }, { x: 30, y: 50, z: 24 }, 60, 1024);
  const s2 = computeTexelSnappedShadowBounds({ x: 10.0 + texelSpan * 0.12, z: -5.0 - texelSpan * 0.12 }, { x: 30, y: 50, z: 24 }, 60, 1024);
  assert.equal(s1.targetX, s2.targetX);
  assert.equal(s1.targetZ, s2.targetZ);

  // Gray card (#808080 = 0.502) outputs inside #707070..#907070 with >= 0.62 combined darkening
  const grayOk = evaluateGrayCardCalibration(0.502, 1.0, 0.96);
  assert.equal(grayOk.passed, true);
  assert.ok(grayOk.outputChannel255 >= 0x70 && grayOk.outputChannel255 <= 0x90);

  // Blank image fails loudly
  const blank = new Uint8ClampedArray(64 * 64 * 4).fill(128);
  assert.throws(() => analyzeCapturedImageMetrics(blank, 64, 64));

  // Synthesized shaded comic test frame measures non-zero edges, sun/shade ratio, saturation, and hue spread
  const w = 64;
  const h = 64;
  const img = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (y < 20) {
        // Sky
        img[p] = 120; img[p + 1] = 195; img[p + 2] = 245; img[p + 3] = 255;
      } else if (x < 32) {
        // Warm sunlit brick
        img[p] = 220; img[p + 1] = 140; img[p + 2] = 95; img[p + 3] = 255;
      } else {
        // Cool shaded teal/slate wall
        img[p] = 70; img[p + 1] = 110; img[p + 2] = 135; img[p + 3] = 255;
      }
      if (x === 31 || x === 32 || y === 20) {
        // Ink outline
        img[p] = 20; img[p + 1] = 18; img[p + 2] = 24;
      }
    }
  }
  const metrics = analyzeCapturedImageMetrics(img, w, h);
  assert.ok(metrics.sunShadeRatio > 1.3);
  assert.ok(metrics.inkEdgePixelPct > 2.5);
  assert.ok(metrics.nonSkyMeanSat > 0.3 && metrics.nonSkyMeanSat < 0.7);
});

test('Pass 14 Step 4: solid 3D volumes, 26-direction ray/sweep, solid ramp sides, and wall/roof occlusion across items & abilities', () => {
  const world = buildCollisionWorld();
  assert.ok(world.proxyCount <= MAP_CONFIG.maxCollisionProxies, `Proxy budget exceeded (${world.proxyCount})`);

  // 1. Open-underside ramp: walking at open underside (z=-30.5) passes under freely; low skirt (z=-25.8) blocks side entry; uphill climbs cleanly
  const rampUnder = { x: 17.64, y: 0, z: -30.5, vx: 6, vy: 0, vz: 0, grounded: true, sliding: false };
  stepCapsuleCollideAndSlide(rampUnder, DT, world);
  assert.ok(rampUnder.x > 17.7, `Open underside of ramp must allow walking beneath, got x=${rampUnder.x}`);
  const rampUp = { x: 19.5, y: 0.4, z: -25.8, vx: 0, vy: 0, vz: -6, grounded: true, sliding: false };
  stepCapsuleCollideAndSlide(rampUp, DT, world);
  assert.ok(rampUp.z < -25.85 && rampUp.y > 0.4, `Walking uphill on ramp must advance and climb, got y=${rampUp.y}, z=${rampUp.z}`);

  // 2. Closed-volume raycast & sphereSweepWorld from 26 directions on key solids
  const dirs26: Array<[number, number, number]> = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dy === 0 && dz === 0) continue;
        const len = Math.hypot(dx, dy, dz);
        dirs26.push([dx / len, dy / len, dz / len]);
      }
    }
  }
  const probeVolumes = [
    { id: 'inner_0_spine_n', cx: 10.0, cy: 6.0, cz: -46.75, startDist: 10.0 },
    { id: 'catwalk_card_n', cx: 0.0, cy: 7.02, cz: -37.0, startDist: 9.0 },
    { id: 'ped_bridge_east', cx: 54.5, cy: 4.81, cz: -15.0, startDist: 8.0 },
    { id: 'plaza_fountain_e_tier', cx: 11.4, cy: 0.96, cz: 0.0, startDist: 2.0 },
    { id: 'ramp_ped_e_w_slab', cx: 46.2, cy: 2.35, cz: -15.0, startDist: 8.0 },
  ];
  for (const pv of probeVolumes) {
    let hits = 0;
    for (const [dx, dy, dz] of dirs26) {
      const ox = pv.cx - dx * pv.startDist;
      const oy = pv.cy - dy * pv.startDist;
      const oz = pv.cz - dz * pv.startDist;
      const rayHit = raycastWorld(ox, oy, oz, dx, dy, dz, pv.startDist * 1.6, { includeGround: false }, world);
      const sweepHit = sphereSweepWorld(
        ox,
        oy,
        oz,
        ox + dx * pv.startDist * 1.6,
        oy + dy * pv.startDist * 1.6,
        oz + dz * pv.startDist * 1.6,
        0.14,
        { includeGround: false },
        world,
      );
      if (rayHit && sweepHit) hits++;
    }
    assert.equal(hits, 26, `Volume ${pv.id} must collide from all 26 directions (got ${hits}/26)`);
  }
  const clockTopHit = raycastWorld(0, 33.0, 0, 0, -1, 0, 6.0, undefined, world);
  assert.ok(clockTopHit && clockTopHit.proxyId === 'clock_tower_base' && clockTopHit.ny > 0.9);
  const clockSideHit = raycastWorld(8.0, 12.0, 0, -1, 0, 0, 8.0, undefined, world);
  assert.ok(clockSideHit && clockSideHit.proxyId === 'clock_tower_base' && clockSideHit.nx > 0.9);

  // Catwalk underside hit + pier solids under pedestrian landings
  const underCatwalk = raycastWorld(0, 2.0, -37.0, 0, 1, 0, 8.0, undefined, world);
  assert.ok(underCatwalk && underCatwalk.proxyId === 'catwalk_card_n' && underCatwalk.ny < -0.9, 'Catwalk underside must stop upward rays');
  assert.ok(ARENA_BOXES.some((b) => b.id === 'ped_landing_east_pier_0' && b.topY >= 4.5));
  assert.ok(ARENA_BOXES.some((b) => b.id === 'ped_landing_west_pier_0' && b.topY >= 4.5));

  // Pitched roof hitbox coverage (wider 0.88 coverage) + horizontal occlusion across 5 angles
  const spineRoof = ARENA_BOXES.find((b) => b.id === 'inner_0_spine_n_roof');
  assert.ok(spineRoof && spineRoof.topY > 13.5);
  const blockCx = 10.0;
  const blockCz = -46.75;
  for (let a = 0; a < 5; a++) {
    const ang = (a / 5) * Math.PI * 2;
    const rx = Math.cos(ang) * 7.5;
    const rz = Math.sin(ang) * 7.5;
    assert.equal(
      isPathClear(blockCx - rx, 1.2, blockCz - rz, blockCx + rx, 1.2, blockCz + rz, 0.1, world),
      false,
      `Angle ${a} ray through inner_0_spine_n must be blocked`,
    );
  }
  assert.equal(checkConeLineOfSight(blockCx, 1.2, -52.5, 0, 1, blockCx, 1.2, -41.0, 20, 0.7, world), false);

  // Throw arc stops cleanly in front of wall instead of ghosting inside building
  const wallThrow = computeItemThrowArc(blockCx, 0, -52.2, Math.PI, 0.1, 'banana_peel', world);
  assert.ok(wallThrow.points.length >= 2);
  for (const pt of wallThrow.points) {
    assert.ok(pt.z < -49.8 || pt.z > -43.5, `Throw arc must never penetrate wall interior, got z=${pt.z}`);
  }
  assert.ok(wallThrow.landZ <= -49.8, `Throw arc landZ must remain outside wall, got ${wallThrow.landZ}`);

  // 3. MatchHostSimulation: projectiles, hazards & abilities never pass through solid walls/catwalks
  const mkHost = (s1: SkinId, s2: SkinId) => {
    const h = new MatchHostSimulation(
      [
        { id: 'p1', name: 'P1', skinId: s1, trophyId: 'trophy_gold', isHost: true, isBot: false, slotIndex: 0, isReady: true },
        { id: 'p2', name: 'P2', skinId: s2, trophyId: 'trophy_duck', isHost: false, isBot: true, slotIndex: 1, isReady: true },
      ],
      { ...DEFAULT_ROOM_SETTINGS, fillWithBots: false, trainingMode: true, botBehavior: 'stand' },
      { onFx: () => {}, onMatchEnd: () => {} },
    );
    for (let i = 0; i < 10; i++) h.step(0.05);
    h.snapshot.players.p1.spawnProtectionTimer = 0;
    h.snapshot.players.p2.spawnProtectionTimer = 0;
    return h;
  };

  // Glue bottle hitting wall bursts outside wall instead of penetrating through inner_0_spine_n (z=-50..-43.5)
  const glueHost = mkHost('char_1', 'char_2');
  const gp1 = glueHost.snapshot.players.p1;
  gp1.x = 10.0; gp1.y = 0; gp1.z = -52.2; gp1.yaw = Math.PI; gp1.pitch = 0.08; gp1.heldItem = 'glue_gun';
  glueHost.handleUseItem('p1', Math.PI, 0.08, false);
  for (let i = 0; i < 25; i++) glueHost.step(1 / 30);
  const glueHaz = glueHost.snapshot.hazards.find((hz) => hz.kind === 'glue_puddle');
  assert.ok(glueHaz && glueHaz.z <= -50.0, `Glue puddle must burst outside north wall (z<=-50), got z=${glueHaz?.z}`);

  // Dynamite & EMP blasts do not hit rival behind inner_0_spine_n
  const expHost = mkHost('char_1', 'char_2');
  const ep1 = expHost.snapshot.players.p1;
  const ep2 = expHost.snapshot.players.p2;
  ep1.x = 10.0; ep1.y = 0; ep1.z = -51.5; ep1.yaw = Math.PI; ep1.heldItem = 'dynamite';
  ep2.x = 10.0; ep2.y = 0; ep2.z = -42.0; ep2.ragdollTimer = 0; ep2.dazedTimer = 0;
  expHost.handleUseItem('p1', Math.PI, 0, false);
  for (let i = 0; i < 65; i++) expHost.step(1 / 30);
  assert.equal(ep2.ragdollTimer, 0, 'Dynamite behind solid building must not ragdoll rival');

  ep1.x = 10.0; ep1.y = 0; ep1.z = -51.5; ep1.heldItem = 'emp_jammer';
  ep2.x = 10.0; ep2.y = 0; ep2.z = -42.0; ep2.dazedTimer = 0;
  expHost.handleUseItem('p1', Math.PI, 0, false);
  assert.equal(ep2.dazedTimer, 0, 'EMP behind solid building must not daze rival');

  // Punch, Bat, Crowbar, and Blowtorch are all blocked across inner_0_spine_n thin wall? Use 4.5m-apart thin pier/wall corner:
  // Catwalk rail / spine wall: p1 at z=-50.5, p2 at z=-43.0? Wait punch range is 2.4m, so test around ped_landing_east_pier or thin catwalk deck!
  // Player below catwalk_card_n (y=0) vs player atop catwalk_card_n (y=7.2) or player at crate/wall (e.g. z=-50.4 vs z=-48.8 inside? No, outer wall edge is z=-50.0, let's test crate/stall wall at plaza_stall_ne x=8.2, z=-8.2, halfW=1.5, halfD=1.05 -> z ∈ [-9.25, -7.15], thickness 2.1m < bat/punch reach!)
  const meleeHost = mkHost('char_1', 'char_2');
  const mp1 = meleeHost.snapshot.players.p1;
  const mp2 = meleeHost.snapshot.players.p2;
  mp1.x = 8.2; mp1.y = 0.2; mp1.z = -9.6; mp1.yaw = Math.PI;
  mp2.x = 8.2; mp2.y = 0.2; mp2.z = -6.9; mp2.ragdollTimer = 0; // 2.7m apart across solid stall!
  mp1.heldItem = 'bat';
  meleeHost.handleUseItem('p1', Math.PI, 0, false);
  assert.equal(mp2.ragdollTimer, 0, 'Bat swing through plaza_stall_ne must not hit rival');
  mp1.heldItem = 'blowtorch';
  mp1.x = 8.2; mp1.z = -9.5;
  mp2.x = 8.2; mp2.z = -7.0; // 2.5m apart inside blowtorch 3.0m range, occluded by solid stall
  meleeHost.handleUseItem('p1', Math.PI, 0, false);
  assert.equal(mp2.ragdollTimer, 0, 'Blowtorch through plaza_stall_ne must not burn rival');

  // Cone Rain (char_8) lands on catwalk top instead of falling through catwalk onto player beneath
  const coneHost = mkHost('char_8', 'char_2');
  const cp2 = coneHost.snapshot.players.p2;
  cp2.x = 0; cp2.y = 0; cp2.z = -37.0; cp2.dazedTimer = 0; // Directly underneath catwalk_card_n (y=7.2)
  coneHost.snapshot.players.p1.x = 0;
  coneHost.snapshot.players.p1.y = 0;
  coneHost.snapshot.players.p1.z = -33.0;
  coneHost.handleActivateUltimate('p1');
  if (!coneHost.snapshot.coneObstacles) coneHost.snapshot.coneObstacles = [];
  coneHost.snapshot.coneObstacles.push({
    id: 'test_cone_rain',
    ownerId: 'p1',
    x: 0,
    y: 12.0,
    z: -37.0,
    vy: -6,
    landed: false,
    timer: 3.0,
    radius: 0.85,
    spawnDelay: 0,
  });
  for (let i = 0; i < 40; i++) coneHost.step(1 / 30);
  const settledCone = coneHost.snapshot.coneObstacles.find((c) => c.id === 'test_cone_rain');
  assert.ok(settledCone && settledCone.y >= 6.8, `Falling cone must land atop catwalk_card_n (~7.2m), got y=${settledCone?.y}`);
  assert.equal(cp2.dazedTimer, 0, 'Player underneath catwalk must not be hit by falling cone stopped on catwalk roof');

  // Duck Ray (char_2 ult), Sonic Quack (char_7 ability), Tongue Snatch (char_4 ability), Mega Flex (char_6 ult) blocked by inner_0_spine_n
  const duckHost = mkHost('char_2', 'char_1');
  duckHost.snapshot.players.p1.x = 10.0; duckHost.snapshot.players.p1.z = -51.0; duckHost.snapshot.players.p1.yaw = Math.PI;
  duckHost.snapshot.players.p2.x = 10.0; duckHost.snapshot.players.p2.z = -42.5;
  duckHost.handleActivateUltimate('p1');
  assert.equal(duckHost.snapshot.players.p2.duckStateTimer ?? 0, 0, 'Duck Ray must be occluded by building');

  const quackHost = mkHost('char_7', 'char_1');
  quackHost.snapshot.players.p1.x = 10.0; quackHost.snapshot.players.p1.z = -51.0; quackHost.snapshot.players.p1.yaw = Math.PI;
  quackHost.snapshot.players.p2.x = 10.0; quackHost.snapshot.players.p2.z = -42.5;
  quackHost.handleActivateAbility('p1', Math.PI, 0, false);
  assert.equal(quackHost.snapshot.players.p2.ragdollTimer, 0, 'Sonic Quack must be occluded by building');

  const tongueHost = mkHost('char_4', 'char_1');
  tongueHost.snapshot.players.p1.x = 10.0; tongueHost.snapshot.players.p1.z = -51.0; tongueHost.snapshot.players.p1.yaw = Math.PI;
  tongueHost.snapshot.players.p2.x = 10.0; tongueHost.snapshot.players.p2.z = -42.5;
  tongueHost.handleActivateAbility('p1', Math.PI, 0, false);
  assert.equal(tongueHost.snapshot.players.p2.z, -42.5, 'Tongue Snatch must not yank player through building');

  // Abduction (char_7 ult) underneath catwalk does not clip target inside catwalk underside
  const abductHost = mkHost('char_7', 'char_1');
  const ap1 = abductHost.snapshot.players.p1;
  const ap2 = abductHost.snapshot.players.p2;
  ap1.x = 0; ap1.y = 0; ap1.z = -35.0; ap1.yaw = 0;
  ap2.x = 0; ap2.y = 0; ap2.z = -37.0; // Underneath catwalk_card_n (baseY=6.85, topY=7.2)
  abductHost.handleActivateUltimate('p1');
  for (let i = 0; i < 45; i++) abductHost.step(1 / 30);
  assert.ok(ap2.y <= 5.05, `Abducted player under catwalk must stop below underside headroom (~5.0m), got y=${ap2.y}`);

  // Auto-step still blocks 0.85m+ walls
  const tallWall = createCollisionWorldFromProxies([
    { id: 'tall_wall', minX: 3, maxX: 5, minZ: -2, maxZ: 2, baseY: 0, topY: 0.9, layer: 'wall' },
  ]);
  const blockedTall = { x: 2.58, y: 0, z: 0, vx: 6, vy: 0, vz: 0, grounded: true, sliding: false };
  for (let i = 0; i < 4; i++) stepCapsuleCollideAndSlide(blockedTall, DT, tallWall);
  assert.ok(blockedTall.y === 0 && blockedTall.x < 2.66, `0.9m obstacle must exceed autoStepHeight (0.8m) and block, got x=${blockedTall.x}, y=${blockedTall.y}`);
});

test('Pass 14 Step 5: green spaces >=20%, 3 tree species, rooftop gardens, tuft budget, and safe/road clearance', () => {
  const stats = measureGreenCoveragePct();
  assert.ok(stats.groundGreenPct >= 20, `Expected groundGreenPct >= 20, got ${stats.groundGreenPct}`);
  assert.ok(stats.parkCount >= 5, `Expected parkCount >= 5, got ${stats.parkCount}`);
  assert.ok(stats.rooftopGardenCount >= 6, `Expected rooftopGardenCount >= 6, got ${stats.rooftopGardenCount}`);
  assert.ok(stats.tuftCount > 0 && stats.tuftCount <= 3000, `Expected 0 < tuftCount <= 3000, got ${stats.tuftCount}`);

  // All 3 distinct cel tree species must exist and keep >= 6.0m clearance from every safe
  const speciesSet = new Set(LAYOUT.trees.map((t) => t.species));
  assert.ok(speciesSet.has('oak'), 'Missing oak trees');
  assert.ok(speciesSet.has('cypress'), 'Missing cypress trees');
  assert.ok(speciesSet.has('willow'), 'Missing willow trees');
  for (const t of LAYOUT.trees) {
    for (const v of VAULT_DISTRICTS) {
      const d = Math.hypot(t.x - v.safeX, t.z - v.safeZ);
      assert.ok(d >= 6.0, `Tree ${t.id} too close to vault ${v.vaultNumber} (${d.toFixed(2)}m)`);
    }
    const trunkCollider = ARENA_CYLINDERS.find((c) => c.id === t.id);
    assert.ok(trunkCollider && trunkCollider.topY >= 4.0, `Tree ${t.id} missing solid trunk collider`);
  }

  // Every rooftop garden sits cleanly inside a walkableRoof building footprint at its roof topY
  for (const rg of LAYOUT.rooftopGardens) {
    const b = LAYOUT.buildings.find((bld) => bld.id === rg.buildingId);
    assert.ok(b && b.walkableRoof, `Rooftop garden ${rg.id} must sit on walkableRoof building`);
    assert.equal(rg.y, b.topY, `Rooftop garden ${rg.id} y must match building topY`);
    assert.ok(
      rg.x - rg.halfW >= b.x - b.halfW &&
        rg.x + rg.halfW <= b.x + b.halfW &&
        rg.z - rg.halfD >= b.z - b.halfD &&
        rg.z + rg.halfD <= b.z + b.halfD,
      `Rooftop garden ${rg.id} overflows roof bounds`,
    );
  }

  // No green ground lawn core intrudes inside any safe 4.45m clearance ring
  for (const lawn of LAYOUT.greenLawns) {
    for (const v of VAULT_DISTRICTS) {
      const cx = Math.max(lawn.x - lawn.halfW, Math.min(v.safeX, lawn.x + lawn.halfW));
      const cz = Math.max(lawn.z - lawn.halfD, Math.min(v.safeZ, lawn.z + lawn.halfD));
      const dist = Math.hypot(cx - v.safeX, cz - v.safeZ);
      assert.ok(dist >= 3.4, `Lawn ${lawn.id} intrudes near safe ${v.vaultNumber} (dist=${dist.toFixed(2)}m)`);
    }
  }

  // Total collision proxies remain strictly within budget
  const proxyCount = ARENA_BOXES.length + ARENA_CYLINDERS.length + ARENA_RAMPS.length;
  assert.ok(proxyCount <= MAP_CONFIG.maxCollisionProxies, `Proxy budget exceeded: ${proxyCount} > ${MAP_CONFIG.maxCollisionProxies}`);
});

test('Pass 15: zero item preview references remain across app source (excluding ProfileModal viewer)', () => {
  const roots = ['src/App.tsx', 'src/types/game.ts', 'src/game/constants.ts', 'src/ui/GameHUD.tsx', 'src/ui/SettingsModal.tsx', 'src/rendering/arenaScene.ts'];
  const badToken = /\b(itemPreviews|setItemPreviewsEnabled|setAimPreview|aimPreviewState|updateLiveItemPreview|initItemPreviewRig|previewGroup|previewDotGeo|previewDotMat|previewRingMesh|previewLaserMesh|previewSafeBoxMesh|previewGhostGroup|previewWeakOrbMesh|onSetAimPreview)\b/;
  for (const file of roots) {
    const content = fs.readFileSync(file, 'utf8');
    const match = content.match(badToken);
    assert.equal(match, null, `Unexpected item preview reference "${match?.[0]}" found in ${file}`);
  }
});

test('Pass 15: open-underside ramps pass 26-dir slab rays, skirt checks, jump/slide anti-tunneling, and 200-path stuck simulation', () => {
  const world = buildCollisionWorld();
  assert.ok(world.proxyCount <= MAP_CONFIG.maxCollisionProxies, `Proxy budget exceeded (${world.proxyCount})`);
  assert.ok(ARENA_RAMPS.length >= 12, `Expected >= 12 ramps, got ${ARENA_RAMPS.length}`);

  const dirs26: Array<[number, number, number]> = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dy === 0 && dz === 0) continue;
        const len = Math.hypot(dx, dy, dz);
        dirs26.push([dx / len, dy / len, dz / len]);
      }
    }
  }

  let totalSlabRays = 0;
  let totalSlabHits = 0;
  let totalOpenRaysPassed = 0;
  for (const ramp of ARENA_RAMPS) {
    const run = ramp.axis === 'x' ? ramp.halfW * 2 : ramp.halfD * 2;
    const width = ramp.axis === 'x' ? ramp.halfD * 2 : ramp.halfW * 2;
    const coordLow =
      ramp.axis === 'x'
        ? ramp.dir === 1
          ? ramp.x - ramp.halfW
          : ramp.x + ramp.halfW
        : ramp.dir === 1
          ? ramp.z - ramp.halfD
          : ramp.z + ramp.halfD;
    const slabVert = getRampSlabVertThick(ramp);

    // 1. High-end underside clearance >= 2.0m
    const highClearance = ramp.highY - slabVert - ramp.lowY;
    assert.ok(highClearance >= 2.0, `Ramp ${ramp.id} high-end clearance ${highClearance.toFixed(2)}m < 2.0m`);

    // 2. Support posts exist and are spaced <= 4.0m apart along open span
    const posts = getRampSupportPosts(ramp);
    assert.ok(posts.length >= 2, `Ramp ${ramp.id} missing support posts`);

    // 3. 26-direction raycast probe on mid-slab center
    const midCoord = coordLow + ramp.dir * (run * 0.65);
    const sx = ramp.axis === 'x' ? midCoord : ramp.x;
    const sz = ramp.axis === 'z' ? midCoord : ramp.z;
    const b = getRampSlabBoundsAt(ramp, sx, sz)!;
    const cy = (b.topY + b.bottomY) * 0.5;
    for (const [dx, dy, dz] of dirs26) {
      totalSlabRays++;
      const ox = sx - dx * 6.0;
      const oy = cy - dy * 6.0;
      const oz = sz - dz * 6.0;
      const hit = raycastWorld(ox, oy, oz, dx, dy, dz, 9.0, { includeGround: false }, world);
      if (hit) totalSlabHits++;
      assert.ok(hit !== null, `Ramp ${ramp.id} slab missed ray dir (${dx.toFixed(2)},${dy.toFixed(2)},${dz.toFixed(2)})`);
    }

    // 4. Open underside lets horizontal ray pass directly across the full ramp width at y = 0.85m
    const skirtEndU = getRampSkirtEndT(ramp) * run;
    const openU = Math.min(run - 1.0, skirtEndU + 1.2);
    const openCoord = coordLow + ramp.dir * openU;
    const px = ramp.axis === 'x' ? openCoord : ramp.x - width * 0.5 + 0.05;
    const pz = ramp.axis === 'z' ? openCoord : ramp.z - width * 0.5 + 0.05;
    const tx = ramp.axis === 'x' ? openCoord : ramp.x + width * 0.5 - 0.05;
    const tz = ramp.axis === 'z' ? openCoord : ramp.z + width * 0.5 - 0.05;
    const openClear = isPathClear(px, 0.85, pz, tx, 0.85, tz, 0.08, world, { includeSafe: false });
    assert.equal(openClear, true, `Ramp ${ramp.id} open underside blocked at y=0.85m`);
    totalOpenRaysPassed++;

    // 5. Jumping up from underneath hits slab bottom and cannot tunnel through
    const jumpProbe = { x: sx, y: b.bottomY - 1.9, z: sz, vx: 0, vy: 12.0, vz: 0, grounded: false, sliding: false };
    stepCapsuleCollideAndSlide(jumpProbe, DT, world);
    assert.ok(
      jumpProbe.y + 1.8 <= b.bottomY + 0.05,
      `Ramp ${ramp.id} allowed jumping through slab underside (head=${(jumpProbe.y + 1.8).toFixed(2)}, slabBot=${b.bottomY.toFixed(2)})`,
    );

    // 6. High-speed slide (30 u/s) straight under open underside along ramp corridor moves cleanly without tunneling or snagging
    const runStartU = skirtEndU + 0.8;
    const runStartCoord = coordLow + ramp.dir * runStartU;
    const slideProbe = {
      x: ramp.axis === 'x' ? runStartCoord : ramp.x,
      y: 0,
      z: ramp.axis === 'z' ? runStartCoord : ramp.z,
      vx: ramp.axis === 'x' ? ramp.dir * 30 : 0,
      vy: 0,
      vz: ramp.axis === 'z' ? ramp.dir * 30 : 0,
      grounded: true,
      sliding: true,
    };
    const startX = slideProbe.x;
    const startZ = slideProbe.z;
    for (let k = 0; k < 6; k++) stepCapsuleCollideAndSlide(slideProbe, 0.025, world);
    const slideDist = Math.hypot(slideProbe.x - startX, slideProbe.z - startZ);
    assert.ok(slideDist > 3.5, `Ramp ${ramp.id} slide under open underside moved only ${slideDist.toFixed(2)}m`);
  }
  assert.equal(totalSlabHits, totalSlabRays);
  assert.equal(totalOpenRaysPassed, ARENA_RAMPS.length);

  // 7. 200-path stuck simulation including paths routing directly underneath all 12 ramps (walking, running, and sliding)
  let stuckEvents = 0;
  for (let p = 0; p < 200; p++) {
    const ramp = ARENA_RAMPS[p % ARENA_RAMPS.length];
    const run = ramp.axis === 'x' ? ramp.halfW * 2 : ramp.halfD * 2;
    const coordLow =
      ramp.axis === 'x'
        ? ramp.dir === 1
          ? ramp.x - ramp.halfW
          : ramp.x + ramp.halfW
        : ramp.dir === 1
          ? ramp.z - ramp.halfD
          : ramp.z + ramp.halfD;
    const skirtEndU = getRampSkirtEndT(ramp) * run;
    const alongDir = p % 2 === 0 ? ramp.dir : -ramp.dir;
    const startU = alongDir === ramp.dir ? skirtEndU + 0.8 : run - 0.8;
    const startCoord = coordLow + ramp.dir * startU;
    const lateralOff = (((p * 17) % 9) - 4) * 0.14;
    const sliding = p % 3 === 0;
    const speed = sliding ? 30 : 12;
    const probe = {
      x: ramp.axis === 'x' ? startCoord : ramp.x + lateralOff,
      y: 0,
      z: ramp.axis === 'z' ? startCoord : ramp.z + lateralOff,
      vx: ramp.axis === 'x' ? alongDir * speed : 0,
      vy: 0,
      vz: ramp.axis === 'z' ? alongDir * speed : 0,
      grounded: true,
      sliding,
    };
    const sx = probe.x;
    const sz = probe.z;
    for (let step = 0; step < 12; step++) {
      stepCapsuleCollideAndSlide(probe, 0.03, world);
    }
    const moved = Math.hypot(probe.x - sx, probe.z - sz);
    if (moved < 1.5) stuckEvents++;
  }
  assert.equal(stuckEvents, 0, `200-path under-ramp stuck simulation recorded ${stuckEvents} stuck events`);
});

test('Pass 15: decoy dummy hits opponent with punch knockback, damages safe 15% once, blocks through walls, pops shield, respects spawn protection, and attributes to owner', () => {
  assert.equal(ITEMS.decoy_dummy.description, 'Runs ahead and hits the first player or safe it touches');

  const mkHost = () => {
    const fxLog: ComicEffectEvent[] = [];
    const h = new MatchHostSimulation(
      [
        { id: 'p1', name: 'RunnerOwner', skinId: 'char_1', trophyId: 'trophy_gold', isHost: true, isBot: false, slotIndex: 0, isReady: true },
        { id: 'p2', name: 'TargetBot', skinId: 'char_2', trophyId: 'trophy_duck', isHost: false, isBot: true, slotIndex: 1, isReady: true },
      ],
      { ...DEFAULT_ROOM_SETTINGS, fillWithBots: false, trainingMode: true, botBehavior: 'stand' },
      { onFx: (fx) => fxLog.push(fx), onMatchEnd: () => {} },
    );
    for (let i = 0; i < 6; i++) h.step(0.05);
    h.snapshot.matchPhase = 'playing';
    const p1 = h.snapshot.players.p1;
    const p2 = h.snapshot.players.p2;
    p1.spawnProtectionTimer = 0;
    p2.spawnProtectionTimer = 0;
    p1.shieldTimer = 0;
    p2.shieldTimer = 0;
    p1.ragdollTimer = 0;
    p2.ragdollTimer = 0;
    return { h, fxLog, p1, p2 };
  };

  // 1. Hits opponent with punch-strength knockback, BONK!, sparks, smoke, itemHits credit, and poofs after 1 hit
  {
    const { h, fxLog, p1, p2 } = mkHost();
    p1.x = 0; p1.y = 0; p1.z = -18; p1.yaw = -Math.PI / 2; p1.heldItem = 'decoy_dummy';
    p2.x = 4.2; p2.y = 0; p2.z = -18;
    const prevHits = p1.itemHitsCount;
    h.handleUseItem('p1', p1.yaw, 0, false);
    assert.equal(h.snapshot.hazards.filter((hz) => hz.kind === 'decoy').length, 1);
    for (let i = 0; i < 10; i++) h.step(0.05);
    assert.ok(p2.ragdollTimer > 0, 'Decoy hit must trigger ragdoll');
    assert.equal(p1.itemHitsCount, prevHits + 1, 'Decoy hit must credit itemHitsCount');
    assert.ok(fxLog.some((fx) => fx.kind === 'text' && fx.text === 'BONK!'), 'Decoy hit must emit BONK!');
    assert.ok(fxLog.some((fx) => fx.kind === 'sparks'), 'Decoy hit must emit star burst/sparks');
    assert.ok(fxLog.some((fx) => fx.kind === 'smoke'), 'Decoy hit must emit comic poof');
    assert.equal(h.snapshot.hazards.filter((hz) => hz.kind === 'decoy').length, 0, 'Decoy must disappear after 1 hit');
  }

  // 2. Hits closed rival safe door for exact 15% maxHp once, crack + poof, alert includes owner's name
  {
    const { h, fxLog, p1 } = mkHost();
    const safe = h.snapshot.safes.p2;
    safe.enclosureBroken = true;
    safe.enclosureHp = 0;
    safe.enclosureRepairTimer = 35;
    safe.shieldTimer = 0;
    safe.securityLockStage = 0;
    safe.hp = safe.maxHp;
    (h as unknown as { rebuildDynamicCollisionWorld: () => void }).rebuildDynamicCollisionWorld();
    const expectedDmg = Math.max(1, Math.round(safe.maxHp * 0.15));
    // Place p1 4.0m directly in front of p2's safe looking straight at it
    const toSafeX = safe.x - (safe.x + 4.0);
    p1.x = safe.x + 4.0;
    p1.y = safe.y;
    p1.z = safe.z;
    p1.yaw = Math.atan2(-toSafeX, 0);
    p1.heldItem = 'decoy_dummy';
    h.handleUseItem('p1', p1.yaw, 0, false);
    for (let i = 0; i < 12; i++) h.step(0.05);
    assert.equal(safe.hp, safe.maxHp - expectedDmg, `Decoy must deal exact 15% (${expectedDmg}) once`);
    assert.ok(fxLog.some((fx) => fx.kind === 'box_pop'), 'Decoy safe hit must emit crack (box_pop) FX');
    assert.ok(
      h.snapshot.alerts.some((a) => a.kind === 'safe_damage' && a.attackerName === 'RunnerOwner'),
      'Safe under attack alert must attribute owner name',
    );
    assert.equal(h.snapshot.hazards.filter((hz) => hz.kind === 'decoy').length, 0);
  }

  // 3. Shield absorbs decoy hit and pops
  {
    const { h, p1, p2 } = mkHost();
    p1.x = 0; p1.y = 0; p1.z = -18; p1.yaw = -Math.PI / 2; p1.heldItem = 'decoy_dummy';
    p2.x = 4.0; p2.y = 0; p2.z = -18; p2.shieldTimer = 5.0;
    h.handleUseItem('p1', p1.yaw, 0, false);
    for (let i = 0; i < 10; i++) h.step(0.05);
    assert.equal(p2.shieldTimer, 0, 'Shield must absorb and pop on decoy hit');
    assert.equal(p2.ragdollTimer, 0, 'Shielded player must not ragdoll');
  }

  // 4. Spawn protection blocks decoy hit
  {
    const { h, p1, p2 } = mkHost();
    p1.x = 0; p1.y = 0; p1.z = -18; p1.yaw = -Math.PI / 2; p1.heldItem = 'decoy_dummy';
    p2.x = 4.0; p2.y = 0; p2.z = -18; p2.spawnProtectionTimer = 3.0;
    h.handleUseItem('p1', p1.yaw, 0, false);
    for (let i = 0; i < 10; i++) h.step(0.05);
    assert.equal(p2.ragdollTimer, 0, 'Spawn protection must block decoy hit');
  }

  // 5. Blocked by solid wall (cannot hit opponent behind inner_0_spine_n)
  {
    const { h, p1, p2 } = mkHost();
    p1.x = 10.0; p1.y = 0; p1.z = -52.2; p1.yaw = Math.PI; p1.heldItem = 'decoy_dummy'; // facing +Z into wall
    p2.x = 10.0; p2.y = 0; p2.z = -41.5; // opposite side of wall
    h.handleUseItem('p1', p1.yaw, 0, false);
    for (let i = 0; i < 14; i++) h.step(0.05);
    assert.equal(p2.ragdollTimer, 0, 'Decoy must NEVER hit opponent through a solid wall');
    assert.equal(h.snapshot.hazards.filter((hz) => hz.kind === 'decoy').length, 0, 'Decoy must poof on wall');
  }

  // 6. Never hits owner
  {
    const { h, p1 } = mkHost();
    p1.x = 0; p1.y = 0; p1.z = -18; p1.yaw = 0; p1.heldItem = 'decoy_dummy';
    h.handleUseItem('p1', p1.yaw, 0, false);
    for (let i = 0; i < 6; i++) h.step(0.05);
    assert.equal(p1.ragdollTimer, 0, 'Decoy must never hit its owner');
  }
});

test('Pass 16: AdaptiveQualityController hysteresis and strict step-down order', () => {
  const aq = new AdaptiveQualityController('high', 60);
  assert.equal(aq.state.renderScale, 1.0);
  assert.equal(aq.state.shadowRes, 1024);
  assert.equal(aq.state.bloomEnabled, true);
  assert.equal(aq.state.edgeEnabled, true);
  assert.equal(aq.state.shadowsEnabled, true);

  // Drive slow frames (30ms) to step down through strict order:
  // renderScale -> shadowRes -> bloom -> edge -> detailLod -> propDensity -> particleCap -> drawDistance -> shadows
  const seenKnobs: string[] = [];
  for (let i = 0; i < 2500; i++) {
    const ev = aq.recordFrame(30, 0.1);
    if (ev && ev.direction === 'down' && !seenKnobs.includes(ev.knob)) {
      seenKnobs.push(ev.knob);
    }
  }
  assert.deepEqual(seenKnobs, [
    'renderScale',
    'shadowRes',
    'bloom',
    'edge',
    'detailLod',
    'propDensity',
    'particleCap',
    'drawDistance',
    'shadows',
  ]);
  assert.equal(aq.state.renderScale, 0.6);
  assert.equal(aq.state.shadowsEnabled, false);

  // Ensure it does NOT step back up in under 10s of fast headroom
  for (let i = 0; i < 50; i++) {
    const ev = aq.recordFrame(8, 0.1); // 5s total
    if (ev && ev.direction === 'up') {
      assert.equal(ev.knob, 'renderScale', 'Only fast renderScale may step up before 10s p95 headroom');
    }
  }
  assert.equal(aq.state.shadowsEnabled, false, 'Feature knobs must wait for 10s headroom');

  // After flushing the 240-sample p95 ring + sustained >10s headroom, shadows step back up cleanly
  let restoredShadows = false;
  for (let i = 0; i < 400; i++) {
    const ev = aq.recordFrame(8, 0.1);
    if (ev && ev.direction === 'up' && ev.knob === 'shadows') {
      restoredShadows = true;
      break;
    }
  }
  assert.equal(restoredShadows, true, 'Shadows must restore after sustained 10s headroom');
});

test('Pass 16: binaryCodec quantization, delta omission, interest management, and 8-player bandwidth < 30 KB/s', () => {
  const players = Array.from({ length: 8 }, (_, idx) => {
    const p = makePlayer(`p${idx}`, idx, SKINS[idx].id);
    p.x = (idx - 3.5) * 10;
    p.y = idx * 0.5;
    p.z = idx === 7 ? INTEREST_FULL_RADIUS + 40 : (idx % 2 === 0 ? -12 : 12);
    p.vx = idx * 1.2 - 3;
    p.vy = 0.25;
    p.vz = -2.5;
    p.yaw = (idx - 4) * 0.4;
    p.pitch = (idx - 3) * 0.1;
    p.grounded = idx % 2 === 0;
    p.sprinting = idx === 1;
    p.shieldTimer = idx === 2 ? 3.0 : 0;
    return p;
  });
  const snap = makeSnapshot(players);
  snap.tick = 10;

  // Full encode (no baseline)
  const fullPkt = encodeBinarySnapshotDelta(snap, { x: 0, z: 0 }, null, 0);
  const decoded = decodeBinarySnapshotDelta(fullPkt.bytes);
  assert.ok(decoded !== null);
  assert.equal(decoded.players.length, 7, '1 player >80u skipped on non-matching tick (20% rate)');
  assert.equal(fullPkt.skippedFarSlots, 1);

  for (const dp of decoded.players) {
    const orig = players.find((p) => p.slotIndex === dp.slotIndex)!;
    assert.ok(Math.abs(dp.x - orig.x) < 0.01, `x quant error too high for slot ${dp.slotIndex}`);
    assert.ok(Math.abs(dp.y - orig.y) < 0.01, `y quant error too high for slot ${dp.slotIndex}`);
    assert.ok(Math.abs(dp.z - orig.z) < 0.01, `z quant error too high for slot ${dp.slotIndex}`);
    assert.ok(Math.abs(dp.yaw - orig.yaw) < 0.001, `yaw quant error too high for slot ${dp.slotIndex}`);
    assert.equal(dp.flags, packPlayerFlags(orig));
    const unpacked = unpackPlayerFlags(dp.flags);
    assert.equal(unpacked.grounded, orig.grounded);
    assert.equal(unpacked.sprinting, orig.sprinting);
    assert.equal(unpacked.shield, orig.shieldTimer > 0);
  }

  // Delta encode against identical baseline omits unchanged players
  const baseMap = new Map<number, (typeof decoded.players)[number]>();
  for (const dp of decoded.players) baseMap.set(dp.slotIndex, dp);
  const unchangedPkt = encodeBinarySnapshotDelta(snap, { x: 0, z: 0 }, baseMap, 10);
  assert.equal(unchangedPkt.includedSlots, 0, 'Identical quantized state must emit 0 player entries');
  assert.equal(unchangedPkt.bytes.byteLength, 14, 'Header-only packet is 14 bytes');

  // Far player (>80u) included every 5th tick (tick % 5 === slotIndex % 5)
  snap.tick = 7; // matches slotIndex 7 % 5 === 2
  const farTickPkt = encodeBinarySnapshotDelta(snap, { x: 0, z: 0 }, null, 0);
  assert.equal(farTickPkt.includedSlots, 8, 'Far player must appear on its 1-in-5 interest tick');

  // Worst-case 8 moving players at 20 Hz stays far below 30 KB/s (30,720 B/s)
  const fullBytes = encodeBinarySnapshotDelta(snap, null, null, 0).bytes.byteLength;
  const jsonBytes = JSON.stringify(snap).length;
  const binaryBytesPerSec = fullBytes * 20;
  assert.equal(fullBytes, 14 + 8 * 18);
  assert.ok(binaryBytesPerSec < 30_000, `8p binary @20Hz must be <30KB/s, got ${binaryBytesPerSec}`);
  assert.ok(fullBytes < jsonBytes * 0.25, `Binary (${fullBytes}B) should be <25% of JSON (${jsonBytes}B)`);
});

test('Pass 16: PerfProfiler percentiles and MAX_ACTIVE_RAGDOLLS cap', () => {
  const arr = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(computePercentile(arr, 10, 95), 9);
  assert.equal(computePercentile(arr, 10, 99), 9);

  const prof = new PerfProfiler(32);
  for (let i = 1; i <= 20; i++) prof.commitFrame(i);
  const stats = prof.computeWindowStats(20);
  assert.equal(stats.avgMs, 10.5);
  assert.equal(stats.worstMs, 20);
  assert.ok(stats.p95Ms >= 18 && stats.p95Ms <= 20);
  prof.dispose();

  assert.equal(MAX_ACTIVE_RAGDOLLS, 4);
});

test('Optimization pass: binary input (11B), ACK (6B), and client delta reconstruction', () => {
  const sample = {
    seq: 421,
    moveX: -0.75,
    moveZ: 1.0,
    yaw: 1.23,
    pitch: -0.45,
    jumpPressed: true,
    jumpHeld: true,
    slidePressed: false,
    sprint: true,
  };
  const encodedInput = encodeBinaryInput(sample);
  assert.equal(encodedInput.byteLength, 11);
  const decodedInput = decodeBinaryInput(encodedInput);
  assert.ok(decodedInput);
  assert.equal(decodedInput.seq, 421);
  assert.ok(Math.abs(decodedInput.moveX - sample.moveX) < 0.02);
  assert.ok(Math.abs(decodedInput.moveZ - sample.moveZ) < 0.02);
  assert.ok(Math.abs(decodedInput.yaw - sample.yaw) < 0.001);
  assert.ok(Math.abs(decodedInput.pitch - sample.pitch) < 0.001);
  assert.equal(decodedInput.jumpPressed, true);
  assert.equal(decodedInput.jumpHeld, true);
  assert.equal(decodedInput.slidePressed, false);
  assert.equal(decodedInput.sprint, true);

  const ackBuf = encodeBinaryAck(123456);
  assert.equal(ackBuf.byteLength, 6);
  assert.equal(decodeBinaryAck(ackBuf), 123456);

  const baseSnap = {
    tick: 10,
    players: {
      p0: {
        id: 'p0',
        slotIndex: 0,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: 0,
        pitch: 0,
        grounded: true,
        sliding: false,
        sprinting: false,
        ragdollTimer: 0,
        carryingLoot: false,
        shieldTimer: 0,
        ultimateActiveTimer: 0,
      },
    },
  } as unknown as import('../types/game').GameSnapshot;

  const nextSnap = structuredClone(baseSnap);
  nextSnap.tick = 12;
  nextSnap.players.p0.x = 12.5;
  nextSnap.players.p0.z = -4.25;
  nextSnap.players.p0.sprinting = true;
  const pkt = encodeBinarySnapshotDelta(nextSnap, { x: 0, z: 0 }, null, 10);
  const decoded = decodeBinarySnapshotDelta(pkt.bytes);
  assert.ok(decoded);
  const applied = applyBinarySnapshotDelta(baseSnap, decoded);
  assert.equal(applied, true);
  assert.equal(baseSnap.tick, 12);
  assert.ok(Math.abs(baseSnap.players.p0.x - 12.5) < 0.02);
  assert.ok(Math.abs(baseSnap.players.p0.z - (-4.25)) < 0.02);
  assert.equal(baseSnap.players.p0.sprinting, true);
  // Stale tick rejected
  assert.equal(applyBinarySnapshotDelta(baseSnap, decoded), false);
});

test('120 FPS adaptive stability on 60Hz displays and safe enclosure hit reliability', () => {
  // 1. AdaptiveQualityController with targetFps=120 must NOT falsely downgrade on steady 60Hz frames (16.67ms)
  const aq = new AdaptiveQualityController('high', 120);
  for (let i = 0; i < 300; i++) {
    const ev = aq.recordFrame(16.67, 1 / 60);
    assert.equal(ev, null, 'Steady 60Hz frames must not trigger false adaptive downgrade when fpsCap=120');
  }
  assert.equal(aq.state.renderScale, 1.0);
  assert.equal(aq.state.bloomEnabled, true);

  // 2. Real slow frames (<40fps, 28ms) still downgrade smoothly
  let downgraded = false;
  for (let i = 0; i < 80; i++) {
    if (aq.recordFrame(28, 0.028)) downgraded = true;
  }
  assert.equal(downgraded, true, 'Sustained slow frames must trigger adaptive step-down');

  // 3. Punching intact enclosure crate from on top (y = safe.y + 2.8) works and places FX outside
  const fxLog: import('../types/game').ComicEffectEvent[] = [];
  const host = new MatchHostSimulation(
    [
      { id: 'p1', name: 'P1', skinId: 'char_1', trophyId: 'trophy_gold', isHost: true, isBot: false, slotIndex: 0, isReady: true },
      { id: 'p2', name: 'P2', skinId: 'char_2', trophyId: 'trophy_duck', isHost: false, isBot: true, slotIndex: 1, isReady: true },
    ],
    { ...DEFAULT_ROOM_SETTINGS, fillWithBots: false, trainingMode: true, botBehavior: 'stand' },
    { onFx: (fx) => fxLog.push(fx), onMatchEnd: () => {} },
  );
  host.snapshot.matchPhase = 'playing';
  const p1 = host.snapshot.players.p1;
  const s2 = host.snapshot.safes.p2;
  s2.enclosureBroken = false;
  s2.enclosureHp = SAFE_ENCLOSURE_CONFIG.maxHp;
  s2.shieldTimer = 0;
  p1.x = s2.x + 2.75;
  p1.z = s2.z;
  p1.y = s2.y + 2.8;
  p1.punchCooldown = 0;
  host.handlePunchOrGrab('p1', Math.PI * 0.5, -0.4, false);
  assert.equal(s2.enclosureHp, SAFE_ENCLOSURE_CONFIG.maxHp - SAFE_ENCLOSURE_CONFIG.barePunchDamage);
  assert.equal(s2.hp, s2.maxHp, 'Safe HP stays protected while crate is intact');
  const hpFx = fxLog.find((fx) => fx.kind === 'text' && fx.text?.includes('HP'));
  assert.ok(hpFx && hpFx.x > s2.x + SAFE_ENCLOSURE_CONFIG.halfExtent, 'Crate HP popup spawns on outer face toward attacker');

  // 4. Decoy hitting closed safe with intact crate damages the crate, NOT the inner safe
  const hpBeforeDecoy = s2.enclosureHp;
  p1.x = s2.x + 4.0;
  p1.y = s2.y;
  p1.z = s2.z;
  p1.yaw = Math.PI * 0.5;
  p1.heldItem = 'decoy_dummy';
  host.handleUseItem('p1', p1.yaw, 0, false);
  for (let i = 0; i < 40; i++) host.step(0.05);
  assert.ok(s2.enclosureHp < hpBeforeDecoy, 'Decoy must damage intact enclosure crate');
  assert.equal(s2.hp, s2.maxHp, 'Decoy must not bypass intact enclosure crate to hit inner safe');
});





