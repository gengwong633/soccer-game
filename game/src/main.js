// Floodlight Derby — entry point.
// One job: wire input, world, render and audio into a frame loop,
// serve the deterministic ?shot= tableaus, and run the scripted
// ?test=playthrough self-check the builder's driver reads.

import { createWorld, stepWorld, doPass, doShoot, kickOff } from './world.js';
import { render } from './render.js';
import { createInput, attachInput, resolveClick } from './input.js';
import {
  ensureAudio,
  playKick,
  playPass,
  playWhistle,
  playCheer,
  playBlip,
} from './audio.js';
import { applyShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || '1') || 1;

const world = createWorld(seed);
const input = createInput();
let frozen = null; // { t } when a ?shot= tableau is showing
let frozenT = 0;
let lastEventCount = 0;

function handleWorldEvents() {
  const events = world.events.slice(lastEventCount);
  lastEventCount = world.events.length;
  for (const e of events) {
    if (e.type === 'pass') playPass();
    else if (e.type === 'shoot') playKick();
    else if (e.type === 'goal') playCheer();
    else if (e.type === 'fulltime') playWhistle('fulltime');
    else if (e.type === 'kickoff') playWhistle('kickoff');
  }
}

function consumeActions() {
  if (input.kickoffQueued) {
    input.kickoffQueued = false;
    if (world.phase === 'kickoff' && kickOff(world)) {
      ensureAudio();
      playBlip();
    }
  }
  if (input.passQueued) {
    input.passQueued = false;
    if (world.phase === 'play' && doPass(world)) {
      ensureAudio();
    }
  }
  if (input.shootQueued) {
    input.shootQueued = false;
    if (world.phase === 'play' && doShoot(world)) {
      ensureAudio();
    }
  }
  if (input.clickQueued) {
    input.clickQueued = false;
    const hit = resolveClick(world, input.clickX, input.clickY);
    if (hit && world.phase === 'play') {
      ensureAudio();
      if (hit.kind === 'pass') doPass(world, hit.target);
      else doShoot(world);
    } else if (world.phase === 'kickoff') {
      kickOff(world);
    }
  }
}

attachInput(input, canvas, {
  onClick: () => ensureAudio(),
});

const shotName = params.get('shot');
if (shotName) {
  document.body.classList.add('shot');
  const shot = applyShot(world, shotName, seed);
  frozen = shot;
  frozenT = shot.t;
}

// Test hook: the CDP driver drives the game through this, no DOM poking.
window.__game = {
  world,
  input,
  kickOff: () => kickOff(world),
  pass: (t) => doPass(world, t),
  shoot: () => doShoot(world),
  step: (dt) => {
    consumeActions();
    stepWorld(world, input, dt);
    handleWorldEvents();
  },
};

function frame(now) {
  if (!frozen) {
    const dt = Math.min(0.05, (now - frame.last) / 1000 || 0.016);
    frame.last = now;
    consumeActions();
    stepWorld(world, input, dt);
    handleWorldEvents();
    render(ctx, world, now / 1000);
  } else {
    render(ctx, world, frozenT);
  }
  requestAnimationFrame(frame);
}
frame.last = performance.now();

if (frozen) {
  render(ctx, world, frozenT);
} else if (params.get('test') === 'playthrough') {
  // The test drives the world itself in fixed steps; the live loop
  // must not step it too, or the test would race the animation frame.
  render(ctx, world, 0);
} else {
  requestAnimationFrame(frame);
}

