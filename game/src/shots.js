// Deterministic screenshot states for Floodlight Derby.
// One job: given ?shot=start|play|play2|end&seed=N, freeze the world
// into one readable tableau and hand back the moment to render at.
// The match is paused in these states; the crowd bounces off a fixed t.

import { PITCH } from './world.js';

function setBallAt(world, x, y, z, vx, vy, vz) {
  world.ball.x = x;
  world.ball.y = y;
  world.ball.z = z;
  world.ball.vx = vx;
  world.ball.vy = vy;
  world.ball.vz = vz;
  world.ball.trail.length = 0;
  // A short trail behind the ball so it reads at speed even frozen.
  for (let i = 1; i <= 6; i++) {
    world.ball.trail.push({
      x: x - vx * 0.012 * i,
      y: y - vy * 0.012 * i,
      z: Math.max(0, z - vz * 0.012 * i),
    });
  }
}

function place(world, team, num, x, y) {
  const list = team === 'reds' ? world.reds : world.blues;
  const p = list.find((q) => q.num === num);
  p.x = x;
  p.y = y;
  p.vx = 0;
  p.vy = 0;
  return p;
}

export function applyShot(world, name, seed) {
  // Common setup: a live-looking match, paused mid-action.
  world.phase = 'play';
  world.phaseT = 0;
  world.banner = null;
  world.excitement = 0.45;
  world.shotFlash = 0;

  if (name === 'start') {
    // Kickoff lineups, ball on the spot, "Press SPACE to kick off".
    world.phase = 'kickoff';
    world.scoreRed = 0;
    world.scoreBlue = 0;
    world.clock = 180;
    world.goldenGoal = false;
    world.ball.x = 640;
    world.ball.y = 360;
    world.ball.z = 0;
    world.ball.vx = 0;
    world.ball.vy = 0;
    world.ball.vz = 0;
    world.ball.trail.length = 0;
    return { frozen: true, t: 1.2 };
  }

  if (name === 'play') {
    // Mid-match: a pass travelling to the No. 9, Reds 1–0 up, 01:47 left.
    world.scoreRed = 1;
    world.scoreBlue = 0;
    world.clock = 107;
    place(world, 'reds', 9, 880, 300);
    place(world, 'reds', 8, 640, 470);
    place(world, 'reds', 4, 520, 250);
    place(world, 'reds', 1, 130, 360);
    place(world, 'blues', 9, 700, 330);
    place(world, 'blues', 4, 900, 420);
    place(world, 'blues', 8, 980, 240);
    place(world, 'blues', 1, 1160, 360);
    const passer = place(world, 'reds', 8, 640, 470);
    world.carrier = null;
    world.possession = null;
    world.passTarget = world.reds.find((p) => p.num === 9);
    world.lastPasser = passer;
    setBallAt(world, 740, 400, 0, 300, -150, 0);
    world.controlled = world.reds.find((p) => p.num === 9);
    world.controlled.stamina = 82;
    return { frozen: true, t: 2.6 };
  }

  if (name === 'play2') {
    // The shot: ball rising at the goal, keeper diving, crowd on its feet.
    world.scoreRed = 1;
    world.scoreBlue = 0;
    world.clock = 64;
    world.excitement = 0.95;
    place(world, 'reds', 9, 950, 330);
    place(world, 'reds', 8, 760, 470);
    place(world, 'reds', 4, 560, 250);
    place(world, 'reds', 1, 130, 360);
    place(world, 'blues', 9, 830, 400);
    place(world, 'blues', 4, 1010, 250);
    place(world, 'blues', 8, 900, 480);
    const keeper = place(world, 'blues', 1, 1150, 330);
    keeper.diving = 0.5;
    keeper.diveX = 60;
    keeper.diveY = -90;
    world.carrier = null;
    world.possession = null;
    world.passTarget = null;
    setBallAt(world, 1080, 318, 26, 420, -60, 90);
    world.shotFlash = 0.7;
    world.controlled = world.reds.find((p) => p.num === 9);
    world.controlled.stamina = 46;
    return { frozen: true, t: 4.1 };
  }

  if (name === 'end') {
    // Full time: Reds 2–1 Blues, crowd cheering, final banner up.
    world.phase = 'fulltime';
    world.scoreRed = 2;
    world.scoreBlue = 1;
    world.clock = 0;
    world.winner = 'reds';
    world.excitement = 1;
    world.banner = {
      text: 'FULL TIME',
      sub: 'Ember Reds take the derby!',
      t: 0.4,
    };
    place(world, 'reds', 9, 700, 330);
    place(world, 'reds', 8, 600, 450);
    place(world, 'reds', 4, 500, 270);
    place(world, 'reds', 1, 140, 360);
    place(world, 'blues', 9, 820, 380);
    place(world, 'blues', 4, 950, 260);
    place(world, 'blues', 8, 880, 470);
    place(world, 'blues', 1, 1150, 360);
    setBallAt(world, 640, 360, 0, 0, 0, 0);
    world.carrier = null;
    world.possession = null;
    return { frozen: true, t: 6.3 };
  }

  return { frozen: false, t: 0 };
}

export function shotNames() {
  return ['start', 'play', 'play2', 'end'];
}

export { PITCH };
