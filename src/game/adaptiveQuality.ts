/**
 * Pass 16: Adaptive Quality Controller with hysteresis.
 *
 * Monitors p95 frame time over a 3s window and steps quality down in this strict order:
 *   1. renderScale (1.0 -> 0.6 in 0.05 steps)
 *   2. shadowRes (1024 -> 768 -> 512)
 *   3. bloom (true -> false)
 *   4. edge (true -> false)
 *   5. detailLod (1.0 -> 0.7 -> 0.5)
 *   6. propDensity (1.0 -> 0.7 -> 0.45)
 *   7. particleCap (1.0 -> 0.65 -> 0.35)
 *   8. drawDistance (1.0 -> 0.78 -> 0.6)
 *   9. shadowsEnabled (true -> false)
 *
 * Steps back up only after 10 seconds of sustained headroom with hysteresis to prevent flicker.
 */

import { GraphicsPreset } from '../types/game';

export interface AdaptiveQualityState {
  renderScale: number; // 0.6..1.0 (step 0.05)
  shadowRes: 512 | 768 | 1024;
  shadowsEnabled: boolean;
  bloomEnabled: boolean;
  edgeEnabled: boolean;
  detailLodScale: number; // 0.5..1.0
  propDensityScale: number; // 0.45..1.0
  particleCapScale: number; // 0.35..1.0
  drawDistanceScale: number; // 0.6..1.0
  tierIndex: number; // 0 = max for preset, higher = more degraded
}

export interface AdaptiveStepEvent {
  direction: 'down' | 'up';
  knob:
    | 'renderScale'
    | 'shadowRes'
    | 'bloom'
    | 'edge'
    | 'detailLod'
    | 'propDensity'
    | 'particleCap'
    | 'drawDistance'
    | 'shadows';
  fromValue: string | number | boolean;
  toValue: string | number | boolean;
  p95Ms: number;
  message: string;
}

export const ADAPTIVE_RENDER_SCALE_MIN = 0.6;
export const ADAPTIVE_RENDER_SCALE_MAX = 1.0;
export const ADAPTIVE_RENDER_SCALE_STEP = 0.05;
export const ADAPTIVE_DOWN_WINDOW_SEC = 3.0;
export const ADAPTIVE_UP_WINDOW_SEC = 10.0;
export const ADAPTIVE_SLOW_FRAMES_FOR_SCALE = 20;
export const ADAPTIVE_FAST_FRAMES_FOR_SCALE = 120;

export function createInitialQualityState(preset: GraphicsPreset): AdaptiveQualityState {
  if (preset === 'low') {
    return {
      renderScale: 1.0,
      shadowRes: 512,
      shadowsEnabled: false,
      bloomEnabled: false,
      edgeEnabled: true,
      detailLodScale: 0.65,
      propDensityScale: 0.5,
      particleCapScale: 0.55,
      drawDistanceScale: 0.78,
      tierIndex: 0,
    };
  }
  if (preset === 'medium') {
    return {
      renderScale: 1.0,
      shadowRes: 768,
      shadowsEnabled: true,
      bloomEnabled: false,
      edgeEnabled: true,
      detailLodScale: 0.85,
      propDensityScale: 0.78,
      particleCapScale: 0.8,
      drawDistanceScale: 0.9,
      tierIndex: 0,
    };
  }
  return {
    renderScale: 1.0,
    shadowRes: 1024,
    shadowsEnabled: true,
    bloomEnabled: true,
    edgeEnabled: true,
    detailLodScale: 1.0,
    propDensityScale: 1.0,
    particleCapScale: 1.0,
    drawDistanceScale: 1.0,
    tierIndex: 0,
  };
}

export class AdaptiveQualityController {
  private basePreset: GraphicsPreset;
  private baseline: AdaptiveQualityState;
  public state: AdaptiveQualityState;
  public enabled = true;
  private targetFrameMs: number;
  private overBudgetSec = 0;
  private headroomSec = 0;
  private slowScaleFrames = 0;
  private fastScaleFrames = 0;
  private scaleCooldownSec = 0;
  private readonly p95Ring = new Float32Array(240);
  private readonly p95Scratch = new Float32Array(240);
  private p95Head = 0;
  private p95Count = 0;
  public readonly stepLog: string[] = [];

