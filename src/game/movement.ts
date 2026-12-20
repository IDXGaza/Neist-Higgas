import { InputSample, PlayerState } from '../types/game';
import { ABILITY_CONFIG, CARRY_CONFIG, RAGDOLL_CONFIG, SPACE_BOOTS_CONFIG } from './constants';
import { ARENA_TRAMPOLINES, deriveLaunchVelocity } from './cityLayout';
import {
  CollisionConfig,
  CollisionWorld,
  STATIC_COLLISION_WORLD,
  hasHeadroomAt,
  sampleGroundSurface,
  stepCapsuleCollideAndSlide,
} from './collision';

export const MOVEMENT_CONFIG = {
  // Ground & Sprint Speeds (1 unit = 1 meter)
  walkSpeed: 14.4,
  sprintSpeed: 16.2,
  sprintTriggerTime: 0.5,
  sprintRampDuration: 0.3,
  sprintResetNoInputTime: 0.15,

  // Acceleration / Deceleration
  groundAccelTime: 0.12,
  groundDecelTime: 0.1,
  airAccelFactor: 0.7, // 70% of ground; zero air drag

  // Gravity & Jumping (Single Jump Only)
  gravity: 32,
  fallGravityMultiplier: 1.35,
  terminalVelocity: 45,
  jumpHeight: 4.2, // initial velocity is derived: sqrt(2 * gravity * jumpHeight)
  jumpCutMultiplier: 0.5,
  coyoteTime: 0.15,
  jumpBufferTime: 0.18,
  landingSpeedPreserve: 1.0,

  // Camera (horizontal FOV degrees, converted to vertical FOV by aspect ratio)
  baseFov: 85,
  sprintSlideFov: 92,
  slideFov: 96,
  fovLerpSpeed: 10,
  headBobAmplitude: 0.032,
  headBobFrequency: 1.15,

  // Slide (fixed, input-independent)
  slideInitialSpeed: 27,
  slideDuration: 0.9,
  slideCooldown: 0.6,
  slideBufferTime: 0.2,
  slideSteerDegPerSec: 25,
  slideJumpSpeedKeep: 1.0,
  slideJumpBoostMultiplier: 1.15,
  slideJumpBoostDuration: 0.5,
  slideSlopeExtendFactor: 1.4,
  slideSlopeShortenFactor: 1.8,
  slideDownhillBonusSpeed: 6.3,

  // Status Multipliers (gameplay items & loot)
  carrySpeedMult: 0.84,
  rocketSpeedMult: 1.48,
  glueSpeedMult: 0.42,

  // Capsule & Collision
  capsuleRadius: 0.35,
  capsuleHeight: 1.8,
  capsuleSlideHeight: 0.9,
  eyeHeightStanding: 1.65,
  eyeHeightSliding: 0.825,
  autoStepHeight: 0.8,
  ledgeSnapHeight: 0.5,
  ceilingCornerNudge: 0.3,
  groundSnapMaxAngleDeg: 50,
  depenetrationDuration: 0.1,
  playerSoftPushMaxSpeed: 3.0,
  minSolidPropSize: 1.2,

  // Joystick
  joystickDeadzone: 0.08,
  joystickFullTiltThreshold: 0.85,
  joystickRadiusPx: 64,
};

export interface MovementRuntimeState {
  coyoteTimer: number;
  jumpBufferTimer: number;
  jumpCutApplied: boolean;
  prevJumpHeld: boolean;
  fullTiltTimer: number;
  noInputTimer: number;
  slideCooldownTimer: number;
  slideBufferTimer: number;
  pendingAirSlide: boolean;
  slideDirX: number;
  slideDirZ: number;
  slideJumpBoostTimer: number;
  slideJumpBoostSpeed: number;
  wasOnRamp: boolean;
  prevRampSlopeUpward: number;
  trampolineCooldownTimer: number;
}

export function createMovementRuntime(): MovementRuntimeState {
  return {
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    jumpCutApplied: false,
    prevJumpHeld: false,
    fullTiltTimer: 0,
    noInputTimer: 0,
    slideCooldownTimer: 0,
    slideBufferTimer: 0,
    pendingAirSlide: false,
    slideDirX: 0,
    slideDirZ: -1,
    slideJumpBoostTimer: 0,
    slideJumpBoostSpeed: 0,
    wasOnRamp: false,
    prevRampSlopeUpward: 0,
    trampolineCooldownTimer: 0,
  };
}

export interface MovementStepEvents {
  jumped: boolean;
  slideStarted: boolean;
  landed: boolean;
  vaulted: boolean;
  trampolineBounced: boolean;
  trampolinePos?: { x: number; y: number; z: number };
}

export function deriveJumpVelocity(
  height = MOVEMENT_CONFIG.jumpHeight,
  gravityScale = 1.0,
): number {
  return Math.sqrt(2 * MOVEMENT_CONFIG.gravity * gravityScale * height);
}

function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

