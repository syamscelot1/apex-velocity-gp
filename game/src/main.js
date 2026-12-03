// APEX VELOCITY GP — main.js
// Boot: build the game, then either stage a deterministic ?shot= scene and
// paint it (setting window.__shotReady for the screenshot tool) or run the
// normal game loop.
//
// ?shot=cover|drift|ridge|finish stages that scene instead of running the
// loop, paints it a few times and sets window.__shotReady.

import { Game } from './game.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');

const canvas = document.getElementById('game');
const game = new Game(canvas);
window.__game = game; // debug handle for local play-testing

if (shot) {
  stageShot(shot, game);
  // Paint a few frames so the canvas is settled, then signal the screenshot tool.
  let painted = 0;
  function paint() {
    game.renderer.render();
    painted += 1;
    if (painted < 3) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
} else {
  game.run();
}
