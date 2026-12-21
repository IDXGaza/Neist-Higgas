import {
  ARENA_HALF_SIZE,
  CLUTCH_PROXIMITY_RADIUS,
  getActiveVaultIndices,
  getActiveVaultSlots,
  groundHeightAt,
  selectItemBoxSpawns,
} from './cityLayout';
import {
  ABILITY_CONFIG,
  BAT_CONFIG,
  ITEMS,
  OBJECTIVE_CONFIG,
  PREMATCH_CONFIG,
  RAGDOLL_CONFIG,
  SAFE_ENCLOSURE_CONFIG,
  SAFE_VAULT_CONFIG,
  SKINS,
  SPACE_BOOTS_CONFIG,
  TROPHIES,
  ULTIMATE_CONFIG,
  ULTIMATE_META,
  formatPlayerName,
  getCharacterAbilitySpec,
  getPlayerIdentityColor,
  normalizeSkinId,
} from './constants';
import {
  CollisionWorld,
  applyPlayerSoftSeparation,
  buildCollisionWorld,
  checkConeLineOfSight,
  checkSweptSpherePickup,
  hasHeadroomAt,
  isPathClear,
  sphereSweepWorld,
  stepCapsuleCollideAndSlide,
  validateSpawnPosition,
} from './collision';
import {
  PhysicsRuntimeState,
  advanceCharacterObjective,
  applyDamageToSafe,
  applyDamageToSafeEnclosure,
  applyHitToPlayer,
  checkVictoryOrTimeout,
  clearSafeSecurityLock,
  createCharacterObjectiveProgress,
  createComicEffect,
  createMovementRuntime,
  dropCarriedLootWithPhysics,
  findAutoAimTarget,
  findClosestClosedRivalSafe,
  findGlueGunTarget,
  findGrabbableTarget,
  getBoxConfig,
  getEffectiveTrophiesToWin,
  getPlayerReachMult,
  getSafeMaxHp,
  getSafeSurfaceDistance,
  isPlayerHiddenInSmoke,
  pushPlayerNotification,
  resetCharacterObjective,
  rollRandomItem,
  stepPlayerPhysics,
  triggerPlayerRagdoll,
  tryDeliverLootToOwnSafe,
} from './rules';
import { resetBotMemory, stepBotBrain } from './botController';
import {
  BotBehaviorMode,
  ComicEffectEvent,
  GameSnapshot,
  InputSample,
  ItemId,
  LobbyPlayer,
  MatchResultSummary,
  PlayerAnimAction,
  PlayerState,
  RoomSettings,
  SafeState,
  SkinId,
} from '../types/game';
import { TELEMETRY } from './telemetry';

export interface HostCallbacks {
  onFx: (fx: ComicEffectEvent) => void;
  onMatchEnd: (summary: MatchResultSummary) => void;
  onLocalTriggerLockpick?: (safeOwnerId: string, mode?: 'lockpick' | 'security_override') => void;
  onClientTriggerLockpick?: (
    playerId: string,
    safeOwnerId: string,
    mode: 'lockpick' | 'security_override',
  ) => void;
}

const TRAINING_BOT_SPOTS: Array<{ x: number; z: number }> = [
  { x: -2.8, z: 9.2 },
  { x: 2.8, z: 9.2 },
  { x: 5.5, z: 5.2 },
  { x: -6.4, z: 4.8 },
  { x: -5.2, z: -3.6 },
  { x: 5.2, z: -3.6 },
  { x: 0, z: -5.8 },
];

const TRAINING_ATTACK_ITEMS: ItemId[] = ['glue_gun', 'banana_peel', 'bat'];

export class MatchHostSimulation {
  public snapshot: GameSnapshot;
  private settings: RoomSettings;
  private collisionWorld: CollisionWorld;
  private runtimes = new Map<string, PhysicsRuntimeState>();
  private latestInputs = new Map<string, InputSample>();
  private cachedBotInputs = new Map<string, InputSample>();
  private idleInputScratch: InputSample = {
    seq: 0,
    moveX: 0,
    moveZ: 0,
    yaw: 0,
    pitch: 0,
    jumpPressed: false,
    jumpHeld: false,
    slidePressed: false,
    sprint: false,
  };
  private prevPositions = new Map<string, { x: number; y: number; z: number }>();
  private rattleBashedSafes = new Set<string>();
  private abilityHitCooldowns = new Map<string, number>();
  private callbacks: HostCallbacks;
  private ended = false;
  private preMatchElapsed = 0;
  private trainingItemStockTimer = 0;
  private clutchAlertCooldowns = new Map<string, number>();

  constructor(
    lobbyPlayers: LobbyPlayer[],
    settings: RoomSettings,
    callbacks: HostCallbacks,
  ) {
    this.settings = settings;
    this.callbacks = callbacks;
    resetBotMemory();

    const isTraining = Boolean(settings.trainingMode);
    const infiniteCharge = isTraining && settings.trainingInfiniteCharge !== false;
    const allParticipants: LobbyPlayer[] = lobbyPlayers.map((lp, idx) => ({
      ...lp,
      name: formatPlayerName(lp.name, idx),
    }));

    if (isTraining) {
      const initialBots = Math.min(3, Math.max(0, settings.maxPlayers - allParticipants.length));
      for (let b = 1; b <= initialBots; b++) {
        const slotIdx = allParticipants.length;
        const skin = SKINS[(slotIdx + 2) % SKINS.length];
        const trophy = TROPHIES[(slotIdx + 1) % TROPHIES.length];
        allParticipants.push({
          id: `bot_${b}`,
          name: `Bot ${b}`,
          skinId: skin.id,
          trophyId: trophy.id,
          isHost: false,
          isBot: true,
          slotIndex: slotIdx,
          isReady: true,
        });
      }
    } else if (settings.fillWithBots) {
      const targetCount = Math.min(settings.maxPlayers, Math.max(4, allParticipants.length));
      let botNum = 1;
      while (allParticipants.length < targetCount) {
        const slotIdx = allParticipants.length;
        const skin = SKINS[(slotIdx + 2) % SKINS.length];
        const trophy = TROPHIES[(slotIdx + 1) % TROPHIES.length];
        allParticipants.push({
          id: `bot_${botNum}`,
          name: `Player ${slotIdx + 1}`,
          skinId: skin.id,
          trophyId: trophy.id,
          isHost: false,
          isBot: true,
          slotIndex: slotIdx,
          isReady: true,
        });
        botNum += 1;
      }
    }

    TELEMETRY.startMatch(allParticipants.map((p) => p.id));

    const maxSafeHp = getSafeMaxHp(settings);
    const trophiesToWin = getEffectiveTrophiesToWin(settings, allParticipants.length);
    const activeVaultSlots = getActiveVaultSlots(allParticipants.length);
    const activeVaultIndices = getActiveVaultIndices(allParticipants.length);
    const players: Record<string, PlayerState> = {};
    const safes: Record<string, SafeState> = {};
    let botSpotIdx = 0;

    allParticipants.forEach((lp, idx) => {
      const slot = activeVaultSlots[idx % activeVaultSlots.length];
      let spawnX = slot.spawnX;
      let spawnY = slot.spawnY;
      let spawnZ = slot.spawnZ;
      let facingYaw = slot.facingYaw;

      if (isTraining) {
        if (lp.isBot) {
          const spot = TRAINING_BOT_SPOTS[botSpotIdx % TRAINING_BOT_SPOTS.length];
          botSpotIdx += 1;
          spawnX = spot.x;
          spawnZ = spot.z;
          spawnY = groundHeightAt(spawnX, spawnZ, 2.0);
          facingYaw = Math.atan2(spawnX, spawnZ - 14.5);
        } else {
          spawnX = 2.2;
          spawnZ = 13.8;
          spawnY = groundHeightAt(spawnX, spawnZ, 2.0);
          facingYaw = Math.atan2(spawnX, spawnZ);
        }
      }

      const validSpawn = validateSpawnPosition(spawnX, spawnY, spawnZ);
      const skinId = normalizeSkinId(lp.skinId);
      const obj = createCharacterObjectiveProgress(skinId);
      if (infiniteCharge && !lp.isBot) {
        obj.unlocked = true;
        obj.progressNorm = 1;
      }

      players[lp.id] = {
        id: lp.id,
        name: lp.isBot && isTraining ? lp.name : formatPlayerName(lp.name, idx),
        skinId,
        trophyId: lp.trophyId,
        isBot: lp.isBot,
        isHost: lp.isHost,
        slotIndex: idx,
        x: validSpawn.x,
        y: validSpawn.y,
        z: validSpawn.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: facingYaw,
        pitch: 0,
        grounded: true,
        sliding: false,
        slideTimer: 0,
        sprinting: false,
        heldItem: null,
        heldItemCharges: 0,
        carryingLoot: null,
        shieldTimer: 0,
        spawnProtectionTimer: isTraining ? 0 : 3.0,
        speedBoostTimer: 0,
        boostLaneTimer: 0,
        spaceBootsTimer: 0,
        slowTimer: 0,
        slipTimer: 0,
        slideCount: 0,
        stethoscopeCharges: 0,
        punchCooldown: 0,
        hitFlashTimer: 0,
        animAction: 'none',
        animActionTimer: 0,
        punchesLanded: 0,
        timesPunched: 0,
        safesOpenedCount: 0,
        itemHitsCount: 0,
        deliveriesCount: 0,
        deliveryVictimTimestamps: {},
        ragdollTimer: 0,
        ragdollVx: 0,
        ragdollVy: 0,
        ragdollVz: 0,
        ragdollReason: null,
        ragdollGetUpTimer: 0,
        ragdollGetUpDuration: RAGDOLL_CONFIG.getUpDuration,
        getUpVariant: 'faceUp',
        ragdollImmunityTimer: 0,
        slipEntrySpeed: 0,
        slipElapsed: 0,
        recentLaunchTimestamps: [],
        ultimateWindupTimer: 0,
        ultimateChannelTimer: 0,
        ultimateActiveTimer: 0,
        ultimateActiveId: null,
        duckStateTimer: 0,
        duckFadeTimer: 0,
        duckNextHopTimer: 0,
        duckStumbleTimer: 0,
        dazedTimer: 0,
        tangledById: null,
        tangledTimer: 0,
        invisibleTimer: 0,
        abductedById: null,
        abductedTimer: 0,
        isUltimateInvincible: false,
        unhittableTimer: 0,
        abilityCooldown: 0,
        abilityMaxCooldown: getCharacterAbilitySpec(skinId).cooldownSec,
        abilityActiveId: null,
        abilityActiveTimer: 0,
        pickleRollTimer: 0,
        rattleBashTimer: 0,
        flexGuardTimer: 0,
        leapTimer: 0,
        lockpickActive: false,
        objective: obj,
        connected: true,
      };

      safes[lp.id] = {
        ownerId: lp.id,
        ownerName: lp.isBot && isTraining ? lp.name : formatPlayerName(lp.name, idx),
        slotIndex: idx,
        x: slot.safeX,
        y: slot.safeY,
        z: slot.safeZ,
        trophyId: lp.trophyId,
        hp: maxSafeHp,
        maxHp: maxSafeHp,
        isOpen: false,
        hasTrophy: true,
        storedForeignTrophies: [],
        resetTimer: 0,
        underAttackTimer: 0,
        shieldTimer: 0,
        refillTimer: 0,
        securityLockStage: 0,
        securityLocksCleared: 0,
        securityLockBotHits: 0,
        enclosureHp: SAFE_ENCLOSURE_CONFIG.maxHp,
        enclosureMaxHp: SAFE_ENCLOSURE_CONFIG.maxHp,
        enclosureBroken: false,
        enclosureRepairTimer: 0,
        enclosureHitTimer: 0,
      };

      this.runtimes.set(lp.id, createMovementRuntime());
      this.prevPositions.set(lp.id, { x: validSpawn.x, y: validSpawn.y, z: validSpawn.z });
    });

    this.collisionWorld = buildCollisionWorld(Object.values(safes));

    const boxCfg = getBoxConfig(settings);
    const spawnPts = selectItemBoxSpawns(boxCfg.count);
    const itemBoxes = spawnPts.map((pt, idx) => ({
      id: `box_${idx}`,
      x: pt.x,
      y: pt.y,
      z: pt.z,
      alive: true,
      breakingTimer: 0,
      respawnTimer: 0,
      maxRespawnTimer: boxCfg.respawnSec,
    }));

    const nowMs = Date.now();
    const durationSec = settings.matchLengthMinutes * 60;

    this.snapshot = {
      tick: 0,
      timeRemaining: durationSec,
      matchDuration: durationSec,
      trophiesToWin,
      matchPhase: isTraining ? 'playing' : 'countdown',
      countdownTimer: isTraining ? 0 : 3.0,
      preMatchStartAtMs: nowMs,
      preMatchGoAtMs: isTraining ? nowMs : nowMs + PREMATCH_CONFIG.totalDurationSec * 1000,
      preMatchPhase: isTraining ? 3 : 0,
      hostNowMs: nowMs,
      isFinalMinute: false,
      activeVaultIndices,
      players,
      safes,
      itemBoxes,
      droppedLoot: [],
      hazards: [],
      brineZones: [],
      coneObstacles: [],
      coneTraps: [],
      activeTelegraphs: [],
      activeUltEffects: [],
      activeAbilityEffects: [],
      activeItemEffects: [],
      ultimateBanners: [],
      alerts: [],
      notifications: [],
      trainingMode: isTraining,
      botBehavior: isTraining ? (settings.botBehavior ?? 'stand') : undefined,
      botCount: isTraining ? botSpotIdx : undefined,
      trainingInfiniteCharge: isTraining ? infiniteCharge : undefined,
    };
  }

  private rebuildDynamicCollisionWorld(): void {
    this.collisionWorld = buildCollisionWorld(Object.values(this.snapshot.safes));
  }

  public setClientInput(playerId: string, input: InputSample): void {
    const prev = this.latestInputs.get(playerId);
    this.latestInputs.set(playerId, {
      ...input,
      jumpPressed: input.jumpPressed || Boolean(prev?.jumpPressed),
      slidePressed: input.slidePressed || Boolean(prev?.slidePressed),
    });
  }

  public handleClientDisconnect(playerId: string): void {
    const p = this.snapshot.players[playerId];
    if (!p) return;
    p.connected = false;
    if (p.carryingLoot) {
      this.snapshot.droppedLoot.push({
        id: `dc_drop_${Date.now()}`,
        x: p.x,
        y: p.y + 0.4,
        z: p.z,
        trophyId: p.carryingLoot.trophyId,
        ownerId: p.carryingLoot.ownerId,
        ownerName: p.carryingLoot.ownerName,
        isIntercepted: true,
        ttl: 45,
      });
      p.carryingLoot = null;
    }
  }

