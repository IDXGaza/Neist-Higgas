import {
  AbilityId,
  AudioSettings,
  AutoAimSnapStyle,
  AutoAimStrength,
  BoxSpawnFrequency,
  CharacterObjectiveId,
  GraphicsPreset,
  HudSettings,
  ItemId,
  PlayerProfile,
  RoomSettings,
  SafeToughness,
  SkinId,
  TrophyId,
} from '../types/game';

export interface TrophyMeta {
  id: TrophyId;
  name: string;
  tagline: string;
  accentColor: string;
}

export const TROPHIES: TrophyMeta[] = [
  {
    id: 'trophy_gold',
    name: 'Golden Trophy of Glory',
    tagline: 'Pure gleaming championship bling.',
    accentColor: '#facc15',
  },
  {
    id: 'trophy_underpants',
    name: 'Lucky Underpants',
    tagline: 'Ultra-rare superhero briefs of legend.',
    accentColor: '#ef4444',
  },
  {
    id: 'trophy_duck',
    name: 'Rubber Duck of Destiny',
    tagline: 'Squeaks with royal cosmic power.',
    accentColor: '#fde047',
  },
  {
    id: 'trophy_sandwich',
    name: 'Fossilized Sandwich',
    tagline: 'Aged 10,000 years in cheddar stone.',
    accentColor: '#fb923c',
  },
  {
    id: 'trophy_disco',
    name: 'Disco Ball Crown',
    tagline: 'Blinds pursuers with funky mirror beams.',
    accentColor: '#38bdf8',
  },
];

export interface SkinMeta {
  id: SkinId;
  accentColor: string;
}

export const SKINS: SkinMeta[] = [
  { id: 'char_1', accentColor: '#f97316' },
  { id: 'char_2', accentColor: '#ef4444' },
  { id: 'char_3', accentColor: '#94a3b8' },
  { id: 'char_4', accentColor: '#22c55e' },
  { id: 'char_5', accentColor: '#facc15' },
  { id: 'char_6', accentColor: '#f472b6' },
  { id: 'char_7', accentColor: '#84cc16' },
  { id: 'char_8', accentColor: '#3b82f6' },
];

const LEGACY_SKIN_MAP: Record<string, SkinId> = {
  chad: 'char_1',
  kuro: 'char_1',
  susan: 'char_2',
  mikan: 'char_2',
  wobbles: 'char_3',
  volt: 'char_3',
  pickle: 'char_4',
  bento: 'char_4',
  gnash: 'char_5',
  neko: 'char_5',
  duckbutt: 'char_6',
  rex: 'char_6',
  zorp: 'char_7',
  sora: 'char_7',
  kevin: 'char_8',
  giga: 'char_8',
};

export function normalizeSkinId(id: string | null | undefined): SkinId {
  if (!id) return 'char_1';
  const match = SKINS.find((s) => s.id === id);
  if (match) return match.id;
  return LEGACY_SKIN_MAP[id] ?? 'char_1';
}

export function formatPlayerName(rawName: string | null | undefined, slotIndex = 0): string {
  const trimmed = (rawName ?? '').trim();
  if (trimmed.length > 0) return trimmed;
  return `Player ${slotIndex + 1}`;
}

export interface ItemMeta {
  id: ItemId;
  name: string;
  category: 'break_in' | 'combat';
  description: string;
  actionPrompt: string;
  accentColor: string;
}

