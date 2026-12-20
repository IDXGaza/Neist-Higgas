import { useCallback, useEffect, useRef, useState } from 'react';
import { GameAssets, loadAllGameAssets } from './assets/assetLoader';
import { soundEngine } from './audio/soundEngine';
import {
  DEFAULT_HUD_SETTINGS,
  DEFAULT_PROFILE,
  DEFAULT_ROOM_SETTINGS,
  LOCKPICK_CONFIG,
  STORAGE_KEYS,
  getCharacterAbilitySpec,
  getCharacterObjectiveSpec,
  normalizeSkinId,
} from './game/constants';
import {
  CollisionWorld,
  STATIC_COLLISION_WORLD,
  buildCollisionWorld,
} from './game/collision';
import {
  PhysicsRuntimeState,
  computeAimAssistSettings,
  computeClientAimAssistTarget,
  createMovementRuntime,
  findGrabbableTarget,
  getSafeSurfaceDistance,
  stepPlayerPhysics,
} from './game/rules';
import { InputManager } from './input/inputManager';
import { PeerMultiplayerManager } from './net/peerManager';
import { ArenaProjectionData, ArenaSceneRenderer, PreMatchCueEvent } from './rendering/arenaScene';
import { PerfSnapshot } from './game/perfProfiler';
import {
  AudioSettings,
  BotBehaviorMode,
  ComicEffectEvent,
  GameSnapshot,
  HudSettings,
  ItemId,
  LobbyPlayer,
  LockpickDebugInfo,
  LockpickProgressCache,
  LockpickZoneBounds,
  MatchResultSummary,
  PlayerProfile,
  PlayerState,
  RoomSettings,
  SkinId,
} from './types/game';
import { LoadingScreen } from './ui/LoadingScreen';
import { MainMenu } from './ui/MainMenu';
import { ProfileModal } from './ui/ProfileModal';
import { CreateRoomModal } from './ui/CreateRoomModal';
import { JoinRoomModal } from './ui/JoinRoomModal';
import { SettingsModal } from './ui/SettingsModal';
import { GameHUD, HudFpsDiag, VisualCritiqueCaptureState } from './ui/GameHUD';
import { PreMatchOverlay } from './ui/PreMatchOverlay';
import { LockpickMinigame } from './ui/LockpickMinigame';
import { VictoryModal } from './ui/VictoryModal';
import { AnimationGallery } from './ui/AnimationGallery';
import { Play, Settings as SettingsIcon, LogOut } from 'lucide-react';

type ScreenPhase = 'loading' | 'title' | 'playing' | 'paused' | 'gameover';
type ActiveModal = 'none' | 'profile' | 'create_room' | 'join_room' | 'settings';

function loadStoredProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.profile);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_PROFILE,
        ...parsed,
        skinId: normalizeSkinId(parsed?.skinId),
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_PROFILE };
}

function loadStoredHud(): HudSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.hud);
    if (raw) {
      const parsed = JSON.parse(raw);
      const rawPct =
        typeof parsed?.autoAimStrengthPct === 'number'
          ? parsed.autoAimStrengthPct
          : parsed?.autoAimStrength === 'low'
            ? 55
            : 100;
      const clampedPct = Math.max(0, Math.min(100, Math.round(rawPct)));
      return {
        ...DEFAULT_HUD_SETTINGS,
        ...parsed,
        autoAimStrengthPct: clampedPct,
        autoAimStrength: 'medium',
        autoAimSnapStyle: 'soft',
        ultimateBtn: parsed?.ultimateBtn ?? DEFAULT_HUD_SETTINGS.ultimateBtn,
        abilityBtn: parsed?.abilityBtn ?? DEFAULT_HUD_SETTINGS.abilityBtn,
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_HUD_SETTINGS };
}

function applyScaledActionAimAssist(
  inp: InputManager,
  targetYaw: number,
  targetPitch: number,
  factor: number,
): void {
  if (factor <= 0) return;
  if (factor >= 0.999) {
    inp.setLookAngles(targetYaw, targetPitch);
    return;
  }
  let dYaw = targetYaw - inp.getYaw();
  while (dYaw > Math.PI) dYaw -= Math.PI * 2;
  while (dYaw < -Math.PI) dYaw += Math.PI * 2;
  const dPitch = targetPitch - inp.getPitch();
  inp.nudgeLookAngles(dYaw * factor, dPitch * factor);
}

