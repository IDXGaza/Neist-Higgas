import {
  findGrabbableTarget,
} from './rules';
import { BotBehaviorMode, GameSnapshot, InputSample, PlayerState } from '../types/game';

export interface BotActionOutput {
  input: InputSample;
  wantsPunchOrGrab: boolean;
  wantsUseItem: boolean;
  wantsUltimate: boolean;
  wantsAbility: boolean;
}

interface BotMemory {
  wanderAngle: number;
  wanderTimer: number;
  actionCooldown: number;
  itemCooldown: number;
  orbitDir: 1 | -1;
  seq: number;
}

const botMem = new Map<string, BotMemory>();

export function resetBotMemory(): void {
  botMem.clear();
}

export function stepBotBrain(
  bot: PlayerState,
  snapshot: GameSnapshot,
  dt: number,
  mode: BotBehaviorMode = 'attack',
): BotActionOutput {
  let mem = botMem.get(bot.id);
  if (!mem) {
    mem = {
      wanderAngle: ((bot.slotIndex % 8) / 8) * Math.PI * 2,
      wanderTimer: 1.5,
      actionCooldown: 0.5,
      itemCooldown: 1.2,
      orbitDir: bot.slotIndex % 2 === 0 ? 1 : -1,
      seq: 0,
    };
    botMem.set(bot.id, mem);
  }
  mem.seq += 1;
  mem.wanderTimer -= dt;
  mem.actionCooldown = Math.max(0, mem.actionCooldown - dt);
  mem.itemCooldown = Math.max(0, mem.itemCooldown - dt);

  // Mode 1: Stand — completely stationary, no attacks or items
  if (mode === 'stand') {
    return {
      input: {
        seq: mem.seq,
        moveX: 0,
        moveZ: 0,
        yaw: bot.yaw,
        pitch: 0,
        jumpPressed: false,
        jumpHeld: false,
        slidePressed: false,
        sprint: false,
      },
      wantsPunchOrGrab: false,
      wantsUseItem: false,
      wantsUltimate: false,
      wantsAbility: false,
    };
  }

  // Mode 2: Move — patrol smoothly around the central plaza without attacking
  if (mode === 'move') {
    const orbitRadius = 9.2 + (bot.slotIndex % 3) * 2.8;
    mem.wanderAngle += mem.orbitDir * 0.55 * dt;
    if (mem.wanderTimer <= 0) {
      mem.wanderTimer = 3.2 + Math.random() * 2.0;
      if (Math.random() < 0.35) mem.orbitDir = mem.orbitDir === 1 ? -1 : 1;
    }
    const targetX = Math.cos(mem.wanderAngle) * orbitRadius;
    const targetZ = Math.sin(mem.wanderAngle) * orbitRadius;
    const dx = targetX - bot.x;
    const dz = targetZ - bot.z;
    const dist = Math.hypot(dx, dz);
    const desiredYaw = dist > 0.25 ? Math.atan2(-dx, -dz) : bot.yaw;
    const jumpPressed = Math.random() < 0.008;

    return {
      input: {
        seq: mem.seq,
        moveX: 0,
        moveZ: dist > 0.6 ? 1 : 0,
        yaw: desiredYaw,
        pitch: 0,
        jumpPressed,
        jumpHeld: jumpPressed,
        slidePressed: false,
        sprint: false,
      },
      wantsPunchOrGrab: false,
      wantsUseItem: false,
      wantsUltimate: false,
      wantsAbility: false,
    };
  }

  // Mode 3: Training Attack — actively target human player, punch, throw/shoot items, use abilities & ults
  if (snapshot.trainingMode) {
    let nearestHuman: PlayerState | null = null;
    let bestDist = Infinity;
    for (const p of Object.values(snapshot.players)) {
      if (p.id === bot.id || !p.connected || p.isBot) continue;
      const d = Math.hypot(p.x - bot.x, p.z - bot.z);
      if (d < bestDist) {
        bestDist = d;
        nearestHuman = p;
      }
    }

    const targetX = nearestHuman ? nearestHuman.x : 0;
    const targetZ = nearestHuman ? nearestHuman.z : 14;
    const dx = targetX - bot.x;
    const dz = targetZ - bot.z;
    const dist = Math.hypot(dx, dz);
    const desiredYaw = dist > 0.2 ? Math.atan2(-dx, -dz) : bot.yaw;

    let wantsPunchOrGrab = false;
    if (nearestHuman && dist < 3.2 && mem.actionCooldown <= 0) {
      wantsPunchOrGrab = true;
      mem.actionCooldown = 0.7;
    }

    let wantsUseItem = false;
    if (bot.heldItem && mem.itemCooldown <= 0 && nearestHuman) {
      if (
        bot.heldItem === 'shield' ||
        bot.heldItem === 'space_boots' ||
        bot.heldItem === 'decoy_dummy'
      ) {
        wantsUseItem = true;
        mem.itemCooldown = 1.6;
      } else if (
        (bot.heldItem === 'glue_gun' || bot.heldItem === 'banana_peel' || bot.heldItem === 'bat') &&
        dist < 15.5
      ) {
        wantsUseItem = true;
        mem.itemCooldown = 1.5;
      }
    }

    const wantsUltimate =
      Boolean(nearestHuman) &&
      dist < 14 &&
      bot.objective.unlocked &&
      (bot.ultimateWindupTimer ?? 0) <= 0 &&
      Math.random() < 0.04;
    const wantsAbility =
      Boolean(nearestHuman) &&
      dist < 10 &&
      bot.abilityCooldown <= 0 &&
      !bot.lockpickActive &&
      Math.random() < 0.035;

    return {
      input: {
        seq: mem.seq,
        moveX: 0,
        moveZ: dist > 2.2 ? 1 : 0,
        yaw: desiredYaw,
        pitch: 0,
        jumpPressed: Math.random() < 0.015,
        jumpHeld: false,
        slidePressed: false,
        sprint: dist > 5.0,
      },
      wantsPunchOrGrab,
      wantsUseItem,
      wantsUltimate,
      wantsAbility,
    };
  }

  let targetX = 0;
  let targetY = 0;
  let targetZ = 0;
  let wantsPunchOrGrab = false;
  let wantsUseItem = false;

  const ownSafe = snapshot.safes[bot.id];
  const grabbable = findGrabbableTarget(bot, snapshot);

  if (bot.carryingLoot && ownSafe) {
    // Run loot home!
    targetX = ownSafe.x;
    targetY = ownSafe.y;
    targetZ = ownSafe.z;
  } else if (grabbable && mem.actionCooldown <= 0) {
    wantsPunchOrGrab = true;
    mem.actionCooldown = 0.55;
  } else {
    // Decide based on objective
    let goalFound = false;

    // Look for an open safe with a trophy (native or stored foreign)
    for (const safe of Object.values(snapshot.safes)) {
      if (
        safe.ownerId !== bot.id &&
        safe.isOpen &&
        (safe.hasTrophy || safe.storedForeignTrophies.length > 0)
      ) {
        targetX = safe.x;
        targetY = safe.y;
        targetZ = safe.z;
        goalFound = true;
        break;
      }
    }

    // Or dropped loot
    if (!goalFound && snapshot.droppedLoot.length > 0) {
      targetX = snapshot.droppedLoot[0].x;
      targetY = snapshot.droppedLoot[0].y;
      targetZ = snapshot.droppedLoot[0].z;
      goalFound = true;
    }

    // Or grab an item box if empty-handed
    if (!goalFound && !bot.heldItem) {
      let bestDist = Infinity;
      for (const box of snapshot.itemBoxes) {
        if (!box.alive) continue;
        const d = Math.hypot(box.x - bot.x, box.z - bot.z);
        if (d < bestDist) {
          bestDist = d;
          targetX = box.x;
          targetY = box.y;
          targetZ = box.z;
          goalFound = true;
        }
      }
    }

    // Or attack carrier / rival safe
    if (!goalFound) {
      const carrier = Object.values(snapshot.players).find(
        (p) => p.id !== bot.id && p.carryingLoot !== null,
      );
      if (carrier) {
        targetX = carrier.x;
        targetY = carrier.y;
        targetZ = carrier.z;
        goalFound = true;
      } else {
        const rivalSafe = Object.values(snapshot.safes).find(
          (s) => s.ownerId !== bot.id && s.shieldTimer <= 0,
        );
        if (rivalSafe) {
          targetX = rivalSafe.x;
          targetY = rivalSafe.y;
          targetZ = rivalSafe.z;
          goalFound = true;
        }
      }
    }

    if (!goalFound) {
      if (mem.wanderTimer <= 0) {
        mem.wanderAngle = Math.random() * Math.PI * 2;
        mem.wanderTimer = 2.0 + Math.random() * 2.0;
      }
      targetX = Math.cos(mem.wanderAngle) * 20;
      targetY = 0;
      targetZ = Math.sin(mem.wanderAngle) * 20;
    }
  }

  const dx = targetX - bot.x;
  const dz = targetZ - bot.z;
  const dist = Math.hypot(dx, dz);
  const desiredYaw = dist > 0.2 ? Math.atan2(-dx, -dz) : bot.yaw;

  // Close-range punch against safe / enclosure or rival
  if (!wantsPunchOrGrab && mem.actionCooldown <= 0) {
    const nearSafe = Object.values(snapshot.safes).find(
      (s) =>
        s.ownerId !== bot.id &&
        !s.isOpen &&
        Math.hypot(s.x - bot.x, s.z - bot.z) < (s.enclosureBroken ? 3.4 : 4.4),
    );
    const nearRival = Object.values(snapshot.players).find(
      (p) => p.id !== bot.id && p.connected && Math.hypot(p.x - bot.x, p.z - bot.z) < 3.2,
    );
    if (nearSafe || nearRival) {
      wantsPunchOrGrab = true;
      mem.actionCooldown = 0.65;
    }
  }

  // Use held item opportunistically
  if (bot.heldItem && mem.itemCooldown <= 0) {
    if (
      bot.heldItem === 'space_boots' ||
      bot.heldItem === 'shield' ||
      bot.heldItem === 'decoy_dummy' ||
      bot.heldItem === 'stethoscope'
    ) {
      wantsUseItem = true;
      mem.itemCooldown = 1.2;
    } else if (
      (bot.heldItem === 'lockpick' ||
        bot.heldItem === 'bat' ||
        bot.heldItem === 'dynamite' ||
        bot.heldItem === 'crowbar' ||
        bot.heldItem === 'blowtorch' ||
        bot.heldItem === 'emp_jammer') &&
      Object.values(snapshot.safes).some(
        (s) =>
          s.ownerId !== bot.id &&
          !s.isOpen &&
          (bot.heldItem !== 'lockpick' || Boolean(s.enclosureBroken)) &&
          Math.hypot(s.x - bot.x, s.z - bot.z) < (s.enclosureBroken ? 4.5 : 4.8) &&
          Math.abs(s.y - bot.y) <= 2.6,
      )
    ) {
      wantsUseItem = true;
      mem.itemCooldown = 1.2;
    } else if (
      (bot.heldItem === 'glue_gun' ||
        bot.heldItem === 'banana_peel' ||
        bot.heldItem === 'emp_jammer') &&
      Object.values(snapshot.players).some(
        (p) => p.id !== bot.id && Math.hypot(p.x - bot.x, p.z - bot.z) < 11,
      )
    ) {
      wantsUseItem = true;
      mem.itemCooldown = 1.2;
    }
  }

  const jumpPressed = (targetY > bot.y + 0.5 && dist < 8 && bot.grounded && Math.random() < 0.05) || Math.random() < 0.012;
  const slidePressed = Boolean(bot.carryingLoot && Math.random() < 0.012);
  const wantsUltimate =
    bot.objective.unlocked &&
    (bot.ultimateWindupTimer ?? 0) <= 0 &&
    snapshot.timeRemaining > 12 &&
    Math.random() < 0.015;
  const wantsAbility =
    bot.abilityCooldown <= 0 &&
    !bot.lockpickActive &&
    Math.random() < 0.016;

  return {
    input: {
      seq: mem.seq,
      moveX: 0,
      moveZ: dist > 1.2 ? 1 : 0,
      yaw: desiredYaw,
      pitch: 0,
      jumpPressed,
      jumpHeld: jumpPressed,
      slidePressed,
      sprint: !bot.carryingLoot,
    },
    wantsPunchOrGrab,
    wantsUseItem,
    wantsUltimate,
    wantsAbility,
  };
}
