import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { LOCKPICK_CONFIG } from '../game/constants';
import { computeLockpickIndicatorPct, computeLockpickZones, evaluateLockpickHit } from '../game/rules';
import {
  LockpickDebugInfo,
  LockpickProgressCache,
  LockpickZoneBounds,
  SkinId,
} from '../types/game';
import { Sparkles } from 'lucide-react';

interface LockpickMinigameProps {
  safeOwnerId: string;
  safeOwnerName: string;
  skinId: SkinId;
  mode?: 'lockpick' | 'security_override';
  pinsRequired?: number;
  initialCache: LockpickProgressCache | null;
  pickTriggerRef?: React.MutableRefObject<((eventTimeMs: number) => void) | null>;
  onProgressChange?: (progress: {
    pinsCleared: number;
    zoneBounds: LockpickZoneBounds;
  }) => void;
  onDebugSample?: (info: LockpickDebugInfo) => void;
  onComplete: (success: boolean) => void;
}

function normalizeEventTimeMs(rawTs: number | undefined): number {
  const now = performance.now();
  if (typeof rawTs === 'number' && Number.isFinite(rawTs) && Math.abs(now - rawTs) < 5000) {
    return rawTs;
  }
  return now;
}

export const LockpickMinigame: React.FC<LockpickMinigameProps> = ({
  safeOwnerId,
  safeOwnerName,
  skinId,
  mode = 'lockpick',
  pinsRequired,
  initialCache,
  pickTriggerRef,
  onProgressChange,
  onDebugSample,
  onComplete,
}) => {
  const isOverride = mode === 'security_override';
  const totalPins = Math.max(1, pinsRequired ?? (isOverride ? 1 : LOCKPICK_CONFIG.pinsCount));
  const canResume = Boolean(
    !isOverride &&
      initialCache &&
      initialCache.safeOwnerId === safeOwnerId &&
      initialCache.expiresAtMs > performance.now(),
  );

  const [pinsCleared, setPinsCleared] = useState<number>(() =>
    canResume ? initialCache!.pinsCleared : 0,
  );
  const [zoneData, setZoneData] = useState<{
    bounds: LockpickZoneBounds;
    sweepDurationSec: number;
  }>(() => {
    const computed = computeLockpickZones({ skinId });
    if (canResume && initialCache?.zoneBounds) {
      return { bounds: initialCache.zoneBounds, sweepDurationSec: computed.sweepDurationSec };
    }
    return computed;
  });

  const [needlePct, setNeedlePct] = useState(0);
  const [feedback, setFeedback] = useState<{
    text: string;
    tone: 'perfect' | 'hit' | 'miss';
  } | null>(null);
  const [pinShakeKey, setPinShakeKey] = useState(0);

  const startTimeRef = useRef<number>(performance.now());
  const resolvedRef = useRef(false);
  const pinsClearedRef = useRef(pinsCleared);
  pinsClearedRef.current = pinsCleared;
  const zoneDataRef = useRef(zoneData);
  zoneDataRef.current = zoneData;

  useEffect(() => {
    onProgressChange?.({
      pinsCleared,
      zoneBounds: zoneData.bounds,
    });
  }, [pinsCleared, zoneData.bounds, onProgressChange]);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (resolvedRef.current) return;
      const elapsedMs = performance.now() - startTimeRef.current;
      const pct = computeLockpickIndicatorPct(elapsedMs, zoneDataRef.current.sweepDurationSec);
      setNeedlePct(pct);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const handleHitAttempt = useCallback(
    (rawTimeStamp?: number) => {
      if (resolvedRef.current) return;
      const hitAtMs = normalizeEventTimeMs(rawTimeStamp);
      const rawElapsed = hitAtMs - startTimeRef.current;
      const compensatedElapsed = Math.max(0, rawElapsed - LOCKPICK_CONFIG.inputLatencyOffsetMs);
      const sweepSec = zoneDataRef.current.sweepDurationSec;
      const bounds = zoneDataRef.current.bounds;

      const rawPosPct = computeLockpickIndicatorPct(rawElapsed, sweepSec);
      const compensatedPosPct = computeLockpickIndicatorPct(compensatedElapsed, sweepSec);
      const result = evaluateLockpickHit(compensatedPosPct, bounds);

      onDebugSample?.({
        hitAtMs,
        rawPosPct,
        compensatedPosPct,
        sweetStartPct: bounds.sweetStartPct,
        sweetEndPct: bounds.sweetEndPct,
        graceLeftPct: bounds.graceLeftPct,
        graceRightPct: bounds.graceRightPct,
        perfectStartPct: bounds.perfectStartPct,
        perfectEndPct: bounds.perfectEndPct,
        result,
      });

      if (result === 'miss') {
        // Miss NEVER resets progress: small clunk + pin shake + unlimited attempts
        soundEngine.play('lockpickClunk');
        setPinShakeKey((k) => k + 1);
        setFeedback({ text: 'CLUNK! TRY AGAIN', tone: 'miss' });
        return;
      }

      if (result === 'perfect') {
        soundEngine.play('lockpickPerfect');
        try {
          navigator.vibrate?.([20, 20, 35]);
        } catch {
          // ignore vibrate unsupported
        }
        resolvedRef.current = true;
        setPinsCleared(totalPins);
        setFeedback({
          text: isOverride ? 'SECURITY OVERRIDDEN!' : 'GREEN ZONE! UNLOCKED!',
          tone: 'perfect',
        });
        soundEngine.play('lockpickWin');
        window.setTimeout(() => {
          onComplete(true);
        }, 120);
        return;
      }

      // Gold sweet zone clears 1 pin
      const nextPins = pinsClearedRef.current + 1;
      soundEngine.play('lockpickTick');
      try {
        navigator.vibrate?.(18);
      } catch {
        // ignore
      }

      if (nextPins >= totalPins) {
        resolvedRef.current = true;
        setPinsCleared(totalPins);
        setFeedback({
          text: isOverride
            ? 'SECURITY LOCK CLEARED!'
            : `ALL ${totalPins} PINS SET! UNLOCKED!`,
          tone: 'hit',
        });
        soundEngine.play('lockpickWin');
        window.setTimeout(() => {
          onComplete(true);
        }, 120);
        return;
      }

      setPinsCleared(nextPins);
      const nextZone = computeLockpickZones({ skinId });
      setZoneData(nextZone);
      setFeedback({
        text: `PIN ${nextPins} SET!`,
        tone: 'hit',
      });
    },
    [isOverride, totalPins, skinId, onDebugSample, onComplete],
  );

  useEffect(() => {
    if (pickTriggerRef) {
      pickTriggerRef.current = handleHitAttempt;
      return () => {
        pickTriggerRef.current = null;
      };
    }
  }, [pickTriggerRef, handleHitAttempt]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Space' || e.code === 'KeyE' || e.code === 'KeyF') {
        e.preventDefault();
        handleHitAttempt(e.timeStamp);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleHitAttempt]);

  const { bounds } = zoneData;
  const activePinIdx = Math.min(totalPins - 1, pinsCleared);

  return (
    <div
      data-testid="lockpick-overlay"
      className="fixed inset-0 z-30 pointer-events-none flex flex-col items-center justify-center p-4"
      role="dialog"
      aria-label={isOverride ? 'Security Lock Override' : 'Lockpick Minigame'}
    >
      {/* Right-half quick tap zone (ACTION/PICK button at z-40 sits above this cleanly) */}
      <div
        data-testid="lockpick-right-tap-zone"
        onPointerDown={(e) => {
          e.stopPropagation();
          handleHitAttempt(e.timeStamp);
        }}
        className="fixed top-0 right-0 bottom-0 w-1/2 pointer-events-auto touch-none"
        aria-hidden="true"
      />

      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="relative z-10 pointer-events-auto manga-panel w-full max-w-sm rounded-2xl p-4 sm:p-5 text-center shadow-[6px_6px_0_#111118]"
      >
        <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-slate-600 mb-1">
          <span>
            {isOverride
              ? `Security Override — ${safeOwnerName}'s Safe`
              : `Picking ${safeOwnerName}'s Safe`}
          </span>
        </div>

        {/* Pin Indicators */}
        <div className="flex items-center justify-center gap-3 my-2">
          {Array.from({ length: totalPins }, (_, idx) => {
            const cleared = idx < pinsCleared;
            const current = idx === activePinIdx;
            return (
              <div
                key={cleared ? `c-${idx}` : `p-${idx}-${current ? pinShakeKey : 0}`}
                data-testid={`lockpick-pin-${idx}`}
                className={`w-12 h-11 rounded-xl border-3 border-[#111118] flex flex-col items-center justify-center font-black transition-transform ${
                  cleared
                    ? 'bg-emerald-400 text-[#111118] -translate-y-1'
                    : current
                      ? 'bg-yellow-300 text-[#111118] scale-105 animate-pulse'
                      : 'bg-slate-200 text-slate-500'
                }`}
              >
                <span className="text-[10px] leading-none">PIN {idx + 1}</span>
                <span className="text-xs leading-tight">{cleared ? 'SET' : current ? 'GO' : '--'}</span>
              </div>
            );
          })}
        </div>

        <h3 className="manga-title-text text-xl sm:text-2xl text-yellow-400 mt-1 mb-2 flex items-center justify-center gap-1.5">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          {isOverride ? 'HIT GOLD OR GREEN TO UNLOCK!' : 'GOLD 3x OR GREEN ONCE!'}
        </h3>

        {/* Timestamp-driven sweep bar */}
        <div
          data-testid="lockpick-bar"
          className="relative h-11 bg-slate-900 border-3 border-[#111118] rounded-xl overflow-hidden mb-3"
        >
          {/* 90ms Grace outer margin */}
          <div
            className="absolute top-0 bottom-0 bg-amber-300/35"
            style={{
              left: `${bounds.graceLeftPct}%`,
              width: `${Math.max(0, bounds.graceRightPct - bounds.graceLeftPct)}%`,
            }}
          />
          {/* Sweet Zone */}
          <div
            data-testid="lockpick-sweet-zone"
            className="absolute top-0 bottom-0 bg-yellow-400 border-x-2 border-[#111118]"
            style={{
              left: `${bounds.sweetStartPct}%`,
              width: `${Math.max(0, bounds.sweetEndPct - bounds.sweetStartPct)}%`,
            }}
          />
          {/* 12% PERFECT center zone */}
          <div
            data-testid="lockpick-perfect-zone"
            className="absolute top-0 bottom-0 bg-emerald-400 border-x-2 border-[#111118]"
            style={{
              left: `${bounds.perfectStartPct}%`,
              width: `${Math.max(0, bounds.perfectEndPct - bounds.perfectStartPct)}%`,
            }}
          />
          {/* Sweeping Indicator */}
          <div
            data-testid="lockpick-needle"
            className="absolute top-0 bottom-0 w-2.5 bg-rose-500 border-2 border-white -translate-x-1/2 shadow"
            style={{ left: `${needlePct}%` }}
          />
        </div>

        {feedback && (
          <div
            data-testid="lockpick-feedback"
            className={`mb-2.5 py-1 px-2.5 rounded-lg border-2 border-[#111118] font-black text-xs ${
              feedback.tone === 'perfect'
                ? 'bg-emerald-400 text-[#111118]'
                : feedback.tone === 'hit'
                  ? 'bg-yellow-300 text-[#111118]'
                  : 'bg-rose-500 text-white'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <button
          type="button"
          data-testid="lockpick-pick-btn"
          onPointerDown={(e) => {
            e.stopPropagation();
            handleHitAttempt(e.timeStamp);
          }}
          className="manga-btn w-full bg-emerald-400 text-[#111118] py-3 rounded-xl font-black text-xl touch-none"
        >
          {isOverride ? 'OVERRIDE LOCK!' : `PICK! (PIN ${Math.min(totalPins, pinsCleared + 1)}/${totalPins})`}
        </button>
        <div className="mt-1.5 text-[10px] font-black text-slate-600">
          {isOverride
            ? 'Clear security lock to keep damaging this vault · Or use Crowbar / Blowtorch / EMP!'
            : 'Move away or jump to pause (keeps lockpick for 3s) · Green unlocks instantly'}
        </div>
      </div>
    </div>
  );
};
