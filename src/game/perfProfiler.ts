/**
 * Pass 16: Zero-allocation performance profiler, WebGL2 GPU timer helper,
 * Long Task observer, GC pause estimator, and network traffic counter.
 */

export type FrameSection =
  | 'input'
  | 'sim'
  | 'physics'
  | 'anim'
  | 'vfx'
  | 'ui'
  | 'renderCpu'
  | 'gpu';

export interface PerfSnapshot {
  fps: number;
  avgMs: number;
  p95Ms: number;
  p99Ms: number;
  worstMs: number;
  sections: {
    inputMs: number;
    simMs: number;
    physicsMs: number;
    animMs: number;
    vfxMs: number;
    uiMs: number;
    renderCpuMs: number;
    gpuMs: number | null;
    gpuTimerSupported: boolean;
  };
  renderInfo: {
    drawCalls: number;
    triangles: number;
    geometries: number;
    textures: number;
    programs: number;
    renderTargets: number;
    textureMemMB: number;
  };
  memory: {
    heapUsedMB: number | null;
    heapTotalMB: number | null;
    heapGrowthMB: number;
    gcPauseMaxMs: number;
    longTaskCount: number;
    longTaskMaxMs: number;
  };
  network: {
    txBytesPerSec: number;
    rxBytesPerSec: number;
    txPacketsPerSec: number;
    rxPacketsPerSec: number;
  };
  adaptiveLog: string[];
  renderScale: number;
  shadowSize: number;
  preset: string;
}

export interface BenchmarkResult {
  preset: string;
  durationSec: number;
  frames: number;
  avgMs: number;
  p95Ms: number;
  p99Ms: number;
  worstMs: number;
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  renderTargets: number;
  textureMemMB: number;
  heapStartMB: number | null;
  heapEndMB: number | null;
  heapGrowthMB: number | null;
  gcPauseMaxMs: number;
  loadTimeMs: number;
  networkBytesPerSec: number;
  gpuTimerSupported: boolean;
  avgGpuMs: number | null;
  sectionsMs: {
    input: number;
    sim: number;
    physics: number;
    anim: number;
    vfx: number;
    ui: number;
    renderCpu: number;
  };
}

interface PerfMemoryApi {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

function readHeapBytes(): number | null {
  const mem = (performance as unknown as { memory?: PerfMemoryApi }).memory;
  return mem && typeof mem.usedJSHeapSize === 'number' ? mem.usedJSHeapSize : null;
}

function readHeapTotalBytes(): number | null {
  const mem = (performance as unknown as { memory?: PerfMemoryApi }).memory;
  return mem && typeof mem.totalJSHeapSize === 'number' ? mem.totalJSHeapSize : null;
}

export function computePercentile(sorted: Float32Array, len: number, pct: number): number {
  if (len <= 0) return 0;
  const idx = Math.min(len - 1, Math.max(0, Math.floor((pct / 100) * (len - 1))));
  return sorted[idx];
}

export class PerfProfiler {
  private readonly capacity: number;
  private readonly frameRing: Float32Array;
  private readonly sortScratch: Float32Array;
  private ringHead = 0;
  private ringCount = 0;

  // Per-frame section accumulators (zero alloc)
  private curInput = 0;
  private curSim = 0;
  private curPhysics = 0;
  private curAnim = 0;
  private curVfx = 0;
  private curUi = 0;
  private curRenderCpu = 0;
  private lastGpuMs: number | null = null;

  // Smoothed section averages (EMA)
  private avgInput = 0;
  private avgSim = 0;
  private avgPhysics = 0;
  private avgAnim = 0;
  private avgVfx = 0;
  private avgUi = 0;
  private avgRenderCpu = 0;

  // Long task & GC estimate
  private longTaskObserver: PerformanceObserver | null = null;
  private longTaskCount = 0;
  private longTaskMaxMs = 0;
  private prevHeapBytes: number | null = null;
  private baselineHeapBytes: number | null = null;
  private gcPauseMaxMs = 0;
  private loadTimeMs = 0;

