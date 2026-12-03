# APEX VELOCITY GP

[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/syamscelot1/apex-velocity-gp/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/syamscelot1/apex-velocity-gp/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000)

A complete original 3D racing game for the **make.fun "Make the best racing game"** bounty. It runs offline in a desktop browser from static files — no network requests, no build step — and is played with keyboard and mouse.

**Three circuits. Four cars. Eight racers. One champion.**

## Play

```sh
node serve.ts        # serves game/ on http://localhost:8080
```

Open `http://localhost:8080` in a desktop browser. No install, no network.

## The game

- **3 tracks, each recognisable at a glance**
  - **Solar Coast Circuit** — fast coastal sweeps, clear day, sea + cliffs
  - **Neon City GP** — tight 90° street circuit, dusk, neon towers, wet streets
  - **Volcano Ridge** — mountain hairpins with big elevation changes, sunset, drifting ash
- **4 cars with genuinely different handling** (top speed / acceleration / grip / drift), told apart by colour and body: **Falcon GT** (balanced), **Comet R** (top speed, loose), **Bulldog X** (max grip, slower), **Phantom S** (drift king)
- **8 racers** — you + 7 AI drivers with distinct skill and aggression, rubber-banding so the field stays close all race
- **Modes**: Quick Race (pick track + car), Time Trial (solo vs the clock, a ghost car replays your best lap), Championship (all 3 tracks, points 10-8-6-5-4-3-2-1)
- **Full race rules**: 3-2-1-GO countdown with lights, laps, live positions, race timer, best/last lap, gap to the car ahead, checkered finish line, results + podium screen, best laps saved per track + car
- **Feel**: handbrake drift with smoke + skid marks + drift points, nitro boost (refills on drift and nitro pads), off-track gravel slowdown, wrong-way detection, wall scrape sparks, camera shake, FOV kick with speed and nitro, finish-line confetti
- **HUD**: big speed readout (km/h), position, lap, race time, best/last lap, nitro bar, live minimap with a dot per car, track name, centre messages (FINAL LAP, WRONG WAY, DRIFT +points, NITRO)
- **Sound**: fully synthesised WebAudio — engine hum that follows speed, tyre screech, nitro whoosh, countdown beeps, finish jingle, UI clicks. No audio files.
- **Menus**: title, mode select, track select, car select with stat bars, results/podium, pause — all keyboard + mouse navigable

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake / reverse |
| A D / ← → | Steer |
| Space | Handbrake drift |
| Shift | Nitro boost |
| R | Reset to track |
| P / Esc | Pause |
| Enter | Confirm in menus |

## Screenshots

| File | Scene |
| --- | --- |
| `screenshots/1-cover.jpg` | Solar Coast mid-race pack, LAP 2/3, full HUD |
| `screenshots/2-city-drift.jpg` | Neon City at dusk, drifting with smoke + skid marks |
| `screenshots/3-ridge-race.jpg` | Volcano Ridge hairpin, field spread through the corner |
| `screenshots/4-finish.jpg` | Finish-line results / podium with confetti |

Screenshots are real renders of the game's own code, staged deterministically with `?shot=cover|drift|ridge|finish` (see `game/src/shots.js`).

## Source layout

```
game/
  index.html            the page: canvas + HUD + menus
  vendor/three.min.js   Three.js r149 (vendored, UMD)
  src/
    config.js    tracks, cars, modes, points, helpers
    tracks.js    circuit splines, road/walls/gantry, scenery
    cars.js      car models, ghost car, name plates
    physics.js   track-space arcade physics, laps, collisions
    ai.js        AI drivers, racing line, rubber-banding
    render.js    scene, chase camera, particles, skid marks
    hud.js       HUD, minimap, menus
    audio.js     synthesised WebAudio engine/skid/beeps
    input.js     keyboard + mouse
    game.js      state machine, race loop, championship, ghost
    shots.js     deterministic ?shot= staging
    main.js      boot
```

## Hand-in

`main.ts` (Node 22, stdlib only) copies `game/` + `screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` with the vendored `vendor/makefun-game.ts` library.

## License

MIT — see [LICENSE](LICENSE). All names, art, tracks, cars and sounds are original.
