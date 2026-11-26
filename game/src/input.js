// input.js — keyboard and mouse for Skyway Flight.
// W / S work the throttle, ArrowUp / ArrowDown pitch the plane,
// ArrowLeft / ArrowRight (or A / D) bank and turn. P pauses, M mutes,
// R restarts after a crash, Enter starts. The mouse steers while its
// button is held, and a click starts the game from the title screen.

export function makeInput(canvas) {
  const keys = new Set();
  const mouse = { x: 0, y: 0, down: false, active: false };

  const input = {
    // -1..1 axes, refreshed every frame from keys and mouse.
    pitch: 0, // positive = pull up
    roll: 0, // positive = bank right
    throttle: 0, // positive = more throttle
    keys,
    mouse,
    // Edge-triggered actions, consumed by the game loop each frame.
    pressed: new Set(),
  };

  function codeOf(event) {
    return event.code;
  }

  window.addEventListener('keydown', (event) => {
    const code = codeOf(event);
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      event.preventDefault();
    }
    if (!event.repeat) input.pressed.add(code);
    keys.add(code);
  });

  window.addEventListener('keyup', (event) => {
    keys.delete(codeOf(event));
  });

  window.addEventListener('blur', () => {
    keys.clear();
    mouse.down = false;
    mouse.active = false;
  });

  canvas.addEventListener('pointerdown', (event) => {
    mouse.down = true;
    mouse.active = true;
    mouse.x = event.clientX;
    mouse.y = event.clientY;
    input.pressed.add('PointerDown');
  });

  window.addEventListener('pointerup', () => {
    mouse.down = false;
  });

  window.addEventListener('pointermove', (event) => {
    mouse.x = event.clientX;
    mouse.y = event.clientY;
  });

  input.poll = function poll() {
    let pitch = 0;
    let roll = 0;
    let throttle = 0;

    // Pitch: ArrowUp pulls up, ArrowDown pushes down.
    if (keys.has('ArrowUp')) pitch += 1;
    if (keys.has('ArrowDown')) pitch -= 1;
    // Roll: ArrowLeft / A banks left, ArrowRight / D banks right.
    if (keys.has('ArrowLeft') || keys.has('KeyA')) roll -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) roll += 1;
    // Throttle: W speeds up, S slows down (Shift / Ctrl trim it too).
    if (keys.has('KeyW')) throttle += 1;
    if (keys.has('KeyS')) throttle -= 1;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) throttle += 1;
    if (keys.has('ControlLeft') || keys.has('ControlRight')) throttle -= 1;

    // Mouse steering: while the button is held, the cursor's offset from
    // the screen centre banks and pitches the plane.
    if (mouse.down && mouse.active) {
      const rect = canvas.getBoundingClientRect();
      const nx = (mouse.x - rect.left) / rect.width - 0.5;
      const ny = (mouse.y - rect.top) / rect.height - 0.5;
      roll += clamp(nx * 3, -1, 1);
      pitch += clamp(-ny * 3, -1, 1);
    }

    input.pitch = clamp(pitch, -1, 1);
    input.roll = clamp(roll, -1, 1);
    input.throttle = clamp(throttle, -1, 1);
  };

  input.consume = function consume(code) {
    if (input.pressed.has(code)) {
      input.pressed.delete(code);
      return true;
    }
    return false;
  };

  input.clearPressed = function clearPressed() {
    input.pressed.clear();
  };

  return input;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