export default function App() {
  const [assets, setAssets] = useState<GameAssets | null>(null);
  const [loadPct, setLoadPct] = useState(0);
  const [loadStatus, setLoadStatus] = useState('Initializing manga assets...');

  const [phase, setPhase] = useState<ScreenPhase>('loading');
  const [modal, setModal] = useState<ActiveModal>('none');

  const [profile, setProfile] = useState<PlayerProfile>(loadStoredProfile);
  const [hudSettings, setHudSettings] = useState<HudSettings>(loadStoredHud);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() =>
    soundEngine.getSettings(),
  );

  // Lobby & Match state
  const [roomCode, setRoomCode] = useState<string>('');
  const [roomSettings, setRoomSettings] = useState<RoomSettings>(DEFAULT_ROOM_SETTINGS);
  const [lobbyPlayers, setLobbyPlayers] = useState<LobbyPlayer[]>([]);
  const [joinedRoomCode, setJoinedRoomCode] = useState<string | null>(null);

  const [hudSnapshot, setHudSnapshot] = useState<GameSnapshot | null>(null);
  const [hudProjection, setHudProjection] = useState<ArenaProjectionData | null>(null);
  const [preMatchCue, setPreMatchCue] = useState<PreMatchCueEvent | null>(null);
  const [myId, setMyId] = useState<string>('host');
  const [lockpickTarget, setLockpickTarget] = useState<{
    ownerId: string;
    ownerName: string;
    mode: 'lockpick' | 'security_override';
  } | null>(null);
  const [lockpickDebug, setLockpickDebug] = useState<LockpickDebugInfo | null>(null);
  const [matchSummary, setMatchSummary] = useState<MatchResultSummary | null>(null);
  const [fpsDiag, setFpsDiag] = useState<HudFpsDiag | null>(null);
  const [perfSnapshot, setPerfSnapshot] = useState<PerfSnapshot | null>(null);
  const [activeViewpointLabel, setActiveViewpointLabel] = useState<string | null>(null);
  const [critiqueState, setCritiqueState] = useState<VisualCritiqueCaptureState | null>(null);
  const [isGalleryMode] = useState<boolean>(
    () => new URLSearchParams(window.location.search).get('gallery') === '1',
  );
  const [showGalleryModal, setShowGalleryModal] = useState(false);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<ArenaSceneRenderer | null>(null);
  const peerRef = useRef<PeerMultiplayerManager | null>(null);
  const inputRef = useRef<InputManager | null>(null);

  const phaseRef = useRef<ScreenPhase>(phase);
  phaseRef.current = phase;
  const hudSettingsRef = useRef<HudSettings>(hudSettings);
  hudSettingsRef.current = hudSettings;
  const myIdRef = useRef<string>(myId);
  myIdRef.current = myId;
  const lockpickTargetRef = useRef<{
    ownerId: string;
    ownerName: string;
    mode: 'lockpick' | 'security_override';
  } | null>(lockpickTarget);
  lockpickTargetRef.current = lockpickTarget;
  const lockpickCacheRef = useRef<LockpickProgressCache | null>(null);
  const lockpickProgressRef = useRef<{
    pinsCleared: number;
    zoneBounds?: LockpickZoneBounds;
  }>({ pinsCleared: 0 });
  const lockpickTriggerRef = useRef<((eventTimeMs: number) => void) | null>(null);
  const latestSnapshotRef = useRef<GameSnapshot | null>(null);
  const predictedPlayerRef = useRef<PlayerState | null>(null);
  const prevPredictedPosRef = useRef<{ x: number; y: number; z: number } | null>(null);
  const predAccumRef = useRef<number>(0);
  const collisionWorldRef = useRef<CollisionWorld>(STATIC_COLLISION_WORLD);
  const predictedRuntimeRef = useRef<PhysicsRuntimeState>(createMovementRuntime());
  const lastHudSyncRef = useRef<number>(0);

  const openLockpickSafe = useCallback(
    (ownerId: string, ownerName: string, mode: 'lockpick' | 'security_override' = 'lockpick') => {
      setLockpickTarget({ ownerId, ownerName, mode });
      peerRef.current?.sendLockpickActive(true);
    },
    [],
  );

  const interruptLockpickWithoutConsuming = useCallback(() => {
    const cur = lockpickTargetRef.current;
    if (!cur) return;
    lockpickCacheRef.current = {
      safeOwnerId: cur.ownerId,
      pinsCleared: lockpickProgressRef.current.pinsCleared,
      expiresAtMs: performance.now() + LOCKPICK_CONFIG.interruptPersistSec * 1000,
      zoneBounds: lockpickProgressRef.current.zoneBounds,
    };
    setLockpickTarget(null);
    peerRef.current?.sendLockpickActive(false);
  }, []);

  // Sync document.body.dataset.state & debug collision outline visibility
  useEffect(() => {
    document.body.dataset.state = phase;
    inputRef.current?.setActive(phase === 'playing' && modal === 'none' && !lockpickTarget);
  }, [phase, modal, lockpickTarget]);

  useEffect(() => {
    rendererRef.current?.setDebugCollisionVisible(Boolean(hudSettings.debugOverlay));
    rendererRef.current?.setComfortMode(Boolean(hudSettings.comfortMode));
    rendererRef.current?.setGraphicsPreset(hudSettings.graphicsPreset ?? 'high');
    rendererRef.current?.setAutoQuality(hudSettings.autoQuality ?? true);
    rendererRef.current?.setFpsCap(hudSettings.fpsCap ?? 60);
    rendererRef.current?.setBatterySaver(Boolean(hudSettings.batterySaver));
  }, [
    hudSettings.debugOverlay,
    hudSettings.comfortMode,
    hudSettings.graphicsPreset,
    hudSettings.autoQuality,
    hudSettings.fpsCap,
    hudSettings.batterySaver,
  ]);

  // Pause WebGL scene rendering when game is paused
  useEffect(() => {
    rendererRef.current?.setPaused(phase === 'paused');
  }, [phase]);

  useEffect(() => {
    if (phase !== 'playing' || !hudSettings.showFpsCounter) {
      setFpsDiag(null);
      return;
    }
    const sample = () => {
      const diag = rendererRef.current?.getMapDiagnostics();
      if (diag) {
        setFpsDiag({
          fps: diag.fps,
          drawCalls: diag.drawCalls,
          triangles: diag.triangles,
          vFovDeg: diag.vFovDeg,
          textureMemMB: diag.textureMemMB,
          postFxMs: diag.postFxMs,
          graphicsPreset: diag.graphicsPreset,
        });
      }
    };
    sample();
    const id = window.setInterval(sample, 250);
    return () => window.clearInterval(id);
  }, [phase, hudSettings.showFpsCounter]);

  useEffect(() => {
    if (phase !== 'playing' || !hudSettings.showPerfOverlay) {
      setPerfSnapshot(null);
      return;
    }
    const samplePerf = () => {
      const snap = rendererRef.current?.getPerfSnapshot();
      if (snap) setPerfSnapshot(snap);
    };
    samplePerf();
    const id = window.setInterval(samplePerf, 350);
    return () => window.clearInterval(id);
  }, [phase, hudSettings.showPerfOverlay]);

  const handlePunchOrGrab = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    const inp = inputRef.current;
    const snap = latestSnapshotRef.current;
    const me = snap?.players[myIdRef.current];
    if (!inp || !snap || !me || (me.duckStateTimer ?? 0) > 0) return;

    const aimTuning = computeAimAssistSettings(hudSettingsRef.current.autoAimStrengthPct ?? 100);
    const useAutoAim = hudSettingsRef.current.autoAim && aimTuning.enabled;
    const grab = findGrabbableTarget(me, snap);
    if (grab) {
      soundEngine.play('grab');
      rendererRef.current?.triggerFirstPersonAction('grab');
      rendererRef.current?.triggerJuice(0.25, 0);
    } else {
      if (useAutoAim) {
        const pred = predictedPlayerRef.current;
        const pos = pred ?? me;
        const assist = computeClientAimAssistTarget(
          { x: pos.x, y: pos.y, z: pos.z, yaw: inp.getYaw(), pitch: inp.getPitch() },
          me.id,
          snap,
          { maxRange: 5.2, coneCos: Math.min(0.95, 0.38 + aimTuning.actionConeTighten), includeSafes: true },
        );
        if (assist) {
          applyScaledActionAimAssist(inp, assist.yaw, assist.pitch, aimTuning.actionSnapFactor);
        }
      }
      soundEngine.play('punch');
      rendererRef.current?.triggerFirstPersonAction('punch');
      rendererRef.current?.triggerJuice(0.2, 0.03);
    }

    peerRef.current?.sendPunchOrGrab(
      inp.getYaw(),
      inp.getPitch(),
      useAutoAim && aimTuning.pct >= 80,
    );
  }, []);

  const handleUseItem = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    const inp = inputRef.current;
    const snap = latestSnapshotRef.current;
    const me = snap?.players[myIdRef.current];
    if (!inp || !snap || !me || !me.heldItem || (me.duckStateTimer ?? 0) > 0) return;

    if (me.heldItem === 'lockpick') {
      const nearSafe = Object.values(snap.safes).find(
        (s) =>
          s.ownerId !== me.id &&
          !s.isOpen &&
          Boolean(s.enclosureBroken) &&
          (getSafeSurfaceDistance(me.x, me.z, s) <= 2.4 || Math.hypot(s.x - me.x, s.z - me.z) <= 4.0),
      );
      if (!nearSafe) {
        handlePunchOrGrab();
        return;
      }
      rendererRef.current?.triggerFirstPersonAction('item_aim', 'lockpick');
      if (peerRef.current?.getIsHost()) {
        peerRef.current.sendUseItem(inp.getYaw(), inp.getPitch(), hudSettingsRef.current.autoAim);
      } else {
        openLockpickSafe(nearSafe.ownerId, nearSafe.ownerName);
      }
      return;
    }

    const itemAnim =
      me.heldItem === 'bat' ||
      me.heldItem === 'crowbar' ||
      me.heldItem === 'blowtorch' ||
      me.heldItem === 'shield' ||
      me.heldItem === 'space_boots'
        ? 'item_slam'
        : me.heldItem === 'stethoscope' || me.heldItem === 'emp_jammer'
          ? 'item_aim'
          : 'item_throw';
    rendererRef.current?.triggerFirstPersonAction(itemAnim, me.heldItem);

    if (me.heldItem === 'glue_gun') soundEngine.play('itemGlue');
    else if (me.heldItem === 'shield') soundEngine.play('itemShield');
    else if (me.heldItem === 'banana_peel') soundEngine.play('itemBanana');
    else if (me.heldItem === 'space_boots') soundEngine.play('itemSpaceBoots');
    else if (me.heldItem === 'stethoscope') soundEngine.play('itemStethoscope');
    else if (me.heldItem === 'dynamite') soundEngine.play('itemDynamite');
    else if (me.heldItem === 'decoy_dummy') soundEngine.play('itemDecoy');
    else if (me.heldItem === 'emp_jammer') soundEngine.play('itemStethoscope');
    else if (me.heldItem === 'bat' || me.heldItem === 'crowbar' || me.heldItem === 'blowtorch') {
      soundEngine.play('itemBat');
      rendererRef.current?.triggerJuice(0.55, 0.045);
    }

    const aimTuning = computeAimAssistSettings(hudSettingsRef.current.autoAimStrengthPct ?? 100);
    const useAutoAim = hudSettingsRef.current.autoAim && aimTuning.enabled;
    if (
      useAutoAim &&
      me.heldItem !== 'shield' &&
      me.heldItem !== 'space_boots' &&
      me.heldItem !== 'stethoscope'
    ) {
      const pred = predictedPlayerRef.current;
      const pos = pred ?? me;
      const isMelee =
        me.heldItem === 'bat' || me.heldItem === 'crowbar' || me.heldItem === 'blowtorch';
      const assist = computeClientAimAssistTarget(
        { x: pos.x, y: pos.y, z: pos.z, yaw: inp.getYaw(), pitch: inp.getPitch() },
        me.id,
        snap,
        {
          maxRange: isMelee ? 5.2 : 19,
          coneCos: Math.min(0.95, 0.48 + aimTuning.actionConeTighten),
          includeSafes: true,
        },
      );
      if (assist) {
        applyScaledActionAimAssist(inp, assist.yaw, assist.pitch, aimTuning.actionSnapFactor);
      }
    }

    peerRef.current?.sendUseItem(
      inp.getYaw(),
      inp.getPitch(),
      useAutoAim && aimTuning.pct >= 80,
    );
  }, [handlePunchOrGrab]);

  const handlePrimaryAction = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    const inp = inputRef.current;
    const snap = latestSnapshotRef.current;
    const me = snap?.players[myIdRef.current];
    if (!inp || !snap || !me) return;

    const grab = findGrabbableTarget(me, snap);
    if (grab) {
      handlePunchOrGrab();
      return;
    }
    if (me.heldItem) {
      handleUseItem();
      return;
    }
    handlePunchOrGrab();
  }, [handlePunchOrGrab, handleUseItem]);

  const handleDiscardItem = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    soundEngine.play('discard');
    peerRef.current?.sendDiscardItem();
  }, []);

  const handleActivateUltimate = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    const me = latestSnapshotRef.current?.players[myIdRef.current];
    if ((me?.duckStateTimer ?? 0) > 0) return;
    soundEngine.play('uiClick');
    rendererRef.current?.triggerFirstPersonAction('ult_windup');
    peerRef.current?.sendActivateUltimate();
  }, []);

  const handleActivateAbility = useCallback(() => {
    if (phaseRef.current !== 'playing' || lockpickTargetRef.current) return;
    const snap = latestSnapshotRef.current;
    const me = snap?.players[myIdRef.current];
    if ((me?.duckStateTimer ?? 0) > 0) return;
    const inp = inputRef.current;
    if (!inp) return;
    const aimTuning = computeAimAssistSettings(hudSettingsRef.current.autoAimStrengthPct ?? 100);
    const useAutoAim = hudSettingsRef.current.autoAim && aimTuning.enabled;
    if (
      useAutoAim &&
      snap &&
      me &&
      (me.skinId === 'char_3' || me.skinId === 'char_7' || me.skinId === 'char_1')
    ) {
      const pred = predictedPlayerRef.current;
      const pos = pred ?? me;
      const assist = computeClientAimAssistTarget(
        { x: pos.x, y: pos.y, z: pos.z, yaw: inp.getYaw(), pitch: inp.getPitch() },
        me.id,
        snap,
        {
          maxRange: me.skinId === 'char_7' ? 10.5 : 14,
          coneCos: Math.min(0.95, 0.42 + aimTuning.actionConeTighten),
          includeSafes: false,
        },
      );
      if (assist) {
        applyScaledActionAimAssist(inp, assist.yaw, assist.pitch, aimTuning.actionSnapFactor);
      }
    }
    const triggered = peerRef.current?.sendActivateAbility(
      inp.getYaw(),
      inp.getPitch(),
      useAutoAim && aimTuning.pct >= 80,
    );
    if (triggered) {
      soundEngine.play('abilityUse');
      rendererRef.current?.triggerFirstPersonAction('ability');
    }
  }, []);

  const handlePauseToggle = useCallback(() => {
    if (phaseRef.current === 'playing') {
      setPhase('paused');
      soundEngine.stopMusic();
    } else if (phaseRef.current === 'paused') {
      setModal('none');
      setPhase('playing');
      soundEngine.startMusic();
    }
  }, []);

  // Initialize InputManager and PeerMultiplayerManager once
  useEffect(() => {
    const input = new InputManager({
      onPunchOrGrab: handlePunchOrGrab,
      onUseItem: handlePrimaryAction,
      onPauseToggle: handlePauseToggle,
      onActivateAbility: handleActivateAbility,
    });
    inputRef.current = input;

    const peer = new PeerMultiplayerManager({
      onLobbyUpdate: (players, settings, assignedId, code) => {
        setLobbyPlayers(players);
        setRoomSettings(settings);
        setMyId(assignedId);
        myIdRef.current = assignedId;
        setRoomCode(code);
        if (!peer.getIsHost()) {
          setJoinedRoomCode(code);
        }
      },
      onMatchStart: (initialSnap, assignedId) => {
        setMyId(assignedId);
        myIdRef.current = assignedId;
        latestSnapshotRef.current = initialSnap;
        collisionWorldRef.current = buildCollisionWorld(Object.values(initialSnap.safes));
        predictedRuntimeRef.current = createMovementRuntime();
        predAccumRef.current = 0;
        const me = initialSnap.players[assignedId];
        if (me) {
          predictedPlayerRef.current = { ...me };
          prevPredictedPosRef.current = { x: me.x, y: me.y, z: me.z };
          input.setLookAngles(me.yaw, me.pitch);
        }
        setHudSnapshot({ ...initialSnap });
        setPreMatchCue(null);
        setMatchSummary(null);
        setLockpickTarget(null);
        setModal('none');
        setPhase('playing');
        rendererRef.current?.setMode('playing');
        rendererRef.current?.setDebugCollisionVisible(Boolean(hudSettingsRef.current.debugOverlay));
        rendererRef.current?.setComfortMode(Boolean(hudSettingsRef.current.comfortMode));
        rendererRef.current?.setClockOffsetMs(peer.getClockOffsetMs());
        rendererRef.current?.updateSnapshot(initialSnap, assignedId);
        soundEngine.startMusic();
      },
      onSnapshot: (snap) => {
        const prev = latestSnapshotRef.current;
        const mePrev = prev?.players[myIdRef.current];
        const meNow = snap.players[myIdRef.current];

        latestSnapshotRef.current = snap;
        if (prev) {
          const prevKeys = Object.keys(prev.safes);
          const snapKeys = Object.keys(snap.safes);
          let needsCollisionRebuild = prevKeys.length !== snapKeys.length;
          if (!needsCollisionRebuild) {
            for (const key of snapKeys) {
              if (Boolean(prev.safes[key]?.enclosureBroken) !== Boolean(snap.safes[key]?.enclosureBroken)) {
                needsCollisionRebuild = true;
                break;
              }
            }
          }
          if (needsCollisionRebuild) {
            collisionWorldRef.current = buildCollisionWorld(Object.values(snap.safes));
          }
        }
        rendererRef.current?.setClockOffsetMs(peer.getClockOffsetMs());
        rendererRef.current?.updateSnapshot(snap, myIdRef.current);

        // Smooth client reconciliation + immediate velocity/ground sync on ragdoll, slip, or knockback launch
        if (meNow && predictedPlayerRef.current) {
          const pred = predictedPlayerRef.current;
          const nowRagdolled = meNow.ragdollTimer > 0 || meNow.slipTimer > 0;
          const prevRagdolled = Boolean(mePrev && (mePrev.ragdollTimer > 0 || mePrev.slipTimer > 0));
          const justLaunchedUp =
            meNow.vy > 7.5 && !meNow.grounded && (!mePrev || mePrev.vy <= 4.0);

          if ((nowRagdolled && !prevRagdolled) || justLaunchedUp) {
            pred.x = meNow.x;
            pred.y = meNow.y;
            pred.z = meNow.z;
            pred.vx = meNow.vx;
            pred.vy = meNow.vy;
            pred.vz = meNow.vz;
            pred.grounded = meNow.grounded;
            pred.sliding = false;
            pred.ragdollReason = meNow.ragdollReason;
            pred.ragdollVx = meNow.ragdollVx;
            pred.ragdollVy = meNow.ragdollVy;
            pred.ragdollVz = meNow.ragdollVz;
            pred.slipElapsed = meNow.slipElapsed ?? 0;
            if (prevPredictedPosRef.current) {
              prevPredictedPosRef.current.x = meNow.x;
              prevPredictedPosRef.current.y = meNow.y;
              prevPredictedPosRef.current.z = meNow.z;
            }
          } else {
            const dist = Math.hypot(pred.x - meNow.x, pred.z - meNow.z);
            const dy = Math.abs(pred.y - meNow.y);
            if (dist > 0.14 || dy > 0.18) {
              const blend = nowRagdolled ? 0.65 : dist > 4.0 ? 0.35 : 0.22;
              const prevPred = prevPredictedPosRef.current;
              const dx = (meNow.x - pred.x) * blend;
              const dyCorr = (meNow.y - pred.y) * blend;
              const dz = (meNow.z - pred.z) * blend;
              pred.x += dx;
              pred.y += dyCorr;
              pred.z += dz;
              if (prevPred) {
                prevPred.x += dx;
                prevPred.y += dyCorr;
                prevPred.z += dz;
              }
            }
            if (nowRagdolled) {
              pred.vx = meNow.vx;
              pred.vy = meNow.vy;
              pred.vz = meNow.vz;
              pred.grounded = meNow.grounded;
              pred.ragdollReason = meNow.ragdollReason;
              pred.ragdollVx = meNow.ragdollVx;
              pred.ragdollVy = meNow.ragdollVy;
              pred.ragdollVz = meNow.ragdollVz;
            }
          }
          pred.carryingLoot = meNow.carryingLoot;
          pred.heldItem = meNow.heldItem;
          pred.heldItemCharges = meNow.heldItemCharges;
          pred.speedBoostTimer = meNow.speedBoostTimer;
          pred.spaceBootsTimer = meNow.spaceBootsTimer;
          pred.slowTimer = meNow.slowTimer;
          pred.slipTimer = meNow.slipTimer;
          pred.slideCount = meNow.slideCount;
          pred.ragdollTimer = meNow.ragdollTimer;
          pred.ragdollGetUpTimer = meNow.ragdollGetUpTimer;
          pred.ragdollGetUpDuration = meNow.ragdollGetUpDuration;
          pred.getUpVariant = meNow.getUpVariant;
          pred.ragdollImmunityTimer = meNow.ragdollImmunityTimer;
          pred.ultimateWindupTimer = meNow.ultimateWindupTimer;
          pred.ultimateChannelTimer = meNow.ultimateChannelTimer;
          pred.ultimateActiveId = meNow.ultimateActiveId;
          pred.ultimateActiveTimer = meNow.ultimateActiveTimer;
          pred.tangledTimer = meNow.tangledTimer;
          pred.duckStateTimer = meNow.duckStateTimer;
          pred.duckFadeTimer = meNow.duckFadeTimer;
          pred.dazedTimer = meNow.dazedTimer;
          pred.abductedTimer = meNow.abductedTimer;
          pred.invisibleTimer = meNow.invisibleTimer;
          pred.skinId = meNow.skinId;
          pred.objective = meNow.objective;
          pred.abilityCooldown = meNow.abilityCooldown;
          pred.abilityMaxCooldown = meNow.abilityMaxCooldown;
          pred.abilityActiveId = meNow.abilityActiveId;
          pred.abilityActiveTimer = meNow.abilityActiveTimer;
          pred.pickleRollTimer = meNow.pickleRollTimer;
          pred.rattleBashTimer = meNow.rattleBashTimer;
          pred.flexGuardTimer = meNow.flexGuardTimer;
          pred.leapTimer = meNow.leapTimer;
          pred.leapStartX = meNow.leapStartX;
          pred.leapStartY = meNow.leapStartY;
          pred.leapStartZ = meNow.leapStartZ;
          pred.leapEndX = meNow.leapEndX;
          pred.leapEndY = meNow.leapEndY;
          pred.leapEndZ = meNow.leapEndZ;
          pred.lockpickActive = meNow.lockpickActive;
        }

        // Auto-cancel lockpick WITHOUT consuming item if player walks away, jumps, gets hit, or safe opens
        const activeLock = lockpickTargetRef.current;
        if (activeLock && meNow) {
          const safe = snap.safes[activeLock.ownerId];
          const px = predictedPlayerRef.current?.x ?? meNow.x;
          const pz = predictedPlayerRef.current?.z ?? meNow.z;
          const grounded = predictedPlayerRef.current?.grounded ?? meNow.grounded;
          const dist = safe ? Math.hypot(safe.x - px, safe.z - pz) : 999;
          const missingLockpick = activeLock.mode === 'lockpick' && meNow.heldItem !== 'lockpick';
          const clearedOverrideLock =
            activeLock.mode === 'security_override' && (safe?.securityLockStage ?? 0) === 0;
          const interrupted =
            !safe ||
            safe.isOpen ||
            safe.shieldTimer > 0 ||
            missingLockpick ||
            clearedOverrideLock ||
            dist > LOCKPICK_CONFIG.maxCancelDist ||
            !grounded ||
            meNow.ragdollTimer > 0 ||
            meNow.slipTimer > 0 ||
            meNow.hitFlashTimer > 0.1 ||
            (meNow.dazedTimer ?? 0) > 0 ||
            (meNow.duckStateTimer ?? 0) > 0 ||
            (meNow.abductedTimer ?? 0) > 0;
          if (interrupted) {
            interruptLockpickWithoutConsuming();
          }
        }

        // Trigger SFX on discrete changes
        let forceHudSync = false;
        if (mePrev && meNow) {
          if (!mePrev.heldItem && meNow.heldItem) {
            soundEngine.play('pickup');
            forceHudSync = true;
          }
          if (mePrev.heldItem !== meNow.heldItem || mePrev.heldItemCharges !== meNow.heldItemCharges) {
            forceHudSync = true;
          }
          if (!mePrev.carryingLoot && meNow.carryingLoot) {
            soundEngine.play('grab');
            forceHudSync = true;
          }
          if (mePrev.deliveriesCount < meNow.deliveriesCount) {
            soundEngine.play('deliver');
            forceHudSync = true;
          }
          if (
            mePrev.objective.progressNorm !== meNow.objective.progressNorm ||
            mePrev.objective.unlocked !== meNow.objective.unlocked
          ) {
            forceHudSync = true;
          }
          if (meNow.slipTimer > 0 && mePrev.slipTimer <= 0) {
            soundEngine.play('slip');
          }
          if ((meNow.duckStateTimer ?? 0) > 0 && (mePrev.duckStateTimer ?? 0) <= 0) {
            soundEngine.play('quack');
            forceHudSync = true;
          }
          if ((meNow.spaceBootsTimer ?? 0) > 0 && (meNow.spaceBootsTimer ?? 0) <= 1.5 && (mePrev.spaceBootsTimer ?? 0) > 1.5) {
            soundEngine.play('spaceBootsWarn');
          }
          if (meNow.vy >= 20 && !meNow.grounded && mePrev.grounded && !predictedRuntimeRef.current.trampolineCooldownTimer) {
            soundEngine.play('trampoline');
          }
        }

        if (
          prev &&
          (prev.botBehavior !== snap.botBehavior ||
            prev.botCount !== snap.botCount ||
            prev.trainingInfiniteCharge !== snap.trainingInfiniteCharge ||
            mePrev?.skinId !== meNow?.skinId)
        ) {
          forceHudSync = true;
        }

        const now = performance.now();
        if (forceHudSync || now - lastHudSyncRef.current >= 100) {
          lastHudSyncRef.current = now;
          setHudSnapshot({ ...snap });
        }
      },
      onFx: (fx: ComicEffectEvent) => {
        rendererRef.current?.spawnComicFx(fx);
        if (fx.kind === 'pow') {
          soundEngine.play('hit');
          rendererRef.current?.triggerJuice(0.42, 0.045);
        } else if (fx.kind === 'bam') {
          if (fx.scale >= 2.5) {
            soundEngine.play('explosion');
            rendererRef.current?.triggerJuice(0.85, 0.06);
          } else {
            soundEngine.play('boxBreak');
            rendererRef.current?.triggerJuice(0.28, 0.02);
          }
        } else if (fx.kind === 'sparks') {
          soundEngine.play('safeHit');
        }
      },
      onMatchEnd: (summary) => {
        soundEngine.stopMusic();
        soundEngine.play('victory');
        setLockpickTarget(null);
        setMatchSummary(summary);
        setPhase('gameover');
        rendererRef.current?.setMode('title');
      },
      onError: () => {
        // Handled per promise in JoinRoomModal
      },
      onHostDisconnected: () => {
        soundEngine.stopMusic();
        setLockpickTarget(null);
        setMatchSummary({
          winnerId: '',
          winnerName: 'Match Ended',
          winnerSkinId: 'char_1',
          winnerSlotIndex: 0,
          reason: 'host_left',
          trophiesToWin: roomSettings.trophiesToWin,
          standings: [],
        });
        setPhase('gameover');
        rendererRef.current?.setMode('title');
      },
      onTriggerLockpick: (safeOwnerId, mode) => {
        const snap = latestSnapshotRef.current;
        const safe = snap?.safes[safeOwnerId];
        openLockpickSafe(safeOwnerId, safe?.ownerName ?? 'Rival', mode);
      },
    });
    peerRef.current = peer;

    return () => {
      input.dispose();
      peer.cleanup();
      soundEngine.stopMusic();
    };
  }, [
    handlePrimaryAction,
    handlePauseToggle,
    handleActivateAbility,
    interruptLockpickWithoutConsuming,
    openLockpickSafe,
  ]);

  // Load / Slice / Cache Assets on boot
  useEffect(() => {
    let active = true;
    loadAllGameAssets((pct, label) => {
      if (!active) return;
      setLoadPct(pct);
      setLoadStatus(label);
    }).then((loaded) => {
      if (!active) return;
      setAssets(loaded);
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1' || params.get('training') === '1') {
        setPhase('playing');
      } else {
        setPhase('title');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Mount Three.js WebGLRenderer once assets are ready (skipped in hidden ?gallery=1 mode)
  useEffect(() => {
    if (!assets || !canvasMountRef.current || isGalleryMode) return;

    const FIXED_DT = 1 / 60;
    const sceneRenderer = new ArenaSceneRenderer(
      canvasMountRef.current,
      assets,
      (dt) => {
      if (phaseRef.current !== 'playing') return;
      const inp = inputRef.current;
      const peer = peerRef.current;
      if (!inp || !peer) return;

      const snap = latestSnapshotRef.current;
      const pred = predictedPlayerRef.current;
      const meSnap = snap?.players[myIdRef.current];
      if (
        snap?.matchPhase === 'playing' &&
        hudSettingsRef.current.autoAim &&
        !lockpickTargetRef.current &&
        meSnap &&
        meSnap.ragdollTimer <= 0 &&
        meSnap.slipTimer <= 0 &&
        (meSnap.duckStateTimer ?? 0) <= 0
      ) {
        const aimTuning = computeAimAssistSettings(hudSettingsRef.current.autoAimStrengthPct ?? 100);
        if (aimTuning.enabled) {
          const pos = pred ?? meSnap;
          const assist = computeClientAimAssistTarget(
            { x: pos.x, y: pos.y, z: pos.z, yaw: inp.getYaw(), pitch: inp.getPitch() },
            meSnap.id,
            snap,
            { maxRange: 22, coneCos: aimTuning.trackConeCos, includeSafes: false },
          );
          if (assist) {
            let dYaw = assist.yaw - inp.getYaw();
            while (dYaw > Math.PI) dYaw -= Math.PI * 2;
            while (dYaw < -Math.PI) dYaw += Math.PI * 2;
            const dPitch = assist.pitch - inp.getPitch();
            const factor = 1 - Math.exp(-aimTuning.baseRate * Math.min(dt, 0.05));
            inp.nudgeLookAngles(dYaw * factor, dPitch * factor * 0.75);
          }
        }
      }

      const sample = inp.sampleInput(true);
      peer.sendInput(sample);

      // Fixed 60Hz client-side prediction (locked during pre-match countdown & ultimate cutscenes)
      if (pred) {
        if (!prevPredictedPosRef.current) {
          prevPredictedPosRef.current = { x: pred.x, y: pred.y, z: pred.z };
        }
        const canPredictMovement = snap?.matchPhase === 'playing';
        if (canPredictMovement) {
          predAccumRef.current = Math.min(predAccumRef.current + dt, 0.12);

          let firstSubstep = true;
          while (predAccumRef.current >= FIXED_DT) {
            prevPredictedPosRef.current.x = pred.x;
            prevPredictedPosRef.current.y = pred.y;
            prevPredictedPosRef.current.z = pred.z;

            const stepInput = firstSubstep
              ? sample
              : { ...sample, jumpPressed: false, slidePressed: false };
            firstSubstep = false;

            const events = stepPlayerPhysics(
              pred,
              stepInput,
              FIXED_DT,
              predictedRuntimeRef.current,
              collisionWorldRef.current,
            );
            if (events.jumped) soundEngine.play('jump');
            if (events.slideStarted) soundEngine.play('slide');
            if (events.trampolineBounced) soundEngine.play('trampoline');

            predAccumRef.current -= FIXED_DT;
          }
        } else {
          predAccumRef.current = 0;
        }

        const alpha = canPredictMovement ? predAccumRef.current / FIXED_DT : 1;
        const prevPos = prevPredictedPosRef.current;
        sceneRenderer.setLocalPrediction({
          x: prevPos.x + (pred.x - prevPos.x) * alpha,
          y: prevPos.y + (pred.y - prevPos.y) * alpha,
          z: prevPos.z + (pred.z - prevPos.z) * alpha,
          vx: pred.vx,
          vz: pred.vz,
          yaw: sample.yaw,
          pitch: sample.pitch,
          grounded: pred.grounded,
          sliding: pred.sliding,
          sprinting: pred.sprinting,
        });
      }
    },
    (proj) => {
      setHudProjection(proj);
    },
    (cue) => {
      setPreMatchCue(cue);
    });
    sceneRenderer.setDebugCollisionVisible(Boolean(hudSettingsRef.current.debugOverlay));
    sceneRenderer.setComfortMode(Boolean(hudSettingsRef.current.comfortMode));
    sceneRenderer.setGraphicsPreset(hudSettingsRef.current.graphicsPreset ?? 'high');
    sceneRenderer.setAutoQuality(hudSettingsRef.current.autoQuality ?? true);
    sceneRenderer.setFpsCap(hudSettingsRef.current.fpsCap ?? 60);
    sceneRenderer.setBatterySaver(Boolean(hudSettingsRef.current.batterySaver));
    sceneRenderer.setPaused(phaseRef.current === 'paused');

    rendererRef.current = sceneRenderer;

    const params = new URLSearchParams(window.location.search);
    if (params.get('training') === '1') {
      peerRef.current?.startTrainingSession(profile, DEFAULT_ROOM_SETTINGS, (safeOwnerId, mode) => {
        const snap = latestSnapshotRef.current;
        const safe = snap?.safes[safeOwnerId];
        openLockpickSafe(safeOwnerId, safe?.ownerName ?? 'Rival', mode ?? 'lockpick');
      });
    } else if (params.get('autostart') === '1') {
      peerRef.current?.startSoloQuickMatch(profile, DEFAULT_ROOM_SETTINGS, (safeOwnerId, mode) => {
        const snap = latestSnapshotRef.current;
        const safe = snap?.safes[safeOwnerId];
        openLockpickSafe(safeOwnerId, safe?.ownerName ?? 'Rival', mode ?? 'lockpick');
      });
    } else {
      sceneRenderer.setMode('title');
    }

    return () => {
      sceneRenderer.dispose();
      rendererRef.current = null;
    };
    // Mount WebGL once after assets load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assets]);

  const handleSaveProfile = (next: PlayerProfile) => {
    setProfile(next);
    try {
      localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(next));
    } catch {
      // ignore
    }
    peerRef.current?.updateMyProfile(next);
  };

  const handleUpdateHud = (next: HudSettings) => {
    setHudSettings(next);
    try {
      localStorage.setItem(STORAGE_KEYS.hud, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleUpdateAudio = (next: AudioSettings) => {
    const saved = soundEngine.updateSettings(next);
    setAudioSettings(saved);
  };

  const handleOpenCreateRoom = async () => {
    setModal('create_room');
    await peerRef.current?.createHostRoom(profile, roomSettings);
  };

  const handleStartHostMatch = () => {
    peerRef.current?.startHostMatch((safeOwnerId, mode) => {
      const snap = latestSnapshotRef.current;
      const safe = snap?.safes[safeOwnerId];
      openLockpickSafe(safeOwnerId, safe?.ownerName ?? 'Rival', mode ?? 'lockpick');
    });
  };

  const handleStartTraining = () => {
    peerRef.current?.startTrainingSession(profile, DEFAULT_ROOM_SETTINGS, (safeOwnerId, mode) => {
      const snap = latestSnapshotRef.current;
      const safe = snap?.safes[safeOwnerId];
      openLockpickSafe(safeOwnerId, safe?.ownerName ?? 'Rival', mode ?? 'lockpick');
    });
  };

  const handleLeaveMatch = () => {
    soundEngine.stopMusic();
    peerRef.current?.cleanup();
    setLockpickTarget(null);
    setMatchSummary(null);
    setHudSnapshot(null);
    setJoinedRoomCode(null);
    setCritiqueState(null);
    setActiveViewpointLabel(null);
    rendererRef.current?.applyViewpoint(null);
    setModal('none');
    setPhase('title');
    rendererRef.current?.setMode('title');
  };

  const handleCycleConceptShot = useCallback(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const count = renderer.getViewpointCount();
    const cur = renderer.getCurrentViewpoint();
    if (!cur) {
      renderer.applyViewpoint(0);
    } else {
      const diag = renderer.getMapDiagnostics();
      const nextIdx = (diag.viewpointIndex ?? -1) + 1;
      if (nextIdx >= count) {
        renderer.applyViewpoint(null);
      } else {
        renderer.applyViewpoint(nextIdx);
      }
    }
    const nextVp = renderer.getCurrentViewpoint();
    setActiveViewpointLabel(nextVp ? nextVp.label : null);
  }, []);

  const handleResetLiveCamera = useCallback(() => {
    rendererRef.current?.applyViewpoint(null);
    setActiveViewpointLabel(null);
  }, []);

  const handleCaptureAndCritique = useCallback(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const capture = renderer.captureCurrentFramePng();
    const diagnostics = renderer.getMapDiagnostics();
    setCritiqueState({
      dataUrl: capture.dataUrl,
      width: capture.width,
      height: capture.height,
      viewpointLabel: capture.viewpoint?.label ?? 'Live Player Camera',
      metrics: capture.metrics,
      diagnostics,
      flickerReport: null,
      aiLoading: false,
      aiError: null,
      aiResult: null,
    });
  }, []);

  const handleStepConceptShot = useCallback(
    (delta: number) => {
      const renderer = rendererRef.current;
      if (!renderer) return;
      const count = renderer.getViewpointCount();
      const diag = renderer.getMapDiagnostics();
      const curIdx = diag.viewpointIndex ?? -1;
      const nextIdx = (((curIdx + delta) % count) + count) % count;
      renderer.applyViewpoint(nextIdx);
      const nextVp = renderer.getCurrentViewpoint();
      setActiveViewpointLabel(nextVp ? nextVp.label : null);
      const capture = renderer.captureCurrentFramePng();
      const diagnostics = renderer.getMapDiagnostics();
      setCritiqueState({
        dataUrl: capture.dataUrl,
        width: capture.width,
        height: capture.height,
        viewpointLabel: capture.viewpoint?.label ?? 'Live Player Camera',
        metrics: capture.metrics,
        diagnostics,
        flickerReport: null,
        aiLoading: false,
        aiError: null,
        aiResult: null,
      });
    },
    [],
  );

  const handleRunFlickerCheck = useCallback(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const report = renderer.runCatwalkFlickerCheck();
    setCritiqueState((prev) => (prev ? { ...prev, flickerReport: report } : prev));
  }, []);

  const handleRunAiCritique = useCallback(async () => {
    let payload: VisualCritiqueCaptureState | null = null;
    setCritiqueState((prev) => {
      payload = prev;
      return prev ? { ...prev, aiLoading: true, aiError: null } : prev;
    });
    if (!payload) return;
    const snapPayload = payload as VisualCritiqueCaptureState;
    try {
      const res = await fetch('/api/critique-visuals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: snapPayload.dataUrl,
          viewpointLabel: snapPayload.viewpointLabel,
          metrics: {
            ...snapPayload.metrics,
            vFovDeg: snapPayload.diagnostics.vFovDeg,
            drawCalls: snapPayload.diagnostics.drawCalls,
            triangles: snapPayload.diagnostics.triangles,
            textureMemMB: snapPayload.diagnostics.textureMemMB,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setCritiqueState((prev) =>
          prev
            ? {
                ...prev,
                aiLoading: false,
                aiError: typeof json?.error === 'string' ? json.error : `HTTP ${res.status}`,
              }
            : prev,
        );
        return;
      }
      setCritiqueState((prev) =>
        prev
          ? {
              ...prev,
              aiLoading: false,
              aiError: null,
              aiResult: json,
            }
          : prev,
      );
    } catch (err) {
      setCritiqueState((prev) =>
        prev
          ? {
              ...prev,
              aiLoading: false,
              aiError: err instanceof Error ? err.message : 'Network error during critique.',
            }
          : prev,
      );
    }
  }, []);

  if (isGalleryMode && assets) {
    return <AnimationGallery assets={assets} />;
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#12131f]">
      {/* Isolated WebGL Canvas Container */}
      <div ref={canvasMountRef} data-testid="arena-canvas-container" className="fixed inset-0 z-0" />

      {(!assets || phase === 'loading') && (
        <LoadingScreen progress={loadPct} status={loadStatus} />
      )}

      {assets && phase === 'title' && (
        <MainMenu
          profile={profile}
          assets={assets}
          muted={audioSettings.muted}
          onToggleMute={() => handleUpdateAudio({ ...audioSettings, muted: !audioSettings.muted })}
          onOpenSettings={() => setModal('settings')}
          onOpenProfile={() => setModal('profile')}
          onCreateRoom={handleOpenCreateRoom}
          onStartTraining={handleStartTraining}
          onEnterRoomCode={() => {
            setJoinedRoomCode(null);
            setModal('join_room');
          }}
        />
      )}

      {assets && phase === 'playing' && hudSnapshot && (
        <PreMatchOverlay
          snapshot={hudSnapshot}
          myId={myId}
          assets={assets}
          hudSettings={hudSettings}
          lastCue={preMatchCue}
        />
      )}

      {assets && phase === 'playing' && hudSnapshot && inputRef.current && (
        <GameHUD
          snapshot={hudSnapshot}
          myId={myId}
          assets={assets}
          hudSettings={hudSettings}
          fpsDiag={fpsDiag}
          perfSnapshot={perfSnapshot}
          muted={audioSettings.muted}
          inputManager={inputRef.current}
          projection={hudProjection}
          lockpickActive={Boolean(lockpickTarget)}
          lockpickDebug={lockpickDebug}
          activeViewpointLabel={activeViewpointLabel}
          critiqueState={critiqueState}
          onToggleMute={() => handleUpdateAudio({ ...audioSettings, muted: !audioSettings.muted })}
          onOpenSettings={() => setModal('settings')}
          onPause={() => {
            setPhase('paused');
            soundEngine.stopMusic();
          }}
          onPrimaryAction={handlePrimaryAction}
          onPunchOrGrab={handlePunchOrGrab}
          onLockpickPickPress={(ts) => lockpickTriggerRef.current?.(ts)}
          onDiscardItem={handleDiscardItem}
          onActivateUltimate={handleActivateUltimate}
          onActivateAbility={handleActivateAbility}
          onCycleConceptShot={handleCycleConceptShot}
          onStepConceptShot={handleStepConceptShot}
          onResetLiveCamera={handleResetLiveCamera}
          onCaptureAndCritique={handleCaptureAndCritique}
          onRunFlickerCheck={handleRunFlickerCheck}
          onRunAiCritique={handleRunAiCritique}
          onCloseCritique={() => setCritiqueState(null)}
          onTrainingBotBehavior={(behavior: BotBehaviorMode) =>
            peerRef.current?.setTrainingBotBehavior(behavior)
          }
          onTrainingBotCount={(count: number) => peerRef.current?.setTrainingBotCount(count)}
          onTrainingRespawnBots={() => peerRef.current?.respawnTrainingBots()}
          onTrainingGrantItem={(itemId: ItemId) => peerRef.current?.grantTrainingItem(itemId)}
          onTrainingChangeCharacter={(skinId: SkinId) =>
            peerRef.current?.setTrainingCharacter(skinId)
          }
          onTrainingToggleInfiniteCharge={(enabled: boolean) =>
            peerRef.current?.setTrainingInfiniteCharge(enabled)
          }
          onTrainingReadyUlt={() => peerRef.current?.readyTrainingUltimateAndResetCooldowns()}
        />
      )}

      {/* Lockpick & Security Override Minigame */}
      {phase === 'playing' && lockpickTarget && hudSnapshot?.players[myId] && (
        <LockpickMinigame
          safeOwnerId={lockpickTarget.ownerId}
          safeOwnerName={lockpickTarget.ownerName}
          skinId={hudSnapshot.players[myId].skinId}
          mode={lockpickTarget.mode}
          pinsRequired={
            lockpickTarget.mode === 'security_override' ? 1 : LOCKPICK_CONFIG.pinsCount
          }
          initialCache={lockpickCacheRef.current}
          pickTriggerRef={lockpickTriggerRef}
          onProgressChange={(prog) => {
            lockpickProgressRef.current = prog;
          }}
          onDebugSample={setLockpickDebug}
          onComplete={(success) => {
            peerRef.current?.sendLockpickActive(false);
            if (success) {
              lockpickCacheRef.current = null;
              peerRef.current?.sendLockpickResult(lockpickTarget.ownerId, true);
            }
            setLockpickTarget(null);
          }}
        />
      )}

      {/* In-Game Pause Modal */}
      {phase === 'paused' && modal === 'none' && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-label="Game Paused"
        >
          <div className="manga-panel w-full max-w-sm rounded-2xl p-6 text-center space-y-3">
            <h2 className="manga-title-text text-4xl text-yellow-400 mb-1">PAUSED</h2>
            {hudSnapshot?.players[myId] && (() => {
              const p = hudSnapshot.players[myId];
              const spec = getCharacterObjectiveSpec(p.skinId);
              const abSpec = getCharacterAbilitySpec(p.skinId);
              return (
                <div
                  data-testid="pause-objective-card"
                  className="bg-purple-50 border-3 border-[#111118] rounded-xl p-3 text-left space-y-1"
                >
                  <div className="text-[11px] font-black text-cyan-800">
                    ABILITY: {abSpec.name} ({abSpec.cooldownSec}s) · PASSIVE: {abSpec.passiveName}
                  </div>
                  <div className="flex items-center justify-between text-xs font-black text-purple-800 pt-1 border-t border-purple-200">
                    <span>OBJECTIVE: {spec.name}</span>
                    <span>{p.objective.fractionText}</span>
                  </div>
                  <div className="text-xs font-bold text-slate-700">{spec.description}</div>
                  <div className="text-[11px] font-black text-rose-700 pt-1 border-t border-purple-200">
                    ULTIMATE: {spec.ultName} — {spec.ultDescription}
                  </div>
                </div>
              );
            })()}
            <button
              type="button"
              onClick={() => {
                soundEngine.play('uiClick');
                setPhase('playing');
                soundEngine.startMusic();
              }}
              className="manga-btn w-full bg-emerald-400 text-[#111118] py-3 rounded-xl font-black text-lg flex items-center justify-center gap-2"
            >
              <Play className="w-5 h-5 fill-current" />
              {hudSnapshot?.trainingMode ? 'Resume Training' : 'Resume Match'}
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.play('uiClick');
                setModal('settings');
              }}
              className="manga-btn w-full bg-yellow-300 text-[#111118] py-3 rounded-xl font-black text-lg flex items-center justify-center gap-2"
            >
              <SettingsIcon className="w-5 h-5" />
              Settings & HUD
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.play('uiClick');
                handleLeaveMatch();
              }}
              className="manga-btn w-full bg-rose-500 text-white py-3 rounded-xl font-black text-lg flex items-center justify-center gap-2"
            >
              <LogOut className="w-5 h-5" />
              {hudSnapshot?.trainingMode ? 'Leave Training' : 'Leave Match'}
            </button>
          </div>
        </div>
      )}

      {/* Modals */}
      {assets && modal === 'profile' && (
        <ProfileModal
          profile={profile}
          assets={assets}
          onSave={handleSaveProfile}
          onClose={() => setModal('none')}
        />
      )}

      {assets && modal === 'create_room' && (
        <CreateRoomModal
          roomCode={roomCode}
          settings={roomSettings}
          players={lobbyPlayers}
          assets={assets}
          onUpdateSettings={(next) => {
            setRoomSettings(next);
            peerRef.current?.updateHostSettings(next);
          }}
          onStartMatch={handleStartHostMatch}
          onClose={() => {
            peerRef.current?.cleanup();
            setModal('none');
          }}
        />
      )}

      {assets && modal === 'join_room' && (
        <JoinRoomModal
          connectedRoomCode={joinedRoomCode}
          lobbyPlayers={lobbyPlayers}
          lobbySettings={roomSettings}
          assets={assets}
          onJoin={async (code) => {
            await peerRef.current?.joinRoom(code, profile);
          }}
          onClose={() => {
            peerRef.current?.cleanup();
            setJoinedRoomCode(null);
            setModal('none');
          }}
        />
      )}

      {modal === 'settings' && (
        <SettingsModal
          hudSettings={hudSettings}
          audioSettings={audioSettings}
          onUpdateHud={handleUpdateHud}
          onUpdateAudio={handleUpdateAudio}
          onOpenAssetQA={() => {
            setModal('none');
            setShowGalleryModal(true);
          }}
          onClose={() => setModal('none')}
        />
      )}

      {assets && showGalleryModal && (
        <AnimationGallery assets={assets} onClose={() => setShowGalleryModal(false)} />
      )}

      {assets && phase === 'gameover' && matchSummary && (
        <VictoryModal
          summary={matchSummary}
          assets={assets}
          canPlayAgain={Boolean(peerRef.current?.getIsHost())}
          onPlayAgain={handleStartHostMatch}
          onMainMenu={handleLeaveMatch}
        />
      )}
    </div>
  );
}
