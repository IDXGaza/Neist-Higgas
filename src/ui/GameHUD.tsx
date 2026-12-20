import React, { useEffect, useRef, useState } from 'react';
import { GameAssets } from '../assets/assetLoader';
import {
  ALL_ITEM_IDS,
  DEFAULT_HUD_SETTINGS,
  ITEMS,
  SKINS,
  SPACE_BOOTS_CONFIG,
  TROPHY_RAID_CONFIG,
  ULTIMATE_CONFIG,
  ULTIMATE_META,
  getCharacterAbilitySpec,
  getCharacterObjectiveSpec,
  getPlayerIdentityColor,
} from '../game/constants';
import { MOVEMENT_CONFIG } from '../game/movement';
import { TELEMETRY } from '../game/telemetry';
import { PerfSnapshot } from '../game/perfProfiler';
import { ArenaProjectionData } from '../rendering/arenaScene';
import {
  BotBehaviorMode,
  GameAlert,
  GameSnapshot,
  HudSettings,
  ItemId,
  LockpickDebugInfo,
  SkinId,
} from '../types/game';
import { findGrabbableTarget } from '../game/rules';
import { LAYOUT, getActiveVaultIndices } from '../game/cityLayout';
import {
  Pause,
  Shield,
  Zap,
  Search,
  AlertTriangle,
  Crosshair,
  Droplets,
  Sparkles,
  Lock,
  Crown,
  Star,
  X,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Compass,
  Maximize2,
  Camera,
  Eye,
} from 'lucide-react';
import { InputManager } from '../input/inputManager';
import { soundEngine } from '../audio/soundEngine';
import { CharacterFaceIcon } from './CharacterFaceIcon';
import { ImageVisualMetrics } from '../rendering/visualMetrics';

export interface HudFpsDiag {
  fps: number;
  drawCalls: number;
  triangles: number;
  vFovDeg?: number;
  textureMemMB?: number;
  postFxMs?: number;
  graphicsPreset?: string;
}

export interface VisualCritiqueAiResult {
  score: number;
  strengths: string[];
  defects: string[];
  summary: string;
}

export interface VisualCritiqueCaptureState {
  dataUrl: string;
  width: number;
  height: number;
  viewpointLabel: string;
  metrics: ImageVisualMetrics;
  diagnostics: {
    drawCalls: number;
    triangles: number;
    textureMemMB: number;
    vFovDeg: number;
    hFovDeg: number;
    postFxMs: number;
    fps: number;
    graphicsPreset: string;
    shadowMapSize: number;
    grayCardPassed: boolean;
    contextLostCount: number;
  };
  flickerReport?: {
    passed: boolean;
    maxChangedPct: number;
    perCatwalk: Array<{ id: string; maxChangedPct: number; meanChangedPct: number; passed: boolean }>;
  } | null;
  aiLoading?: boolean;
  aiError?: string | null;
  aiResult?: VisualCritiqueAiResult | null;
}