export const ITEMS: Record<ItemId, ItemMeta> = {
  lockpick: {
    id: 'lockpick',
    name: 'Lockpick',
    category: 'break_in',
    description: 'Tap the timing bar 3 times (or hit green once) to unlock a safe.',
    actionPrompt: 'PUNCH TO PICK',
    accentColor: '#94a3b8',
  },
  bat: {
    id: 'bat',
    name: 'Bat',
    category: 'break_in',
    description: 'One swing deals 18% safe durability or knocks a rival back.',
    actionPrompt: 'PUNCH TO SWING',
    accentColor: '#38bdf8',
  },
  dynamite: {
    id: 'dynamite',
    name: 'Dynamite',
    category: 'break_in',
    description: 'Placed on a safe or box and explodes after 3 seconds for moderate blast damage.',
    actionPrompt: 'PUNCH TO PLANT',
    accentColor: '#f97316',
  },
  stethoscope: {
    id: 'stethoscope',
    name: 'Stethoscope',
    category: 'break_in',
    description: 'Makes your next 5 punches deal double damage to safes.',
    actionPrompt: 'PUNCH TO SCAN',
    accentColor: '#22d3ee',
  },
  crowbar: {
    id: 'crowbar',
    name: 'Crowbar',
    category: 'break_in',
    description: 'Shatters a safe security lock immediately, prys 22% safe HP, or ragdolls a rival.',
    actionPrompt: 'PUNCH TO PRY',
    accentColor: '#f97316',
  },
  blowtorch: {
    id: 'blowtorch',
    name: 'Blowtorch',
    category: 'break_in',
    description: '3-charge thermal torch that melts 12% safe HP per burst and bypasses locks.',
    actionPrompt: 'PUNCH TO TORCH',
    accentColor: '#fb7185',
  },
  emp_jammer: {
    id: 'emp_jammer',
    name: 'EMP Jammer',
    category: 'break_in',
    description: '5u vault pulse: disables security locks, cuts 15% safe HP, and dazes rivals.',
    actionPrompt: 'PUNCH TO PULSE',
    accentColor: '#60a5fa',
  },
  banana_peel: {
    id: 'banana_peel',
    name: 'Banana Peel',
    category: 'combat',
    description: 'Spins and slides the first rival who hits it 10 units away.',
    actionPrompt: 'PUNCH TO THROW',
    accentColor: '#facc15',
  },
  space_boots: {
    id: 'space_boots',
    name: 'Space Boots',
    category: 'combat',
    description: 'Walk through zero-gravity air for 6 seconds up to 30 units high.',
    actionPrompt: 'PUNCH FOR ZERO-G',
    accentColor: '#38bdf8',
  },
  glue_gun: {
    id: 'glue_gun',
    name: 'Glue Bottle',
    category: 'combat',
    description: 'Throw a bottle creating a 10-unit puddle of sticky glue on the ground that slows rivals.',
    actionPrompt: 'PUNCH TO THROW',
    accentColor: '#84cc16',
  },
  decoy_dummy: {
    id: 'decoy_dummy',
    name: 'Decoy Dummy',
    category: 'combat',
    description: 'Runs ahead and hits the first player or safe it touches',
    actionPrompt: 'PUNCH TO DEPLOY',
    accentColor: '#fbbf24',
  },
  shield: {
    id: 'shield',
    name: 'Shield',
    category: 'combat',
    description: 'Blocks the next punch, item, or ultimate hit for 6 seconds.',
    actionPrompt: 'PUNCH TO SHIELD',
    accentColor: '#06b6d4',
  },
};

export const ALL_ITEM_IDS = Object.keys(ITEMS) as ItemId[];

export const SAFE_ENCLOSURE_CONFIG = {
  maxHp: 80,
  repairIdleSec: 35.0,
  halfExtent: 2.2,
  height: 2.8,
  barePunchDamage: 20,
  batDamage: 40,
  crowbarDamage: 50,
  blowtorchDamage: 35,
  empDamage: 40,
  dynamiteDamage: 80,
  rattleBashDamage: 35,
} as const;

export const SAFE_VAULT_CONFIG = {
  barePunchDamage: 5,
  barePunchMaxFraction: 0.5,
  lockThresholds: [0.66, 0.33] as const,
  lockShockwaveRadius: 4.5,
  lockShockwaveSpeed: 7.5,
  crowbarSafeDamageFraction: 0.22,
  crowbarRivalKnockbackSpeed: 9.5,
  crowbarReach: 3.8,
  blowtorchCharges: 3,
  blowtorchSafeDamageFraction: 0.12,
  blowtorchReach: 3.6,
  empRadius: 5.0,
  empSafeDamageFraction: 0.15,
  empDazeDurationSec: 1.2,
  dynamiteSafeDamage: 55,
} as const;

export const SPACE_BOOTS_CONFIG = {
  durationSec: 6.0,
  airWalkSpeed: 7.2,
  maxAltitude: 30.0,
  warnThresholdSec: 1.5,
  maxPitchDeg: 60,
} as const;