  public step(dt: number): void {
    if (this.ended) return;
    const cDt = Math.min(dt, 0.05);
    this.snapshot.tick += 1;
    this.snapshot.hostNowMs = Date.now();

    // Synchronized 9s Pre-Match Sequence (0..2.5 VS Roster, 2.5..6.0 Safe Flyover, 6.0..9.0 3-2-1, 9.0 GO)
    if (this.snapshot.matchPhase === 'countdown') {
      this.preMatchElapsed += cDt;
      if (this.preMatchElapsed < PREMATCH_CONFIG.vsRosterEndSec) {
        this.snapshot.preMatchPhase = 0;
        this.snapshot.countdownTimer = 3.0;
      } else if (this.preMatchElapsed < PREMATCH_CONFIG.safeFlyoverEndSec) {
        this.snapshot.preMatchPhase = 1;
        this.snapshot.countdownTimer = 3.0;
      } else if (this.preMatchElapsed < PREMATCH_CONFIG.countdownEndSec) {
        this.snapshot.preMatchPhase = 2;
        this.snapshot.countdownTimer = Math.max(0, PREMATCH_CONFIG.countdownEndSec - this.preMatchElapsed);
        for (const p of Object.values(this.snapshot.players)) {
          if (!p.connected || p.isBot) continue;
          const inp = this.latestInputs.get(p.id);
          if (inp) {
            p.yaw = inp.yaw;
            p.pitch = Math.max(-1.15, Math.min(1.15, inp.pitch));
          }
        }
      } else {
        this.snapshot.preMatchPhase = 3;
        this.snapshot.countdownTimer = 0;
        this.snapshot.matchPhase = 'playing';
      }
      return;
    }

    if (this.snapshot.trainingMode) {
      this.snapshot.timeRemaining = this.snapshot.matchDuration;
      this.snapshot.isFinalMinute = false;
      if (this.snapshot.botBehavior === 'attack') {
        this.trainingItemStockTimer -= cDt;
        if (this.trainingItemStockTimer <= 0) {
          this.trainingItemStockTimer = 2.2;
          for (const bot of Object.values(this.snapshot.players)) {
            if (bot.isBot && bot.connected && !bot.heldItem) {
              const pick =
                TRAINING_ATTACK_ITEMS[Math.floor(Math.random() * TRAINING_ATTACK_ITEMS.length)];
              bot.heldItem = pick;
              bot.heldItemCharges = 1;
            }
          }
        }
      }
      if (this.snapshot.trainingInfiniteCharge) {
        for (const p of Object.values(this.snapshot.players)) {
          if (!p.isBot && p.connected) {
            p.abilityCooldown = 0;
            if ((p.ultimateWindupTimer ?? 0) <= 0 && (p.ultimateChannelTimer ?? 0) <= 0) {
              p.objective.unlocked = true;
              p.objective.progressNorm = 1;
            }
          }
        }
      }
    } else {
      this.snapshot.timeRemaining = Math.max(0, this.snapshot.timeRemaining - cDt);

      if (this.snapshot.timeRemaining <= 60 && !this.snapshot.isFinalMinute) {
        this.snapshot.isFinalMinute = true;
        this.snapshot.alerts.push({
          id: `alert_final_min_${Date.now()}`,
          kind: 'final_minute',
          text: 'FINAL MINUTE!',
          ttl: 5.0,
          createdAt: Date.now(),
        });
      }
    }

    // 1. Players & Bots movement + windup/channel completion
    for (const p of Object.values(this.snapshot.players)) {
      if (!p.connected) continue;

      this.prevPositions.set(p.id, { x: p.x, y: p.y, z: p.z });

      if (p.spawnProtectionTimer > 0) {
        p.spawnProtectionTimer = Math.max(0, p.spawnProtectionTimer - cDt);
      }

      let runtime = this.runtimes.get(p.id);
      if (!runtime) {
        runtime = createMovementRuntime();
        this.runtimes.set(p.id, runtime);
      }

      const wasWinding = (p.ultimateWindupTimer ?? 0) > 0;
      const wasFlexing = (p.ultimateChannelTimer ?? 0) > 0 && p.skinId === 'char_6';
      const wasRagdolled = p.ragdollTimer > 0 || p.slipTimer > 0;

      const actionsLocked =
        Boolean(p.lockpickActive) ||
        p.ragdollTimer > 0 ||
        p.slipTimer > 0 ||
        (p.ragdollGetUpTimer ?? 0) > 0 ||
        (p.abductedTimer ?? 0) > 0 ||
        (p.dazedTimer ?? 0) > 0 ||
        (p.duckStateTimer ?? 0) > 0 ||
        (p.ultimateWindupTimer ?? 0) > 0 ||
        (p.ultimateChannelTimer ?? 0) > 0;

      let slideStartedNow = false;
      let trampolinePosNow: { x: number; y: number; z: number } | undefined;
      if (p.isBot) {
        const shouldThink =
          !this.cachedBotInputs.has(p.id) || (this.snapshot.tick + p.slotIndex) % 4 === 0;
        let botInput: InputSample;
        if (shouldThink) {
          const botMode: BotBehaviorMode = this.snapshot.trainingMode
            ? (this.snapshot.botBehavior ?? 'stand')
            : 'attack';
          const botAction = stepBotBrain(p, this.snapshot, cDt * 4, botMode);
          botInput = botAction.input;
          this.cachedBotInputs.set(p.id, botInput);
          if (!actionsLocked) {
            if (botAction.wantsPunchOrGrab) {
              this.handlePunchOrGrab(p.id, botAction.input.yaw, botAction.input.pitch, true);
            }
            if (botAction.wantsUseItem) {
              this.handleUseItem(p.id, botAction.input.yaw, botAction.input.pitch, true);
            }
            if (botAction.wantsUltimate) {
              this.handleActivateUltimate(p.id);
            }
            if (botAction.wantsAbility) {
              this.handleActivateAbility(p.id, botAction.input.yaw, botAction.input.pitch, true);
            }
          }
        } else {
          botInput = this.cachedBotInputs.get(p.id)!;
          botInput.jumpPressed = false;
          botInput.slidePressed = false;
        }
        const moveEvents = stepPlayerPhysics(p, botInput, cDt, runtime, this.collisionWorld);
        slideStartedNow = moveEvents.slideStarted;
        if (moveEvents.trampolineBounced) trampolinePosNow = moveEvents.trampolinePos;
      } else {
        let inp = this.latestInputs.get(p.id);
        if (!inp) {
          inp = this.idleInputScratch;
          inp.yaw = p.yaw;
          inp.pitch = p.pitch;
          inp.jumpPressed = false;
          inp.slidePressed = false;
        }
        const moveEvents = stepPlayerPhysics(p, inp, cDt, runtime, this.collisionWorld);
        slideStartedNow = moveEvents.slideStarted;
        if (moveEvents.trampolineBounced) trampolinePosNow = moveEvents.trampolinePos;
        inp.jumpPressed = false;
        inp.slidePressed = false;
      }

      if (trampolinePosNow) {
        this.callbacks.onFx(
          createComicEffect(
            'text',
            trampolinePosNow.x,
            trampolinePosNow.y + 1.9,
            trampolinePosNow.z,
            1.8,
            'BOING!',
            '#facc15',
          ),
        );
      }

      // Ninja passive: every 3rd slide drops a 4-unit smoke bomb cloud behind
      if (
        slideStartedNow &&
        p.skinId === 'char_2' &&
        (p.slideCount ?? 0) > 0 &&
        (p.slideCount ?? 0) % ABILITY_CONFIG.ninjaSmokeSlideInterval === 0
      ) {
        const sx = Math.max(-(ARENA_HALF_SIZE - 1), Math.min(ARENA_HALF_SIZE - 1, p.x + Math.sin(p.yaw) * 1.1));
        const sz = Math.max(-(ARENA_HALF_SIZE - 1), Math.min(ARENA_HALF_SIZE - 1, p.z + Math.cos(p.yaw) * 1.1));
        this.snapshot.hazards.push({
          id: `smk_passive_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'smoke',
          ownerId: p.id,
          x: sx,
          y: p.y + 0.2,
          z: sz,
          vx: 0,
          vz: 0,
          timer: ABILITY_CONFIG.ninjaSmokeDurationSec,
        });
        this.callbacks.onFx(createComicEffect('smoke', sx, p.y + 1.1, sz, 2.1));
        this.callbacks.onFx(
          createComicEffect('text', sx, p.y + 1.8, sz, 1.5, 'SMOKE!', '#ef4444'),
        );
      }

      if (wasRagdolled && p.ragdollTimer <= 0 && p.slipTimer <= 0 && (p.ragdollGetUpTimer ?? 0) > 0) {
        p.getUpVariant = Math.abs(p.vx + p.vz) % 2 > 0.9 ? 'faceDown' : 'faceUp';
      }

      // 0.6s windup finished -> execute instant in-world ultimate!
      if (wasWinding && (p.ultimateWindupTimer ?? 0) <= 0) {
        this.executeInstantUltimate(p.id);
      }

      // Duck's 2s Mega Flex finished -> emit radius 16 blast!
      if (wasFlexing && (p.ultimateChannelTimer ?? 0) <= 0) {
        this.fireMegaFlexBlast(p);
      }

      // Noodle Whirlwind pull inward effect
      if ((p.tangledTimer ?? 0) > 0 && p.tangledById) {
        const puller = this.snapshot.players[p.tangledById];
        if (puller && puller.connected) {
          const dx = puller.x - p.x;
          const dz = puller.z - p.z;
          const d = Math.hypot(dx, dz);
          if (d > 2.2) {
            const pull = Math.min(11 * cDt, d - 2.0);
            const probe = {
              x: p.x + (dx / d) * pull,
              y: p.y,
              z: p.z + (dz / d) * pull,
              vx: 0,
              vy: 0,
              vz: 0,
              grounded: p.grounded,
              sliding: p.sliding,
            };
            stepCapsuleCollideAndSlide(probe, cDt, this.collisionWorld);
            p.x = probe.x;
            p.z = probe.z;
          }
        }
      }

      // Check loot delivery at own safe
      if (!actionsLocked && tryDeliverLootToOwnSafe(p, this.snapshot)) {
        const ownSafe = this.snapshot.safes[p.id];
        if (ownSafe) {
          this.callbacks.onFx(createComicEffect('yoink', ownSafe.x, ownSafe.y + 2.2, ownSafe.z, 2.2));
        }
      }
    }

    // Soft push between players
    applyPlayerSoftSeparation(Object.values(this.snapshot.players), cDt);

    // 1a. Active Ability Interactions (Pickle Roll bowling, Rattle Bash shoves/safe chip, Cone Traps, VFX)
    for (const [key, rem] of this.abilityHitCooldowns.entries()) {
      const next = rem - cDt;
      if (next <= 0) this.abilityHitCooldowns.delete(key);
      else this.abilityHitCooldowns.set(key, next);
    }

    for (const p of Object.values(this.snapshot.players)) {
      if (!p.connected) continue;
      const prevP = this.prevPositions.get(p.id) || { x: p.x, y: p.y, z: p.z };
      if ((p.rattleBashTimer ?? 0) <= 0) {
        for (const k of Array.from(this.rattleBashedSafes)) {
          if (k.startsWith(`${p.id}:`)) this.rattleBashedSafes.delete(k);
        }
      } else {
        // Rattle Bash shoves opponents aside & chips closed rival safes (never opening safes)
        for (const o of Object.values(this.snapshot.players)) {
          if (o.id === p.id || !o.connected || o.spawnProtectionTimer > 0) continue;
          const hitKey = `bash:${p.id}:${o.id}`;
          if (this.abilityHitCooldowns.has(hitKey)) continue;
          const hitSwept = checkSweptSpherePickup(
            prevP.x,
            prevP.y + 0.9,
            prevP.z,
            p.x,
            p.y + 0.9,
            p.z,
            o.x,
            o.y + 0.9,
            o.z,
            1.85,
          );
          if (
            hitSwept &&
            Math.abs(o.y - p.y) < 2.1 &&
            isPathClear(p.x, p.y + 1.0, p.z, o.x, o.y + 1.0, o.z, 0.08, this.collisionWorld, {
              includeSafe: false,
            })
          ) {
            this.abilityHitCooldowns.set(hitKey, 0.5);
            const dx = o.x - p.x;
            const dz = o.z - p.z;
            const d = Math.hypot(dx, dz);
            const nx = d > 0.05 ? dx / d : -Math.sin(p.yaw);
            const nz = d > 0.05 ? dz / d : -Math.cos(p.yaw);
            const res = applyHitToPlayer(
              o,
              p,
              nx,
              nz,
              10.5,
              this.snapshot,
              false,
              false,
              true,
              this.collisionWorld,
            );
            if (res.flexShoved) {
              this.callbacks.onFx(
                createComicEffect('text', o.x, o.y + 1.9, o.z, 1.8, 'BLOCKED!', '#f472b6'),
              );
              this.callbacks.onFx(createComicEffect('sparks', o.x, o.y + 1.4, o.z, 1.8));
            } else if (!res.blocked) {
              TELEMETRY.recordAbilityOutcome('rattle_bash', 'hit');
              if (res.droppedLoot) TELEMETRY.recordAbilityOutcome('rattle_bash', 'loot');
              this.callbacks.onFx(createComicEffect('bam', o.x, o.y + 1.5, o.z, 1.9));
            }
          }
        }

        for (const safe of Object.values(this.snapshot.safes)) {
          if (safe.ownerId === p.id || safe.isOpen || safe.shieldTimer > 0) continue;
          const safeKey = `${p.id}:${safe.ownerId}`;
          if (this.rattleBashedSafes.has(safeKey)) continue;
          const surfDist = getSafeSurfaceDistance(p.x, p.z, safe);
          if (
            surfDist <= 1.55 &&
            Math.abs(safe.y - p.y) < 2.2 &&
            isPathClear(p.x, p.y + 1.0, p.z, safe.x, safe.y + 1.0, safe.z, 0.08, this.collisionWorld, {
              ignoreSafeOwnerId: safe.ownerId,
              includeSafe: false,
            })
          ) {
            this.rattleBashedSafes.add(safeKey);
            if (!safe.enclosureBroken) {
              this.damageSafeEnclosure(safe, SAFE_ENCLOSURE_CONFIG.rattleBashDamage, p.x, p.z);
              TELEMETRY.recordAbilityOutcome('rattle_bash', 'hit');
              continue;
            }
            const chipDmg = Math.max(1, Math.round(safe.maxHp * ABILITY_CONFIG.rattleSafeDamageFrac));
            const res = applyDamageToSafe(safe, p, chipDmg, this.snapshot, false, false, true);
            if (res.actualDamage > 0) {
              TELEMETRY.recordAbilityOutcome('rattle_bash', 'hit');
            }
            this.callbacks.onFx(
              createComicEffect(
                'text',
                safe.x,
                safe.y + 1.9,
                safe.z,
                1.9,
                res.blockedBySecurityLock ? 'LOCKED!' : 'CLANG!',
                res.blockedBySecurityLock ? '#ef4444' : '#94a3b8',
              ),
            );
            this.callbacks.onFx(createComicEffect('sparks', safe.x, safe.y + 1.3, safe.z, 1.8));
          }
        }
      }

      if ((p.pickleRollTimer ?? 0) > 0) {
        for (const o of Object.values(this.snapshot.players)) {
          if (o.id === p.id || !o.connected || o.spawnProtectionTimer > 0) continue;
          const hitKey = `roll:${p.id}:${o.id}`;
          if (this.abilityHitCooldowns.has(hitKey)) continue;
          const hitSwept = checkSweptSpherePickup(
            prevP.x,
            prevP.y + 0.9,
            prevP.z,
            p.x,
            p.y + 0.9,
            p.z,
            o.x,
            o.y + 0.9,
            o.z,
            1.95,
          );
          if (
            hitSwept &&
            Math.abs(o.y - p.y) < 2.1 &&
            isPathClear(p.x, p.y + 1.0, p.z, o.x, o.y + 1.0, o.z, 0.08, this.collisionWorld, {
              includeSafe: false,
            })
          ) {
            this.abilityHitCooldowns.set(hitKey, 0.55);
            const dx = o.x - p.x;
            const dz = o.z - p.z;
            const d = Math.hypot(dx, dz);
            const nx = d > 0.05 ? dx / d : -Math.sin(p.yaw);
            const nz = d > 0.05 ? dz / d : -Math.cos(p.yaw);
            const res = applyHitToPlayer(
              o,
              p,
              nx,
              nz,
              11.5,
              this.snapshot,
              false,
              false,
              true,
              this.collisionWorld,
            );
            if (res.flexShoved) {
              this.callbacks.onFx(
                createComicEffect('text', o.x, o.y + 1.9, o.z, 1.8, 'BLOCKED!', '#f472b6'),
              );
              this.callbacks.onFx(createComicEffect('sparks', o.x, o.y + 1.4, o.z, 1.8));
            } else if (!res.blocked) {
              TELEMETRY.recordAbilityOutcome('pickle_roll', 'hit');
              if (res.droppedLoot) TELEMETRY.recordAbilityOutcome('pickle_roll', 'loot');
              this.callbacks.onFx(
                createComicEffect('text', o.x, o.y + 1.8, o.z, 1.9, 'BOWLED!', '#22c55e'),
              );
              this.callbacks.onFx(createComicEffect('pow', o.x, o.y + 1.4, o.z, 1.7));
            }
          }
        }
      }
    }

    if (!this.snapshot.coneTraps) this.snapshot.coneTraps = [];
    for (let i = this.snapshot.coneTraps.length - 1; i >= 0; i--) {
      const trap = this.snapshot.coneTraps[i];
      trap.timer -= cDt;
      if (trap.timer <= 0) {
        this.snapshot.coneTraps.splice(i, 1);
        continue;
      }
      for (const o of Object.values(this.snapshot.players)) {
        if (!o.connected || o.id === trap.ownerId || o.spawnProtectionTimer > 0) continue;
        if (o.isUltimateInvincible) continue;
        if (
          Math.hypot(o.x - trap.x, o.z - trap.z) <= trap.radius &&
          Math.abs(o.y - trap.y) < 1.8 &&
          isPathClear(trap.x, trap.y + 0.4, trap.z, o.x, o.y + 0.9, o.z, 0.08, this.collisionWorld, {
            includeSafe: false,
          })
        ) {
          if ((o.flexGuardTimer ?? 0) > 0) {
            this.callbacks.onFx(
              createComicEffect('text', o.x, o.y + 1.9, o.z, 1.8, 'BLOCKED!', '#f472b6'),
            );
            this.callbacks.onFx(createComicEffect('sparks', o.x, o.y + 1.4, o.z, 1.6));
          } else if (o.shieldTimer > 0) {
            o.shieldTimer = 0;
            this.callbacks.onFx(createComicEffect('sparks', o.x, o.y + 1.4, o.z, 1.6));
          } else {
            const popVel = Math.sqrt(2 * 32 * ABILITY_CONFIG.conePopHeight);
            const dx = o.x - trap.x;
            const dz = o.z - trap.z;
            const d = Math.hypot(dx, dz);
            const nx = d > 0.05 ? dx / d : -Math.sin(o.yaw);
            const nz = d > 0.05 ? dz / d : -Math.cos(o.yaw);
            const launched = triggerPlayerRagdoll(
              o,
              nx,
              nz,
              3.8,
              popVel,
              'punch',
              this.snapshot,
              this.collisionWorld,
            );
            if (!launched) {
              o.vy = Math.max(o.vy, popVel);
              o.grounded = false;
            }
            o.sliding = false;
            o.dazedTimer = Math.max(o.dazedTimer ?? 0, ABILITY_CONFIG.conePopDazeSec);
            TELEMETRY.recordAbilityOutcome('cone_pop', 'hit');
            if (o.carryingLoot) {
              TELEMETRY.recordAbilityOutcome('cone_pop', 'loot');
            }
            this.callbacks.onFx(
              createComicEffect('text', o.x, o.y + 2.0, o.z, 2.0, 'POPPED!', '#3b82f6'),
            );
            this.callbacks.onFx(createComicEffect('pow', o.x, o.y + 1.3, o.z, 1.7));
          }
          this.snapshot.coneTraps.splice(i, 1);
          break;
        }
      }
    }

    if (!this.snapshot.activeAbilityEffects) this.snapshot.activeAbilityEffects = [];
    for (let i = this.snapshot.activeAbilityEffects.length - 1; i >= 0; i--) {
      const fx = this.snapshot.activeAbilityEffects[i];
      fx.timer -= cDt;
      if (fx.kind === 'flex_guard' || fx.kind === 'rattle_bash' || fx.kind === 'noodle_leap') {
        const owner = this.snapshot.players[fx.ownerId];
        if (owner && owner.connected) {
          fx.x = owner.x;
          fx.y = owner.y;
          fx.z = owner.z;
          fx.yaw = owner.yaw;
        }
      }
      if (fx.timer <= 0) {
        this.snapshot.activeAbilityEffects.splice(i, 1);
      }
    }

    if (!this.snapshot.activeItemEffects) this.snapshot.activeItemEffects = [];
    for (let i = this.snapshot.activeItemEffects.length - 1; i >= 0; i--) {
      const fx = this.snapshot.activeItemEffects[i];
      fx.timer -= cDt;
      if (fx.kind === 'shield_pop' || fx.kind === 'boots_burst' || fx.kind === 'blowtorch_flame' || fx.kind === 'bat_swing' || fx.kind === 'crowbar_pry' || fx.kind === 'emp_pulse') {
        const owner = this.snapshot.players[fx.ownerId];
        if (owner && owner.connected) {
          fx.x = owner.x;
          fx.y = owner.y;
          fx.z = owner.z;
          fx.yaw = owner.yaw;
        }
      }
      if (fx.timer <= 0) {
        this.snapshot.activeItemEffects.splice(i, 1);
      }
    }

    // 1b. Brine Zones (Pickle Brine Flood) -> radius 12 for 6s; rivals slip continuously, pickle +10% & immune
    if (!this.snapshot.brineZones) this.snapshot.brineZones = [];
    for (let i = this.snapshot.brineZones.length - 1; i >= 0; i--) {
      const bz = this.snapshot.brineZones[i];
      bz.timer -= cDt;
      if (bz.timer <= 0) {
        this.snapshot.brineZones.splice(i, 1);
        continue;
      }
      for (const p of Object.values(this.snapshot.players)) {
        if (!p.connected) continue;
        const d = Math.hypot(p.x - bz.x, p.z - bz.z);
        if (d > bz.radius || Math.abs(p.y) > 1.8) continue;

        if (p.id === bz.ownerId) {
          p.ultimateActiveId = 'brine_flood_inside';
          p.ultimateActiveTimer = 0.12;
          continue;
        }
        if (p.slipTimer > 0 || p.ragdollTimer > 0) continue;
        if ((p.ragdollImmunityTimer ?? 0) > 0) continue;
        if (p.shieldTimer > 0) {
          p.shieldTimer = 0;
          this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.4, p.z, 1.5));
          continue;
        }
        const speed = Math.hypot(p.vx, p.vz);
        const dirX = speed > 1 ? p.vx / speed : -Math.sin(p.yaw);
        const dirZ = speed > 1 ? p.vz / speed : -Math.cos(p.yaw);
        triggerPlayerRagdoll(p, dirX, dirZ, Math.max(14, speed), 2.2, 'banana', this.snapshot, this.collisionWorld);
      }
    }

    // 1c. Cone Obstacles (Cone Collector Cone Rain) -> 16 cones fall over 2s; collide on solid roofs/catwalks/ground
    if (!this.snapshot.coneObstacles) this.snapshot.coneObstacles = [];
    for (let i = this.snapshot.coneObstacles.length - 1; i >= 0; i--) {
      const cone = this.snapshot.coneObstacles[i];
      if (cone.spawnDelay > 0) {
        cone.spawnDelay = Math.max(0, cone.spawnDelay - cDt);
        continue;
      }
      if (!cone.landed) {
        const prevConeY = cone.y;
        cone.vy -= 36 * cDt;
        const nextConeY = prevConeY + cone.vy * cDt;
        const coneHit = sphereSweepWorld(
          cone.x,
          prevConeY,
          cone.z,
          cone.x,
          nextConeY,
          cone.z,
          0.25,
          { includeSafe: true, includeGround: true, includeArenaBounds: false },
          this.collisionWorld,
        );
        if (coneHit) {
          cone.y = Math.max(0, coneHit.y - 0.25);
          cone.vy = 0;
          cone.landed = true;
        } else {
          cone.y = nextConeY;
          const gY = groundHeightAt(cone.x, cone.z, cone.y);
          if (cone.y <= gY) {
            cone.y = gY;
            cone.vy = 0;
            cone.landed = true;
          }
        }
        if (cone.landed) {
          this.callbacks.onFx(createComicEffect('bam', cone.x, cone.y + 1.0, cone.z, 1.5));
          for (const p of Object.values(this.snapshot.players)) {
            if (!p.connected || p.id === cone.ownerId || p.spawnProtectionTimer > 0) continue;
            if (
              Math.hypot(p.x - cone.x, p.z - cone.z) <= 2.4 &&
              Math.abs(p.y - cone.y) < 2.2 &&
              isPathClear(cone.x, cone.y + 0.5, cone.z, p.x, p.y + 0.9, p.z, 0.08, this.collisionWorld, {
                includeSafe: false,
              })
            ) {
              if ((p.flexGuardTimer ?? 0) > 0) {
                this.callbacks.onFx(
                  createComicEffect('text', p.x, p.y + 1.9, p.z, 1.8, 'BLOCKED!', '#f472b6'),
                );
                this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.4, p.z, 1.6));
                continue;
              }
              if (p.shieldTimer > 0) {
                p.shieldTimer = 0;
                this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.4, p.z, 1.6));
                continue;
              }
              const dx = p.x - cone.x;
              const dz = p.z - cone.z;
              const d = Math.hypot(dx, dz) || 1;
              if (triggerPlayerRagdoll(p, dx / d, dz / d, 16.5, 4.2, 'banana', this.snapshot, this.collisionWorld)) {
                p.dazedTimer = 0.8;
                this.callbacks.onFx(
                  createComicEffect('text', p.x, p.y + 1.9, p.z, 1.8, 'SLIP!', '#3b82f6'),
                );
              }
            }
          }
        }
      } else {
        cone.timer -= cDt;
        if (cone.timer <= 0) {
          this.snapshot.coneObstacles.splice(i, 1);
          continue;
        }
        for (const p of Object.values(this.snapshot.players)) {
          if (!p.connected || p.spawnProtectionTimer > 0 || p.isUltimateInvincible) continue;
          if ((p.ultimateChannelTimer ?? 0) > 0 && p.skinId === 'char_6') continue;
          if (p.slipTimer > 0 || p.ragdollTimer > 0 || (p.ragdollImmunityTimer ?? 0) > 0) continue;
          const dx = p.x - cone.x;
          const dz = p.z - cone.z;
          const d = Math.hypot(dx, dz);
          if (d <= 1.25 && Math.abs(p.y - cone.y) < 1.6) {
            if ((p.flexGuardTimer ?? 0) > 0) {
              this.callbacks.onFx(
                createComicEffect('text', p.x, p.y + 1.9, p.z, 1.8, 'BLOCKED!', '#f472b6'),
              );
              this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.4, p.z, 1.6));
              this.snapshot.coneObstacles.splice(i, 1);
              break;
            }
            if (p.shieldTimer > 0) {
              p.shieldTimer = 0;
              this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.4, p.z, 1.6));
              this.snapshot.coneObstacles.splice(i, 1);
              break;
            }
            const curSpeed = Math.hypot(p.vx, p.vz);
            const nx = curSpeed > 0.8 ? p.vx / curSpeed : d > 0.05 ? dx / d : -Math.sin(p.yaw);
            const nz = curSpeed > 0.8 ? p.vz / curSpeed : d > 0.05 ? dz / d : -Math.cos(p.yaw);
            const slipSpeed = Math.max(curSpeed, 16.5);
            const slipped = triggerPlayerRagdoll(p, nx, nz, slipSpeed, 2.4, 'banana', this.snapshot, this.collisionWorld);
            if (slipped) {
              this.callbacks.onFx(
                createComicEffect('text', p.x, p.y + 1.9, p.z, 1.8, 'SLIP!', '#3b82f6'),
              );
              this.callbacks.onFx(createComicEffect('pow', p.x, p.y + 1.3, p.z, 1.6));
              this.snapshot.coneObstacles.splice(i, 1);
              break;
            }
          }
        }
      }
    }

    // 1d. Ground telegraphs, active instant ult VFX, and 2s UI banners
    if (!this.snapshot.activeTelegraphs) this.snapshot.activeTelegraphs = [];
    for (let i = this.snapshot.activeTelegraphs.length - 1; i >= 0; i--) {
      const t = this.snapshot.activeTelegraphs[i];
      t.timer -= cDt;
      const owner = this.snapshot.players[t.ownerId];
      if (owner && owner.connected) {
        t.x = owner.x;
        t.y = owner.y;
        t.z = owner.z;
        t.yaw = owner.yaw;
      }
      if (t.timer <= 0) {
        this.snapshot.activeTelegraphs.splice(i, 1);
      }
    }

    if (!this.snapshot.activeUltEffects) this.snapshot.activeUltEffects = [];
    for (let i = this.snapshot.activeUltEffects.length - 1; i >= 0; i--) {
      const fx = this.snapshot.activeUltEffects[i];
      fx.timer -= cDt;
      if (fx.kind === 'whirlwind' || fx.kind === 'mega_flex') {
        const owner = this.snapshot.players[fx.ownerId];
        if (owner && owner.connected) {
          fx.x = owner.x;
          fx.y = owner.y;
          fx.z = owner.z;
        }
      }
      if (fx.timer <= 0) {
        this.snapshot.activeUltEffects.splice(i, 1);
      }
    }

    if (!this.snapshot.ultimateBanners) this.snapshot.ultimateBanners = [];
    for (let i = this.snapshot.ultimateBanners.length - 1; i >= 0; i--) {
      this.snapshot.ultimateBanners[i].timer -= cDt;
      if (this.snapshot.ultimateBanners[i].timer <= 0) {
        this.snapshot.ultimateBanners.splice(i, 1);
      }
    }

    // 2. Item boxes pickup -> advance character objective for box-breaking characters
    const boxCfg = getBoxConfig(this.settings);
    for (const box of this.snapshot.itemBoxes) {
      if (box.breakingTimer > 0) {
        box.breakingTimer = Math.max(0, box.breakingTimer - cDt);
      }
      if (!box.alive) {
        box.respawnTimer -= cDt;
        if (box.respawnTimer <= 0) {
          box.alive = true;
          box.respawnTimer = 0;
          this.callbacks.onFx(createComicEffect('sparks', box.x, box.y + 1.2, box.z, 1.4));
        }
        continue;
      }

      for (const p of Object.values(this.snapshot.players)) {
        if (!p.connected) continue;
        const prevP = this.prevPositions.get(p.id) || { x: p.x, y: p.y, z: p.z };
        const isHit = checkSweptSpherePickup(
          prevP.x,
          prevP.y + 0.9,
          prevP.z,
          p.x,
          p.y + 0.9,
          p.z,
          box.x,
          box.y + 0.9,
          box.z,
          1.7,
        );

        if (isHit) {
          box.alive = false;
          box.breakingTimer = 0.45;
          box.respawnTimer = boxCfg.respawnSec;
          box.maxRespawnTimer = boxCfg.respawnSec;

          advanceCharacterObjective(p, 'box', this.snapshot, false);

          const prevItem = p.heldItem;
          let rolled = rollRandomItem(p);
          if (prevItem) {
            for (let attempt = 0; attempt < 4 && rolled === prevItem; attempt++) {
              rolled = rollRandomItem(p);
            }
          }
          p.heldItem = rolled;
          p.heldItemCharges =
            rolled === 'blowtorch' ? SAFE_VAULT_CONFIG.blowtorchCharges : 1;
          pushPlayerNotification(
            this.snapshot,
            p.id,
            'pickup',
            prevItem
              ? `SWAPPED TO ${ITEMS[rolled].name.toUpperCase()}!`
              : `PICKED UP ${ITEMS[rolled].name.toUpperCase()}!`,
            rolled,
            2.6,
          );

          this.callbacks.onFx(createComicEffect('box_pop', box.x, box.y + 1.5, box.z, 2.2));
          this.callbacks.onFx(
            createComicEffect('text', box.x, box.y + 2.4, box.z, 2.0, 'POP!', '#ec4899'),
          );
          break;
        }
      }
    }

    // 3. Safes reset, shield, 20s replacement trophy refill, and 20s no-hit enclosure self-repair
    for (const safe of Object.values(this.snapshot.safes)) {
      if (safe.underAttackTimer > 0) {
        safe.underAttackTimer = Math.max(0, safe.underAttackTimer - cDt);
      }
      if ((safe.enclosureHitTimer ?? 0) > 0) {
        safe.enclosureHitTimer = Math.max(0, (safe.enclosureHitTimer ?? 0) - cDt);
      }
      if (safe.enclosureBroken || safe.enclosureHp < safe.enclosureMaxHp) {
        safe.enclosureRepairTimer = Math.max(0, (safe.enclosureRepairTimer ?? 0) - cDt);
        if (safe.enclosureRepairTimer <= 0) {
          this.repairSafeEnclosure(safe);
        }
      }
      if (safe.shieldTimer > 0) {
        safe.shieldTimer = Math.max(0, safe.shieldTimer - cDt);
      }
      if (safe.refillTimer > 0) {
        safe.refillTimer = Math.max(0, safe.refillTimer - cDt);
        if (safe.refillTimer <= 0 && !safe.hasTrophy) {
          safe.hasTrophy = true;
          safe.isOpen = false;
          safe.hp = safe.maxHp;
          safe.halfHpWarned = false;
          safe.resetTimer = 0;
          safe.securityLockStage = 0;
          safe.securityLocksCleared = 0;
          safe.securityLockBotHits = 0;
          this.callbacks.onFx(
            createComicEffect('text', safe.x, safe.y + 2.2, safe.z, 2.0, 'REFILLED!', '#06b6d4'),
          );
        }
      }
      if (safe.isOpen) {
        safe.resetTimer -= cDt;
        if (safe.resetTimer <= 0) {
          safe.isOpen = false;
          safe.hp = safe.maxHp;
          safe.halfHpWarned = false;
          safe.resetTimer = 0;
          safe.securityLockStage = 0;
          safe.securityLocksCleared = 0;
          safe.securityLockBotHits = 0;
          if (safe.refillTimer <= 0 && !safe.hasTrophy) {
            safe.refillTimer = 20.0;
          }
        }
      }
    }

    // 4. Dropped loot ballistic flight & TTL (with solid 3D wall/roof/catwalk sweep)
    for (let i = this.snapshot.droppedLoot.length - 1; i >= 0; i--) {
      const drop = this.snapshot.droppedLoot[i];
      if (drop.vx !== undefined || drop.vy !== undefined || drop.vz !== undefined) {
        drop.vy = (drop.vy ?? 0) - 26 * cDt;
        const arenaClamp = ARENA_HALF_SIZE - 1;
        const nextX = Math.max(-arenaClamp, Math.min(arenaClamp, drop.x + (drop.vx ?? 0) * cDt));
        const nextZ = Math.max(-arenaClamp, Math.min(arenaClamp, drop.z + (drop.vz ?? 0) * cDt));
        const nextY = drop.y + (drop.vy ?? 0) * cDt;
        const lootHit = sphereSweepWorld(
          drop.x,
          drop.y,
          drop.z,
          nextX,
          nextY,
          nextZ,
          0.25,
          { includeSafe: true, includeGround: false, includeArenaBounds: true },
          this.collisionWorld,
        );
        if (lootHit && Math.abs(lootHit.ny) < 0.55) {
          const vn = (drop.vx ?? 0) * lootHit.nx + (drop.vy ?? 0) * lootHit.ny + (drop.vz ?? 0) * lootHit.nz;
          if (vn < 0) {
            drop.vx = ((drop.vx ?? 0) - 2 * vn * lootHit.nx) * 0.45;
            drop.vz = ((drop.vz ?? 0) - 2 * vn * lootHit.nz) * 0.45;
          }
          drop.x = Math.max(-arenaClamp, Math.min(arenaClamp, lootHit.x + lootHit.nx * 0.05));
          drop.y = lootHit.y + lootHit.ny * 0.05;
          drop.z = Math.max(-arenaClamp, Math.min(arenaClamp, lootHit.z + lootHit.nz * 0.05));
        } else if (lootHit && lootHit.ny >= 0.55) {
          drop.x = Math.max(-arenaClamp, Math.min(arenaClamp, lootHit.x));
          drop.z = Math.max(-arenaClamp, Math.min(arenaClamp, lootHit.z));
          drop.y = lootHit.y + 0.1;
          if (Math.abs(drop.vy ?? 0) > 3.2) {
            drop.vy = -(drop.vy ?? 0) * 0.28;
            drop.vx = (drop.vx ?? 0) * 0.45;
            drop.vz = (drop.vz ?? 0) * 0.45;
          } else {
            drop.vx = undefined;
            drop.vy = undefined;
            drop.vz = undefined;
          }
        } else {
          drop.x = nextX;
          drop.z = nextZ;
          drop.y = nextY;
          const gY = groundHeightAt(drop.x, drop.z, drop.y + 0.5) + 0.35;
          if (drop.y <= gY) {
            drop.y = gY;
            if (Math.abs(drop.vy ?? 0) > 3.2) {
              drop.vy = -(drop.vy ?? 0) * 0.28;
              drop.vx = (drop.vx ?? 0) * 0.45;
              drop.vz = (drop.vz ?? 0) * 0.45;
            } else {
              drop.vx = undefined;
              drop.vy = undefined;
              drop.vz = undefined;
            }
          }
        }
      }
      drop.ttl -= cDt;
      if (drop.ttl <= 0) {
        const s = this.snapshot.safes[drop.ownerId];
        if (s && !s.hasTrophy) {
          s.hasTrophy = true;
          s.isOpen = false;
          s.hp = s.maxHp;
          s.halfHpWarned = false;
          s.refillTimer = 0;
          s.securityLockStage = 0;
          s.securityLocksCleared = 0;
          s.securityLockBotHits = 0;
        }
        this.snapshot.alerts.push({
          id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'trophy_recovered',
          text: 'TROPHY RECOVERED!',
          targetPlayerId: drop.ownerId,
          safeOwnerId: drop.ownerId,
          ttl: 3.0,
          createdAt: Date.now(),
        });
        this.snapshot.droppedLoot.splice(i, 1);
      }
    }

    // 5. Hazards (Banana peels, Dynamite fuse, Smoke bombs, Decoys, Ninja Clones)
    for (let i = this.snapshot.hazards.length - 1; i >= 0; i--) {
      const h = this.snapshot.hazards[i];
      h.timer -= cDt;

      if (h.kind === 'clone') {
        const probe = {
          x: h.x,
          y: h.y,
          z: h.z,
          vx: h.vx,
          vy: 0,
          vz: h.vz,
          grounded: true,
          sliding: false,
        };
        stepCapsuleCollideAndSlide(probe, cDt, this.collisionWorld);
        h.x = probe.x;
        h.y = probe.y;
        h.z = probe.z;
        if (h.timer <= 0) {
          this.callbacks.onFx(createComicEffect('smoke', h.x, h.y + 1.1, h.z, 1.5));
          this.snapshot.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'decoy') {
        const prevX = h.x;
        const prevY = h.y;
        const prevZ = h.z;
        const targetX = prevX + h.vx * cDt;
        const targetZ = prevZ + h.vz * cDt;
        const owner = this.snapshot.players[h.ownerId] ?? null;
        const speed = Math.hypot(h.vx, h.vz) || 1;
        const dirX = h.vx / speed;
        const dirZ = h.vz / speed;
        const decoyRadius = 0.35;

        // Swept capsule-width world query matching player collision (never passes through walls)
        const worldHit = sphereSweepWorld(
          prevX,
          prevY + 0.9,
          prevZ,
          targetX,
          prevY + 0.9,
          targetZ,
          decoyRadius,
          { includeSafe: true, includeGround: false, includeArenaBounds: true },
          this.collisionWorld,
        );
        const segEndX = worldHit ? worldHit.x : targetX;
        const segEndZ = worldHit ? worldHit.z : targetZ;
        const segDx = segEndX - prevX;
        const segDz = segEndZ - prevZ;
        const segLenSq = segDx * segDx + segDz * segDz;

        const closestT = (px: number, pz: number) =>
          segLenSq > 1e-8
            ? Math.max(0, Math.min(1, ((px - prevX) * segDx + (pz - prevZ) * segDz) / segLenSq))
            : 0;

        // Check earliest eligible opponent touch along unobstructed segment
        let bestPlayer: PlayerState | null = null;
        let bestPlayerT = 2;
        for (const cand of Object.values(this.snapshot.players)) {
          if (!cand.connected || cand.id === h.ownerId) continue;
          if (Math.abs(cand.y - prevY) > 1.8) continue;
          const t = closestT(cand.x, cand.z);
          const cx = prevX + segDx * t;
          const cz = prevZ + segDz * t;
          const distXZ = Math.hypot(cand.x - cx, cand.z - cz);
          if (distXZ > 0.85) continue;
          // Ensure no solid wall lies between the decoy position and the target
          if (
            !isPathClear(prevX, prevY + 0.9, prevZ, cand.x, cand.y + 0.9, cand.z, 0.1, this.collisionWorld, {
              includeSafe: false,
            })
          ) {
            continue;
          }
          if (t < bestPlayerT) {
            bestPlayerT = t;
            bestPlayer = cand;
          }
        }

        // Check earliest closed rival safe touch along segment (or direct safe sweep hit)
        let bestSafe: SafeState | null = null;
        let bestSafeT = 2;
        for (const safe of Object.values(this.snapshot.safes)) {
          if (safe.isOpen || safe.ownerId === h.ownerId) continue;
          if (Math.abs(safe.y - prevY) > 2.4) continue;
          const t = closestT(safe.x, safe.z);
          const cx = prevX + segDx * t;
          const cz = prevZ + segDz * t;
          const surfDist = getSafeSurfaceDistance(cx, cz, safe);
          const centerDist = Math.hypot(safe.x - cx, safe.z - cz);
          if (surfDist > 0.65 && centerDist > 1.85) continue;
          if (
            !isPathClear(prevX, prevY + 0.9, prevZ, safe.x, safe.y + 1.0, safe.z, 0.1, this.collisionWorld, {
              ignoreSafeOwnerId: safe.ownerId,
              includeSafe: false,
            })
          ) {
            continue;
          }
          if (t < bestSafeT) {
            bestSafeT = t;
            bestSafe = safe;
          }
        }

        if (bestPlayer && bestPlayerT <= bestSafeT) {
          const hitX = prevX + segDx * bestPlayerT;
          const hitZ = prevZ + segDz * bestPlayerT;
          if (bestPlayer.spawnProtectionTimer > 0) {
            this.callbacks.onFx(
              createComicEffect('text', bestPlayer.x, bestPlayer.y + 1.9, bestPlayer.z, 1.7, 'BLOCKED!', '#60a5fa'),
            );
            this.callbacks.onFx(createComicEffect('smoke', hitX, prevY + 1.0, hitZ, 1.5));
          } else {
            const hadShield = bestPlayer.shieldTimer > 0;
            const res = applyHitToPlayer(
              bestPlayer,
              owner,
              dirX,
              dirZ,
              RAGDOLL_CONFIG.punchLaunchSpeed,
              this.snapshot,
              true,
              false,
              false,
              this.collisionWorld,
            );
            if (hadShield && res.blocked) {
              TELEMETRY.recordDecoyOutcome('shield_pop');
              this.snapshot.activeItemEffects.push({
                id: `ifx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                kind: 'shield_pop',
                ownerId: bestPlayer.id,
                x: bestPlayer.x,
                y: bestPlayer.y,
                z: bestPlayer.z,
                yaw: bestPlayer.yaw,
                radius: 1.5,
                timer: 0.45,
                maxTimer: 0.45,
              });
              this.callbacks.onFx(createComicEffect('sparks', bestPlayer.x, bestPlayer.y + 1.4, bestPlayer.z, 1.8));
            } else if (!res.blocked) {
              TELEMETRY.recordDecoyOutcome('player_hit');
              this.callbacks.onFx(
                createComicEffect('text', bestPlayer.x, bestPlayer.y + 2.0, bestPlayer.z, 2.0, 'BONK!', '#facc15'),
              );
              this.callbacks.onFx(createComicEffect('sparks', bestPlayer.x, bestPlayer.y + 1.4, bestPlayer.z, 2.0));
            }
            this.callbacks.onFx(createComicEffect('smoke', hitX, prevY + 1.0, hitZ, 1.6));
          }
          this.snapshot.hazards.splice(i, 1);
          continue;
        }

