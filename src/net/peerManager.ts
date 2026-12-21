import Peer, { DataConnection } from 'peerjs';
import {
  ComicEffectEvent,
  GameSnapshot,
  InputSample,
  LobbyPlayer,
  MatchResultSummary,
  NetMessage,
  PlayerProfile,
  RoomSettings,
} from '../types/game';
import { MatchHostSimulation } from '../game/matchHost';
import { DEFAULT_ROOM_SETTINGS, formatPlayerName, normalizeSkinId } from '../game/constants';
import { sharedPerfProfiler } from '../game/perfProfiler';
import {
  BinaryPlayerPose,
  applyBinarySnapshotDelta,
  decodeBinaryAck,
  decodeBinaryInput,
  decodeBinarySnapshotDelta,
  encodeBinaryAck,
  encodeBinaryInput,
  encodeBinarySnapshotDelta,
  estimateSerializedBytes,
  packPlayerFlags,
} from './binaryCodec';

const MAX_SIM_CATCHUP_STEPS = 4;
const CLIENT_INPUT_INTERVAL_MS = 1000 / 30; // 30 Hz client input send rate

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return code;
}

function toPeerId(code: string): string {
  return `safesnatchers-${code.toUpperCase().trim()}`;
}

export interface NetCallbacks {
  onLobbyUpdate: (players: LobbyPlayer[], settings: RoomSettings, myId: string, roomCode: string) => void;
  onMatchStart: (snapshot: GameSnapshot, myId: string) => void;
  onSnapshot: (snapshot: GameSnapshot) => void;
  onFx: (fx: ComicEffectEvent) => void;
  onMatchEnd: (summary: MatchResultSummary) => void;
  onError: (msg: string) => void;
  onHostDisconnected: () => void;
  onTriggerLockpick?: (safeOwnerId: string, mode: 'lockpick' | 'security_override') => void;
}

export class PeerMultiplayerManager {
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private hostUnreliableConn: DataConnection | null = null;
  private clientConns = new Map<string, DataConnection>();
  private clientUnreliableConns = new Map<string, DataConnection>();
  private lobbyPlayers: LobbyPlayer[] = [];
  private settings: RoomSettings = { ...DEFAULT_ROOM_SETTINGS };
  private isHost = false;
  private roomCode = '';
  private myId = 'local';
  private matchStarted = false;
  private hostSim: MatchHostSimulation | null = null;
  private simInterval: number | null = null;
  private broadcastAccum = 0;
  private callbacks: NetCallbacks;
  private clockOffsetMs = 0; // hostNowMs - clientNowMs
  private incomingHostQueue: Array<{ conn: DataConnection; msg: NetMessage }> = [];
  private lastInputSentAtMs = 0;
  private lastClientSnapshot: GameSnapshot | null = null;
  private lastAckPosesByClient = new Map<string, Map<number, BinaryPlayerPose>>();
  private lastAckTickByClient = new Map<string, number>();
  private pendingPosesByClientTick = new Map<string, Map<number, Map<number, BinaryPlayerPose>>>();

  constructor(callbacks: NetCallbacks) {
    this.callbacks = callbacks;
  }

  public getClockOffsetMs(): number {
    return this.clockOffsetMs;
  }

  public getIsHost(): boolean {
    return this.isHost;
  }

  public getMyId(): string {
    return this.myId;
  }

  public getRoomCode(): string {
    return this.roomCode;
  }

  public getHostSim(): MatchHostSimulation | null {
    return this.hostSim;
  }

  public areAllPlayersReady(): boolean {
    if (this.lobbyPlayers.length <= 1) return true;
    return this.lobbyPlayers.every((p) => p.isHost || p.isBot || p.isReady);
  }