export const BAT_CONFIG = {
  safeDamageFraction: 0.18,
  rivalKnockbackSpeed: 8.5,
  rivalUpSpeed: 2.5,
  reach: 3.4,
} as const;

export interface CharacterObjectiveRequirements {
  boxesBroken?: number;
  punchesLanded?: number;
  itemHits?: number;
  safesOpened?: number;
  lootKnockedOut?: number;
}

export interface CharacterObjectiveSpec {
  id: CharacterObjectiveId;
  skinId: SkinId;
  name: string;
  description: string;
  tier: 1 | 2 | 3;
  effortUnits: number;
  requirements: CharacterObjectiveRequirements;
  ultId: string;
  ultName: string;
  ultDescription: string;
  ultRadius: number;
  ultConeHalfAngleRad?: number;
  accentColor: string;
}

export const OBJECTIVE_CONFIG = {
  effortWeights: {
    box: 0.4,
    punch: 0.4,
    itemHit: 0.8,
    safeOpened: 1.0,
    lootKnockedOut: 1.2,
  },
  characters: {
    char_1: {
      id: 'noodle_fists',
      skinId: 'char_1',
      name: 'Noodle Fists',
      description: 'Land 12 punches on players.',
      tier: 2,
      effortUnits: 4.8,
      requirements: { punchesLanded: 12 },
      ultId: 'noodle_whirlwind',
      ultName: 'NOODLE WHIRLWIND',
      ultDescription:
        'Arms spin out to 12 units, pulling rivals in and tying them up for 2 seconds.',
      ultRadius: 12,
      accentColor: '#f97316',
    },
    char_2: {
      id: 'sneak_attack',
      skinId: 'char_2',
      name: 'Sneak Attack',
      description: 'Open 3 safes.',
      tier: 1,
      effortUnits: 3.0,
      requirements: { safesOpened: 3 },
      ultId: 'clone_burst',
      ultName: 'CLONE BURST',
      ultDescription:
        '5 clones dash in all directions while you vanish invisible and +20% faster for 5 seconds.',
      ultRadius: 6,
      accentColor: '#ef4444',
    },
    char_3: {
      id: 'loot_basher',
      skinId: 'char_3',
      name: 'Loot Basher',
      description: "Knock loot out of 4 carriers' hands.",
      tier: 2,
      effortUnits: 4.8,
      requirements: { lootKnockedOut: 4 },
      ultId: 'can_nonball',
      ultName: 'CAN-NONBALL',
      ultDescription:
        'Slam a 10-unit ground shockwave that launches rivals, drops loot, and dazes for 1 second.',
      ultRadius: 10,
      accentColor: '#94a3b8',
    },
    char_4: {
      id: 'slip_n_glue',
      skinId: 'char_4',
      name: "Pickle Barrage",
      description: 'Hit 6 players with items.',
      tier: 2,
      effortUnits: 4.8,
      requirements: { itemHits: 6 },
      ultId: 'homing_pickles',
      ultName: 'HOMING PICKLES',
      ultDescription:
        'Launch 3 homing pickles that seek rivals and knock them down for 2 seconds.',
      ultRadius: 18,
      accentColor: '#22c55e',
    },
    char_5: {
      id: 'mad_experiments',
      skinId: 'char_5',
      name: 'Mad Experiments',
      description: 'Break 10 item boxes and hit 2 players with items.',
      tier: 2,
      effortUnits: 5.6,
      requirements: { boxesBroken: 10, itemHits: 2 },
      ultId: 'duck_ray',
      ultName: 'DUCK RAY',
      ultDescription:
        'Blast a 14-unit 45° cone turning rivals into helpless hopping ducks for 3 seconds.',
      ultRadius: 14,
      ultConeHalfAngleRad: (22.5 * Math.PI) / 180, // 45 degree full cone
      accentColor: '#facc15',
    },
    char_6: {
      id: 'gym_rat',
      skinId: 'char_6',
      name: 'Gym Rat',
      description: 'Land 10 punches and open 3 safes.',
      tier: 3,
      effortUnits: 7.0,
      requirements: { punchesLanded: 10, safesOpened: 3 },
      ultId: 'mega_flex',
      ultName: 'MEGA FLEX',
      ultDescription:
        'Flex with knockback immunity for 2 seconds, blasting rivals within 16 units away stunned.',
      ultRadius: 16,
      accentColor: '#f472b6',
    },
    char_7: {
      id: 'abductor',
      skinId: 'char_7',
      name: 'Abductor',
      description: "Knock loot out of 3 carriers' hands and hit 4 players with items.",
      tier: 3,
      effortUnits: 6.8,
      requirements: { lootKnockedOut: 3, itemHits: 4 },
      ultId: 'abduction',
      ultName: 'ABDUCTION',
      ultDescription:
        'UFO beam lifts 3 nearest rivals within 25 units for 2 seconds and scatters them far away.',
      ultRadius: 25,
      accentColor: '#84cc16',
    },
    char_8: {
      id: 'cone_collector',
      skinId: 'char_8',
      name: 'Cone Collector',
      description: 'Break 12 item boxes.',
      tier: 2,
      effortUnits: 4.8,
      requirements: { boxesBroken: 12 },
      ultId: 'cone_rain',
      ultName: 'CONE RAIN',
      ultDescription:
        'Drop 16 traffic cones across 12 units for 3 seconds that make anyone who walks on them slip.',
      ultRadius: 12,
      accentColor: '#3b82f6',
    },
  } as Record<SkinId, CharacterObjectiveSpec>,
};

