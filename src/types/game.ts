export type TrophyId =
  | 'trophy_gold'
  | 'trophy_underpants'
  | 'trophy_duck'
  | 'trophy_sandwich'
  | 'trophy_disco';

export type SkinId =
  | 'char_1'
  | 'char_2'
  | 'char_3'
  | 'char_4'
  | 'char_5'
  | 'char_6'
  | 'char_7'
  | 'char_8';

export type CharacterObjectiveId =
  | 'noodle_fists'
  | 'sneak_attack'
  | 'loot_basher'
  | 'slip_n_glue'
  | 'mad_experiments'
  | 'gym_rat'
  | 'abductor'
  | 'cone_collector';

export type PlayerAnimAction =
  | 'none'
  | 'punch'
  | 'grab'
  | 'item_throw'
  | 'item_aim'
  | 'item_slam'
  | 'ult_windup'
  | 'ability';

export type AbilityId =
  | 'noodle_leap'
  | 'shadow_dash'
  | 'rattle_bash'
  | 'pickle_roll'
  | 'item_copier'
  | 'flex_guard'
  | 'tongue_snatch'
  | 'cone_pop';

export type ItemId =
  | 'lockpick'
  | 'bat'
  | 'dynamite'
  | 'stethoscope'
  | 'crowbar'
  | 'blowtorch'
  | 'emp_jammer'
  | 'banana_peel'
  | 'space_boots'
  | 'glue_gun'
  | 'decoy_dummy'
  | 'shield';

export type MatchLengthMinutes = 3 | 5 | 8 | 12;
export type BoxSpawnFrequency = 'low' | 'normal' | 'high' | 'chaos';
export type SafeToughness = 'soft' | 'normal' | 'hard';

export type AutoAimStrength = 'low' | 'medium' | 'high';
export type AutoAimSnapStyle = 'soft' | 'sticky';
export type GraphicsPreset = 'low' | 'medium' | 'high';

export interface PlayerProfile {
  name: string;
  trophyId: TrophyId;
  skinId: SkinId;
}

export type BotBehaviorMode = 'stand' | 'move' | 'attack';

export interface RoomSettings {
  matchLengthMinutes: MatchLengthMinutes;
  boxFrequency: BoxSpawnFrequency;
  maxPlayers: number;
  safeToughness: SafeToughness;
  fillWithBots: boolean;
  trophiesToWin: number; // 1..15 (capped dynamically at 3 * opponentsCount)
  trainingMode?: boolean;
  botBehavior?: BotBehaviorMode;
  trainingInfiniteCharge?: boolean;
}

export interface HudButtonLayout {
  xPct: number; // 0..100 viewport percentage
  yPct: number; // 0..100 viewport percentage
  scale: number; // 0.6..1.6
}

export type FpsCapOption = 30 | 45 | 60 | 120 | 0;

export interface HudSettings {
  opacity: number; // 0.35..1.0
  autoAim: boolean;
  autoAimStrengthPct?: number; // 0..100 (100 = active maximum strength)
  autoAimStrength?: AutoAimStrength;
  autoAimSnapStyle?: AutoAimSnapStyle;
  showTargetLockIndicator?: boolean;
  graphicsPreset?: GraphicsPreset;
  autoQuality?: boolean; // default true
  fpsCap?: FpsCapOption; // 30 | 45 | 60 | 120 | 0 (unlimited)
  batterySaver?: boolean; // 30 fps, medium-low settings
  showFpsCounter?: boolean;
  showPerfOverlay?: boolean; // detailed Pass 16 perf overlay
  debugOverlay?: boolean;
  comfortMode?: boolean; // Reduces banana/ragdoll camera roll, spin, and shake by 70%
  reduceFlashes?: boolean; // Suppresses white invert flashes during countdown GO!
  joystick: HudButtonLayout;
  actionBtn: HudButtonLayout;
  ultimateBtn: HudButtonLayout;
  abilityBtn: HudButtonLayout;
  jumpBtn: HudButtonLayout;
  slideBtn: HudButtonLayout;
  itemBtn: HudButtonLayout;
}

export interface AudioSettings {
  masterVolume: number; // 0..1
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  muted: boolean;
}

export interface CharacterObjectiveProgress {
  id: CharacterObjectiveId;
  title: string;
  description: string;
  boxesBroken: number;
  punchesLanded: number;
  itemHits: number;
  safesOpened: number;
  lootKnockedOut: number;
  progressNorm: number; // 0..1 weighted effort progress toward unlock
  fractionText: string; // e.g. "2/3" or "7/10 · 2/4"
  unlocked: boolean;
  lastProgressAt?: number;
}

