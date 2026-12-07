// Keyboard + mouse input for Floodlight Derby.
// One job: turn keys and clicks into a small input state the world
// steps from, plus edge-triggered pass/shoot/kickoff actions.

export function createInput() {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    sprint: false,
    // Edge-triggered actions, consumed by main.js each frame.
    passQueued: false,
    shootQueued: false,
    kickoffQueued: false,
    clickX: null,
    clickY: null,
    clickQueued: false,
  };
}

const KEYMAP = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
};

export function attachInput(input, canvas, actions) {
  window.addEventListener('keydown', (e) => {
    const field = KEYMAP[e.code];
    if (field) {
      input[field] = true;
      e.preventDefault();
    }
    if (e.code === 'Space') {
      input.passQueued = true;
      input.kickoffQueued = true;
      e.preventDefault();
    }
    if (e.code === 'Enter' || e.code === 'KeyJ') {
      input.shootQueued = true;
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => {
    const field = KEYMAP[e.code];
    if (field) input[field] = false;
  });
  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    input.clickX = (e.clientX - rect.left) * scaleX;
    input.clickY = (e.clientY - rect.top) * scaleY;
    input.clickQueued = true;
    if (actions && actions.onClick) actions.onClick(input.clickX, input.clickY);
  });
  // Never let the page scroll away from the game.
  window.addEventListener('blur', () => {
    input.up = input.down = input.left = input.right = input.sprint = false;
  });
}

// A click means: teammate = pass to them, goal mouth = shoot, else ignore.
export function resolveClick(world, x, y) {
  const { PITCH } = world;
  void PITCH;
  // Clicked near a Red teammate: pass to them.
  let best = null;
  let bd = 42;
  for (const p of world.reds) {
    if (p === world.carrier) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  if (best) return { kind: 'pass', target: best };
  // Clicked inside either goal mouth: shoot at that goal.
  const inGoalMouth =
    Math.abs(y - 360) < 74 &&
    ((x > 1150 && x < 1230) || (x > 50 && x < 130));
  if (inGoalMouth) return { kind: 'shoot' };
  return null;
}
