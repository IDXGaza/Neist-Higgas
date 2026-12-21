import React, { useRef, useState } from 'react';
import { AudioSettings, FpsCapOption, GraphicsPreset, HudButtonLayout, HudSettings } from '../types/game';
import { DEFAULT_HUD_SETTINGS } from '../game/constants';
import { X, RotateCcw, Volume2, Crosshair, Move, Bug, Sparkles, ShieldAlert, Monitor } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';

interface SettingsModalProps {
  hudSettings: HudSettings;
  audioSettings: AudioSettings;
  onUpdateHud: (next: HudSettings) => void;
  onUpdateAudio: (next: AudioSettings) => void;
  onOpenAssetQA?: () => void;
  onClose: () => void;
}

type HudBtnKey =
  | 'joystick'
  | 'actionBtn'
  | 'ultimateBtn'
  | 'abilityBtn'
  | 'jumpBtn'
  | 'slideBtn'
  | 'itemBtn';

const HUD_BTN_LABELS: Record<HudBtnKey, { label: string; color: string }> = {
  joystick: { label: 'JOYSTICK', color: 'bg-sky-400' },
  actionBtn: { label: 'PUNCH/GRAB', color: 'bg-rose-500 text-white' },
  ultimateBtn: { label: 'ULTIMATE', color: 'bg-yellow-300 text-[#111118]' },
  abilityBtn: { label: 'ABILITY', color: 'bg-cyan-400 text-[#111118]' },
  jumpBtn: { label: 'JUMP', color: 'bg-emerald-400' },
  slideBtn: { label: 'SLIDE', color: 'bg-amber-400' },
  itemBtn: { label: 'ITEM', color: 'bg-violet-400 text-white' },
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  hudSettings,
  audioSettings,
  onUpdateHud,
  onUpdateAudio,
  onOpenAssetQA,
  onClose,
}) => {
  const [editingLayout, setEditingLayout] = useState(false);
  const [selectedBtn, setSelectedBtn] = useState<HudBtnKey>('actionBtn');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragKeyRef = useRef<HudBtnKey | null>(null);

  const handlePointerMove = (e: React.PointerEvent) => {
    const key = dragKeyRef.current;
    if (!key || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const xPct = Math.max(6, Math.min(94, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(12, Math.min(92, ((e.clientY - rect.top) / rect.height) * 100));
    onUpdateHud({
      ...hudSettings,
      [key]: { ...hudSettings[key], xPct: Math.round(xPct), yPct: Math.round(yPct) },
    });
  };

  if (editingLayout) {
    return (
      <div className="fixed inset-0 z-50 bg-[#121629]/90 flex flex-col">
        <div className="p-3 bg-yellow-300 border-b-4 border-[#111118] flex flex-wrap items-center justify-between gap-3 text-[#111118]">
          <div className="font-black text-sm flex items-center gap-2">
            <Move className="w-4 h-4" />
            Drag HUD controls to reposition · Selected: {HUD_BTN_LABELS[selectedBtn].label}
          </div>
          <div className="flex items-center gap-3">
            <label className="text-xs font-black flex items-center gap-1.5">
              Size
              <input
                type="range"
                min={0.65}
                max={1.5}
                step={0.05}
                value={hudSettings[selectedBtn].scale}
                onChange={(e) =>
                  onUpdateHud({
                    ...hudSettings,
                    [selectedBtn]: { ...hudSettings[selectedBtn], scale: Number(e.target.value) },
                  })
                }
              />
            </label>
            <button
              type="button"
              onClick={() => onUpdateHud({ ...DEFAULT_HUD_SETTINGS })}
              className="manga-btn bg-white px-3 py-1 rounded-lg font-black text-xs flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={() => setEditingLayout(false)}
              className="manga-btn bg-emerald-400 px-4 py-1 rounded-lg font-black text-xs"
            >
              Done
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          onPointerMove={handlePointerMove}
          onPointerUp={() => {
            dragKeyRef.current = null;
          }}
          className="relative flex-1 overflow-hidden halftone-bg"
        >
          {(Object.keys(HUD_BTN_LABELS) as HudBtnKey[]).map((key) => {
            const layout: HudButtonLayout = hudSettings[key] ?? DEFAULT_HUD_SETTINGS[key];
            const meta = HUD_BTN_LABELS[key];
            const isSel = selectedBtn === key;
            return (
              <button
                key={key}
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragKeyRef.current = key;
                  setSelectedBtn(key);
                }}
                style={{
                  left: `${layout.xPct}%`,
                  top: `${layout.yPct}%`,
                  opacity: hudSettings.opacity,
                  transform: `translate(-50%, -50%) scale(${layout.scale})`,
                }}
                className={`absolute touch-none cursor-grab active:cursor-grabbing manga-btn rounded-full px-4 py-4 font-black text-xs ${
                  meta.color
                } ${isSel ? 'ring-4 ring-yellow-300' : ''}`}
              >
                {meta.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-label="Game Settings"
    >
      <div className="manga-panel w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl p-5 sm:p-6">
        <div className="flex items-center justify-between border-b-4 border-[#111118] pb-3 mb-4">
          <h2 className="manga-title-text text-3xl text-yellow-400">SETTINGS</h2>
          <button
            type="button"
            onClick={() => {
              soundEngine.play('uiClick');
              onClose();
            }}
            aria-label="Close Settings"
            className="manga-btn bg-rose-500 text-white px-3 py-1.5 rounded-xl font-black"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-5">
          {/* Audio */}
          <div className="bg-sky-50 border-3 border-[#111118] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-black text-sm flex items-center gap-2">
                <Volume2 className="w-4 h-4" /> Audio Controls
              </span>
              <button
                type="button"
                onClick={() => onUpdateAudio({ ...audioSettings, muted: !audioSettings.muted })}
                className={`manga-btn px-3 py-1 rounded-lg font-black text-xs ${
                  audioSettings.muted ? 'bg-rose-400 text-white' : 'bg-emerald-300'
                }`}
              >
                {audioSettings.muted ? 'MUTED' : 'SOUND ON'}
              </button>
            </div>

            <label className="block text-xs font-black">
              Master Volume ({Math.round(audioSettings.masterVolume * 100)}%)
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioSettings.masterVolume}
                onChange={(e) =>
                  onUpdateAudio({ ...audioSettings, masterVolume: Number(e.target.value) })
                }
                className="w-full mt-1"
              />
            </label>

            <label className="block text-xs font-black">
              Music Volume ({Math.round(audioSettings.musicVolume * 100)}%)
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioSettings.musicVolume}
                onChange={(e) =>
                  onUpdateAudio({ ...audioSettings, musicVolume: Number(e.target.value) })
                }
                className="w-full mt-1"
              />
            </label>

            <label className="block text-xs font-black">
              SFX Volume ({Math.round(audioSettings.sfxVolume * 100)}%)
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioSettings.sfxVolume}
                onChange={(e) =>
                  onUpdateAudio({ ...audioSettings, sfxVolume: Number(e.target.value) })
                }
                className="w-full mt-1"
              />
            </label>
          </div>

          {/* Aim Assist */}
          <div className="bg-amber-50 border-3 border-[#111118] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-black text-sm flex items-center gap-2">
                  <Crosshair className="w-4 h-4" /> Auto-Aim Assist
                </div>
                <div className="text-xs font-bold text-slate-600">
                  Pulls reticle and locks punches, tools, and throws onto nearby targets.
                </div>
              </div>
              <button
                type="button"
                data-testid="toggle-auto-aim"
                onClick={() => {
                  soundEngine.play('uiClick');
                  onUpdateHud({ ...hudSettings, autoAim: !hudSettings.autoAim });
                }}
                className={`manga-btn px-4 py-2 rounded-xl font-black text-sm ${
                  hudSettings.autoAim ? 'bg-emerald-400' : 'bg-slate-200'
                }`}
              >
                {hudSettings.autoAim ? 'ON' : 'OFF'}
              </button>
            </div>

            {hudSettings.autoAim && (
              <div className="pt-2 border-t-2 border-[#111118]/15 space-y-2">
                <div className="flex items-center justify-between text-xs font-black">
                  <span className="uppercase text-slate-700">Assist Strength</span>
                  <span
                    data-testid="aim-assist-strength-value"
                    className="px-2 py-0.5 rounded-md bg-yellow-300 border-2 border-[#111118] text-[#111118]"
                  >
                    {Math.max(0, Math.min(100, hudSettings.autoAimStrengthPct ?? 100))}%
                    {(hudSettings.autoAimStrengthPct ?? 100) >= 100 ? ' (MAX)' : ''}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  data-testid="aim-assist-strength-slider"
                  value={Math.max(0, Math.min(100, hudSettings.autoAimStrengthPct ?? 100))}
                  onChange={(e) => {
                    const pct = Math.max(0, Math.min(100, Number(e.target.value)));
                    onUpdateHud({
                      ...hudSettings,
                      autoAimStrengthPct: pct,
                      autoAimStrength: 'medium',
                      autoAimSnapStyle: 'soft',
                    });
                  }}
                  aria-label="Aim Assist Strength"
                  className="w-full accent-amber-500 cursor-pointer"
                />
                <div className="grid grid-cols-5 gap-1">
                  {[0, 25, 50, 75, 100].map((val) => {
                    const currentPct = Math.max(0, Math.min(100, hudSettings.autoAimStrengthPct ?? 100));
                    const active = currentPct === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() => {
                          soundEngine.play('uiClick');
                          onUpdateHud({
                            ...hudSettings,
                            autoAimStrengthPct: val,
                            autoAimStrength: 'medium',
                            autoAimSnapStyle: 'soft',
                          });
                        }}
                        className={`py-1 rounded-lg border-2 border-[#111118] font-black text-[11px] ${
                          active ? 'bg-yellow-300 text-[#111118]' : 'bg-white text-slate-600'
                        }`}
                      >
                        {val === 100 ? '100% Max' : `${val}%`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Comfort mode (reduces banana/ragdoll camera roll, spin & shake by 70%) */}
          <div className="bg-cyan-50 border-3 border-[#111118] rounded-2xl p-4 flex items-center justify-between">
            <div>
              <div className="font-black text-sm flex items-center gap-2">
                <ShieldAlert className="w-4 h-4" /> Comfort mode
              </div>
              <div className="text-xs font-bold text-slate-600">
                Reduces banana slip & ragdoll camera roll, spin, and shake by 70%.
              </div>
            </div>
            <button
              type="button"
              data-testid="toggle-comfort-mode"
              onClick={() => {
                soundEngine.play('uiClick');
                onUpdateHud({ ...hudSettings, comfortMode: !hudSettings.comfortMode });
              }}
              aria-label="Toggle Comfort mode"
              className={`manga-btn px-4 py-2 rounded-xl font-black text-sm ${
                hudSettings.comfortMode ? 'bg-cyan-400' : 'bg-slate-200'
              }`}
            >
              {hudSettings.comfortMode ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Reduce flashes */}
          <div className="bg-fuchsia-50 border-3 border-[#111118] rounded-2xl p-4 flex items-center justify-between">
            <div>
              <div className="font-black text-sm flex items-center gap-2">
                <Sparkles className="w-4 h-4" /> Reduce flashes
              </div>
              <div className="text-xs font-bold text-slate-600">
                Softens bright screen-flash bursts during countdown GO! and safe alerts.
              </div>
            </div>
            <button
              type="button"
              data-testid="toggle-reduce-flashes"
              onClick={() => {
                soundEngine.play('uiClick');
                onUpdateHud({ ...hudSettings, reduceFlashes: !hudSettings.reduceFlashes });
              }}
              aria-label="Toggle Reduce flashes"
              className={`manga-btn px-4 py-2 rounded-xl font-black text-sm ${
                hudSettings.reduceFlashes ? 'bg-fuchsia-400' : 'bg-slate-200'
              }`}
            >
              {hudSettings.reduceFlashes ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Graphics Quality Preset & FPS Counter */}
          <div className="bg-indigo-50 border-3 border-[#111118] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-black text-sm flex items-center gap-2">
                  <Monitor className="w-4 h-4" /> Graphics Quality
                </div>
                <div className="text-xs font-bold text-slate-600">
                  Adjusts render resolution, LOD distance, train & ambient props.
                </div>
              </div>
              <div className="flex items-center gap-1" role="group" aria-label="Graphics Quality">
                {(['low', 'medium', 'high'] as GraphicsPreset[]).map((preset) => {
                  const active = (hudSettings.graphicsPreset ?? 'high') === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      data-testid={`graphics-preset-${preset}`}
                      onClick={() => {
                        soundEngine.play('uiClick');
                        onUpdateHud({ ...hudSettings, graphicsPreset: preset });
                      }}
                      className={`manga-btn px-2.5 py-1.5 rounded-xl font-black text-xs uppercase ${
                        active ? 'bg-yellow-300 text-[#111118]' : 'bg-white text-slate-700'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t-2 border-indigo-200">
              <div>
                <div className="font-black text-xs">Auto Quality (Adaptive)</div>
                <div className="text-[11px] font-bold text-slate-600">
                  Automatically scales resolution &amp; effects to hold target FPS.
                </div>
              </div>
              <button
                type="button"
                data-testid="toggle-auto-quality"
                onClick={() => {
                  soundEngine.play('uiClick');
                  onUpdateHud({
                    ...hudSettings,
                    autoQuality: !(hudSettings.autoQuality ?? true),
                  });
                }}
                aria-label="Toggle Auto Quality"
                className={`manga-btn px-4 py-1.5 rounded-xl font-black text-xs ${
                  (hudSettings.autoQuality ?? true) ? 'bg-emerald-400' : 'bg-slate-200'
                }`}
              >
                {(hudSettings.autoQuality ?? true) ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t-2 border-indigo-200">
              <div>
                <div className="font-black text-xs">FPS Cap</div>
                <div className="text-[11px] font-bold text-slate-600">
                  Limits frame rate to reduce heat and battery drain.
                </div>
              </div>
              <div className="flex items-center gap-1" role="group" aria-label="FPS Cap">
                {([30, 45, 60, 120, 0] as FpsCapOption[]).map((cap) => {
                  const active = (hudSettings.fpsCap ?? 120) === cap;
                  const label = cap === 0 ? 'MAX' : `${cap}`;
                  return (
                    <button
                      key={cap}
                      type="button"
                      data-testid={`fps-cap-${cap === 0 ? 'unlimited' : cap}`}
                      onClick={() => {
                        soundEngine.play('uiClick');
                        onUpdateHud({ ...hudSettings, fpsCap: cap });
                      }}
                      className={`manga-btn px-2 py-1 rounded-lg font-black text-[11px] ${
                        active ? 'bg-yellow-300 text-[#111118]' : 'bg-white text-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t-2 border-indigo-200">
              <div>
                <div className="font-black text-xs">Battery Saver</div>
                <div className="text-[11px] font-bold text-slate-600">
                  Caps at 30 FPS with lighter medium-low effects for long sessions.
                </div>
              </div>
              <button
                type="button"
                data-testid="toggle-battery-saver"
                onClick={() => {
                  soundEngine.play('uiClick');
                  onUpdateHud({ ...hudSettings, batterySaver: !hudSettings.batterySaver });
                }}
                aria-label="Toggle Battery Saver"
                className={`manga-btn px-4 py-1.5 rounded-xl font-black text-xs ${
                  hudSettings.batterySaver ? 'bg-amber-300 text-[#111118]' : 'bg-slate-200'
                }`}
              >
                {hudSettings.batterySaver ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="flex items-center justify-between pt-2 border-t-2 border-indigo-200">
              <div>
                <div className="font-black text-xs">FPS &amp; Stats Counter</div>
                <div className="text-[11px] font-bold text-slate-600">
                  Displays live FPS, draw calls &amp; triangle counter on HUD.
                </div>
              </div>
              <button
                type="button"
                data-testid="toggle-fps-counter"
                onClick={() => {
                  soundEngine.play('uiClick');
                  onUpdateHud({ ...hudSettings, showFpsCounter: !hudSettings.showFpsCounter });
                }}
                aria-label="Toggle FPS & Stats Counter"
                className={`manga-btn px-4 py-1.5 rounded-xl font-black text-xs ${
                  hudSettings.showFpsCounter ? 'bg-emerald-400' : 'bg-slate-200'
                }`}
              >
                {hudSettings.showFpsCounter ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="flex items-center justify-between pt-2 border-t-2 border-indigo-200">
              <div>
                <div className="font-black text-xs">Performance Overlay</div>
                <div className="text-[11px] font-bold text-slate-600">
                  Shows frame timings, heap, GC, network &amp; adaptive steps.
                </div>
              </div>
              <button
                type="button"
                data-testid="toggle-perf-overlay"
                onClick={() => {
                  soundEngine.play('uiClick');
                  onUpdateHud({ ...hudSettings, showPerfOverlay: !hudSettings.showPerfOverlay });
                }}
                aria-label="Toggle Performance Overlay"
                className={`manga-btn px-4 py-1.5 rounded-xl font-black text-xs ${
                  hudSettings.showPerfOverlay ? 'bg-cyan-400 text-[#111118]' : 'bg-slate-200'
                }`}
              >
                {hudSettings.showPerfOverlay ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* Optional Movement Debug Overlay */}
          <div className="bg-slate-50 border-3 border-[#111118] rounded-2xl p-4 flex items-center justify-between">
            <div>
              <div className="font-black text-sm flex items-center gap-2">
                <Bug className="w-4 h-4" /> Debug Overlay
              </div>
              <div className="text-xs font-bold text-slate-600">
                Shows speed, grounded state, slide state & collision proxy outlines.
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                soundEngine.play('uiClick');
                onUpdateHud({ ...hudSettings, debugOverlay: !hudSettings.debugOverlay });
              }}
              aria-label="Toggle Debug Overlay"
              className={`manga-btn px-4 py-2 rounded-xl font-black text-sm ${
                hudSettings.debugOverlay ? 'bg-cyan-400' : 'bg-slate-200'
              }`}
            >
              {hudSettings.debugOverlay ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* HUD Customization */}
          <div className="bg-violet-50 border-3 border-[#111118] rounded-2xl p-4 space-y-3">
            <div className="font-black text-sm">Touch HUD Customization</div>
            <label className="block text-xs font-black">
              HUD Button Opacity ({Math.round(hudSettings.opacity * 100)}%)
              <input
                type="range"
                min={0.35}
                max={1}
                step={0.05}
                value={hudSettings.opacity}
                onChange={(e) =>
                  onUpdateHud({ ...hudSettings, opacity: Number(e.target.value) })
                }
                className="w-full mt-1"
              />
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  soundEngine.play('uiClick');
                  setEditingLayout(true);
                }}
                className="manga-btn flex-1 bg-yellow-300 py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5"
              >
                <Move className="w-4 h-4" />
                Drag & Resize Buttons
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.play('uiClick');
                  onUpdateHud({ ...DEFAULT_HUD_SETTINGS });
                }}
                className="manga-btn bg-white py-2.5 px-3 rounded-xl font-black text-xs flex items-center gap-1"
              >
                <RotateCcw className="w-4 h-4" />
                Reset
              </button>
            </div>
          </div>

          {onOpenAssetQA && (
            <div className="bg-slate-900 text-white border-3 border-[#111118] rounded-2xl p-4 flex items-center justify-between">
              <div>
                <div className="font-black text-sm text-yellow-300">1P Asset QA Viewer</div>
                <div className="text-xs font-bold text-slate-300">
                  Inspect all 15 hand animations, contact sheets & chroma-key scores.
                </div>
              </div>
              <button
                type="button"
                data-testid="open-asset-qa-btn"
                onClick={() => {
                  soundEngine.play('uiClick');
                  onOpenAssetQA();
                }}
                className="manga-btn bg-cyan-400 text-[#111118] px-4 py-2 rounded-xl font-black text-xs shrink-0"
              >
                Open QA Viewer
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
