# Skyway Flight

[![make.fun](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)
[![Rank](https://make.fun/badge/best-flight-game-20261126-0057/Humaedi95/skyway-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)
[![Reward](https://make.fun/badge/best-flight-game-20261126-0057/Humaedi95/skyway-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)

A little flight game that runs entirely in your desktop browser from static
files — no network, no installs, no build step. Fly a red-and-white prop
plane over a green valley: take off from the runway, thread the orange
rings, watch your fuel, and bring her home in one piece.

## How to play

Serve the `game/` folder with any static server (or run `node serve.ts`
from the repo root) and open it in desktop Chrome.

- **↑ / W** — throttle up and take off, then pitch up
- **↓ / S** — pitch down
- **← → / A D** — bank and turn
- **Shift / Ctrl** — throttle up / down in the air
- **Mouse** — hold the button and steer with the cursor
- **P** — pause · **M** — mute · **R** — fly again after a crash

Fly through an orange ring for **+100 points** and a fuel top-up. Land
gently on the runway for **+250** and a full tank. Hit the terrain and you
lose a plane — three planes per flight.

## What is in the game

- A chase view over a living valley: patchwork fields, a winding river, a
  country road, a little hill town and mountain ridges on the horizon.
- Lit instruments: compass tape, airspeed and altitude tapes, an attitude
  ball, fuel and throttle bars, and a vertical-speed readout.
- Simple flight physics: lift, stall, sinking when slow, and a takeoff
  roll that needs real speed before the wing bites.
- Synthesised sound (WebAudio): engine drone, wind, ring chimes, landing
  fanfare and a crash thud. No audio files.

## Layout

- `game/index.html` — the page; everything else is a module under `game/src/`
- `game/src/main.js` — game loop and state machine (title, flying, paused, game over)
- `game/src/world.js` — deterministic valley: terrain, river, road, runway, rings, clouds
- `game/src/plane.js` — flight physics and ring detection
- `game/src/render.js` — sky, terrain, plane and HUD drawing
- `game/src/input.js` — keyboard and mouse
- `game/src/audio.js` — synthesised WebAudio sounds
- `main.ts` — the make.fun hand-in program (copies `game/` + `screenshots/`
  to the output directory and writes `dossier.json`)
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged

## License

MIT — see [LICENSE](LICENSE). © 2026 A HUMAEDI.
