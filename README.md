# Safe Snatchers!

A mobile-first, real-time multiplayer first-person PvP heist game built with Three.js, React, PeerJS (WebRTC), and Web Audio.

## Features
- **Chaotic Kids-Manga 3D Arena**: Billboarded players (multi-angle directional sprites), safes, breaking item crates, props, and comic FX (`POW!`, `BAM!`, `YOINK!`).
- **Host-Authoritative PeerJS Multiplayer**: Create a room with a short shareable code, configure match length (3/5/8/12 min), item frequency, max players (2–8), safe toughness, objective mode, and optional practice bots.
- **10 Heist & PvP Items**: Lockpick Set (tap-timing minigame), Thunder Hammer, Dynamite Bundle, Stethoscope, Banana Peel, Rocket Sneakers, Smoke Bomb, Glue Gun, Decoy Dummy, and Bubble Shield.
- **5 Balanced Secret Objectives**: Safecracker, Master Thief, Item Assassin, Trophy Hunter, and Interceptor.
- **Mobile-First Controls + Desktop Support**:
  - **Touch**: Left virtual joystick, right-half swipe-to-look, smart `PUNCH` / glowing `GRAB` button, `JUMP`, `SLIDE`, and `ITEM` slot (all customizable in Settings!).
  - **Desktop**: `WASD` / Arrow keys move, click-drag mouse to look, `Space` jump, `C`/`Ctrl` slide, `F` punch/grab, `E` or right-click use item, `Esc`/`P` pause.

## Running Locally
```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser (or append `?autostart=1` to jump directly into an arena match).

## Running Unit Tests
```bash
npx --yes tsx --test src/game/rules.test.ts
```