  public createHostRoom(profile: PlayerProfile, settings: RoomSettings): Promise<string> {
    this.cleanup();
    this.isHost = true;
    this.settings = { ...settings };
    this.roomCode = generateRoomCode();
    this.myId = 'host';
    this.matchStarted = false;
    this.lobbyPlayers = [
      {
        id: this.myId,
        name: formatPlayerName(profile.name, 0),
        skinId: normalizeSkinId(profile.skinId),
        trophyId: profile.trophyId,
        isHost: true,
        isBot: false,
        slotIndex: 0,
        isReady: true,
      },
    ];
    this.callbacks.onLobbyUpdate([...this.lobbyPlayers], this.settings, this.myId, this.roomCode);

    return new Promise((resolve) => {
      try {
        const peer = new Peer(toPeerId(this.roomCode));
        this.peer = peer;

        peer.on('open', () => {
          resolve(this.roomCode);
        });

        peer.on('error', () => {
          resolve(this.roomCode);
        });

        peer.on('connection', (conn) => {
          const isUnreliable = conn.label === 'unreliable-transforms';
          if (isUnreliable) {
            this.clientUnreliableConns.set(conn.peer, conn);
          }
          conn.on('data', (raw) => {
            sharedPerfProfiler.recordNetRx(estimateSerializedBytes(raw));
            if (raw instanceof ArrayBuffer) {
              const ackTick = decodeBinaryAck(raw);
              if (ackTick !== null) {
                const prevAck = this.lastAckTickByClient.get(conn.peer) ?? 0;
                if (ackTick > prevAck) {
                  this.lastAckTickByClient.set(conn.peer, ackTick);
                  const tickHistory = this.pendingPosesByClientTick.get(conn.peer);
                  const ackedMap = tickHistory?.get(ackTick);
                  if (ackedMap) {
                    this.lastAckPosesByClient.set(conn.peer, ackedMap);
                    if (tickHistory) {
                      for (const k of tickHistory.keys()) {
                        if (k <= ackTick) tickHistory.delete(k);
                      }
                    }
                  }
                }
                return;
              }
              const binInput = decodeBinaryInput(raw);
              if (binInput) {
                this.incomingHostQueue.push({
                  conn,
                  msg: { type: 'CLIENT_INPUT', input: binInput },
                });
              }
              return;
            }
            const msg = raw as NetMessage;
            // Queue simulation/action messages so heavy work never runs inside the data callback
            if (
              msg.type === 'CLIENT_INPUT' ||
              msg.type === 'ACTION_PUNCH_OR_GRAB' ||
              msg.type === 'ACTION_USE_ITEM' ||
              msg.type === 'ACTION_DISCARD_ITEM' ||
              msg.type === 'ACTION_ULTIMATE' ||
              msg.type === 'ACTION_ABILITY' ||
              msg.type === 'LOCKPICK_STATE' ||
              msg.type === 'LOCKPICK_RESULT'
            ) {
              this.incomingHostQueue.push({ conn, msg });
            } else {
              this.handleHostIncoming(conn, msg);
            }
          });
          conn.on('close', () => {
            if (isUnreliable) {
              this.clientUnreliableConns.delete(conn.peer);
              return;
            }
            this.handleClientClosed(conn.peer);
          });
        });
      } catch {
        resolve(this.roomCode);
      }
    });
  }

  public updateHostSettings(settings: RoomSettings): void {
    if (!this.isHost) return;
    this.settings = { ...settings };
    this.broadcastLobbyState();
  }