interface GameHUDProps {
  snapshot: GameSnapshot;
  myId: string;
  assets: GameAssets;
  hudSettings: HudSettings;
  fpsDiag?: HudFpsDiag | null;
  perfSnapshot?: PerfSnapshot | null;
  muted: boolean;
  inputManager: InputManager;
  projection: ArenaProjectionData | null;
  lockpickActive: boolean;
  lockpickDebug: LockpickDebugInfo | null;
  activeViewpointLabel?: string | null;
  critiqueState?: VisualCritiqueCaptureState | null;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onPause: () => void;
  onPrimaryAction: () => void;
  onPunchOrGrab: () => void;
  onLockpickPickPress: (timeStampMs: number) => void;
  onDiscardItem: () => void;
  onActivateUltimate: () => void;
  onActivateAbility: () => void;
  onCycleConceptShot?: () => void;
  onStepConceptShot?: (delta: number) => void;
  onResetLiveCamera?: () => void;
  onCaptureAndCritique?: () => void;
  onRunFlickerCheck?: () => void;
  onRunAiCritique?: () => void;
  onCloseCritique?: () => void;
  onTrainingBotBehavior?: (behavior: BotBehaviorMode) => void;
  onTrainingBotCount?: (count: number) => void;
  onTrainingRespawnBots?: () => void;
  onTrainingGrantItem?: (itemId: ItemId) => void;
  onTrainingChangeCharacter?: (skinId: SkinId) => void;
  onTrainingToggleInfiniteCharge?: (enabled: boolean) => void;
  onTrainingReadyUlt?: () => void;
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

function getRelativeArrowGlyph(
  fromX: number,
  fromZ: number,
  yaw: number,
  targetX: number,
  targetZ: number,
): string {
  const dx = targetX - fromX;
  const dz = targetZ - fromZ;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = -fz;
  const rz = fx;
  const relFwd = dx * fx + dz * fz;
  const relRight = dx * rx + dz * rz;
  const deg = ((Math.atan2(relRight, relFwd) * 180) / Math.PI + 360) % 360;
  const glyphs = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
  return glyphs[Math.round(deg / 45) % 8];
}

function formatHeadingCompass(yaw: number): { cardinal: string; degText: string } {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const deg = Math.round(((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360) % 360;
  const cardinals = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const cardinal = cardinals[Math.round(deg / 45) % 8];
  return { cardinal, degText: `${deg.toString().padStart(3, '0')}°` };
}

function drawCityMapCanvas(
  canvas: HTMLCanvasElement,
  sizePx: number,
  snapshot: GameSnapshot,
  myId: string,
  showLabels: boolean,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const targetPx = Math.round(sizePx * dpr);
  if (canvas.width !== targetPx || canvas.height !== targetPx) {
    canvas.width = targetPx;
    canvas.height = targetPx;
  }

  ctx.save();
  ctx.scale(dpr, dpr);

  const half = sizePx / 2;
  const worldSpan = LAYOUT.sizeMeters;
  const scale = sizePx / worldSpan;
  const toX = (wx: number) => half + wx * scale;
  const toY = (wz: number) => half + wz * scale;

  // Base park/stucco city ground
  ctx.fillStyle = '#c8dfb0';
  ctx.fillRect(0, 0, sizePx, sizePx);

  // Outer perimeter ground strip
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, sizePx - 2, sizePx - 2);

  // Roads
  ctx.fillStyle = '#8b95a5';
  for (const r of LAYOUT.roads) {
    ctx.save();
    ctx.translate(toX(r.x), toY(r.z));
    ctx.rotate(-r.yawRad);
    ctx.fillRect(
      (-r.width * scale) / 2,
      (-r.length * scale) / 2,
      r.width * scale,
      r.length * scale,
    );
    ctx.restore();
  }

  // Ring road
  ctx.strokeStyle = '#8b95a5';
  ctx.lineWidth = (LAYOUT.plaza.ringRoadOuter - LAYOUT.plaza.ringRoadInner) * scale;
  ctx.beginPath();
  ctx.arc(
    toX(0),
    toY(0),
    ((LAYOUT.plaza.ringRoadInner + LAYOUT.plaza.ringRoadOuter) * 0.5) * scale,
    0,
    Math.PI * 2,
  );
  ctx.stroke();

  // Central Clock Tower Plaza
  ctx.fillStyle = '#ebe1c8';
  ctx.beginPath();
  ctx.arc(toX(0), toY(0), LAYOUT.plaza.radius * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Buildings (strictly non-red earth/stone/slate tones)
  for (const b of LAYOUT.buildings) {
    const bw = b.halfW * 2 * scale;
    const bd = b.halfD * 2 * scale;
    const bx = toX(b.x) - bw / 2;
    const by = toY(b.z) - bd / 2;
    ctx.fillStyle =
      b.facadeStyle === 'brick'
        ? '#c97b55'
        : b.facadeStyle === 'stucco'
          ? '#e5d3ab'
          : b.facadeStyle === 'shop'
            ? '#7fa3bd'
            : '#9aa6b4';
    ctx.fillRect(bx, by, bw, bd);
    ctx.strokeStyle = '#293040';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(bx, by, bw, bd);
  }

  // Rooftop Catwalks & Pedestrian Bridges
  for (const c of LAYOUT.catwalks) {
    const cw = c.halfW * 2 * scale;
    const cd = c.halfD * 2 * scale;
    ctx.fillStyle = c.style === 'pedestrian_bridge' ? '#64748b' : '#9c6b3b';
    ctx.fillRect(toX(c.x) - cw / 2, toY(c.z) - cd / 2, cw, cd);
  }

  // Trampolines
  for (const t of LAYOUT.trampolines) {
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(toX(t.x), toY(t.z), Math.max(2, t.radius * scale), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#111118';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // Central Clock Tower landmark
  const towerPx = Math.max(4, LAYOUT.plaza.clockTower.width * scale);
  ctx.fillStyle = '#d79a53';
  ctx.fillRect(toX(0) - towerPx / 2, toY(0) - towerPx / 2, towerPx, towerPx);
  ctx.strokeStyle = '#111118';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(toX(0) - towerPx / 2, toY(0) - towerPx / 2, towerPx, towerPx);

  // Vault Pads (V1-V8)
  const mySafe = snapshot.safes[myId];
  const activeSet = new Set(
    snapshot.activeVaultIndices ?? getActiveVaultIndices(Object.keys(snapshot.safes).length || 2),
  );
  for (const v of LAYOUT.vaults) {
    const isActive = activeSet.has(v.vaultNumber);
    const isMine = mySafe && mySafe.slotIndex === v.slotIndex;
    const vx = toX(v.safeX);
    const vz = toY(v.safeZ);
    const padR = Math.max(3, v.padRadius * scale);

    ctx.beginPath();
    ctx.arc(vx, vz, padR, 0, Math.PI * 2);
    ctx.fillStyle = !isActive ? '#b0a998' : isMine ? '#22c55e' : '#38bdf8';
    ctx.fill();
    ctx.strokeStyle = '#111118';
    ctx.lineWidth = isActive ? 1.3 : 0.8;
    ctx.stroke();

    if (showLabels || isActive) {
      ctx.font = `bold ${showLabels ? 11 : 8}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#111118';
      ctx.fillText(`V${v.vaultNumber}`, vx, vz - (showLabels ? padR + 7 : padR + 4));
    }
  }

  // Loose Dropped Trophies (strictly red indicator rule)
  for (const d of snapshot.droppedLoot) {
    const dx = toX(d.x);
    const dz = toY(d.z);
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(dx, dz, showLabels ? 5 : 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Players
  for (const p of Object.values(snapshot.players)) {
    if (!p.connected || p.id === myId) continue;
    const px = toX(p.x);
    const pz = toY(p.z);
    if (p.carryingLoot) {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, pz, showLabels ? 6.5 : 4.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = p.carryingLoot ? '#ef4444' : getPlayerIdentityColor(p.slotIndex);
    ctx.beginPath();
    ctx.arc(px, pz, showLabels ? 4 : 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#111118';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // Local player FOV cone + directional arrow
  const me = snapshot.players[myId];
  if (me) {
    const mx = toX(me.x);
    const mz = toY(me.z);
    const fwdX = -Math.sin(me.yaw);
    const fwdZ = -Math.cos(me.yaw);
    const angle = Math.atan2(fwdZ, fwdX);

    ctx.fillStyle = 'rgba(250, 204, 21, 0.34)';
    ctx.beginPath();
    ctx.moveTo(mx, mz);
    ctx.arc(mx, mz, showLabels ? 26 : 16, angle - 0.52, angle + 0.52);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.translate(mx, mz);
    ctx.rotate(angle);
    const r = showLabels ? 7 : 4.8;
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#111118';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(r * 1.25, 0);
    ctx.lineTo(-r * 0.85, -r * 0.8);
    ctx.lineTo(-r * 0.45, 0);
    ctx.lineTo(-r * 0.85, r * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (showLabels) {
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#111118';
    ctx.fillText('TOWER', toX(0), toY(0) + towerPx + 9);
  }

  ctx.restore();
}

export const GameHUD: React.FC<GameHUDProps> = ({
  snapshot,
  myId,
  assets,
  hudSettings,
  fpsDiag,
  perfSnapshot,
  inputManager,
  projection,
  lockpickActive,
  lockpickDebug,
  activeViewpointLabel,
  critiqueState,
  onPause,
  onPrimaryAction,
  onPunchOrGrab,
  onLockpickPickPress,
  onDiscardItem,
  onActivateUltimate,
  onActivateAbility,
  onCycleConceptShot,
  onStepConceptShot,
  onResetLiveCamera,
  onCaptureAndCritique,
  onRunFlickerCheck,
  onRunAiCritique,
  onCloseCritique,
  onTrainingBotBehavior,
  onTrainingBotCount,
  onTrainingRespawnBots,
  onTrainingGrantItem,
  onTrainingChangeCharacter,
  onTrainingToggleInfiniteCharge,
  onTrainingReadyUlt,
}) => {
  const me = snapshot.players[myId];
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });
  const [floatingCenter, setFloatingCenter] = useState<{ x: number; y: number } | null>(null);
  const joyTouchId = useRef<number | null>(null);
  const joyCenter = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [selectedTrainingItem, setSelectedTrainingItem] = useState<ItemId>('glue_gun');
  const [trainingCollapsed, setTrainingCollapsed] = useState(true);

  // Continuous punch + camera look drag & hold-to-aim tracking
  const actionPointerIdRef = useRef<number | null>(null);
  const lastActionPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const punchIntervalRef = useRef<number>(0);
  const holdingItemAimRef = useRef(false);

  const ultPointerIdRef = useRef<number | null>(null);
  const lastUltPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const abilityPointerIdRef = useRef<number | null>(null);
  const lastAbilityPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [isNarrowPortrait, setIsNarrowPortrait] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 640,
  );
  useEffect(() => {
    const onResize = () => setIsNarrowPortrait(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Item slot tap-info vs 0.4s long-press discard
  const [infoOpenForItem, setInfoOpenForItem] = useState<ItemId | null>(null);
  const [discardProgress, setDiscardProgress] = useState(0);
  const [discardRipple, setDiscardRipple] = useState(false);
  const holdTimerRef = useRef<number>(0);
  const holdAnimRef = useRef<number>(0);
  const holdTriggeredRef = useRef(false);

  // Objective Detail Modal (tapping the compact top-left objective card)
  const [objectiveDetailOpen, setObjectiveDetailOpen] = useState(false);

  // Full Tactical Map Modal + Throttled Minimap Canvas Refs
  const [fullMapOpen, setFullMapOpen] = useState(false);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullMapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastMinimapDrawMsRef = useRef<number>(0);

  useEffect(() => {
    if (!fullMapOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullMapOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullMapOpen]);

  useEffect(() => {
    const miniSize = isNarrowPortrait ? 84 : 144;
    const now = performance.now();
    if (minimapCanvasRef.current && now - lastMinimapDrawMsRef.current >= 100) {
      lastMinimapDrawMsRef.current = now;
      drawCityMapCanvas(minimapCanvasRef.current, miniSize, snapshot, myId, false);
    }
    if (fullMapOpen && fullMapCanvasRef.current) {
      const fullSize = isNarrowPortrait ? 310 : 480;
      drawCityMapCanvas(fullMapCanvasRef.current, fullSize, snapshot, myId, true);
    }
  }, [snapshot, myId, isNarrowPortrait, fullMapOpen]);

  // 1.2s Objective Progress Popup
  const [progressPopupText, setProgressPopupText] = useState<string | null>(null);
  const prevFractionRef = useRef<string>(me?.objective?.fractionText ?? '');
  const prevProgressNormRef = useRef<number>(me?.objective?.progressNorm ?? 0);

  // First-pickup tutorial card (once per item type per session)
  const seenItemsRef = useRef<Set<ItemId>>(new Set());
  const [tutorialItem, setTutorialItem] = useState<ItemId | null>(null);
  const prevHeldRef = useRef<ItemId | null>(null);

  // Full-width 3s alert banner + red screen flash
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const [bannerAlert, setBannerAlert] = useState<GameAlert | null>(null);
  const [edgeFlash, setEdgeFlash] = useState(false);

  // Ultimate ready ding chime when objective unlocks
  const prevUnlockedRef = useRef<boolean>(Boolean(me?.objective?.unlocked));
  useEffect(() => {
    const unlocked = Boolean(me?.objective?.unlocked);
    if (!prevUnlockedRef.current && unlocked) {
      soundEngine.play('ultReady');
    }
    prevUnlockedRef.current = unlocked;
  }, [me?.objective?.unlocked]);

  // 1.2s progress popup whenever character objective advances
  useEffect(() => {
    if (!me?.objective) return;
    const norm = me.objective.progressNorm;
    const frac = me.objective.fractionText;
    if (
      norm > prevProgressNormRef.current + 0.001 ||
      (frac !== prevFractionRef.current && norm > 0 && norm >= prevProgressNormRef.current)
    ) {
      const msg = me.objective.unlocked
        ? `${me.objective.title} COMPLETE! ULT READY!`
        : `${me.objective.title}: ${frac}`;
      setProgressPopupText(msg);
      const t = window.setTimeout(
        () => setProgressPopupText((cur) => (cur === msg ? null : cur)),
        TROPHY_RAID_CONFIG.progressPopupDurationSec * 1000,
      );
      prevProgressNormRef.current = norm;
      prevFractionRef.current = frac;
      return () => window.clearTimeout(t);
    }
    prevProgressNormRef.current = norm;
    prevFractionRef.current = frac;
  }, [me?.objective?.progressNorm, me?.objective?.fractionText, me?.objective?.unlocked, me?.objective?.title]);

  useEffect(() => {
    const held = me?.heldItem ?? null;
    if (held !== prevHeldRef.current) {
      prevHeldRef.current = held;
      if (!held) {
        setInfoOpenForItem(null);
      } else if (!seenItemsRef.current.has(held)) {
        seenItemsRef.current.add(held);
        setTutorialItem(held);
        const t = window.setTimeout(() => {
          setTutorialItem((cur) => (cur === held ? null : cur));
        }, 2400);
        return () => window.clearTimeout(t);
      }
    }
  }, [me?.heldItem]);

  useEffect(() => {
    const myAlerts = snapshot.alerts.filter(
      (a) => !a.targetPlayerId || a.targetPlayerId === myId,
    );
    const newest = myAlerts[myAlerts.length - 1];
    if (!newest || seenAlertIdsRef.current.has(newest.id)) return;
    seenAlertIdsRef.current.add(newest.id);
    setBannerAlert(newest);

    if (
      newest.kind === 'safe_damage' ||
      newest.kind === 'safe_half_hp' ||
      newest.kind === 'vault_open' ||
      newest.kind === 'trophy_stolen' ||
      newest.kind === 'clutch_beacon' ||
      newest.kind === 'bridge_shift'
    ) {
      soundEngine.play('alertSiren');
      setEdgeFlash(newest.kind !== 'bridge_shift');
      const ft = window.setTimeout(() => setEdgeFlash(false), 1100);
      const bt = window.setTimeout(() => {
        setBannerAlert((cur) => (cur?.id === newest.id ? null : cur));
      }, 3000);
      return () => {
        window.clearTimeout(ft);
        window.clearTimeout(bt);
      };
    }

    const bt = window.setTimeout(() => {
      setBannerAlert((cur) => (cur?.id === newest.id ? null : cur));
    }, 3000);
    return () => window.clearTimeout(bt);
  }, [snapshot.alerts, myId]);

  useEffect(() => {
    return () => {
      window.clearTimeout(holdTimerRef.current);
      window.clearInterval(holdAnimRef.current);
      window.clearInterval(punchIntervalRef.current);
    };
  }, []);

  const isCurrentlyDuck = (me?.duckStateTimer ?? 0) > 0;
  useEffect(() => {
    if (isCurrentlyDuck || lockpickActive || snapshot.matchPhase !== 'playing') {
      window.clearInterval(punchIntervalRef.current);
      actionPointerIdRef.current = null;
      ultPointerIdRef.current = null;
      abilityPointerIdRef.current = null;
      holdingItemAimRef.current = false;
    }
  }, [isCurrentlyDuck, lockpickActive, snapshot.matchPhase]);

  if (!me) return null;

  const grabbable = findGrabbableTarget(me, snapshot);
  const charSpec = getCharacterObjectiveSpec(me.skinId);
  const abilitySpec = getCharacterAbilitySpec(me.skinId);
  const ultMeta = ULTIMATE_META[me.skinId];
  const heldMeta = me.heldItem ? ITEMS[me.heldItem] : null;
  const itemStatus = projection?.heldItemStatus ?? {
    itemId: me.heldItem,
    valid: true,
    label: heldMeta ? `USE: ${heldMeta.name}` : 'PUNCH',
  };
  const lockedTarget = projection?.lockedTarget ?? null;
  const showSpeedLines =
    me.speedBoostTimer > 0 ||
    (me.spaceBootsTimer ?? 0) > 0 ||
    me.sliding ||
    me.sprinting ||
    (me.invisibleTimer ?? 0) > 0 ||
    (me.pickleRollTimer ?? 0) > 0 ||
    (me.rattleBashTimer ?? 0) > 0;
  const maxR = MOVEMENT_CONFIG.joystickRadiusPx;

  const updateJoystickFromPoint = (clientX: number, clientY: number) => {
    let dx = clientX - joyCenter.current.x;
    let dy = clientY - joyCenter.current.y;
    const dist = Math.hypot(dx, dy);

    if (dist > maxR && dist > 0.001) {
      const excess = dist - maxR;
      const nx = dx / dist;
      const ny = dy / dist;
      joyCenter.current = {
        x: joyCenter.current.x + nx * excess,
        y: joyCenter.current.y + ny * excess,
      };
      setFloatingCenter({ ...joyCenter.current });
      dx = nx * maxR;
      dy = ny * maxR;
    }

    setJoyKnob({ x: dx, y: dy });
    inputManager.setVirtualJoystick(dx / maxR, -dy / maxR);
  };

  const mySafe = snapshot.safes[myId];
  const activeThief = Object.values(snapshot.players).find(
    (p) => p.id !== myId && p.carryingLoot?.ownerId === myId,
  );
  const myDroppedTrophy = snapshot.droppedLoot.find((d) => d.ownerId === myId);
  const myNotifications = (snapshot.notifications ?? []).filter(
    (n) => n.targetPlayerId === myId,
  );
  const horizSpeed = Math.hypot(me.vx, me.vz);

  let persistentChipText: string | null = null;
  let persistentChipColor = 'bg-rose-600 text-white';
  if (activeThief) {
    persistentChipText = `${activeThief.name} HAS YOUR TROPHY`;
    persistentChipColor = 'bg-rose-600 text-white';
  } else if (myDroppedTrophy) {
    persistentChipText = 'YOUR TROPHY IS DROPPED';
    persistentChipColor = 'bg-amber-400 text-[#111118]';
  } else if (mySafe && !mySafe.isOpen && mySafe.hp <= mySafe.maxHp * 0.5 && mySafe.hp > 0) {
    persistentChipText = 'WARNING: SAFE AT 50% HP';
    persistentChipColor = 'bg-rose-600 text-white animate-pulse';
  } else if (mySafe && mySafe.underAttackTimer > 0) {
    persistentChipText = 'SAFE UNDER ATTACK';
    persistentChipColor = 'bg-orange-500 text-white';
  } else if (mySafe && mySafe.isOpen && !mySafe.hasTrophy) {
    persistentChipText = 'VAULT OPEN — TROPHY TAKEN';
    persistentChipColor = 'bg-rose-500 text-white';
  }

  const startItemHold = () => {
    if (!me.heldItem) return;
    holdTriggeredRef.current = false;
    setDiscardProgress(0);
    const startMs = performance.now();
    window.clearInterval(holdAnimRef.current);
    window.clearTimeout(holdTimerRef.current);

    holdAnimRef.current = window.setInterval(() => {
      const pct = Math.min(1, (performance.now() - startMs) / 400);
      setDiscardProgress(pct);
    }, 30);

    holdTimerRef.current = window.setTimeout(() => {
      holdTriggeredRef.current = true;
      window.clearInterval(holdAnimRef.current);
      setDiscardProgress(0);
      setInfoOpenForItem(null);
      setDiscardRipple(true);
      window.setTimeout(() => setDiscardRipple(false), 450);
      onDiscardItem();
    }, 400);
  };

  const endItemHold = () => {
    window.clearTimeout(holdTimerRef.current);
    window.clearInterval(holdAnimRef.current);
    setDiscardProgress(0);
    if (!holdTriggeredRef.current && me.heldItem) {
      soundEngine.play('uiClick');
      setInfoOpenForItem((cur) => (cur === me.heldItem ? null : me.heldItem));
    }
    holdTriggeredRef.current = false;
  };

  const showingItemOnPunch = !grabbable && Boolean(heldMeta && me.heldItem);
  const punchAriaLabel = grabbable
    ? 'Grab Trophy'
    : heldMeta
      ? itemStatus.label
      : 'Punch';

  const inEarlyPreMatch = snapshot.matchPhase === 'countdown' && snapshot.preMatchPhase < 2;
  const hideCombatControls = inEarlyPreMatch;
  const isDuck = (me.duckStateTimer ?? 0) > 0;
  const showCombatButtons = snapshot.matchPhase === 'playing';
  const showActionButtons = showCombatButtons && !isDuck;
  const spaceBootsActive = (me.spaceBootsTimer ?? 0) > 0;
  const spaceBootsRemaining = projection?.spaceBootsRemaining ?? me.spaceBootsTimer ?? 0;

  const objNorm = Math.max(0, Math.min(1, me.objective?.progressNorm ?? 0));
  const objUnlocked = Boolean(me.objective?.unlocked);
  const ultLast10Lock =
    !snapshot.trainingMode && snapshot.timeRemaining <= ULTIMATE_CONFIG.lockLastSeconds;
  const ultStatusLocked =
    me.ragdollTimer > 0 ||
    me.slipTimer > 0 ||
    (me.ragdollGetUpTimer ?? 0) > 0 ||
    isDuck ||
    (me.abductedTimer ?? 0) > 0 ||
    (me.dazedTimer ?? 0) > 0 ||
    (me.ultimateWindupTimer ?? 0) > 0;
  const ultReadyToFire = showActionButtons && objUnlocked && !ultLast10Lock && !ultStatusLocked;

  const ultBtnLayout = hudSettings.ultimateBtn ?? DEFAULT_HUD_SETTINGS.ultimateBtn;
  const abilityBtnLayout = hudSettings.abilityBtn ?? DEFAULT_HUD_SETTINGS.abilityBtn;
  const compactScale = isNarrowPortrait ? 0.82 : 1;
  const ultPosX = isNarrowPortrait ? Math.min(ultBtnLayout.xPct, 64) : ultBtnLayout.xPct;
  const ultPosY = isNarrowPortrait ? Math.min(ultBtnLayout.yPct, 62) : ultBtnLayout.yPct;
  const abilityPosX = isNarrowPortrait ? Math.min(abilityBtnLayout.xPct, 70) : abilityBtnLayout.xPct;
  const itemPosX = isNarrowPortrait ? Math.min(hudSettings.itemBtn.xPct, 56) : hudSettings.itemBtn.xPct;
  const abilityCooldown = Math.max(0, me.abilityCooldown ?? 0);
  const abilityMaxCd = Math.max(1, me.abilityMaxCooldown ?? abilitySpec.cooldownSec);
  const abilityReadyPct = abilityCooldown <= 0 ? 1 : Math.max(0, 1 - abilityCooldown / abilityMaxCd);
  const abilityReadyToFire =
    showActionButtons &&
    !lockpickActive &&
    abilityCooldown <= 0 &&
    !ultStatusLocked &&
    (me.pickleRollTimer ?? 0) <= 0;

  // Top Score Strip rankings
  const scorePlayers = Object.values(snapshot.players)
    .filter((p) => p.connected)
    .sort((a, b) => {
      if (b.deliveriesCount !== a.deliveriesCount) return b.deliveriesCount - a.deliveriesCount;
      return a.slotIndex - b.slotIndex;
    });
  const topDeliveries = scorePlayers[0]?.deliveriesCount ?? 0;

  const activeBanners = snapshot.ultimateBanners ?? [];
  const telemetryRows = hudSettings.debugOverlay ? TELEMETRY.getReportRows() : [];
  const abilityTelemetryRows = hudSettings.debugOverlay ? TELEMETRY.getAbilityReportRows() : [];

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden">
      {/* Comic Speed Lines when sprinting/Space Boots/Sliding */}
      {showSpeedLines && !hideCombatControls && (
        <div className="fixed inset-0 pointer-events-none speed-lines-overlay" />
      )}

      {/* Red Screen-Edge Alert Flash */}
      {edgeFlash && !hudSettings.reduceFlashes && (
        <div
          className="fixed inset-0 pointer-events-none border-[10px] border-rose-500/85 animate-pulse"
          aria-hidden="true"
        />
      )}

      {/* Duck State Yellow Vignette + Unmistakable Banner (Move & Jump Only) */}
      {showCombatButtons && isDuck && (
        <div
          data-testid="duck-state-overlay"
          className="fixed inset-0 pointer-events-none border-[12px] border-yellow-400/90 flex flex-col items-center justify-start pt-20"
        >
          <div className="bg-[#111118]/95 border-4 border-yellow-300 rounded-2xl px-5 py-2.5 flex items-center gap-3 shadow-[5px_5px_0_#111118] animate-bounce">
            <svg viewBox="0 0 48 48" className="w-10 h-10 -rotate-90 shrink-0">
              <circle cx={24} cy={24} r={19} fill="none" stroke="#334155" strokeWidth={5} />
              <circle
                cx={24}
                cy={24}
                r={19}
                fill="none"
                stroke="#facc15"
                strokeWidth={5}
                strokeDasharray={`${2 * Math.PI * 19}`}
                strokeDashoffset={`${2 * Math.PI * 19 * (1 - Math.min(1, (me.duckStateTimer ?? 0) / 3))}`}
                strokeLinecap="round"
              />
            </svg>
            <div>
              <div className="font-black text-base text-yellow-300 leading-none">
                YOU ARE A DUCK! 🦆 QUACK!
              </div>
              <div className="font-black text-xs text-white mt-1 tabular-nums">
                MOVE & JUMP ONLY · {(me.duckStateTimer ?? 0).toFixed(1)}s
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Always-on-top Projected Player Markers (Nametags + Chevrons + ULT READY badge) */}
      {!hideCombatControls &&
        (projection?.playerMarkers ?? []).map((m) => {
          if (!m.visible) return null;
          const baseScale = Math.max(0.65, Math.min(1.22, 1.18 - m.dist / 80));
          const scale = m.isLocked ? baseScale * 1.16 : baseScale;
          const showName = m.dist <= 60 || m.isLocked || m.isThief || m.ultReady;
          return (
            <div
              key={m.id}
              style={{
                left: `${m.xPct}%`,
                top: `${m.yPct}%`,
                transform: `translate(-50%, -100%) scale(${scale})`,
              }}
              className="fixed pointer-events-none flex flex-col items-center"
            >
              {m.ultReady && (
                <div
                  data-testid={`rival-ult-ready-${m.id}`}
                  className="mb-0.5 bg-yellow-300 text-[#111118] border-2 border-[#111118] px-1.5 py-0.5 rounded font-black text-[9px] leading-none shadow-[1px_1px_0_#111118]"
                >
                  ULT READY
                </div>
              )}
              {showName && (
                <div
                  style={{ borderColor: m.color }}
                  className={`px-2 py-0.5 rounded-lg border-2 font-black text-[11px] leading-tight whitespace-nowrap shadow-[2px_2px_0_#111118] ${
                    m.isThief
                      ? 'bg-rose-600 text-white'
                      : m.isLocked
                        ? 'bg-[#111118] text-yellow-300'
                        : 'bg-[#111118]/90 text-white'
                  }`}
                >
                  {m.isThief ? `THIEF: ${m.name} · ${Math.round(m.dist)}m` : m.name}
                </div>
              )}
              <div
                style={{
                  borderTopColor: m.color,
                  borderLeftColor: 'transparent',
                  borderRightColor: 'transparent',
                }}
                className="w-0 h-0 border-l-[6px] border-r-[6px] border-t-[8px] mt-0.5 drop-shadow-[0_1px_0_#111118]"
              />
            </div>
          );
        })}

      {/* Focused Safe HP Bar directly above the safe the player is standing in front of */}
      {!hideCombatControls && projection?.focusedSafeHud && (() => {
        const fs = projection.focusedSafeHud;
        const boxPct = Math.max(0, Math.min(100, (fs.enclosureHp / Math.max(1, fs.enclosureMaxHp)) * 100));
        const safePct = Math.max(0, Math.min(100, (fs.safeHp / Math.max(1, fs.safeMaxHp)) * 100));
        const activePct = fs.enclosureBroken ? safePct : boxPct;
        const barColor = fs.isOpen
          ? 'bg-emerald-400'
          : activePct > 55
            ? fs.enclosureBroken
              ? 'bg-cyan-400'
              : 'bg-amber-400'
            : activePct > 25
              ? 'bg-orange-400'
              : 'bg-rose-500';
        return (
          <div
            data-testid="focused-safe-hp"
            style={{
              left: `${fs.xPct}%`,
              top: `${fs.yPct}%`,
              transform: 'translate(-50%, -100%)',
            }}
            className="fixed pointer-events-none flex flex-col items-center z-10"
          >
            <div
              className={`min-w-[168px] bg-[#111118]/94 rounded-xl px-2.5 py-1.5 border-3 shadow-[3px_3px_0_#111118] ${
                fs.isMine ? 'border-emerald-400' : 'border-yellow-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span
                  className={`font-black text-[10px] uppercase tracking-wide truncate max-w-[110px] ${
                    fs.isMine ? 'text-emerald-300' : 'text-yellow-300'
                  }`}
                >
                  {fs.isMine ? 'YOUR SAFE' : `${fs.ownerName}'S SAFE`}
                </span>
                <span className="font-black text-[10px] tabular-nums text-white">
                  {fs.isOpen
                    ? 'OPEN'
                    : fs.enclosureBroken
                      ? `${fs.safeHp}/${fs.safeMaxHp}`
                      : `BOX ${fs.enclosureHp}/${fs.enclosureMaxHp}`}
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden border border-black">
                <div
                  style={{ width: `${Math.round(activePct)}%` }}
                  className={`h-full transition-all duration-100 ${barColor}`}
                />
              </div>
              {!fs.enclosureBroken && !fs.isOpen && (
                <div className="flex items-center justify-between text-[9px] font-bold text-slate-300 mt-1 tabular-nums">
                  <span>SAFE DURABILITY</span>
                  <span className="text-cyan-300 font-black">
                    {fs.safeHp}/{fs.safeMaxHp} HP
                  </span>
                </div>
              )}
              {fs.securityLockStage > 0 && !fs.isOpen && (
                <div className="mt-1 text-[9px] font-black text-amber-300 uppercase tracking-wide">
                  ARMORED LOCK (STAGE {fs.securityLockStage})
                </div>
              )}
            </div>
            <div
              style={{
                borderTopColor: fs.isMine ? '#34d399' : '#fde047',
                borderLeftColor: 'transparent',
                borderRightColor: 'transparent',
              }}
              className="w-0 h-0 border-l-[6px] border-r-[6px] border-t-[8px] mt-0.5 drop-shadow-[0_1px_0_#111118]"
            />
          </div>
        );
      })()}

      {/* Off-screen / Directional Edge Arrows for Safe Attack & Stolen Trophy */}
      {(projection?.edgeArrows ?? []).map((arr) => {
        if (arr.onScreen) return null;
        const deg = (arr.angleRad * 180) / Math.PI;
        return (
          <div
            key={arr.id}
            style={{
              left: `${arr.xPct}%`,
              top: `${arr.yPct}%`,
              transform: 'translate(-50%, -50%)',
              backgroundColor: arr.color,
            }}
            className="fixed pointer-events-none border-3 border-[#111118] rounded-xl px-2 py-1 flex items-center gap-1.5 text-white font-black text-[11px] shadow-[3px_3px_0_#111118]"
          >
            <span
              style={{ transform: `rotate(${deg}deg)` }}
              className="inline-block text-sm leading-none"
            >
              ➤
            </span>
            <span>
              {arr.label} · {arr.distMeters}m
            </span>
          </div>
        );
      })}

      {/* Left-half floating joystick capture zone */}
      {showCombatButtons && (
        <div
          data-ui-interactive="true"
          className="fixed top-20 left-0 bottom-0 w-[44%] pointer-events-auto touch-none"
          onTouchStart={(e) => {
            if (joyTouchId.current !== null) return;
            const t = e.changedTouches[0];
            if (!t) return;
            joyTouchId.current = t.identifier;
            joyCenter.current = { x: t.clientX, y: t.clientY };
            setFloatingCenter({ x: t.clientX, y: t.clientY });
            updateJoystickFromPoint(t.clientX, t.clientY);
          }}
          onTouchMove={(e) => {
            for (let i = 0; i < e.changedTouches.length; i++) {
              const t = e.changedTouches[i];
              if (t.identifier === joyTouchId.current) {
                updateJoystickFromPoint(t.clientX, t.clientY);
              }
            }
          }}
          onTouchEnd={(e) => {
            for (let i = 0; i < e.changedTouches.length; i++) {
              if (e.changedTouches[i].identifier === joyTouchId.current) {
                joyTouchId.current = null;
                setFloatingCenter(null);
                setJoyKnob({ x: 0, y: 0 });
                inputManager.setVirtualJoystick(0, 0);
                break;
              }
            }
          }}
          onTouchCancel={() => {
            joyTouchId.current = null;
            setFloatingCenter(null);
            setJoyKnob({ x: 0, y: 0 });
            inputManager.setVirtualJoystick(0, 0);
          }}
        />
      )}

      {/* Right-half touch swipe-to-look area */}
      {!hideCombatControls && (
        <div
          className="fixed top-0 right-0 bottom-0 w-[56%] pointer-events-auto touch-none"
          onTouchStart={(e) => inputManager.handleLookAreaTouchStart(e.nativeEvent)}
          onTouchMove={(e) => inputManager.handleLookAreaTouchMove(e.nativeEvent)}
          onTouchEnd={(e) => inputManager.handleLookAreaTouchEnd(e.nativeEvent)}
          onTouchCancel={(e) => inputManager.handleLookAreaTouchEnd(e.nativeEvent)}
        />
      )}

      {/* Center Crosshair + 25u Target Lock Indicator */}
      {!hideCombatControls && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center">
          <div
            className={`w-4 h-4 rounded-full border-2 transition-transform ${
              grabbable
                ? 'bg-yellow-300 border-[#111118] scale-125'
                : lockedTarget
                  ? 'bg-rose-500 border-white scale-125'
                  : 'bg-white/90 border-[#111118]'
            }`}
          />
          {lockedTarget && (
            <div
              data-testid="target-lock-badge"
              className="mt-2 bg-rose-600 text-white border-2 border-[#111118] px-2 py-0.5 rounded-md font-black text-[10px] tracking-wide whitespace-nowrap flex items-center gap-1 shadow-[2px_2px_0_#111118]"
            >
              <Crosshair className="w-3 h-3" />
              TARGET: {lockedTarget.name}
            </div>
          )}
        </div>
      )}

      {/* Top-Left Cluster: Timer + Compact Tap-to-Expand Character Objective Card */}
      {!hideCombatControls && (
        <div
          data-testid="hud-top-left"
          className="fixed top-2 sm:top-2.5 left-2 sm:left-2.5 flex flex-col gap-1 sm:gap-1.5 max-w-[218px] sm:max-w-[238px]"
        >
          <div className="flex items-center gap-1 sm:gap-1.5 sm:flex-wrap">
            {snapshot.trainingMode ? (
              <div
                data-testid="training-badge"
                className="manga-panel-dark border-2 border-emerald-400 px-2 sm:px-3 py-0.5 sm:py-1 rounded-xl flex items-center gap-1.5 shrink-0"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-emerald-300">
                  TRAINING
                </span>
              </div>
            ) : (
              <div className="manga-panel-dark px-2 sm:px-3 py-0.5 sm:py-1 rounded-xl flex items-center gap-1.5 sm:gap-2 shrink-0">
                <span className="text-[9px] sm:text-[10px] font-black uppercase text-yellow-300">
                  TIME
                </span>
                <span
                  data-testid="match-timer"
                  className={`manga-hud-num text-base sm:text-xl ${
                    snapshot.timeRemaining <= 10 ? 'text-rose-400 animate-pulse' : 'text-white'
                  }`}
                >
                  {formatTimer(snapshot.timeRemaining)}
                </span>
              </div>
            )}

            {projection?.currentDistrict && (
              <div
                data-testid="district-badge"
                style={{ borderColor: projection.currentDistrict.accentHex }}
                className="manga-panel-dark px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-xl border-2 flex flex-col leading-none min-w-0"
              >
                <div className="flex items-center gap-1 sm:gap-1.5">
                  <span
                    style={{ backgroundColor: projection.currentDistrict.accentHex }}
                    className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0"
                  />
                  <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wide text-white truncate max-w-[96px] sm:max-w-none">
                    {projection.currentDistrict.name}
                  </span>
                </div>
                {projection.currentDistrict.traitHint && (
                  <span className="hidden sm:block text-[8px] font-extrabold uppercase tracking-wider text-yellow-300 mt-0.5 whitespace-nowrap">
                    {projection.currentDistrict.traitHint}
                  </span>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            tabIndex={-1}
            data-testid="objective-card-btn"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              soundEngine.play('uiClick');
              setObjectiveDetailOpen(true);
            }}
            aria-label="Inspect Character Objective and Ultimate"
            className="pointer-events-auto text-left manga-panel-dark px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-xl border-2 border-[#111118] hover:border-yellow-300 transition-colors"
          >
            <div className="flex items-center justify-between gap-2 mb-0.5 sm:mb-1">
              <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-yellow-300 flex items-center gap-1 truncate">
                {objUnlocked ? (
                  <Sparkles className="w-3 h-3 text-yellow-300 shrink-0" />
                ) : (
                  <Lock className="w-3 h-3 text-slate-300 shrink-0" />
                )}
                {charSpec.name}
              </span>
              <span
                data-testid="objective-steps"
                className="manga-hud-num text-[11px] sm:text-xs text-white shrink-0"
              >
                {me.objective.fractionText}
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-700 rounded-full overflow-hidden border border-[#111118]">
              <div
                style={{ width: `${Math.round(objNorm * 100)}%` }}
                className={`h-full transition-all duration-150 ${
                  objUnlocked ? 'bg-yellow-300' : 'bg-emerald-400'
                }`}
              />
            </div>
          </button>

          {/* 1.2s Objective Progress Popup */}
          {progressPopupText && (
            <div
              data-testid="objective-progress-popup"
              className="bg-yellow-300 text-[#111118] border-2 border-[#111118] px-2.5 py-1 rounded-xl font-black text-[10px] shadow-[2px_2px_0_#111118] animate-bounce"
            >
              {progressPopupText}
            </div>
          )}
        </div>
      )}

      {/* Top-Center: Compass Strip + Training Lab Controls OR Trophy Raid Score Strip + Banners */}
      <div className="fixed top-[102px] sm:top-2.5 [@media(max-height:540px)]:top-1.5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 w-[min(94vw,470px)] px-1 sm:px-2">
        {/* Compact Compass Strip */}
        {!hideCombatControls && (() => {
          const { cardinal, degText } = formatHeadingCompass(me.yaw);
          const towerDist = Math.round(Math.hypot(me.x, me.z));
          const towerArrow = getRelativeArrowGlyph(me.x, me.z, me.yaw, 0, 0);
          const safeDist = mySafe ? Math.round(Math.hypot(mySafe.x - me.x, mySafe.z - me.z)) : null;
          const safeArrow = mySafe
            ? getRelativeArrowGlyph(me.x, me.z, me.yaw, mySafe.x, mySafe.z)
            : null;
          return (
            <div
              data-testid="hud-compass"
              className="bg-[#111118]/88 border-2 border-[#111118] px-2.5 py-0.5 rounded-xl text-white flex items-center gap-2 text-[10px] font-black tracking-wide shadow-[2px_2px_0_#111118]"
            >
              <span className="flex items-center gap-1 text-yellow-300 tabular-nums">
                <Compass className="w-3 h-3 shrink-0" />
                {cardinal} {degText}
              </span>
              <span className="text-slate-500">·</span>
              <span className="text-amber-200 tabular-nums">
                TOWER {towerArrow} {towerDist}m
              </span>
              {safeDist !== null && safeArrow && (
                <>
                  <span className="text-slate-500">·</span>
                  <span className="text-emerald-300 tabular-nums">
                    SAFE {safeArrow} {safeDist}m
                  </span>
                </>
              )}
            </div>
          );
        })()}
        {/* Training Mode Live Control Drawer */}
        {!hideCombatControls && snapshot.trainingMode && (() => {
          const curBehavior: BotBehaviorMode = snapshot.botBehavior ?? 'stand';
          const curBotCount =
            snapshot.botCount ?? Object.values(snapshot.players).filter((p) => p.isBot).length;
          const infCharge = Boolean(snapshot.trainingInfiniteCharge);
          return (
            <div
              data-testid="training-controls-panel"
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              className="pointer-events-auto w-[326px] lg:w-[448px] bg-[#111118]/92 border-3 border-emerald-400 rounded-2xl px-2 py-1 lg:px-3 lg:py-2 text-white shadow-[4px_4px_0_#111118] max-h-[42vh] lg:max-h-none overflow-y-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] lg:text-xs font-black uppercase tracking-wider text-emerald-300">
                    Training Lab
                  </span>
                  <span className="text-[9px] lg:text-[10px] font-black bg-slate-800 px-1.5 py-0.5 rounded text-yellow-300">
                    {curBehavior.toUpperCase()} · {curBotCount} BOTS
                  </span>
                </div>
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="training-collapse-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    soundEngine.play('uiClick');
                    setTrainingCollapsed((c) => !c);
                  }}
                  aria-label={trainingCollapsed ? 'Expand Training Controls' : 'Collapse Training Controls'}
                  className="bg-slate-800 hover:bg-slate-700 text-white px-1.5 py-0.5 rounded-lg border border-slate-600 flex items-center gap-0.5 text-[10px] font-black"
                >
                  {trainingCollapsed ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {!trainingCollapsed && (
                <div className="mt-1 lg:mt-1.5 flex flex-col gap-1 lg:gap-1.5">
                  {/* Row 1: Bot Behavior (Stand / Move / Attack) + Bot Count + Reset */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1" role="group" aria-label="Bot Behavior">
                      {(['stand', 'move', 'attack'] as BotBehaviorMode[]).map((mode) => {
                        const active = curBehavior === mode;
                        const label = mode === 'stand' ? 'Stand' : mode === 'move' ? 'Move' : 'Attack';
                        return (
                          <button
                            key={mode}
                            type="button"
                            tabIndex={-1}
                            data-testid={`bot-mode-${mode}`}
                            onClick={(e) => {
                              e.currentTarget.blur();
                              soundEngine.play('uiClick');
                              onTrainingBotBehavior?.(mode);
                            }}
                            className={`px-2 sm:px-2.5 py-1 rounded-lg border-2 border-[#111118] font-black text-[10px] sm:text-xs transition-colors ${
                              active
                                ? mode === 'attack'
                                  ? 'bg-rose-500 text-white'
                                  : mode === 'move'
                                    ? 'bg-cyan-300 text-[#111118]'
                                    : 'bg-yellow-300 text-[#111118]'
                                : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        tabIndex={-1}
                        data-testid="bot-count-dec"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          soundEngine.play('uiClick');
                          onTrainingBotCount?.(Math.max(0, curBotCount - 1));
                        }}
                        aria-label="Decrease Bot Count"
                        className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 font-black text-xs flex items-center justify-center"
                      >
                        -
                      </button>
                      <span
                        data-testid="bot-count-value"
                        className="text-[10px] sm:text-xs font-black px-1 tabular-nums"
                      >
                        {curBotCount}
                      </span>
                      <button
                        type="button"
                        tabIndex={-1}
                        data-testid="bot-count-inc"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          soundEngine.play('uiClick');
                          onTrainingBotCount?.(Math.min(7, curBotCount + 1));
                        }}
                        aria-label="Increase Bot Count"
                        className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 font-black text-xs flex items-center justify-center"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        tabIndex={-1}
                        data-testid="training-reset-bots"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          soundEngine.play('uiClick');
                          onTrainingRespawnBots?.();
                        }}
                        aria-label="Reset Bots"
                        className="ml-0.5 px-2 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 border border-slate-500 font-black text-[10px] flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset
                      </button>
                    </div>
                  </div>

                  {/* Row 2: Switch Character + Permanent Charge Toggle + Instant Charge */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <select
                      data-testid="training-char-select"
                      value={me.skinId}
                      onChange={(e) => {
                        e.currentTarget.blur();
                        soundEngine.play('uiClick');
                        onTrainingChangeCharacter?.(e.target.value as SkinId);
                      }}
                      aria-label="Change Character"
                      className="bg-slate-800 text-white border-2 border-[#111118] rounded-lg px-1.5 py-1 text-[10px] sm:text-xs font-bold max-w-[148px] sm:max-w-[180px]"
                    >
                      {SKINS.map((sk, idx) => {
                        const ab = getCharacterAbilitySpec(sk.id);
                        return (
                          <option key={sk.id} value={sk.id}>
                            #{idx + 1} · {ab.name}
                          </option>
                        );
                      })}
                    </select>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        tabIndex={-1}
                        data-testid="training-perm-charge-btn"
                        aria-pressed={infCharge}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          soundEngine.play('uiClick');
                          onTrainingToggleInfiniteCharge?.(!infCharge);
                        }}
                        className={`px-2 py-1 rounded-lg border-2 border-[#111118] font-black text-[10px] sm:text-xs flex items-center gap-1 shrink-0 ${
                          infCharge
                            ? 'bg-amber-300 text-[#111118]'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        <Zap className="w-3 h-3" />
                        {infCharge ? 'Perm Charge: ON' : 'Perm Charge: OFF'}
                      </button>

                      <button
                        type="button"
                        tabIndex={-1}
                        data-testid="training-ult-ready"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          soundEngine.play('ultReady');
                          onTrainingReadyUlt?.();
                        }}
                        aria-label="Charge Ult and Reset Cooldowns"
                        className="px-2 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 border-2 border-[#111118] font-black text-[10px] sm:text-xs text-yellow-200 flex items-center gap-1 shrink-0"
                      >
                        <Sparkles className="w-3 h-3" />
                        Max
                      </button>
                    </div>
                  </div>

                  {/* Row 3: Give Any Item */}
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10px] font-black uppercase text-slate-300">
                      Item Loadout
                    </span>
                    <div className="flex items-center gap-1 min-w-0">
                      <select
                        data-testid="training-item-select"
                        value={selectedTrainingItem}
                        onChange={(e) => {
                          e.currentTarget.blur();
                          setSelectedTrainingItem(e.target.value as ItemId);
                        }}
                        aria-label="Select Training Item"
                        className="bg-slate-800 text-white border-2 border-[#111118] rounded-lg px-1.5 py-1 text-[10px] sm:text-xs font-bold max-w-[145px] sm:max-w-[180px]"
                      >
                        {ALL_ITEM_IDS.map((itemId) => (
                          <option key={itemId} value={itemId}>
                            {ITEMS[itemId].name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        tabIndex={-1}
                        data-testid="training-give-item"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          soundEngine.play('pickup');
                          onTrainingGrantItem?.(selectedTrainingItem);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#111118] border-2 border-[#111118] font-black text-[10px] sm:text-xs shrink-0"
                      >
                        Give Item
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Top Score Strip (regular Trophy Raid matches) */}
        {!hideCombatControls && !snapshot.trainingMode && (
          <div
            data-testid="trophy-score-strip"
            className="flex flex-wrap items-center justify-center gap-1 bg-[#111118]/85 border-2 border-[#111118] px-2 py-1 rounded-xl shadow-[2px_2px_0_#111118]"
          >
            {scorePlayers.map((p) => {
              const col = getPlayerIdentityColor(p.slotIndex);
              const isLeader = topDeliveries > 0 && p.deliveriesCount === topDeliveries;
              const isMe = p.id === myId;
              return (
                <div
                  key={p.id}
                  style={{ borderColor: isLeader ? '#facc15' : col }}
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded-lg border text-[10px] font-black leading-none ${
                    isLeader
                      ? 'bg-yellow-300 text-[#111118]'
                      : isMe
                        ? 'bg-slate-700 text-white'
                        : 'bg-slate-900/90 text-slate-100'
                  }`}
                >
                  <span
                    style={{ backgroundColor: col }}
                    className="w-2 h-2 rounded-full border border-[#111118] shrink-0"
                  />
                  {isLeader && <Crown className="w-2.5 h-2.5 text-amber-700 shrink-0" />}
                  <span className="max-w-[54px] truncate">{p.name}</span>
                  <span className="tabular-nums font-black">
                    {p.deliveriesCount}/{snapshot.trophiesToWin}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* 2-second UI-only Ultimate Banner in user's identity color */}
        {activeBanners.slice(-1).map((b) => (
          <div
            key={b.id}
            data-testid="ultimate-banner"
            style={{ backgroundColor: b.playerColor }}
            className="border-4 border-[#111118] text-white px-4 py-1.5 rounded-2xl font-black text-xs sm:text-sm text-center shadow-[4px_4px_0_#111118] drop-shadow"
          >
            <span className="bg-[#111118]/85 text-yellow-300 px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              {b.playerName} used {b.ultName}!
            </span>
          </div>
        ))}

        {bannerAlert && (
          <div
            data-testid="comic-alert-banner"
            className={`w-full border-4 border-[#111118] px-4 py-1.5 rounded-2xl font-black text-xs sm:text-sm text-center flex items-center justify-center gap-2 shadow-[4px_4px_0_#111118] ${
              bannerAlert.kind === 'bridge_shift'
                ? 'bg-cyan-400 text-[#111118]'
                : bannerAlert.kind === 'clutch_beacon'
                  ? 'bg-amber-400 text-[#111118]'
                  : 'bg-rose-600 text-white'
            }`}
          >
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${
                bannerAlert.kind === 'bridge_shift' || bannerAlert.kind === 'clutch_beacon'
                  ? 'text-[#111118]'
                  : 'text-yellow-300'
              }`}
            />
            <span>{bannerAlert.text}</span>
          </div>
        )}

        {!bannerAlert && persistentChipText && (
          <div
            data-testid="persistent-alert-chip"
            className={`${persistentChipColor} border-2 border-[#111118] px-3 py-1 rounded-full font-black text-[11px] flex items-center gap-1.5 shadow-[2px_2px_0_#111118]`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>{persistentChipText}</span>
          </div>
        )}

        {me.carryingLoot && (
          <div className="flex flex-col items-center gap-1">
            <div className="bg-yellow-300 text-[#111118] border-3 border-[#111118] px-3.5 py-1 rounded-xl font-black text-xs flex items-center gap-2 shadow-[3px_3px_0_#111118]">
              <img
                src={assets.trophies[me.carryingLoot.trophyId]}
                alt="Carried Trophy"
                referrerPolicy="no-referrer"
                className="w-6 h-6 object-contain"
              />
              <span>CARRYING LOOT — RUN TO YOUR SAFE!</span>
            </div>
            <div className="bg-rose-600 text-white border-2 border-[#111118] px-2.5 py-0.5 rounded-lg font-black text-[10px]">
              {me.carryingLoot.ownerName} CAN SEE YOU
            </div>
          </div>
        )}

        {showCombatButtons && spaceBootsActive && (
          <div
            data-testid="space-boots-bar"
            className="bg-[#111118]/90 border-2 border-cyan-400 rounded-xl px-3 py-1.5 w-60 shadow-[3px_3px_0_#111118]"
          >
            <div className="flex items-center justify-between text-[10px] font-black text-cyan-300 mb-1">
              <span>WALK ON AIR · LOOK TO FLY</span>
              <span className="tabular-nums text-white">{spaceBootsRemaining.toFixed(1)}s</span>
            </div>
            <div className="w-full h-2 bg-slate-700 rounded-full overflow-hidden border border-[#111118]">
              <div
                style={{
                  width: `${Math.max(0, Math.min(100, (spaceBootsRemaining / SPACE_BOOTS_CONFIG.durationSec) * 100))}%`,
                }}
                className={`h-full transition-all duration-100 ${
                  spaceBootsRemaining <= SPACE_BOOTS_CONFIG.warnThresholdSec
                    ? 'bg-orange-400 animate-pulse'
                    : 'bg-cyan-400'
                }`}
              />
            </div>
          </div>
        )}

        {/* Pickup & Victim Notification Toasts */}
        {myNotifications.slice(-2).map((n) => (
          <div
            key={n.id}
            data-testid={`hud-notification-${n.kind}`}
            className={`px-3 py-1 rounded-xl border-2 border-[#111118] font-black text-xs flex items-center gap-1.5 shadow-[2px_2px_0_#111118] ${
              n.kind === 'victim'
                ? 'bg-orange-500 text-white'
                : 'bg-cyan-300 text-[#111118]'
            }`}
          >
            {n.itemId && (
              <img
                src={assets.items[n.itemId]}
                alt=""
                referrerPolicy="no-referrer"
                className="w-4 h-4 object-contain"
              />
            )}
            <span>{n.text}</span>
          </div>
        ))}
      </div>

      {/* Top-Right Cluster: Optional FPS Pill + Layout-Driven Minimap + Pause Button */}
      <div className="fixed top-2.5 right-2.5 pointer-events-auto flex flex-col items-end gap-1.5">
        <div className="flex items-start gap-1.5 sm:gap-2">
          {hudSettings.showFpsCounter && fpsDiag && (
            <div
              data-testid="fps-counter"
              className="hidden sm:flex items-center gap-1.5 bg-[#111118]/90 text-emerald-300 border-2 border-[#111118] px-2.5 py-1 rounded-xl text-[10px] font-black tabular-nums shadow-[2px_2px_0_#111118]"
            >
              <span>{fpsDiag.fps} FPS</span>
              <span className="text-slate-500">·</span>
              <span className="text-cyan-300">{fpsDiag.drawCalls} DC</span>
            </div>
          )}

          {!hideCombatControls && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="minimap-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.currentTarget.blur();
                soundEngine.play('uiClick');
                setFullMapOpen(true);
              }}
              aria-label="Expand Full Arena Map"
              className="relative w-[84px] h-[84px] sm:w-[144px] sm:h-[144px] rounded-xl border-3 border-[#111118] bg-[#c8dfb0] overflow-hidden shadow-[3px_3px_0_#111118] hover:border-yellow-300 transition-colors"
            >
              <canvas
                ref={minimapCanvasRef}
                className="w-full h-full block"
              />
              <span className="absolute bottom-1 right-1 bg-[#111118]/80 text-white rounded p-0.5 pointer-events-none">
                <Maximize2 className="w-2.5 h-2.5" />
              </span>
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause Game"
            className="manga-btn bg-rose-500 text-white w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>

        {hudSettings.showFpsCounter && fpsDiag && (
          <div
            data-testid="fps-counter-mobile"
            className="sm:hidden flex items-center gap-1 bg-[#111118]/90 text-emerald-300 border-2 border-[#111118] px-2 py-0.5 rounded-lg text-[9px] font-black tabular-nums shadow-[2px_2px_0_#111118]"
          >
            <span>{fpsDiag.fps} FPS</span>
            <span className="text-slate-500">·</span>
            <span className="text-cyan-300">{fpsDiag.drawCalls} DC</span>
          </div>
        )}

        {hudSettings.showPerfOverlay && perfSnapshot && (
          <div
            data-testid="perf-overlay"
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed left-2.5 top-[132px] z-30 pointer-events-auto w-[240px] bg-[#0f1322]/94 border-2 border-cyan-400 rounded-xl p-2 text-[9px] font-mono text-slate-100 leading-tight shadow-[3px_3px_0_#111118] space-y-1"
          >
            <div className="flex items-center justify-between text-[10px] font-black border-b border-cyan-400/35 pb-0.5">
              <span className="text-emerald-300">
                {perfSnapshot.fps} FPS · {perfSnapshot.preset.toUpperCase()}
              </span>
              <span className="text-cyan-300">
                {Math.round(perfSnapshot.renderScale * 100)}% · SH {perfSnapshot.shadowSize}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-2 tabular-nums">
              <span>avg: {perfSnapshot.avgMs} ms</span>
              <span>p95: {perfSnapshot.p95Ms} ms</span>
              <span>p99: {perfSnapshot.p99Ms} ms</span>
              <span>max: {perfSnapshot.worstMs} ms</span>
            </div>
            <div className="border-t border-white/10 pt-0.5 grid grid-cols-2 gap-x-2 tabular-nums text-slate-300">
              <span>in: {perfSnapshot.sections.inputMs}ms</span>
              <span>sim: {perfSnapshot.sections.simMs}ms</span>
              <span>phy: {perfSnapshot.sections.physicsMs}ms</span>
              <span>ani: {perfSnapshot.sections.animMs}ms</span>
              <span>vfx: {perfSnapshot.sections.vfxMs}ms</span>
              <span>ui: {perfSnapshot.sections.uiMs}ms</span>
              <span className="text-amber-300">cpu: {perfSnapshot.sections.renderCpuMs}ms</span>
              <span className="text-sky-300">
                gpu:{' '}
                {perfSnapshot.sections.gpuMs !== null
                  ? `${perfSnapshot.sections.gpuMs}ms`
                  : perfSnapshot.sections.gpuTimerSupported
                    ? 'wait'
                    : 'cpu-only'}
              </span>
            </div>
            <div className="border-t border-white/10 pt-0.5 grid grid-cols-2 gap-x-2 tabular-nums text-cyan-200">
              <span>DC: {perfSnapshot.renderInfo.drawCalls}</span>
              <span>Tris: {perfSnapshot.renderInfo.triangles.toLocaleString()}</span>
              <span>Geo: {perfSnapshot.renderInfo.geometries}</span>
              <span>Tex: {perfSnapshot.renderInfo.textures}</span>
              <span>Prog: {perfSnapshot.renderInfo.programs}</span>
              <span>RT: {perfSnapshot.renderInfo.renderTargets}</span>
              <span>TexM: {perfSnapshot.renderInfo.textureMemMB}MB</span>
              <span>
                Heap:{' '}
                {perfSnapshot.memory.heapUsedMB !== null
                  ? `${perfSnapshot.memory.heapUsedMB}MB`
                  : 'n/a'}
              </span>
              <span>ΔHeap: {perfSnapshot.memory.heapGrowthMB}MB</span>
              <span>GC: {perfSnapshot.memory.gcPauseMaxMs}ms</span>
              <span>LT: {perfSnapshot.memory.longTaskCount}</span>
              <span>LTmx: {perfSnapshot.memory.longTaskMaxMs}ms</span>
            </div>
            <div className="border-t border-white/10 pt-0.5 tabular-nums text-emerald-200">
              TX: {perfSnapshot.network.txBytesPerSec}B/s ({perfSnapshot.network.txPacketsPerSec}p/s)
              {' · '}
              RX: {perfSnapshot.network.rxBytesPerSec}B/s ({perfSnapshot.network.rxPacketsPerSec}p/s)
            </div>
            {perfSnapshot.adaptiveLog.length > 0 && (
              <div className="border-t border-white/10 pt-0.5 text-[8px] text-amber-200 space-y-0.5 max-h-14 overflow-hidden">
                {perfSnapshot.adaptiveLog.slice(0, 3).map((line, i) => (
                  <div key={`${i}-${line}`} className="truncate">
                    {line}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {(hudSettings.debugOverlay || snapshot.trainingMode) && onCycleConceptShot && onCaptureAndCritique && (
          <div className="flex flex-wrap items-center justify-end gap-1.5 max-w-[230px]">
            <button
              type="button"
              tabIndex={-1}
              data-testid="concept-shot-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.currentTarget.blur();
                soundEngine.play('uiClick');
                onCycleConceptShot();
              }}
              className="bg-amber-300 hover:bg-amber-200 text-[#111118] border-2 border-[#111118] px-2 py-1 rounded-lg font-black text-[10px] flex items-center gap-1 shadow-[2px_2px_0_#111118]"
            >
              <Eye className="w-3 h-3" />
              <span>{activeViewpointLabel ? `Shot: ${activeViewpointLabel}` : 'Concept shot'}</span>
            </button>
            {activeViewpointLabel && onResetLiveCamera && (
              <button
                type="button"
                tabIndex={-1}
                data-testid="live-cam-btn"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.currentTarget.blur();
                  soundEngine.play('uiClick');
                  onResetLiveCamera();
                }}
                className="bg-slate-800 hover:bg-slate-700 text-white border-2 border-[#111118] px-2 py-1 rounded-lg font-black text-[10px] shadow-[2px_2px_0_#111118]"
              >
                Live Cam
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              data-testid="capture-critique-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.currentTarget.blur();
                soundEngine.play('uiClick');
                onCaptureAndCritique();
              }}
              className="bg-cyan-300 hover:bg-cyan-200 text-[#111118] border-2 border-[#111118] px-2 py-1 rounded-lg font-black text-[10px] flex items-center gap-1 shadow-[2px_2px_0_#111118]"
            >
              <Camera className="w-3 h-3" />
              <span>Capture & Critique</span>
            </button>
          </div>
        )}
      </div>

      {/* Visual Capture & Critique Modal */}
      {critiqueState && (
        <div
          data-testid="visual-critique-modal"
          role="dialog"
          aria-label="Capture and Critique"
          className="fixed inset-0 z-50 pointer-events-auto flex items-center justify-center bg-black/75 p-3 sm:p-4"
          onPointerDown={() => onCloseCritique?.()}
        >
          <div
            className="manga-panel w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl p-3 sm:p-4 space-y-3"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-3 border-[#111118] pb-2">
              <div>
                <h2 className="font-black text-base sm:text-lg text-[#111118] leading-none">
                  VISUAL CAPTURE &amp; CRITIQUE
                </h2>
                <div className="text-[11px] font-bold text-slate-600 mt-0.5">
                  Viewpoint: {critiqueState.viewpointLabel} · {critiqueState.width}×{critiqueState.height}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {onStepConceptShot && (
                  <>
                    <button
                      type="button"
                      onClick={() => onStepConceptShot(-1)}
                      className="manga-btn bg-amber-200 text-[#111118] px-2 py-1 rounded-lg text-xs font-black"
                    >
                      Prev Shot
                    </button>
                    <button
                      type="button"
                      onClick={() => onStepConceptShot(1)}
                      className="manga-btn bg-amber-300 text-[#111118] px-2 py-1 rounded-lg text-xs font-black"
                    >
                      Next Shot
                    </button>
                  </>
                )}
                <button
                  type="button"
                  data-testid="critique-close-btn"
                  onClick={() => onCloseCritique?.()}
                  aria-label="Close Capture and Critique"
                  className="manga-btn bg-rose-500 text-white px-2.5 py-1 rounded-xl font-black"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-2">
                <div className="border-3 border-[#111118] rounded-xl overflow-hidden bg-slate-900 shadow-[3px_3px_0_#111118]">
                  <img
                    src={critiqueState.dataUrl}
                    alt="Captured Viewport"
                    className="w-full h-auto block"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {onRunAiCritique && (
                    <button
                      type="button"
                      data-testid="run-ai-critique-btn"
                      disabled={Boolean(critiqueState.aiLoading)}
                      onClick={() => onRunAiCritique()}
                      className="manga-btn bg-purple-500 hover:bg-purple-400 disabled:opacity-60 text-white px-3 py-1.5 rounded-xl text-xs font-black"
                    >
                      {critiqueState.aiLoading ? 'Critiquing vs Concept Art...' : 'AI Critique vs Concept Art'}
                    </button>
                  )}
                  {onRunFlickerCheck && (
                    <button
                      type="button"
                      data-testid="run-flicker-check-btn"
                      onClick={() => onRunFlickerCheck()}
                      className="manga-btn bg-emerald-300 hover:bg-emerald-200 text-[#111118] px-3 py-1.5 rounded-xl text-xs font-black"
                    >
                      Run 30-Frame Catwalk Flicker Test
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="bg-slate-50 border-2 border-[#111118] rounded-xl p-2.5 space-y-1">
                  <div className="font-black text-[#111118] uppercase text-[11px]">
                    Measured Image &amp; Budget Metrics
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-bold text-slate-700 tabular-nums">
                    <span>Sun / Shade Ratio:</span>
                    <span className={critiqueState.metrics.sunShadeRatio >= 1.25 ? 'text-emerald-700 font-black' : 'text-rose-700 font-black'}>
                      {critiqueState.metrics.sunShadeRatio} (≥1.25)
                    </span>
                    <span>Ink Edge Pixels:</span>
                    <span className={critiqueState.metrics.inkEdgePixelPct >= 3 && critiqueState.metrics.inkEdgePixelPct <= 12 ? 'text-emerald-700 font-black' : 'text-amber-700 font-black'}>
                      {critiqueState.metrics.inkEdgePixelPct}% (3–12%)
                    </span>
                    <span>Non-Sky Saturation:</span>
                    <span className={critiqueState.metrics.nonSkyMeanSat >= 0.3 && critiqueState.metrics.nonSkyMeanSat <= 0.55 ? 'text-emerald-700 font-black' : 'text-amber-700 font-black'}>
                      {critiqueState.metrics.nonSkyMeanSat} (0.30–0.55)
                    </span>
                    <span>Max Hue Bin:</span>
                    <span className={critiqueState.metrics.maxHueBinPct <= 45 ? 'text-emerald-700 font-black' : 'text-rose-700 font-black'}>
                      {critiqueState.metrics.maxHueBinPct}% (≤45%)
                    </span>
                    <span>Camera FOV (H / V):</span>
                    <span className="text-[#111118] font-black">
                      {critiqueState.diagnostics.hFovDeg}° / {critiqueState.diagnostics.vFovDeg}°
                    </span>
                    <span>Draw Calls / Tris:</span>
                    <span className="text-[#111118] font-black">
                      {critiqueState.diagnostics.drawCalls} / {critiqueState.diagnostics.triangles.toLocaleString()}
                    </span>
                    <span>Texture Mem / PostFX:</span>
                    <span className="text-[#111118] font-black">
                      {critiqueState.diagnostics.textureMemMB} MB / {critiqueState.diagnostics.postFxMs} ms
                    </span>
                    <span>Preset / Gray Card:</span>
                    <span className="text-[#111118] font-black">
                      {critiqueState.diagnostics.graphicsPreset} · {critiqueState.diagnostics.grayCardPassed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                </div>

                {critiqueState.flickerReport && (
                  <div className="bg-emerald-50 border-2 border-[#111118] rounded-xl p-2.5 space-y-1">
                    <div className="font-black text-[11px] text-[#111118]">
                      Catwalk 30-Frame Flicker Check:{' '}
                      <span className={critiqueState.flickerReport.passed ? 'text-emerald-700' : 'text-rose-700'}>
                        {critiqueState.flickerReport.passed ? 'PASS' : 'FAIL'} (max {critiqueState.flickerReport.maxChangedPct}%)
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[11px] font-bold text-slate-700 tabular-nums">
                      {critiqueState.flickerReport.perCatwalk.map((c) => (
                        <div key={c.id}>
                          {c.id}: {c.maxChangedPct}%
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {critiqueState.aiError && (
                  <div className="bg-rose-50 border-2 border-rose-600 rounded-xl p-2.5 text-rose-800 font-bold">
                    {critiqueState.aiError}
                  </div>
                )}

                {critiqueState.aiResult && (
                  <div className="bg-purple-50 border-2 border-[#111118] rounded-xl p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between font-black text-purple-900">
                      <span>Concept Match Score</span>
                      <span className="text-base">{critiqueState.aiResult.score}/100</span>
                    </div>
                    <p className="font-bold text-slate-800">{critiqueState.aiResult.summary}</p>
                    {critiqueState.aiResult.strengths.length > 0 && (
                      <div>
                        <div className="font-black text-emerald-800 text-[11px]">Strengths</div>
                        <ul className="list-disc pl-4 font-bold text-slate-700">
                          {critiqueState.aiResult.strengths.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {critiqueState.aiResult.defects.length > 0 && (
                      <div>
                        <div className="font-black text-rose-800 text-[11px]">Defects to Fix</div>
                        <ul className="list-disc pl-4 font-bold text-slate-700">
                          {critiqueState.aiResult.defects.map((d, i) => (
                            <li key={i}>{d}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full Tactical Map Modal */}
      {fullMapOpen && (
        <div
          data-testid="full-tactical-map-modal"
          role="dialog"
          aria-label="Full Tactical Map"
          className="fixed inset-0 z-50 pointer-events-auto flex items-center justify-center bg-black/75 p-4"
          onPointerDown={() => setFullMapOpen(false)}
        >
          <div
            className="manga-panel rounded-2xl p-3 sm:p-4 flex flex-col items-center gap-3 max-w-[94vw]"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between gap-4 border-b-3 border-[#111118] pb-2">
              <div>
                <h2 className="font-black text-base sm:text-lg text-[#111118] leading-none">
                  CITY ARENA TACTICAL MAP
                </h2>
                <div className="text-[11px] font-bold text-slate-600 mt-0.5">
                  {LAYOUT.sizeMeters}m × {LAYOUT.sizeMeters}m · Central Clock Tower Plaza · Vaults V1–V8
                </div>
              </div>
              <button
                type="button"
                data-testid="full-map-close-btn"
                onClick={() => setFullMapOpen(false)}
                aria-label="Close Full Tactical Map"
                className="manga-btn bg-rose-500 text-white px-2.5 py-1 rounded-xl font-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="border-3 border-[#111118] rounded-xl overflow-hidden bg-[#c8dfb0] shadow-[4px_4px_0_#111118]">
              <canvas
                ref={fullMapCanvasRef}
                style={{
                  width: isNarrowPortrait ? 310 : 480,
                  height: isNarrowPortrait ? 310 : 480,
                }}
                className="block"
              />
            </div>

            <div className="w-full flex flex-wrap items-center justify-center gap-3 text-[11px] font-black text-[#111118]">
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded-full bg-yellow-400 border border-[#111118]" /> You
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded-full bg-emerald-500 border border-[#111118]" /> Your Safe
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded-full bg-sky-400 border border-[#111118]" /> Active Vault
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded-full bg-rose-500 border border-[#111118]" /> Loose Trophy / Thief
              </span>
              <span className="flex items-center gap-1">
                <span className="w-3 h-3 rounded-full bg-yellow-300 border border-[#111118]" /> Jump Pad
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Objective & Ultimate Detail Modal */}
      {objectiveDetailOpen && (
        <div
          data-testid="objective-detail-modal"
          className="fixed inset-0 z-50 pointer-events-auto flex items-center justify-center bg-black/65 p-4"
          onPointerDown={() => setObjectiveDetailOpen(false)}
        >
          <div
            className="manga-panel w-full max-w-md rounded-2xl p-4 sm:p-5 space-y-3"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-3 border-[#111118] pb-2">
              <div className="flex items-center gap-2">
                <CharacterFaceIcon skinId={me.skinId} size={36} />
                <div>
                  <div className="font-black text-base text-[#111118]">{charSpec.name}</div>
                  <div className="flex items-center gap-0.5 text-[10px] font-black text-amber-600">
                    {[1, 2, 3].map((st) => (
                      <Star
                        key={st}
                        className={`w-3 h-3 ${
                          st <= charSpec.tier ? 'fill-amber-400 text-[#111118]' : 'text-slate-300'
                        }`}
                      />
                    ))}
                    <span className="ml-1 text-slate-600">Effort {charSpec.effortUnits}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setObjectiveDetailOpen(false)}
                aria-label="Close Objective Detail"
                className="manga-btn bg-rose-500 text-white px-2.5 py-1 rounded-xl font-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-cyan-50 border-2 border-[#111118] rounded-xl p-3">
              <div className="flex items-center justify-between text-xs font-black text-cyan-800 mb-0.5">
                <span className="flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5" />
                  ABILITY: {abilitySpec.name}
                </span>
                <span>{abilitySpec.cooldownSec}s CD</span>
              </div>
              <p className="text-xs font-bold text-slate-700 mb-1.5">{abilitySpec.description}</p>
              <div className="text-[11px] font-black text-emerald-800 border-t border-cyan-200 pt-1">
                PASSIVE ({abilitySpec.passiveName}):{' '}
                <span className="font-bold text-slate-700">{abilitySpec.passiveDescription}</span>
              </div>
            </div>

            <div className="bg-emerald-50 border-2 border-[#111118] rounded-xl p-3">
              <div className="flex items-center justify-between text-xs font-black mb-1">
                <span>OBJECTIVE REQUIREMENT</span>
                <span>{me.objective.fractionText}</span>
              </div>
              <p className="text-xs font-bold text-slate-800 mb-2">{charSpec.description}</p>
              <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden border border-[#111118]">
                <div
                  style={{ width: `${Math.round(objNorm * 100)}%` }}
                  className="h-full bg-emerald-400"
                />
              </div>
            </div>

            <div className="bg-purple-50 border-2 border-[#111118] rounded-xl p-3">
              <div className="text-xs font-black text-purple-800 flex items-center gap-1.5 mb-1">
                <Sparkles className="w-4 h-4" />
                ULTIMATE: {ultMeta.name}
              </div>
              <p className="text-xs font-bold text-slate-700">{ultMeta.desc}</p>
            </div>
          </div>
        </div>
      )}

      {/* First-Pickup Item Tutorial Card (2.4s, once per item) */}
      {tutorialItem && ITEMS[tutorialItem] && (
        <div
          data-testid="item-tutorial-card"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 bg-white border-4 border-[#111118] rounded-2xl px-4 py-2.5 flex items-center gap-3 max-w-xs shadow-[4px_4px_0_#111118]"
        >
          <img
            src={assets.items[tutorialItem]}
            alt={ITEMS[tutorialItem].name}
            referrerPolicy="no-referrer"
            className="w-11 h-11 object-contain shrink-0"
          />
          <div>
            <div className="font-black text-xs text-[#111118] uppercase flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              {ITEMS[tutorialItem].name}
            </div>
            <div className="text-[11px] font-bold text-slate-700 leading-tight">
              {ITEMS[tutorialItem].description}
            </div>
            <div className="text-[10px] font-black text-emerald-700 mt-0.5">
              {ITEMS[tutorialItem].actionPrompt}
            </div>
          </div>
        </div>
      )}

      {/* Optional Debug Telemetry Overlay + Objective/Ability/Lockpick Telemetry */}
      {hudSettings.debugOverlay && (
        <div
          data-testid="movement-debug-overlay"
          className="fixed bottom-2 left-1/2 -translate-x-1/2 bg-[#111118]/92 border-2 border-cyan-400 rounded-xl px-3 py-2 font-mono text-[10px] text-cyan-200 leading-tight pointer-events-none max-w-[94vw]"
        >
          <div className="font-black text-cyan-300 text-center mb-0.5">
            SPEED {horizSpeed.toFixed(1)} u/s (vy {me.vy.toFixed(1)}) · GND:{me.grounded ? 'Y' : 'N'}{' '}
            · SPR:{me.sprinting ? 'Y' : 'N'} · SLD:{me.sliding ? `${me.slideTimer.toFixed(1)}s` : 'N'}
          </div>
          <div className="text-center text-[9px] text-slate-300 mb-1">
            POS ({me.x.toFixed(1)}, {me.y.toFixed(1)}, {me.z.toFixed(1)})
          </div>

          {lockpickDebug && (
            <div
              data-testid="lockpick-debug-line"
              className="text-[9px] text-yellow-300 border-t border-cyan-800 py-0.5 mb-1 text-center"
            >
              LOCKPICK: {lockpickDebug.result.toUpperCase()} · raw {lockpickDebug.rawPosPct.toFixed(1)}%
              → -40ms {lockpickDebug.compensatedPosPct.toFixed(1)}% · zone [
              {lockpickDebug.graceLeftPct.toFixed(0)}..{lockpickDebug.graceRightPct.toFixed(0)}%]
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border-t border-cyan-700 pt-1">
            <table data-testid="objective-telemetry-table" className="w-full text-[9px]">
              <thead>
                <tr className="text-yellow-300 text-left">
                  <th className="pr-1.5">Objective</th>
                  <th className="pr-1.5">Tier</th>
                  <th className="pr-1.5">Done</th>
                  <th>Avg</th>
                </tr>
              </thead>
              <tbody>
                {telemetryRows.map((row) => (
                  <tr key={row.skinId} className="text-slate-200">
                    <td className="pr-1.5">{row.objectiveName}</td>
                    <td className="pr-1.5">T{row.tier}</td>
                    <td className="pr-1.5">{row.completions}</td>
                    <td>{row.avgSec.toFixed(1)}s</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <table data-testid="ability-telemetry-table" className="w-full text-[9px]">
              <thead>
                <tr className="text-emerald-300 text-left">
                  <th className="pr-1.5">Ability</th>
                  <th className="pr-1.5">Use</th>
                  <th className="pr-1.5">Hit</th>
                  <th>Loot</th>
                </tr>
              </thead>
              <tbody>
                {abilityTelemetryRows.map((row) => (
                  <tr key={row.abilityId} className="text-slate-200">
                    <td className="pr-1.5">{row.abilityName}</td>
                    <td className="pr-1.5">{row.uses}</td>
                    <td className="pr-1.5">{row.hits}</td>
                    <td>{row.lootOutcomes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Left Floating Virtual Joystick Visual */}
      {showCombatButtons && (
        <div
          style={{
            left: floatingCenter ? `${floatingCenter.x}px` : `${hudSettings.joystick.xPct}%`,
            top: floatingCenter ? `${floatingCenter.y}px` : `${hudSettings.joystick.yPct}%`,
            opacity: hudSettings.opacity,
            transform: `translate(-50%, -50%) scale(${hudSettings.joystick.scale})`,
          }}
          className="fixed pointer-events-none w-36 h-36 rounded-full bg-slate-900/50 border-4 border-[#111118] flex items-center justify-center"
        >
          <div
            style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
            className="w-14 h-14 rounded-full bg-yellow-300 border-3 border-[#111118] shadow-[2px_2px_0_#111118]"
          />
        </div>
      )}

      {/* Circular ULTIMATE BUTTON (customizable layout next to PUNCH) */}
      {showActionButtons && (
        <div
          style={{
            left: `${ultPosX}%`,
            top: `${ultPosY}%`,
            opacity: hudSettings.opacity,
            transform: `translate(-50%, -50%) scale(${ultBtnLayout.scale * compactScale})`,
          }}
          className="fixed pointer-events-none flex flex-col items-center"
        >
          {ultReadyToFire && (
            <div className="relative z-20 -mb-2 bg-yellow-300 text-[#111118] border-2 border-[#111118] px-1.5 py-0.2 rounded-md font-black text-[8px] whitespace-nowrap shadow-[1px_1px_0_#111118]">
              ULT READY
            </div>
          )}
          {ultLast10Lock && (
            <div className="relative z-20 -mb-2 bg-purple-900 text-yellow-200 border-2 border-[#111118] px-1.5 py-0.2 rounded-md font-black text-[8px] whitespace-nowrap">
              LOCKED &lt;10s
            </div>
          )}

          <button
            type="button"
            tabIndex={-1}
            data-testid="ultimate-btn"
            disabled={!ultReadyToFire}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              if (!ultReadyToFire) return;
              ultPointerIdRef.current = e.pointerId;
              lastUltPosRef.current = { x: e.clientX, y: e.clientY };
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
            }}
            onPointerMove={(e) => {
              if (ultPointerIdRef.current !== e.pointerId) return;
              const dx = e.clientX - lastUltPosRef.current.x;
              const dy = e.clientY - lastUltPosRef.current.y;
              lastUltPosRef.current = { x: e.clientX, y: e.clientY };
              inputManager.addLookDelta(dx, dy);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              if (ultPointerIdRef.current !== e.pointerId) return;
              ultPointerIdRef.current = null;
              try {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              } catch {
                // ignore
              }
              if (ultReadyToFire) {
                onActivateUltimate();
              }
            }}
            onPointerCancel={() => {
              ultPointerIdRef.current = null;
            }}
            aria-label={
              ultReadyToFire
                ? `Activate Ultimate ${ultMeta.name}`
                : `Ultimate locked (${me.objective.fractionText})`
            }
            className={`relative pointer-events-auto touch-none w-[74px] h-[74px] rounded-full flex items-center justify-center border-3 border-[#111118] ${
              ultReadyToFire
                ? 'bg-yellow-300 ring-4 ring-purple-500 shadow-[0_0_18px_rgba(250,204,21,0.95)] cursor-pointer animate-pulse'
                : 'bg-[#1a182b]/90 text-white shadow-[3px_3px_0_#111118]'
            }`}
          >
            {/* Radial Progress Ring */}
            <svg
              viewBox="0 0 100 100"
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
            >
              <circle cx={50} cy={50} r={43} fill="none" stroke="#334155" strokeWidth={8} />
              <circle
                cx={50}
                cy={50}
                r={43}
                fill="none"
                stroke={ultReadyToFire ? '#a855f7' : objUnlocked ? '#94a3b8' : '#facc15'}
                strokeWidth={8}
                strokeDasharray={`${2 * Math.PI * 43}`}
                strokeDashoffset={`${2 * Math.PI * 43 * (1 - objNorm)}`}
                strokeLinecap="round"
              />
            </svg>

            <div className="relative z-10 flex flex-col items-center justify-center">
              <CharacterFaceIcon skinId={me.skinId} size={34} />
              <span className="font-black text-[8px] leading-none px-1 py-0.5 rounded bg-[#111118] text-yellow-300 -mt-1 flex items-center gap-0.5">
                {!ultReadyToFire && <Lock className="w-2.5 h-2.5" />}
                {ultReadyToFire ? 'READY!' : me.objective.fractionText}
              </span>
            </div>
          </button>
        </div>
      )}

      {/* Circular CHARACTER ABILITY BUTTON with radial cooldown indicator */}
      {showActionButtons && (
        <div
          style={{
            left: `${abilityPosX}%`,
            top: `${abilityBtnLayout.yPct}%`,
            opacity: hudSettings.opacity,
            transform: `translate(-50%, -50%) scale(${abilityBtnLayout.scale * compactScale})`,
          }}
          className="fixed pointer-events-none flex flex-col items-center"
        >
          <button
            type="button"
            tabIndex={-1}
            data-testid="ability-btn"
            disabled={!abilityReadyToFire}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              if (!abilityReadyToFire) return;
              abilityPointerIdRef.current = e.pointerId;
              lastAbilityPosRef.current = { x: e.clientX, y: e.clientY };
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
            }}
            onPointerMove={(e) => {
              if (abilityPointerIdRef.current !== e.pointerId) return;
              const dx = e.clientX - lastAbilityPosRef.current.x;
              const dy = e.clientY - lastAbilityPosRef.current.y;
              lastAbilityPosRef.current = { x: e.clientX, y: e.clientY };
              inputManager.addLookDelta(dx, dy);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              if (abilityPointerIdRef.current !== e.pointerId) return;
              abilityPointerIdRef.current = null;
              try {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              } catch {
                // ignore
              }
              if (abilityReadyToFire) {
                onActivateAbility();
              }
            }}
            onPointerCancel={() => {
              abilityPointerIdRef.current = null;
            }}
            aria-label={
              abilityReadyToFire
                ? `Activate ${abilitySpec.name}`
                : `${abilitySpec.name} cooldown ${abilityCooldown.toFixed(1)}s`
            }
            className={`relative pointer-events-auto touch-none w-[66px] h-[66px] rounded-full flex flex-col items-center justify-center border-3 border-[#111118] ${
              abilityReadyToFire
                ? 'bg-cyan-300 text-[#111118] shadow-[0_0_12px_rgba(34,211,238,0.85)] cursor-pointer'
                : 'bg-[#1a182b]/90 text-slate-300 shadow-[3px_3px_0_#111118] opacity-80'
            }`}
          >
            <svg
              viewBox="0 0 100 100"
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
            >
              <circle cx={50} cy={50} r={43} fill="none" stroke="#334155" strokeWidth={8} />
              <circle
                cx={50}
                cy={50}
                r={43}
                fill="none"
                stroke={abilityReadyToFire ? '#06b6d4' : '#38bdf8'}
                strokeWidth={8}
                strokeDasharray={`${2 * Math.PI * 43}`}
                strokeDashoffset={`${2 * Math.PI * 43 * (1 - abilityReadyPct)}`}
                strokeLinecap="round"
              />
            </svg>
            <div className="relative z-10 flex flex-col items-center justify-center px-1">
              <Zap className={`w-4 h-4 ${abilityReadyToFire ? 'text-[#111118]' : 'text-cyan-300'}`} />
              <span className="font-black text-[8px] leading-none mt-0.5 text-center truncate max-w-[54px]">
                {abilityCooldown > 0 ? `${abilityCooldown.toFixed(1)}s` : abilitySpec.name.split(' ')[0]}
              </span>
            </div>
          </button>

          {/* Ninja 3-slide passive pips */}
          {me.skinId === 'char_2' && (() => {
            const slideMod = (me.slideCount ?? 0) % 3;
            return (
              <div
                data-testid="ninja-slide-pips"
                className="mt-1 bg-[#111118]/90 border-2 border-[#111118] px-1.5 py-0.5 rounded-full flex items-center gap-1 shadow-[1px_1px_0_#111118]"
              >
                {[0, 1, 2].map((idx) => (
                  <span
                    key={idx}
                    className={`w-2 h-2 rounded-full border border-white/40 ${
                      idx < slideMod ? 'bg-rose-400' : slideMod === 2 && idx === 2 ? 'bg-cyan-300 animate-pulse' : 'bg-slate-600'
                    }`}
                  />
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* Primary Action Button: PICK! (during Lockpick) > GRAB > USE ITEM > PUNCH */}
      {showActionButtons && (
        <div
          style={{
            left: `${hudSettings.actionBtn.xPct}%`,
            top: `${hudSettings.actionBtn.yPct}%`,
            opacity: hudSettings.opacity,
            transform: `translate(-50%, -50%) scale(${hudSettings.actionBtn.scale * compactScale})`,
          }}
          className={`fixed pointer-events-none flex flex-col items-center ${
            lockpickActive ? 'z-40' : ''
          }`}
        >
          {showingItemOnPunch && !lockpickActive && (
            <div
              data-testid="punch-item-status"
              className={`mb-1 px-2 py-0.5 rounded-lg border-2 border-[#111118] font-black text-[10px] whitespace-nowrap shadow-[2px_2px_0_#111118] ${
                itemStatus.valid ? 'bg-emerald-400 text-[#111118]' : 'bg-rose-500 text-white'
              }`}
            >
              {itemStatus.label}
            </div>
          )}
          <button
            type="button"
            tabIndex={-1}
            data-testid="action-btn"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              if (lockpickActive) {
                onLockpickPickPress(e.timeStamp);
                return;
              }
              actionPointerIdRef.current = e.pointerId;
              lastActionPosRef.current = { x: e.clientX, y: e.clientY };
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              if (showingItemOnPunch) {
                holdingItemAimRef.current = true;
              } else {
                holdingItemAimRef.current = false;
                onPrimaryAction();
                if (!grabbable) {
                  window.clearInterval(punchIntervalRef.current);
                  punchIntervalRef.current = window.setInterval(() => {
                    onPrimaryAction();
                  }, 210);
                }
              }
            }}
            onPointerMove={(e) => {
              if (actionPointerIdRef.current !== e.pointerId) return;
              const dx = e.clientX - lastActionPosRef.current.x;
              const dy = e.clientY - lastActionPosRef.current.y;
              lastActionPosRef.current = { x: e.clientX, y: e.clientY };
              inputManager.addLookDelta(dx, dy);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              window.clearInterval(punchIntervalRef.current);
              if (actionPointerIdRef.current === e.pointerId) {
                actionPointerIdRef.current = null;
                try {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                } catch {
                  // ignore
                }
                if (holdingItemAimRef.current) {
                  holdingItemAimRef.current = false;
                  onPrimaryAction();
                }
              }
            }}
            onPointerCancel={() => {
              actionPointerIdRef.current = null;
              window.clearInterval(punchIntervalRef.current);
              if (holdingItemAimRef.current) {
                holdingItemAimRef.current = false;
              }
            }}
            aria-label={lockpickActive ? 'Pick Lockpin' : punchAriaLabel}
            className={`pointer-events-auto touch-none w-20 h-20 rounded-full flex flex-col items-center justify-center border-4 border-[#111118] ${
              lockpickActive
                ? 'bg-emerald-400 text-[#111118] ring-4 ring-yellow-300 shadow-[0_0_18px_rgba(16,185,129,0.9)]'
                : grabbable
                  ? 'bg-yellow-300 grab-glow text-[#111118]'
                  : showingItemOnPunch
                    ? itemStatus.valid
                      ? 'bg-emerald-300 text-[#111118] ring-4 ring-emerald-400 shadow-[4px_4px_0_#111118]'
                      : 'bg-rose-200 text-[#111118] ring-4 ring-rose-500 shadow-[4px_4px_0_#111118]'
                    : 'bg-rose-500 text-white shadow-[4px_4px_0_#111118]'
            }`}
          >
            <img
              src={
                lockpickActive
                  ? assets.items.lockpick
                  : grabbable
                    ? assets.ui.grab
                    : showingItemOnPunch && me.heldItem
                      ? assets.items[me.heldItem]
                      : assets.ui.punch
              }
              alt={lockpickActive ? 'Pick Lockpin' : punchAriaLabel}
              referrerPolicy="no-referrer"
              className="w-11 h-11 object-contain"
            />
            <span className="font-black text-[10px] leading-none">
              {lockpickActive ? 'PICK!' : grabbable ? 'GRAB!' : showingItemOnPunch ? 'USE' : 'PUNCH'}
            </span>
          </button>

          {showingItemOnPunch && !lockpickActive && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="punch-btn"
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.blur();
                onPunchOrGrab();
                window.clearInterval(punchIntervalRef.current);
                punchIntervalRef.current = window.setInterval(() => {
                  onPunchOrGrab();
                }, 230);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                window.clearInterval(punchIntervalRef.current);
              }}
              onPointerCancel={() => {
                window.clearInterval(punchIntervalRef.current);
              }}
              onPointerLeave={() => {
                window.clearInterval(punchIntervalRef.current);
              }}
              aria-label="Punch box or rival"
              className="absolute top-full mt-2 pointer-events-auto touch-none w-13 h-13 rounded-full flex flex-col items-center justify-center bg-rose-500 text-white border-3 border-[#111118] shadow-[3px_3px_0_#111118] active:scale-95"
            >
              <img
                src={assets.ui.punch}
                alt="Punch"
                referrerPolicy="no-referrer"
                className="w-7 h-7 object-contain"
              />
              <span className="font-black text-[8px] leading-none">PUNCH</span>
            </button>
          )}
        </div>
      )}

      {/* Jump Button (enabled for Duck too; disabled only during Space Boots zero-G walk) */}
      {showCombatButtons && (
        <button
          type="button"
          tabIndex={-1}
          data-testid="jump-btn"
          disabled={spaceBootsActive}
          style={{
            left: `${hudSettings.jumpBtn.xPct}%`,
            top: `${hudSettings.jumpBtn.yPct}%`,
            opacity: spaceBootsActive ? hudSettings.opacity * 0.4 : hudSettings.opacity,
            transform: `translate(-50%, -50%) scale(${hudSettings.jumpBtn.scale * compactScale})`,
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            if (!spaceBootsActive) {
              inputManager.triggerJumpDown();
            }
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            inputManager.triggerJumpUp();
          }}
          onPointerCancel={() => inputManager.triggerJumpUp()}
          onPointerLeave={() => inputManager.triggerJumpUp()}
          aria-label={spaceBootsActive ? 'Jump disabled during Space Boots' : 'Jump'}
          className={`fixed pointer-events-auto touch-none manga-btn w-16 h-16 rounded-full flex flex-col items-center justify-center ${
            spaceBootsActive
              ? 'bg-slate-600 text-slate-300 cursor-not-allowed'
              : 'bg-emerald-400 text-[#111118]'
          }`}
        >
          <img
            src={assets.ui.jump}
            alt="Jump"
            referrerPolicy="no-referrer"
            className="w-9 h-9 object-contain"
          />
          <span className="font-black text-[9px] leading-none">
            {spaceBootsActive ? 'AIR' : 'JUMP'}
          </span>
        </button>
      )}

      {/* Slide Button */}
      {showActionButtons && (
        <button
          type="button"
          tabIndex={-1}
          style={{
            left: `${hudSettings.slideBtn.xPct}%`,
            top: `${hudSettings.slideBtn.yPct}%`,
            opacity: hudSettings.opacity,
            transform: `translate(-50%, -50%) scale(${hudSettings.slideBtn.scale * compactScale})`,
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
            inputManager.triggerSlide();
          }}
          aria-label="Slide"
          className="fixed pointer-events-auto touch-none manga-btn bg-amber-300 text-[#111118] w-14 h-14 rounded-full flex flex-col items-center justify-center"
        >
          <img
            src={assets.ui.slide}
            alt="Slide"
            referrerPolicy="no-referrer"
            className="w-8 h-8 object-contain"
          />
          <span className="font-black text-[9px] leading-none">SLIDE</span>
        </button>
      )}

      {/* Active Effect Countdown Timers near Item Slot */}
      {showCombatButtons && (
        <div
          style={{
            left: `${hudSettings.itemBtn.xPct - 12}%`,
            top: `${hudSettings.itemBtn.yPct}%`,
            transform: 'translate(-100%, -50%)',
          }}
          className="fixed pointer-events-none flex flex-col items-end gap-1"
        >
          {(me.ultimateWindupTimer ?? 0) > 0 && (
            <div className="bg-purple-700 text-yellow-300 border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs flex items-center gap-1 shadow-[2px_2px_0_#111118]">
              <Sparkles className="w-3.5 h-3.5" />
              CHARGING {ultMeta.name}...
            </div>
          )}
          {(me.ultimateChannelTimer ?? 0) > 0 && (
            <div className="bg-purple-700 text-yellow-300 border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs flex items-center gap-1 shadow-[2px_2px_0_#111118]">
              <Sparkles className="w-3.5 h-3.5" />
              {ultMeta.name} {(me.ultimateChannelTimer ?? 0).toFixed(1)}s
            </div>
          )}
          {(me.pickleRollTimer ?? 0) > 0 && (
            <div className="bg-emerald-400 text-[#111118] border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs shadow-[2px_2px_0_#111118]">
              PICKLE ROLL {(me.pickleRollTimer ?? 0).toFixed(1)}s
            </div>
          )}
          {(me.flexGuardTimer ?? 0) > 0 && (
            <div className="bg-pink-400 text-[#111118] border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs shadow-[2px_2px_0_#111118]">
              SONIC QUACK {(me.flexGuardTimer ?? 0).toFixed(1)}s
            </div>
          )}
          {(me.rattleBashTimer ?? 0) > 0 && (
            <div className="bg-slate-300 text-[#111118] border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs shadow-[2px_2px_0_#111118]">
              RATTLE BASH {(me.rattleBashTimer ?? 0).toFixed(1)}s
            </div>
          )}
          {(me.invisibleTimer ?? 0) > 0 && (
            <div className="bg-slate-900 text-cyan-300 border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs shadow-[2px_2px_0_#111118]">
              VANISHED {(me.invisibleTimer ?? 0).toFixed(1)}s
            </div>
          )}
          {(me.duckStateTimer ?? 0) > 0 && (
            <div className="bg-yellow-300 text-[#111118] border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs shadow-[2px_2px_0_#111118]">
              DUCK! {(me.duckStateTimer ?? 0).toFixed(1)}s
            </div>
          )}
          {(me.dazedTimer ?? 0) > 0 && (
            <div className="bg-orange-400 text-[#111118] border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs shadow-[2px_2px_0_#111118]">
              DAZED {(me.dazedTimer ?? 0).toFixed(1)}s
            </div>
          )}
          {me.shieldTimer > 0 && (
            <div className="bg-cyan-400 text-[#111118] border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs flex items-center gap-1 shadow-[2px_2px_0_#111118]">
              <Shield className="w-3.5 h-3.5" />
              Shield {me.shieldTimer.toFixed(1)}s
            </div>
          )}
          {spaceBootsActive && (
            <div className="bg-sky-300 text-[#111118] border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs flex items-center gap-1 shadow-[2px_2px_0_#111118]">
              <Zap className="w-3.5 h-3.5" />
              Air Walk {spaceBootsRemaining.toFixed(1)}s
            </div>
          )}
          {me.speedBoostTimer > 0 && (
            <div className="bg-orange-400 text-[#111118] border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs flex items-center gap-1 shadow-[2px_2px_0_#111118]">
              <Zap className="w-3.5 h-3.5" />
              Boost {me.speedBoostTimer.toFixed(1)}s
            </div>
          )}
          {me.stethoscopeCharges > 0 && (
            <div className="bg-teal-300 text-[#111118] border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs flex items-center gap-1 shadow-[2px_2px_0_#111118]">
              <Search className="w-3.5 h-3.5" />
              2x DMG ({me.stethoscopeCharges})
            </div>
          )}
          {me.slowTimer > 0 && (
            <div className="bg-lime-400 text-[#111118] border-2 border-[#111118] px-2 py-0.5 rounded-lg font-black text-xs flex items-center gap-1 shadow-[2px_2px_0_#111118]">
              <Droplets className="w-3.5 h-3.5" />
              Glued {me.slowTimer.toFixed(1)}s
            </div>
          )}
        </div>
      )}

      {/* Inventory Item Slot: Tap -> Info Card, 0.4s Hold -> Discard (hidden when empty) */}
      {showActionButtons && me.heldItem && (
        <div
          style={{
            left: `${itemPosX}%`,
            top: `${hudSettings.itemBtn.yPct}%`,
            opacity: hudSettings.opacity,
            transform: `translate(-50%, -50%) scale(${hudSettings.itemBtn.scale * compactScale})`,
          }}
          className="fixed pointer-events-none"
        >
          {infoOpenForItem && infoOpenForItem === me.heldItem && heldMeta && (
            <div
              data-testid="item-info-card"
              className="absolute right-full mr-3 top-1/2 -translate-y-1/2 w-56 bg-white border-3 border-[#111118] rounded-2xl p-2.5 shadow-[4px_4px_0_#111118] text-left"
            >
              <div className="flex items-center gap-2 mb-1">
                <img
                  src={assets.items[infoOpenForItem]}
                  alt={heldMeta.name}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 object-contain"
                />
                <span className="font-black text-xs text-[#111118]">{heldMeta.name}</span>
              </div>
              <p className="text-[11px] font-bold text-slate-700 leading-tight mb-1">
                {heldMeta.description}
              </p>
              <div className="flex items-center justify-between text-[10px] font-black">
                <span className="text-emerald-700">{heldMeta.actionPrompt}</span>
                <span className="text-rose-600">Hold 0.4s: Discard</span>
              </div>
            </div>
          )}

          <button
            type="button"
            tabIndex={-1}
            data-testid="item-btn"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              startItemHold();
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              endItemHold();
            }}
            onPointerCancel={() => {
              window.clearTimeout(holdTimerRef.current);
              window.clearInterval(holdAnimRef.current);
              setDiscardProgress(0);
            }}
            aria-label={heldMeta ? `${heldMeta.name} info or hold to discard` : 'Empty Item Slot'}
            className={`relative pointer-events-auto touch-none manga-btn w-16 h-16 rounded-2xl flex flex-col items-center justify-center p-1 ${
              heldMeta ? 'bg-violet-300 text-[#111118]' : 'bg-slate-800/80 text-slate-300'
            } ${discardRipple ? 'ring-4 ring-rose-500 scale-110' : ''}`}
          >
            {discardProgress > 0 && (
              <div
                style={{ width: `${Math.round(discardProgress * 100)}%` }}
                className="absolute bottom-0 left-0 h-1.5 bg-rose-500 rounded-b-xl"
              />
            )}
            {heldMeta && me.heldItem ? (
              <>
                {(me.heldItemCharges ?? 1) > 1 && (
                  <span
                    data-testid="item-charge-badge"
                    className="absolute -top-2 -right-2 bg-yellow-300 text-[#111118] border-2 border-[#111118] rounded-full px-1.5 py-0.5 text-[10px] font-black leading-none shadow-[1px_1px_0_#111118]"
                  >
                    x{me.heldItemCharges}
                  </span>
                )}
                <img
                  src={assets.items[me.heldItem]}
                  alt={heldMeta.name}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 object-contain"
                />
                <span className="font-black text-[9px] leading-none truncate w-full text-center">
                  {heldMeta.name.split(' ')[0]}
                </span>
              </>
            ) : (
              <span className="font-black text-[10px]">EMPTY</span>
            )}
          </button>
        </div>
      )}
    </div>
  );
};
