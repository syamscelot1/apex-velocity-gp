// APEX VELOCITY GP — input.js
// Keyboard + mouse input. Keys are read as a held set each frame; actions
// (confirm, pause, reset, back) are edge-triggered and consumed once.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_RESET = 4;
export const ACTION_BACK = 8;
export const ACTION_NITRO = 16;

const KEY_ACTIONS = {
  Enter: ACTION_CONFIRM,
  Space: ACTION_CONFIRM,
  KeyP: ACTION_PAUSE,
  Escape: ACTION_PAUSE,
  KeyR: ACTION_RESET,
  Backspace: ACTION_BACK,
};

/** Create the input state; `element` receives mouse clicks for menus. */
export function createInput(element) {
  const held = new Set();
  let actions = 0;
  let clickTarget = null;

  const onKeyDown = (e) => {
    if (e.repeat) return;
    held.add(e.code);
    const action = KEY_ACTIONS[e.code];
    if (action !== undefined) {
      actions |= action;
      e.preventDefault();
    }
    // Arrow keys / WASD scroll the page otherwise: keep the game in control.
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  };
  const onKeyUp = (e) => {
    held.delete(e.code);
  };
  const onBlur = () => held.clear();
  const onClick = (e) => {
    clickTarget = e.target.closest('[data-id]');
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  element.addEventListener('click', onClick);

  /** Driving input for this frame: -1..1 steer/throttle, booleans. */
  function drive() {
    const left = held.has('KeyA') || held.has('ArrowLeft');
    const right = held.has('KeyD') || held.has('ArrowRight');
    const up = held.has('KeyW') || held.has('ArrowUp');
    const down = held.has('KeyS') || held.has('ArrowDown');
    return {
      steer: (left ? -1 : 0) + (right ? 1 : 0),
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      drift: held.has('Space'),
      nitro: held.has('ShiftLeft') || held.has('ShiftRight'),
    };
  }

  /** Menu navigation: -1/1 up/down, -2/2 left/right, edge-triggered with repeat. */
  let lastMove = 0;
  let lastMoveAt = 0;
  function menuMove() {
    let move = 0;
    if (held.has('ArrowUp') || held.has('KeyW')) move = -1;
    if (held.has('ArrowDown') || held.has('KeyS')) move = 1;
    if (held.has('ArrowLeft') || held.has('KeyA')) move = -2;
    if (held.has('ArrowRight') || held.has('KeyD')) move = 2;
    if (move === 0) {
      lastMove = 0;
      return 0;
    }
    const now = performance.now();
    if (move !== lastMove || now - lastMoveAt > 260) {
      lastMove = move;
      lastMoveAt = now;
      return move;
    }
    return 0;
  }

  /** Actions pressed since the last call; clears them. */
  function takeActions() {
    const out = actions;
    actions = 0;
    return out;
  }

  /** The menu option clicked since the last call (data-id), or null. */
  function takeClick() {
    const out = clickTarget;
    clickTarget = null;
    return out;
  }

  return { held, drive, menuMove, takeActions, takeClick };
}