  constructor(preset: GraphicsPreset = 'high', targetFps: 30 | 45 | 60 | 120 | 0 = 60) {
    this.basePreset = preset;
    this.baseline = createInitialQualityState(preset);
    this.state = { ...this.baseline };
    this.targetFrameMs = targetFps > 0 ? 1000 / targetFps : 8.33;
  }

  public setPreset(preset: GraphicsPreset): void {
    this.basePreset = preset;
    this.baseline = createInitialQualityState(preset);
    this.state = { ...this.baseline };
    this.overBudgetSec = 0;
    this.headroomSec = 0;
    this.slowScaleFrames = 0;
    this.fastScaleFrames = 0;
    this.scaleCooldownSec = 1.0;
    this.p95Count = 0;
  }

  public setTargetFps(fpsCap: 30 | 45 | 60 | 120 | 0): void {
    this.targetFrameMs = fpsCap > 0 ? 1000 / fpsCap : 8.33;
  }

  public getBasePreset(): GraphicsPreset {
    return this.basePreset;
  }

  public getCurrentP95Ms(): number {
    const n = this.p95Count;
    if (n <= 0) return 0;
    for (let i = 0; i < n; i++) {
      this.p95Scratch[i] = this.p95Ring[i];
    }
    const sub = this.p95Scratch.subarray(0, n);
    sub.sort();
    const idx = Math.min(n - 1, Math.floor(0.95 * (n - 1)));
    return sub[idx];
  }

  /**
   * Feeds a frame duration sample in milliseconds.
   * Returns an AdaptiveStepEvent when quality steps up or down, otherwise null.
   */
  public recordFrame(frameMs: number, dtSec: number): AdaptiveStepEvent | null {
    const clamped = Math.min(250, Math.max(0.5, frameMs));
    this.p95Ring[this.p95Head] = clamped;
    this.p95Head = (this.p95Head + 1) % this.p95Ring.length;
    if (this.p95Count < this.p95Ring.length) this.p95Count += 1;

    if (!this.enabled) return null;
    if (this.scaleCooldownSec > 0) {
      this.scaleCooldownSec = Math.max(0, this.scaleCooldownSec - dtSec);
    }

    // Never thrash resolution/effects chasing >60Hz on a 60Hz display or transient spikes.
    // Always protect smooth 60fps floor (~19.7ms down, ~13ms up) when fpsCap is 60/120/MAX.
    const budgetMs = Math.max(this.targetFrameMs, 16.67);
    const downThresh = budgetMs * 1.18; // ~19.7ms for 60/120fps, ~39.3ms for 30fps
    const upThresh = budgetMs * 0.82;   // ~13.7ms for 60/120fps

    if (clamped > downThresh) {
      this.slowScaleFrames += 1;
      this.fastScaleFrames = 0;
      if (
        this.scaleCooldownSec <= 0 &&
        this.slowScaleFrames >= ADAPTIVE_SLOW_FRAMES_FOR_SCALE &&
        this.state.renderScale > ADAPTIVE_RENDER_SCALE_MIN + 0.001
      ) {
        this.slowScaleFrames = 0;
        this.scaleCooldownSec = 1.5;
        const prev = this.state.renderScale;
        const next = Math.max(ADAPTIVE_RENDER_SCALE_MIN, Number((prev - ADAPTIVE_RENDER_SCALE_STEP).toFixed(2)));
        this.state.renderScale = next;
        this.state.tierIndex += 1;
        return this.logEvent('down', 'renderScale', prev, next, clamped);
      }
    } else if (clamped < upThresh) {
      this.fastScaleFrames += 1;
      this.slowScaleFrames = 0;
      if (
        this.scaleCooldownSec <= 0 &&
        this.fastScaleFrames >= ADAPTIVE_FAST_FRAMES_FOR_SCALE &&
        this.state.renderScale < this.baseline.renderScale - 0.001
      ) {
        this.fastScaleFrames = 0;
        this.scaleCooldownSec = 2.0;
        const prev = this.state.renderScale;
        const next = Math.min(this.baseline.renderScale, Number((prev + ADAPTIVE_RENDER_SCALE_STEP).toFixed(2)));
        this.state.renderScale = next;
        this.state.tierIndex = Math.max(0, this.state.tierIndex - 1);
        return this.logEvent('up', 'renderScale', prev, next, clamped);
      }
    } else {
      this.slowScaleFrames = Math.max(0, this.slowScaleFrames - 1);
      this.fastScaleFrames = Math.max(0, this.fastScaleFrames - 1);
    }

    if (this.p95Count < 20) return null;
    const p95 = this.getCurrentP95Ms();

    // 3s sustained p95 over budget -> step down next feature knob
    if (p95 > budgetMs * 1.2) {
      this.overBudgetSec += dtSec;
      this.headroomSec = 0;
      if (this.overBudgetSec >= ADAPTIVE_DOWN_WINDOW_SEC) {
        this.overBudgetSec = 0;
        const ev = this.stepDown(p95);
        if (ev) return ev;
      }
    } else if (p95 < budgetMs * 0.78) {
      // 10s sustained headroom -> step up one knob
      this.headroomSec += dtSec;
      this.overBudgetSec = 0;
      if (this.headroomSec >= ADAPTIVE_UP_WINDOW_SEC) {
        this.headroomSec = 0;
        const ev = this.stepUp(p95);
        if (ev) return ev;
      }
    } else {
      this.overBudgetSec = Math.max(0, this.overBudgetSec - dtSec * 0.5);
      this.headroomSec = Math.max(0, this.headroomSec - dtSec * 0.5);
    }
    return null;
  }