export interface CarriedLoot {
  trophyId: TrophyId;
  ownerId: string;
  ownerName: string;
  isIntercepted: boolean;
}

export interface StoredForeignTrophy {
  trophyId: TrophyId;
  originalOwnerId: string;
  originalOwnerName: string;
}

export interface PlayerState {
  id: string;
  name: string;
  skinId: SkinId;
  trophyId: TrophyId;
  isBot: boolean;
  isHost: boolean;
  slotIndex: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  sliding: boolean;
  slideTimer: number;
  sprinting: boolean;
  heldItem: ItemId | null;
  heldItemCharges?: number;
  carryingLoot: CarriedLoot | null;
  shieldTimer: number;
  spawnProtectionTimer: number; // 3s on spawn/respawn
  speedBoostTimer: number;
  boostLaneTimer?: number; // 2s +25% boost from painted road boost lanes
  spaceBootsTimer?: number; // 6s zero-G air walk
  slowTimer: number;
  slipTimer: number;
  slideCount?: number; // Ninja passive triggers smoke trail every 3rd slide
  stethoscopeCharges: number;
  stethoscopeTargetSafeId?: string | null;
  punchCooldown: number;
  hitFlashTimer: number;
  animAction?: PlayerAnimAction;
  animActionTimer?: number;
  punchesLanded: number;
  timesPunched: number;
  safesOpenedCount: number;
  itemHitsCount: number;
  deliveriesCount: number;
  lastDeliveryAt?: number; // match elapsed seconds of most recent delivery
  deliveryVictimTimestamps?: Record<string, number>; // Trophy Raid 20s per-victim anti-cycle tracking
  ragdollTimer: number;
  ragdollVx: number;
  ragdollVy: number;
  ragdollVz: number;
  ragdollReason?: 'punch' | 'banana' | 'ultimate' | null;
  ragdollGetUpTimer?: number; // 0.6s get-up animation after ragdoll stops
  ragdollGetUpDuration?: number; // 0.6s constant duration for UI/camera scaling
  getUpVariant?: 'faceUp' | 'faceDown';
  ragdollImmunityTimer?: number; // 0.8s immunity from ragdoll/slip after getting up
  slipEntrySpeed?: number; // Preserved entry speed on banana slip
  slipElapsed?: number; // Elapsed time inside current slip/ragdoll
  recentLaunchTimestamps?: number[]; // Elapsed seconds of recent ragdoll launches within 3.0s window
  ultimateWindupTimer?: number; // 0.6s windup + ground telegraph before instant ult effect
  ultimateChannelTimer?: number; // e.g. Duck's 2s Mega Flex or Noodle's 2s Whirlwind spin
  ultimateActiveTimer: number;
  ultimateActiveId: string | null;
  duckStateTimer?: number; // 3s helpless duck transformation from Scientist DUCK RAY
  duckFadeTimer?: number; // 0.3s fade-back window after duck state ends
  duckNextHopTimer?: number;
  duckStumbleTimer?: number;
  dazedTimer?: number; // 1s-1.5s daze from impacts
  tangledById?: string | null; // Noodle whirlwind pull source
  tangledTimer?: number;
  invisibleTimer?: number; // Ninja invisibility (3s Shadow Dash or 5s Clone Burst)
  abductedById?: string | null; // Alien UFO tractor beam lift
  abductedTimer?: number;
  abductDropX?: number;
  abductDropZ?: number;
  isUltimateInvincible: boolean;
  unhittableTimer: number;
  abilityCooldown: number;
  abilityMaxCooldown?: number;
  abilityActiveId: AbilityId | null;
  abilityActiveTimer: number;
  pickleRollTimer?: number;
  rattleBashTimer?: number;
  flexGuardTimer?: number;
  leapTimer?: number;
  leapStartX?: number;
  leapStartY?: number;
  leapStartZ?: number;
  leapEndX?: number;
  leapEndY?: number;
  leapEndZ?: number;
  lockpickActive?: boolean;
  objective: CharacterObjectiveProgress;
  connected: boolean;
}

export interface SafeState {
  ownerId: string;
  ownerName: string;
  slotIndex: number;
  x: number;
  y: number;
  z: number;
  trophyId: TrophyId;
  hp: number;
  maxHp: number;
  isOpen: boolean;
  hasTrophy: boolean;
  storedForeignTrophies: StoredForeignTrophy[];
  resetTimer: number;
  underAttackTimer: number;
  shieldTimer: number; // 15s after robbery
  refillTimer: number; // 20s replacement trophy refill
  lastDamageAlertAt?: number;
  securityLockStage?: 0 | 1 | 2;
  securityLocksCleared?: number;
  securityLockBotHits?: number;
  enclosureHp: number;
  enclosureMaxHp: number;
  enclosureBroken: boolean;
  enclosureRepairTimer: number;
  enclosureHitTimer?: number;
  clutchProximityActive?: boolean;
  halfHpWarned?: boolean;
}

