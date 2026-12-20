import React from 'react';
import { GameAssets } from '../assets/assetLoader';
import { formatPlayerName, normalizeSkinId } from '../game/constants';
import { PlayerProfile } from '../types/game';
import { Settings, Volume2, VolumeX, User, PlusCircle, KeyRound, Crosshair } from 'lucide-react';
import { soundEngine } from '../audio/soundEngine';
import { CharacterFaceIcon } from './CharacterFaceIcon';

interface MainMenuProps {
  profile: PlayerProfile;
  assets: GameAssets;
  muted: boolean;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onOpenProfile: () => void;
  onCreateRoom: () => void;
  onStartTraining: () => void;
  onEnterRoomCode: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  profile,
  assets,
  muted,
  onToggleMute,
  onOpenSettings,
  onOpenProfile,
  onCreateRoom,
  onStartTraining,
  onEnterRoomCode,
}) => {
  const displayName = formatPlayerName(profile.name, 0);
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-3 sm:p-8 [@media(max-height:540px)]:p-3">
      {/* Top Bar: Profile Badge & Utility Controls */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto manga-panel-dark px-3 py-1.5 sm:px-3.5 sm:py-2 [@media(max-height:540px)]:px-2.5 [@media(max-height:540px)]:py-1 rounded-2xl flex items-center gap-2.5 sm:gap-3">
          <div className="w-9 h-9 sm:w-10 sm:h-10 [@media(max-height:540px)]:w-8 [@media(max-height:540px)]:h-8 bg-sky-200 rounded-xl border-2 border-[#111118] flex items-center justify-center overflow-hidden shrink-0">
            <CharacterFaceIcon skinId={normalizeSkinId(profile.skinId)} size={36} />
          </div>
          <div>
            <div className="text-[10px] font-black uppercase tracking-wider text-yellow-300">
              Active Fighter
            </div>
            <div className="font-black text-xs sm:text-sm text-white leading-tight">{displayName}</div>
          </div>
          <img
            src={assets.trophies[profile.trophyId]}
            alt="Safe Trophy"
            referrerPolicy="no-referrer"
            className="w-7 h-7 sm:w-8 sm:h-8 [@media(max-height:540px)]:w-6 [@media(max-height:540px)]:h-6 object-contain"
          />
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              soundEngine.play('uiClick');
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            className="manga-btn bg-white text-[#111118] w-10 h-10 sm:w-11 sm:h-11 [@media(max-height:540px)]:w-9 [@media(max-height:540px)]:h-9 rounded-xl flex items-center justify-center"
          >
            {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.play('uiClick');
              onOpenSettings();
            }}
            aria-label="Open Settings"
            className="manga-btn bg-yellow-300 text-[#111118] px-3 sm:px-3.5 h-10 sm:h-11 [@media(max-height:540px)]:h-9 [@media(max-height:540px)]:px-2.5 rounded-xl font-black text-sm flex items-center gap-1.5"
          >
            <Settings className="w-5 h-5" />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </div>
      </div>

      {/* Left-Anchored Title Lockup + Primary Buttons (leaves right/center 3D arena visible!) */}
      <div className="my-auto max-w-[460px] w-full pointer-events-auto flex flex-col gap-2 md:gap-3.5 [@media(max-height:540px)]:gap-2">
        {/* Bespoke Inline SVG Manga Title Emblem */}
        <div className="select-none">
          <svg
            viewBox="0 0 560 155"
            className="w-full max-w-[215px] md:max-w-[420px] [@media(max-height:540px)]:max-w-[220px] h-auto drop-shadow-[5px_5px_0_#111118]"
            aria-label="Safe Snatchers!"
          >
            <polygon
              points="16,20 538,8 548,96 24,116"
              fill="#facc15"
              stroke="#111118"
              strokeWidth="7"
              strokeLinejoin="round"
            />
            <polygon
              points="46,94 514,80 524,138 56,144"
              fill="#ef4444"
              stroke="#111118"
              strokeWidth="6"
              strokeLinejoin="round"
            />
            <text
              x="282"
              y="72"
              textAnchor="middle"
              fill="#ffffff"
              stroke="#111118"
              strokeWidth="10"
              paintOrder="stroke fill"
              fontFamily="Impact, Arial Black, sans-serif"
              fontSize="48"
              letterSpacing="2"
            >
              SAFE SNATCHERS!
            </text>
            <text
              x="284"
              y="122"
              textAnchor="middle"
              fill="#fef08a"
              stroke="#111118"
              strokeWidth="5"
              paintOrder="stroke fill"
              fontFamily="Impact, Arial Black, sans-serif"
              fontSize="24"
              letterSpacing="3"
            >
              CRACK · YOINK · ESCAPE!
            </text>
          </svg>
        </div>

        <div className="grid grid-cols-2 md:flex md:flex-col [@media(max-height:540px)]:grid [@media(max-height:540px)]:grid-cols-2 gap-2 md:gap-2.5 [@media(max-height:540px)]:gap-2 max-w-[440px]">
          <button
            type="button"
            data-start="true"
            onClick={() => {
              soundEngine.play('uiClick');
              onCreateRoom();
            }}
            className="manga-btn bg-yellow-300 text-[#111118] py-2 md:py-3.5 [@media(max-height:540px)]:py-2 px-3 md:px-5 rounded-2xl font-black text-sm md:text-2xl [@media(max-height:540px)]:text-sm flex items-center justify-between hover:bg-yellow-200"
          >
            <span className="flex items-center gap-1.5 md:gap-3 [@media(max-height:540px)]:gap-1.5">
              <PlusCircle className="w-4 h-4 md:w-7 md:h-7 [@media(max-height:540px)]:w-4 [@media(max-height:540px)]:h-4 text-emerald-700 shrink-0" />
              Create Room
            </span>
            <span className="bg-[#111118] text-yellow-300 px-1.5 md:px-2.5 [@media(max-height:540px)]:px-1.5 py-0.5 rounded-lg text-[9px] md:text-xs [@media(max-height:540px)]:text-[9px]">
              HOST
            </span>
          </button>

          <button
            type="button"
            data-testid="training-mode-btn"
            onClick={() => {
              soundEngine.play('uiClick');
              onStartTraining();
            }}
            className="manga-btn bg-emerald-300 text-[#111118] py-2 md:py-3 [@media(max-height:540px)]:py-2 px-3 md:px-5 rounded-2xl font-black text-sm md:text-xl [@media(max-height:540px)]:text-sm flex items-center justify-between hover:bg-emerald-200"
          >
            <span className="flex items-center gap-1.5 md:gap-3 [@media(max-height:540px)]:gap-1.5">
              <Crosshair className="w-4 h-4 md:w-6 md:h-6 [@media(max-height:540px)]:w-4 [@media(max-height:540px)]:h-4 text-emerald-900 shrink-0" />
              Training Mode
            </span>
            <span className="bg-[#111118] text-emerald-300 px-1.5 md:px-2 [@media(max-height:540px)]:px-1.5 py-0.5 rounded-lg text-[9px] md:text-xs [@media(max-height:540px)]:text-[9px]">
              BOTS
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.play('uiClick');
              onEnterRoomCode();
            }}
            className="manga-btn bg-cyan-300 text-[#111118] py-2 md:py-3 [@media(max-height:540px)]:py-2 px-3 md:px-5 rounded-2xl font-black text-sm md:text-xl [@media(max-height:540px)]:text-sm flex items-center justify-between hover:bg-cyan-200"
          >
            <span className="flex items-center gap-1.5 md:gap-3 [@media(max-height:540px)]:gap-1.5">
              <KeyRound className="w-4 h-4 md:w-6 md:h-6 [@media(max-height:540px)]:w-4 [@media(max-height:540px)]:h-4 text-indigo-700 shrink-0" />
              Join Code
            </span>
            <span className="hidden md:inline [@media(max-height:540px)]:hidden text-xs font-extrabold uppercase text-slate-700">
              Join Friends
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.play('uiClick');
              onOpenProfile();
            }}
            className="manga-btn bg-white text-[#111118] py-2 md:py-3 [@media(max-height:540px)]:py-2 px-3 md:px-5 rounded-2xl font-black text-sm md:text-xl [@media(max-height:540px)]:text-sm flex items-center justify-between hover:bg-amber-50"
          >
            <span className="flex items-center gap-1.5 md:gap-3 [@media(max-height:540px)]:gap-1.5">
              <User className="w-4 h-4 md:w-6 md:h-6 [@media(max-height:540px)]:w-4 [@media(max-height:540px)]:h-4 text-rose-500 shrink-0" />
              Profile
            </span>
            <span className="hidden md:inline [@media(max-height:540px)]:hidden text-xs font-extrabold uppercase text-slate-500">
              Skin & Trophy
            </span>
          </button>
        </div>
      </div>

      {/* Bottom Flat Control Hint */}
      <div className="text-center md:text-left">
        <span className="inline-block bg-[#111118]/80 text-white/95 px-3 py-1 rounded-lg text-[10px] sm:text-xs font-bold tracking-wide">
          Joystick / WASD Move · Swipe / Drag Look · Space Jump · F Punch/Grab · E Use Item
        </span>
      </div>
    </div>
  );
};