  private stepDown(p95: number): AdaptiveStepEvent | null {
    const s = this.state;
    // Strict order requested in Pass 16 §6:
    // renderScale -> shadowRes -> bloom -> edge -> detailLod -> propDensity -> particleCap -> drawDistance -> shadowsOff
    if (s.renderScale > ADAPTIVE_RENDER_SCALE_MIN + 0.001) {
      const prev = s.renderScale;
      s.renderScale = Math.max(ADAPTIVE_RENDER_SCALE_MIN, Number((prev - 0.1).toFixed(2)));
      s.tierIndex += 1;
      return this.logEvent('down', 'renderScale', prev, s.renderScale, p95);
    }
    if (s.shadowsEnabled && s.shadowRes > 512) {
      const prev = s.shadowRes;
      s.shadowRes = prev === 1024 ? 768 : 512;
      s.tierIndex += 1;
      return this.logEvent('down', 'shadowRes', prev, s.shadowRes, p95);
    }
    if (s.bloomEnabled) {
      s.bloomEnabled = false;
      s.tierIndex += 1;
      return this.logEvent('down', 'bloom', true, false, p95);
    }
    if (s.edgeEnabled) {
      s.edgeEnabled = false;
      s.tierIndex += 1;
      return this.logEvent('down', 'edge', true, false, p95);
    }
    if (s.detailLodScale > 0.51) {
      const prev = s.detailLodScale;
      s.detailLodScale = prev > 0.75 ? 0.7 : 0.5;
      s.tierIndex += 1;
      return this.logEvent('down', 'detailLod', prev, s.detailLodScale, p95);
    }
    if (s.propDensityScale > 0.46) {
      const prev = s.propDensityScale;
      s.propDensityScale = prev > 0.75 ? 0.7 : 0.45;
      s.tierIndex += 1;
      return this.logEvent('down', 'propDensity', prev, s.propDensityScale, p95);
    }
    if (s.particleCapScale > 0.36) {
      const prev = s.particleCapScale;
      s.particleCapScale = prev > 0.7 ? 0.65 : 0.35;
      s.tierIndex += 1;
      return this.logEvent('down', 'particleCap', prev, s.particleCapScale, p95);
    }
    if (s.drawDistanceScale > 0.61) {
      const prev = s.drawDistanceScale;
      s.drawDistanceScale = prev > 0.8 ? 0.78 : 0.6;
      s.tierIndex += 1;
      return this.logEvent('down', 'drawDistance', prev, s.drawDistanceScale, p95);
    }
    if (s.shadowsEnabled) {
      s.shadowsEnabled = false;
      s.tierIndex += 1;
      return this.logEvent('down', 'shadows', true, false, p95);
    }
    return null;
  }