export interface ItemBoxState {
  id: string;
  x: number;
  y: number;
  z: number;
  alive: boolean;
  breakingTimer: number;
  respawnTimer: number;
  maxRespawnTimer?: number;
}

export interface DroppedLootState {
  id: string;
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  trophyId: TrophyId;
  ownerId: string;
  ownerName: string;
  isIntercepted: boolean;
  ttl: number;
}

export interface WorldHazardState {
  id: string;
  kind: 'banana' | 'dynamite' | 'smoke' | 'decoy' | 'clone' | 'glue_bottle' | 'glue_puddle';
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy?: number;
  vz: number;
  airborne?: boolean;
  timer: number;
  radius?: number;
  skinId?: SkinId;
  targetSafeOwnerId?: string;
  cloneName?: string;
  cloneSlotIndex?: number;
}

export interface HomingPickleState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  targetId: string | null;
  timer: number;
}

export interface UltTelegraphState {
  id: string;
  ownerId: string;
  skinId: SkinId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
  coneHalfAngleRad?: number;
  timer: number;
  maxTimer: number;
}

export interface ActiveUltEffectState {
  id: string;
  kind: 'whirlwind' | 'can_nonball' | 'duck_ray' | 'mega_flex' | 'abduction';
  ownerId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
  timer: number;
  maxTimer: number;
}

export interface UltimateBannerState {
  id: string;
  playerId: string;
  playerName: string;
  playerColor: string;
  ultName: string;
  timer: number;
}

export interface ComicEffectEvent {
  id: string;
  kind: 'pow' | 'bam' | 'yoink' | 'smoke' | 'sparks' | 'text' | 'box_pop';
  x: number;
  y: number;
  z: number;
  createdAt: number;
  ttl: number;
  scale: number;
  text?: string;
  color?: string;
}

export type AlertKind =
  | 'safe_damage'
  | 'safe_half_hp'
  | 'vault_open'
  | 'trophy_stolen'
  | 'trophy_dropped'
  | 'trophy_recovered'
  | 'trophy_delivered'
  | 'lockpick_fail'
  | 'objective_progress'
  | 'ultimate_used'
  | 'final_minute'
  | 'clutch_beacon'
  | 'bridge_shift'
  | 'glass_break';

export interface GameAlert {
  id: string;
  kind: AlertKind;
  text: string;
  targetPlayerId?: string;
  safeOwnerId?: string;
  attackerId?: string;
  attackerName?: string;
  thiefId?: string;
  thiefName?: string;
  ttl: number;
  createdAt?: number;
}

export interface PlayerNotification {
  id: string;
  targetPlayerId: string;
  kind: 'pickup' | 'victim' | 'info' | 'milestone';
  text: string;
  itemId?: ItemId;
  ttl: number;
}

export interface MatchResultSummary {
  winnerId: string;
  winnerName: string;
  winnerSkinId: SkinId;
  winnerSlotIndex: number;
  reason: 'trophy_raid' | 'timeout' | 'host_left';
  trophiesToWin: number;
  standings: Array<{
    id: string;
    name: string;
    skinId: SkinId;
    slotIndex: number;
    trophyId: TrophyId;
    deliveriesCount: number;
    foreignTrophiesCount: number;
    lastDeliveryAt?: number;
    punchesLanded: number;
    timesPunched: number;
    safesOpenedCount: number;
    itemHitsCount: number;
  }>;
}

export interface BrineZoneState {
  id: string;
  ownerId: string;
  x: number;
  z: number;
  radius: number;
  timer: number;
}

export interface ConeObstacleState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vy: number;
  landed: boolean;
  timer: number;
  radius: number;
  spawnDelay: number;
}

export interface ConeTrapState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  timer: number;
  radius: number;
}

export interface ActiveAbilityEffectState {
  id: string;
  kind:
    | 'noodle_leap'
    | 'shadow_dash'
    | 'rattle_bash'
    | 'flex_guard'
    | 'tongue_snatch'
    | 'item_copier';
  ownerId: string;
  x: number;
  y: number;
  z: number;
  targetX?: number;
  targetY?: number;
  targetZ?: number;
  yaw: number;
  radius: number;
  timer: number;
  maxTimer: number;
}

export interface ActiveItemEffectState {
  id: string;
  kind:
    | 'bat_swing'
    | 'crowbar_pry'
    | 'blowtorch_flame'
    | 'emp_pulse'
    | 'stethoscope_scan'
    | 'shield_pop'
    | 'boots_burst'
    | 'lockpick_spark';
  ownerId: string;
  x: number;
  y: number;
  z: number;
  targetX?: number;
  targetY?: number;
  targetZ?: number;
  yaw: number;
  radius: number;
  timer: number;
  maxTimer: number;
}

