import {
  ABILITY_CONFIG,
  ALL_ITEM_IDS,
  BOX_RESPAWN_BY_FREQ,
  LOCKPICK_CONFIG,
  OBJECTIVE_CONFIG,
  RAGDOLL_CONFIG,
  SAFE_ENCLOSURE_CONFIG,
  SAFE_HP_BY_TOUGHNESS,
  SAFE_VAULT_CONFIG,
  TROPHY_RAID_CONFIG,
  ULTIMATE_CONFIG,
  getCharacterObjectiveSpec,
} from './constants';
import { ARENA_HALF_SIZE, groundHeightAt } from './cityLayout';
import {
  CollisionWorld,
  STATIC_COLLISION_WORLD,
  isPathClear,
  sphereSweepWorld,
  stepCapsuleCollideAndSlide,
} from './collision';
import {
  MovementRuntimeState,
  MovementStepEvents,
  createMovementRuntime,
  stepPlayerMovement,
} from './movement';
import {
  CharacterObjectiveProgress,
  ComicEffectEvent,
  GameSnapshot,
  InputSample,
  ItemId,
  LockpickZoneBounds,
  MatchResultSummary,
  PlayerNotification,
  PlayerState,
  RoomSettings,
  SafeState,
  SkinId,
} from '../types/game';
import { TELEMETRY } from './telemetry';

export type PhysicsRuntimeState = MovementRuntimeState;
export { createMovementRuntime };

export function getEffectiveTrophiesToWin(settings: RoomSettings, playerCount: number): number {
  const opponents = Math.max(1, playerCount - 1);
  const cappedByOpponents = opponents * TROPHY_RAID_CONFIG.maxMultiplierPerOpponent;
  return Math.max(
    TROPHY_RAID_CONFIG.minTrophiesToWin,
    Math.min(TROPHY_RAID_CONFIG.maxTrophiesToWin, settings.trophiesToWin, cappedByOpponents),
  );
}

export function createCharacterObjectiveProgress(skinId: SkinId): CharacterObjectiveProgress {
  const spec = getCharacterObjectiveSpec(skinId);
  const progress: CharacterObjectiveProgress = {
    id: spec.id,
    title: spec.name,
    description: spec.description,
    boxesBroken: 0,
    punchesLanded: 0,
    itemHits: 0,
    safesOpened: 0,
    lootKnockedOut: 0,
    progressNorm: 0,
    fractionText: '',
    unlocked: false,
  };
  progress.fractionText = formatCharacterObjectiveFraction(progress, skinId);
  return progress;
}

export function formatCharacterObjectiveFraction(
  obj: CharacterObjectiveProgress,
  skinId: SkinId,
): string {
  const req = getCharacterObjectiveSpec(skinId).requirements;
  const parts: string[] = [];
  if (req.boxesBroken) parts.push(`${Math.min(obj.boxesBroken, req.boxesBroken)}/${req.boxesBroken}`);
  if (req.punchesLanded)
    parts.push(`${Math.min(obj.punchesLanded, req.punchesLanded)}/${req.punchesLanded}`);
  if (req.itemHits) parts.push(`${Math.min(obj.itemHits, req.itemHits)}/${req.itemHits}`);
  if (req.safesOpened) parts.push(`${Math.min(obj.safesOpened, req.safesOpened)}/${req.safesOpened}`);
  if (req.lootKnockedOut)
    parts.push(`${Math.min(obj.lootKnockedOut, req.lootKnockedOut)}/${req.lootKnockedOut}`);
  return parts.join(' · ') || '0/1';
}

export function recomputeCharacterObjectiveProgress(player: PlayerState): void {
  const spec = getCharacterObjectiveSpec(player.skinId);
  const req = spec.requirements;
  const w = OBJECTIVE_CONFIG.effortWeights;
  const obj = player.objective;

  let earnedEffort = 0;
  let allMet = true;

  if (req.boxesBroken) {
    const capped = Math.min(obj.boxesBroken, req.boxesBroken);
    earnedEffort += capped * w.box;
    if (obj.boxesBroken < req.boxesBroken) allMet = false;
  }
  if (req.punchesLanded) {
    const capped = Math.min(obj.punchesLanded, req.punchesLanded);
    earnedEffort += capped * w.punch;
    if (obj.punchesLanded < req.punchesLanded) allMet = false;
  }
  if (req.itemHits) {
    const capped = Math.min(obj.itemHits, req.itemHits);
    earnedEffort += capped * w.itemHit;
    if (obj.itemHits < req.itemHits) allMet = false;
  }
  if (req.safesOpened) {
    const capped = Math.min(obj.safesOpened, req.safesOpened);
    earnedEffort += capped * w.safeOpened;
    if (obj.safesOpened < req.safesOpened) allMet = false;
  }
  if (req.lootKnockedOut) {
    const capped = Math.min(obj.lootKnockedOut, req.lootKnockedOut);
    earnedEffort += capped * w.lootKnockedOut;
    if (obj.lootKnockedOut < req.lootKnockedOut) allMet = false;
  }

  obj.progressNorm = allMet ? 1 : Math.min(0.99, Math.max(0, earnedEffort / Math.max(0.1, spec.effortUnits)));
  obj.unlocked = allMet;
  obj.fractionText = formatCharacterObjectiveFraction(obj, player.skinId);
}

export function resetCharacterObjective(player: PlayerState): void {
  player.objective = createCharacterObjectiveProgress(player.skinId);
  TELEMETRY.resetCycle(player.id);
}

export type ObjectiveEventKind = 'box' | 'punch' | 'itemHit' | 'safeOpened' | 'lootKnockedOut';

export function advanceCharacterObjective(
  player: PlayerState,
  eventKind: ObjectiveEventKind,
  snapshot: GameSnapshot,
  fromUltimate = false,
): boolean {
  if (fromUltimate || player.objective.unlocked) return false;
  if (snapshot.timeRemaining <= ULTIMATE_CONFIG.lockLastSeconds) return false;
  if (
    player.ragdollTimer > 0 ||
    player.slipTimer > 0 ||
    (player.abductedTimer ?? 0) > 0 ||
    (player.dazedTimer ?? 0) > 0
  ) {
    return false;
  }

  const spec = getCharacterObjectiveSpec(player.skinId);
  const req = spec.requirements;
  const obj = player.objective;
  let label = '';
  let countText = '';

  if (eventKind === 'box' && req.boxesBroken && obj.boxesBroken < req.boxesBroken) {
    obj.boxesBroken += 1;
    label = '+1 BOX';
    countText = `${obj.boxesBroken}/${req.boxesBroken}`;
  } else if (eventKind === 'punch' && req.punchesLanded && obj.punchesLanded < req.punchesLanded) {
    obj.punchesLanded += 1;
    label = '+1 PUNCH';
    countText = `${obj.punchesLanded}/${req.punchesLanded}`;
  } else if (eventKind === 'itemHit' && req.itemHits && obj.itemHits < req.itemHits) {
    obj.itemHits += 1;
    label = '+1 ITEM HIT';
    countText = `${obj.itemHits}/${req.itemHits}`;
  } else if (eventKind === 'safeOpened' && req.safesOpened && obj.safesOpened < req.safesOpened) {
    obj.safesOpened += 1;
    label = '+1 SAFE OPENED';
    countText = `${obj.safesOpened}/${req.safesOpened}`;
  } else if (
    eventKind === 'lootKnockedOut' &&
    req.lootKnockedOut &&
    obj.lootKnockedOut < req.lootKnockedOut
  ) {
    obj.lootKnockedOut += 1;
    label = '+1 LOOT KNOCKOUT';
    countText = `${obj.lootKnockedOut}/${req.lootKnockedOut}`;
  } else {
    return false;
  }

  const wasUnlocked = obj.unlocked;
  obj.lastProgressAt = Date.now();
  recomputeCharacterObjectiveProgress(player);

  pushPlayerNotification(
    snapshot,
    player.id,
    'milestone',
    `${label} ${countText}`,
    undefined,
    TROPHY_RAID_CONFIG.progressPopupDurationSec,
  );

  if (!wasUnlocked && obj.unlocked) {
    TELEMETRY.recordCompletion(player.id, player.skinId);
    pushPlayerNotification(
      snapshot,
      player.id,
      'milestone',
      `ULT READY: ${spec.ultName}!`,
      undefined,
      2.2,
    );
  }

  return true;
}