function getCollisionConfig(): CollisionConfig {
  return {
    capsuleRadius: MOVEMENT_CONFIG.capsuleRadius,
    capsuleHeight: MOVEMENT_CONFIG.capsuleHeight,
    capsuleSlideHeight: MOVEMENT_CONFIG.capsuleSlideHeight,
    skinWidth: 0.02,
    autoStepHeight: MOVEMENT_CONFIG.autoStepHeight,
    ledgeSnapHeight: MOVEMENT_CONFIG.ledgeSnapHeight,
    vaultAssistHeight: 1.6,
    vaultMaxHorizDist: 0.5,
    ceilingCornerNudge: MOVEMENT_CONFIG.ceilingCornerNudge,
    groundSnapMaxAngleDeg: MOVEMENT_CONFIG.groundSnapMaxAngleDeg,
    depenetrationDuration: MOVEMENT_CONFIG.depenetrationDuration,
    playerSoftPushMaxSpeed: MOVEMENT_CONFIG.playerSoftPushMaxSpeed,
    minSolidPropSize: MOVEMENT_CONFIG.minSolidPropSize,
  };
}

export function stepPlayerMovement(
  player: PlayerState,
  input: InputSample,
  dt: number,
  runtime: MovementRuntimeState,
  world: CollisionWorld = STATIC_COLLISION_WORLD,
): MovementStepEvents {
  const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);
  const events: MovementStepEvents = {
    jumped: false,
    slideStarted: false,
    landed: false,
    vaulted: false,
    trampolineBounced: false,
  };

  player.yaw = input.yaw;
  player.pitch = Math.max(-1.15, Math.min(1.15, input.pitch));

  // Gameplay status & Pass 6-9 timers
  if (player.shieldTimer > 0) player.shieldTimer = Math.max(0, player.shieldTimer - clampedDt);
  if (player.speedBoostTimer > 0)
    player.speedBoostTimer = Math.max(0, player.speedBoostTimer - clampedDt);
  player.boostLaneTimer = 0;
  if (runtime.trampolineCooldownTimer > 0) {
    runtime.trampolineCooldownTimer = Math.max(0, runtime.trampolineCooldownTimer - clampedDt);
  }
  if ((player.spaceBootsTimer ?? 0) > 0) {
    player.spaceBootsTimer = Math.max(0, (player.spaceBootsTimer ?? 0) - clampedDt);
  }
  if (player.slowTimer > 0) player.slowTimer = Math.max(0, player.slowTimer - clampedDt);
  if (player.punchCooldown > 0)
    player.punchCooldown = Math.max(0, player.punchCooldown - clampedDt);
  if (player.hitFlashTimer > 0)
    player.hitFlashTimer = Math.max(0, player.hitFlashTimer - clampedDt);
  if (player.animActionTimer && player.animActionTimer > 0) {
    player.animActionTimer = Math.max(0, player.animActionTimer - clampedDt);
    if (player.animActionTimer <= 0) {
      player.animAction = 'none';
    }
  }
  if ((player.ragdollGetUpTimer ?? 0) > 0) {
    player.ragdollGetUpTimer = Math.max(0, (player.ragdollGetUpTimer ?? 0) - clampedDt);
  }
  if ((player.ragdollImmunityTimer ?? 0) > 0) {
    player.ragdollImmunityTimer = Math.max(0, (player.ragdollImmunityTimer ?? 0) - clampedDt);
  }
  if ((player.ultimateWindupTimer ?? 0) > 0) {
    player.ultimateWindupTimer = Math.max(0, (player.ultimateWindupTimer ?? 0) - clampedDt);
  }
  if ((player.ultimateChannelTimer ?? 0) > 0) {
    player.ultimateChannelTimer = Math.max(0, (player.ultimateChannelTimer ?? 0) - clampedDt);
    if (player.ultimateChannelTimer <= 0) {
      player.ultimateActiveId = null;
      player.ultimateActiveTimer = 0;
    }
  }
  if (player.ultimateActiveTimer > 0) {
    player.ultimateActiveTimer = Math.max(0, player.ultimateActiveTimer - clampedDt);
    if (player.ultimateActiveTimer <= 0) {
      player.ultimateActiveId = null;
    }
  }
  if ((player.duckStateTimer ?? 0) > 0) {
    player.duckStateTimer = Math.max(0, (player.duckStateTimer ?? 0) - clampedDt);
    if (player.duckStateTimer <= 0) {
      player.duckFadeTimer = ABILITY_CONFIG.duckRayFadeBackSec;
      player.duckNextHopTimer = 0;
      player.duckStumbleTimer = 0;
    }
  } else if ((player.duckFadeTimer ?? 0) > 0) {
    player.duckFadeTimer = Math.max(0, (player.duckFadeTimer ?? 0) - clampedDt);
  }
  if ((player.duckStumbleTimer ?? 0) > 0) {
    player.duckStumbleTimer = Math.max(0, (player.duckStumbleTimer ?? 0) - clampedDt);
  }
  if ((player.dazedTimer ?? 0) > 0) {
    player.dazedTimer = Math.max(0, (player.dazedTimer ?? 0) - clampedDt);
  }
  if ((player.tangledTimer ?? 0) > 0) {
    player.tangledTimer = Math.max(0, (player.tangledTimer ?? 0) - clampedDt);
    if (player.tangledTimer <= 0) {
      player.tangledById = null;
    }
  }
  if ((player.invisibleTimer ?? 0) > 0) {
    player.invisibleTimer = Math.max(0, (player.invisibleTimer ?? 0) - clampedDt);
  }
  if (player.unhittableTimer > 0) {
    player.unhittableTimer = Math.max(0, player.unhittableTimer - clampedDt);
  }
  if (player.abilityCooldown > 0) {
    player.abilityCooldown = Math.max(0, player.abilityCooldown - clampedDt);
  }
  if (player.abilityActiveTimer > 0) {
    player.abilityActiveTimer = Math.max(0, player.abilityActiveTimer - clampedDt);
    if (player.abilityActiveTimer <= 0) {
      player.abilityActiveId = null;
    }
  }
  if ((player.pickleRollTimer ?? 0) > 0) {
    player.pickleRollTimer = Math.max(0, (player.pickleRollTimer ?? 0) - clampedDt);
  }
  if ((player.rattleBashTimer ?? 0) > 0) {
    player.rattleBashTimer = Math.max(0, (player.rattleBashTimer ?? 0) - clampedDt);
  }
  if ((player.flexGuardTimer ?? 0) > 0) {
    player.flexGuardTimer = Math.max(0, (player.flexGuardTimer ?? 0) - clampedDt);
  }
  if ((player.leapTimer ?? 0) > 0) {
    player.leapTimer = Math.max(0, (player.leapTimer ?? 0) - clampedDt);
  }

  // Alien UFO tractor beam abduction suspends player in air until drop point
  if ((player.abductedTimer ?? 0) > 0) {
    player.abductedTimer = Math.max(0, (player.abductedTimer ?? 0) - clampedDt);
    player.vx = 0;
    player.vy = 0;
    player.vz = 0;
    player.grounded = false;
    player.sliding = false;
    const nextLiftY = Math.min(6.0, player.y + 7.5 * clampedDt);
    if (
      hasHeadroomAt(
        player.x,
        player.z,
        nextLiftY,
        MOVEMENT_CONFIG.capsuleRadius,
        MOVEMENT_CONFIG.capsuleHeight,
        world,
      )
    ) {
      player.y = nextLiftY;
    }
    if (player.abductedTimer <= 0) {
      if (typeof player.abductDropX === 'number' && typeof player.abductDropZ === 'number') {
        player.x = player.abductDropX;
        player.z = player.abductDropZ;
        if (
          !hasHeadroomAt(
            player.x,
            player.z,
            player.y,
            MOVEMENT_CONFIG.capsuleRadius,
            MOVEMENT_CONFIG.capsuleHeight,
            world,
          )
        ) {
          const dropSurf = sampleGroundSurface(
            player.x,
            player.z,
            1.0,
            0,
            0,
            MOVEMENT_CONFIG.capsuleRadius,
            MOVEMENT_CONFIG.autoStepHeight,
            world,
          );
          player.y = dropSurf.y;
        }
      }
      player.abductedById = null;
      player.abductDropX = undefined;
      player.abductDropZ = undefined;
      player.vy = -4;
    }
    return events;
  }

  if (runtime.slideCooldownTimer > 0) {
    runtime.slideCooldownTimer = Math.max(0, runtime.slideCooldownTimer - clampedDt);
  }
  if (runtime.slideBufferTimer > 0) {
    runtime.slideBufferTimer = Math.max(0, runtime.slideBufferTimer - clampedDt);
  }
  if (runtime.slideJumpBoostTimer > 0) {
    runtime.slideJumpBoostTimer = Math.max(0, runtime.slideJumpBoostTimer - clampedDt);
  }

  // Forward & Right vectors on XZ plane (yaw=0 looks along -Z)
  const sinY = Math.sin(player.yaw);
  const cosY = Math.cos(player.yaw);
  const fwdX = -sinY;
  const fwdZ = -cosY;
  const rightX = cosY;
  const rightZ = -sinY;

  // Get-up timing: 0.6s total; jump/slide cancel allowed after 0.3s; move unlocks at 60% (0.36s)
  const getUpDur = player.ragdollGetUpDuration ?? RAGDOLL_CONFIG.getUpDuration;
  const rawGetUpTimer = player.ragdollGetUpTimer ?? 0;
  const rawGetUpElapsed = rawGetUpTimer > 0 ? Math.max(0, getUpDur - rawGetUpTimer) : getUpDur;
  if (
    rawGetUpTimer > 0 &&
    rawGetUpElapsed >= RAGDOLL_CONFIG.getUpCancelMinElapsed &&
    (input.jumpPressed || input.slidePressed)
  ) {
    player.ragdollGetUpTimer = 0;
  }

  const activeGetUpTimer = player.ragdollGetUpTimer ?? 0;
  const activeGetUpElapsed = activeGetUpTimer > 0 ? Math.max(0, getUpDur - activeGetUpTimer) : getUpDur;
  const getUpMoveLocked =
    activeGetUpTimer > 0 && activeGetUpElapsed < getUpDur * RAGDOLL_CONFIG.getUpMoveUnlockNorm;
  const getUpRampMult =
    activeGetUpTimer > 0 && !getUpMoveLocked
      ? 0.6 +
        0.4 *
          Math.min(
            1,
            (activeGetUpElapsed - getUpDur * RAGDOLL_CONFIG.getUpMoveUnlockNorm) /
              Math.max(0.05, getUpDur * (1 - RAGDOLL_CONFIG.getUpMoveUnlockNorm)),
          )
      : 1.0;

  const isRagdolled = player.ragdollTimer > 0 || player.slipTimer > 0;
  const inputLocked =
    player.slipTimer > 0 || (player.dazedTimer ?? 0) > 0 || getUpMoveLocked;

  let wishX = inputLocked ? 0 : fwdX * input.moveZ + rightX * input.moveX;
  let wishZ = inputLocked ? 0 : fwdZ * input.moveZ + rightZ * input.moveX;
  const rawTilt = inputLocked ? 0 : Math.hypot(input.moveX, input.moveZ);
  const wishMag = Math.hypot(wishX, wishZ);
  if (wishMag > 1) {
    wishX /= wishMag;
    wishZ /= wishMag;
  }
  const wishDirX = wishMag > 0.001 ? wishX / wishMag : fwdX;
  const wishDirZ = wishMag > 0.001 ? wishZ / wishMag : fwdZ;

  // Auto-sprint logic:
  // After 0.5s of continuous full-tilt movement, ramp 16 -> 18 over 0.3s. Resets after 0.15s of no input.
  const isFullTilt =
    (rawTilt >= MOVEMENT_CONFIG.joystickFullTiltThreshold || input.sprint) &&
    wishMag > 0.05 &&
    !isRagdolled;
  if (wishMag <= 0.02 || isRagdolled) {
    runtime.noInputTimer += clampedDt;
    if (runtime.noInputTimer >= MOVEMENT_CONFIG.sprintResetNoInputTime) {
      runtime.fullTiltTimer = 0;
      player.sprinting = false;
    }
  } else {
    runtime.noInputTimer = 0;
    if (isFullTilt) {
      runtime.fullTiltTimer += clampedDt;
    } else {
      runtime.fullTiltTimer = 0;
      player.sprinting = false;
    }
  }

  let sprintRatio = 0;
  if (
    runtime.fullTiltTimer >= MOVEMENT_CONFIG.sprintTriggerTime &&
    (player.flexGuardTimer ?? 0) <= 0
  ) {
    sprintRatio = Math.min(
      1,
      (runtime.fullTiltTimer - MOVEMENT_CONFIG.sprintTriggerTime) /
        MOVEMENT_CONFIG.sprintRampDuration,
    );
    player.sprinting = sprintRatio > 0;
  } else {
    player.sprinting = false;
  }

  // Ragdoll & Banana slip completion check (stops when speed < 2 u/s on floor or after 1.2s max)
  if (isRagdolled) {
    player.slipElapsed = (player.slipElapsed ?? 0) + clampedDt;
    if (player.ragdollTimer > 0) player.ragdollTimer = Math.max(0, player.ragdollTimer - clampedDt);
    if (player.slipTimer > 0) player.slipTimer = Math.max(0, player.slipTimer - clampedDt);

    const horizSpeed = Math.hypot(player.vx, player.vz);
    const minGrace = player.ragdollReason === 'banana' ? 0.45 : 0.25;
    const hitTimeCap =
      (player.slipElapsed ?? 0) >= RAGDOLL_CONFIG.maxRagdollDuration ||
      (player.ragdollTimer <= 0 && player.slipTimer <= 0);
    const cameToStop =
      (player.slipElapsed ?? 0) >= minGrace &&
      player.grounded &&
      horizSpeed < RAGDOLL_CONFIG.endSpeedThreshold;

    if (hitTimeCap || cameToStop) {
      player.ragdollTimer = 0;
      player.slipTimer = 0;
      player.ragdollReason = null;
      player.slipElapsed = 0;
      player.ragdollGetUpDuration = RAGDOLL_CONFIG.getUpDuration;
      player.ragdollGetUpTimer = RAGDOLL_CONFIG.getUpDuration;
      player.ragdollImmunityTimer = RAGDOLL_CONFIG.recoveryImmunityDuration;
      player.unhittableTimer = Math.max(
        player.unhittableTimer,
        RAGDOLL_CONFIG.recoveryImmunityDuration,
      );
    }
  }

  // Status speed multiplier (Knight passive reduces carry slowdown from 15% to 10%)
  const carryMult = player.carryingLoot
    ? player.skinId === 'char_3'
      ? ABILITY_CONFIG.knightCarrySpeedMult
      : CARRY_CONFIG.speedMultiplier
    : 1.0;

  let statusMult = getUpRampMult;
  if (player.speedBoostTimer > 0) statusMult *= MOVEMENT_CONFIG.rocketSpeedMult;
  if (player.slowTimer > 0) statusMult *= MOVEMENT_CONFIG.glueSpeedMult;
  if ((player.duckStateTimer ?? 0) > 0) {
    statusMult *= (player.duckStumbleTimer ?? 0) > 0 ? 0.14 : ABILITY_CONFIG.duckRaySpeedMult;
  }
  if ((player.dazedTimer ?? 0) > 0) statusMult *= 0.45;
  if ((player.invisibleTimer ?? 0) > 0) statusMult *= 1.2;
  if ((player.pickleRollTimer ?? 0) > 0) statusMult *= ABILITY_CONFIG.pickleRollSpeedMult;
  if (player.ultimateActiveId === 'brine_flood_inside' && player.ultimateActiveTimer > 0) {
    statusMult *= 1.1;
  }
  if ((player.ultimateChannelTimer ?? 0) > 0) {
    statusMult *= player.skinId === 'char_6' ? 0.35 : 0.55;
  }

  const effectiveWalk = MOVEMENT_CONFIG.walkSpeed * carryMult;
  const effectiveSprint = MOVEMENT_CONFIG.sprintSpeed * carryMult;
  const baseMaxSpeed =
    (effectiveWalk + (effectiveSprint - effectiveWalk) * sprintRatio) * statusMult;

  const isSpaceWalking =
    (player.spaceBootsTimer ?? 0) > 0 &&
    !isRagdolled &&
    (player.duckStateTimer ?? 0) <= 0;

  // Duck state speed modifier is applied via statusMult; player maintains movement control

  // Slide trigger & buffering
  if (
    input.slidePressed &&
    !isRagdolled &&
    !inputLocked &&
    !isSpaceWalking &&
    (player.duckStateTimer ?? 0) <= 0 &&
    (player.pickleRollTimer ?? 0) <= 0 &&
    (player.rattleBashTimer ?? 0) <= 0
  ) {
    if (player.grounded) {
      if (!player.sliding) {
        runtime.slideBufferTimer = MOVEMENT_CONFIG.slideBufferTime;
      }
    } else {
      // Airborne slide arms immediate touchdown slide
      runtime.pendingAirSlide = true;
      runtime.slideBufferTimer = MOVEMENT_CONFIG.slideBufferTime;
    }
  }

  const startFixedSlide = () => {
    let dirX = fwdX;
    let dirZ = fwdZ;
    if (wishMag > 0.08) {
      dirX = wishDirX;
      dirZ = wishDirZ;
    } else {
      const currSpeed = Math.hypot(player.vx, player.vz);
      if (currSpeed > 1.0) {
        dirX = player.vx / currSpeed;
        dirZ = player.vz / currSpeed;
      }
    }
    player.sliding = true;
    player.slideTimer = MOVEMENT_CONFIG.slideDuration;
    player.slideCount = (player.slideCount ?? 0) + 1;
    runtime.slideDirX = dirX;
    runtime.slideDirZ = dirZ;
    runtime.slideBufferTimer = 0;
    runtime.pendingAirSlide = false;
    player.vx = dirX * MOVEMENT_CONFIG.slideInitialSpeed;
    player.vz = dirZ * MOVEMENT_CONFIG.slideInitialSpeed;
    events.slideStarted = true;
  };

  if (
    player.grounded &&
    !player.sliding &&
    player.slipTimer <= 0 &&
    runtime.slideCooldownTimer <= 0 &&
    (runtime.slideBufferTimer > 0 || runtime.pendingAirSlide)
  ) {
    startFixedSlide();
  }

  // Horizontal movement update
  if (player.sliding) {
    // Allow steering up to 25 deg/sec with joystick while sliding
    if (wishMag > 0.08) {
      const cross = runtime.slideDirX * wishDirZ - runtime.slideDirZ * wishDirX;
      const steerSign = Math.abs(cross) > 0.02 ? Math.sign(cross) : 0;
      if (steerSign !== 0) {
        const maxSteerRad =
          ((MOVEMENT_CONFIG.slideSteerDegPerSec * Math.PI) / 180) * clampedDt;
        const angle = Math.atan2(runtime.slideDirZ, runtime.slideDirX) + steerSign * maxSteerRad;
        runtime.slideDirX = Math.cos(angle);
        runtime.slideDirZ = Math.sin(angle);
      }
    }

    // Check ground/ramp slope along slide direction
    const sampleDist = 0.4;
    const aheadSurf = sampleGroundSurface(
      player.x + runtime.slideDirX * sampleDist,
      player.z + runtime.slideDirZ * sampleDist,
      player.y + 0.3,
      runtime.slideDirX,
      runtime.slideDirZ,
      MOVEMENT_CONFIG.capsuleRadius,
      MOVEMENT_CONFIG.autoStepHeight,
      world,
    );
    const behindSurf = sampleGroundSurface(
      player.x - runtime.slideDirX * sampleDist,
      player.z - runtime.slideDirZ * sampleDist,
      player.y + 0.3,
      runtime.slideDirX,
      runtime.slideDirZ,
      MOVEMENT_CONFIG.capsuleRadius,
      MOVEMENT_CONFIG.autoStepHeight,
      world,
    );
    const slopeSin = (aheadSurf.y - behindSurf.y) / (sampleDist * 2);

    let timerScale = 1.0;
    let downhillBonus = 0;
    if (slopeSin < -0.02) {
      // Downhill extends slide
      timerScale = Math.max(0.45, 1 + slopeSin * MOVEMENT_CONFIG.slideSlopeExtendFactor);
      downhillBonus = Math.min(MOVEMENT_CONFIG.slideDownhillBonusSpeed, -slopeSin * 22);
    } else if (slopeSin > 0.02) {
      // Uphill shortens slide
      timerScale = Math.min(2.2, 1 + slopeSin * MOVEMENT_CONFIG.slideSlopeShortenFactor);
    }

    if (player.slideTimer > 0) {
      player.slideTimer = Math.max(0, player.slideTimer - clampedDt * timerScale);
      const u = 1 - Math.max(0, Math.min(1, player.slideTimer / MOVEMENT_CONFIG.slideDuration));
      const speed =
        MOVEMENT_CONFIG.slideInitialSpeed * Math.max(0, 1 - Math.pow(u, 1.08)) + downhillBonus;
      player.vx = runtime.slideDirX * speed;
      player.vz = runtime.slideDirZ * speed;
    }

    if (player.slideTimer <= 0) {
      // Check if standing up would clip a low gap overhead
      const canStand = hasHeadroomAt(
        player.x,
        player.z,
        player.y,
        MOVEMENT_CONFIG.capsuleRadius,
        MOVEMENT_CONFIG.capsuleHeight,
        world,
      );
      if (canStand) {
        player.sliding = false;
        player.slideTimer = 0;
        runtime.slideCooldownTimer = MOVEMENT_CONFIG.slideCooldown;
      } else {
        // Stay crouched under low ceiling with controlled crawl speed
        player.vx = wishX * (MOVEMENT_CONFIG.walkSpeed * 0.55);
        player.vz = wishZ * (MOVEMENT_CONFIG.walkSpeed * 0.55);
      }
    }
  } else if (player.ragdollTimer > 0 || player.slipTimer > 0) {
    // Ground friction stops punch ragdolls ~4-6u and banana slips ~10u
    if (player.grounded) {
      const frictionRate =
        player.ragdollReason === 'banana'
          ? RAGDOLL_CONFIG.bananaDecelRate
          : RAGDOLL_CONFIG.groundDecelRate;
      const slipDecay = Math.exp(-frictionRate * clampedDt);
      player.vx *= slipDecay;
      player.vz *= slipDecay;
    } else if (player.ragdollReason !== 'banana' && wishMag > 0.05) {
      // Slight 30% air control on punch/ultimate ragdolls
      const airTurn = baseMaxSpeed * 0.3 * clampedDt;
      player.vx += wishDirX * airTurn;
      player.vz += wishDirZ * airTurn;
    }
  } else if (isSpaceWalking) {
    // Space Boots zero-G air walk: 8 u/s * carryMult (+Glue slow if hit), pitch-guided +/-60 deg up to 30u cap
    player.sliding = false;
    player.grounded = false;
    const airBaseSpeed =
      SPACE_BOOTS_CONFIG.airWalkSpeed *
      carryMult *
      (player.slowTimer > 0 ? MOVEMENT_CONFIG.glueSpeedMult : 1.0);
    const maxPitchRad = (SPACE_BOOTS_CONFIG.maxPitchDeg * Math.PI) / 180;
    const guidedPitch = Math.max(-maxPitchRad, Math.min(maxPitchRad, player.pitch));
    if (wishMag > 0.05) {
      const forwardBias = fwdX * wishX + fwdZ * wishZ;
      const horizFactor = Math.cos(guidedPitch);
      const targetVx = wishX * airBaseSpeed * Math.max(0.45, horizFactor);
      const targetVz = wishZ * airBaseSpeed * Math.max(0.45, horizFactor);
      // Moving forward climbs/descends with pitch; strafing/reversing moves smoothly
      const pitchLift = forwardBias >= -0.25 ? Math.sin(guidedPitch) : -Math.sin(guidedPitch) * 0.45;
      let targetVy = pitchLift * airBaseSpeed;
      if (player.y >= SPACE_BOOTS_CONFIG.maxAltitude && targetVy > 0) {
        targetVy = 0;
      }
      player.vx = moveToward(player.vx, targetVx, 36 * clampedDt);
      player.vz = moveToward(player.vz, targetVz, 36 * clampedDt);
      player.vy = moveToward(player.vy, targetVy, 36 * clampedDt);
      // Gentle boost upward when walking off the floor looking level/up
      if (player.y < 0.2 && guidedPitch >= -0.05 && wishMag > 0.1) {
        player.vy = Math.max(player.vy, 2.2);
      }
    } else {
      player.vx = moveToward(player.vx, 0, 28 * clampedDt);
      player.vz = moveToward(player.vz, 0, 28 * clampedDt);
      player.vy = moveToward(player.vy, 0, 28 * clampedDt);
    }
    if (player.y > SPACE_BOOTS_CONFIG.maxAltitude) {
      player.y = SPACE_BOOTS_CONFIG.maxAltitude;
      if (player.vy > 0) player.vy = 0;
    }
  } else if (player.grounded) {
    // Ground acceleration (0.12s to full speed) / deceleration (0.10s to stop)
    const activeMaxSpeed =
      runtime.slideJumpBoostTimer > 0
        ? Math.max(baseMaxSpeed, runtime.slideJumpBoostSpeed)
        : baseMaxSpeed;

    if (wishMag > 0.01) {
      const targetVx = wishX * activeMaxSpeed;
      const targetVz = wishZ * activeMaxSpeed;
      const accelRate = activeMaxSpeed / MOVEMENT_CONFIG.groundAccelTime;
      const dvx = targetVx - player.vx;
      const dvz = targetVz - player.vz;
      const dist = Math.hypot(dvx, dvz);
      const step = accelRate * clampedDt;
      if (dist <= step) {
        player.vx = targetVx;
        player.vz = targetVz;
      } else if (dist > 1e-6) {
        player.vx += (dvx / dist) * step;
        player.vz += (dvz / dist) * step;
      }
    } else {
      const decelRate = activeMaxSpeed / MOVEMENT_CONFIG.groundDecelTime;
      const dist = Math.hypot(player.vx, player.vz);
      const step = decelRate * clampedDt;
      if (dist <= step) {
        player.vx = 0;
        player.vz = 0;
      } else if (dist > 1e-6) {
        player.vx -= (player.vx / dist) * step;
        player.vz -= (player.vz / dist) * step;
      }
    }
  } else {
    // Airborne movement: 70% of ground acceleration, ZERO air drag so jump momentum is preserved!
    if (wishMag > 0.01) {
      const airWishSpeed = baseMaxSpeed * Math.min(1, wishMag);
      const currentProj = player.vx * wishDirX + player.vz * wishDirZ;
      const addSpeed = airWishSpeed - currentProj;
      if (addSpeed > 0) {
        const accel =
          (baseMaxSpeed / MOVEMENT_CONFIG.groundAccelTime) *
          MOVEMENT_CONFIG.airAccelFactor *
          clampedDt;
        const delta = Math.min(addSpeed, accel);
        player.vx += wishDirX * delta;
        player.vz += wishDirZ * delta;
      }
    }
  }

  // Coyote time & jump buffer (single jump only; jump disabled while Space Boots active)
  if (player.grounded) {
    runtime.coyoteTimer = MOVEMENT_CONFIG.coyoteTime;
  } else {
    runtime.coyoteTimer = Math.max(0, runtime.coyoteTimer - clampedDt);
  }

  if (input.jumpPressed && !isSpaceWalking) {
    runtime.jumpBufferTimer = MOVEMENT_CONFIG.jumpBufferTime;
  } else {
    runtime.jumpBufferTimer = Math.max(0, runtime.jumpBufferTimer - clampedDt);
  }

  // Ability velocity overrides: Noodle Leap arc and Rattle Bash forward shield charge
  const isLeaping =
    (player.leapTimer ?? 0) > 0 &&
    typeof player.leapStartX === 'number' &&
    typeof player.leapStartY === 'number' &&
    typeof player.leapStartZ === 'number' &&
    typeof player.leapEndX === 'number' &&
    typeof player.leapEndY === 'number' &&
    typeof player.leapEndZ === 'number';
  const isRattleBashing = (player.rattleBashTimer ?? 0) > 0;

  if (isLeaping) {
    const dur = ABILITY_CONFIG.noodleLeapDurationSec;
    const u = Math.max(0, Math.min(1, 1 - (player.leapTimer ?? 0) / dur));
    const targetX = player.leapStartX! + (player.leapEndX! - player.leapStartX!) * u;
    const targetZ = player.leapStartZ! + (player.leapEndZ! - player.leapStartZ!) * u;
    const baseLinearY = player.leapStartY! + (player.leapEndY! - player.leapStartY!) * u;
    const arcY = 4 * ABILITY_CONFIG.noodleLeapHeight * u * (1 - u);
    const targetY = baseLinearY + arcY;
    player.vx = (targetX - player.x) / clampedDt;
    player.vy = (targetY - player.y) / clampedDt;
    player.vz = (targetZ - player.z) / clampedDt;
    player.grounded = false;
    player.sliding = false;
    if ((player.leapTimer ?? 0) <= clampedDt * 1.1) {
      player.leapTimer = 0;
      player.vx = ((player.leapEndX! - player.leapStartX!) / dur) * 0.35;
      player.vz = ((player.leapEndZ! - player.leapStartZ!) / dur) * 0.35;
      player.vy = Math.min(0, player.vy);
    }
  } else if (isRattleBashing) {
    const bashSpeed =
      ABILITY_CONFIG.rattleChargeDistance / ABILITY_CONFIG.rattleChargeDurationSec;
    player.vx = fwdX * bashSpeed;
    player.vz = fwdZ * bashSpeed;
    player.sliding = false;
  }

  // Alien passive: +20% longer air hang time while preserving jump height
  const airGravScale =
    player.skinId === 'char_7'
      ? 1 / (ABILITY_CONFIG.alienAirHangMult * ABILITY_CONFIG.alienAirHangMult)
      : 1.0;

  const jumpH = MOVEMENT_CONFIG.jumpHeight * (player.carryingLoot ? CARRY_CONFIG.jumpHeightMult : 1.0);
  const firstJumpVel = deriveJumpVelocity(jumpH, airGravScale);

  // Single Jump execution (ground / coyote OR slide-jump cancel)
  if (
    runtime.jumpBufferTimer > 0 &&
    player.slipTimer <= 0 &&
    player.ragdollTimer <= 0 &&
    !inputLocked &&
    !isSpaceWalking &&
    !isLeaping &&
    runtime.coyoteTimer > 0
  ) {
    if (player.sliding) {
      // Slide-jump cancel: keep 100% of slide speed + 15% boost for 0.5s
      const currentSpeed = Math.hypot(player.vx, player.vz);
      const keptSpeed = Math.max(MOVEMENT_CONFIG.walkSpeed, currentSpeed * MOVEMENT_CONFIG.slideJumpSpeedKeep);
      const boostedSpeed = keptSpeed * MOVEMENT_CONFIG.slideJumpBoostMultiplier;
      const dirX = currentSpeed > 0.2 ? player.vx / currentSpeed : runtime.slideDirX;
      const dirZ = currentSpeed > 0.2 ? player.vz / currentSpeed : runtime.slideDirZ;
      player.vx = dirX * boostedSpeed;
      player.vz = dirZ * boostedSpeed;
      runtime.slideJumpBoostTimer = MOVEMENT_CONFIG.slideJumpBoostDuration;
      runtime.slideJumpBoostSpeed = boostedSpeed;
      player.sliding = false;
      player.slideTimer = 0;
      runtime.slideCooldownTimer = MOVEMENT_CONFIG.slideCooldown;
    }
    player.vy = firstJumpVel;
    player.grounded = false;
    runtime.coyoteTimer = 0;
    runtime.jumpBufferTimer = 0;
    runtime.jumpCutApplied = false;
    events.jumped = true;
  }

  // Trampoline Jump Pads: deterministic launch in both client prediction and host simulation
  if (
    runtime.trampolineCooldownTimer <= 0 &&
    !isLeaping &&
    !isSpaceWalking &&
    (player.abductedTimer ?? 0) <= 0 &&
    player.ragdollTimer <= 0 &&
    player.slipTimer <= 0
  ) {
    for (const tramp of ARENA_TRAMPOLINES) {
      const launchVel = deriveLaunchVelocity(tramp.launchHeight);
      if (
        Math.hypot(player.x - tramp.x, player.z - tramp.z) <= tramp.radius + MOVEMENT_CONFIG.capsuleRadius * 0.45 &&
        player.y >= tramp.y - 0.45 &&
        player.y <= tramp.y + 1.35 &&
        player.vy <= launchVel * 0.65
      ) {
        player.y = Math.max(player.y, tramp.y + 0.35);
        player.vy = launchVel;
        player.grounded = false;
        player.sliding = false;
        player.slideTimer = 0;
        runtime.coyoteTimer = 0;
        runtime.jumpBufferTimer = 0;
        runtime.pendingAirSlide = false;
        runtime.jumpCutApplied = true;
        runtime.trampolineCooldownTimer = 0.3;
        events.trampolineBounced = true;
        events.trampolinePos = { x: tramp.x, y: tramp.y, z: tramp.z };
        break;
      }
    }
  }

  // Variable jump height: releasing jump button early cuts upward velocity by 50%
  if (
    !input.jumpHeld &&
    player.vy > 0 &&
    !runtime.jumpCutApplied &&
    !isLeaping &&
    !isSpaceWalking
  ) {
    player.vy *= MOVEMENT_CONFIG.jumpCutMultiplier;
    runtime.jumpCutApplied = true;
  }
  runtime.prevJumpHeld = input.jumpHeld;

  // Gravity & Terminal Velocity (suspended while Space Boots active or Noodle Leaping)
  if (!isLeaping && !isSpaceWalking) {
    const gravMult = player.vy < 0 ? MOVEMENT_CONFIG.fallGravityMultiplier : 1.0;
    player.vy -= MOVEMENT_CONFIG.gravity * airGravScale * gravMult * clampedDt;
    if (player.vy < -MOVEMENT_CONFIG.terminalVelocity) {
      player.vy = -MOVEMENT_CONFIG.terminalVelocity;
    }
  }

  // Capsule swept collide-and-slide integration
  const wasGrounded = player.grounded;
  const preVx = player.vx;
  const preVz = player.vz;
  const colRes = stepCapsuleCollideAndSlide(
    player,
    clampedDt,
    world,
    getCollisionConfig(),
    runtime.wasOnRamp,
    runtime.prevRampSlopeUpward,
  );
  events.vaulted = colRes.vaulted;

  // Ragdolled tumblers bounce gently off walls (restitution 0.4) instead of dead-stopping
  if ((player.ragdollTimer > 0 || player.slipTimer > 0) && colRes.wallSlideHit) {
    const postSpeed = Math.hypot(player.vx, player.vz);
    const preSpeed = Math.hypot(preVx, preVz);
    if (preSpeed > 1.5 && postSpeed < preSpeed * 0.72) {
      // Reflect damped perpendicular component while preserving wall tangent
      player.vx = player.vx * 0.85 - (preVx - player.vx) * RAGDOLL_CONFIG.wallRestitution;
      player.vz = player.vz * 0.85 - (preVz - player.vz) * RAGDOLL_CONFIG.wallRestitution;
    }
  }

  if (player.sliding && colRes.wallSlideHit) {
    const slidSpeed = Math.hypot(player.vx, player.vz);
    if (slidSpeed > 1.0) {
      runtime.slideDirX = player.vx / slidSpeed;
      runtime.slideDirZ = player.vz / slidSpeed;
    }
  }

  // Track ramp state for next step's sprint launch check
  const curHoriz = Math.hypot(player.vx, player.vz);
  const surfAfter = sampleGroundSurface(
    player.x,
    player.z,
    player.y + 0.1,
    curHoriz > 0.05 ? player.vx / curHoriz : fwdX,
    curHoriz > 0.05 ? player.vz / curHoriz : fwdZ,
    MOVEMENT_CONFIG.capsuleRadius,
    MOVEMENT_CONFIG.autoStepHeight,
    world,
  );
  runtime.wasOnRamp = player.grounded && surfAfter.isRamp;
  runtime.prevRampSlopeUpward = surfAfter.rampSlopeUpward;

  // Landing check (100% horizontal speed preserved, trigger pending air slide on touchdown!)
  if (!wasGrounded && player.grounded) {
    events.landed = true;
    runtime.jumpCutApplied = false;
    if (
      (runtime.pendingAirSlide || runtime.slideBufferTimer > 0) &&
      !player.sliding &&
      player.slipTimer <= 0 &&
      runtime.slideCooldownTimer <= 0
    ) {
      startFixedSlide();
    }
  }

  if (colRes.launchedOffRamp) {
    runtime.coyoteTimer = 0;
  }

  return events;
}
