import { MOVEMENT_CONFIG } from '../game/movement';
import { InputSample } from '../types/game';

export interface UnifiedInputCallbacks {
  onPunchOrGrab: () => void;
  onUseItem: () => void;
  onPauseToggle: () => void;
  onActivateAbility?: () => void;
}

export function processJoystickVector(
  rawX: number,
  rawZ: number,
  deadzone = MOVEMENT_CONFIG.joystickDeadzone,
  fullTiltThreshold = MOVEMENT_CONFIG.joystickFullTiltThreshold,
): { x: number; z: number; tilt: number } {
  const mag = Math.hypot(rawX, rawZ);
  if (mag <= deadzone) {
    return { x: 0, z: 0, tilt: 0 };
  }
  const span = Math.max(0.05, fullTiltThreshold - deadzone);
  const scaled = Math.min(1, (mag - deadzone) / span);
  return {
    x: (rawX / mag) * scaled,
    z: (rawZ / mag) * scaled,
    tilt: scaled,
  };
}

export class InputManager {
  private keys = new Set<string>();
  private yaw = 0;
  private pitch = 0;
  private seq = 0;
  private jumpQueued = false;
  private touchJumpHeld = false;
  private slideQueued = false;

  // Processed virtual joystick (-1..1, scaled to 100% at 85% physical tilt)
  private joyX = 0;
  private joyZ = 0;
  private joyRawTilt = 0;

  // Touch look tracking
  private lookTouchId: number | null = null;
  private lastLookX = 0;
  private lastLookY = 0;

  // Desktop mouse drag look
  private mouseDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;

  private callbacks: UnifiedInputCallbacks;
  private active = false;

  constructor(callbacks: UnifiedInputCallbacks) {
    this.callbacks = callbacks;
    this.bindWindowEvents();
  }