export function stepPlayerPhysics(
  player: PlayerState,
  input: InputSample,
  dt: number,
  runtime: PhysicsRuntimeState,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): MovementStepEvents {
  return stepPlayerMovement(player, input, dt, runtime, world);
}

export function resolveHorizontalCollisions(
  x: number,
  z: number,
  playerY: number,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): { x: number; z: number } {
  const probe = {
    x,
    y: playerY,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    sliding: false,
  };
  stepCapsuleCollideAndSlide(probe, 1 / 60, world);
  return { x: probe.x, z: probe.z };
}

export function getPlayerReachMult(player: Pick<PlayerState, 'skinId'>): number {
  return player.skinId === 'char_1' ? ABILITY_CONFIG.noodleReachMult : 1.0;
}

export function shouldPlayFootsteps(skinId: SkinId): boolean {
  return skinId !== 'char_2';
}

export function computeLockpickIndicatorPct(
  elapsedMs: number,
  sweepDurationSec: number,
): number {
  const passMs = Math.max(200, sweepDurationSec * 1000);
  const fullCycleMs = passMs * 2;
  const modMs = ((elapsedMs % fullCycleMs) + fullCycleMs) % fullCycleMs;
  const phase = modMs / passMs;
  const norm = phase <= 1 ? phase : 2 - phase;
  return Math.max(0, Math.min(100, norm * 100));
}

export function computeLockpickZones(options: {
  skinId: SkinId;
  rng?: () => number;
}): { bounds: LockpickZoneBounds; sweepDurationSec: number } {
  const rng = options.rng ?? Math.random;
  const sweepDurationSec = LOCKPICK_CONFIG.sweepDurationSec;
  const baseSweet = LOCKPICK_CONFIG.sweetZonePct;
  const basePerfect = LOCKPICK_CONFIG.perfectZonePct;
  const margin = LOCKPICK_CONFIG.edgeMarginPct;
  const maxAllowedSpan = 100 - margin * 2;
  const sweetWidthPct = Math.min(maxAllowedSpan, baseSweet);
  const sweetStartPct = margin + rng() * Math.max(0, maxAllowedSpan - sweetWidthPct);
  const sweetEndPct = sweetStartPct + sweetWidthPct;

  const center = (sweetStartPct + sweetEndPct) * 0.5;
  const halfPerf = Math.min(sweetWidthPct * 0.5, basePerfect * 0.5);
  const perfectStartPct = center - halfPerf;
  const perfectEndPct = center + halfPerf;

  const gracePct = (LOCKPICK_CONFIG.graceWindowMs / (sweepDurationSec * 1000)) * 100;
  const graceLeftPct = Math.max(0, sweetStartPct - gracePct);
  const graceRightPct = Math.min(100, sweetEndPct + gracePct);

  return {
    sweepDurationSec,
    bounds: {
      sweetStartPct,
      sweetEndPct,
      graceLeftPct,
      graceRightPct,
      perfectStartPct,
      perfectEndPct,
    },
  };
}

export function evaluateLockpickHit(
  sampledPosPct: number,
  bounds: LockpickZoneBounds,
): 'perfect' | 'hit' | 'miss' {
  if (sampledPosPct >= bounds.perfectStartPct && sampledPosPct <= bounds.perfectEndPct) {
    return 'perfect';
  }
  if (sampledPosPct >= bounds.graceLeftPct && sampledPosPct <= bounds.graceRightPct) {
    return 'hit';
  }
  return 'miss';
}

export function findGrabbableTarget(
  player: PlayerState,
  snapshot: GameSnapshot,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): { kind: 'dropped'; id: string } | { kind: 'safe'; ownerId: string } | null {
  if (player.carryingLoot) return null;

  const reach = 3.5 * getPlayerReachMult(player);
  let bestDistSq = reach * reach;
  let best: { kind: 'dropped'; id: string } | { kind: 'safe'; ownerId: string } | null = null;

  for (const drop of snapshot.droppedLoot) {
    const dx = drop.x - player.x;
    const dz = drop.z - player.z;
    const dy = Math.abs(drop.y - player.y);
    const dSq = dx * dx + dz * dz;
    if (
      dy < 2.2 &&
      dSq < bestDistSq &&
      isPathClear(player.x, player.y + 1.1, player.z, drop.x, drop.y + 0.35, drop.z, 0.08, world, {
        includeSafe: false,
      })
    ) {
      bestDistSq = dSq;
      best = { kind: 'dropped', id: drop.id };
    }
  }

  for (const safe of Object.values(snapshot.safes)) {
    if (safe.ownerId === player.id) continue;
    if (!safe.enclosureBroken || !safe.isOpen || (!safe.hasTrophy && safe.storedForeignTrophies.length === 0)) continue;
    const dx = safe.x - player.x;
    const dz = safe.z - player.z;
    const dy = Math.abs(safe.y - player.y);
    const dSq = dx * dx + dz * dz;
    if (
      dy < 2.4 &&
      dSq < bestDistSq &&
      isPathClear(player.x, player.y + 1.1, player.z, safe.x, safe.y + 1.0, safe.z, 0.08, world, {
        ignoreSafeOwnerId: safe.ownerId,
      })
    ) {
      bestDistSq = dSq;
      best = { kind: 'safe', ownerId: safe.ownerId };
    }
  }

  return best;
}

function computeAimAnglesToPoint(
  fromX: number,
  fromY: number,
  fromZ: number,
  toX: number,
  toY: number,
  toZ: number,
): { yaw: number; pitch: number; dist: number; horizDist: number } {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const dz = toZ - fromZ;
  const horizDist = Math.hypot(dx, dz);
  const dist = Math.hypot(horizDist, dy);
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.max(-1.05, Math.min(1.05, Math.atan2(dy, Math.max(0.25, horizDist))));
  return { yaw, pitch, dist, horizDist };
}

