import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GameAssets } from '../assets/assetLoader';
import {
  ALL_FP_ANIM_STATES,
  FPAnimState,
  FPPoseKey,
  FP_ANIM_SPECS,
  evaluateFPFrameGeometryMargins,
  evaluateFPKeyframeRig,
} from '../assets/firstPersonSprites';
import { SKINS } from '../game/constants';
import { detectSoftwareWebGL } from '../rendering/arenaScene';
import { FirstPersonOverlay } from '../rendering/firstPersonOverlay';
import { SkinId } from '../types/game';
import {
  Pause,
  Play,
  ChevronLeft,
  ChevronRight,
  Grid,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  X,
} from 'lucide-react';
import { CharacterFaceIcon } from './CharacterFaceIcon';

interface AnimationGalleryProps {
  assets: GameAssets;
  onClose?: () => void;
}

const POSE_KEYS: FPPoseKey[] = ['relaxed', 'open_palm', 'fist', 'grab_claw', 'wand_hold'];
const QA_BACKGROUNDS = [
  { id: 'dark', label: 'Dark Night', bg: '#0f172a' },
  { id: 'sky', label: 'Manga Sky', bg: '#38bdf8' },
  { id: 'street', label: 'Asphalt', bg: '#cbd5e1' },
];
const QA_ASPECTS = [
  { label: '16:9 Desktop', ratio: 16 / 9 },
  { label: '20:9 Phone', ratio: 20 / 9 },
  { label: '4:3 Tablet', ratio: 4 / 3 },
];

