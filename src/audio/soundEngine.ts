import { AudioSettings } from '../types/game';
import { DEFAULT_AUDIO_SETTINGS, STORAGE_KEYS } from '../game/constants';

export type SfxName =
  | 'punch'
  | 'hit'
  | 'grab'
  | 'deliver'
  | 'safeHit'
  | 'safeOpen'
  | 'boxBreak'
  | 'pickup'
  | 'boxFanfare'
  | 'milestone'
  | 'countdownBeep'
  | 'countdownGo'
  | 'jump'
  | 'slide'
  | 'slip'
  | 'glue'
  | 'explosion'
  | 'shieldBlock'
  | 'lockpickTick'
  | 'lockpickWin'
  | 'lockpickFail'
  | 'lockpickPerfect'
  | 'lockpickClunk'
  | 'victory'
  | 'uiClick'
  | 'alertSiren'
  | 'itemBanana'
  | 'itemSpaceBoots'
  | 'spaceBootsWarn'
  | 'itemStethoscope'
  | 'itemDynamite'
  | 'itemDecoy'
  | 'itemBat'
  | 'itemShield'
  | 'itemGlue'
  | 'quack'
  | 'trampoline'
  | 'boostPad'
  | 'trainHorn'
  | 'discard'
  | 'preMatchSlam'
  | 'preMatchTick3'
  | 'preMatchTick2'
  | 'preMatchTick1'
  | 'ultReady'
  | 'ultWindup'
  | 'ultActivate'
  | 'abilityUse'
  | 'abilityHit'
  | 'footstep';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private settings: AudioSettings;
  private musicInterval: number | null = null;
  private musicStep = 0;
  private musicPlaying = false;
  private isFinalMinute = false;

  constructor() {
    this.settings = this.loadSettings();
  }

  private loadSettings(): AudioSettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.audio);
      if (raw) return { ...DEFAULT_AUDIO_SETTINGS, ...JSON.parse(raw) };
    } catch {
      // ignore
    }
    return { ...DEFAULT_AUDIO_SETTINGS };
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public updateSettings(next: Partial<AudioSettings>): AudioSettings {
    this.settings = { ...this.settings, ...next };
    try {
      localStorage.setItem(STORAGE_KEYS.audio, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
    this.syncVolumes();
    return this.getSettings();
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.syncVolumes();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private syncVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const master = this.settings.muted ? 0 : this.settings.masterVolume;
    this.masterGain.gain.setTargetAtTime(master, now, 0.02);
    this.musicGain.gain.setTargetAtTime(this.settings.musicVolume, now, 0.02);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfxVolume, now, 0.02);
  }

  public setFinalMinute(active: boolean): void {
    if (this.isFinalMinute === active) return;
    this.isFinalMinute = active;
    if (this.musicPlaying) {
      this.stopMusic();
      this.startMusic();
    }
  }

  public startMusic(): void {
    if (this.musicPlaying) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.musicPlaying = true;
    // Normal tempo 155ms (~96 BPM), final minute accelerates to 118ms (~127 BPM)
    const tempoMs = this.isFinalMinute ? 118 : 155;

    const bassNotes = [110, 0, 110, 130.81, 146.83, 0, 164.81, 146.83, 130.81, 0, 130.81, 146.83, 164.81, 196, 164.81, 146.83];
    const leadNotes = [440, 0, 523.25, 0, 587.33, 659.25, 0, 523.25, 659.25, 0, 783.99, 659.25, 587.33, 523.25, 440, 0];

    this.musicInterval = window.setInterval(() => {
      if (!this.musicPlaying || !this.ctx || !this.musicGain) return;
      if (this.ctx.state === 'suspended' || this.settings.muted) return;
      const t = this.ctx.currentTime;
      const step = this.musicStep % 16;
      this.musicStep++;

      const bFreq = bassNotes[step];
      if (bFreq > 0) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(bFreq, t);
        g.gain.setValueAtTime(0.18, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        osc.connect(g);
        g.connect(this.musicGain);
        osc.start(t);
        osc.stop(t + 0.15);
      }

      const lFreq = leadNotes[step];
      if (lFreq > 0 && (step % 2 === 0 || this.isFinalMinute)) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(lFreq, t);
        g.gain.setValueAtTime(0.12, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(g);
        g.connect(this.musicGain);
        osc.start(t);
        osc.stop(t + 0.19);
      }
    }, tempoMs);
  }

  public stopMusic(): void {
    this.musicPlaying = false;
    if (this.musicInterval !== null) {
      window.clearInterval(this.musicInterval);
      this.musicInterval = null;
    }
  }

  public play(name: SfxName): void {
    if (this.settings.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const tone = (
      type: OscillatorType,
      startFreq: number,
      endFreq: number,
      dur: number,
      vol = 0.25,
      delay = 0,
    ) => {
      const startT = t + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, startT);
      if (endFreq !== startFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(10, endFreq), startT + dur);
      }
      g.gain.setValueAtTime(vol, startT);
      g.gain.exponentialRampToValueAtTime(0.001, startT + dur);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(startT);
      osc.stop(startT + dur + 0.01);
    };

    switch (name) {
      case 'uiClick':
        tone('sine', 840, 1120, 0.04, 0.15);
        break;
      case 'jump':
        tone('sine', 240, 480, 0.12, 0.22);
        break;
      case 'slide': {
        const dur = 0.24;
        const len = Math.floor(ctx.sampleRate * dur);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = (Math.random() * 2 - 1) * (1 - i / len);
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 1.6;
        filter.frequency.setValueAtTime(1100, t);
        filter.frequency.exponentialRampToValueAtTime(240, t + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.32, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        src.connect(filter);
        filter.connect(g);
        g.connect(this.sfxGain!);
        src.start(t);
        src.stop(t + dur + 0.01);
        break;
      }
      case 'punch':
        tone('triangle', 260, 90, 0.1, 0.22);
        break;
      case 'hit':
        tone('square', 180, 55, 0.16, 0.35);
        tone('sawtooth', 420, 140, 0.1, 0.2);
        break;
      case 'safeHit':
        tone('square', 140, 70, 0.14, 0.28);
        tone('triangle', 880, 620, 0.1, 0.18);
        break;
      case 'safeOpen':
        tone('triangle', 440, 880, 0.12, 0.25, 0);
        tone('triangle', 660, 1320, 0.18, 0.25, 0.08);
        break;
      case 'boxBreak':
        tone('sawtooth', 260, 75, 0.16, 0.26);
        tone('square', 520, 210, 0.1, 0.18, 0.03);
        break;
      case 'pickup':
        tone('sine', 520, 880, 0.1, 0.2, 0);
        tone('sine', 780, 1180, 0.14, 0.2, 0.07);
        break;
      case 'boxFanfare':
        // Short celebratory fanfare sting for neon item box pickup
        tone('sine', 440, 659, 0.08, 0.22, 0);
        tone('triangle', 659, 880, 0.08, 0.25, 0.07);
        tone('square', 880, 1318, 0.18, 0.26, 0.14);
        break;
      case 'milestone':
        // Milestone progress sting for objective progress
        tone('triangle', 523.25, 659.25, 0.1, 0.24, 0);
        tone('square', 659.25, 783.99, 0.12, 0.26, 0.09);
        tone('sine', 1046.5, 1318.5, 0.22, 0.28, 0.18);
        break;
      case 'countdownBeep':
        tone('sine', 440, 440, 0.1, 0.24);
        break;
      case 'countdownGo':
        tone('square', 880, 1320, 0.25, 0.32);
        break;
      case 'grab':
        tone('triangle', 480, 960, 0.12, 0.28);
        break;
      case 'deliver':
        tone('square', 523, 659, 0.1, 0.2, 0);
        tone('square', 659, 784, 0.1, 0.2, 0.09);
        tone('square', 784, 1046, 0.22, 0.24, 0.18);
        break;
      case 'slip':
        tone('sine', 700, 220, 0.28, 0.25);
        break;
      case 'glue':
        tone('sawtooth', 380, 140, 0.22, 0.22);
        break;
      case 'explosion':
        tone('sawtooth', 140, 32, 0.42, 0.42);
        tone('square', 95, 28, 0.38, 0.35, 0.03);
        break;
      case 'shieldBlock':
        tone('sine', 620, 980, 0.15, 0.24);
        break;
      case 'lockpickTick':
        tone('triangle', 920, 1080, 0.05, 0.18);
        break;
      case 'lockpickPerfect':
        tone('sine', 980, 1480, 0.08, 0.22, 0);
        tone('triangle', 1480, 1960, 0.11, 0.2, 0.04);
        break;
      case 'lockpickClunk':
        tone('triangle', 150, 95, 0.07, 0.14);
        break;
      case 'lockpickWin':
        tone('sine', 660, 1320, 0.16, 0.25);
        break;
      case 'lockpickFail':
        tone('sawtooth', 210, 110, 0.22, 0.25);
        break;
      case 'abilityUse':
        tone('triangle', 380, 760, 0.12, 0.24, 0);
        tone('sine', 760, 980, 0.1, 0.16, 0.04);
        break;
      case 'abilityHit':
        tone('square', 220, 440, 0.12, 0.24, 0);
        tone('triangle', 580, 290, 0.12, 0.2, 0.04);
        break;
      case 'footstep':
        tone('triangle', 115, 72, 0.045, 0.085);
        break;
      case 'victory':
        tone('square', 523.25, 523.25, 0.12, 0.22, 0);
        tone('square', 659.25, 659.25, 0.12, 0.22, 0.12);
        tone('square', 783.99, 783.99, 0.12, 0.22, 0.24);
        tone('square', 1046.5, 1046.5, 0.38, 0.28, 0.36);
        break;
      case 'alertSiren':
        tone('sawtooth', 780, 960, 0.12, 0.26, 0);
        tone('sawtooth', 960, 680, 0.14, 0.24, 0.12);
        tone('sawtooth', 780, 980, 0.12, 0.24, 0.26);
        break;
      case 'itemBanana':
        tone('triangle', 480, 740, 0.08, 0.22, 0);
        tone('sine', 620, 420, 0.1, 0.16, 0.06);
        break;
      case 'itemSpaceBoots':
        tone('sine', 380, 1280, 0.22, 0.24, 0);
        tone('triangle', 760, 1520, 0.18, 0.16, 0.05);
        break;
      case 'spaceBootsWarn':
        tone('square', 980, 740, 0.08, 0.18, 0);
        break;
      case 'itemStethoscope':
        tone('sine', 880, 1320, 0.09, 0.2, 0);
        tone('sine', 1320, 1760, 0.12, 0.18, 0.08);
        break;
      case 'itemDynamite':
        tone('square', 310, 420, 0.08, 0.22, 0);
        tone('triangle', 680, 520, 0.12, 0.18, 0.08);
        break;
      case 'itemDecoy':
        tone('sine', 420, 840, 0.08, 0.2, 0);
        tone('triangle', 580, 440, 0.1, 0.18, 0.07);
        break;
      case 'itemBat':
        tone('triangle', 220, 95, 0.16, 0.3, 0);
        tone('sawtooth', 420, 150, 0.1, 0.2, 0.02);
        break;
      case 'itemShield':
        tone('sine', 440, 960, 0.18, 0.24, 0);
        tone('triangle', 660, 1240, 0.18, 0.18, 0.04);
        break;
      case 'itemGlue':
        tone('sawtooth', 420, 150, 0.18, 0.24, 0);
        break;
      case 'quack':
        tone('sawtooth', 390, 290, 0.11, 0.26, 0);
        tone('square', 580, 410, 0.09, 0.18, 0.03);
        break;
      case 'trampoline':
        tone('sine', 220, 780, 0.22, 0.26, 0);
        break;
      case 'boostPad':
        tone('sawtooth', 320, 920, 0.16, 0.22, 0);
        break;
      case 'trainHorn':
        tone('sawtooth', 220, 220, 0.28, 0.16, 0);
        tone('triangle', 277.18, 277.18, 0.28, 0.14, 0);
        tone('sawtooth', 220, 200, 0.24, 0.14, 0.32);
        break;
      case 'discard':
        tone('triangle', 380, 160, 0.1, 0.16, 0);
        break;
      case 'preMatchSlam':
        tone('sawtooth', 140, 48, 0.16, 0.34, 0);
        tone('square', 620, 440, 0.12, 0.2, 0.02);
        break;
      case 'preMatchTick3':
        tone('triangle', 392, 330, 0.18, 0.28, 0);
        tone('sine', 196, 98, 0.14, 0.24, 0);
        break;
      case 'preMatchTick2':
        tone('triangle', 493.88, 440, 0.18, 0.3, 0);
        tone('sine', 246.94, 123, 0.14, 0.24, 0);
        break;
      case 'preMatchTick1':
        tone('triangle', 659.25, 587.33, 0.2, 0.32, 0);
        tone('square', 329.63, 164, 0.14, 0.22, 0);
        break;
      case 'ultReady':
        tone('sine', 880, 1318.5, 0.14, 0.26, 0);
        tone('triangle', 1318.5, 1760, 0.26, 0.24, 0.09);
        break;
      case 'ultWindup':
        tone('sawtooth', 180, 520, 0.35, 0.24, 0);
        tone('triangle', 360, 720, 0.25, 0.18, 0.15);
        break;
      case 'ultActivate':
        tone('sawtooth', 261.63, 783.99, 0.24, 0.3, 0);
        tone('square', 392.0, 1046.5, 0.26, 0.24, 0.06);
        tone('triangle', 140, 48, 0.22, 0.28, 0.02);
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
export const SOUND = soundEngine;