export function findAutoAimTarget(
  attacker: PlayerState,
  snapshot: GameSnapshot,
  maxRange: number,
  coneCos = 0.65,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
):
  | { kind: 'player'; id: string; yaw: number; pitch: number; dist: number }
  | { kind: 'safe'; ownerId: string; yaw: number; pitch: number; dist: number }
  | null {
  const fwdX = -Math.sin(attacker.yaw);
  const fwdZ = -Math.cos(attacker.yaw);
  const eyeY = attacker.y + 1.55;

  let bestScore = Infinity;
  let best:
    | { kind: 'player'; id: string; yaw: number; pitch: number; dist: number }
    | { kind: 'safe'; ownerId: string; yaw: number; pitch: number; dist: number }
    | null = null;

  for (const other of Object.values(snapshot.players)) {
    if (other.id === attacker.id || !other.connected) continue;
    if (other.spawnProtectionTimer > 0) continue;
    if ((other.invisibleTimer ?? 0) > 0) continue;
    if (isPlayerHiddenInSmoke(other, snapshot)) continue;
    const dx = other.x - attacker.x;
    const dz = other.z - attacker.z;
    const dy = Math.abs(other.y - attacker.y);
    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 0.05 || horizDist > maxRange || dy > 4.5) continue;
    const dot = (dx / horizDist) * fwdX + (dz / horizDist) * fwdZ;
    if (dot < coneCos) continue;
    if (
      !isPathClear(attacker.x, eyeY, attacker.z, other.x, other.y + 1.05, other.z, 0.08, world, {
        includeSafe: false,
      })
    ) {
      continue;
    }
    const score = horizDist * (1.28 - dot * 0.45);
    if (score < bestScore) {
      bestScore = score;
      const aim = computeAimAnglesToPoint(attacker.x, eyeY, attacker.z, other.x, other.y + 1.05, other.z);
      best = { kind: 'player', id: other.id, yaw: aim.yaw, pitch: aim.pitch, dist: horizDist };
    }
  }

  if (!best) {
    for (const safe of Object.values(snapshot.safes)) {
      if (safe.ownerId === attacker.id || safe.isOpen || safe.shieldTimer > 0) continue;
      const dx = safe.x - attacker.x;
      const dz = safe.z - attacker.z;
      const dy = Math.abs(safe.y - attacker.y);
      const horizDist = Math.hypot(dx, dz);
      if (horizDist < 0.05 || horizDist > maxRange || dy > 4.5) continue;
      const dot = (dx / horizDist) * fwdX + (dz / horizDist) * fwdZ;
      if (dot < coneCos) continue;
      if (
        !isPathClear(attacker.x, eyeY, attacker.z, safe.x, safe.y + 1.15, safe.z, 0.08, world, {
          ignoreSafeOwnerId: safe.ownerId,
          includeSafe: false,
        })
      ) {
        continue;
      }
      const score = horizDist * (1.32 - dot * 0.42);
      if (score < bestScore) {
        bestScore = score;
        const aim = computeAimAnglesToPoint(attacker.x, eyeY, attacker.z, safe.x, safe.y + 1.15, safe.z);
        best = { kind: 'safe', ownerId: safe.ownerId, yaw: aim.yaw, pitch: aim.pitch, dist: horizDist };
      }
    }
  }

  return best;
}

export interface AimAssistTuning {
  pct: number;
  enabled: boolean;
  baseRate: number;
  trackConeCos: number;
  actionSnapFactor: number;
  actionConeTighten: number;
}

export function computeAimAssistSettings(strengthPct = 100): AimAssistTuning {
  const pct = Number.isFinite(strengthPct)
    ? Math.max(0, Math.min(100, Math.round(strengthPct)))
    : 100;
  if (pct <= 0) {
    return {
      pct: 0,
      enabled: false,
      baseRate: 0,
      trackConeCos: 1,
      actionSnapFactor: 0,
      actionConeTighten: 0.35,
    };
  }
  const t = pct / 100;
  return {
    pct,
    enabled: true,
    baseRate: 4.8 * t,
    trackConeCos: 0.96 - (0.96 - 0.76) * t,
    actionSnapFactor: t,
    actionConeTighten: (1 - t) * 0.35,
  };
}

export interface ClientAimAssistResult {
  kind: 'player' | 'safe';
  id: string;
  yaw: number;
  pitch: number;
  dist: number;
  dot: number;
}

export function computeClientAimAssistTarget(
  mePos: { x: number; y: number; z: number; yaw: number; pitch: number },
  myId: string,
  snapshot: GameSnapshot,
  options: {
    maxRange?: number;
    coneCos?: number;
    includeSafes?: boolean;
  } = {},
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): ClientAimAssistResult | null {
  const maxRange = options.maxRange ?? 22;
  const coneCos = options.coneCos ?? 0.72;
  const includeSafes = options.includeSafes !== false;

  const cosPitch = Math.cos(mePos.pitch);
  const viewX = -Math.sin(mePos.yaw) * cosPitch;
  const viewY = Math.sin(mePos.pitch);
  const viewZ = -Math.cos(mePos.yaw) * cosPitch;
  const eyeY = mePos.y + 1.55;

  let bestScore = Infinity;
  let best: ClientAimAssistResult | null = null;

  for (const other of Object.values(snapshot.players)) {
    if (other.id === myId || !other.connected) continue;
    if (other.spawnProtectionTimer > 0) continue;
    if ((other.invisibleTimer ?? 0) > 0) continue;
    if (isPlayerHiddenInSmoke(other, snapshot)) continue;

    const dx = other.x - mePos.x;
    const dy = other.y + 1.05 - eyeY;
    const dz = other.z - mePos.z;
    const dist3d = Math.hypot(dx, dy, dz);
    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 0.08 || horizDist > maxRange || Math.abs(other.y - mePos.y) > 5.0) continue;

    const dot = (dx * viewX + dy * viewY + dz * viewZ) / Math.max(0.01, dist3d);
    if (dot < coneCos) continue;

    if (
      !isPathClear(mePos.x, eyeY, mePos.z, other.x, other.y + 1.05, other.z, 0.08, world, {
        includeSafe: false,
      })
    ) {
      continue;
    }

    // Heavily favor reticle alignment + closer opponents
    const score = (1 - dot) * 28 + horizDist * 0.45;
    if (score < bestScore) {
      bestScore = score;
      const aim = computeAimAnglesToPoint(mePos.x, eyeY, mePos.z, other.x, other.y + 1.05, other.z);
      best = {
        kind: 'player',
        id: other.id,
        yaw: aim.yaw,
        pitch: aim.pitch,
        dist: horizDist,
        dot,
      };
    }
  }

  if (!best && includeSafes) {
    const safeRange = Math.min(maxRange, 16);
    for (const safe of Object.values(snapshot.safes)) {
      if (safe.ownerId === myId || safe.isOpen || safe.shieldTimer > 0) continue;
      const dx = safe.x - mePos.x;
      const dy = safe.y + 1.15 - eyeY;
      const dz = safe.z - mePos.z;
      const dist3d = Math.hypot(dx, dy, dz);
      const horizDist = Math.hypot(dx, dz);
      if (horizDist < 0.08 || horizDist > safeRange || Math.abs(safe.y - mePos.y) > 4.5) continue;

      const dot = (dx * viewX + dy * viewY + dz * viewZ) / Math.max(0.01, dist3d);
      if (dot < coneCos) continue;

      if (
        !isPathClear(mePos.x, eyeY, mePos.z, safe.x, safe.y + 1.15, safe.z, 0.08, world, {
          ignoreSafeOwnerId: safe.ownerId,
          includeSafe: false,
        })
      ) {
        continue;
      }

      const score = (1 - dot) * 30 + horizDist * 0.55;
      if (score < bestScore) {
        bestScore = score;
        const aim = computeAimAnglesToPoint(mePos.x, eyeY, mePos.z, safe.x, safe.y + 1.15, safe.z);
        best = {
          kind: 'safe',
          id: safe.ownerId,
          yaw: aim.yaw,
          pitch: aim.pitch,
          dist: horizDist,
          dot,
        };
      }
    }
  }

  return best;
}

