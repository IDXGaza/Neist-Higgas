/**
 * Pass 16: Binary network codec using DataView with 16-bit quantized positions/angles,
 * delta compression against last acknowledged tick, and distance-based interest management
 * (full rate within 80 units, 20% rate beyond). Keeps 8-player snapshots far below 30 KB/s.
 */

import { GameSnapshot, PlayerState } from '../types/game';

export const NET_CODEC_MAGIC = 0x5353; // "SS"
export const NET_CODEC_VERSION = 1;
export const INTEREST_FULL_RADIUS = 80;
export const INTEREST_FAR_EVERY_N_TICKS = 5; // 20% rate beyond 80u

const POS_RANGE = 128; // arena fits inside [-128, +128]
const POS_SCALE = 32767 / POS_RANGE;
const VEL_RANGE = 64;
const VEL_SCALE = 32767 / VEL_RANGE;
const ANGLE_SCALE = 32767 / Math.PI;

export function quantizeInt16(value: number, scale: number): number {
  const q = Math.round(value * scale);
  if (q > 32767) return 32767;
  if (q < -32768) return -32768;
  return q;
}

export function dequantizeInt16(q: number, scale: number): number {
  return q / scale;
}

export function wrapAngleRad(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export interface BinaryPlayerPose {
  slotIndex: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  flags: number;
}

export interface EncodedSnapshotPacket {
  tick: number;
  baseTick: number;
  bytes: ArrayBuffer;
  includedSlots: number;
  skippedFarSlots: number;
}

const FLAG_GROUNDED = 1 << 0;
const FLAG_SLIDING = 1 << 1;
const FLAG_SPRINTING = 1 << 2;
const FLAG_RAGDOLL = 1 << 3;
const FLAG_CARRYING_LOOT = 1 << 4;
const FLAG_SHIELD = 1 << 5;
const FLAG_INVISIBLE = 1 << 6;
const FLAG_ULT_ACTIVE = 1 << 7;

export function packPlayerFlags(p: PlayerState): number {
  let f = 0;
  if (p.grounded) f |= FLAG_GROUNDED;
  if (p.sliding) f |= FLAG_SLIDING;
  if (p.sprinting) f |= FLAG_SPRINTING;
  if (p.ragdollTimer > 0) f |= FLAG_RAGDOLL;
  if (p.carryingLoot) f |= FLAG_CARRYING_LOOT;
  if (p.shieldTimer > 0) f |= FLAG_SHIELD;
  if ((p.invisibleTimer ?? 0) > 0) f |= FLAG_INVISIBLE;
  if (p.ultimateActiveTimer > 0) f |= FLAG_ULT_ACTIVE;
  return f;
}

export function unpackPlayerFlags(flags: number): {
  grounded: boolean;
  sliding: boolean;
  sprinting: boolean;
  ragdoll: boolean;
  carryingLoot: boolean;
  shield: boolean;
  invisible: boolean;
  ultActive: boolean;
} {
  return {
    grounded: (flags & FLAG_GROUNDED) !== 0,
    sliding: (flags & FLAG_SLIDING) !== 0,
    sprinting: (flags & FLAG_SPRINTING) !== 0,
    ragdoll: (flags & FLAG_RAGDOLL) !== 0,
    carryingLoot: (flags & FLAG_CARRYING_LOOT) !== 0,
    shield: (flags & FLAG_SHIELD) !== 0,
    invisible: (flags & FLAG_INVISIBLE) !== 0,
    ultActive: (flags & FLAG_ULT_ACTIVE) !== 0,
  };
}

// Reusable scratch buffer to keep host snapshot encoding zero-allocation
const MAX_PLAYERS_PACKET = 16;
const HEADER_BYTES = 14; // magic(2) + ver(1) + flags(1) + tick(4) + baseTick(4) + count(1) + pad(1)
const ENTRY_BYTES = 18;  // slot(1) + flags(1) + x,y,z(6) + vx,vy,vz(6) + yaw(2) + pitch(2)
const scratchBuffer = new ArrayBuffer(HEADER_BYTES + MAX_PLAYERS_PACKET * ENTRY_BYTES);
const scratchView = new DataView(scratchBuffer);

/**
 * Encodes player transforms into a compact binary delta packet.
 * - Uses 16-bit quantized positions/velocities/angles (18 bytes/player).
 * - Interest management: players >80u from observer sent every 5th tick (20% rate).
 * - Delta compression: players unchanged since `prevPlayers` are omitted.
 */
export function encodeBinarySnapshotDelta(
  snapshot: GameSnapshot,
  observerPos: { x: number; z: number } | null,
  prevBySlot: Map<number, BinaryPlayerPose> | null,
  baseTick = 0,
): EncodedSnapshotPacket {
  const players = Object.values(snapshot.players);
  let count = 0;
  let skippedFarSlots = 0;

  for (let i = 0; i < players.length && count < MAX_PLAYERS_PACKET; i++) {
    const p = players[i];
    // Interest management: far players (>80u) updated at 20% rate
    if (observerPos) {
      const dx = p.x - observerPos.x;
      const dz = p.z - observerPos.z;
      if (dx * dx + dz * dz > INTEREST_FULL_RADIUS * INTEREST_FULL_RADIUS) {
        if (snapshot.tick % INTEREST_FAR_EVERY_N_TICKS !== p.slotIndex % INTEREST_FAR_EVERY_N_TICKS) {
          skippedFarSlots += 1;
          continue;
        }
      }
    }

    const qx = quantizeInt16(p.x, POS_SCALE);
    const qy = quantizeInt16(p.y, POS_SCALE);
    const qz = quantizeInt16(p.z, POS_SCALE);
    const qvx = quantizeInt16(p.vx, VEL_SCALE);
    const qvy = quantizeInt16(p.vy, VEL_SCALE);
    const qvz = quantizeInt16(p.vz, VEL_SCALE);
    const qyaw = quantizeInt16(wrapAngleRad(p.yaw), ANGLE_SCALE);
    const qpitch = quantizeInt16(wrapAngleRad(p.pitch), ANGLE_SCALE);
    const flags = packPlayerFlags(p);

    // Delta skip when quantized state matches last acknowledged baseline
    if (prevBySlot) {
      const prev = prevBySlot.get(p.slotIndex);
      if (
        prev &&
        prev.flags === flags &&
        quantizeInt16(prev.x, POS_SCALE) === qx &&
        quantizeInt16(prev.y, POS_SCALE) === qy &&
        quantizeInt16(prev.z, POS_SCALE) === qz &&
        quantizeInt16(prev.yaw, ANGLE_SCALE) === qyaw &&
        quantizeInt16(prev.pitch, ANGLE_SCALE) === qpitch &&
        quantizeInt16(prev.vx, VEL_SCALE) === qvx &&
        quantizeInt16(prev.vy, VEL_SCALE) === qvy &&
        quantizeInt16(prev.vz, VEL_SCALE) === qvz
      ) {
        continue;
      }
    }

    const off = HEADER_BYTES + count * ENTRY_BYTES;
    scratchView.setUint8(off + 0, p.slotIndex & 0xff);
    scratchView.setUint8(off + 1, flags);
    scratchView.setInt16(off + 2, qx, true);
    scratchView.setInt16(off + 4, qy, true);
    scratchView.setInt16(off + 6, qz, true);
    scratchView.setInt16(off + 8, qvx, true);
    scratchView.setInt16(off + 10, qvy, true);
    scratchView.setInt16(off + 12, qvz, true);
    scratchView.setInt16(off + 14, qyaw, true);
    scratchView.setInt16(off + 16, qpitch, true);
    count += 1;
  }

  scratchView.setUint16(0, NET_CODEC_MAGIC, true);
  scratchView.setUint8(2, NET_CODEC_VERSION);
  scratchView.setUint8(3, baseTick > 0 ? 1 : 0); // 1 = delta, 0 = full
  scratchView.setUint32(4, snapshot.tick >>> 0, true);
  scratchView.setUint32(8, baseTick >>> 0, true);
  scratchView.setUint8(12, count);
  scratchView.setUint8(13, 0);

  const byteLen = HEADER_BYTES + count * ENTRY_BYTES;
  return {
    tick: snapshot.tick,
    baseTick,
    bytes: scratchBuffer.slice(0, byteLen),
    includedSlots: count,
    skippedFarSlots,
  };
}

export interface DecodedSnapshotPacket {
  tick: number;
  baseTick: number;
  isDelta: boolean;
  players: BinaryPlayerPose[];
}

export function decodeBinarySnapshotDelta(buf: ArrayBuffer): DecodedSnapshotPacket | null {
  if (buf.byteLength < HEADER_BYTES) return null;
  const view = new DataView(buf);
  const magic = view.getUint16(0, true);
  const ver = view.getUint8(2);
  if (magic !== NET_CODEC_MAGIC || ver !== NET_CODEC_VERSION) return null;
  const isDelta = view.getUint8(3) === 1;
  const tick = view.getUint32(4, true);
  const baseTick = view.getUint32(8, true);
  const count = view.getUint8(12);
  if (buf.byteLength < HEADER_BYTES + count * ENTRY_BYTES) return null;

  const players: BinaryPlayerPose[] = [];
  for (let i = 0; i < count; i++) {
    const off = HEADER_BYTES + i * ENTRY_BYTES;
    players.push({
      slotIndex: view.getUint8(off + 0),
      flags: view.getUint8(off + 1),
      x: dequantizeInt16(view.getInt16(off + 2, true), POS_SCALE),
      y: dequantizeInt16(view.getInt16(off + 4, true), POS_SCALE),
      z: dequantizeInt16(view.getInt16(off + 6, true), POS_SCALE),
      vx: dequantizeInt16(view.getInt16(off + 8, true), VEL_SCALE),
      vy: dequantizeInt16(view.getInt16(off + 10, true), VEL_SCALE),
      vz: dequantizeInt16(view.getInt16(off + 12, true), VEL_SCALE),
      yaw: dequantizeInt16(view.getInt16(off + 14, true), ANGLE_SCALE),
      pitch: dequantizeInt16(view.getInt16(off + 16, true), ANGLE_SCALE),
    });
  }
  return { tick, baseTick, isDelta, players };
}

export function estimateSerializedBytes(value: unknown): number {
  if (value instanceof ArrayBuffer) return value.byteLength;
  if (ArrayBuffer.isView(value)) return value.byteLength;
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}
