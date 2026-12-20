import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GameAssets } from '../assets/assetLoader';
import {
  FPAnimState,
  FP_ANIM_SPECS,
  evaluateFPKeyframeRig,
} from '../assets/firstPersonSprites';
import {
  SKINS,
  TROPHIES,
  formatPlayerName,
  getCharacterAbilitySpec,
  getCharacterObjectiveSpec,
  getPlayerIdentityColor,
  normalizeSkinId,
} from '../game/constants';
import { detectSoftwareWebGL } from '../rendering/arenaScene';
import {
  Character3DAnimState,
  CharacterRig,
  createCharacterRig,
  updateCharacterRigAnimation,
} from '../rendering/character3D';
import { createContactShadowBlob } from '../rendering/toonMaterials';
import { PlayerProfile, SkinId } from '../types/game';
import { Check, Eye, RotateCw, Shield, Sparkles, Star, Target, X, Zap } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { CharacterFaceIcon } from './CharacterFaceIcon';

interface ProfileModalProps {
  profile: PlayerProfile;
  assets: GameAssets;
  onSave: (next: PlayerProfile) => void;
  onClose: () => void;
}

const PREVIEW_3D_STATES: Character3DAnimState[] = ['idle', 'run', 'victory'];
const PREVIEW_1P_STATES: Array<{ state: FPAnimState; label: string }> = [
  { state: 'run', label: 'Run' },
  { state: 'sprint', label: 'Sprint' },
  { state: 'jump', label: 'Jump' },
  { state: 'itemThrow', label: 'Item Use' },
];

const Turntable3DPreview: React.FC<{
  skinId: SkinId;
  animState: Character3DAnimState;
  spinBoost: number;
}> = ({ skinId, animState, spinBoost }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const rigRef = useRef<CharacterRig | null>(null);
  const animStateRef = useRef<Character3DAnimState>(animState);
  animStateRef.current = animState;
  const spinOffsetRef = useRef(0);
  spinOffsetRef.current = spinBoost * Math.PI * 0.5;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let frameId = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    const isSoftwareGl = detectSoftwareWebGL();

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'low-power',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.setSize(220, 220);
      container.innerHTML = '';
      container.appendChild(renderer.domElement);
    } catch {
      setWebglFailed(true);
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 30);
    camera.position.set(0, 1.32, 3.2);
    camera.lookAt(0, 0.96, 0);

    const hemi = new THREE.HemisphereLight(0xffffff, 0x3b2f5a, 1.15);
    const key = new THREE.DirectionalLight(0xfff3d6, 1.35);
    key.position.set(3, 5, 4);
    const rim = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rim.position.set(-3, 3, -3);
    scene.add(hemi, key, rim);

    const rig = createCharacterRig(skinId, getPlayerIdentityColor(0));
    const shadow = createContactShadowBlob(0.75);
    rig.root.add(shadow);
    scene.add(rig.root);
    rigRef.current = rig;

    let lastTime = performance.now();
    let swayTime = 0;

    const afterDraw = (cb: () => void) => {
      const gl = renderer!.getContext() as WebGL2RenderingContext;
      if (!gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    const tick = () => {
      if (disposed || !renderer) return;
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      swayTime += dt;
      rig.root.rotation.y = Math.sin(swayTime * 1.15) * 0.48 + spinOffsetRef.current;
      updateCharacterRigAnimation(
        rig,
        animStateRef.current,
        dt,
        animStateRef.current === 'run' ? 16 : 0,
      );

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    if (isSoftwareGl) frameId = window.setTimeout(tick, 16);
    else frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      rigRef.current = null;
      renderer?.dispose();
    };
  }, [skinId]);

  if (webglFailed) {
    return (
      <div className="w-[220px] h-[220px] flex items-center justify-center">
        <CharacterFaceIcon skinId={skinId} size={140} />
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      data-testid="profile-3d-preview"
      className="w-[220px] h-[220px] flex items-center justify-center"
    />
  );
};