export function isPlayerHiddenInSmoke(player: PlayerState, snapshot: GameSnapshot): boolean {
  const rSq = ABILITY_CONFIG.ninjaSmokeRadius * ABILITY_CONFIG.ninjaSmokeRadius;
  for (const hazard of snapshot.hazards) {
    if (hazard.kind !== 'smoke') continue;
    const dx = player.x - hazard.x;
    const dz = player.z - hazard.z;
    const dy = Math.abs(player.y - hazard.y);
    if (dx * dx + dz * dz <= rSq && dy <= 3.8) {
      return true;
    }
  }
  return false;
}

export function pushPlayerNotification(
  snapshot: GameSnapshot,
  targetPlayerId: string,
  kind: PlayerNotification['kind'],
  text: string,
  itemId?: ItemId,
  ttl = 3.2,
): void {
  if (!snapshot.notifications) snapshot.notifications = [];
  snapshot.notifications.push({
    id: `notif_${snapshot.tick}_${Math.random().toString(36).slice(2, 7)}`,
    targetPlayerId,
    kind,
    text,
    itemId,
    ttl,
  });
}

export function clearSafeSecurityLock(safe: SafeState): number {
  const prev = safe.securityLockStage ?? 0;
  if (prev > 0) {
    safe.securityLocksCleared = Math.max(safe.securityLocksCleared ?? 0, prev);
    safe.securityLockStage = 0;
    safe.securityLockBotHits = 0;
  }
  return prev;
}

export function applyDamageToSafeEnclosure(
  safe: SafeState,
  damage: number,
): { brokenNow: boolean; actualDamage: number } {
  if (safe.enclosureBroken) return { brokenNow: false, actualDamage: 0 };
  const dmg = Math.max(1, Math.round(damage));
  const prevHp = safe.enclosureHp ?? SAFE_ENCLOSURE_CONFIG.maxHp;
  const nextHp = Math.max(0, prevHp - dmg);
  safe.enclosureHp = nextHp;
  safe.enclosureRepairTimer = SAFE_ENCLOSURE_CONFIG.repairIdleSec;
  safe.enclosureHitTimer = 0.28;
  if (nextHp <= 0) {
    safe.enclosureBroken = true;
    return { brokenNow: true, actualDamage: prevHp };
  }
  return { brokenNow: false, actualDamage: prevHp - nextHp };
}

export interface SafeDamageOptions {
  isBarePunch?: boolean;
  bypassSecurityLock?: boolean;
  breakSecurityLock?: boolean;
}