// --- scripted playthrough self-check (?test=playthrough) ----------------
// Drives the real loop through window.__game and writes PASS/FAIL lines
// into #testlog; the driver reads them via CDP. Runs fast (timeScale 4).
if (params.get('test') === 'playthrough') {
  const logEl = document.getElementById('testlog');
  const lines = [];
  const log = (ok, label, detail) => {
    lines.push(`${ok ? 'PASS' : 'FAIL'} ${label} ${detail || ''}`.trim());
    logEl.textContent = lines.join('\n');
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const simSeconds = async (s) => {
    // Step the world in fixed slices so the test does not depend on rAF.
    const steps = Math.ceil(s / 0.016);
    for (let i = 0; i < steps; i++) {
      window.__game.step(0.016);
      if (i % 30 === 0) await sleep(0);
    }
  };

  (async () => {
    try {
      log(world.phase === 'kickoff', 'start-phase', `phase=${world.phase}`);
      log(world.scoreRed === 0 && world.scoreBlue === 0, 'start-score', '0-0');
      log(world.clock === 180, 'start-clock', `clock=${world.clock}`);

      // 1. Kick off.
      window.__game.kickOff();
      log(world.phase === 'play', 'kickoff', `phase=${world.phase}`);
      await simSeconds(1);
      log(world.clock < 180, 'clock-ticks', `clock=${world.clock.toFixed(1)}`);
      log(!!world.carrier && world.carrier.team === 'reds', 'carrier-reds', `carrier=#${world.carrier && world.carrier.num}`);

      // 2. Pass: ball must leave the carrier and reach a teammate.
      const passer = world.carrier;
      const okPass = window.__game.pass();
      log(okPass, 'pass-issued', `from=#${passer.num}`);
      let received = false;
      for (let i = 0; i < 140; i++) {
        window.__game.step(0.016);
        if (world.carrier && world.carrier !== passer && world.carrier.team === 'reds') {
          received = true;
          break;
        }
        if (i % 30 === 0) await sleep(0);
      }
      log(received, 'pass-received', `carrier=#${world.carrier && world.carrier.num}`);

      // 3. Shoot: ball must rise and travel toward the right goal.
      // If the pass was not received, put the ball at a Red's feet first.
      if (!world.carrier || world.carrier.team !== 'reds') {
        const fallback = world.reds.find((p) => p.num === 9);
        fallback.x = 900;
        fallback.y = 360;
        world.ball.x = 917;
        world.ball.y = 360;
        world.ball.z = 0;
        world.ball.vx = 0;
        world.ball.vy = 0;
        world.ball.vz = 0;
        world.ball.trail.length = 0;
        world.carrier = fallback;
        world.possession = fallback;
        world.controlled = fallback;
      }
      const shooter = world.carrier;
      const bx0 = world.ball.x;
      const okShoot = window.__game.shoot();
      log(okShoot, 'shoot-issued', `from=#${shooter.num} x=${bx0.toFixed(0)}`);
      let rose = false;
      let moved = false;
      let maxZ = 0;
      for (let i = 0; i < 40; i++) {
        window.__game.step(0.016);
        if (world.ball.z > 5) rose = true;
        maxZ = Math.max(maxZ, world.ball.z);
        if (world.ball.x > bx0 + 60) moved = true;
        if (i % 20 === 0) await sleep(0);
      }
      log(rose, 'shot-rises', `maxZ=${maxZ.toFixed(1)}`);
      log(moved, 'shot-travels', `x=${world.ball.x.toFixed(0)}`);

      // 4. Score: place the ball on the doorstep and shoot it in.
      // First make sure the match is actually in play (an earlier goal
      // may have left it celebrating or at kickoff).
      for (let i = 0; i < 200 && world.phase !== 'play'; i++) {
        window.__game.step(0.016);
        if (world.phase === 'kickoff') window.__game.kickOff();
        if (i % 30 === 0) await sleep(0);
      }
      log(world.phase === 'play', 'goal-setup-play', `phase=${world.phase}`);
      // Keeper is parked up the line so the far-corner shot is on.
      world.ball.x = 1120;
      world.ball.y = 330;
      world.ball.z = 0;
      world.ball.vx = 0;
      world.ball.vy = 0;
      world.ball.vz = 0;
      world.ball.trail.length = 0;
      const near = world.reds.find((p) => p.num === 9);
      near.x = 1100;
      near.y = 330;
      const blueKeeper = world.blues.find((p) => p.role === 'keeper');
      blueKeeper.x = 1150;
      blueKeeper.y = 250;
      blueKeeper.diving = 0;
      world.carrier = near;
      world.possession = near;
      world.controlled = near;
      const scoreBefore = world.scoreRed;
      const shootOk = window.__game.shoot();
      blueKeeper.diving = 0; // keep the keeper out of this scripted finish
      let scored = false;
      for (let i = 0; i < 120; i++) {
        window.__game.step(0.016);
        if (world.scoreRed > scoreBefore) {
          scored = true;
          break;
        }
        if (i % 20 === 0) await sleep(0);
      }
      log(scored, 'goal-scores', `${scoreBefore}->${world.scoreRed} shoot=${shootOk} ball=(${world.ball.x.toFixed(0)},${world.ball.y.toFixed(0)},z${world.ball.z.toFixed(0)}) phase=${world.phase} keeper=(${blueKeeper.x.toFixed(0)},${blueKeeper.y.toFixed(0)})`);
      log(world.phase === 'celebrate' || world.phase === 'fulltime', 'goal-celebrates', `phase=${world.phase}`);
      log(world.banner !== null || world.phase === 'fulltime', 'goal-banner', 'banner shown');
      // Let the celebration run out and the match resume.
      await simSeconds(3);
      log(world.phase === 'play' || world.phase === 'kickoff' || world.phase === 'fulltime', 'resume-after-goal', `phase=${world.phase}`);

      // 5. Clock runs out: Reds ahead, 3s left — the whistle must blow.
      for (let i = 0; i < 200 && world.phase !== 'play'; i++) {
        window.__game.step(0.016);
        if (world.phase === 'kickoff') window.__game.kickOff();
        if (i % 30 === 0) await sleep(0);
      }
      world.clock = 3;
      world.scoreRed = 1;
      world.scoreBlue = 0;
      world.goldenGoal = false;
      await simSeconds(4);
      log(world.phase === 'fulltime', 'fulltime-ends', `phase=${world.phase} score=${world.scoreRed}-${world.scoreBlue}`);
      log(!!world.winner, 'winner-set', `winner=${world.winner}`);

      // 6. Golden goal path: fresh world, tied at the whistle.
      const w2 = createWorld(7);
      w2.phase = 'play';
      w2.clock = 1;
      w2.scoreRed = 1;
      w2.scoreBlue = 1;
      const input2 = createInput();
      let ggClock = null;
      for (let i = 0; i < 90; i++) {
        stepWorld(w2, input2, 0.016);
        if (w2.goldenGoal) {
          ggClock = w2.clock;
          break;
        }
      }
      log(w2.goldenGoal && w2.phase === 'play', 'golden-goal-trigger', `gg=${w2.goldenGoal} phase=${w2.phase}`);
      log(ggClock !== null && ggClock > 55 && ggClock <= 60, 'golden-goal-clock', `clock=${ggClock}`);
    } catch (err) {
      lines.push(`FAIL exception ${err && err.message}`);
      logEl.textContent = lines.join('\n');
    } finally {
      document.title = 'TEST-DONE';
      logEl.textContent = lines.join('\n');
    }
  })();
}