const FirstPersonAnimPreview: React.FC<{
  assets: GameAssets;
  skinId: SkinId;
  fpState: FPAnimState;
}> = ({ assets, skinId, fpState }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const handSet = assets.fpHands[skinId];
    const poses = ['relaxed', 'open_palm', 'fist', 'grab_claw', 'wand_hold'] as const;
    const leftImgs: Record<string, HTMLImageElement> = {};
    const rightImgs: Record<string, HTMLImageElement> = {};
    for (const pose of poses) {
      const l = new Image();
      l.src = handSet.left[pose];
      leftImgs[pose] = l;
      const r = new Image();
      r.src = handSet.right[pose];
      rightImgs[pose] = r;
    }

    const spec = FP_ANIM_SPECS[fpState];
    const speed = fpState === 'sprint' || fpState === 'carrySprint' ? 18 : 16;
    const start = performance.now();

    const drawArm = (
      img: HTMLImageElement | undefined,
      arm: { x: number; y: number; rot: number; scaleX: number; scaleY: number },
    ) => {
      if (!img || !img.complete || img.naturalWidth === 0) return;
      const cx = canvas.width * (0.5 + arm.x * 0.42);
      const cy = canvas.height - arm.y * (canvas.height * 0.48);
      const w = arm.scaleX * 110;
      const h = arm.scaleY * 110;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-arm.rot);
      ctx.drawImage(img, -w * 0.5, -h, w, h);
      ctx.restore();
    };

    const timer = window.setInterval(() => {
      const elapsed = (performance.now() - start) / 1000;
      const norm = (elapsed / spec.durationSec) % 1;
      const rigFrame = evaluateFPKeyframeRig(skinId, fpState, norm, speed);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawArm(leftImgs[rigFrame.left.pose], rigFrame.left);
      drawArm(rightImgs[rigFrame.right.pose], rigFrame.right);
    }, 33);

    return () => {
      window.clearInterval(timer);
    };
  }, [assets, skinId, fpState]);

  return (
    <canvas
      ref={canvasRef}
      width={220}
      height={220}
      data-testid="profile-1p-preview"
      className="w-[220px] h-[220px]"
    />
  );
};