export function applyDamageToSafe(
  safe: SafeState,
  attacker: PlayerState,
  baseDamage: number,
  snapshot: GameSnapshot,
  quiet = false,
  fromUltimate = false,
  fromAbility = false,
  options?: SafeDamageOptions,
): {
  openedNow: boolean;
  actualDamage: number;
  blockedBySecurityLock?: boolean;
  blockedAtHalfCap?: boolean;
  triggeredLockStage?: 1 | 2;
} {
  if (safe.isOpen) return { openedNow: false, actualDamage: 0 };
  if (safe.shieldTimer > 0) return { openedNow: false, actualDamage: 0 };

  const activeLock = safe.securityLockStage ?? 0;
  if (activeLock > 0 && !options?.bypassSecurityLock && !options?.breakSecurityLock) {
    return { openedNow: false, actualDamage: 0, blockedBySecurityLock: true };
  }

  if (activeLock > 0 && (options?.breakSecurityLock || options?.bypassSecurityLock)) {
    clearSafeSecurityLock(safe);
  }

  let dmg = baseDamage;
  if (attacker.stethoscopeCharges > 0 && !fromUltimate && !fromAbility) {
    dmg *= 2;
    attacker.stethoscopeCharges -= 1;
    if (attacker.stethoscopeCharges <= 0) {
      attacker.stethoscopeTargetSafeId = null;
    }
  }

  // Abilities NEVER open safes (chip damage clamped >= 1 HP)
  if (fromAbility) {
    const prevHp = safe.hp;
    safe.hp = Math.max(1, safe.hp - dmg);
    const actualDamage = Math.max(0, prevHp - safe.hp);
    safe.underAttackTimer = 1.8;
    const halfHp = safe.maxHp * 0.5;
    if (!safe.halfHpWarned && prevHp > halfHp && safe.hp <= halfHp && safe.hp > 0) {
      safe.halfHpWarned = true;
      snapshot.alerts.push({
        id: `half_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'safe_half_hp',
        text: 'WARNING: YOUR SAFE IS AT 50% HP!',
        targetPlayerId: safe.ownerId,
        safeOwnerId: safe.ownerId,
        attackerId: attacker.id,
        attackerName: attacker.name,
        ttl: 4.0,
        createdAt: Date.now(),
      });
    }
    return { openedNow: false, actualDamage };
  }

  // Bare-hand punches deal tiny chip damage and stop at 50% safe durability
  if (options?.isBarePunch) {
    const halfFloorHp = Math.ceil(safe.maxHp * SAFE_VAULT_CONFIG.barePunchMaxFraction);
    if (safe.hp <= halfFloorHp) {
      return { openedNow: false, actualDamage: 0, blockedAtHalfCap: true };
    }
    dmg = Math.min(dmg, safe.hp - halfFloorHp);
  }

  const prevHp = safe.hp;
  let nextHp = Math.max(0, prevHp - dmg);
  let triggeredLockStage: 1 | 2 | undefined;

  const stage1Hp = Math.ceil(safe.maxHp * SAFE_VAULT_CONFIG.lockThresholds[0]);
  const stage2Hp = Math.ceil(safe.maxHp * SAFE_VAULT_CONFIG.lockThresholds[1]);
  const cleared = safe.securityLocksCleared ?? 0;

  if (options?.bypassSecurityLock) {
    if (nextHp <= stage1Hp) safe.securityLocksCleared = Math.max(cleared, 1);
    if (nextHp <= stage2Hp) safe.securityLocksCleared = Math.max(safe.securityLocksCleared ?? 0, 2);
  } else if (safe.maxHp >= 10) {
    if (cleared < 1 && prevHp > stage1Hp && nextHp <= stage1Hp) {
      nextHp = stage1Hp;
      safe.securityLockStage = 1;
      safe.securityLockBotHits = 0;
      triggeredLockStage = 1;
    } else if (cleared < 2 && prevHp > stage2Hp && nextHp <= stage2Hp) {
      nextHp = stage2Hp;
      safe.securityLockStage = 2;
      safe.securityLockBotHits = 0;
      triggeredLockStage = 2;
    }
  }

  const actualDamage = Math.max(0, prevHp - nextHp);
  safe.hp = nextHp;

  const halfHp = safe.maxHp * 0.5;
  if (!safe.halfHpWarned && prevHp > halfHp && safe.hp <= halfHp && safe.hp > 0) {
    safe.halfHpWarned = true;
    snapshot.alerts.push({
      id: `half_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'safe_half_hp',
      text: 'WARNING: YOUR SAFE IS AT 50% HP!',
      targetPlayerId: safe.ownerId,
      safeOwnerId: safe.ownerId,
      attackerId: attacker.id,
      attackerName: attacker.name,
      ttl: 4.0,
      createdAt: Date.now(),
    });
  }

  const simElapsed = snapshot.matchDuration - snapshot.timeRemaining;
  if (!quiet) {
    safe.underAttackTimer = 3.0;
    const lastAlert = safe.lastDamageAlertAt ?? -999;
    if (simElapsed - lastAlert >= 4.0) {
      safe.lastDamageAlertAt = simElapsed;
      snapshot.alerts.push({
        id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'safe_damage',
        text: `SOMEONE IS BREAKING IN! (${attacker.name})`,
        targetPlayerId: safe.ownerId,
        safeOwnerId: safe.ownerId,
        attackerId: attacker.id,
        attackerName: attacker.name,
        ttl: 3.0,
        createdAt: Date.now(),
      });
    }
  }

  if (safe.hp <= 0) {
    safe.isOpen = true;
    safe.resetTimer = 18.0;
    safe.securityLockStage = 0;
    attacker.safesOpenedCount += 1;

    snapshot.alerts.push({
      id: `vault_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'vault_open',
      text: `VAULT OPEN!`,
      targetPlayerId: safe.ownerId,
      safeOwnerId: safe.ownerId,
      attackerId: attacker.id,
      attackerName: attacker.name,
      ttl: 3.0,
      createdAt: Date.now(),
    });

    advanceCharacterObjective(attacker, 'safeOpened', snapshot, fromUltimate);
    return { openedNow: true, actualDamage, triggeredLockStage };
  }

  return { openedNow: false, actualDamage, triggeredLockStage };
}

export function dropCarriedLootWithPhysics(
  target: PlayerState,
  impulseDirX: number,
  impulseDirZ: number,
  snapshot: GameSnapshot,
  launchSpeed = 4.6,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): boolean {
  if (!target.carryingLoot) return false;
  const loot = target.carryingLoot;
  target.carryingLoot = null;
  const len = Math.hypot(impulseDirX, impulseDirZ) || 1;
  const dx = impulseDirX / len;
  const dz = impulseDirZ / len;
  const clampedSpeed = Math.min(4.8, Math.max(2.0, launchSpeed));
  const clampLim = ARENA_HALF_SIZE - 2;
  const rawDropX = Math.max(-clampLim, Math.min(clampLim, target.x + dx * 0.65));
  const rawDropZ = Math.max(-clampLim, Math.min(clampLim, target.z + dz * 0.65));
  const dropY = target.y + 0.95;
  const sweepHit = sphereSweepWorld(
    target.x,
    dropY,
    target.z,
    rawDropX,
    dropY,
    rawDropZ,
    0.25,
    { includeSafe: true, includeGround: false, includeArenaBounds: true },
    world,
  );
  const dropX = sweepHit ? sweepHit.x + sweepHit.nx * 0.12 : rawDropX;
  const dropZ = sweepHit ? sweepHit.z + sweepHit.nz * 0.12 : rawDropZ;
  const finalVx = sweepHit && Math.abs(sweepHit.ny) < 0.55 ? -dx * clampedSpeed * 0.35 : dx * clampedSpeed;
  const finalVz = sweepHit && Math.abs(sweepHit.ny) < 0.55 ? -dz * clampedSpeed * 0.35 : dz * clampedSpeed;
  snapshot.droppedLoot.push({
    id: `drop_${snapshot.tick}_${Math.random().toString(36).slice(2, 6)}`,
    x: dropX,
    y: dropY,
    z: dropZ,
    vx: finalVx,
    vy: 5.2,
    vz: finalVz,
    trophyId: loot.trophyId,
    ownerId: loot.ownerId,
    ownerName: loot.ownerName,
    isIntercepted: true,
    ttl: 35,
  });

  snapshot.alerts.push({
    id: `drop_alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'trophy_dropped',
    text: `${target.name} DROPPED YOUR TROPHY!`,
    targetPlayerId: loot.ownerId,
    safeOwnerId: loot.ownerId,
    thiefId: target.id,
    thiefName: target.name,
    ttl: 3.0,
    createdAt: Date.now(),
  });
  return true;
}

function getDiminishingLaunchScale(target: PlayerState, snapshot: GameSnapshot): number {
  const simElapsed = snapshot.matchDuration - snapshot.timeRemaining;
  const recent = (target.recentLaunchTimestamps ?? []).filter(
    (t) => simElapsed - t <= RAGDOLL_CONFIG.diminishingWindowSec,
  );
  target.recentLaunchTimestamps = recent;
  if (recent.length === 0) return 1.0;
  if (recent.length === 1) return 0.5;
  return 0;
}

function recordLaunchTimestamp(target: PlayerState, snapshot: GameSnapshot): void {
  const simElapsed = snapshot.matchDuration - snapshot.timeRemaining;
  const recent = (target.recentLaunchTimestamps ?? []).filter(
    (t) => simElapsed - t <= RAGDOLL_CONFIG.diminishingWindowSec,
  );
  recent.push(simElapsed);
  target.recentLaunchTimestamps = recent;
}

export function triggerPlayerRagdoll(
  target: PlayerState,
  dirX: number,
  dirZ: number,
  horizSpeed: number,
  vertSpeed: number,
  reason: 'punch' | 'banana' | 'ultimate',
  snapshot: GameSnapshot,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): boolean {
  if (target.spawnProtectionTimer > 0) return false;
  if ((target.ragdollImmunityTimer ?? 0) > 0 || target.unhittableTimer > 0) return false;
  if (target.isUltimateInvincible) return false;
  if ((target.ultimateChannelTimer ?? 0) > 0 && target.skinId === 'char_6') return false;
  if (reason === 'banana') {
    const mag = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / mag;
    const nz = dirZ / mag;
    const scaledHoriz = Math.max(14.0, horizSpeed);
    const scaledVert = Math.max(1.8, vertSpeed);

    target.sliding = false;
    target.slideTimer = 0;
    target.ragdollTimer = RAGDOLL_CONFIG.maxRagdollDuration;
    target.ragdollReason = reason;
    target.slipElapsed = 0;
    target.ragdollVx = nx * scaledHoriz;
    target.ragdollVy = scaledVert;
    target.ragdollVz = nz * scaledHoriz;
    target.vx = nx * scaledHoriz;
    target.vz = nz * scaledHoriz;
    target.vy = Math.max(target.vy, scaledVert);
    target.grounded = false;
    target.slipTimer = RAGDOLL_CONFIG.maxRagdollDuration;
    target.slipEntrySpeed = scaledHoriz;

    dropCarriedLootWithPhysics(target, nx, nz, snapshot, 4.4, world);
    return true;
  }

  const launchScale = getDiminishingLaunchScale(target, snapshot);
  if (launchScale <= 0) return false;
  recordLaunchTimestamp(target, snapshot);

  const mag = Math.hypot(dirX, dirZ) || 1;
  const nx = dirX / mag;
  const nz = dirZ / mag;

  const scaledHoriz = horizSpeed * launchScale;
  const scaledVert = vertSpeed * launchScale;

  target.sliding = false;
  target.slideTimer = 0;
  target.ragdollTimer = RAGDOLL_CONFIG.maxRagdollDuration;
  target.ragdollReason = reason;
  target.slipElapsed = 0;
  target.ragdollVx = nx * scaledHoriz;
  target.ragdollVy = scaledVert;
  target.ragdollVz = nz * scaledHoriz;
  target.vx = nx * scaledHoriz;
  target.vz = nz * scaledHoriz;
  if (scaledVert > 0.2) {
    target.vy = Math.max(target.vy, scaledVert);
    target.grounded = false;
  }

  dropCarriedLootWithPhysics(target, nx, nz, snapshot, 4.4, world);
  return true;
}

export function applyHitToPlayer(
  target: PlayerState,
  attacker: PlayerState | null,
  knockX: number,
  knockZ: number,
  knockForce: number,
  snapshot: GameSnapshot,
  fromItem: boolean,
  fromUltimate = false,
  fromAbility = false,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): { blocked: boolean; droppedLoot: boolean; flexShoved?: boolean } {
  // Spawn protection, recovery immunity, or active Mega Flex knockback immunity
  if (target.spawnProtectionTimer > 0) {
    return { blocked: true, droppedLoot: false };
  }
  if ((target.ragdollImmunityTimer ?? 0) > 0 || target.unhittableTimer > 0) {
    return { blocked: true, droppedLoot: false };
  }
  if (target.isUltimateInvincible) {
    return { blocked: true, droppedLoot: false };
  }
  if ((target.ultimateChannelTimer ?? 0) > 0 && target.skinId === 'char_6') {
    return { blocked: true, droppedLoot: false };
  }

  // Duck Flex Guard blocks punches, items, AND enemy abilities and shoves attackers back
  if ((target.flexGuardTimer ?? 0) > 0 && !fromUltimate && attacker?.id !== target.id) {
    if (attacker && attacker.id !== target.id && (attacker.flexGuardTimer ?? 0) <= 0) {
      const adx = attacker.x - target.x;
      const adz = attacker.z - target.z;
      const adist = Math.hypot(adx, adz) || 1;
      applyHitToPlayer(
        attacker,
        target,
        adx / adist,
        adz / adist,
        10.5,
        snapshot,
        false,
        false,
        true,
        world,
      );
      TELEMETRY.recordAbilityOutcome('flex_guard', 'hit');
    }
    return { blocked: true, droppedLoot: false, flexShoved: true };
  }

  // Shield absorbs 1 punch, item, OR ultimate hit
  if (target.shieldTimer > 0) {
    target.shieldTimer = 0;
    return { blocked: true, droppedLoot: false };
  }

  // Ninja Shadow Dash invisibility breaks on taking any hit
  if ((target.invisibleTimer ?? 0) > 0 && target.abilityActiveId === 'shadow_dash') {
    target.invisibleTimer = 0;
  }

  if (!fromItem && !fromUltimate && !fromAbility) {
    target.timesPunched += 1;
  }

  const mag = Math.hypot(knockX, knockZ) || 1;
  const nx = knockX / mag;
  const nz = knockZ / mag;

  const duckPassiveMult =
    !fromUltimate && target.skinId === 'char_6' ? ABILITY_CONFIG.duckKnockbackMult : 1.0;
  const baseHoriz =
    (!fromItem && !fromUltimate && !fromAbility ? RAGDOLL_CONFIG.punchLaunchSpeed : knockForce) *
    duckPassiveMult;
  const baseVert =
    (!fromItem && !fromUltimate && !fromAbility
      ? RAGDOLL_CONFIG.punchVerticalSpeed
      : fromUltimate
        ? RAGDOLL_CONFIG.ultVerticalSpeed
        : 5.4) * duckPassiveMult;

  const launchScale = getDiminishingLaunchScale(target, snapshot);
  target.hitFlashTimer = 0.16;

  if (launchScale > 0) {
    recordLaunchTimestamp(target, snapshot);
    const horizSpeed = baseHoriz * launchScale;
    const vertVel = baseVert * launchScale;

    target.sliding = false;
    target.slideTimer = 0;
    target.ragdollTimer = RAGDOLL_CONFIG.maxRagdollDuration;
    target.ragdollReason = fromUltimate ? 'ultimate' : 'punch';
    target.slipElapsed = 0;
    target.vx = nx * horizSpeed;
    target.vz = nz * horizSpeed;
    target.ragdollVx = target.vx;
    target.ragdollVy = vertVel;
    target.ragdollVz = target.vz;
    target.vy = Math.max(target.vy, vertVel);
    target.grounded = false;
  }

  const droppedLoot = dropCarriedLootWithPhysics(target, nx, nz, snapshot, 4.4, world);

  // Ultimates AND Character Abilities NEVER advance any objective progress!
  if (fromUltimate || fromAbility) {
    return { blocked: false, droppedLoot };
  }

  if (attacker) {
    if (!fromItem) {
      attacker.punchesLanded += 1;
      advanceCharacterObjective(attacker, 'punch', snapshot, false);
    } else {
      attacker.itemHitsCount += 1;
      advanceCharacterObjective(attacker, 'itemHit', snapshot, false);
    }
    if (droppedLoot) {
      advanceCharacterObjective(attacker, 'lootKnockedOut', snapshot, false);
    }
  }

  return { blocked: false, droppedLoot };
}

export function tryDeliverLootToOwnSafe(
  player: PlayerState,
  snapshot: GameSnapshot,
): boolean {
  if (!player.carryingLoot) return false;
  const ownSafe = snapshot.safes[player.id];
  if (!ownSafe) return false;

  const dx = ownSafe.x - player.x;
  const dz = ownSafe.z - player.z;
  const dy = Math.abs(ownSafe.y - player.y);
  if (dx * dx + dz * dz > 4.2 * 4.2 || dy > 2.4) return false;

  const loot = player.carryingLoot;
  player.carryingLoot = null;

  // Returning your OWN stolen trophy recovers it into your safe with NO delivery point
  if (loot.ownerId === player.id) {
    ownSafe.hasTrophy = true;
    ownSafe.isOpen = false;
    ownSafe.hp = ownSafe.maxHp;
    ownSafe.halfHpWarned = false;
    ownSafe.resetTimer = 0;
    ownSafe.refillTimer = 0;
    ownSafe.securityLockStage = 0;
    ownSafe.securityLocksCleared = 0;
    ownSafe.securityLockBotHits = 0;
    snapshot.alerts.push({
      id: `recov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'trophy_recovered',
      text: 'TROPHY RECOVERED!',
      targetPlayerId: player.id,
      safeOwnerId: player.id,
      ttl: 3.0,
      createdAt: Date.now(),
    });
    return true;
  }

  // Trophy Raid anti-cycling rule: max 1 counted delivery per victim every 20s
  const simElapsed = snapshot.matchDuration - snapshot.timeRemaining;
  const timestamps = player.deliveryVictimTimestamps || {};
  const lastTheft = timestamps[loot.ownerId] ?? -999;
  const counted = simElapsed - lastTheft >= TROPHY_RAID_CONFIG.antiCycleVictimCooldownSec;

  if (counted) {
    timestamps[loot.ownerId] = simElapsed;
    player.deliveryVictimTimestamps = timestamps;
    player.deliveriesCount += 1;
    player.lastDeliveryAt = simElapsed;
    ownSafe.storedForeignTrophies.push({
      trophyId: loot.trophyId,
      originalOwnerId: loot.ownerId,
      originalOwnerName: loot.ownerName,
    });
    pushPlayerNotification(
      snapshot,
      player.id,
      'milestone',
      `TROPHY DELIVERED! (${player.deliveriesCount}/${snapshot.trophiesToWin})`,
      undefined,
      2.2,
    );
  } else {
    pushPlayerNotification(
      snapshot,
      player.id,
      'info',
      'RECENT VICTIM COOLDOWN — STEAL ANOTHER PLAYER!',
      undefined,
      2.2,
    );
  }

  const originSafe = snapshot.safes[loot.ownerId];
  if (originSafe) {
    originSafe.shieldTimer = TROPHY_RAID_CONFIG.safePostRobberyShieldSec;
    if (!originSafe.hasTrophy && originSafe.refillTimer <= 0) {
      originSafe.refillTimer = TROPHY_RAID_CONFIG.safeRefillDelaySec;
      originSafe.isOpen = false;
    }
  }

  snapshot.alerts.push({
    id: `deliv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'trophy_delivered',
    text: `${player.name} DELIVERED YOUR TROPHY!`,
    targetPlayerId: loot.ownerId,
    safeOwnerId: loot.ownerId,
    thiefId: player.id,
    thiefName: player.name,
    ttl: 3.0,
    createdAt: Date.now(),
  });

  return true;
}

export function rollRandomItem(
  _player?: PlayerState,
  rng: () => number = Math.random,
): ItemId {
  return ALL_ITEM_IDS[Math.floor(rng() * ALL_ITEM_IDS.length)];
}

export function compareTrophyRaidStandings(
  a: PlayerState,
  b: PlayerState,
  safes: Record<string, SafeState>,
): number {
  if (b.deliveriesCount !== a.deliveriesCount) {
    return b.deliveriesCount - a.deliveriesCount;
  }
  const aTime = a.lastDeliveryAt ?? Infinity;
  const bTime = b.lastDeliveryAt ?? Infinity;
  if (aTime !== bTime) {
    return aTime - bTime;
  }
  const aStored = safes[a.id]?.storedForeignTrophies.length ?? 0;
  const bStored = safes[b.id]?.storedForeignTrophies.length ?? 0;
  if (bStored !== aStored) {
    return bStored - aStored;
  }
  if (b.punchesLanded !== a.punchesLanded) {
    return b.punchesLanded - a.punchesLanded;
  }
  return a.slotIndex - b.slotIndex;
}

export function checkVictoryOrTimeout(snapshot: GameSnapshot): MatchResultSummary | null {
  const players = Object.values(snapshot.players);
  if (players.length === 0) return null;

  const target = Math.max(1, snapshot.trophiesToWin);
  const winners = players.filter((p) => p.deliveriesCount >= target);
  if (winners.length > 0) {
    const sortedWinners = [...winners].sort((a, b) =>
      compareTrophyRaidStandings(a, b, snapshot.safes),
    );
    return buildMatchSummary(players, sortedWinners[0], 'trophy_raid', snapshot);
  }

  if (snapshot.timeRemaining <= 0) {
    const sorted = [...players].sort((a, b) => compareTrophyRaidStandings(a, b, snapshot.safes));
    return buildMatchSummary(players, sorted[0], 'timeout', snapshot);
  }

  return null;
}

export function buildMatchSummary(
  players: PlayerState[],
  winner: PlayerState,
  reason: 'trophy_raid' | 'timeout' | 'host_left',
  snapshot?: GameSnapshot,
): MatchResultSummary {
  const safes = snapshot?.safes ?? {};
  const standings = [...players]
    .sort((a, b) => compareTrophyRaidStandings(a, b, safes))
    .map((p) => ({
      id: p.id,
      name: p.name,
      skinId: p.skinId,
      slotIndex: p.slotIndex,
      trophyId: p.trophyId,
      deliveriesCount: p.deliveriesCount,
      foreignTrophiesCount: safes[p.id]?.storedForeignTrophies.length ?? 0,
      lastDeliveryAt: p.lastDeliveryAt,
      punchesLanded: p.punchesLanded,
      timesPunched: p.timesPunched,
      safesOpenedCount: p.safesOpenedCount,
      itemHitsCount: p.itemHitsCount,
    }));

  return {
    winnerId: winner.id,
    winnerName: winner.name,
    winnerSkinId: winner.skinId,
    winnerSlotIndex: winner.slotIndex,
    reason,
    trophiesToWin: snapshot?.trophiesToWin ?? TROPHY_RAID_CONFIG.defaultTrophiesToWin,
    standings,
  };
}

export function getSafeMaxHp(settings: RoomSettings): number {
  return SAFE_HP_BY_TOUGHNESS[settings.safeToughness];
}

export function getBoxConfig(settings: RoomSettings): { count: number; respawnSec: number } {
  return BOX_RESPAWN_BY_FREQ[settings.boxFrequency];
}

export function createComicEffect(
  kind: ComicEffectEvent['kind'],
  x: number,
  y: number,
  z: number,
  scale = 1.6,
  text?: string,
  color?: string,
): ComicEffectEvent {
  return {
    id: `fx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    kind,
    x,
    y,
    z,
    createdAt: Date.now(),
    ttl: text ? 1.05 : 0.75,
    scale,
    text,
    color,
  };
}

export function getSafeSurfaceDistance(x: number, z: number, safe: SafeState): number {
  const half = safe.enclosureBroken ? 0.9 : SAFE_ENCLOSURE_CONFIG.halfExtent;
  const dx = Math.max(0, Math.abs(x - safe.x) - half);
  const dz = Math.max(0, Math.abs(z - safe.z) - half);
  return Math.hypot(dx, dz);
}

export function findClosestClosedRivalSafe(
  player: PlayerState,
  snapshot: GameSnapshot,
  maxDist: number,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): SafeState | null {
  let best: SafeState | null = null;
  let bestScore = Infinity;
  for (const s of Object.values(snapshot.safes)) {
    if (s.ownerId === player.id || s.isOpen || s.shieldTimer > 0) continue;
    const maxYDiff = s.enclosureBroken ? 2.6 : SAFE_ENCLOSURE_CONFIG.height + 1.1;
    if (Math.abs(s.y - player.y) > maxYDiff) continue;
    const centerDist = Math.hypot(s.x - player.x, s.z - player.z);
    const surfaceDist = getSafeSurfaceDistance(player.x, player.z, s);
    const maxSurface = Math.max(1.8, maxDist - (s.enclosureBroken ? 0.9 : 1.3));
    const maxCenter = s.enclosureBroken ? maxDist : maxDist + 1.2;
    if (centerDist <= maxCenter || surfaceDist <= maxSurface) {
      if (
        !isPathClear(player.x, player.y + 1.1, player.z, s.x, s.y + 1.0, s.z, 0.08, world, {
          ignoreSafeOwnerId: s.ownerId,
          includeSafe: false,
        })
      ) {
        continue;
      }
      if (surfaceDist < bestScore) {
        bestScore = surfaceDist;
        best = s;
      }
    }
  }
  return best;
}

export function findGlueGunTarget(
  player: PlayerState,
  snapshot: GameSnapshot,
  aimYaw: number,
  maxDist = 17.5,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): PlayerState | null {
  const cosP = Math.cos(player.pitch || 0);
  const fwdX = -Math.sin(aimYaw) * cosP;
  const fwdY = Math.sin(player.pitch || 0);
  const fwdZ = -Math.cos(aimYaw) * cosP;
  let bestTarget: PlayerState | null = null;
  let bestDist = maxDist;
  for (const other of Object.values(snapshot.players)) {
    if (other.id === player.id || !other.connected) continue;
    if (other.spawnProtectionTimer > 0) continue;
    if (isPlayerHiddenInSmoke(other, snapshot)) continue;
    const dx = other.x - player.x;
    const dy = other.y - player.y;
    const dz = other.z - player.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > bestDist) continue;
    const dot =
      (dx / Math.max(0.01, dist)) * fwdX +
      (dy / Math.max(0.01, dist)) * fwdY +
      (dz / Math.max(0.01, dist)) * fwdZ;
    if (
      dot > 0.6 &&
      isPathClear(player.x, player.y + 1.35, player.z, other.x, other.y + 1.0, other.z, 0.1, world, {
        includeSafe: false,
      })
    ) {
      bestDist = dist;
      bestTarget = other;
    }
  }
  return bestTarget;
}

export interface ThrowArcResult {
  points: Array<{ x: number; y: number; z: number }>;
  landX: number;
  landY: number;
  landZ: number;
}

export function computeItemThrowArc(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  itemId: ItemId = 'banana_peel',
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): ThrowArcResult {
  const fwdX = -Math.sin(yaw);
  const fwdZ = -Math.cos(yaw);
  const pitchFactor = Math.max(-0.4, Math.min(0.65, pitch));
  const isGlue = itemId === 'glue_gun';
  const horizSpeed = isGlue ? 15.0 : 9.0;
  const upSpeed = isGlue ? 5.5 + pitchFactor * 6.0 : 4.2 + pitchFactor * 5.0;
  const grav = 22;
  const sweepR = 0.16;

  const originY = y + 1.25;
  const rawStartX = x + fwdX * 0.65;
  const rawStartZ = z + fwdZ * 0.65;
  const startSweep = sphereSweepWorld(
    x,
    originY,
    z,
    rawStartX,
    originY,
    rawStartZ,
    sweepR,
    { includeSafe: true, includeGround: false, includeArenaBounds: true },
    world,
  );

  const points: Array<{ x: number; y: number; z: number }> = [];
  let px = startSweep ? startSweep.x + startSweep.nx * 0.04 : rawStartX;
  let py = originY;
  let pz = startSweep ? startSweep.z + startSweep.nz * 0.04 : rawStartZ;
  let vx = startSweep && Math.abs(startSweep.ny) < 0.5 ? -fwdX * horizSpeed * 0.35 : fwdX * horizSpeed;
  let vz = startSweep && Math.abs(startSweep.ny) < 0.5 ? -fwdZ * horizSpeed * 0.35 : fwdZ * horizSpeed;
  let vy = upSpeed;
  let bounced = false;
  const stepDt = 0.045;

  for (let i = 0; i < 32; i++) {
    points.push({ x: px, y: py, z: pz });
    const nx = px + vx * stepDt;
    const nz = pz + vz * stepDt;
    vy -= grav * stepDt;
    const ny = py + vy * stepDt;

    const hit = sphereSweepWorld(
      px,
      py,
      pz,
      nx,
      ny,
      nz,
      sweepR,
      { includeSafe: true, includeGround: true, includeArenaBounds: true },
      world,
    );

    if (hit) {
      const clampLim = ARENA_HALF_SIZE - 1.5;
      const hx = Math.max(-clampLim, Math.min(clampLim, hit.x));
      const hz = Math.max(-clampLim, Math.min(clampLim, hit.z));
      if (hit.ny >= 0.55) {
        const settleY = Math.max(0, hit.y - sweepR * 0.4);
        points.push({ x: hx, y: settleY + 0.08, z: hz });
        return { points, landX: hx, landY: settleY, landZ: hz };
      }
      if (!isGlue && !bounced) {
        bounced = true;
        const vn = vx * hit.nx + vy * hit.ny + vz * hit.nz;
        if (vn < 0) {
          vx = (vx - 2 * vn * hit.nx) * 0.4;
          vy = (vy - 2 * vn * hit.ny) * 0.35;
          vz = (vz - 2 * vn * hit.nz) * 0.4;
        }
        px = hx + hit.nx * 0.05;
        py = hit.y + hit.ny * 0.05;
        pz = hz + hit.nz * 0.05;
        points.push({ x: px, y: py, z: pz });
        continue;
      }
      const dropX = Math.max(-clampLim, Math.min(clampLim, hx + hit.nx * 0.25));
      const dropZ = Math.max(-clampLim, Math.min(clampLim, hz + hit.nz * 0.25));
      const finalY = groundHeightAt(dropX, dropZ, py);
      points.push({ x: dropX, y: finalY + 0.08, z: dropZ });
      return { points, landX: dropX, landY: finalY, landZ: dropZ };
    }

    const gY = groundHeightAt(nx, nz, py);
    if (ny <= gY + 0.08) {
      const clampLim = ARENA_HALF_SIZE - 2;
      const clampedX = Math.max(-clampLim, Math.min(clampLim, nx));
      const clampedZ = Math.max(-clampLim, Math.min(clampLim, nz));
      const finalY = groundHeightAt(clampedX, clampedZ, py);
      points.push({ x: clampedX, y: finalY + 0.08, z: clampedZ });
      return { points, landX: clampedX, landY: finalY, landZ: clampedZ };
    }
    px = nx;
    py = ny;
    pz = nz;
  }

  const finalY = groundHeightAt(px, pz, py);
  return { points, landX: px, landY: finalY, landZ: pz };
}