  // Network rolling 1s window
  private netWindowStartMs = 0;
  private txBytesAccum = 0;
  private rxBytesAccum = 0;
  private txPktsAccum = 0;
  private rxPktsAccum = 0;
  private txBytesPerSec = 0;
  private rxBytesPerSec = 0;
  private txPacketsPerSec = 0;
  private rxPacketsPerSec = 0;

  // Renderer snapshot
  private drawCalls = 0;
  private triangles = 0;
  private geometries = 0;
  private textures = 0;
  private programs = 0;
  private renderTargets = 0;
  private textureMemMB = 0;

  // Adaptive log ring
  private readonly maxLog = 8;
  private adaptiveLog: string[] = [];

  // WebGL2 timer query state
  private gpuGl: WebGL2RenderingContext | null = null;
  private gpuExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private gpuQueryQueue: WebGLQuery[] = [];
  private gpuTimerSupported = false;

  constructor(capacity = 360) {
    this.capacity = capacity;
    this.frameRing = new Float32Array(capacity);
    this.sortScratch = new Float32Array(capacity);
    this.baselineHeapBytes = readHeapBytes();
    this.prevHeapBytes = this.baselineHeapBytes;
    this.netWindowStartMs = typeof performance !== 'undefined' ? performance.now() : 0;
    this.initLongTaskObserver();
  }