export function getCharacterObjectiveSpec(skinId: SkinId): CharacterObjectiveSpec {
  return OBJECTIVE_CONFIG.characters[skinId] ?? OBJECTIVE_CONFIG.characters.char_1;
}

export const ULTIMATE_META: Record<
  SkinId,
  {
    id: string;
    name: string;
    desc: string;
    radius: number;
    coneHalfAngleRad?: number;
    tier: 1 | 2 | 3;
    effortUnits: number;
  }
> = {
  char_1: {
    id: OBJECTIVE_CONFIG.characters.char_1.ultId,
    name: OBJECTIVE_CONFIG.characters.char_1.ultName,
    desc: OBJECTIVE_CONFIG.characters.char_1.ultDescription,
    radius: OBJECTIVE_CONFIG.characters.char_1.ultRadius,
    tier: OBJECTIVE_CONFIG.characters.char_1.tier,
    effortUnits: OBJECTIVE_CONFIG.characters.char_1.effortUnits,
  },
  char_2: {
    id: OBJECTIVE_CONFIG.characters.char_2.ultId,
    name: OBJECTIVE_CONFIG.characters.char_2.ultName,
    desc: OBJECTIVE_CONFIG.characters.char_2.ultDescription,
    radius: OBJECTIVE_CONFIG.characters.char_2.ultRadius,
    tier: OBJECTIVE_CONFIG.characters.char_2.tier,
    effortUnits: OBJECTIVE_CONFIG.characters.char_2.effortUnits,
  },
  char_3: {
    id: OBJECTIVE_CONFIG.characters.char_3.ultId,
    name: OBJECTIVE_CONFIG.characters.char_3.ultName,
    desc: OBJECTIVE_CONFIG.characters.char_3.ultDescription,
    radius: OBJECTIVE_CONFIG.characters.char_3.ultRadius,
    tier: OBJECTIVE_CONFIG.characters.char_3.tier,
    effortUnits: OBJECTIVE_CONFIG.characters.char_3.effortUnits,
  },
  char_4: {
    id: OBJECTIVE_CONFIG.characters.char_4.ultId,
    name: OBJECTIVE_CONFIG.characters.char_4.ultName,
    desc: OBJECTIVE_CONFIG.characters.char_4.ultDescription,
    radius: OBJECTIVE_CONFIG.characters.char_4.ultRadius,
    tier: OBJECTIVE_CONFIG.characters.char_4.tier,
    effortUnits: OBJECTIVE_CONFIG.characters.char_4.effortUnits,
  },
  char_5: {
    id: OBJECTIVE_CONFIG.characters.char_5.ultId,
    name: OBJECTIVE_CONFIG.characters.char_5.ultName,
    desc: OBJECTIVE_CONFIG.characters.char_5.ultDescription,
    radius: OBJECTIVE_CONFIG.characters.char_5.ultRadius,
    coneHalfAngleRad: OBJECTIVE_CONFIG.characters.char_5.ultConeHalfAngleRad,
    tier: OBJECTIVE_CONFIG.characters.char_5.tier,
    effortUnits: OBJECTIVE_CONFIG.characters.char_5.effortUnits,
  },
  char_6: {
    id: OBJECTIVE_CONFIG.characters.char_6.ultId,
    name: OBJECTIVE_CONFIG.characters.char_6.ultName,
    desc: OBJECTIVE_CONFIG.characters.char_6.ultDescription,
    radius: OBJECTIVE_CONFIG.characters.char_6.ultRadius,
    tier: OBJECTIVE_CONFIG.characters.char_6.tier,
    effortUnits: OBJECTIVE_CONFIG.characters.char_6.effortUnits,
  },
  char_7: {
    id: OBJECTIVE_CONFIG.characters.char_7.ultId,
    name: OBJECTIVE_CONFIG.characters.char_7.ultName,
    desc: OBJECTIVE_CONFIG.characters.char_7.ultDescription,
    radius: OBJECTIVE_CONFIG.characters.char_7.ultRadius,
    tier: OBJECTIVE_CONFIG.characters.char_7.tier,
    effortUnits: OBJECTIVE_CONFIG.characters.char_7.effortUnits,
  },
  char_8: {
    id: OBJECTIVE_CONFIG.characters.char_8.ultId,
    name: OBJECTIVE_CONFIG.characters.char_8.ultName,
    desc: OBJECTIVE_CONFIG.characters.char_8.ultDescription,
    radius: OBJECTIVE_CONFIG.characters.char_8.ultRadius,
    tier: OBJECTIVE_CONFIG.characters.char_8.tier,
    effortUnits: OBJECTIVE_CONFIG.characters.char_8.effortUnits,
  },
};