        if (bestSafe) {
          const hitX = prevX + segDx * bestSafeT;
          const hitZ = prevZ + segDz * bestSafeT;
          const dmg = Math.max(1, Math.round(bestSafe.maxHp * 0.15));
          if (owner) {
            if (!bestSafe.enclosureBroken) {
              this.damageSafeEnclosure(bestSafe, Math.max(SAFE_ENCLOSURE_CONFIG.barePunchDamage, dmg), hitX, hitZ);
              TELEMETRY.recordDecoyOutcome('safe_hit');
            } else {
              const res = applyDamageToSafe(bestSafe, owner, dmg, this.snapshot, false, false, false);
              if (res.actualDamage > 0) {
                TELEMETRY.recordDecoyOutcome('safe_hit');
              }
              if (res.triggeredLockStage) {
                this.triggerSafeLockShockwave(bestSafe);
              }
              this.callbacks.onFx(
                createComicEffect(
                  res.blockedBySecurityLock ? 'text' : 'box_pop',
                  bestSafe.x,
                  bestSafe.y + 1.5,
                  bestSafe.z,
                  1.9,
                  res.blockedBySecurityLock ? 'LOCKED!' : undefined,
                  res.blockedBySecurityLock ? '#ef4444' : undefined,
                ),
              );
              this.callbacks.onFx(createComicEffect('sparks', bestSafe.x, bestSafe.y + 1.3, bestSafe.z, 1.8));
            }
          }
          this.callbacks.onFx(createComicEffect('smoke', hitX, prevY + 1.0, hitZ, 1.6));
          this.snapshot.hazards.splice(i, 1);
          continue;
        }

        if (worldHit) {
          TELEMETRY.recordDecoyOutcome('wall_poof');
          this.callbacks.onFx(createComicEffect('smoke', worldHit.x, prevY + 1.0, worldHit.z, 1.5));
          this.snapshot.hazards.splice(i, 1);
          continue;
        }