export const ProfileModal: React.FC<ProfileModalProps> = ({
  profile,
  assets,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<PlayerProfile>(() => ({
    ...profile,
    skinId: normalizeSkinId(profile.skinId),
  }));
  const [previewMode, setPreviewMode] = useState<'3d' | '1p'>('3d');
  const [animIdx, setAnimIdx] = useState(0);
  const [fpIdx, setFpIdx] = useState(0);
  const [spinBoost, setSpinBoost] = useState(0);

  const activeTrophyMeta = TROPHIES.find((t) => t.id === draft.trophyId) ?? TROPHIES[0];
  const activeObjSpec = getCharacterObjectiveSpec(draft.skinId);
  const activeAbilitySpec = getCharacterAbilitySpec(draft.skinId);
  const active3DState = PREVIEW_3D_STATES[animIdx % PREVIEW_3D_STATES.length];
  const activeFPState = PREVIEW_1P_STATES[fpIdx % PREVIEW_1P_STATES.length];

  const handleConfirm = () => {
    soundEngine.play('uiClick');
    onSave({
      ...draft,
      skinId: normalizeSkinId(draft.skinId),
      name: draft.name.trim().slice(0, 16),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-3 sm:p-6"
      role="dialog"
      aria-label="Player Profile"
    >
      <div className="manga-panel w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden rounded-2xl p-4 sm:p-5">
        <div className="shrink-0 flex items-center justify-between border-b-4 border-[#111118] pb-2.5 mb-3">
          <h2 className="manga-title-text text-2xl sm:text-3xl text-yellow-400">FIGHTER PROFILE</h2>
          <button
            type="button"
            onClick={() => {
              soundEngine.play('uiClick');
              onClose();
            }}
            aria-label="Close Profile"
            className="manga-btn bg-rose-500 text-white px-3 py-1.5 rounded-xl font-black flex items-center gap-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Left: Name + Rotating 3D Model + 1P Animations Preview */}
          <div className="md:col-span-5 flex flex-col gap-3">
            <div>
              <label
                htmlFor="profile-name-input"
                className="block font-black text-xs uppercase tracking-wider mb-1 text-slate-800"
              >
                Player Name
              </label>
              <input
                id="profile-name-input"
                type="text"
                maxLength={16}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Player 1"
                className="w-full px-3 py-2 bg-white border-3 border-[#111118] rounded-xl font-black text-lg text-[#111118] focus:outline-none focus:ring-2 focus:ring-yellow-400"
              />
            </div>

            <div className="bg-sky-100 border-3 border-[#111118] rounded-2xl p-3 flex flex-col items-center relative halftone-bg">
              <div className="flex items-center justify-between w-full gap-2 mb-1">
                <span className="bg-yellow-300 border-2 border-[#111118] px-2.5 py-0.5 rounded-lg font-black text-xs truncate">
                  {formatPlayerName(draft.name, 0)}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="toggle-1p-preview-btn"
                    onClick={() => {
                      soundEngine.play('uiClick');
                      setPreviewMode((m) => (m === '3d' ? '1p' : '3d'));
                    }}
                    className={`manga-btn px-2.5 py-1 rounded-lg font-black text-xs flex items-center gap-1 ${
                      previewMode === '1p' ? 'bg-violet-300 text-[#111118]' : 'bg-white text-[#111118]'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {previewMode === '3d' ? 'Preview 1P' : '3D Model'}
                  </button>
                  {previewMode === '3d' && (
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.play('uiClick');
                        setSpinBoost((n) => n + 1);
                        setAnimIdx((i) => (i + 1) % PREVIEW_3D_STATES.length);
                      }}
                      aria-label="Cycle 3D Pose"
                      className="manga-btn bg-white px-2 py-1 rounded-lg font-black text-xs flex items-center gap-1"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      {active3DState.toUpperCase()}
                    </button>
                  )}
                </div>
              </div>

              {previewMode === '3d' ? (
                <Turntable3DPreview
                  skinId={draft.skinId}
                  animState={active3DState}
                  spinBoost={spinBoost}
                />
              ) : (
                <div className="flex flex-col items-center">
                  <FirstPersonAnimPreview
                    assets={assets}
                    skinId={draft.skinId}
                    fpState={activeFPState.state}
                  />
                  <div className="flex items-center gap-1.5 mt-1">
                    {PREVIEW_1P_STATES.map((st, idx) => (
                      <button
                        key={st.state}
                        type="button"
                        onClick={() => {
                          soundEngine.play('uiClick');
                          setFpIdx(idx);
                        }}
                        className={`manga-btn px-2 py-0.5 rounded-lg font-black text-[11px] ${
                          fpIdx === idx ? 'bg-yellow-300' : 'bg-white'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-2 flex items-center gap-2 bg-white border-2 border-[#111118] px-3 py-1 rounded-xl">
                <img
                  src={assets.trophies[draft.trophyId]}
                  alt={activeTrophyMeta.name}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 object-contain"
                />
                <div className="text-left">
                  <div className="text-[10px] font-black uppercase text-slate-500">Safe Trophy</div>
                  <div className="text-xs font-black text-[#111118]">{activeTrophyMeta.name}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Trophy Selection + Minimalist SVG Face Character Grid */}
          <div className="md:col-span-7 flex flex-col gap-4">
            <div>
              <div className="font-black text-xs uppercase tracking-wider mb-2 text-slate-800">
                Choose Your Safe Trophy
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {TROPHIES.map((t) => {
                  const selected = draft.trophyId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        soundEngine.play('uiClick');
                        setDraft({ ...draft, trophyId: t.id });
                      }}
                      className={`manga-btn p-2 rounded-xl flex items-center gap-2 text-left ${
                        selected ? 'bg-yellow-300' : 'bg-white hover:bg-amber-50'
                      }`}
                    >
                      <img
                        src={assets.trophies[t.id]}
                        alt={t.name}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 object-contain shrink-0"
                      />
                      <span className="font-black text-xs leading-tight">{t.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="font-black text-xs uppercase tracking-wider mb-2 text-slate-800">
                Select Fighter
              </div>
              <div className="grid grid-cols-4 gap-2.5">
                {SKINS.map((s, idx) => {
                  const selected = draft.skinId === s.id;
                  const spec = getCharacterObjectiveSpec(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      data-testid={`skin-btn-${s.id}`}
                      aria-label={`Select Fighter ${idx + 1} - ${spec.ultName}`}
                      onClick={() => {
                        soundEngine.play('uiClick');
                        setDraft({ ...draft, skinId: s.id });
                      }}
                      className={`manga-btn p-2 rounded-2xl flex flex-col items-center justify-center transition-transform ${
                        selected
                          ? 'bg-cyan-300 ring-4 ring-yellow-300 scale-105'
                          : 'bg-white hover:bg-sky-50'
                      }`}
                    >
                      <CharacterFaceIcon skinId={s.id} size={52} />
                      <div className="mt-1 flex items-center gap-0.5">
                        {[1, 2, 3].map((st) => (
                          <Star
                            key={st}
                            className={`w-2.5 h-2.5 ${
                              st <= spec.tier ? 'fill-amber-400 text-[#111118]' : 'text-slate-300'
                            }`}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Fighter Ability + Passive + Objective + Ultimate Kit */}
              <div
                data-testid="profile-fighter-kit"
                className="mt-3 bg-purple-50 border-3 border-[#111118] rounded-2xl p-3 space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="bg-cyan-50 border-2 border-[#111118] rounded-xl p-2">
                    <div className="flex items-center justify-between gap-1 text-[11px] font-black text-cyan-800 uppercase">
                      <span className="flex items-center gap-1">
                        <Zap className="w-3.5 h-3.5 shrink-0" />
                        {activeAbilitySpec.name}
                      </span>
                      <span className="bg-cyan-200 border border-[#111118] px-1.5 py-0.5 rounded text-[9px]">
                        {activeAbilitySpec.cooldownSec}s CD
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-slate-800 mt-0.5 leading-snug">
                      {activeAbilitySpec.description}
                    </div>
                  </div>

                  <div className="bg-emerald-50 border-2 border-[#111118] rounded-xl p-2">
                    <div className="flex items-center gap-1 text-[11px] font-black text-emerald-800 uppercase">
                      <Shield className="w-3.5 h-3.5 shrink-0" />
                      Passive: {activeAbilitySpec.passiveName}
                    </div>
                    <div className="text-[11px] font-bold text-slate-800 mt-0.5 leading-snug">
                      {activeAbilitySpec.passiveDescription}
                    </div>
                  </div>
                </div>

                <div className="pt-1 border-t-2 border-purple-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-black text-purple-800 uppercase">
                    <Target className="w-4 h-4 shrink-0" />
                    Objective: {activeObjSpec.name}
                  </div>
                  <div className="flex items-center gap-0.5 text-[10px] font-black text-amber-700 bg-yellow-200 border border-[#111118] px-2 py-0.5 rounded-lg">
                    Tier {activeObjSpec.tier}/3
                  </div>
                </div>
                <div className="text-xs font-bold text-slate-800">{activeObjSpec.description}</div>

                <div className="pt-1.5 border-t-2 border-purple-200">
                  <div className="flex items-center gap-1.5 text-xs font-black text-rose-700 uppercase">
                    <Sparkles className="w-4 h-4 shrink-0" />
                    Ultimate: {activeObjSpec.ultName}
                  </div>
                  <div className="text-xs font-bold text-slate-700 mt-0.5">
                    {activeObjSpec.ultDescription}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        </div>

        <div className="shrink-0 mt-3 pt-2.5 border-t-3 border-[#111118] flex justify-end gap-3">
          <button
            type="button"
            onClick={handleConfirm}
            className="manga-btn bg-emerald-400 text-[#111118] px-6 py-2 rounded-xl font-black text-base flex items-center gap-2"
          >
            <Check className="w-5 h-5" />
            Save Profile
          </button>
        </div>
      </div>
    </div>
  );
};