  public setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.clearAll();
    }
  }

  public setLookAngles(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = Math.max(-1.1, Math.min(1.1, pitch));
  }

  public nudgeLookAngles(dYaw: number, dPitch: number): void {
    let nextYaw = this.yaw + dYaw;
    while (nextYaw > Math.PI) nextYaw -= Math.PI * 2;
    while (nextYaw < -Math.PI) nextYaw += Math.PI * 2;
    this.yaw = nextYaw;
    this.pitch = Math.max(-1.1, Math.min(1.1, this.pitch + dPitch));
  }

  public getYaw(): number {
    return this.yaw;
  }

  public getPitch(): number {
    return this.pitch;
  }

  public setVirtualJoystick(rawNx: number, rawNz: number): void {
    const rawClampedX = Math.max(-1, Math.min(1, rawNx));
    const rawClampedZ = Math.max(-1, Math.min(1, rawNz));
    this.joyRawTilt = Math.min(1, Math.hypot(rawClampedX, rawClampedZ));
    const processed = processJoystickVector(rawClampedX, rawClampedZ);
    this.joyX = processed.x;
    this.joyZ = processed.z;
  }

  public triggerJumpDown(): void {
    this.jumpQueued = true;
    this.touchJumpHeld = true;
  }

  public triggerJumpUp(): void {
    this.touchJumpHeld = false;
  }

  public triggerJump(): void {
    this.jumpQueued = true;
  }

  public triggerSlide(): void {
    this.slideQueued = true;
  }

  public clearAll(): void {
    this.keys.clear();
    this.joyX = 0;
    this.joyZ = 0;
    this.joyRawTilt = 0;
    this.jumpQueued = false;
    this.touchJumpHeld = false;
    this.slideQueued = false;
    this.lookTouchId = null;
    this.mouseDragging = false;
  }

  public sampleInput(consumeOneShots = true): InputSample {
    let moveX = this.joyX;
    let moveZ = this.joyZ;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;

    const mag = Math.hypot(moveX, moveZ);
    if (mag > 1) {
      moveX /= mag;
      moveZ /= mag;
    }

    const keyMoving =
      this.keys.has('KeyW') ||
      this.keys.has('ArrowUp') ||
      this.keys.has('KeyS') ||
      this.keys.has('ArrowDown') ||
      this.keys.has('KeyA') ||
      this.keys.has('ArrowLeft') ||
      this.keys.has('KeyD') ||
      this.keys.has('ArrowRight');

    const sprint =
      ((this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && keyMoving) ||
      keyMoving ||
      this.joyRawTilt >= MOVEMENT_CONFIG.joystickFullTiltThreshold;

    const jumpHeld = this.touchJumpHeld || this.keys.has('Space');

    const sample: InputSample = {
      seq: ++this.seq,
      moveX,
      moveZ,
      yaw: this.yaw,
      pitch: this.pitch,
      jumpPressed: this.jumpQueued,
      jumpHeld,
      slidePressed: this.slideQueued,
      sprint,
    };

    if (consumeOneShots) {
      this.jumpQueued = false;
      this.slideQueued = false;
    }
    return sample;
  }

  public handleLookAreaTouchStart = (e: TouchEvent): void => {
    if (!this.active || this.lookTouchId !== null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.clientX >= window.innerWidth * 0.42) {
        this.lookTouchId = t.identifier;
        this.lastLookX = t.clientX;
        this.lastLookY = t.clientY;
        break;
      }
    }
  };

  public addLookDelta(dx: number, dy: number): void {
    this.yaw -= dx * 0.0065;
    this.pitch = Math.max(-1.05, Math.min(1.05, this.pitch - dy * 0.005));
  }

  public handleLookAreaTouchMove = (e: TouchEvent): void => {
    if (!this.active || this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.lookTouchId) {
        const dx = t.clientX - this.lastLookX;
        const dy = t.clientY - this.lastLookY;
        this.lastLookX = t.clientX;
        this.lastLookY = t.clientY;
        this.yaw -= dx * 0.0065;
        this.pitch = Math.max(-1.05, Math.min(1.05, this.pitch - dy * 0.005));
        break;
      }
    }
  };

  public handleLookAreaTouchEnd = (e: TouchEvent): void => {
    if (this.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.lookTouchId) {
        this.lookTouchId = null;
        break;
      }
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.active) {
        this.callbacks.onPauseToggle();
      }
      return;
    }
    if (!this.active) return;

    if (e.code === 'Space' && !e.repeat) {
      this.jumpQueued = true;
    }
    if ((e.code === 'KeyC' || e.code === 'ControlLeft') && !e.repeat) {
      this.slideQueued = true;
    }
    if (e.code === 'KeyF' && !e.repeat) {
      this.callbacks.onPunchOrGrab();
    }
    if (e.code === 'KeyE' && !e.repeat) {
      this.callbacks.onUseItem();
    }
    if (e.code === 'KeyR' && !e.repeat) {
      this.callbacks.onActivateAbility?.();
    }
    if (e.code === 'KeyQ' && !e.repeat) {
      this.yaw += 0.25;
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.active) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('button, input, select, [data-ui-interactive="true"]')) {
      return;
    }
    if (e.button === 0) {
      this.mouseDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    } else if (e.button === 2) {
      this.callbacks.onUseItem();
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.active) return;
    if (document.pointerLockElement) {
      this.yaw -= e.movementX * 0.0028;
      this.pitch = Math.max(-1.05, Math.min(1.05, this.pitch - e.movementY * 0.0024));
    } else if (this.mouseDragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.yaw -= dx * 0.0055;
      this.pitch = Math.max(-1.05, Math.min(1.05, this.pitch - dy * 0.0045));
    }
  };

  private onMouseUp = () => {
    this.mouseDragging = false;
  };

  private onBlur = () => {
    this.clearAll();
  };

  private onVisibilityChange = () => {
    if (document.hidden) this.clearAll();
  };

  private bindWindowEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }
}