        const probe = {
          x: prevX,
          y: prevY,
          z: prevZ,
          vx: h.vx,
          vy: 0,
          vz: h.vz,
          grounded: true,
          sliding: false,
        };
        const moveRes = stepCapsuleCollideAndSlide(probe, cDt, this.collisionWorld);
        if (moveRes.wallSlideHit) {
          TELEMETRY.recordDecoyOutcome('wall_poof');
          this.callbacks.onFx(createComicEffect('smoke', probe.x, probe.y + 1.0, probe.z, 1.5));
          this.snapshot.hazards.splice(i, 1);
          continue;
        }
        h.x = probe.x;
        h.y = probe.y;
        h.z = probe.z;
        if (h.timer <= 0) {
          this.callbacks.onFx(createComicEffect('smoke', h.x, h.y + 1.1, h.z, 1.5));
          this.snapshot.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'smoke') {
        if (h.timer <= 0) {
          this.snapshot.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'banana') {
        if (h.airborne) {
          h.vy = (h.vy ?? 0) - 22 * cDt;
          const arenaClamp = ARENA_HALF_SIZE - 1;
          const nextX = Math.max(-arenaClamp, Math.min(arenaClamp, h.x + h.vx * cDt));
          const nextZ = Math.max(-arenaClamp, Math.min(arenaClamp, h.z + h.vz * cDt));
          const nextY = h.y + h.vy * cDt;
          const banHit = sphereSweepWorld(
            h.x,
            h.y,
            h.z,
            nextX,
            nextY,
            nextZ,
            0.16,
            { includeSafe: true, includeGround: true, includeArenaBounds: true },
            this.collisionWorld,
          );
          if (banHit) {
            if (banHit.ny >= 0.55) {
              h.x = Math.max(-arenaClamp, Math.min(arenaClamp, banHit.x));
              h.z = Math.max(-arenaClamp, Math.min(arenaClamp, banHit.z));
              h.y = Math.max(0.12, banHit.y - 0.04);
              h.vy = 0;
              h.vx = 0;
              h.vz = 0;
              h.airborne = false;
            } else {
              const vn = h.vx * banHit.nx + (h.vy ?? 0) * banHit.ny + h.vz * banHit.nz;
              if (vn < 0) {
                h.vx = (h.vx - 2 * vn * banHit.nx) * 0.35;
                h.vy = ((h.vy ?? 0) - 2 * vn * banHit.ny) * 0.35;
                h.vz = (h.vz - 2 * vn * banHit.nz) * 0.35;
              }
              h.x = Math.max(-arenaClamp, Math.min(arenaClamp, banHit.x + banHit.nx * 0.05));
              h.y = banHit.y + banHit.ny * 0.05;
              h.z = Math.max(-arenaClamp, Math.min(arenaClamp, banHit.z + banHit.nz * 0.05));
              this.callbacks.onFx(createComicEffect('sparks', h.x, h.y, h.z, 1.0));
            }
          } else {
            h.x = nextX;
            h.z = nextZ;
            h.y = nextY;
            const landY = groundHeightAt(h.x, h.z, h.y + 0.5) + 0.12;
            if (h.y <= landY) {
              h.y = landY;
              h.vy = 0;
              h.vx = 0;
              h.vz = 0;
              h.airborne = false;
            }
          }
        }
        let triggered = false;
        for (const p of Object.values(this.snapshot.players)) {
          if (!p.connected) continue;
          if (p.id === h.ownerId && h.timer > 24.4) continue;
          if ((p.ragdollImmunityTimer ?? 0) > 0) continue;
          if ((p.ultimateChannelTimer ?? 0) > 0 && p.skinId === 'char_6') continue;
          const hitDist = h.airborne
            ? Math.hypot(p.x - h.x, (p.y + 0.9) - h.y, p.z - h.z) <= 1.75
            : Math.hypot(p.x - h.x, p.z - h.z) <= 1.45 && Math.abs(p.y - h.y) < 1.5;
          if (
            hitDist &&
            isPathClear(h.x, h.y + 0.25, h.z, p.x, p.y + 0.9, p.z, 0.08, this.collisionWorld, {
              includeSafe: false,
            })
          ) {
            const owner = this.snapshot.players[h.ownerId] ?? null;
            if ((p.flexGuardTimer ?? 0) > 0) {
              this.callbacks.onFx(
                createComicEffect('text', p.x, p.y + 1.9, p.z, 1.8, 'BLOCKED!', '#f472b6'),
              );
              this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.4, p.z, 1.5));
              triggered = true;
            } else if (p.shieldTimer > 0) {
              p.shieldTimer = 0;
              this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.4, p.z, 1.5));
              triggered = true;
            } else {
              // Banana slip preserves entry velocity + ~10u slide + 1s flop
              const curSpeed = Math.hypot(p.vx, p.vz);
              const dirX = curSpeed > 0.8 ? p.vx / curSpeed : h.airborne && Math.hypot(h.vx, h.vz) > 0.2 ? h.vx / Math.hypot(h.vx, h.vz) : -Math.sin(p.yaw);
              const dirZ = curSpeed > 0.8 ? p.vz / curSpeed : h.airborne && Math.hypot(h.vx, h.vz) > 0.2 ? h.vz / Math.hypot(h.vx, h.vz) : -Math.cos(p.yaw);
              const hadLoot = Boolean(p.carryingLoot);
              const slipSpeed = Math.max(curSpeed, 18.0);
              const launched = triggerPlayerRagdoll(
                p,
                dirX,
                dirZ,
                slipSpeed,
                1.6,
                'banana',
                this.snapshot,
                this.collisionWorld,
              );

              if (launched && owner && owner.id !== p.id) {
                owner.itemHitsCount += 1;
                advanceCharacterObjective(owner, 'itemHit', this.snapshot, false);
                if (hadLoot && !p.carryingLoot) {
                  advanceCharacterObjective(owner, 'lootKnockedOut', this.snapshot, false);
                }
              }

              const ownerName = owner ? owner.name : 'Someone';
              pushPlayerNotification(
                this.snapshot,
                p.id,
                'victim',
                `You slipped on ${ownerName}'s banana!`,
                'banana_peel',
                3.2,
              );
              this.callbacks.onFx(createComicEffect('pow', p.x, p.y + 1.5, p.z, 1.7));
            }
            triggered = true;
            break;
          }
        }
        if (triggered || h.timer <= 0) {
          this.snapshot.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'glue_bottle') {
        if (h.airborne) {
          h.vy = (h.vy ?? 0) - 22 * cDt;
          const arenaClamp = ARENA_HALF_SIZE - 1;
          const nextX = Math.max(-arenaClamp, Math.min(arenaClamp, h.x + h.vx * cDt));
          const nextZ = Math.max(-arenaClamp, Math.min(arenaClamp, h.z + h.vz * cDt));
          const nextY = h.y + (h.vy ?? 0) * cDt;
          const glueHit = sphereSweepWorld(
            h.x,
            h.y,
            h.z,
            nextX,
            nextY,
            nextZ,
            0.18,
            { includeSafe: true, includeGround: true, includeArenaBounds: true },
            this.collisionWorld,
          );
          if (glueHit) {
            if (glueHit.ny >= 0.5) {
              h.x = Math.max(-arenaClamp, Math.min(arenaClamp, glueHit.x));
              h.z = Math.max(-arenaClamp, Math.min(arenaClamp, glueHit.z));
              h.y = Math.max(0.1, glueHit.y - 0.08);
            } else {
              // Bursts on wall/building/catwalk underside -> drop puddle to open floor in front of wall
              this.callbacks.onFx(createComicEffect('sparks', glueHit.x, glueHit.y, glueHit.z, 1.7));
              const dropX = Math.max(-arenaClamp, Math.min(arenaClamp, glueHit.x + glueHit.nx * 0.35));
              const dropZ = Math.max(-arenaClamp, Math.min(arenaClamp, glueHit.z + glueHit.nz * 0.35));
              h.x = dropX;
              h.z = dropZ;
              h.y = groundHeightAt(dropX, dropZ, glueHit.y) + 0.1;
            }
            h.vy = 0;
            h.vx = 0;
            h.vz = 0;
            h.airborne = false;
            h.kind = 'glue_puddle';
            h.timer = 6.0;
            h.radius = 5.0;
            this.callbacks.onFx(
              createComicEffect('text', h.x, h.y + 1.5, h.z, 2.2, 'GLUE!', '#84cc16'),
            );
            this.callbacks.onFx(createComicEffect('sparks', h.x, h.y + 0.4, h.z, 2.0));
          } else {
            h.x = nextX;
            h.z = nextZ;
            h.y = nextY;
            const landY = groundHeightAt(h.x, h.z, h.y + 0.5) + 0.1;
            if (h.y <= landY) {
              h.y = landY;
              h.vy = 0;
              h.vx = 0;
              h.vz = 0;
              h.airborne = false;
              h.kind = 'glue_puddle';
              h.timer = 6.0;
              h.radius = 5.0; // 10 units diameter puddle!
              this.callbacks.onFx(
                createComicEffect('text', h.x, h.y + 1.5, h.z, 2.2, 'GLUE!', '#84cc16'),
              );
              this.callbacks.onFx(createComicEffect('sparks', h.x, h.y + 0.4, h.z, 2.0));
            }
          }
        }
        if (h.timer <= 0) {
          this.snapshot.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'glue_puddle') {
        const puddleRadius = h.radius ?? 5.0;
        const owner = this.snapshot.players[h.ownerId] ?? null;
        for (const p of Object.values(this.snapshot.players)) {
          if (!p.connected || p.id === h.ownerId) continue;
          if ((p.ragdollImmunityTimer ?? 0) > 0) continue;
          if ((p.flexGuardTimer ?? 0) > 0) continue;
          const dist = Math.hypot(p.x - h.x, p.z - h.z);
          if (dist <= puddleRadius && Math.abs(p.y - h.y) < 1.6) {
            if (p.shieldTimer > 0) {
              p.shieldTimer = 0;
              this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.2, p.z, 1.4));
            } else {
              const wasSlowed = p.slowTimer > 0;
              p.slowTimer = Math.max(p.slowTimer, 1.5);
              if (!wasSlowed && owner) {
                owner.itemHitsCount += 1;
                advanceCharacterObjective(owner, 'itemHit', this.snapshot, false);
                pushPlayerNotification(
                  this.snapshot,
                  p.id,
                  'victim',
                  `You stepped in ${owner.name}'s glue puddle!`,
                  'glue_gun',
                  2.5,
                );
              }
            }
          }
        }
        if (h.timer <= 0) {
          this.snapshot.hazards.splice(i, 1);
        }
        continue;
      }

      if (h.kind === 'dynamite') {
        if (h.timer <= 0) {
          this.callbacks.onFx(
            createComicEffect('text', h.x, h.y + 2.1, h.z, 2.4, 'BOOM!', '#ef4444'),
          );
          this.callbacks.onFx(createComicEffect('sparks', h.x, h.y + 1.4, h.z, 2.4));
          const owner = this.snapshot.players[h.ownerId] ?? null;
          if (owner) {
            for (const safe of Object.values(this.snapshot.safes)) {
              if (safe.ownerId === owner.id || safe.isOpen || safe.shieldTimer > 0) continue;
              const d = Math.hypot(safe.x - h.x, safe.z - h.z);
              const surfD = getSafeSurfaceDistance(h.x, h.z, safe);
              if (
                (d <= 4.8 || surfD <= 3.2) &&
                Math.abs(safe.y - h.y) <= 2.8 &&
                (h.targetSafeOwnerId === safe.ownerId ||
                  isPathClear(h.x, h.y + 0.45, h.z, safe.x, safe.y + 1.0, safe.z, 0.08, this.collisionWorld, {
                    ignoreSafeOwnerId: safe.ownerId,
                    includeSafe: false,
                  }))
              ) {
                if (!safe.enclosureBroken) {
                  this.damageSafeEnclosure(safe, SAFE_ENCLOSURE_CONFIG.dynamiteDamage, h.x, h.z);
                } else {
                  const res = applyDamageToSafe(
                    safe,
                    owner,
                    SAFE_VAULT_CONFIG.dynamiteSafeDamage,
                    this.snapshot,
                    false,
                  );
                  if (res.triggeredLockStage) {
                    this.triggerSafeLockShockwave(safe);
                  }
                }
              }
            }
          }
          for (const p of Object.values(this.snapshot.players)) {
            if (!p.connected) continue;
            const dx = p.x - h.x;
            const dz = p.z - h.z;
            const d = Math.hypot(dx, dz);
            if (
              d <= 5.5 &&
              Math.abs(p.y - h.y) <= 3.2 &&
              isPathClear(h.x, h.y + 0.45, h.z, p.x, p.y + 1.0, p.z, 0.08, this.collisionWorld, {
                includeSafe: false,
              })
            ) {
              const nx = d > 0.05 ? dx / d : 1;
              const nz = d > 0.05 ? dz / d : 0;
              if (p.shieldTimer > 0) {
                p.shieldTimer = 0;
                this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.4, p.z, 1.8));
              } else if ((p.flexGuardTimer ?? 0) > 0) {
                this.callbacks.onFx(createComicEffect('text', p.x, p.y + 1.9, p.z, 1.8, 'BLOCKED!', '#f472b6'));
              } else {
                p.sliding = false;
                p.slideTimer = 0;
                p.ragdollTimer = RAGDOLL_CONFIG.maxRagdollDuration;
                p.ragdollReason = 'punch';
                p.slipElapsed = 0;
                p.vx = nx * 14.0;
                p.vz = nz * 14.0;
                p.ragdollVx = p.vx;
                p.ragdollVy = 6.2;
                p.ragdollVz = p.vz;
                p.vy = Math.max(p.vy, 6.2);
                p.grounded = false;
                p.hitFlashTimer = 0.2;
                dropCarriedLootWithPhysics(p, nx, nz, this.snapshot, 4.4, this.collisionWorld);
                this.callbacks.onFx(createComicEffect('bam', p.x, p.y + 1.5, p.z, 2.2));
                pushPlayerNotification(
                  this.snapshot,
                  p.id,
                  'victim',
                  'Dynamite blast blasted you off your feet!',
                  'dynamite',
                  3.0,
                );
              }
            }
          }
          this.snapshot.hazards.splice(i, 1);
        }
      }
    }

    // Update Homing Pickles (char_4 ultimate)
    if (this.snapshot.homingPickles && this.snapshot.homingPickles.length > 0) {
      for (let i = this.snapshot.homingPickles.length - 1; i >= 0; i--) {
        const hp = this.snapshot.homingPickles[i];
        hp.timer -= cDt;
        if (hp.timer <= 0) {
          this.snapshot.homingPickles.splice(i, 1);
          continue;
        }

        // Steer towards target rival
        let target = hp.targetId ? this.snapshot.players[hp.targetId] : null;
        if (!target || !target.connected || target.spawnProtectionTimer > 0) {
          let closestDist = 999;
          for (const o of Object.values(this.snapshot.players)) {
            if (o.id !== hp.ownerId && o.connected && o.spawnProtectionTimer <= 0) {
              const d = Math.hypot(o.x - hp.x, o.z - hp.z);
              if (d < closestDist) {
                closestDist = d;
                target = o;
              }
            }
          }
          if (target) hp.targetId = target.id;
        }

        if (target) {
          const tX = target.x;
          const tY = target.y + 0.9;
          const tZ = target.z;
          const dx = tX - hp.x;
          const dy = tY - hp.y;
          const dz = tZ - hp.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist > 0.05) {
            let dirX = dx / dist;
            let dirY = dy / dist;
            let dirZ = dz / dist;
            const probeDist = Math.min(3.5, dist);
            const aheadHit = sphereSweepWorld(
              hp.x,
              hp.y,
              hp.z,
              hp.x + dirX * probeDist,
              hp.y + dirY * probeDist,
              hp.z + dirZ * probeDist,
              0.22,
              { includeSafe: true, includeGround: false, includeArenaBounds: true },
              this.collisionWorld,
            );
            if (aheadHit) {
              const cos35 = 0.819;
              const sin35 = 0.574;
              const lx = dirX * cos35 - dirZ * sin35;
              const lz = dirX * sin35 + dirZ * cos35;
              const rx = dirX * cos35 + dirZ * sin35;
              const rz = -dirX * sin35 + dirZ * cos35;
              const lBlocked = sphereSweepWorld(
                hp.x,
                hp.y,
                hp.z,
                hp.x + lx * probeDist,
                hp.y + 0.25,
                hp.z + lz * probeDist,
                0.22,
                { includeSafe: true, includeGround: false, includeArenaBounds: true },
                this.collisionWorld,
              );
              const rBlocked = sphereSweepWorld(
                hp.x,
                hp.y,
                hp.z,
                hp.x + rx * probeDist,
                hp.y + 0.25,
                hp.z + rz * probeDist,
                0.22,
                { includeSafe: true, includeGround: false, includeArenaBounds: true },
                this.collisionWorld,
              );
              if (!lBlocked) {
                dirX = lx;
                dirZ = lz;
              } else if (!rBlocked) {
                dirX = rx;
                dirZ = rz;
              }
            }
            const desiredVx = dirX * 18.5;
            const desiredVy = dirY * 18.5;
            const desiredVz = dirZ * 18.5;
            const steer = Math.min(1, 9.0 * cDt);
            hp.vx += (desiredVx - hp.vx) * steer;
            hp.vy += (desiredVy - hp.vy) * steer;
            hp.vz += (desiredVz - hp.vz) * steer;
          }

          if (
            dist <= 1.45 &&
            isPathClear(hp.x, hp.y, hp.z, tX, tY, tZ, 0.08, this.collisionWorld, {
              includeSafe: false,
            })
          ) {
            // Hit target!
            if ((target.flexGuardTimer ?? 0) > 0) {
              this.callbacks.onFx(createComicEffect('text', target.x, target.y + 1.9, target.z, 1.8, 'BLOCKED!', '#f472b6'));
              this.callbacks.onFx(createComicEffect('sparks', target.x, target.y + 1.3, target.z, 1.6));
            } else if (target.shieldTimer > 0) {
              target.shieldTimer = 0;
              this.callbacks.onFx(createComicEffect('sparks', target.x, target.y + 1.3, target.z, 1.6));
            } else {
              // Guaranteed knock down (ragdoll) for 2 seconds
              target.sliding = false;
              target.slideTimer = 0;
              target.ragdollTimer = 2.0;
              target.ragdollReason = 'ultimate';
              target.slipElapsed = 0;
              target.hitFlashTimer = 0.22;
              target.vx = (dx / (dist || 1)) * 12.0;
              target.vz = (dz / (dist || 1)) * 12.0;
              target.ragdollVx = target.vx;
              target.ragdollVy = 4.8;
              target.ragdollVz = target.vz;
              target.vy = 4.8;
              target.grounded = false;
              dropCarriedLootWithPhysics(
                target,
                target.vx / 12,
                target.vz / 12,
                this.snapshot,
                4.4,
                this.collisionWorld,
              );
              this.callbacks.onFx(createComicEffect('bam', target.x, target.y + 1.4, target.z, 2.2));
              this.callbacks.onFx(createComicEffect('text', target.x, target.y + 2.1, target.z, 2.0, 'KNOCKED DOWN!', '#22c55e'));
              pushPlayerNotification(
                this.snapshot,
                target.id,
                'victim',
                `Homing Pickle knocked you down for 2s!`,
                undefined,
                3.0,
              );
            }
            this.snapshot.homingPickles.splice(i, 1);
            continue;
          }
        }

        // Integrate position & collide against all solid walls, buildings, roofs, catwalks & ground
        const nextX = hp.x + hp.vx * cDt;
        const nextY = hp.y + hp.vy * cDt;
        const nextZ = hp.z + hp.vz * cDt;
        const wallHit = sphereSweepWorld(
          hp.x,
          hp.y,
          hp.z,
          nextX,
          nextY,
          nextZ,
          0.22,
          { includeSafe: true, includeGround: true, includeArenaBounds: true },
          this.collisionWorld,
        );
        if (wallHit) {
          this.callbacks.onFx(createComicEffect('sparks', wallHit.x, wallHit.y, wallHit.z, 1.4));
          this.snapshot.homingPickles.splice(i, 1);
          continue;
        }
        hp.x = nextX;
        hp.y = nextY;
        hp.z = nextZ;
      }
    }

    // 5b. 15m Clutch Proximity Beacon around Safes when a loot carrier closes in
    for (const [key, rem] of this.clutchAlertCooldowns.entries()) {
      if (rem <= cDt) this.clutchAlertCooldowns.delete(key);
      else this.clutchAlertCooldowns.set(key, rem - cDt);
    }
    for (const safe of Object.values(this.snapshot.safes)) {
      let activeCarrier: PlayerState | null = null;
      for (const p of Object.values(this.snapshot.players)) {
        if (!p.connected || !p.carryingLoot) continue;
        if (p.id !== safe.ownerId) continue;
        const d = Math.hypot(p.x - safe.x, p.z - safe.z);
        if (d <= CLUTCH_PROXIMITY_RADIUS) {
          activeCarrier = p;
          break;
        }
      }
      safe.clutchProximityActive = Boolean(activeCarrier);
      if (activeCarrier && !this.clutchAlertCooldowns.has(safe.ownerId)) {
        this.clutchAlertCooldowns.set(safe.ownerId, 8.0);
        this.snapshot.alerts.push({
          id: `clutch_${safe.ownerId}_${Date.now()}`,
          kind: 'clutch_beacon',
          text: `${activeCarrier.name.toUpperCase()} 15M FROM SAFE!`,
          safeOwnerId: safe.ownerId,
          thiefId: activeCarrier.id,
          thiefName: activeCarrier.name,
          ttl: 3.0,
          createdAt: Date.now(),
        });
      }
    }

    // 6. Alerts & notifications TTL
    for (let i = this.snapshot.alerts.length - 1; i >= 0; i--) {
      this.snapshot.alerts[i].ttl -= cDt;
      if (this.snapshot.alerts[i].ttl <= 0) {
        this.snapshot.alerts.splice(i, 1);
      }
    }
    if (this.snapshot.notifications) {
      for (let i = this.snapshot.notifications.length - 1; i >= 0; i--) {
        this.snapshot.notifications[i].ttl -= cDt;
        if (this.snapshot.notifications[i].ttl <= 0) {
          this.snapshot.notifications.splice(i, 1);
        }
      }
    }

    // 7. Victory or timeout check (disabled in endless Training Mode)
    if (!this.snapshot.trainingMode) {
      const summary = checkVictoryOrTimeout(this.snapshot);
      if (summary) {
        this.ended = true;
        this.snapshot.matchPhase = 'ended';
        this.callbacks.onMatchEnd(summary);
      }
    }
  }

  public handleDiscardItem(playerId: string): void {
    if (this.ended) return;
    const p = this.snapshot.players[playerId];
    if (!p || !p.connected) return;
    p.heldItem = null;
    p.heldItemCharges = 0;
  }

  public handleActivateUltimate(playerId: string): boolean {
    if (this.ended || this.snapshot.matchPhase !== 'playing') return false;
    const p = this.snapshot.players[playerId];
    if (!p || !p.connected) return false;
    if (!p.objective.unlocked || p.lockpickActive) return false;
    if (this.snapshot.timeRemaining <= ULTIMATE_CONFIG.lockLastSeconds) return false;
    if (
      p.ragdollTimer > 0 ||
      p.slipTimer > 0 ||
      (p.ragdollGetUpTimer ?? 0) > 0 ||
      (p.abductedTimer ?? 0) > 0 ||
      (p.dazedTimer ?? 0) > 0 ||
      (p.duckStateTimer ?? 0) > 0 ||
      (p.ultimateWindupTimer ?? 0) > 0 ||
      (p.ultimateChannelTimer ?? 0) > 0
    ) {
      return false;
    }

    const spec = OBJECTIVE_CONFIG.characters[p.skinId];
    const meta = ULTIMATE_META[p.skinId];

    // Reset character objective to 0 immediately on use & start 0.6s windup + ground telegraph
    resetCharacterObjective(p);
    p.ultimateWindupTimer = ULTIMATE_CONFIG.windupSec;
    p.animAction = 'item_slam';
    p.animActionTimer = ULTIMATE_CONFIG.windupSec;

    if (!this.snapshot.activeTelegraphs) this.snapshot.activeTelegraphs = [];
    this.snapshot.activeTelegraphs.push({
      id: `tel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ownerId: p.id,
      skinId: p.skinId,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      radius: spec.ultRadius,
      coneHalfAngleRad: spec.ultConeHalfAngleRad,
      timer: ULTIMATE_CONFIG.windupSec,
      maxTimer: ULTIMATE_CONFIG.windupSec,
    });

    // Show 2s UI banner "[Name] used [ULTIMATE NAME]!" in activator's identity color
    if (!this.snapshot.ultimateBanners) this.snapshot.ultimateBanners = [];
    this.snapshot.ultimateBanners.push({
      id: `ub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      playerId: p.id,
      playerName: p.name,
      playerColor: getPlayerIdentityColor(p.slotIndex),
      ultName: meta.name,
      timer: ULTIMATE_CONFIG.bannerSec,
    });

    return true;
  }

  private executeInstantUltimate(playerId: string): void {
    const p = this.snapshot.players[playerId];
    if (!p || !p.connected) return;
    const meta = ULTIMATE_META[p.skinId];
    const fwdX = -Math.sin(p.yaw);
    const fwdZ = -Math.cos(p.yaw);
    if (!this.snapshot.activeUltEffects) this.snapshot.activeUltEffects = [];

    this.callbacks.onFx(
      createComicEffect('text', p.x, p.y + 2.5, p.z, 2.3, meta.name, getPlayerIdentityColor(p.slotIndex)),
    );

    switch (p.skinId) {
      case 'char_1': {
        // NOODLE WHIRLWIND: radius 12 arms spin out pulling rivals inward & tying them up for 2s
        p.ultimateChannelTimer = 2.0;
        p.ultimateActiveId = meta.id;
        p.ultimateActiveTimer = 2.0;
        this.snapshot.activeUltEffects.push({
          id: `ufx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'whirlwind',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          radius: 12,
          timer: 2.0,
          maxTimer: 2.0,
        });
        for (const o of Object.values(this.snapshot.players)) {
          if (o.id === p.id || !o.connected || o.spawnProtectionTimer > 0) continue;
          if ((o.ultimateChannelTimer ?? 0) > 0 && o.skinId === 'char_6') continue;
          if (
            Math.hypot(o.x - p.x, o.z - p.z) <= 12 &&
            Math.abs(o.y - p.y) <= 4.5 &&
            isPathClear(p.x, p.y + 1.1, p.z, o.x, o.y + 1.0, o.z, 0.08, this.collisionWorld, {
              includeSafe: false,
            })
          ) {
            if (o.shieldTimer > 0) {
              o.shieldTimer = 0;
              this.callbacks.onFx(createComicEffect('sparks', o.x, o.y + 1.5, o.z, 1.8));
            } else {
              o.tangledById = p.id;
              o.tangledTimer = 2.0;
              this.callbacks.onFx(
                createComicEffect('text', o.x, o.y + 2.0, o.z, 1.8, 'TIED UP!', '#f97316'),
              );
            }
          }
        }
        break;
      }

      case 'char_2': {
        // CLONE BURST: 5 clones run outward w/ copied name/color + invisible & +20% speed for 5s
        p.invisibleTimer = 5.0;
        p.ultimateActiveId = meta.id;
        p.ultimateActiveTimer = 5.0;
        for (let k = 0; k < 5; k++) {
          const angle = (k / 5) * Math.PI * 2 + p.yaw;
          const vx = Math.cos(angle) * 14.5;
          const vz = Math.sin(angle) * 14.5;
          const rawX = p.x + Math.cos(angle) * 0.9;
          const rawZ = p.z + Math.sin(angle) * 0.9;
          const cHit = sphereSweepWorld(
            p.x,
            p.y + 0.9,
            p.z,
            rawX,
            p.y + 0.9,
            rawZ,
            0.35,
            { includeSafe: true, includeGround: false, includeArenaBounds: true },
            this.collisionWorld,
          );
          this.snapshot.hazards.push({
            id: `clone_${Date.now()}_${k}_${Math.random().toString(36).slice(2, 5)}`,
            kind: 'clone',
            ownerId: p.id,
            skinId: p.skinId,
            cloneName: p.name,
            cloneSlotIndex: p.slotIndex,
            x: cHit ? cHit.x + cHit.nx * 0.05 : rawX,
            y: p.y,
            z: cHit ? cHit.z + cHit.nz * 0.05 : rawZ,
            vx,
            vz,
            timer: 5.0,
          });
        }
        this.callbacks.onFx(createComicEffect('smoke', p.x, p.y + 1.3, p.z, 2.2));
        break;
      }

      case 'char_3': {
        // CAN-NONBALL: knight slams grounded shockwave radius 10, launches rivals, drops loot, 1s daze (no jump)
        this.snapshot.activeUltEffects.push({
          id: `ufx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'can_nonball',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          radius: 10,
          timer: 0.75,
          maxTimer: 0.75,
        });
        for (const o of Object.values(this.snapshot.players)) {
          if (o.id === p.id || !o.connected || o.spawnProtectionTimer > 0) continue;
          const dx = o.x - p.x;
          const dz = o.z - p.z;
          const d = Math.hypot(dx, dz);
          if (
            d <= 10 &&
            Math.abs(o.y - p.y) <= 4.0 &&
            isPathClear(p.x, p.y + 0.9, p.z, o.x, o.y + 0.9, o.z, 0.08, this.collisionWorld, {
              includeSafe: false,
            })
          ) {
            const nx = d > 0.05 ? dx / d : 1;
            const nz = d > 0.05 ? dz / d : 0;
            const res = applyHitToPlayer(
              o,
              p,
              nx,
              nz,
              RAGDOLL_CONFIG.ultLaunchSpeed,
              this.snapshot,
              true,
              true,
              false,
              this.collisionWorld,
            );
            if (!res.blocked) {
              o.dazedTimer = 1.0;
            }
            this.callbacks.onFx(
              createComicEffect(res.blocked ? 'sparks' : 'bam', o.x, o.y + 1.5, o.z, 2.1),
            );
          }
        }
        break;
      }

      case 'char_4': {
        // HOMING PICKLES: 3 pickles seek rivals and knock them down for 2 seconds
        if (!this.snapshot.homingPickles) this.snapshot.homingPickles = [];
        const rivals = Object.values(this.snapshot.players).filter(
          (o) => o.id !== p.id && o.connected && o.spawnProtectionTimer <= 0,
        );
        const spreadAngles = [-0.35, 0, 0.35];
        for (let k = 0; k < 3; k++) {
          const angle = p.yaw + spreadAngles[k];
          const sx = -Math.sin(angle);
          const sz = -Math.cos(angle);
          const target = rivals.length > 0 ? rivals[k % rivals.length] : null;
          const rawPx = p.x + sx * 1.2;
          const rawPz = p.z + sz * 1.2;
          const pSweep = sphereSweepWorld(
            p.x,
            p.y + 1.2,
            p.z,
            rawPx,
            p.y + 1.2,
            rawPz,
            0.22,
            { includeSafe: true, includeGround: false, includeArenaBounds: true },
            this.collisionWorld,
          );
          this.snapshot.homingPickles.push({
            id: `pickle_${Date.now()}_${k}_${Math.random().toString(36).slice(2, 5)}`,
            ownerId: p.id,
            x: pSweep ? pSweep.x + pSweep.nx * 0.05 : rawPx,
            y: p.y + 1.2,
            z: pSweep ? pSweep.z + pSweep.nz * 0.05 : rawPz,
            vx: sx * 14,
            vy: 2.2,
            vz: sz * 14,
            targetId: target?.id ?? null,
            timer: 5.5,
          });
        }
        this.callbacks.onFx(createComicEffect('text', p.x, p.y + 2.2, p.z, 2.2, 'PICKLES AWAY!', '#22c55e'));
        this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.2, p.z, 2.0));
        break;
      }

      case 'char_5': {
        // DUCK RAY: 14u forward 45° cone -> helpless hopping duck for 3s & drops loot
        this.snapshot.activeUltEffects.push({
          id: `ufx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'duck_ray',
          ownerId: p.id,
          x: p.x,
          y: p.y + 1.0,
          z: p.z,
          yaw: p.yaw,
          radius: 14,
          timer: 0.85,
          maxTimer: 0.85,
        });
        for (const o of Object.values(this.snapshot.players)) {
          if (o.id === p.id || !o.connected || o.spawnProtectionTimer > 0) continue;
          if ((o.ultimateChannelTimer ?? 0) > 0 && o.skinId === 'char_6') continue;
          if (Math.abs(o.y - p.y) > 4.2) continue;
          if (
            !checkConeLineOfSight(
              p.x,
              p.y + 1.25,
              p.z,
              fwdX,
              fwdZ,
              o.x,
              o.y + 1.0,
              o.z,
              14,
              (22.5 * Math.PI) / 180,
              this.collisionWorld,
              0.08,
            )
          ) {
            continue;
          }
          const dx = o.x - p.x;
          const dz = o.z - p.z;

          if (o.shieldTimer > 0) {
            o.shieldTimer = 0;
            this.callbacks.onFx(createComicEffect('sparks', o.x, o.y + 1.4, o.z, 1.8));
          } else {
            o.duckStateTimer = ABILITY_CONFIG.duckRayDurationSec;
            o.duckNextHopTimer = 0.25;
            o.duckStumbleTimer = 0;
            dropCarriedLootWithPhysics(o, dx, dz, this.snapshot, 4.2, this.collisionWorld);
            this.callbacks.onFx(
              createComicEffect('text', o.x, o.y + 1.8, o.z, 1.9, 'QUACK!', '#facc15'),
            );
          }
        }
        break;
      }

      case 'char_6': {
        // MEGA FLEX: 2s flex w/ full knockback immunity, then radius 16 blast + 1.5s stun
        p.ultimateChannelTimer = 2.0;
        p.ultimateActiveId = meta.id;
        p.ultimateActiveTimer = 2.0;
        if (!this.snapshot.activeTelegraphs) this.snapshot.activeTelegraphs = [];
        this.snapshot.activeTelegraphs.push({
          id: `tel_flex_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          ownerId: p.id,
          skinId: p.skinId,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          radius: 16,
          timer: 2.0,
          maxTimer: 2.0,
        });
        break;
      }

      case 'char_7': {
        // ABDUCTION: lifts up to 3 nearest rivals within 25u with LoS & clear overhead sky -> far scatter
        const candidates = Object.values(this.snapshot.players)
          .filter(
            (o) =>
              o.id !== p.id &&
              o.connected &&
              o.spawnProtectionTimer <= 0 &&
              Math.hypot(o.x - p.x, o.z - p.z) <= 25 &&
              isPathClear(p.x, p.y + 1.4, p.z, o.x, o.y + 1.2, o.z, 0.08, this.collisionWorld, {
                includeSafe: false,
              }) &&
              isPathClear(o.x, o.y + 1.2, o.z, o.x, o.y + 6.5, o.z, 0.25, this.collisionWorld, {
                includeSafe: false,
              }),
          )
          .sort((a, b) => {
            if (Boolean(a.carryingLoot) !== Boolean(b.carryingLoot)) {
              return a.carryingLoot ? -1 : 1;
            }
            return Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z);
          })
          .slice(0, 3);

        this.snapshot.activeUltEffects.push({
          id: `ufx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'abduction',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          radius: 25,
          timer: 2.0,
          maxTimer: 2.0,
        });

        for (const target of candidates) {
          if (target.shieldTimer > 0) {
            target.shieldTimer = 0;
            this.callbacks.onFx(createComicEffect('sparks', target.x, target.y + 1.5, target.z, 1.8));
            continue;
          }
          if ((target.ultimateChannelTimer ?? 0) > 0 && target.skinId === 'char_6') continue;

          // Drop carried loot at lift origin so loot stays near the action
          dropCarriedLootWithPhysics(
            target,
            -Math.sin(target.yaw),
            -Math.cos(target.yaw),
            this.snapshot,
            3.6,
            this.collisionWorld,
          );

          let dropX = 0;
          let dropZ = 0;
          for (let tries = 0; tries < 25; tries++) {
            const angle = Math.random() * Math.PI * 2;
            const dist = 10 + Math.random() * 26;
            const cx = Math.cos(angle) * dist;
            const cz = Math.sin(angle) * dist;
            const farEnough = Math.hypot(cx - target.x, cz - target.z) >= 16;
            const safeTooClose = Object.values(this.snapshot.safes).some(
              (s) => Math.hypot(s.x - cx, s.z - cz) < 13,
            );
            if (farEnough && !safeTooClose) {
              const valid = validateSpawnPosition(cx, 0, cz, this.collisionWorld);
              dropX = valid.x;
              dropZ = valid.z;
              break;
            }
          }
          target.abductedById = p.id;
          target.abductedTimer = 2.0;
          target.abductDropX = dropX;
          target.abductDropZ = dropZ;
          this.callbacks.onFx(
            createComicEffect('text', target.x, target.y + 2.2, target.z, 2.0, 'BEAMED!', '#84cc16'),
          );
        }
        break;
      }

      case 'char_8': {
        // CONE RAIN: 16 traffic cones across radius 12 over 2s, vanishing after 3s
        if (!this.snapshot.coneObstacles) this.snapshot.coneObstacles = [];
        for (let c = 0; c < 16; c++) {
          const angle = (c / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
          const dist = 1.8 + Math.random() * 10.2;
          const cx = Math.max(-(ARENA_HALF_SIZE - 2), Math.min(ARENA_HALF_SIZE - 2, p.x + Math.cos(angle) * dist));
          const cz = Math.max(-(ARENA_HALF_SIZE - 2), Math.min(ARENA_HALF_SIZE - 2, p.z + Math.sin(angle) * dist));
          this.snapshot.coneObstacles.push({
            id: `cone_${Date.now()}_${c}_${Math.random().toString(36).slice(2, 4)}`,
            ownerId: p.id,
            x: cx,
            y: 15 + Math.random() * 4,
            z: cz,
            vy: -13,
            landed: false,
            timer: ABILITY_CONFIG.coneRainDurationSec,
            radius: 0.85,
            spawnDelay: (c / 16) * 2.0,
          });
        }
        break;
      }
    }
  }

  private fireMegaFlexBlast(p: PlayerState): void {
    if (!this.snapshot.activeUltEffects) this.snapshot.activeUltEffects = [];
    this.snapshot.activeUltEffects.push({
      id: `ufx_flex_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      kind: 'mega_flex',
      ownerId: p.id,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      radius: 16,
      timer: 0.85,
      maxTimer: 0.85,
    });
    this.callbacks.onFx(
      createComicEffect('text', p.x, p.y + 2.5, p.z, 2.4, 'FLEX BLAST!', '#f472b6'),
    );

    for (const o of Object.values(this.snapshot.players)) {
      if (o.id === p.id || !o.connected || o.spawnProtectionTimer > 0) continue;
      const dx = o.x - p.x;
      const dz = o.z - p.z;
      const d = Math.hypot(dx, dz);
      if (
        d <= 16 &&
        Math.abs(o.y - p.y) <= 4.5 &&
        isPathClear(p.x, p.y + 1.0, p.z, o.x, o.y + 1.0, o.z, 0.08, this.collisionWorld, {
          includeSafe: false,
        })
      ) {
        const nx = d > 0.05 ? dx / d : 1;
        const nz = d > 0.05 ? dz / d : 0;
        const res = applyHitToPlayer(
          o,
          p,
          nx,
          nz,
          RAGDOLL_CONFIG.ultLaunchSpeed,
          this.snapshot,
          true,
          true,
          false,
          this.collisionWorld,
        );
        if (!res.blocked) {
          o.dazedTimer = 1.5;
        }
        this.callbacks.onFx(
          createComicEffect(res.blocked ? 'sparks' : 'bam', o.x, o.y + 1.6, o.z, 2.3),
        );
      }
    }
  }

  public handlePunchOrGrab(
    playerId: string,
    yaw: number,
    pitch: number,
    autoAim: boolean,
  ): void {
    if (this.ended || this.snapshot.matchPhase !== 'playing') return;
    const p = this.snapshot.players[playerId];
    if (!p || !p.connected || p.lockpickActive) return;
    if (
      (p.pickleRollTimer ?? 0) > 0 ||
      p.ragdollTimer > 0 ||
      p.slipTimer > 0 ||
      (p.ragdollGetUpTimer ?? 0) > 0 ||
      (p.abductedTimer ?? 0) > 0 ||
      (p.dazedTimer ?? 0) > 0 ||
      (p.duckStateTimer ?? 0) > 0 ||
      (p.ultimateWindupTimer ?? 0) > 0 ||
      (p.ultimateChannelTimer ?? 0) > 0
    ) {
      return;
    }
    p.yaw = yaw;
    p.pitch = pitch;
    // Shadow Dash invisibility breaks immediately on punch or grab
    if ((p.invisibleTimer ?? 0) > 0 && p.abilityActiveId === 'shadow_dash') {
      p.invisibleTimer = 0;
    }

    // Grab check first
    const grabTarget = findGrabbableTarget(p, this.snapshot, this.collisionWorld);
    if (grabTarget) {
      if (grabTarget.kind === 'dropped') {
        const idx = this.snapshot.droppedLoot.findIndex((d) => d.id === grabTarget.id);
        if (idx >= 0) {
          const drop = this.snapshot.droppedLoot[idx];
          this.snapshot.droppedLoot.splice(idx, 1);
          p.animAction = 'grab';
          p.animActionTimer = 0.38;

          if (drop.ownerId === p.id) {
            const ownSafe = this.snapshot.safes[p.id];
            if (ownSafe) {
              ownSafe.hasTrophy = true;
              ownSafe.isOpen = false;
              ownSafe.hp = ownSafe.maxHp;
              ownSafe.resetTimer = 0;
              ownSafe.refillTimer = 0;
              ownSafe.securityLockStage = 0;
              ownSafe.securityLocksCleared = 0;
              ownSafe.securityLockBotHits = 0;
            }
            this.snapshot.alerts.push({
              id: `recov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              kind: 'trophy_recovered',
              text: 'TROPHY RECOVERED!',
              targetPlayerId: p.id,
              safeOwnerId: p.id,
              ttl: 3.0,
              createdAt: Date.now(),
            });
            this.callbacks.onFx(
              createComicEffect('text', p.x, p.y + 2.0, p.z, 1.9, 'RECOVERED!', '#22c55e'),
            );
            return;
          }

          p.carryingLoot = {
            trophyId: drop.trophyId,
            ownerId: drop.ownerId,
            ownerName: drop.ownerName,
            isIntercepted: drop.isIntercepted,
          };
          this.snapshot.alerts.push({
            id: `stolen_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            kind: 'trophy_stolen',
            text: `${p.name} STOLE YOUR TROPHY!`,
            targetPlayerId: drop.ownerId,
            safeOwnerId: drop.ownerId,
            thiefId: p.id,
            thiefName: p.name,
            ttl: 3.4,
            createdAt: Date.now(),
          });
          this.callbacks.onFx(createComicEffect('yoink', p.x, p.y + 2.0, p.z, 1.9));
          return;
        }
      } else if (grabTarget.kind === 'safe') {
        const safe = this.snapshot.safes[grabTarget.ownerId];
        if (safe && safe.isOpen && (safe.hasTrophy || safe.storedForeignTrophies.length > 0)) {
          p.animAction = 'grab';
          p.animActionTimer = 0.38;

          if (safe.hasTrophy) {
            safe.hasTrophy = false;
            safe.resetTimer = Math.min(safe.resetTimer, 6.0);
            p.carryingLoot = {
              trophyId: safe.trophyId,
              ownerId: safe.ownerId,
              ownerName: safe.ownerName,
              isIntercepted: false,
            };
            this.snapshot.alerts.push({
              id: `stolen_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              kind: 'trophy_stolen',
              text: `${p.name} STOLE YOUR TROPHY!`,
              targetPlayerId: safe.ownerId,
              safeOwnerId: safe.ownerId,
              thiefId: p.id,
              thiefName: p.name,
              ttl: 3.4,
              createdAt: Date.now(),
            });
            this.callbacks.onFx(createComicEffect('yoink', safe.x, safe.y + 2.0, safe.z, 2.0));
            return;
          }

          // Steal a stored foreign trophy out of thief's safe!
          const foreign = safe.storedForeignTrophies.pop()!;
          safe.resetTimer = Math.min(safe.resetTimer, 6.0);
          if (foreign.originalOwnerId === p.id) {
            const ownSafe = this.snapshot.safes[p.id];
            if (ownSafe) {
              ownSafe.hasTrophy = true;
              ownSafe.isOpen = false;
              ownSafe.hp = ownSafe.maxHp;
              ownSafe.halfHpWarned = false;
              ownSafe.resetTimer = 0;
              ownSafe.refillTimer = 0;
              ownSafe.securityLockStage = 0;
              ownSafe.securityLocksCleared = 0;
              ownSafe.securityLockBotHits = 0;
            }
            this.snapshot.alerts.push({
              id: `recov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              kind: 'trophy_recovered',
              text: 'TROPHY RECOVERED!',
              targetPlayerId: p.id,
              safeOwnerId: p.id,
              ttl: 3.0,
              createdAt: Date.now(),
            });
            this.callbacks.onFx(
              createComicEffect('text', p.x, p.y + 2.0, p.z, 1.9, 'RECOVERED!', '#22c55e'),
            );
            return;
          }

          p.carryingLoot = {
            trophyId: foreign.trophyId,
            ownerId: foreign.originalOwnerId,
            ownerName: foreign.originalOwnerName,
            isIntercepted: false,
          };
          this.snapshot.alerts.push({
            id: `stolen_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            kind: 'trophy_stolen',
            text: `${p.name} RE-STOLE A TROPHY!`,
            targetPlayerId: foreign.originalOwnerId,
            safeOwnerId: foreign.originalOwnerId,
            thiefId: p.id,
            thiefName: p.name,
            ttl: 3.4,
            createdAt: Date.now(),
          });
          this.callbacks.onFx(createComicEffect('yoink', safe.x, safe.y + 2.0, safe.z, 2.0));
          return;
        }
      }
    }

    // Standard Punch
    if (p.punchCooldown > 0 || p.slipTimer > 0) return;
    const punchReach = 3.6 * getPlayerReachMult(p);

    p.punchCooldown = 0.42;
    p.animAction = 'punch';
    p.animActionTimer = 0.36;

    let aimYaw = p.yaw;
    let aimPlayerId: string | null = null;
    if (autoAim) {
      const target = findAutoAimTarget(p, this.snapshot, punchReach + 1.2, 0.42, this.collisionWorld);
      if (target) {
        aimYaw = target.yaw;
        p.yaw = target.yaw;
        p.pitch = target.pitch;
        if (target.kind === 'player') {
          aimPlayerId = target.id;
        }
      }
    }

    const fwdX = -Math.sin(aimYaw);
    const fwdZ = -Math.cos(aimYaw);

    let hitAny = false;
    const candidates = Object.values(this.snapshot.players).sort((a, b) => {
      if (a.id === aimPlayerId && b.id !== aimPlayerId) return -1;
      if (b.id === aimPlayerId && a.id !== aimPlayerId) return 1;
      return Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z);
    });
    for (const other of candidates) {
      if (other.id === p.id || !other.connected) continue;
      if (other.spawnProtectionTimer > 0) continue;
      const dx = other.x - p.x;
      const dz = other.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > punchReach || Math.abs(other.y - p.y) > 2.6) continue;
      const dot = dist > 0.05 ? (dx / dist) * fwdX + (dz / dist) * fwdZ : 1;
      if (dist > 1.8 && dot < 0.35 && !autoAim) continue;
      if (dist <= 1.8 && dot < 0.0 && !autoAim) continue;
      if (
        !isPathClear(p.x, p.y + 1.25, p.z, other.x, other.y + 1.0, other.z, 0.08, this.collisionWorld, {
          includeSafe: false,
        })
      ) {
        continue;
      }

      const hitDirX = dist > 0.05 ? dx / dist : fwdX;
      const hitDirZ = dist > 0.05 ? dz / dist : fwdZ;
      const res = applyHitToPlayer(
        other,
        p,
        hitDirX,
        hitDirZ,
        RAGDOLL_CONFIG.punchLaunchSpeed,
        this.snapshot,
        false,
        false,
        false,
        this.collisionWorld,
      );
      if (res.flexShoved) {
        this.callbacks.onFx(
          createComicEffect('text', other.x, other.y + 1.9, other.z, 1.8, 'BLOCKED!', '#f472b6'),
        );
      }
      this.callbacks.onFx(
        createComicEffect(res.blocked ? 'sparks' : 'pow', other.x, other.y + 1.5, other.z, 1.8),
      );
      hitAny = true;
      break;
    }

    if (!hitAny) {
      for (const safe of Object.values(this.snapshot.safes)) {
        if (safe.ownerId === p.id || safe.shieldTimer > 0) continue;
        const surfDist = getSafeSurfaceDistance(p.x, p.z, safe);
        const dist = Math.hypot(safe.x - p.x, safe.z - p.z);
        const maxYDiff = safe.enclosureBroken ? 2.4 : SAFE_ENCLOSURE_CONFIG.height + 1.1;
        const maxCenterDist = safe.enclosureBroken ? Math.max(3.8, punchReach) : Math.max(4.4, punchReach + 0.8);
        const maxSurfDist = safe.enclosureBroken ? 2.2 : 2.45;
        if ((dist > maxCenterDist && surfDist > maxSurfDist) || Math.abs(safe.y - p.y) > maxYDiff) continue;
        const targetY = safe.enclosureBroken
          ? safe.y + 1.0
          : Math.min(safe.y + SAFE_ENCLOSURE_CONFIG.height - 0.3, Math.max(safe.y + 0.6, p.y + 0.9));
        if (
          !isPathClear(p.x, p.y + 1.1, p.z, safe.x, targetY, safe.z, 0.08, this.collisionWorld, {
            ignoreSafeOwnerId: safe.ownerId,
            includeSafe: false,
          })
        ) {
          continue;
        }
        if (!safe.enclosureBroken) {
          this.damageSafeEnclosure(safe, SAFE_ENCLOSURE_CONFIG.barePunchDamage, p.x, p.z);
          break;
        }
        if ((safe.securityLockStage ?? 0) > 0) {
          if (p.isBot) {
            safe.securityLockBotHits = (safe.securityLockBotHits ?? 0) + 1;
            if (safe.securityLockBotHits >= 2) {
              clearSafeSecurityLock(safe);
              this.callbacks.onFx(
                createComicEffect('text', safe.x, safe.y + 2.0, safe.z, 1.9, 'UNLOCKED!', '#22c55e'),
              );
            } else {
              this.callbacks.onFx(
                createComicEffect('text', safe.x, safe.y + 1.9, safe.z, 1.8, 'LOCKED!', '#ef4444'),
              );
            }
          } else {
            p.lockpickActive = true;
            if (p.isHost && this.callbacks.onLocalTriggerLockpick) {
              this.callbacks.onLocalTriggerLockpick(safe.ownerId, 'security_override');
            } else if (!p.isHost && this.callbacks.onClientTriggerLockpick) {
              this.callbacks.onClientTriggerLockpick(p.id, safe.ownerId, 'security_override');
            }
          }
          break;
        }
        const res = applyDamageToSafe(
          safe,
          p,
          SAFE_VAULT_CONFIG.barePunchDamage,
          this.snapshot,
          false,
          false,
          false,
          { isBarePunch: true },
        );
        if (res.blockedAtHalfCap) {
          this.callbacks.onFx(
            createComicEffect('text', safe.x, safe.y + 2.0, safe.z, 1.9, 'NEED TOOL!', '#facc15'),
          );
          this.callbacks.onFx(createComicEffect('sparks', safe.x, safe.y + 1.5, safe.z, 1.4));
          pushPlayerNotification(
            this.snapshot,
            p.id,
            'info',
            'SAFE AT 50%! USE A BREAK-IN TOOL!',
            undefined,
            2.0,
          );
        } else if (res.triggeredLockStage) {
          this.triggerSafeLockShockwave(safe);
        } else {
          this.callbacks.onFx(
            createComicEffect(res.openedNow ? 'bam' : 'sparks', safe.x, safe.y + 1.6, safe.z, 1.8),
          );
        }
        break;
      }
    }
  }

  private damageSafeEnclosure(
    safe: SafeState,
    damage: number,
    fromX?: number,
    fromZ?: number,
  ): void {
    const res = applyDamageToSafeEnclosure(safe, damage);
    safe.underAttackTimer = Math.max(safe.underAttackTimer, 0.9);
    // Place sparks/text on the visible outer crate face toward the attacker instead of hidden inside
    let fxX = safe.x;
    let fxZ = safe.z;
    if (fromX !== undefined && fromZ !== undefined) {
      const dx = fromX - safe.x;
      const dz = fromZ - safe.z;
      const len = Math.hypot(dx, dz) || 1;
      const faceOff = SAFE_ENCLOSURE_CONFIG.halfExtent + 0.35;
      fxX = safe.x + (dx / len) * faceOff;
      fxZ = safe.z + (dz / len) * faceOff;
    }
    if (res.brokenNow) {
      this.rebuildDynamicCollisionWorld();
      this.callbacks.onFx(createComicEffect('bam', fxX, safe.y + 1.8, fxZ, 2.5));
      this.callbacks.onFx(
        createComicEffect('text', fxX, safe.y + 2.9, fxZ, 2.2, 'BOX BROKEN!', '#f59e0b'),
      );
    } else {
      this.callbacks.onFx(createComicEffect('sparks', fxX, safe.y + 1.5, fxZ, 1.9));
      this.callbacks.onFx(
        createComicEffect('text', fxX, safe.y + 2.6, fxZ, 1.8, `${safe.enclosureHp} HP`, '#fbbf24'),
      );
    }
  }

  private repairSafeEnclosure(safe: SafeState): void {
    const wasBroken = safe.enclosureBroken;
    safe.enclosureBroken = false;
    safe.enclosureHp = safe.enclosureMaxHp;
    safe.enclosureRepairTimer = 0;
    safe.enclosureHitTimer = 0;
    if (wasBroken) {
      const clearDist = SAFE_ENCLOSURE_CONFIG.halfExtent + 0.65;
      for (const pl of Object.values(this.snapshot.players)) {
        if (!pl.connected) continue;
        if (Math.abs(pl.y - safe.y) > SAFE_ENCLOSURE_CONFIG.height + 0.4) continue;
        const dx = pl.x - safe.x;
        const dz = pl.z - safe.z;
        if (Math.abs(dx) < clearDist && Math.abs(dz) < clearDist) {
          let dirX = dx;
          let dirZ = dz;
          if (Math.abs(dirX) < 0.05 && Math.abs(dirZ) < 0.05) {
            dirX = -safe.x;
            dirZ = -safe.z;
          }
          const len = Math.hypot(dirX, dirZ) || 1;
          const nx = dirX / len;
          const nz = dirZ / len;
          const arenaClamp = ARENA_HALF_SIZE - 2;
          pl.x = Math.max(-arenaClamp, Math.min(arenaClamp, safe.x + nx * (clearDist + 0.35)));
          pl.z = Math.max(-arenaClamp, Math.min(arenaClamp, safe.z + nz * (clearDist + 0.35)));
        }
      }
      this.rebuildDynamicCollisionWorld();
      this.callbacks.onFx(
        createComicEffect('text', safe.x, safe.y + 2.6, safe.z, 2.0, 'REPAIRED!', '#06b6d4'),
      );
    }
    this.callbacks.onFx(createComicEffect('sparks', safe.x, safe.y + 1.5, safe.z, 1.9));
  }

  private triggerSafeLockShockwave(safe: SafeState): void {
    const stage = safe.securityLockStage ?? 1;
    this.callbacks.onFx(
      createComicEffect(
        'text',
        safe.x,
        safe.y + 2.3,
        safe.z,
        2.1,
        `LOCK STAGE ${stage}!`,
        '#ef4444',
      ),
    );
    this.callbacks.onFx(createComicEffect('sparks', safe.x, safe.y + 1.5, safe.z, 2.3));
    for (const o of Object.values(this.snapshot.players)) {
      if (!o.connected || o.spawnProtectionTimer > 0) continue;
      if (o.isUltimateInvincible) continue;
      const dx = o.x - safe.x;
      const dz = o.z - safe.z;
      const d = Math.hypot(dx, dz);
      if (d <= SAFE_VAULT_CONFIG.lockShockwaveRadius && Math.abs(o.y - safe.y) <= 2.8) {
        if ((o.flexGuardTimer ?? 0) > 0) {
          this.callbacks.onFx(
            createComicEffect('text', o.x, o.y + 1.9, o.z, 1.7, 'BLOCKED!', '#f472b6'),
          );
        } else if (o.shieldTimer > 0) {
          o.shieldTimer = 0;
          this.callbacks.onFx(createComicEffect('sparks', o.x, o.y + 1.4, o.z, 1.6));
        } else {
          const nx = d > 0.05 ? dx / d : 0;
          const nz = d > 0.05 ? dz / d : 1;
          o.vx = nx * SAFE_VAULT_CONFIG.lockShockwaveSpeed;
          o.vz = nz * SAFE_VAULT_CONFIG.lockShockwaveSpeed;
          o.vy = Math.max(o.vy, 3.8);
          o.grounded = false;
          o.hitFlashTimer = 0.16;
          pushPlayerNotification(
            this.snapshot,
            o.id,
            'info',
            'SECURITY LOCK ENGAGED! PUNCH OR USE TOOL TO UNLOCK!',
            undefined,
            2.2,
          );
        }
      }
    }
  }

  public handleUseItem(
    playerId: string,
    yaw: number,
    pitch: number,
    autoAim: boolean,
  ): { triggeredLockpickSafeId?: string } {
    if (this.ended || this.snapshot.matchPhase !== 'playing') return {};
    const p = this.snapshot.players[playerId];
    if (!p || !p.connected || !p.heldItem || p.lockpickActive) return {};
    if (
      p.ragdollTimer > 0 ||
      p.slipTimer > 0 ||
      (p.ragdollGetUpTimer ?? 0) > 0 ||
      (p.abductedTimer ?? 0) > 0 ||
      (p.dazedTimer ?? 0) > 0 ||
      (p.duckStateTimer ?? 0) > 0 ||
      (p.ultimateWindupTimer ?? 0) > 0 ||
      (p.ultimateChannelTimer ?? 0) > 0
    ) {
      return {};
    }
    p.yaw = yaw;
    p.pitch = pitch;

    const item = p.heldItem;
    const timedMult = p.skinId === 'char_5' ? ABILITY_CONFIG.scientistTimedItemMult : 1.0;
    let aimYaw = p.yaw;
    let aimPitch = p.pitch;
    let aimTargetId: string | null = null;
    if (autoAim) {
      const target = findAutoAimTarget(p, this.snapshot, 20, 0.50, this.collisionWorld);
      if (target) {
        aimYaw = target.yaw;
        aimPitch = target.pitch;
        p.yaw = target.yaw;
        p.pitch = target.pitch;
        if (target.kind === 'player') {
          aimTargetId = target.id;
        }
      }
    }
    const fwdX = -Math.sin(aimYaw);
    const fwdZ = -Math.cos(aimYaw);

    if (item === 'lockpick') {
      const safe = findClosestClosedRivalSafe(p, this.snapshot, 4.0, this.collisionWorld);
      if (!safe) return {};
      if (!safe.enclosureBroken) {
        this.handlePunchOrGrab(playerId, yaw, pitch, autoAim);
        return {};
      }
      // Break Shadow Dash invisibility on item use
      if ((p.invisibleTimer ?? 0) > 0 && p.abilityActiveId === 'shadow_dash') {
        p.invisibleTimer = 0;
      }
      if (p.isBot) {
        const charges = p.heldItemCharges ?? 1;
        if (charges > 1) p.heldItemCharges = charges - 1;
        else {
          p.heldItem = null;
          p.heldItemCharges = 0;
        }
        applyDamageToSafe(safe, p, safe.hp + 10, this.snapshot, true, false, false, {
          bypassSecurityLock: true,
        });
        return {};
      }
      p.lockpickActive = true;
      if (p.isHost && this.callbacks.onLocalTriggerLockpick) {
        this.callbacks.onLocalTriggerLockpick(safe.ownerId, 'lockpick');
      } else if (!p.isHost && this.callbacks.onClientTriggerLockpick) {
        this.callbacks.onClientTriggerLockpick(p.id, safe.ownerId, 'lockpick');
      }
      return { triggeredLockpickSafeId: safe.ownerId };
    }

    // Break Shadow Dash invisibility on item use
    if ((p.invisibleTimer ?? 0) > 0 && p.abilityActiveId === 'shadow_dash') {
      p.invisibleTimer = 0;
    }

    const charges = p.heldItemCharges ?? 1;
    if (charges > 1) {
      p.heldItemCharges = charges - 1;
    } else {
      p.heldItem = null;
      p.heldItemCharges = 0;
    }

    const itemAnim: PlayerAnimAction =
      item === 'bat' ||
      item === 'crowbar' ||
      item === 'blowtorch' ||
      item === 'shield' ||
      item === 'space_boots'
        ? 'item_slam'
        : item === 'stethoscope' || item === 'emp_jammer'
          ? 'item_aim'
          : 'item_throw';
    p.animAction = itemAnim;
    p.animActionTimer = 0.44;
    if (!this.snapshot.activeItemEffects) this.snapshot.activeItemEffects = [];

    switch (item) {
      case 'bat': {
        this.snapshot.activeItemEffects.push({
          id: `ifx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'bat_swing',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: aimYaw,
          radius: BAT_CONFIG.reach,
          timer: 0.38,
          maxTimer: 0.38,
        });
        const safe = findClosestClosedRivalSafe(p, this.snapshot, 4.2, this.collisionWorld);
        if (safe) {
          if (!safe.enclosureBroken) {
            this.damageSafeEnclosure(safe, SAFE_ENCLOSURE_CONFIG.batDamage, p.x, p.z);
            break;
          }
          const batDmg = Math.max(1, Math.round(safe.maxHp * BAT_CONFIG.safeDamageFraction));
          const res = applyDamageToSafe(safe, p, batDmg, this.snapshot, false);
          if (res.blockedBySecurityLock) {
            this.callbacks.onFx(
              createComicEffect('text', safe.x, safe.y + 2.0, safe.z, 2.0, 'LOCKED!', '#ef4444'),
            );
          } else {
            if (res.triggeredLockStage) {
              this.triggerSafeLockShockwave(safe);
            }
            this.callbacks.onFx(
              createComicEffect('text', safe.x, safe.y + 2.0, safe.z, 2.2, 'WHACK!', '#38bdf8'),
            );
          }
          this.callbacks.onFx(createComicEffect('sparks', safe.x, safe.y + 1.4, safe.z, 2.0));
        } else {
          const rival = Object.values(this.snapshot.players)
            .filter(
              (o) =>
                o.id !== p.id &&
                o.connected &&
                o.spawnProtectionTimer <= 0 &&
                Math.hypot(o.x - p.x, o.z - p.z) <= BAT_CONFIG.reach &&
                Math.abs(o.y - p.y) <= 2.6 &&
                isPathClear(p.x, p.y + 1.2, p.z, o.x, o.y + 1.0, o.z, 0.08, this.collisionWorld, {
                  includeSafe: false,
                }),
            )
            .sort((a, b) => {
              if (a.id === aimTargetId && b.id !== aimTargetId) return -1;
              if (b.id === aimTargetId && a.id !== aimTargetId) return 1;
              return Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z);
            })[0];
          if (rival) {
            if ((rival.flexGuardTimer ?? 0) > 0) {
              this.callbacks.onFx(createComicEffect('text', rival.x, rival.y + 1.9, rival.z, 1.8, 'BLOCKED!', '#f472b6'));
            } else if (rival.shieldTimer > 0) {
              rival.shieldTimer = 0;
              this.callbacks.onFx(createComicEffect('sparks', rival.x, rival.y + 1.4, rival.z, 1.8));
            } else {
              const batLaunch = 13.5;
              rival.sliding = false;
              rival.slideTimer = 0;
              rival.ragdollTimer = RAGDOLL_CONFIG.maxRagdollDuration;
              rival.ragdollReason = 'punch';
              rival.slipElapsed = 0;
              rival.vx = fwdX * batLaunch;
              rival.vz = fwdZ * batLaunch;
              rival.ragdollVx = rival.vx;
              rival.ragdollVy = 5.8;
              rival.ragdollVz = rival.vz;
              rival.vy = Math.max(rival.vy, 5.8);
              rival.grounded = false;
              rival.hitFlashTimer = 0.2;
              dropCarriedLootWithPhysics(rival, fwdX, fwdZ, this.snapshot, 4.4, this.collisionWorld);
              p.itemHitsCount += 1;
              advanceCharacterObjective(p, 'itemHit', this.snapshot, false);
              pushPlayerNotification(
                this.snapshot,
                rival.id,
                'victim',
                `${p.name} whacked you off your feet with a Bat!`,
                'bat',
                3.0,
              );
              this.callbacks.onFx(createComicEffect('bam', rival.x, rival.y + 1.5, rival.z, 2.2));
              this.callbacks.onFx(createComicEffect('text', rival.x, rival.y + 2.2, rival.z, 2.0, 'WHACK!', '#38bdf8'));
            }
          } else {
            this.callbacks.onFx(
              createComicEffect('sparks', p.x + fwdX * 1.8, p.y + 1.2, p.z + fwdZ * 1.8, 1.8),
            );
          }
        }
        break;
      }

      case 'dynamite': {
        const nearSafe = findClosestClosedRivalSafe(p, this.snapshot, 4.5, this.collisionWorld);
        let dx = nearSafe
          ? nearSafe.enclosureBroken
            ? nearSafe.x
            : p.x + fwdX * 1.3
          : p.x + fwdX * 1.6;
        let dy = nearSafe ? nearSafe.y + 0.5 : p.y + 0.3;
        let dz = nearSafe
          ? nearSafe.enclosureBroken
            ? nearSafe.z
            : p.z + fwdZ * 1.3
          : p.z + fwdZ * 1.6;
        if (!nearSafe || !nearSafe.enclosureBroken) {
          const dynSweep = sphereSweepWorld(
            p.x,
            p.y + 0.8,
            p.z,
            dx,
            dy + 0.5,
            dz,
            0.22,
            { includeSafe: true, includeGround: false, includeArenaBounds: true },
            this.collisionWorld,
          );
          if (dynSweep) {
            dx = dynSweep.x + dynSweep.nx * 0.1;
            dy = Math.max(0.25, dynSweep.y - 0.3);
            dz = dynSweep.z + dynSweep.nz * 0.1;
          }
        }
        this.snapshot.hazards.push({
          id: `dyn_${Date.now()}_${Math.random()}`,
          kind: 'dynamite',
          ownerId: p.id,
          x: dx,
          y: dy,
          z: dz,
          vx: 0,
          vz: 0,
          timer: 3.0,
          targetSafeOwnerId: nearSafe?.ownerId,
        });
        this.callbacks.onFx(
          createComicEffect(
            'text',
            dx,
            dy + 1.1,
            dz,
            1.7,
            nearSafe ? 'FUSE LIT!' : 'PLANTED!',
            nearSafe ? '#f97316' : '#94a3b8',
          ),
        );
        break;
      }

      case 'stethoscope': {
        const nearSafe = findClosestClosedRivalSafe(p, this.snapshot, 5.2, this.collisionWorld);
        p.stethoscopeCharges = 5;
        p.stethoscopeTargetSafeId = nearSafe?.ownerId ?? null;
        this.snapshot.activeItemEffects.push({
          id: `ifx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'stethoscope_scan',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          targetX: nearSafe?.x,
          targetY: nearSafe?.y,
          targetZ: nearSafe?.z,
          yaw: aimYaw,
          radius: 2.2,
          timer: 0.55,
          maxTimer: 0.55,
        });
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 2.0, p.z, 1.8, 'WEAK SPOT!', '#22d3ee'),
        );
        break;
      }

      case 'crowbar': {
        this.snapshot.activeItemEffects.push({
          id: `ifx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'crowbar_pry',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: aimYaw,
          radius: SAFE_VAULT_CONFIG.crowbarReach,
          timer: 0.42,
          maxTimer: 0.42,
        });
        const safe = findClosestClosedRivalSafe(p, this.snapshot, 4.2, this.collisionWorld);
        if (safe) {
          if (!safe.enclosureBroken) {
            this.damageSafeEnclosure(safe, SAFE_ENCLOSURE_CONFIG.crowbarDamage, p.x, p.z);
            break;
          }
          const hadLock = (safe.securityLockStage ?? 0) > 0;
          const pryDmg = Math.max(
            1,
            Math.round(safe.maxHp * SAFE_VAULT_CONFIG.crowbarSafeDamageFraction),
          );
          const res = applyDamageToSafe(safe, p, pryDmg, this.snapshot, false, false, false, {
            breakSecurityLock: true,
          });
          if (res.triggeredLockStage) {
            this.triggerSafeLockShockwave(safe);
          }
          this.callbacks.onFx(
            createComicEffect(
              'text',
              safe.x,
              safe.y + 2.1,
              safe.z,
              2.2,
              hadLock ? 'LOCK PRIED!' : 'PRIED!',
              '#f97316',
            ),
          );
          this.callbacks.onFx(createComicEffect('sparks', safe.x, safe.y + 1.4, safe.z, 2.1));
        } else {
          const rival = Object.values(this.snapshot.players)
            .filter(
              (o) =>
                o.id !== p.id &&
                o.connected &&
                o.spawnProtectionTimer <= 0 &&
                Math.hypot(o.x - p.x, o.z - p.z) <= SAFE_VAULT_CONFIG.crowbarReach &&
                Math.abs(o.y - p.y) <= 2.6 &&
                isPathClear(p.x, p.y + 1.2, p.z, o.x, o.y + 1.0, o.z, 0.08, this.collisionWorld, {
                  includeSafe: false,
                }),
            )
            .sort((a, b) => {
              if (a.id === aimTargetId && b.id !== aimTargetId) return -1;
              if (b.id === aimTargetId && a.id !== aimTargetId) return 1;
              return Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z);
            })[0];
          if (rival) {
            const res = applyHitToPlayer(
              rival,
              p,
              fwdX,
              fwdZ,
              SAFE_VAULT_CONFIG.crowbarRivalKnockbackSpeed,
              this.snapshot,
              true,
              false,
              false,
              this.collisionWorld,
            );
            if (res.flexShoved) {
              this.callbacks.onFx(
                createComicEffect('text', rival.x, rival.y + 1.9, rival.z, 1.8, 'BLOCKED!', '#f472b6'),
              );
            } else if (!res.blocked) {
              this.callbacks.onFx(createComicEffect('bam', rival.x, rival.y + 1.5, rival.z, 2.0));
              this.callbacks.onFx(
                createComicEffect('text', rival.x, rival.y + 2.1, rival.z, 1.9, 'CRACK!', '#f97316'),
              );
            }
          } else {
            this.callbacks.onFx(
              createComicEffect('sparks', p.x + fwdX * 1.8, p.y + 1.2, p.z + fwdZ * 1.8, 1.6),
            );
          }
        }
        break;
      }

      case 'blowtorch': {
        this.snapshot.activeItemEffects.push({
          id: `ifx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'blowtorch_flame',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: aimYaw,
          radius: SAFE_VAULT_CONFIG.blowtorchReach,
          timer: 0.48,
          maxTimer: 0.48,
        });
        const safe = findClosestClosedRivalSafe(p, this.snapshot, 4.0, this.collisionWorld);
        if (safe) {
          if (!safe.enclosureBroken) {
            this.damageSafeEnclosure(safe, SAFE_ENCLOSURE_CONFIG.blowtorchDamage, p.x, p.z);
            break;
          }
          const torchDmg = Math.max(
            1,
            Math.round(safe.maxHp * SAFE_VAULT_CONFIG.blowtorchSafeDamageFraction),
          );
          applyDamageToSafe(safe, p, torchDmg, this.snapshot, false, false, false, {
            bypassSecurityLock: true,
          });
          this.callbacks.onFx(
            createComicEffect('text', safe.x, safe.y + 2.0, safe.z, 2.1, 'TORCHED!', '#fb7185'),
          );
          this.callbacks.onFx(createComicEffect('sparks', safe.x, safe.y + 1.4, safe.z, 2.1));
        } else {
          const rival = Object.values(this.snapshot.players)
            .filter(
              (o) =>
                o.id !== p.id &&
                o.connected &&
                o.spawnProtectionTimer <= 0 &&
                Math.hypot(o.x - p.x, o.z - p.z) <= SAFE_VAULT_CONFIG.blowtorchReach &&
                Math.abs(o.y - p.y) <= 2.6 &&
                isPathClear(p.x, p.y + 1.2, p.z, o.x, o.y + 1.0, o.z, 0.08, this.collisionWorld, {
                  includeSafe: false,
                }),
            )
            .sort((a, b) => {
              if (a.id === aimTargetId && b.id !== aimTargetId) return -1;
              if (b.id === aimTargetId && a.id !== aimTargetId) return 1;
              return Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z);
            })[0];
          if (rival) {
            const res = applyHitToPlayer(
              rival,
              p,
              fwdX,
              fwdZ,
              10.0,
              this.snapshot,
              true,
              false,
              false,
              this.collisionWorld,
            );
            if (res.flexShoved) {
              this.callbacks.onFx(
                createComicEffect('text', rival.x, rival.y + 1.9, rival.z, 1.8, 'BLOCKED!', '#f472b6'),
              );
            } else if (!res.blocked) {
              this.callbacks.onFx(createComicEffect('bam', rival.x, rival.y + 1.5, rival.z, 2.0));
              this.callbacks.onFx(
                createComicEffect('text', rival.x, rival.y + 2.1, rival.z, 1.9, 'SCORCHED!', '#fb7185'),
              );
            }
          } else {
            this.callbacks.onFx(
              createComicEffect('sparks', p.x + fwdX * 1.6, p.y + 1.2, p.z + fwdZ * 1.6, 1.7),
            );
          }
        }
        break;
      }

      case 'emp_jammer': {
        this.snapshot.activeItemEffects.push({
          id: `ifx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'emp_pulse',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: aimYaw,
          radius: SAFE_VAULT_CONFIG.empRadius,
          timer: 0.62,
          maxTimer: 0.62,
        });
        let anyHit = false;
        for (const safe of Object.values(this.snapshot.safes)) {
          if (safe.ownerId === p.id || safe.isOpen || safe.shieldTimer > 0) continue;
          const d = Math.hypot(safe.x - p.x, safe.z - p.z);
          const surfD = getSafeSurfaceDistance(p.x, p.z, safe);
          if (
            (d <= SAFE_VAULT_CONFIG.empRadius || surfD <= 3.6) &&
            Math.abs(safe.y - p.y) <= 3.0 &&
            isPathClear(p.x, p.y + 1.1, p.z, safe.x, safe.y + 1.0, safe.z, 0.08, this.collisionWorld, {
              ignoreSafeOwnerId: safe.ownerId,
              includeSafe: false,
            })
          ) {
            if (!safe.enclosureBroken) {
              this.damageSafeEnclosure(safe, SAFE_ENCLOSURE_CONFIG.empDamage);
              anyHit = true;
              continue;
            }
            clearSafeSecurityLock(safe);
            safe.underAttackTimer = 0;
            const empDmg = Math.max(
              1,
              Math.round(safe.maxHp * SAFE_VAULT_CONFIG.empSafeDamageFraction),
            );
            applyDamageToSafe(safe, p, empDmg, this.snapshot, true, false, false, {
              bypassSecurityLock: true,
            });
            this.callbacks.onFx(createComicEffect('sparks', safe.x, safe.y + 1.5, safe.z, 2.2));
            anyHit = true;
          }
        }
        for (const o of Object.values(this.snapshot.players)) {
          if (o.id === p.id || !o.connected || o.spawnProtectionTimer > 0) continue;
          const dx = o.x - p.x;
          const dz = o.z - p.z;
          const d = Math.hypot(dx, dz);
          if (
            d <= SAFE_VAULT_CONFIG.empRadius &&
            Math.abs(o.y - p.y) <= 3.0 &&
            isPathClear(p.x, p.y + 1.1, p.z, o.x, o.y + 1.0, o.z, 0.08, this.collisionWorld, {
              includeSafe: false,
            })
          ) {
            if ((o.flexGuardTimer ?? 0) > 0) {
              this.callbacks.onFx(
                createComicEffect('text', o.x, o.y + 1.9, o.z, 1.7, 'BLOCKED!', '#f472b6'),
              );
            } else if (o.shieldTimer > 0) {
              o.shieldTimer = 0;
              this.callbacks.onFx(createComicEffect('sparks', o.x, o.y + 1.4, o.z, 1.6));
            } else {
              o.dazedTimer = Math.max(o.dazedTimer ?? 0, SAFE_VAULT_CONFIG.empDazeDurationSec);
              o.lockpickActive = false;
              const nx = d > 0.05 ? dx / d : fwdX;
              const nz = d > 0.05 ? dz / d : fwdZ;
              const dropped = dropCarriedLootWithPhysics(
                o,
                nx,
                nz,
                this.snapshot,
                4.2,
                this.collisionWorld,
              );
              p.itemHitsCount += 1;
              advanceCharacterObjective(p, 'itemHit', this.snapshot, false);
              if (dropped) {
                advanceCharacterObjective(p, 'lootKnockedOut', this.snapshot, false);
              }
              pushPlayerNotification(
                this.snapshot,
                o.id,
                'victim',
                `${p.name}'s EMP Jammer zapped you!`,
                'emp_jammer',
                2.6,
              );
              this.callbacks.onFx(
                createComicEffect('text', o.x, o.y + 2.0, o.z, 1.8, 'ZAPPED!', '#60a5fa'),
              );
              anyHit = true;
            }
          }
        }
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 2.1, p.z, 2.2, anyHit ? 'EMP PULSE!' : 'EMP!', '#60a5fa'),
        );
        this.callbacks.onFx(createComicEffect('sparks', p.x, p.y + 1.2, p.z, 2.4));
        break;
      }

      case 'banana_peel': {
        const pitchFactor = Math.max(-0.4, Math.min(0.65, aimPitch));
        const bFwdX = fwdX;
        const bFwdZ = fwdZ;
        const rawBx = p.x + bFwdX * 0.65;
        const rawBz = p.z + bFwdZ * 0.65;
        const by = p.y + 1.25;
        const bSweep = sphereSweepWorld(
          p.x,
          by,
          p.z,
          rawBx,
          by,
          rawBz,
          0.16,
          { includeSafe: true, includeGround: false, includeArenaBounds: true },
          this.collisionWorld,
        );
        const banVx = bSweep && Math.abs(bSweep.ny) < 0.55 ? -bFwdX * 9.0 * 0.35 : bFwdX * 9.0;
        const banVz = bSweep && Math.abs(bSweep.ny) < 0.55 ? -bFwdZ * 9.0 * 0.35 : bFwdZ * 9.0;
        this.snapshot.hazards.push({
          id: `ban_${Date.now()}_${Math.random()}`,
          kind: 'banana',
          ownerId: p.id,
          x: bSweep ? bSweep.x + bSweep.nx * 0.04 : rawBx,
          y: by,
          z: bSweep ? bSweep.z + bSweep.nz * 0.04 : rawBz,
          vx: banVx,
          vy: 4.2 + pitchFactor * 5.0,
          vz: banVz,
          airborne: true,
          timer: 25.0,
        });
        this.callbacks.onFx(
          createComicEffect('text', p.x + bFwdX * 1.4, p.y + 1.6, p.z + bFwdZ * 1.4, 1.5, 'PEEL!', '#facc15'),
        );
        break;
      }

      case 'space_boots': {
        p.spaceBootsTimer = SPACE_BOOTS_CONFIG.durationSec * timedMult;
        p.sliding = false;
        p.grounded = false;
        p.vy = Math.max(p.vy, 3.0);
        this.snapshot.activeItemEffects.push({
          id: `ifx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'boots_burst',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: aimYaw,
          radius: 1.5,
          timer: 0.5,
          maxTimer: 0.5,
        });
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 2.0, p.z, 1.9, 'ZERO-G!', '#38bdf8'),
        );
        break;
      }

      case 'glue_gun': {
        const throwPitch = Math.max(-0.2, Math.min(0.65, aimPitch ?? 0.2));
        const throwSpeed = 15.0;
        const horizSpeed = throwSpeed * Math.cos(throwPitch);
        const vertSpeed = throwSpeed * Math.sin(throwPitch) + 4.0;
        const rawGx = p.x + fwdX * 0.9;
        const rawGz = p.z + fwdZ * 0.9;
        const gy = p.y + 1.2;
        const gSweep = sphereSweepWorld(
          p.x,
          gy,
          p.z,
          rawGx,
          gy,
          rawGz,
          0.18,
          { includeSafe: true, includeGround: false, includeArenaBounds: true },
          this.collisionWorld,
        );
        this.snapshot.hazards.push({
          id: `hazard_glue_bottle_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          kind: 'glue_bottle',
          ownerId: p.id,
          x: gSweep ? gSweep.x + gSweep.nx * 0.04 : rawGx,
          y: gy,
          z: gSweep ? gSweep.z + gSweep.nz * 0.04 : rawGz,
          vx: gSweep && Math.abs(gSweep.ny) < 0.55 ? 0 : fwdX * horizSpeed,
          vy: gSweep && Math.abs(gSweep.ny) < 0.55 ? -4.0 : vertSpeed,
          vz: gSweep && Math.abs(gSweep.ny) < 0.55 ? 0 : fwdZ * horizSpeed,
          airborne: true,
          timer: 8.0,
          radius: 5.0, // 10 units diameter puddle!
        });
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 1.8, p.z, 1.8, 'TOSS!', '#84cc16'),
        );
        break;
      }

      case 'decoy_dummy': {
        TELEMETRY.recordDecoyOutcome('use');
        const desiredX = p.x + fwdX * 1.1;
        const desiredZ = p.z + fwdZ * 1.1;
        const spawnHit = sphereSweepWorld(
          p.x,
          p.y + 0.9,
          p.z,
          desiredX,
          p.y + 0.9,
          desiredZ,
          0.35,
          { includeSafe: true, includeGround: false, includeArenaBounds: true },
          this.collisionWorld,
        );
        const sx = spawnHit ? p.x + (spawnHit.x - p.x) * 0.8 : desiredX;
        const sz = spawnHit ? p.z + (spawnHit.z - p.z) * 0.8 : desiredZ;
        this.snapshot.hazards.push({
          id: `dec_${Date.now()}_${Math.random()}`,
          kind: 'decoy',
          ownerId: p.id,
          skinId: p.skinId,
          x: sx,
          y: p.y,
          z: sz,
          vx: fwdX * 16,
          vz: fwdZ * 16,
          timer: 3.0,
        });
        this.callbacks.onFx(createComicEffect('smoke', sx, p.y + 1.2, sz, 1.4));
        break;
      }

      case 'shield': {
        p.shieldTimer = 6.0 * timedMult;
        this.snapshot.activeItemEffects.push({
          id: `ifx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'shield_pop',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: aimYaw,
          radius: 1.6,
          timer: 0.45,
          maxTimer: 0.45,
        });
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 1.9, p.z, 1.8, 'SHIELD!', '#06b6d4'),
        );
        break;
      }
    }

    return {};
  }

  public handleActivateAbility(
    playerId: string,
    yaw: number,
    pitch: number,
    autoAim: boolean,
  ): boolean {
    if (this.ended || this.snapshot.matchPhase !== 'playing') return false;
    const p = this.snapshot.players[playerId];
    if (!p || !p.connected || p.lockpickActive) return false;
    if (p.abilityCooldown > 0) return false;
    if (
      p.ragdollTimer > 0 ||
      p.slipTimer > 0 ||
      (p.ragdollGetUpTimer ?? 0) > 0 ||
      (p.abductedTimer ?? 0) > 0 ||
      (p.dazedTimer ?? 0) > 0 ||
      (p.duckStateTimer ?? 0) > 0 ||
      (p.ultimateWindupTimer ?? 0) > 0 ||
      (p.ultimateChannelTimer ?? 0) > 0
    ) {
      return false;
    }

    p.yaw = yaw;
    p.pitch = Math.max(-1.15, Math.min(1.15, pitch));
    const spec = getCharacterAbilitySpec(p.skinId);
    const fwdX = -Math.sin(p.yaw);
    const fwdZ = -Math.cos(p.yaw);
    if (!this.snapshot.activeAbilityEffects) this.snapshot.activeAbilityEffects = [];

    switch (p.skinId) {
      case 'char_1': {
        // NOODLE LEAP: 18u forward arc up to 8u high (checks overhead ceilings & landing headroom)
        const stepSpeed = ABILITY_CONFIG.noodleLeapDistance / 0.36;
        const leapHeadOk = hasHeadroomAt(p.x, p.z, p.y + 1.5, 0.35, 1.8, this.collisionWorld);
        const probe = {
          x: p.x,
          y: leapHeadOk ? p.y + 1.5 : p.y,
          z: p.z,
          vx: fwdX * stepSpeed,
          vy: 0,
          vz: fwdZ * stepSpeed,
          grounded: false,
          sliding: false,
        };
        for (let s = 0; s < 12; s++) {
          stepCapsuleCollideAndSlide(probe, 0.03, this.collisionWorld);
        }
        const landX = Math.max(-(ARENA_HALF_SIZE - 1), Math.min(ARENA_HALF_SIZE - 1, probe.x));
        const landZ = Math.max(-(ARENA_HALF_SIZE - 1), Math.min(ARENA_HALF_SIZE - 1, probe.z));
        let landY = groundHeightAt(landX, landZ, probe.y + 2.5);
        if (!hasHeadroomAt(landX, landZ, landY, 0.35, 1.8, this.collisionWorld)) {
          landY = groundHeightAt(landX, landZ, p.y + 0.5);
        }
        p.leapStartX = p.x;
        p.leapStartY = p.y;
        p.leapStartZ = p.z;
        p.leapEndX = landX;
        p.leapEndY = landY;
        p.leapEndZ = landZ;
        p.leapTimer = ABILITY_CONFIG.noodleLeapDurationSec;
        p.grounded = false;
        p.sliding = false;
        this.snapshot.activeAbilityEffects.push({
          id: `afx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'noodle_leap',
          ownerId: p.id,
          x: p.x,
          y: p.y + 0.9,
          z: p.z,
          targetX: landX,
          targetY: landY + 0.5,
          targetZ: landZ,
          yaw: p.yaw,
          radius: 1.4,
          timer: ABILITY_CONFIG.noodleLeapDurationSec,
          maxTimer: ABILITY_CONFIG.noodleLeapDurationSec,
        });
        TELEMETRY.recordAbilityUse('noodle_leap');
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 2.0, p.z, 1.8, 'BOING!', '#f97316'),
        );
        break;
      }

      case 'char_2': {
        // SHADOW DASH: 8u forward/movement dash + 3s invisibility (breaks on punch/grab/item/hit)
        const origX = p.x;
        const origY = p.y;
        const origZ = p.z;
        const inp = this.latestInputs.get(p.id);
        let dashX = fwdX;
        let dashZ = fwdZ;
        if (inp && Math.hypot(inp.moveX, inp.moveZ) > 0.1) {
          const sinY = Math.sin(p.yaw);
          const cosY = Math.cos(p.yaw);
          const rx = cosY;
          const rz = -sinY;
          const wx = fwdX * inp.moveZ + rx * inp.moveX;
          const wz = fwdZ * inp.moveZ + rz * inp.moveX;
          const mag = Math.hypot(wx, wz);
          if (mag > 0.05) {
            dashX = wx / mag;
            dashZ = wz / mag;
          }
        }

        const stepSpeed = ABILITY_CONFIG.shadowDashDistance / 0.16;
        const probe = {
          x: p.x,
          y: p.y,
          z: p.z,
          vx: dashX * stepSpeed,
          vy: 0,
          vz: dashZ * stepSpeed,
          grounded: p.grounded,
          sliding: false,
        };
        for (let s = 0; s < 8; s++) {
          stepCapsuleCollideAndSlide(probe, 0.02, this.collisionWorld);
        }
        p.x = probe.x;
        p.y = probe.y;
        p.z = probe.z;
        p.vx = dashX * 18;
        p.vz = dashZ * 18;
        p.grounded = probe.grounded;
        p.invisibleTimer = Math.max(p.invisibleTimer ?? 0, ABILITY_CONFIG.shadowDashInvisSec);

        this.snapshot.activeAbilityEffects.push({
          id: `afx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'shadow_dash',
          ownerId: p.id,
          x: origX,
          y: origY + 0.9,
          z: origZ,
          targetX: p.x,
          targetY: p.y + 0.9,
          targetZ: p.z,
          yaw: p.yaw,
          radius: 1.4,
          timer: 0.45,
          maxTimer: 0.45,
        });
        TELEMETRY.recordAbilityUse('shadow_dash');
        TELEMETRY.recordAbilityOutcome('shadow_dash', 'hit');
        this.callbacks.onFx(createComicEffect('smoke', origX, origY + 1.1, origZ, 1.8));
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 1.9, p.z, 1.7, 'VANISH!', '#ef4444'),
        );
        break;
      }

      case 'char_3': {
        // RATTLE BASH: 10u forward shield charge
        p.rattleBashTimer = ABILITY_CONFIG.rattleChargeDurationSec;
        p.sliding = false;
        this.snapshot.activeAbilityEffects.push({
          id: `afx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'rattle_bash',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          radius: 1.5,
          timer: ABILITY_CONFIG.rattleChargeDurationSec,
          maxTimer: ABILITY_CONFIG.rattleChargeDurationSec,
        });
        TELEMETRY.recordAbilityUse('rattle_bash');
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 2.0, p.z, 1.8, 'CHARGE!', '#94a3b8'),
        );
        break;
      }

      case 'char_4': {
        // PICKLE ROLL: 2s roll at +40% speed bowling opponents
        p.pickleRollTimer = ABILITY_CONFIG.pickleRollDurationSec;
        p.sliding = false;
        TELEMETRY.recordAbilityUse('pickle_roll');
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 2.0, p.z, 1.8, 'ROLLIN!', '#22c55e'),
        );
        break;
      }

      case 'char_5': {
        // ITEM COPIER: duplicates held item to x2 charges; fails without cooldown if empty or already x2
        if (!p.heldItem) {
          pushPlayerNotification(
            this.snapshot,
            p.id,
            'info',
            'HOLD AN ITEM FIRST TO COPY!',
            undefined,
            1.6,
          );
          return false;
        }
        if ((p.heldItemCharges ?? 1) >= 2) {
          pushPlayerNotification(
            this.snapshot,
            p.id,
            'info',
            'ALREADY HOLDING x2 CHARGES!',
            undefined,
            1.6,
          );
          return false;
        }
        p.heldItemCharges = 2;
        this.snapshot.activeAbilityEffects.push({
          id: `afx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'item_copier',
          ownerId: p.id,
          x: p.x,
          y: p.y + 0.9,
          z: p.z,
          yaw: p.yaw,
          radius: 2.0,
          timer: 0.75,
          maxTimer: 0.75,
        });
        TELEMETRY.recordAbilityUse('item_copier');
        TELEMETRY.recordAbilityOutcome('item_copier', 'hit');
        pushPlayerNotification(
          this.snapshot,
          p.id,
          'pickup',
          `COPIED ${ITEMS[p.heldItem].name.toUpperCase()} (x2)!`,
          p.heldItem,
          2.0,
        );
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 2.1, p.z, 1.8, 'COPIED x2!', '#facc15'),
        );
        break;
      }

      case 'char_6': {
        // SONIC QUACK: 6-unit circular blast blocking hits briefly, ragdolling rivals, and dropping their loot
        p.flexGuardTimer = ABILITY_CONFIG.flexGuardDurationSec;
        const quackR = ABILITY_CONFIG.sonicQuackRadius;
        this.snapshot.hazards = this.snapshot.hazards.filter((hz) => {
          if (hz.ownerId === p.id) return true;
          if (hz.kind !== 'banana' && hz.kind !== 'glue_bottle') return true;
          const dist = Math.hypot(hz.x - p.x, hz.z - p.z);
          if (dist > quackR || Math.abs(hz.y - p.y) > 3.0) return true;
          return !isPathClear(p.x, p.y + 1.0, p.z, hz.x, hz.y + 0.3, hz.z, 0.08, this.collisionWorld, {
            includeSafe: false,
          });
        });

        for (const o of Object.values(this.snapshot.players)) {
          if (o.id === p.id || !o.connected || o.spawnProtectionTimer > 0) continue;
          const dx = o.x - p.x;
          const dz = o.z - p.z;
          const d = Math.hypot(dx, dz);
          if (
            d <= quackR &&
            Math.abs(o.y - p.y) <= 3.0 &&
            isPathClear(p.x, p.y + 1.1, p.z, o.x, o.y + 1.0, o.z, 0.08, this.collisionWorld, {
              includeSafe: false,
            })
          ) {
            const nx = d > 0.05 ? dx / d : fwdX;
            const nz = d > 0.05 ? dz / d : fwdZ;
            const res = applyHitToPlayer(
              o,
              p,
              nx,
              nz,
              ABILITY_CONFIG.sonicQuackKnockSpeed,
              this.snapshot,
              false,
              false,
              true,
              this.collisionWorld,
            );
            if (!res.blocked) {
              TELEMETRY.recordAbilityOutcome('flex_guard', 'hit');
              if (res.droppedLoot) {
                TELEMETRY.recordAbilityOutcome('flex_guard', 'loot');
              }
              this.callbacks.onFx(createComicEffect('pow', o.x, o.y + 1.5, o.z, 2.0));
            } else {
              this.callbacks.onFx(createComicEffect('sparks', o.x, o.y + 1.4, o.z, 1.7));
            }
          }
        }

        this.snapshot.activeAbilityEffects.push({
          id: `afx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'flex_guard',
          ownerId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          radius: quackR,
          timer: ABILITY_CONFIG.flexGuardDurationSec,
          maxTimer: ABILITY_CONFIG.flexGuardDurationSec,
        });
        TELEMETRY.recordAbilityUse('flex_guard');
        this.callbacks.onFx(
          createComicEffect('text', p.x, p.y + 2.2, p.z, 2.1, 'SONIC QUACK!', '#f472b6'),
        );
        break;
      }

      case 'char_7': {
        // TONGUE SNATCH: 10u tongue swaps heldItem with target opponent (never steals trophy possession)
        const coneCos = autoAim ? 0.42 : 0.65;
        let bestTarget: PlayerState | null = null;
        let bestScore = Infinity;
        for (const o of Object.values(this.snapshot.players)) {
          if (o.id === p.id || !o.connected || o.spawnProtectionTimer > 0) continue;
          if (isPlayerHiddenInSmoke(o, this.snapshot)) continue;
          const dx = o.x - p.x;
          const dz = o.z - p.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.2 || dist > ABILITY_CONFIG.tongueSnatchRange || Math.abs(o.y - p.y) > 2.6) {
            continue;
          }
          const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
          if (dot < coneCos) continue;
          if (
            !isPathClear(p.x, p.y + 1.25, p.z, o.x, o.y + 1.15, o.z, 0.08, this.collisionWorld, {
              includeSafe: false,
            })
          ) {
            continue;
          }
          const score = dist * (1.25 - dot * 0.35);
          if (score < bestScore) {
            bestScore = score;
            bestTarget = o;
          }
        }

        if (!bestTarget) {
          pushPlayerNotification(
            this.snapshot,
            p.id,
            'info',
            'NO OPPONENT IN TONGUE RANGE (10u)!',
            undefined,
            1.4,
          );
          return false;
        }

        if ((bestTarget.flexGuardTimer ?? 0) > 0) {
          const pushDx = p.x - bestTarget.x;
          const pushDz = p.z - bestTarget.z;
          const pushLen = Math.hypot(pushDx, pushDz) || 1;
          triggerPlayerRagdoll(
            p,
            pushDx / pushLen,
            pushDz / pushLen,
            10.5,
            4.8,
            'punch',
            this.snapshot,
            this.collisionWorld,
          );
          this.snapshot.activeAbilityEffects.push({
            id: `afx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            kind: 'tongue_snatch',
            ownerId: p.id,
            x: p.x,
            y: p.y + 1.25,
            z: p.z,
            targetX: bestTarget.x,
            targetY: bestTarget.y + 1.2,
            targetZ: bestTarget.z,
            yaw: p.yaw,
            radius: 0.5,
            timer: 0.38,
            maxTimer: 0.38,
          });
          TELEMETRY.recordAbilityUse('tongue_snatch');
          TELEMETRY.recordAbilityOutcome('flex_guard', 'hit');
          this.callbacks.onFx(
            createComicEffect('text', bestTarget.x, bestTarget.y + 2.0, bestTarget.z, 1.7, 'BLOCKED!', '#f472b6'),
          );
          break;
        }

        if (bestTarget.shieldTimer > 0) {
          bestTarget.shieldTimer = 0;
          this.snapshot.activeAbilityEffects.push({
            id: `afx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            kind: 'tongue_snatch',
            ownerId: p.id,
            x: p.x,
            y: p.y + 1.25,
            z: p.z,
            targetX: bestTarget.x,
            targetY: bestTarget.y + 1.2,
            targetZ: bestTarget.z,
            yaw: p.yaw,
            radius: 0.5,
            timer: 0.38,
            maxTimer: 0.38,
          });
          TELEMETRY.recordAbilityUse('tongue_snatch');
          this.callbacks.onFx(
            createComicEffect('sparks', bestTarget.x, bestTarget.y + 1.4, bestTarget.z, 1.7),
          );
          break;
        }

        if (!p.heldItem && !bestTarget.heldItem) {
          pushPlayerNotification(
            this.snapshot,
            p.id,
            'info',
            'NEITHER PLAYER HAS AN ITEM TO SWAP!',
            undefined,
            1.4,
          );
          return false;
        }

        const myItem = p.heldItem;
        const myCharges = p.heldItemCharges ?? (myItem ? 1 : 0);
        const theirItem = bestTarget.heldItem;
        const theirCharges = bestTarget.heldItemCharges ?? (theirItem ? 1 : 0);
        p.heldItem = theirItem;
        p.heldItemCharges = theirItem ? theirCharges : 0;
        bestTarget.heldItem = myItem;
        bestTarget.heldItemCharges = myItem ? myCharges : 0;

        this.snapshot.activeAbilityEffects.push({
          id: `afx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'tongue_snatch',
          ownerId: p.id,
          x: p.x,
          y: p.y + 1.25,
          z: p.z,
          targetX: bestTarget.x,
          targetY: bestTarget.y + 1.2,
          targetZ: bestTarget.z,
          yaw: p.yaw,
          radius: 0.5,
          timer: 0.42,
          maxTimer: 0.42,
        });
        TELEMETRY.recordAbilityUse('tongue_snatch');
        TELEMETRY.recordAbilityOutcome('tongue_snatch', 'hit');
        if (theirItem) {
          TELEMETRY.recordAbilityOutcome('tongue_snatch', 'loot');
        }
        pushPlayerNotification(
          this.snapshot,
          bestTarget.id,
          'victim',
          myItem
            ? `${p.name} swapped items with you!`
            : `${p.name} snatched your item!`,
          theirItem ?? undefined,
          2.6,
        );
        this.callbacks.onFx(
          createComicEffect('text', bestTarget.x, bestTarget.y + 2.0, bestTarget.z, 1.8, 'YOINK!', '#84cc16'),
        );
        break;
      }

      case 'char_8': {
        // CONE POP: place traffic cone trap (max 2 per owner, 40s lifetime)
        if (!this.snapshot.coneTraps) this.snapshot.coneTraps = [];
        const ownedIndices = this.snapshot.coneTraps
          .map((t, idx) => (t.ownerId === p.id ? idx : -1))
          .filter((idx) => idx >= 0);
        if (ownedIndices.length >= ABILITY_CONFIG.conePopMaxActive) {
          this.snapshot.coneTraps.splice(ownedIndices[0], 1);
        }
        const rawTx = Math.max(-(ARENA_HALF_SIZE - 2), Math.min(ARENA_HALF_SIZE - 2, p.x + fwdX * 1.4));
        const rawTz = Math.max(-(ARENA_HALF_SIZE - 2), Math.min(ARENA_HALF_SIZE - 2, p.z + fwdZ * 1.4));
        const coneSweep = sphereSweepWorld(
          p.x,
          p.y + 0.6,
          p.z,
          rawTx,
          p.y + 0.6,
          rawTz,
          0.25,
          { includeSafe: true, includeGround: false, includeArenaBounds: true },
          this.collisionWorld,
        );
        const tx = coneSweep ? coneSweep.x + coneSweep.nx * 0.1 : rawTx;
        const tz = coneSweep ? coneSweep.z + coneSweep.nz * 0.1 : rawTz;
        const ty = groundHeightAt(tx, tz, p.y + 0.5);
        this.snapshot.coneTraps.push({
          id: `trap_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          ownerId: p.id,
          x: tx,
          y: ty,
          z: tz,
          timer: ABILITY_CONFIG.conePopLifetimeSec,
          radius: ABILITY_CONFIG.conePopTriggerRadius,
        });
        TELEMETRY.recordAbilityUse('cone_pop');
        this.callbacks.onFx(
          createComicEffect('text', tx, ty + 1.3, tz, 1.5, 'TRAP SET!', '#3b82f6'),
        );
        break;
      }
    }

    p.abilityCooldown = this.snapshot.trainingInfiniteCharge && !p.isBot ? 0 : spec.cooldownSec;
    p.abilityMaxCooldown = spec.cooldownSec;
    p.abilityActiveId = spec.id;
    p.abilityActiveTimer = Math.max(p.abilityActiveTimer, 0.5);
    p.animAction = 'ability';
    p.animActionTimer = 0.4;
    return true;
  }

  public handleLockpickState(playerId: string, active: boolean): void {
    const p = this.snapshot.players[playerId];
    if (!p) return;
    p.lockpickActive = active;
  }

  public handleLockpickResult(playerId: string, safeOwnerId: string, success: boolean): void {
    const p = this.snapshot.players[playerId];
    const safe = this.snapshot.safes[safeOwnerId];
    if (!p) return;
    p.lockpickActive = false;
    if (!success) {
      // Interrupting or closing never consumes lockpick and emits no failure alert
      return;
    }
    if (!safe || safe.isOpen || safe.shieldTimer > 0) return;

    if ((safe.securityLockStage ?? 0) > 0 && p.heldItem !== 'lockpick') {
      clearSafeSecurityLock(safe);
      this.callbacks.onFx(
        createComicEffect('text', safe.x, safe.y + 2.1, safe.z, 2.0, 'UNLOCKED!', '#22c55e'),
      );
      this.callbacks.onFx(createComicEffect('sparks', safe.x, safe.y + 1.5, safe.z, 1.9));
      return;
    }

    if (p.heldItem === 'lockpick') {
      const charges = p.heldItemCharges ?? 1;
      if (charges > 1) {
        p.heldItemCharges = charges - 1;
      } else {
        p.heldItem = null;
        p.heldItemCharges = 0;
      }
    }

    applyDamageToSafe(safe, p, safe.hp + 20, this.snapshot, true, false, false, {
      bypassSecurityLock: true,
    });
    this.callbacks.onFx(createComicEffect('yoink', safe.x, safe.y + 1.8, safe.z, 1.8));
  }

  public setTrainingBotBehavior(behavior: BotBehaviorMode): void {
    if (!this.snapshot.trainingMode) return;
    this.snapshot.botBehavior = behavior;
    if (behavior !== 'attack') {
      for (const bot of Object.values(this.snapshot.players)) {
        if (bot.isBot) {
          bot.vx = 0;
          bot.vz = 0;
        }
      }
    } else {
      this.trainingItemStockTimer = 0.25;
    }
  }

  public setTrainingBotCount(targetBots: number): void {
    if (!this.snapshot.trainingMode) return;
    const clamped = Math.max(0, Math.min(7, Math.round(targetBots)));
    const existingBots = Object.values(this.snapshot.players)
      .filter((p) => p.isBot)
      .sort((a, b) => a.slotIndex - b.slotIndex);

    const totalPlayers = 1 + clamped;
    const activeVaultSlots = getActiveVaultSlots(totalPlayers);
    this.snapshot.activeVaultIndices = getActiveVaultIndices(totalPlayers);

    if (clamped < existingBots.length) {
      for (let i = clamped; i < existingBots.length; i++) {
        const b = existingBots[i];
        delete this.snapshot.players[b.id];
        delete this.snapshot.safes[b.id];
        this.runtimes.delete(b.id);
        this.prevPositions.delete(b.id);
      }
    } else if (clamped > existingBots.length) {
      const maxSafeHp = getSafeMaxHp(this.settings);
      for (let cur = existingBots.length; cur < clamped; cur++) {
        const botIdxNum = cur + 1;
        let botId = `bot_${botIdxNum}`;
        while (this.snapshot.players[botId]) {
          botId = `${botId}_x`;
        }
        const slotIdx = cur + 1;
        const safeSlot = activeVaultSlots[slotIdx % activeVaultSlots.length];
        const spot = TRAINING_BOT_SPOTS[cur % TRAINING_BOT_SPOTS.length];
        const spawnY = groundHeightAt(spot.x, spot.z, 2.0);
        const validSpawn = validateSpawnPosition(spot.x, spawnY, spot.z);
        const skin = SKINS[(slotIdx + 2) % SKINS.length];
        const trophy = TROPHIES[(slotIdx + 1) % TROPHIES.length];

        this.snapshot.players[botId] = {
          id: botId,
          name: `Bot ${botIdxNum}`,
          skinId: skin.id,
          trophyId: trophy.id,
          isBot: true,
          isHost: false,
          slotIndex: slotIdx,
          x: validSpawn.x,
          y: validSpawn.y,
          z: validSpawn.z,
          vx: 0,
          vy: 0,
          vz: 0,
          yaw: Math.atan2(validSpawn.x, validSpawn.z - 14.5),
          pitch: 0,
          grounded: true,
          sliding: false,
          slideTimer: 0,
          sprinting: false,
          heldItem: null,
          heldItemCharges: 0,
          carryingLoot: null,
          shieldTimer: 0,
          spawnProtectionTimer: 0,
          speedBoostTimer: 0,
          boostLaneTimer: 0,
          spaceBootsTimer: 0,
          slowTimer: 0,
          slipTimer: 0,
          slideCount: 0,
          stethoscopeCharges: 0,
          punchCooldown: 0,
          hitFlashTimer: 0,
          animAction: 'none',
          animActionTimer: 0,
          punchesLanded: 0,
          timesPunched: 0,
          safesOpenedCount: 0,
          itemHitsCount: 0,
          deliveriesCount: 0,
          deliveryVictimTimestamps: {},
          ragdollTimer: 0,
          ragdollVx: 0,
          ragdollVy: 0,
          ragdollVz: 0,
          ragdollReason: null,
          ragdollGetUpTimer: 0,
          ragdollGetUpDuration: RAGDOLL_CONFIG.getUpDuration,
          getUpVariant: 'faceUp',
          ragdollImmunityTimer: 0,
          slipEntrySpeed: 0,
          slipElapsed: 0,
          recentLaunchTimestamps: [],
          ultimateWindupTimer: 0,
          ultimateChannelTimer: 0,
          ultimateActiveTimer: 0,
          ultimateActiveId: null,
          duckStateTimer: 0,
          duckFadeTimer: 0,
          duckNextHopTimer: 0,
          duckStumbleTimer: 0,
          dazedTimer: 0,
          tangledById: null,
          tangledTimer: 0,
          invisibleTimer: 0,
          abductedById: null,
          abductedTimer: 0,
          isUltimateInvincible: false,
          unhittableTimer: 0,
          abilityCooldown: 0,
          abilityMaxCooldown: getCharacterAbilitySpec(skin.id).cooldownSec,
          abilityActiveId: null,
          abilityActiveTimer: 0,
          pickleRollTimer: 0,
          rattleBashTimer: 0,
          flexGuardTimer: 0,
          leapTimer: 0,
          lockpickActive: false,
          objective: createCharacterObjectiveProgress(skin.id),
          connected: true,
        };

        this.snapshot.safes[botId] = {
          ownerId: botId,
          ownerName: `Bot ${botIdxNum}`,
          slotIndex: slotIdx,
          x: safeSlot.safeX,
          y: safeSlot.safeY,
          z: safeSlot.safeZ,
          trophyId: trophy.id,
          hp: maxSafeHp,
          maxHp: maxSafeHp,
          isOpen: false,
          hasTrophy: true,
          storedForeignTrophies: [],
          resetTimer: 0,
          underAttackTimer: 0,
          shieldTimer: 0,
          refillTimer: 0,
          securityLockStage: 0,
          securityLocksCleared: 0,
          securityLockBotHits: 0,
          enclosureHp: SAFE_ENCLOSURE_CONFIG.maxHp,
          enclosureMaxHp: SAFE_ENCLOSURE_CONFIG.maxHp,
          enclosureBroken: false,
          enclosureRepairTimer: 0,
          enclosureHitTimer: 0,
        };

        this.runtimes.set(botId, createMovementRuntime());
        this.prevPositions.set(botId, { x: validSpawn.x, y: validSpawn.y, z: validSpawn.z });
      }
    }

    this.snapshot.botCount = Object.values(this.snapshot.players).filter((p) => p.isBot).length;
    this.rebuildDynamicCollisionWorld();
  }

  public respawnTrainingBots(): void {
    if (!this.snapshot.trainingMode) return;
    resetBotMemory();
    const bots = Object.values(this.snapshot.players)
      .filter((p) => p.isBot)
      .sort((a, b) => a.slotIndex - b.slotIndex);

    bots.forEach((b, idx) => {
      const spot = TRAINING_BOT_SPOTS[idx % TRAINING_BOT_SPOTS.length];
      const spawnY = groundHeightAt(spot.x, spot.z, 2.0);
      const valid = validateSpawnPosition(spot.x, spawnY, spot.z);
      b.x = valid.x;
      b.y = valid.y;
      b.z = valid.z;
      b.vx = 0;
      b.vy = 0;
      b.vz = 0;
      b.yaw = Math.atan2(valid.x, valid.z - 18.5);
      b.grounded = true;
      b.sliding = false;
      b.slideTimer = 0;
      b.ragdollTimer = 0;
      b.ragdollGetUpTimer = 0;
      b.slipTimer = 0;
      b.slowTimer = 0;
      b.duckStateTimer = 0;
      b.dazedTimer = 0;
      b.abductedTimer = 0;
      b.tangledTimer = 0;
      b.carryingLoot = null;
      this.prevPositions.set(b.id, { x: valid.x, y: valid.y, z: valid.z });
    });

    this.snapshot.hazards = [];
    this.snapshot.droppedLoot = [];
  }

  public grantTrainingItem(playerId: string, itemId: ItemId): void {
    if (!this.snapshot.trainingMode) return;
    const p = this.snapshot.players[playerId];
    if (!p || !p.connected) return;
    p.heldItem = itemId;
    p.heldItemCharges =
      itemId === 'blowtorch' ? SAFE_VAULT_CONFIG.blowtorchCharges : 1;
    pushPlayerNotification(
      this.snapshot,
      p.id,
      'pickup',
      `Equipped: ${ITEMS[itemId].name}`,
      itemId,
      2.0,
    );
  }

  public setTrainingCharacter(playerId: string, skinId: SkinId): void {
    if (!this.snapshot.trainingMode) return;
    const p = this.snapshot.players[playerId];
    if (!p || !p.connected) return;
    const normalized = normalizeSkinId(skinId);
    p.skinId = normalized;
    p.abilityCooldown = 0;
    p.abilityMaxCooldown = getCharacterAbilitySpec(normalized).cooldownSec;
    p.abilityActiveId = null;
    p.abilityActiveTimer = 0;
    p.pickleRollTimer = 0;
    p.rattleBashTimer = 0;
    p.flexGuardTimer = 0;
    p.leapTimer = 0;
    p.invisibleTimer = 0;
    p.ultimateWindupTimer = 0;
    p.ultimateChannelTimer = 0;
    p.ultimateActiveId = null;
    p.ultimateActiveTimer = 0;
    p.animAction = 'none';
    p.animActionTimer = 0;
    p.objective = createCharacterObjectiveProgress(normalized);
    if (this.snapshot.trainingInfiniteCharge) {
      p.objective.unlocked = true;
      p.objective.progressNorm = 1;
    }
  }

  public setTrainingInfiniteCharge(playerId: string, enabled: boolean): void {
    if (!this.snapshot.trainingMode) return;
    this.snapshot.trainingInfiniteCharge = enabled;
    const p = this.snapshot.players[playerId];
    if (enabled && p && p.connected) {
      p.abilityCooldown = 0;
      p.punchCooldown = 0;
      p.objective.unlocked = true;
      p.objective.progressNorm = 1;
    }
  }

  public readyTrainingUltimateAndResetCooldowns(playerId: string): void {
    if (!this.snapshot.trainingMode) return;
    const p = this.snapshot.players[playerId];
    if (!p || !p.connected) return;
    p.abilityCooldown = 0;
    p.punchCooldown = 0;
    p.objective.unlocked = true;
    p.objective.progressNorm = 1;
    p.ultimateWindupTimer = 0;
    p.ultimateChannelTimer = 0;
  }
}