export const TROPHY_RAID_CONFIG = {
  defaultTrophiesToWin: 3,
  minTrophiesToWin: 1,
  maxTrophiesToWin: 15,
  maxMultiplierPerOpponent: 3,
  safeRefillDelaySec: 20,
  antiCycleVictimCooldownSec: 20,
  safePostRobberyShieldSec: 15,
  progressPopupDurationSec: 1.2,
};

export const SAFE_HP_BY_TOUGHNESS: Record<SafeToughness, number> = {
  soft: 80,
  normal: 130,
  hard: 190,
};

export const BOX_RESPAWN_BY_FREQ: Record<BoxSpawnFrequency, { count: number; respawnSec: number }> = {
  low: { count: 8, respawnSec: 18 },
  normal: { count: 14, respawnSec: 12 },
  high: { count: 20, respawnSec: 7.5 },
  chaos: { count: 28, respawnSec: 4 },
};

export const DEFAULT_PROFILE: PlayerProfile = {
  name: '',
  trophyId: 'trophy_gold',
  skinId: 'char_1',
};

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  matchLengthMinutes: 5,
  boxFrequency: 'normal',
  maxPlayers: 6,
  safeToughness: 'normal',
  fillWithBots: true,
  trophiesToWin: TROPHY_RAID_CONFIG.defaultTrophiesToWin,
};

export const DEFAULT_HUD_SETTINGS: HudSettings = {
  opacity: 0.9,
  autoAim: true,
  autoAimStrengthPct: 100,
  autoAimStrength: 'medium' as AutoAimStrength,
  autoAimSnapStyle: 'soft' as AutoAimSnapStyle,
  showTargetLockIndicator: true,
  graphicsPreset: 'high' as GraphicsPreset,
  autoQuality: true,
  fpsCap: 120,
  batterySaver: false,
  showFpsCounter: false,
  showPerfOverlay: false,
  debugOverlay: false,
  comfortMode: false,
  reduceFlashes: false,
  joystick: { xPct: 14, yPct: 74, scale: 1.0 },
  actionBtn: { xPct: 87, yPct: 73, scale: 1.15 },
  ultimateBtn: { xPct: 74, yPct: 68, scale: 1.0 },
  abilityBtn: { xPct: 75, yPct: 48, scale: 0.94 },
  jumpBtn: { xPct: 76, yPct: 86, scale: 0.92 },
  slideBtn: { xPct: 88, yPct: 51, scale: 0.88 },
  itemBtn: { xPct: 64, yPct: 54, scale: 0.92 },
};

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  masterVolume: 0.75,
  musicVolume: 0.45,
  sfxVolume: 0.85,
  muted: false,
};