  private stepUp(p95: number): AdaptiveStepEvent | null {
    const s = this.state;
    const b = this.baseline;
    if (!s.shadowsEnabled && b.shadowsEnabled) {
      s.shadowsEnabled = true;
      s.tierIndex = Math.max(0, s.tierIndex - 1);
      return this.logEvent('up', 'shadows', false, true, p95);
    }
    if (s.drawDistanceScale < b.drawDistanceScale - 0.01) {
      const prev = s.drawDistanceScale;
      s.drawDistanceScale = Math.min(b.drawDistanceScale, prev < 0.75 ? 0.78 : b.drawDistanceScale);
      s.tierIndex = Math.max(0, s.tierIndex - 1);
      return this.logEvent('up', 'drawDistance', prev, s.drawDistanceScale, p95);
    }
    if (s.particleCapScale < b.particleCapScale - 0.01) {
      const prev = s.particleCapScale;
      s.particleCapScale = Math.min(b.particleCapScale, prev < 0.6 ? 0.65 : b.particleCapScale);
      s.tierIndex = Math.max(0, s.tierIndex - 1);
      return this.logEvent('up', 'particleCap', prev, s.particleCapScale, p95);
    }
    if (s.propDensityScale < b.propDensityScale - 0.01) {
      const prev = s.propDensityScale;
      s.propDensityScale = Math.min(b.propDensityScale, prev < 0.65 ? 0.7 : b.propDensityScale);
      s.tierIndex = Math.max(0, s.tierIndex - 1);
      return this.logEvent('up', 'propDensity', prev, s.propDensityScale, p95);
    }
    if (s.detailLodScale < b.detailLodScale - 0.01) {
      const prev = s.detailLodScale;
      s.detailLodScale = Math.min(b.detailLodScale, prev < 0.65 ? 0.7 : b.detailLodScale);
      s.tierIndex = Math.max(0, s.tierIndex - 1);
      return this.logEvent('up', 'detailLod', prev, s.detailLodScale, p95);
    }
    if (!s.edgeEnabled && b.edgeEnabled) {
      s.edgeEnabled = true;
      s.tierIndex = Math.max(0, s.tierIndex - 1);
      return this.logEvent('up', 'edge', false, true, p95);
    }
    if (!s.bloomEnabled && b.bloomEnabled) {
      s.bloomEnabled = true;
      s.tierIndex = Math.max(0, s.tierIndex - 1);
      return this.logEvent('up', 'bloom', false, true, p95);
    }
    if (s.shadowsEnabled && s.shadowRes < b.shadowRes) {
      const prev = s.shadowRes;
      s.shadowRes = prev === 512 ? 768 : b.shadowRes;
      s.tierIndex = Math.max(0, s.tierIndex - 1);
      return this.logEvent('up', 'shadowRes', prev, s.shadowRes, p95);
    }
    if (s.renderScale < b.renderScale - 0.001) {
      const prev = s.renderScale;
      s.renderScale = Math.min(b.renderScale, Number((prev + ADAPTIVE_RENDER_SCALE_STEP).toFixed(2)));
      s.tierIndex = Math.max(0, s.tierIndex - 1);
      return this.logEvent('up', 'renderScale', prev, s.renderScale, p95);
    }
    return null;
  }

  private logEvent(
    direction: 'down' | 'up',
    knob: AdaptiveStepEvent['knob'],
    fromValue: string | number | boolean,
    toValue: string | number | boolean,
    p95Ms: number,
  ): AdaptiveStepEvent {
    const message = `[AQ ${direction.toUpperCase()}] ${knob}: ${fromValue}→${toValue} (p95 ${p95Ms.toFixed(1)}ms)`;
    this.stepLog.unshift(message);
    if (this.stepLog.length > 8) this.stepLog.length = 8;
    return { direction, knob, fromValue, toValue, p95Ms, message };
  }
}