export interface LockpickZoneBounds {
  sweetStartPct: number;
  sweetEndPct: number;
  graceLeftPct: number;
  graceRightPct: number;
  perfectStartPct: number;
  perfectEndPct: number;
}

export interface LockpickProgressCache {
  safeOwnerId: string;
  pinsCleared: number;
  expiresAtMs: number;
  zoneBounds?: LockpickZoneBounds;
}

export interface LockpickDebugInfo {
  hitAtMs: number;
  rawPosPct: number;
  compensatedPosPct: number;
  sweetStartPct: number;
  sweetEndPct: number;
  graceLeftPct: number;
  graceRightPct: number;
  perfectStartPct: number;
  perfectEndPct: number;
  result: 'perfect' | 'hit' | 'miss';
}

export interface GlassPanelState {
  id: string;
  state: 'intact' | 'cracking' | 'broken';
  timer: number;
  maxTimer: number;
}

export interface GameSnapshot {
  tick: number;
  timeRemaining: number;
  matchDuration: number;
  trophiesToWin: number;
  matchPhase: 'countdown' | 'playing' | 'ended';
  countdownTimer: number;
  preMatchStartAtMs: number;
  preMatchGoAtMs: number;
  preMatchPhase: 0 | 1 | 2 | 3;
  hostNowMs?: number;
  isFinalMinute: boolean;
  dynamicBridgesOpen?: boolean;
  glassPanels?: GlassPanelState[];
  activeVaultIndices?: number[];
  players: Record<string, PlayerState>;
  safes: Record<string, SafeState>;
  itemBoxes: ItemBoxState[];
  droppedLoot: DroppedLootState[];
  hazards: WorldHazardState[];
  homingPickles?: HomingPickleState[];
  brineZones?: BrineZoneState[];
  coneObstacles?: ConeObstacleState[];
  coneTraps?: ConeTrapState[];
  activeTelegraphs?: UltTelegraphState[];
  activeUltEffects?: ActiveUltEffectState[];
  activeAbilityEffects?: ActiveAbilityEffectState[];
  activeItemEffects?: ActiveItemEffectState[];
  ultimateBanners?: UltimateBannerState[];
  alerts: GameAlert[];
  notifications?: PlayerNotification[];
  trainingMode?: boolean;
  botBehavior?: BotBehaviorMode;
  botCount?: number;
  trainingInfiniteCharge?: boolean;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  skinId: SkinId;
  trophyId: TrophyId;
  isHost: boolean;
  isBot: boolean;
  slotIndex: number;
  isReady: boolean;
}

export interface InputSample {
  seq: number;
  moveX: number; // -1..1 strafe
  moveZ: number; // -1..1 forward (positive = forward)
  yaw: number;
  pitch: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  slidePressed: boolean;
  sprint: boolean;
}

export type NetMessage =
  | { type: 'HELLO'; profile: PlayerProfile }
  | { type: 'JOIN_REJECTED'; reason: string }
  | { type: 'LOBBY_STATE'; players: LobbyPlayer[]; settings: RoomSettings; yourId: string }
  | { type: 'PROFILE_UPDATE'; profile: PlayerProfile }
  | { type: 'CLIENT_READY'; isReady: boolean }
  | { type: 'START_MATCH'; snapshot: GameSnapshot }
  | { type: 'CLIENT_INPUT'; input: InputSample }
  | { type: 'ACTION_PUNCH_OR_GRAB'; yaw: number; pitch: number; autoAim: boolean }
  | { type: 'ACTION_USE_ITEM'; yaw: number; pitch: number; autoAim: boolean }
  | { type: 'ACTION_DISCARD_ITEM' }
  | { type: 'ACTION_ULTIMATE'; yaw?: number; pitch?: number }
  | { type: 'ACTION_ABILITY'; yaw: number; pitch: number; autoAim: boolean }
  | { type: 'LOCKPICK_STATE'; active: boolean }
  | { type: 'TRIGGER_LOCKPICK'; safeOwnerId: string; mode: 'lockpick' | 'security_override' }
  | { type: 'LOCKPICK_RESULT'; safeOwnerId: string; success: boolean }
  | { type: 'STATE_SNAPSHOT'; snapshot: GameSnapshot }
  | { type: 'COMIC_FX'; fx: ComicEffectEvent }
  | { type: 'MATCH_END'; summary: MatchResultSummary }
  | { type: 'REMATCH' }
  | { type: 'HOST_DISCONNECTED' };