export const STORAGE_KEYS = {
  profile: 'safe_snatchers_profile_v1',
  hud: 'safe_snatchers_hud_v1',
  audio: 'safe_snatchers_audio_v1',
  settings: 'safe_snatchers_settings_v1',
  objectiveTelemetry: 'safe_snatchers_obj_telemetry_v2',
};

export const CARRY_CONFIG = {
  speedMultiplier: 0.85,
  runSpeed: 12.24,
  sprintSpeed: 13.77,
  slideDistMult: 0.85,
  jumpHeightMult: 0.9,
};

export const RAGDOLL_CONFIG = {
  punchLaunchSpeed: 11,
  punchVerticalSpeed: 5.2,
  bananaSlideDistance: 10,
  bananaFlopDuration: 1.0,
  bananaCameraDropHeight: 0.3,
  ultLaunchSpeed: 14,
  ultVerticalSpeed: 6.2,
  floorFriction: 0.55,
  groundDecelRate: 2.5,
  bananaDecelRate: 1.85,
  wallRestitution: 0.25,
  spinTorqueMult: 0.5,
  endSpeedThreshold: 2.0,
  maxRagdollDuration: 1.2,
  diminishingWindowSec: 3.0,
  dropMaxDist: 4.0,
  getUpDuration: 0.6,
  getUpBlendSec: 0.15,
  getUpMoveUnlockNorm: 0.6,
  getUpCancelMinElapsed: 0.3,
  getUpCameraRiseSec: 0.5,
  recoveryImmunityDuration: 0.8,
  bananaDizzyDuration: 1.0,
  bananaEaseBackDuration: 0.4,
};

export const PREMATCH_CONFIG = {
  vsRosterEndSec: 2.5,
  safeFlyoverEndSec: 6.0,
  countdownEndSec: 9.0,
  totalDurationSec: 9.0,
};

export const ULTIMATE_CONFIG = {
  windupSec: 0.6,
  lockLastSeconds: 10,
  bannerSec: 2.0,
};

export const PLAYER_IDENTITY_COLORS = [
  '#f97316', // Orange
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#a855f7', // Purple
  '#3b82f6', // Blue
  '#84cc16', // Lime
  '#facc15', // Yellow
  '#14b8a6', // Teal (keeps #22c55e reserved for own safe zone & #ef4444 reserved for loose/stolen trophies)
];

export const ZONE_COLORS = PLAYER_IDENTITY_COLORS;

export function getPlayerIdentityColor(slotIndex: number): string {
  const idx =
    ((slotIndex % PLAYER_IDENTITY_COLORS.length) + PLAYER_IDENTITY_COLORS.length) %
    PLAYER_IDENTITY_COLORS.length;
  return PLAYER_IDENTITY_COLORS[idx];
}

export const LOCKPICK_CONFIG = {
  pinsCount: 3,
  sweepDurationSec: 1.5,
  sweetZonePct: 44,
  perfectZonePct: 8,
  graceWindowMs: 90,
  edgeMarginPct: 15,
  inputLatencyOffsetMs: 40,
  interruptPersistSec: 3.0,
  maxCancelDist: 4.5,
} as const;

export interface CharacterAbilitySpec {
  id: AbilityId;
  skinId: SkinId;
  name: string;
  description: string;
  cooldownSec: number;
  passiveName: string;
  passiveDescription: string;
  accentColor: string;
}