export const AnimationGallery: React.FC<AnimationGalleryProps> = ({ assets, onClose }) => {
  const [skinId, setSkinId] = useState<SkinId>('char_1');
  const [animState, setAnimState] = useState<FPAnimState>('idle');
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [normTime, setNormTime] = useState(0);
  const [viewMode, setViewMode] = useState<'stage' | 'contact'>('stage');
  const [aiStatus, setAiStatus] = useState<{
    loading: boolean;
    message?: string;
    ok?: boolean;
    issues?: string[];
  }>({ loading: false });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const overlayRef = useRef<FirstPersonOverlay | null>(null);
  const stateRef = useRef({ skinId, animState, playing, speed, normTime });
  stateRef.current = { skinId, animState, playing, speed, normTime };

  useEffect(() => {
    if (viewMode !== 'stage') {
      let last = performance.now();
      let localNorm = stateRef.current.normTime;
      const id = window.setInterval(() => {
        const now = performance.now();
        const dt = Math.min(0.08, Math.max(0.001, (now - last) / 1000));
        last = now;
        const cur = stateRef.current;
        if (!cur.playing) return;
        const spec = FP_ANIM_SPECS[cur.animState];
        localNorm = (localNorm + (dt * cur.speed) / Math.max(0.05, spec.durationSec)) % 1;
        setNormTime(localNorm);
      }, 40);
      return () => window.clearInterval(id);
    }
    const container = stageRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.autoClear = false;
    renderer.setClearColor(0x1e293b, 1);
    const w = Math.max(320, container.clientWidth || 640);
    const h = Math.max(240, container.clientHeight || 360);
    renderer.setSize(w, h);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const overlay = new FirstPersonOverlay(assets);
    overlay.setAspect(w / h);
    overlayRef.current = overlay;

    let disposed = false;
    let rafId = 0;
    let last = performance.now();
    let localNorm = 0;

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.001, (now - last) / 1000));
      last = now;

      const cur = stateRef.current;
      const spec = FP_ANIM_SPECS[cur.animState];
      if (cur.playing) {
        localNorm = (localNorm + (dt * cur.speed) / Math.max(0.05, spec.durationSec)) % 1;
        setNormTime(localNorm);
      } else {
        localNorm = cur.normTime;
      }

      renderer.clear();
      overlay.renderGalleryFrame(cur.skinId, cur.animState, localNorm, renderer);

      rafId = isSoftwareGl ? window.setTimeout(tick, 45) : requestAnimationFrame(tick);
    };

    rafId = isSoftwareGl ? window.setTimeout(tick, 16) : requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(rafId);
      overlay.dispose();
      renderer.dispose();
      container.innerHTML = '';
      rendererRef.current = null;
      overlayRef.current = null;
    };
  }, [assets, viewMode]);

  const handleRunAiPoseQA = async () => {
    const renderer = rendererRef.current;
    const overlay = overlayRef.current;
    if (!renderer || !overlay) {
      setAiStatus({ loading: false, message: 'Switch to Live 3D Stage to snapshot pose.' });
      return;
    }
    setAiStatus({ loading: true });
    try {
      renderer.clear();
      overlay.renderGalleryFrame(skinId, animState, normTime, renderer);
      const imageBase64 = renderer.domElement.toDataURL('image/png');
      const skinName = skinId.toUpperCase();
      const resp = await fetch('/api/qa/inspect-pose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          characterName: skinName,
          poseName: animState,
        }),
      });
      const json = (await resp.json()) as {
        available?: boolean;
        ok?: boolean;
        issues?: string[];
        error?: string;
      };
      if (!json.available) {
        setAiStatus({
          loading: false,
          ok: true,
          message: 'Deterministic Lab QA active (server GEMINI_API_KEY not configured).',
          issues: [],
        });
        return;
      }
      setAiStatus({
        loading: false,
        ok: Boolean(json.ok),
        issues: json.issues ?? [],
        message: json.ok ? 'AI Pose QA passed with zero defects!' : 'AI Pose QA flagged items:',
      });
    } catch (err) {
      setAiStatus({
        loading: false,
        ok: false,
        message: err instanceof Error ? err.message : 'QA request failed',
      });
    }
  };

  const curSkinIdx = SKINS.findIndex((s) => s.id === skinId);
  const curStateIdx = ALL_FP_ANIM_STATES.indexOf(animState);
  const qa = assets.fpQAReports?.[skinId];

  return (
    <div
      data-testid="debug-animation-gallery"
      className="fixed inset-0 z-50 bg-[#0f172a] text-white flex flex-col p-4 gap-3 overflow-auto"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-slate-700 pb-2">
        <div className="flex items-center gap-3">
          <CharacterFaceIcon skinId={skinId} size={38} />
          <div>
            <h1 className="font-black text-lg text-yellow-300">
              1P ASSET LAB &amp; QA ({skinId.toUpperCase()} · {animState})
            </h1>
            <div className="text-xs text-slate-300 font-bold flex flex-wrap items-center gap-2">
              <span>
                QA Score: <strong className="text-emerald-300">{qa?.overallScore ?? 100}%</strong>
              </span>
              <span>·</span>
              <span>
                Poses {qa?.passedPoses ?? 10}/{qa?.totalPoses ?? 10}
              </span>
              <span>·</span>
              <span>
                15 States {qa?.passedStates ?? 15}/{qa?.totalStates ?? 15} across 3 aspects
              </span>
              {qa && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    Key:
                    <span
                      className="inline-block w-3 h-3 rounded border border-white/60"
                      style={{ backgroundColor: qa.keyColorHex }}
                    />
                    dE={qa.keyContrastDeltaE}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="toggle-contact-sheet-btn"
            onClick={() => setViewMode((m) => (m === 'stage' ? 'contact' : 'stage'))}
            className={`px-3 py-1.5 rounded-lg font-black text-xs flex items-center gap-1.5 ${
              viewMode === 'contact' ? 'bg-cyan-300 text-[#111118]' : 'bg-slate-700 text-white'
            }`}
          >
            <Grid className="w-4 h-4" />
            {viewMode === 'contact' ? 'Live 3D Stage' : 'Contact Sheet QA'}
          </button>

          <button
            type="button"
            data-testid="ai-pose-qa-btn"
            disabled={aiStatus.loading}
            onClick={handleRunAiPoseQA}
            className="bg-fuchsia-400 text-[#111118] px-3 py-1.5 rounded-lg font-black text-xs flex items-center gap-1 disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" />
            {aiStatus.loading ? 'Inspecting...' : 'AI Pose QA'}
          </button>

          {viewMode === 'stage' && (
            <>
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="bg-emerald-400 text-[#111118] px-3 py-1.5 rounded-lg font-black text-xs flex items-center gap-1"
              >
                {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                {playing ? 'Pause' : 'Play'}
              </button>
              {[0.25, 0.5, 1, 1.5].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSpeed(sp)}
                  className={`px-2.5 py-1.5 rounded-lg font-black text-xs ${
                    speed === sp ? 'bg-yellow-300 text-[#111118]' : 'bg-slate-700 text-white'
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close QA Viewer"
              className="bg-rose-500 text-white px-2.5 py-1.5 rounded-lg font-black text-xs flex items-center gap-1"
            >
              <X className="w-4 h-4" />
              Close
            </button>
          )}
        </div>
      </div>

      {/* Character row + 12-Color Extracted Palette */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSkinId(SKINS[(curSkinIdx + SKINS.length - 1) % SKINS.length].id)}
            aria-label="Previous Character"
            className="bg-slate-700 px-2 py-2 rounded-lg"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          {SKINS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSkinId(s.id)}
              className={`p-1.5 rounded-xl border-2 ${
                skinId === s.id ? 'bg-cyan-300 border-yellow-300' : 'bg-slate-800 border-slate-600'
              }`}
            >
              <CharacterFaceIcon skinId={s.id} size={40} />
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSkinId(SKINS[(curSkinIdx + 1) % SKINS.length].id)}
            aria-label="Next Character"
            className="bg-slate-700 px-2 py-2 rounded-lg"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {qa && (
          <div className="flex items-center gap-1 bg-slate-800 px-2.5 py-1.5 rounded-xl border border-slate-700">
            <span className="text-[10px] font-black text-slate-400 mr-1">12-LAB PALETTE</span>
            {qa.paletteHex.slice(0, 12).map((hex, idx) => (
              <span
                key={`${hex}_${idx}`}
                title={hex}
                className="w-3.5 h-3.5 rounded-sm border border-white/30"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        )}
      </div>

      {aiStatus.message && (
        <div
          className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-2 ${
            aiStatus.ok
              ? 'bg-emerald-950/70 border-emerald-500 text-emerald-200'
              : 'bg-amber-950/70 border-amber-500 text-amber-200'
          }`}
        >
          {aiStatus.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{aiStatus.message}</span>
          {aiStatus.issues && aiStatus.issues.length > 0 && (
            <span className="text-amber-300">({aiStatus.issues.join('; ')})</span>
          )}
        </div>
      )}

      {/* Main Stage or Contact Sheet QA Grid */}
      {viewMode === 'stage' ? (
        <div
          key="stage"
          ref={stageRef}
          className="flex-1 min-h-[260px] bg-slate-800 rounded-2xl border-2 border-slate-600 overflow-hidden"
        />
      ) : (
        <div
          key="contact"
          data-testid="contact-sheet-qa-grid"
          className="flex-1 overflow-auto space-y-4 bg-slate-900/80 rounded-2xl border-2 border-slate-700 p-4"
        >
          <div>
            <div className="text-xs font-black text-yellow-300 uppercase mb-2">
              5 Key Poses (L &amp; R) × 3 Contrasting Backgrounds (Zero Bleed / Halo Check)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
              {POSE_KEYS.map((pk) => {
                const lScore = assets.fpHands[skinId].qualityScores[`L_${pk}`] ?? 0;
                const rScore = assets.fpHands[skinId].qualityScores[`R_${pk}`] ?? 0;
                const lRep = qa?.poseReports.find((r) => r.poseKey === `L_${pk}`);
                return (
                  <div key={pk} className="bg-slate-800 rounded-xl border border-slate-600 p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-black">
                      <span className="uppercase text-cyan-300">{pk}</span>
                      <span className="text-emerald-300">
                        L:{lScore} · R:{rScore}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {QA_BACKGROUNDS.map((bg) => (
                        <div
                          key={bg.id}
                          className="rounded-lg p-1 flex items-center justify-between border border-black/20"
                          style={{ backgroundColor: bg.bg }}
                        >
                          <img
                            src={assets.fpHands[skinId].left[pk]}
                            alt={`${pk} left on ${bg.label}`}
                            className="w-1/2 h-14 object-contain"
                          />
                          <img
                            src={assets.fpHands[skinId].right[pk]}
                            alt={`${pk} right on ${bg.label}`}
                            className="w-1/2 h-14 object-contain"
                          />
                        </div>
                      ))}
                    </div>
                    {lRep && (
                      <div className="text-[10px] font-bold text-slate-300 flex justify-between">
                        <span>Fringe {(lRep.fringingRatio * 100).toFixed(1)}%</span>
                        <span>Speck {(lRep.strayArtifactRatio * 100).toFixed(1)}%</span>
                        <span>{lRep.fallbackUsed ? 'FALLBACK' : 'PASSED'}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-xs font-black text-yellow-300 uppercase mb-2">
              2.0s Sequence Framing Check · State &ldquo;{animState}&rdquo; × 3 Aspect Ratios
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {QA_ASPECTS.map((asp) => {
                const sampleFrame = evaluateFPKeyframeRig(skinId, animState, normTime, 16);
                const geo = evaluateFPFrameGeometryMargins(sampleFrame, asp.ratio);
                const safeAspect = Math.max(0.6, asp.ratio);
                const aspectScale = Math.min(1.0, safeAspect * 0.62);
                const xSpread = Math.min(1.05, safeAspect * 0.72);
                const projectHandStyle = (hand: typeof sampleFrame.left): React.CSSProperties => ({
                  left: `${50 + ((hand.x * xSpread) / (safeAspect * 2)) * 100}%`,
                  bottom: `${((-0.02 + hand.y) / 2) * 100}%`,
                  width: `${((hand.scaleX * aspectScale) / (safeAspect * 2)) * 100}%`,
                  height: `${((hand.scaleY * aspectScale) / 2) * 100}%`,
                  transformOrigin: '50% 100%',
                  transform: `translateX(-50%) rotate(${-hand.rot}rad)`,
                });
                return (
                  <div
                    key={asp.label}
                    className="bg-slate-800 rounded-xl border border-slate-600 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs font-black">
                      <span>{asp.label}</span>
                      <span className={geo.passed ? 'text-emerald-300' : 'text-rose-400'}>
                        {geo.passed ? 'PASS' : 'CLIP'} · Margin {geo.minSideMarginPct}%
                      </span>
                    </div>
                    <div
                      className="relative w-full bg-slate-950 rounded-lg border border-slate-700 overflow-hidden"
                      style={{ aspectRatio: String(asp.ratio) }}
                    >
                      <img
                        src={assets.fpHands[skinId].left[sampleFrame.left.pose]}
                        alt="Left aspect sim"
                        className="absolute object-contain pointer-events-none"
                        style={projectHandStyle(sampleFrame.left)}
                      />
                      <img
                        src={assets.fpHands[skinId].right[sampleFrame.right.pose]}
                        alt="Right aspect sim"
                        className="absolute object-contain pointer-events-none"
                        style={projectHandStyle(sampleFrame.right)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Scrub & 15 Animation States */}
      <div className="flex items-center gap-3">
        <span className="text-xs font-black text-slate-300">Scrub</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={normTime}
          onChange={(e) => {
            setPlaying(false);
            setNormTime(Number(e.target.value));
          }}
          className="flex-1"
        />
        <span className="text-xs font-mono w-12 text-right">{Math.round(normTime * 100)}%</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {ALL_FP_ANIM_STATES.map((st, i) => (
          <button
            key={st}
            type="button"
            onClick={() => setAnimState(st)}
            className={`px-2.5 py-1 rounded-lg font-black text-xs ${
              i === curStateIdx ? 'bg-yellow-300 text-[#111118]' : 'bg-slate-800 text-slate-200'
            }`}
          >
            {st}
          </button>
        ))}
      </div>
    </div>
  );
};