  public setReady(isReady: boolean): void {
    if (this.isHost) {
      // Host is always ready
      return;
    }
    const me = this.lobbyPlayers.find((p) => p.id === this.myId);
    if (me) {
      me.isReady = isReady;
    }
    if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'CLIENT_READY', isReady } satisfies NetMessage);
    }
  }

  public updateMyProfile(profile: PlayerProfile): void {
    if (this.isHost) {
      const me = this.lobbyPlayers.find((p) => p.id === this.myId);
      if (me) {
        me.name = formatPlayerName(profile.name, me.slotIndex);
        me.skinId = normalizeSkinId(profile.skinId);
        me.trophyId = profile.trophyId;
      }
      this.broadcastLobbyState();
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({
        type: 'PROFILE_UPDATE',
        profile: { ...profile, skinId: normalizeSkinId(profile.skinId) },
      } satisfies NetMessage);
    }
  }

  public joinRoom(code: string, profile: PlayerProfile): Promise<void> {
    this.cleanup();
    const cleaned = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4) {
      return Promise.reject(new Error('Please enter a valid 6-character room code.'));
    }

    this.isHost = false;
    this.roomCode = cleaned;
    this.matchStarted = false;

    return new Promise((resolve, reject) => {
      let settled = false;
      const failTimeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.cleanup();
          reject(new Error(`Room "${cleaned}" not found or host is unreachable.`));
        }
      }, 7500);

      try {
        const peer = new Peer();
        this.peer = peer;

        peer.on('error', (err) => {
          if (!settled) {
            settled = true;
            window.clearTimeout(failTimeout);
            this.cleanup();
            reject(new Error(err?.message || `Could not connect to room "${cleaned}".`));
          }
        });

        peer.on('open', (id) => {
          this.myId = id;
          const conn = peer.connect(toPeerId(cleaned), { reliable: true });
          this.hostConn = conn;
          // Secondary unreliable binary channel for high-frequency transforms & inputs
          const uConn = peer.connect(toPeerId(cleaned), {
            label: 'unreliable-transforms',
            reliable: false,
            serialization: 'binary',
          });
          this.hostUnreliableConn = uConn;

          const handleClientBinary = (raw: ArrayBuffer) => {
            const decoded = decodeBinarySnapshotDelta(raw);
            if (!decoded || !this.lastClientSnapshot) return;
            const changed = applyBinarySnapshotDelta(this.lastClientSnapshot, decoded);
            if (changed) {
              const ackBytes = encodeBinaryAck(decoded.tick);
              const ackTarget = uConn.open ? uConn : conn;
              if (ackTarget.open) {
                sharedPerfProfiler.recordNetTx(ackBytes.byteLength);
                ackTarget.send(ackBytes);
              }
              this.callbacks.onSnapshot(this.lastClientSnapshot);
            }
          };

          uConn.on('data', (raw) => {
            sharedPerfProfiler.recordNetRx(estimateSerializedBytes(raw));
            if (raw instanceof ArrayBuffer) {
              handleClientBinary(raw);
            }
          });

          conn.on('open', () => {
            conn.send({ type: 'HELLO', profile } satisfies NetMessage);
          });

          conn.on('data', (raw) => {
            sharedPerfProfiler.recordNetRx(estimateSerializedBytes(raw));
            if (raw instanceof ArrayBuffer) {
              handleClientBinary(raw);
              return;
            }
            const msg = raw as NetMessage;
            if (msg.type === 'JOIN_REJECTED') {
              if (!settled) {
                settled = true;
                window.clearTimeout(failTimeout);
                this.cleanup();
                reject(new Error(msg.reason));
              }
              return;
            }
            if (msg.type === 'LOBBY_STATE') {
              if (!settled) {
                settled = true;
                window.clearTimeout(failTimeout);
                resolve();
              }
              this.myId = msg.yourId;
              this.lobbyPlayers = msg.players;
              this.settings = msg.settings;
              this.callbacks.onLobbyUpdate(msg.players, msg.settings, msg.yourId, this.roomCode);
              return;
            }
            this.handleClientIncoming(msg);
          });

          conn.on('close', () => {
            if (!settled) {
              settled = true;
              window.clearTimeout(failTimeout);
              reject(new Error('Connection closed by host.'));
            } else {
              this.callbacks.onHostDisconnected();
            }
            this.cleanup();
          });
        });
      } catch (err) {
        settled = true;
        window.clearTimeout(failTimeout);
        reject(err instanceof Error ? err : new Error('Failed to initialize WebRTC client.'));
      }
    });
  }

  public startHostMatch(
    onLocalTriggerLockpick?: (safeOwnerId: string, mode?: 'lockpick' | 'security_override') => void,
  ): void {
    if (!this.isHost) return;
    this.matchStarted = true;
    this.hostSim = new MatchHostSimulation(this.lobbyPlayers, this.settings, {
      onFx: (fx) => {
        this.callbacks.onFx(fx);
        this.broadcastToClients({ type: 'COMIC_FX', fx });
      },
      onMatchEnd: (summary) => {
        this.stopSimLoop();
        this.broadcastToClients({ type: 'MATCH_END', summary });
        this.callbacks.onMatchEnd(summary);
      },
      onLocalTriggerLockpick: (safeOwnerId, mode = 'lockpick') => {
        onLocalTriggerLockpick?.(safeOwnerId, mode);
        this.callbacks.onTriggerLockpick?.(safeOwnerId, mode);
      },
      onClientTriggerLockpick: (playerId, safeOwnerId, mode) => {
        const conn = this.clientConns.get(playerId);
        if (conn && conn.open) {
          conn.send({ type: 'TRIGGER_LOCKPICK', safeOwnerId, mode } satisfies NetMessage);
        }
      },
    });

    const initial = this.hostSim.snapshot;
    this.broadcastToClients({ type: 'START_MATCH', snapshot: initial });
    this.callbacks.onMatchStart(initial, this.myId);
    this.startSimLoop();
  }

  public rematch(
    onLocalTriggerLockpick?: (safeOwnerId: string, mode?: 'lockpick' | 'security_override') => void,
  ): void {
    if (!this.isHost) return;
    this.stopSimLoop();
    this.startHostMatch(onLocalTriggerLockpick);
  }

  public startSoloQuickMatch(
    profile: PlayerProfile,
    settings: RoomSettings,
    onLocalTriggerLockpick?: (safeOwnerId: string, mode?: 'lockpick' | 'security_override') => void,
  ): void {
    this.cleanup();
    this.isHost = true;
    this.roomCode = 'SOLO';
    this.myId = 'host';
    this.settings = { ...settings, fillWithBots: true };
    this.lobbyPlayers = [
      {
        id: 'host',
        name: formatPlayerName(profile.name, 0),
        skinId: normalizeSkinId(profile.skinId),
        trophyId: profile.trophyId,
        isHost: true,
        isBot: false,
        slotIndex: 0,
        isReady: true,
      },
    ];
    this.startHostMatch(onLocalTriggerLockpick);
  }

  public startTrainingSession(
    profile: PlayerProfile,
    settings: RoomSettings,
    onLocalTriggerLockpick?: (safeOwnerId: string, mode?: 'lockpick' | 'security_override') => void,
  ): void {
    this.cleanup();
    this.isHost = true;
    this.roomCode = 'TRAIN';
    this.myId = 'host';
    this.settings = {
      ...settings,
      fillWithBots: true,
      trainingMode: true,
      botBehavior: settings.botBehavior ?? 'stand',
      trainingInfiniteCharge: settings.trainingInfiniteCharge ?? true,
    };
    this.lobbyPlayers = [
      {
        id: 'host',
        name: formatPlayerName(profile.name, 0),
        skinId: normalizeSkinId(profile.skinId),
        trophyId: profile.trophyId,
        isHost: true,
        isBot: false,
        slotIndex: 0,
        isReady: true,
      },
    ];
    this.startHostMatch(onLocalTriggerLockpick);
  }

  public setTrainingBotBehavior(behavior: import('../types/game').BotBehaviorMode): void {
    if (!this.isHost || !this.hostSim) return;
    this.hostSim.setTrainingBotBehavior(behavior);
    this.callbacks.onSnapshot({ ...this.hostSim.snapshot });
  }

  public setTrainingBotCount(count: number): void {
    if (!this.isHost || !this.hostSim) return;
    this.hostSim.setTrainingBotCount(count);
    this.callbacks.onSnapshot({ ...this.hostSim.snapshot });
  }

  public respawnTrainingBots(): void {
    if (!this.isHost || !this.hostSim) return;
    this.hostSim.respawnTrainingBots();
    this.callbacks.onSnapshot({ ...this.hostSim.snapshot });
  }

  public grantTrainingItem(itemId: import('../types/game').ItemId): void {
    if (!this.isHost || !this.hostSim) return;
    this.hostSim.grantTrainingItem(this.myId, itemId);
    this.callbacks.onSnapshot({ ...this.hostSim.snapshot });
  }

  public setTrainingCharacter(skinId: import('../types/game').SkinId): void {
    if (!this.isHost || !this.hostSim) return;
    this.hostSim.setTrainingCharacter(this.myId, skinId);
    this.callbacks.onSnapshot({ ...this.hostSim.snapshot });
  }

  public setTrainingInfiniteCharge(enabled: boolean): void {
    if (!this.isHost || !this.hostSim) return;
    this.hostSim.setTrainingInfiniteCharge(this.myId, enabled);
    this.callbacks.onSnapshot({ ...this.hostSim.snapshot });
  }

  public readyTrainingUltimateAndResetCooldowns(): void {
    if (!this.isHost || !this.hostSim) return;
    this.hostSim.readyTrainingUltimateAndResetCooldowns(this.myId);
    this.callbacks.onSnapshot({ ...this.hostSim.snapshot });
  }

  public sendInput(input: InputSample): void {
    if (this.isHost && this.hostSim) {
      this.hostSim.setClientInput(this.myId, input);
    } else if (this.hostConn && this.hostConn.open) {
      const now = performance.now();
      if (!input.jumpPressed && !input.slidePressed && now - this.lastInputSentAtMs < CLIENT_INPUT_INTERVAL_MS) {
        return;
      }
      this.lastInputSentAtMs = now;
      const bytes = encodeBinaryInput(input);
      const target = this.hostUnreliableConn && this.hostUnreliableConn.open
        ? this.hostUnreliableConn
        : this.hostConn;
      sharedPerfProfiler.recordNetTx(bytes.byteLength);
      target.send(bytes);
    }
  }

  public sendPunchOrGrab(yaw: number, pitch: number, autoAim: boolean): void {
    if (this.isHost && this.hostSim) {
      this.hostSim.handlePunchOrGrab(this.myId, yaw, pitch, autoAim);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({
        type: 'ACTION_PUNCH_OR_GRAB',
        yaw,
        pitch,
        autoAim,
      } satisfies NetMessage);
    }
  }

  public sendUseItem(
    yaw: number,
    pitch: number,
    autoAim: boolean,
  ): { triggeredLockpickSafeId?: string } {
    if (this.isHost && this.hostSim) {
      return this.hostSim.handleUseItem(this.myId, yaw, pitch, autoAim);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({
        type: 'ACTION_USE_ITEM',
        yaw,
        pitch,
        autoAim,
      } satisfies NetMessage);
    }
    return {};
  }

  public sendDiscardItem(): void {
    if (this.isHost && this.hostSim) {
      this.hostSim.handleDiscardItem(this.myId);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'ACTION_DISCARD_ITEM' } satisfies NetMessage);
    }
  }

  public sendActivateUltimate(): void {
    if (this.isHost && this.hostSim) {
      this.hostSim.handleActivateUltimate(this.myId);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'ACTION_ULTIMATE' } satisfies NetMessage);
    }
  }

  public sendActivateAbility(yaw: number, pitch: number, autoAim: boolean): boolean {
    if (this.isHost && this.hostSim) {
      return this.hostSim.handleActivateAbility(this.myId, yaw, pitch, autoAim);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({
        type: 'ACTION_ABILITY',
        yaw,
        pitch,
        autoAim,
      } satisfies NetMessage);
      return true;
    }
    return false;
  }

  public sendLockpickActive(active: boolean): void {
    if (this.isHost && this.hostSim) {
      this.hostSim.handleLockpickState(this.myId, active);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'LOCKPICK_STATE', active } satisfies NetMessage);
    }
  }

  public sendLockpickResult(safeOwnerId: string, success: boolean): void {
    if (this.isHost && this.hostSim) {
      this.hostSim.handleLockpickResult(this.myId, safeOwnerId, success);
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({
        type: 'LOCKPICK_RESULT',
        safeOwnerId,
        success,
      } satisfies NetMessage);
    }
  }

  private handleHostIncoming(conn: DataConnection, msg: NetMessage): void {
    const cid = conn.peer;
    if (msg.type === 'HELLO') {
      if (this.matchStarted) {
        conn.send({ type: 'JOIN_REJECTED', reason: 'Match already in progress.' } satisfies NetMessage);
        return;
      }
      if (this.lobbyPlayers.length >= this.settings.maxPlayers) {
        conn.send({ type: 'JOIN_REJECTED', reason: 'Room is full.' } satisfies NetMessage);
        return;
      }
      this.clientConns.set(cid, conn);
      const slotIdx = this.lobbyPlayers.length;
      this.lobbyPlayers.push({
        id: cid,
        name: formatPlayerName(msg.profile.name, slotIdx),
        skinId: normalizeSkinId(msg.profile.skinId),
        trophyId: msg.profile.trophyId,
        isHost: false,
        isBot: false,
        slotIndex: slotIdx,
        isReady: false,
      });
      this.broadcastLobbyState();
      return;
    }

    if (msg.type === 'CLIENT_READY') {
      const lp = this.lobbyPlayers.find((p) => p.id === cid);
      if (lp) {
        lp.isReady = msg.isReady;
        this.broadcastLobbyState();
      }
      return;
    }

    if (msg.type === 'PROFILE_UPDATE') {
      const lp = this.lobbyPlayers.find((p) => p.id === cid);
      if (lp) {
        lp.name = formatPlayerName(msg.profile.name, lp.slotIndex);
        lp.skinId = normalizeSkinId(msg.profile.skinId);
        lp.trophyId = msg.profile.trophyId;
        this.broadcastLobbyState();
      }
      return;
    }

    if (!this.hostSim) return;

    if (msg.type === 'CLIENT_INPUT') {
      this.hostSim.setClientInput(cid, msg.input);
    } else if (msg.type === 'ACTION_PUNCH_OR_GRAB') {
      this.hostSim.handlePunchOrGrab(cid, msg.yaw, msg.pitch, msg.autoAim);
    } else if (msg.type === 'ACTION_USE_ITEM') {
      this.hostSim.handleUseItem(cid, msg.yaw, msg.pitch, msg.autoAim);
    } else if (msg.type === 'ACTION_DISCARD_ITEM') {
      this.hostSim.handleDiscardItem(cid);
    } else if (msg.type === 'ACTION_ULTIMATE') {
      this.hostSim.handleActivateUltimate(cid);
    } else if (msg.type === 'ACTION_ABILITY') {
      this.hostSim.handleActivateAbility(cid, msg.yaw, msg.pitch, msg.autoAim);
    } else if (msg.type === 'LOCKPICK_STATE') {
      this.hostSim.handleLockpickState(cid, msg.active);
    } else if (msg.type === 'LOCKPICK_RESULT') {
      this.hostSim.handleLockpickResult(cid, msg.safeOwnerId, msg.success);
    }
  }

  private handleClientIncoming(msg: NetMessage): void {
    if (msg.type === 'START_MATCH') {
      this.matchStarted = true;
      this.lastClientSnapshot = msg.snapshot;
      if (typeof msg.snapshot.hostNowMs === 'number') {
        this.clockOffsetMs = msg.snapshot.hostNowMs - Date.now();
      }
      this.callbacks.onMatchStart(msg.snapshot, this.myId);
    } else if (msg.type === 'STATE_SNAPSHOT') {
      this.lastClientSnapshot = msg.snapshot;
      if (typeof msg.snapshot.hostNowMs === 'number') {
        const sample = msg.snapshot.hostNowMs - Date.now();
        this.clockOffsetMs = this.clockOffsetMs === 0 ? sample : this.clockOffsetMs * 0.8 + sample * 0.2;
      }
      this.callbacks.onSnapshot(msg.snapshot);
    } else if (msg.type === 'COMIC_FX') {
      this.callbacks.onFx(msg.fx);
    } else if (msg.type === 'MATCH_END') {
      this.callbacks.onMatchEnd(msg.summary);
    } else if (msg.type === 'TRIGGER_LOCKPICK') {
      this.callbacks.onTriggerLockpick?.(msg.safeOwnerId, msg.mode);
    } else if (msg.type === 'HOST_DISCONNECTED') {
      this.callbacks.onHostDisconnected();
    }
  }

  private handleClientClosed(peerId: string): void {
    this.clientConns.delete(peerId);
    this.clientUnreliableConns.delete(peerId);
    this.lastAckPosesByClient.delete(peerId);
    this.lastAckTickByClient.delete(peerId);
    this.pendingPosesByClientTick.delete(peerId);
    this.lobbyPlayers = this.lobbyPlayers.filter((p) => p.id !== peerId);
    if (this.hostSim) {
      this.hostSim.handleClientDisconnect(peerId);
    } else {
      this.broadcastLobbyState();
    }
  }

  private broadcastLobbyState(): void {
    this.callbacks.onLobbyUpdate([...this.lobbyPlayers], this.settings, this.myId, this.roomCode);
    for (const [cid, conn] of this.clientConns.entries()) {
      if (conn.open) {
        conn.send({
          type: 'LOBBY_STATE',
          players: this.lobbyPlayers,
          settings: this.settings,
          yourId: cid,
        } satisfies NetMessage);
      }
    }
  }

  private broadcastToClients(msg: NetMessage): void {
    const bytes = estimateSerializedBytes(msg);
    for (const conn of this.clientConns.values()) {
      if (conn.open) {
        sharedPerfProfiler.recordNetTx(bytes);
        conn.send(msg);
      }
    }
  }

  private flushIncomingHostQueue(): void {
    if (this.incomingHostQueue.length === 0) return;
    const count = this.incomingHostQueue.length;
    for (let i = 0; i < count; i++) {
      const item = this.incomingHostQueue[i];
      this.handleHostIncoming(item.conn, item.msg);
    }
    this.incomingHostQueue.length = 0;
  }

  private startSimLoop(): void {
    this.stopSimLoop();
    const FIXED_DT = 1 / 60;
    let lastTime = performance.now();
    let accum = 0;
    this.broadcastAccum = 0;

    this.simInterval = window.setInterval(() => {
      if (!this.hostSim) return;
      const now = performance.now();
      const frameDt = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;
      accum += frameDt;

      // Flush queued data-channel messages inside simulation step
      this.flushIncomingHostQueue();

      let steps = 0;
      const simStart = performance.now();
      while (accum >= FIXED_DT && steps < MAX_SIM_CATCHUP_STEPS) {
        this.hostSim.step(FIXED_DT);
        accum -= FIXED_DT;
        this.broadcastAccum += FIXED_DT;
        steps += 1;
      }
      if (steps >= MAX_SIM_CATCHUP_STEPS) {
        // Spiral-of-death guard: drop excess accumulator
        accum = 0;
      }
      if (steps > 0) {
        sharedPerfProfiler.addSectionMs('sim', performance.now() - simStart);
        this.callbacks.onSnapshot(this.hostSim.snapshot);
      }

      if (this.broadcastAccum >= 0.05) {
        this.broadcastAccum = 0;
        const snap = this.hostSim.snapshot;
        // Broadcast compact binary delta snapshot over unreliable channel against last ACKed tick
        if (this.clientConns.size > 0) {
          const playersRecord = snap.players;
          const playerIds = Object.keys(playersRecord);
          for (const [cid, conn] of this.clientConns.entries()) {
            const uConn = this.clientUnreliableConns.get(cid);
            const targetConn = uConn && uConn.open ? uConn : conn;
            if (!targetConn.open) continue;
            const obs = playersRecord[cid];
            const prevMap = this.lastAckPosesByClient.get(cid) ?? null;
            const baseTick = this.lastAckTickByClient.get(cid) ?? 0;
            const pkt = encodeBinarySnapshotDelta(snap, obs ?? null, prevMap, baseTick);
            sharedPerfProfiler.recordNetTx(pkt.bytes.byteLength);
            targetConn.send(pkt.bytes);

            // Store compact baseline snapshot for ACK-verified delta compression (ring capped at 32)
            let history = this.pendingPosesByClientTick.get(cid);
            if (!history) {
              history = new Map<number, Map<number, BinaryPlayerPose>>();
              this.pendingPosesByClientTick.set(cid, history);
            }
            const tickMap = new Map<number, BinaryPlayerPose>();
            for (let i = 0; i < playerIds.length; i++) {
              const p = playersRecord[playerIds[i]];
              tickMap.set(p.slotIndex, {
                slotIndex: p.slotIndex,
                x: p.x, y: p.y, z: p.z,
                vx: p.vx, vy: p.vy, vz: p.vz,
                yaw: p.yaw, pitch: p.pitch,
                flags: packPlayerFlags(p),
              });
            }
            history.set(snap.tick, tickMap);
            if (history.size > 32) {
              const oldestKey = history.keys().next().value;
              if (oldestKey !== undefined) history.delete(oldestKey);
            }
          }
        }
      }
    }, 1000 / 60);
  }

  private stopSimLoop(): void {
    if (this.simInterval !== null) {
      window.clearInterval(this.simInterval);
      this.simInterval = null;
    }
  }

  public cleanup(): void {
    this.stopSimLoop();
    if (this.isHost) {
      this.broadcastToClients({ type: 'HOST_DISCONNECTED' });
    }
    this.clientConns.forEach((c) => c.close());
    this.clientConns.clear();
    this.clientUnreliableConns.forEach((c) => c.close());
    this.clientUnreliableConns.clear();
    this.lastAckPosesByClient.clear();
    this.lastAckTickByClient.clear();
    this.pendingPosesByClientTick.clear();
    this.lastClientSnapshot = null;
    if (this.hostUnreliableConn) {
      this.hostUnreliableConn.close();
      this.hostUnreliableConn = null;
    }
    if (this.hostConn) {
      this.hostConn.close();
      this.hostConn = null;
    }
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
    this.hostSim = null;
    this.matchStarted = false;
  }
}