export const ABILITY_CONFIG = {
  noodleReachMult: 1.15,
  noodleLeapDistance: 18,
  noodleLeapHeight: 8,
  noodleLeapDurationSec: 0.65,
  shadowDashDistance: 8,
  shadowDashInvisSec: 3.0,
  shadowDashShimmerDist: 5.0,
  ninjaSmokeSlideInterval: 3,
  ninjaSmokeRadius: 9.0,
  ninjaSmokeDurationSec: 4.5,
  rattleChargeDistance: 10,
  rattleChargeDurationSec: 0.45,
  rattleSafeDamageFrac: 0.15,
  knightCarrySpeedMult: 0.9,
  pickleRollDurationSec: 2.0,
  pickleRollSpeedMult: 1.4,
  scientistTimedItemMult: 1.2,
  duckRayDurationSec: 3.0,
  duckRayFadeBackSec: 0.3,
  duckRaySpeedMult: 0.3,
  flexGuardDurationSec: 0.75,
  flexGuardShoveDist: 4.0,
  sonicQuackRadius: 6.0,
  sonicQuackKnockSpeed: 12.5,
  duckKnockbackMult: 0.7,
  tongueSnatchRange: 10,
  alienAirHangMult: 1.2,
  conePopMaxActive: 2,
  conePopLifetimeSec: 40,
  conePopHeight: 6.5,
  conePopDazeSec: 0.8,
  conePopTriggerRadius: 1.75,
  coneRainDurationSec: 3.0,
  defaultBoxOutlineRange: 40,
  wizardBoxOutlineRange: 60,
  characters: {
    char_1: {
      id: 'noodle_leap',
      skinId: 'char_1',
      name: 'NOODLE LEAP',
      description: 'Leap 18 units forward in a high arc up to 8 units tall.',
      cooldownSec: 8,
      passiveName: 'Elastic Arms',
      passiveDescription: '+15% punch and grab reach.',
      accentColor: '#f97316',
    },
    char_2: {
      id: 'shadow_dash',
      skinId: 'char_2',
      name: 'SHADOW DASH',
      description: 'Dash 8 units forward and turn invisible for 3 seconds (breaks on attack or hit).',
      cooldownSec: 10,
      passiveName: 'Smoke Trail',
      passiveDescription: 'Every 3rd slide drops a dark 18-unit smoke sphere for 4.5s that hides players inside, and footsteps are silent.',
      accentColor: '#ef4444',
    },
    char_3: {
      id: 'rattle_bash',
      skinId: 'char_3',
      name: 'RATTLE BASH',
      description: 'Charge 10 units to shove rivals or deal 15% damage to a closed safe.',
      cooldownSec: 12,
      passiveName: 'Heavy Armor',
      passiveDescription: 'Trophy carry slowdown reduced from 15% to 10%.',
      accentColor: '#94a3b8',
    },
    char_4: {
      id: 'pickle_roll',
      skinId: 'char_4',
      name: 'PICKLE ROLL',
      description: 'Roll at +40% speed for 2 seconds, bowling rivals into short ragdolls.',
      cooldownSec: 14,
      passiveName: 'Vinegar Slick',
      passiveDescription: 'Immune to banana peels and brine zones.',
      accentColor: '#22c55e',
    },
    char_5: {
      id: 'item_copier',
      skinId: 'char_5',
      name: 'ITEM COPIER',
      description: 'Duplicates your held item so you get 2 uses (fails without cooldown if empty).',
      cooldownSec: 25,
      passiveName: 'Overclocked Gear',
      passiveDescription: 'Timed items (Space Boots, Shield, Glue) last 20% longer.',
      accentColor: '#facc15',
    },
    char_6: {
      id: 'flex_guard',
      skinId: 'char_6',
      name: 'SONIC QUACK',
      description: 'Emit a 6-unit circular blast that blocks hits, knocks rivals into ragdoll, and drops their loot.',
      cooldownSec: 12,
      passiveName: 'Brick House',
      passiveDescription: '30% less knockback from incoming hits.',
      accentColor: '#f472b6',
    },
    char_7: {
      id: 'tongue_snatch',
      skinId: 'char_7',
      name: 'TONGUE SNATCH',
      description: 'Fire a 10-unit tongue to steal or swap a held item with a rival.',
      cooldownSec: 20,
      passiveName: 'Low-G Float',
      passiveDescription: '+20% longer air hang time on jumps.',
      accentColor: '#84cc16',
    },
    char_8: {
      id: 'cone_pop',
      skinId: 'char_8',
      name: 'CONE POP',
      description: 'Place up to 2 cone traps that launch rivals 6.5 units up and daze for 0.8s.',
      cooldownSec: 10,
      passiveName: 'Treasure Sense',
      passiveDescription: 'See item box outlines through walls up to 60 units away.',
      accentColor: '#3b82f6',
    },
  } as Record<SkinId, CharacterAbilitySpec>,
};

export function getCharacterAbilitySpec(skinId: SkinId): CharacterAbilitySpec {
  return ABILITY_CONFIG.characters[skinId] ?? ABILITY_CONFIG.characters.char_1;
}

