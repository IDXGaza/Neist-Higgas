import { ABILITY_CONFIG, OBJECTIVE_CONFIG, SKINS, STORAGE_KEYS } from './constants';
import { AbilityId, SkinId } from '../types/game';

export interface CharacterTelemetryRecord {
  completions: number;
  totalDurationMs: number;
  avgSec: number;
  minSec: number;
  maxSec: number;
  lastRecordedAt: number;
}

export interface AbilityTelemetryRecord {
  uses: number;
  hits: number;
  lootOutcomes: number;
}

export const TELEMETRY_STORAGE_KEY = STORAGE_KEYS.objectiveTelemetry;

export class ObjectiveTelemetryManager {
  private data: Record<string, CharacterTelemetryRecord> = {};
  private abilityData: Record<string, AbilityTelemetryRecord> = {};
  private decoyData: { uses: number; playerHits: number; safeHits: number; shieldPops: number; wallPoofs: number } = {
    uses: 0,
    playerHits: 0,
    safeHits: 0,
    shieldPops: 0,
    wallPoofs: 0,
  };
  private cycleStartByPlayer: Record<string, number> = {};

  constructor() {
    this.load();
  }

  private load(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(TELEMETRY_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && ('objectives' in parsed || 'abilities' in parsed || 'decoy' in parsed)) {
            this.data = parsed.objectives ?? {};
            this.abilityData = parsed.abilities ?? {};
            if (parsed.decoy && typeof parsed.decoy === 'object') {
              this.decoyData = {
                uses: Number(parsed.decoy.uses) || 0,
                playerHits: Number(parsed.decoy.playerHits) || 0,
                safeHits: Number(parsed.decoy.safeHits) || 0,
                shieldPops: Number(parsed.decoy.shieldPops) || 0,
                wallPoofs: Number(parsed.decoy.wallPoofs) || 0,
              };
            }
          } else {
            this.data = parsed ?? {};
          }
        }
      }
    } catch {
      this.data = {};
      this.abilityData = {};
    }
  }

  private save(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(
          TELEMETRY_STORAGE_KEY,
          JSON.stringify({ objectives: this.data, abilities: this.abilityData, decoy: this.decoyData }),
        );
      }
    } catch {
      // storage unavailable
    }
  }

  public startMatch(playerIds: string[]): void {
    const now = Date.now();
    this.cycleStartByPlayer = {};
    for (const pid of playerIds) {
      this.cycleStartByPlayer[pid] = now;
    }
  }

  public resetCycle(playerId: string): void {
    this.cycleStartByPlayer[playerId] = Date.now();
  }

  public recordCompletion(playerId: string, skinId: SkinId): void {
    const now = Date.now();
    const startMs = this.cycleStartByPlayer[playerId] ?? now;
    const durationMs = Math.max(500, now - startMs);
    const sec = Number((durationMs / 1000).toFixed(1));

    const prev = this.data[skinId] || {
      completions: 0,
      totalDurationMs: 0,
      avgSec: 0,
      minSec: sec,
      maxSec: sec,
      lastRecordedAt: 0,
    };

    prev.completions += 1;
    prev.totalDurationMs += durationMs;
    prev.avgSec = Number((prev.totalDurationMs / prev.completions / 1000).toFixed(1));
    prev.minSec = Number(Math.min(prev.minSec || sec, sec).toFixed(1));
    prev.maxSec = Number(Math.max(prev.maxSec || sec, sec).toFixed(1));
    prev.lastRecordedAt = now;
    this.data[skinId] = prev;
    this.save();
  }

  public recordAbilityUse(abilityId: AbilityId): void {
    const prev = this.abilityData[abilityId] || { uses: 0, hits: 0, lootOutcomes: 0 };
    prev.uses += 1;
    this.abilityData[abilityId] = prev;
    this.save();
  }

  public recordAbilityOutcome(abilityId: AbilityId, kind: 'hit' | 'loot'): void {
    const prev = this.abilityData[abilityId] || { uses: 0, hits: 0, lootOutcomes: 0 };
    if (kind === 'hit') prev.hits += 1;
    else prev.lootOutcomes += 1;
    this.abilityData[abilityId] = prev;
    this.save();
  }

  public getTelemetry(): Record<string, CharacterTelemetryRecord> {
    return { ...this.data };
  }

  public getAbilityTelemetry(): Record<string, AbilityTelemetryRecord> {
    return { ...this.abilityData };
  }

  public recordDecoyOutcome(kind: 'use' | 'player_hit' | 'safe_hit' | 'shield_pop' | 'wall_poof'): void {
    if (kind === 'use') this.decoyData.uses += 1;
    else if (kind === 'player_hit') this.decoyData.playerHits += 1;
    else if (kind === 'safe_hit') this.decoyData.safeHits += 1;
    else if (kind === 'shield_pop') this.decoyData.shieldPops += 1;
    else this.decoyData.wallPoofs += 1;
    this.save();
  }

  public getDecoyTelemetry(): { uses: number; playerHits: number; safeHits: number; shieldPops: number; wallPoofs: number } {
    return { ...this.decoyData };
  }

  public getReportRows(): Array<{
    skinId: SkinId;
    objectiveName: string;
    tier: 1 | 2 | 3;
    effortUnits: number;
    completions: number;
    avgSec: number;
  }> {
    return SKINS.map((s) => {
      const spec = OBJECTIVE_CONFIG.characters[s.id];
      const rec = this.data[s.id];
      return {
        skinId: s.id,
        objectiveName: spec.name,
        tier: spec.tier,
        effortUnits: spec.effortUnits,
        completions: rec?.completions ?? 0,
        avgSec: rec?.avgSec ?? 0,
      };
    });
  }

  public getAbilityReportRows(): Array<{
    skinId: SkinId;
    abilityId: AbilityId;
    abilityName: string;
    uses: number;
    hits: number;
    lootOutcomes: number;
  }> {
    return SKINS.map((s) => {
      const spec = ABILITY_CONFIG.characters[s.id];
      const rec = this.abilityData[spec.id];
      return {
        skinId: s.id,
        abilityId: spec.id,
        abilityName: spec.name,
        uses: rec?.uses ?? 0,
        hits: rec?.hits ?? 0,
        lootOutcomes: rec?.lootOutcomes ?? 0,
      };
    });
  }

  public clear(): void {
    this.data = {};
    this.abilityData = {};
    this.decoyData = { uses: 0, playerHits: 0, safeHits: 0, shieldPops: 0, wallPoofs: 0 };
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(TELEMETRY_STORAGE_KEY);
    }
  }
}

export const TELEMETRY = new ObjectiveTelemetryManager();