  private initLongTaskObserver(): void {
    if (typeof PerformanceObserver === 'undefined') return;
    try {
      const supported = (PerformanceObserver as unknown as { supportedEntryTypes?: string[] }).supportedEntryTypes;
      if (supported && !supported.includes('longtask')) return;
      this.longTaskObserver = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        for (let i = 0; i < entries.length; i++) {
          const d = entries[i].duration;
          this.longTaskCount += 1;
          if (d > this.longTaskMaxMs) this.longTaskMaxMs = d;
        }
      });
      this.longTaskObserver.observe({ entryTypes: ['longtask'] });
    } catch {
      this.longTaskObserver = null;
    }
  }

  public attachGpuContext(gl: WebGLRenderingContext | WebGL2RenderingContext | null): void {
    this.gpuGl = null;
    this.gpuExt = null;
    this.gpuTimerSupported = false;
    this.gpuQueryQueue.length = 0;
    if (!gl || typeof (gl as WebGL2RenderingContext).createQuery !== 'function') return;
    const gl2 = gl as WebGL2RenderingContext;
    const ext = gl2.getExtension('EXT_disjoint_timer_query_webgl2') as
      | { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }
      | null;
    if (ext) {
      this.gpuGl = gl2;
      this.gpuExt = ext;
      this.gpuTimerSupported = true;
    }
  }

  public beginGpuTimer(): void {
    if (!this.gpuTimerSupported || !this.gpuGl || !this.gpuExt) return;
    // Keep queue bounded so queries never leak
    if (this.gpuQueryQueue.length >= 4) return;
    try {
      const q = this.gpuGl.createQuery();
      if (!q) return;
      this.gpuGl.beginQuery(this.gpuExt.TIME_ELAPSED_EXT, q);
      this.gpuQueryQueue.push(q);
    } catch {
      this.gpuTimerSupported = false;
    }
  }

  public endGpuTimer(): void {
    if (!this.gpuTimerSupported || !this.gpuGl || !this.gpuExt) return;
    try {
      this.gpuGl.endQuery(this.gpuExt.TIME_ELAPSED_EXT);
      const gl2 = this.gpuGl;
      const ext = this.gpuExt;
      while (this.gpuQueryQueue.length > 0) {
        const q = this.gpuQueryQueue[0];
        const available = gl2.getQueryParameter(q, gl2.QUERY_RESULT_AVAILABLE);
        if (!available) break;
        const disjoint = gl2.getParameter(ext.GPU_DISJOINT_EXT);
        if (!disjoint) {
          const ns = gl2.getQueryParameter(q, gl2.QUERY_RESULT) as number;
          this.lastGpuMs = ns / 1_000_000;
        }
        gl2.deleteQuery(q);
        this.gpuQueryQueue.shift();
      }
    } catch {
      this.gpuTimerSupported = false;
    }
  }

  public setLoadTimeMs(ms: number): void {
    this.loadTimeMs = ms;
  }

  public getLoadTimeMs(): number {
    return this.loadTimeMs;
  }

  public resetHeapBaseline(): void {
    const h = readHeapBytes();
    if (h !== null) this.baselineHeapBytes = h;
    this.gcPauseMaxMs = 0;
  }

  public setSectionMs(section: Exclude<FrameSection, 'gpu'>, ms: number): void {
    switch (section) {
      case 'input': this.curInput = ms; break;
      case 'sim': this.curSim = ms; break;
      case 'physics': this.curPhysics = ms; break;
      case 'anim': this.curAnim = ms; break;
      case 'vfx': this.curVfx = ms; break;
      case 'ui': this.curUi = ms; break;
      case 'renderCpu': this.curRenderCpu = ms; break;
    }
  }

  public addSectionMs(section: Exclude<FrameSection, 'gpu'>, ms: number): void {
    switch (section) {
      case 'input': this.curInput += ms; break;
      case 'sim': this.curSim += ms; break;
      case 'physics': this.curPhysics += ms; break;
      case 'anim': this.curAnim += ms; break;
      case 'vfx': this.curVfx += ms; break;
      case 'ui': this.curUi += ms; break;
      case 'renderCpu': this.curRenderCpu += ms; break;
    }
  }

  public recordNetTx(bytes: number): void {
    this.txBytesAccum += bytes;
    this.txPktsAccum += 1;
  }

  public recordNetRx(bytes: number): void {
    this.rxBytesAccum += bytes;
    this.rxPktsAccum += 1;
  }

  public setRenderInfo(
    calls: number,
    triangles: number,
    geometries: number,
    textures: number,
    programs: number,
    renderTargets: number,
    textureMemMB: number,
  ): void {
    this.drawCalls = calls;
    this.triangles = triangles;
    this.geometries = geometries;
    this.textures = textures;
    this.programs = programs;
    this.renderTargets = renderTargets;
    this.textureMemMB = textureMemMB;
  }

  public pushAdaptiveLog(entry: string): void {
    this.adaptiveLog.unshift(entry);
    if (this.adaptiveLog.length > this.maxLog) {
      this.adaptiveLog.length = this.maxLog;
    }
  }

  public commitFrame(frameMs: number): void {
    const clamped = Math.min(500, Math.max(0.1, frameMs));
    this.frameRing[this.ringHead] = clamped;
    this.ringHead = (this.ringHead + 1) % this.capacity;
    if (this.ringCount < this.capacity) this.ringCount += 1;

    // Smooth section breakdown (EMA alpha 0.12)
    const a = 0.12;
    this.avgInput += (this.curInput - this.avgInput) * a;
    this.avgSim += (this.curSim - this.avgSim) * a;
    this.avgPhysics += (this.curPhysics - this.avgPhysics) * a;
    this.avgAnim += (this.curAnim - this.avgAnim) * a;
    this.avgVfx += (this.curVfx - this.avgVfx) * a;
    this.avgUi += (this.curUi - this.avgUi) * a;
    this.avgRenderCpu += (this.curRenderCpu - this.avgRenderCpu) * a;

    // Reset current frame accumulators
    this.curInput = 0;
    this.curSim = 0;
    this.curPhysics = 0;
    this.curAnim = 0;
    this.curVfx = 0;
    this.curUi = 0;
    this.curRenderCpu = 0;

    // Estimate GC pause when a long frame coincides with a heap shrink
    const heapNow = readHeapBytes();
    if (heapNow !== null && this.prevHeapBytes !== null) {
      if (heapNow < this.prevHeapBytes - 256 * 1024 && clamped > 6) {
        if (clamped > this.gcPauseMaxMs) this.gcPauseMaxMs = clamped;
      }
      this.prevHeapBytes = heapNow;
    }

    // Roll network window every 1000 ms
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    const elapsedNet = now - this.netWindowStartMs;
    if (elapsedNet >= 1000) {
      const factor = 1000 / Math.max(1, elapsedNet);
      this.txBytesPerSec = Math.round(this.txBytesAccum * factor);
      this.rxBytesPerSec = Math.round(this.rxBytesAccum * factor);
      this.txPacketsPerSec = Math.round(this.txPktsAccum * factor);
      this.rxPacketsPerSec = Math.round(this.rxPktsAccum * factor);
      this.txBytesAccum = 0;
      this.rxBytesAccum = 0;
      this.txPktsAccum = 0;
      this.rxPktsAccum = 0;
      this.netWindowStartMs = now;
    }
  }

  public computeWindowStats(windowFrames = this.ringCount): {
    avgMs: number;
    p95Ms: number;
    p99Ms: number;
    worstMs: number;
  } {
    const n = Math.min(this.ringCount, Math.max(0, windowFrames));
    if (n === 0) return { avgMs: 0, p95Ms: 0, p99Ms: 0, worstMs: 0 };
    let sum = 0;
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const idx = (this.ringHead - n + i + this.capacity) % this.capacity;
      const v = this.frameRing[idx];
      this.sortScratch[i] = v;
      sum += v;
      if (v > worst) worst = v;
    }
    const slice = this.sortScratch.subarray(0, n);
    slice.sort();
    return {
      avgMs: sum / n,
      p95Ms: computePercentile(slice, n, 95),
      p99Ms: computePercentile(slice, n, 99),
      worstMs: worst,
    };
  }

  public getSnapshot(preset: string, renderScale: number, shadowSize: number): PerfSnapshot {
    const stats = this.computeWindowStats(Math.min(180, this.ringCount));
    const heapNow = readHeapBytes();
    const heapTotal = readHeapTotalBytes();
    const growth =
      heapNow !== null && this.baselineHeapBytes !== null
        ? (heapNow - this.baselineHeapBytes) / (1024 * 1024)
        : 0;

    return {
      fps: stats.avgMs > 0 ? Math.round(1000 / stats.avgMs) : 0,
      avgMs: Number(stats.avgMs.toFixed(1)),
      p95Ms: Number(stats.p95Ms.toFixed(1)),
      p99Ms: Number(stats.p99Ms.toFixed(1)),
      worstMs: Number(stats.worstMs.toFixed(1)),
      sections: {
        inputMs: Number(this.avgInput.toFixed(2)),
        simMs: Number(this.avgSim.toFixed(2)),
        physicsMs: Number(this.avgPhysics.toFixed(2)),
        animMs: Number(this.avgAnim.toFixed(2)),
        vfxMs: Number(this.avgVfx.toFixed(2)),
        uiMs: Number(this.avgUi.toFixed(2)),
        renderCpuMs: Number(this.avgRenderCpu.toFixed(2)),
        gpuMs: this.lastGpuMs !== null ? Number(this.lastGpuMs.toFixed(2)) : null,
        gpuTimerSupported: this.gpuTimerSupported,
      },
      renderInfo: {
        drawCalls: this.drawCalls,
        triangles: this.triangles,
        geometries: this.geometries,
        textures: this.textures,
        programs: this.programs,
        renderTargets: this.renderTargets,
        textureMemMB: this.textureMemMB,
      },
      memory: {
        heapUsedMB: heapNow !== null ? Number((heapNow / (1024 * 1024)).toFixed(1)) : null,
        heapTotalMB: heapTotal !== null ? Number((heapTotal / (1024 * 1024)).toFixed(1)) : null,
        heapGrowthMB: Number(growth.toFixed(2)),
        gcPauseMaxMs: Number(this.gcPauseMaxMs.toFixed(1)),
        longTaskCount: this.longTaskCount,
        longTaskMaxMs: Number(this.longTaskMaxMs.toFixed(1)),
      },
      network: {
        txBytesPerSec: this.txBytesPerSec,
        rxBytesPerSec: this.rxBytesPerSec,
        txPacketsPerSec: this.txPacketsPerSec,
        rxPacketsPerSec: this.rxPacketsPerSec,
      },
      adaptiveLog: [...this.adaptiveLog],
      renderScale: Number(renderScale.toFixed(2)),
      shadowSize,
      preset,
    };
  }

  public dispose(): void {
    this.longTaskObserver?.disconnect();
    this.longTaskObserver = null;
    if (this.gpuGl) {
      for (let i = 0; i < this.gpuQueryQueue.length; i++) {
        this.gpuGl.deleteQuery(this.gpuQueryQueue[i]);
      }
      this.gpuQueryQueue.length = 0;
    }
  }
}

export const sharedPerfProfiler = new PerfProfiler(360);
