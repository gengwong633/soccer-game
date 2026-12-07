// Match world for Floodlight Derby: teams, ball physics, rules, AI.
// One job: own the state of the match and step it forward. It knows
// nothing about drawing or sound; render.js and audio.js read it.

import { clamp, dist, mulberry32, range } from './random.js';

export const PITCH = {
  left: 84,
  right: 1196,
  top: 96,
  bottom: 624,
  goalHalf: 74, // half-height of the goal mouth
  goalDepth: 26,
};

export const MATCH_SECONDS = 180; // 3-minute match
export const WIN_GOALS = 3; // first to 3 ends the match at once

const RED = 'reds';
const BLUE = 'blues';

function makePlayer(team, num, x, y, role) {
  return {
    team,
    num,
    role, // 'keeper' | 'back' | 'mid' | 'forward'
    x,
    y,
    vx: 0,
    vy: 0,
    homeX: x,
    homeY: y,
    stamina: 100,
    sprinting: false,
    pressTimer: 0, // how long this player has crowded the carrier
    diveX: 0,
    diveY: 0,
    diving: 0, // seconds left of a keeper dive
    speedBoost: 1,
  };
}

function lineUp(team, attackRight) {
  // 4v4: keeper, two backs, one forward. Reds attack right, Blues left.
  const cx = (PITCH.left + PITCH.right) / 2;
  const cy = (PITCH.top + PITCH.bottom) / 2;
  const dir = attackRight ? 1 : -1;
  const gx = attackRight ? PITCH.left + 26 : PITCH.right - 26;
  const backX = cx - dir * 190;
  const fwdX = cx + dir * 150;
  return [
    makePlayer(team, 1, gx, cy, 'keeper'),
    makePlayer(team, 4, backX, cy - 105, 'back'),
    makePlayer(team, 8, backX, cy + 105, 'back'),
    makePlayer(team, 9, fwdX, cy, 'forward'),
  ];
}

export function createWorld(seed = 1) {
  const rng = mulberry32(seed);
  const world = {
    seed,
    rng,
    reds: lineUp(RED, true),
    blues: lineUp(BLUE, false),
    ball: { x: 640, y: 360, z: 0, vx: 0, vy: 0, vz: 0, trail: [] },
    possession: null, // the player object carrying the ball, or null
    carrier: null,
    scoreRed: 0,
    scoreBlue: 0,
    clock: MATCH_SECONDS, // seconds left
    phase: 'kickoff', // kickoff | play | celebrate | fulltime
    phaseT: 0, // seconds spent in this phase
    goldenGoal: false,
    winner: null, // 'reds' | 'blues' | 'draw'
    banner: null, // { text, sub, t }
    excitement: 0.25, // crowd energy 0..1
    controlled: null, // the Red player the human drives
    lastPasser: null,
    passTarget: null,
    passAim: null,
    shotFlash: 0,
    goalScorer: null,
    events: [], // { type, at } log the test driver reads
  };
  resetKickoff(world, RED);
  world.controlled = nearestRedToBall(world);
  return world;
}

export function allPlayers(world) {
  return [...world.reds, ...world.blues];
}

export function nearestRedToBall(world) {
  let best = world.reds[0];
  let bd = Infinity;
  for (const p of world.reds) {
    const d = dist(p.x, p.y, world.ball.x, world.ball.y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

function nearestOpponentTo(world, x, y) {
  let best = null;
  let bd = Infinity;
  for (const p of world.blues) {
    const d = dist(p.x, p.y, x, y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return { player: best, dist: bd };
}

function resetKickoff(world, kickingTeam) {
  const cx = (PITCH.left + PITCH.right) / 2;
  const cy = (PITCH.top + PITCH.bottom) / 2;
  world.reds = lineUp(RED, true);
  world.blues = lineUp(BLUE, false);
  // Kicker stands on the ball at the centre spot.
  const kickers = kickingTeam === RED ? world.reds : world.blues;
  const kicker = kickers.find((p) => p.role === 'forward');
  kicker.x = cx - (kickingTeam === RED ? 14 : -14);
  kicker.y = cy;
  world.ball.x = cx;
  world.ball.y = cy;
  world.ball.z = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.vz = 0;
  world.ball.trail.length = 0;
  world.possession = kicker;
  world.carrier = kicker;
  world.passTarget = null;
  world.passAim = null;
  world.phase = 'kickoff';
  world.phaseT = 0;
  world.controlled = kickingTeam === RED ? kicker : nearestRedToBall(world);
}

export function kickOff(world) {
  if (world.phase !== 'kickoff') return false;
  world.phase = 'play';
  world.phaseT = 0;
  world.banner = null;
  world.events.push({ type: 'kickoff', at: world.clock });
  return true;
}

export function ballSpeed(world) {
  return Math.sqrt(world.ball.vx ** 2 + world.ball.vy ** 2);
}

// --- passing & shooting -------------------------------------------------

function bestPassTarget(world, from) {
  // The teammate most open in the direction the carrier faces:
  // prefer forward progress and distance from the nearest Blue.
  let best = null;
  let bestScore = -Infinity;
  for (const mate of world.reds) {
    if (mate === from) continue;
    if (mate.role === 'keeper') continue; // never pass back to your own keeper
    const d = dist(from.x, from.y, mate.x, mate.y);
    if (d < 40 || d > 560) continue;
    const forward = mate.x - from.x; // Reds attack right
    const { dist: oppD } = nearestOpponentTo(world, mate.x, mate.y);
    const score = forward * 0.6 + oppD * 1.4 - Math.abs(mate.y - from.y) * 0.25;
    if (score > bestScore) {
      bestScore = score;
      best = mate;
    }
  }
  return best;
}

export function doPass(world, target) {
  const from = world.carrier;
  if (!from || from.team !== RED || world.phase !== 'play') return false;
  const mate = target || bestPassTarget(world, from);
  if (!mate) return false;
  // Lead the receiver slightly so the pass travels to where they run,
  // and remember the aim point so the receiver runs to meet it there.
  const tx = mate.x + mate.vx * 0.2;
  const ty = mate.y + mate.vy * 0.2;
  const d = dist(from.x, from.y, tx, ty);
  const speed = clamp(300 + d * 0.55, 320, 520);
  world.ball.vx = ((tx - from.x) / d) * speed;
  world.ball.vy = ((ty - from.y) / d) * speed;
  world.ball.vz = 0;
  world.ball.x = from.x + ((tx - from.x) / d) * 20;
  world.ball.y = from.y + ((ty - from.y) / d) * 20;
  world.lastPasser = from;
  world.passTarget = mate;
  world.passAim = { x: tx, y: ty };
  world.possession = null;
  world.carrier = null;
  world.events.push({ type: 'pass', at: world.clock });
  return true;
}

export function doShoot(world) {
  const from = world.carrier;
  if (!from || from.team !== RED || world.phase !== 'play') return false;
  // Aim at the far corner of the right-hand goal, away from the keeper.
  // Aim ON the goal line (not short of it): the ball keeps travelling
  // past the aim point, so aiming short would push it wide of the mouth.
  const keeper = world.blues.find((p) => p.role === 'keeper');
  const goalY = keeper.y > 360 ? 360 - 52 : 360 + 52;
  const tx = PITCH.right + PITCH.goalDepth;
  const ty = goalY + range(world.rng, -8, 8);
  const d = dist(from.x, from.y, tx, ty);
  const speed = clamp(430 + d * 0.45, 470, 640);
  world.ball.vx = ((tx - from.x) / d) * speed;
  world.ball.vy = ((ty - from.y) / d) * speed;
  world.ball.vz = 135; // the shot rises
  world.ball.x = from.x + ((tx - from.x) / d) * 20;
  world.ball.y = from.y + ((ty - from.y) / d) * 20;
  // Keeper dives at it — but a keeper guesses: he commits to one side
  // and may read it wrong, so a well-placed shot still beats him.
  keeper.diving = 0.55;
  keeper.diveX = (tx - keeper.x) * 0.55;
  keeper.diveY = (ty - keeper.y) * 0.55 + (world.rng() < 0.5 ? -1 : 1) * range(world.rng, 45, 95);
  world.lastPasser = from;
  world.passTarget = null;
  world.passAim = null;
  world.possession = null;
  world.carrier = null;
  world.shotFlash = 1;
  world.excitement = Math.min(1, world.excitement + 0.35);
  world.events.push({ type: 'shoot', at: world.clock });
  return true;
}

// --- per-frame step ------------------------------------------------------

function stepBall(world, dt) {
  const b = world.ball;
  if (world.carrier) {
    // Glued just ahead of the carrier, on the ground.
    const c = world.carrier;
    const sp = Math.sqrt(c.vx ** 2 + c.vy ** 2);
    const nx = sp > 1 ? c.vx / sp : 1;
    const ny = sp > 1 ? c.vy / sp : 0;
    b.x = c.x + nx * 17;
    b.y = c.y + ny * 17;
    b.z = 0;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
  } else {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    // Gravity always pulls; the ground stops the fall, never below it.
    b.vz -= 520 * dt;
    b.z += b.vz * dt;
    if (b.z <= 0) {
      b.z = 0;
      b.vz = 0;
    }
    const groundFriction = b.z > 2 ? 0.12 : 0.55;
    const damp = Math.max(0, 1 - groundFriction * dt);
    b.vx *= damp;
    b.vy *= damp;
    if (Math.abs(b.vx) < 4) b.vx = 0;
    if (Math.abs(b.vy) < 4) b.vy = 0;
  }
  // Trail for the motion blur.
  b.trail.unshift({ x: b.x, y: b.y, z: b.z });
  if (b.trail.length > 7) b.trail.pop();
  // Bounce off the touchlines (top/bottom) and behind the goals.
  if (b.y < PITCH.top + 6) {
    b.y = PITCH.top + 6;
    b.vy = Math.abs(b.vy) * 0.55;
  }
  if (b.y > PITCH.bottom - 6) {
    b.y = PITCH.bottom - 6;
    b.vy = -Math.abs(b.vy) * 0.55;
  }
  if (b.x < PITCH.left - PITCH.goalDepth - 4 && Math.abs(b.y - 360) > PITCH.goalHalf) {
    b.x = PITCH.left - PITCH.goalDepth - 4;
    b.vx = Math.abs(b.vx) * 0.5;
  }
  if (b.x > PITCH.right + PITCH.goalDepth + 4 && Math.abs(b.y - 360) > PITCH.goalHalf) {
    b.x = PITCH.right + PITCH.goalDepth + 4;
    b.vx = -Math.abs(b.vx) * 0.5;
  }
}

function checkGoal(world) {
  const b = world.ball;
  if (world.phase !== 'play') return;
  const inMouth = Math.abs(b.y - 360) < PITCH.goalHalf - 4;
  const underBar = b.z < 30;
  if (b.x >= PITCH.right + PITCH.goalDepth && inMouth && underBar) {
    onGoal(world, RED);
  } else if (b.x <= PITCH.left - PITCH.goalDepth && inMouth && underBar) {
    onGoal(world, BLUE);
  }
}

function onGoal(world, team) {
  if (team === RED) world.scoreRed += 1;
  else world.scoreBlue += 1;
  world.goalScorer = team;
  world.phase = 'celebrate';
  world.phaseT = 0;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.vz = 0;
  world.excitement = 1;
  world.banner = {
    text: 'GOAL!',
    sub:
      team === RED
        ? 'Ember Reds strike under the lights!'
        : 'Azure Blues find the net!',
    t: 0,
  };
  world.events.push({ type: 'goal', team, at: world.clock });
  // First to 3 ends it now; otherwise kick off again after the cheers.
  const redsWon = world.scoreRed >= WIN_GOALS;
  const bluesWon = world.scoreBlue >= WIN_GOALS;
  if (redsWon || bluesWon) {
    world.pendingWinner = redsWon ? RED : BLUE;
  } else if (world.goldenGoal) {
    world.pendingWinner = team;
  }
}

function endMatch(world, winner) {
  world.phase = 'fulltime';
  world.phaseT = 0;
  world.winner = winner;
  world.excitement = 1;
  world.banner = {
    text: 'FULL TIME',
    sub:
      winner === 'draw'
        ? 'All square after a derby classic.'
        : winner === RED
          ? 'Ember Reds take the derby!'
          : 'Azure Blues take the derby!',
    t: 0,
  };
  world.events.push({ type: 'fulltime', winner, at: world.clock });
}

function stepClock(world, dt) {
  if (world.phase !== 'play') return;
  world.clock -= dt;
  if (world.clock <= 0) {
    world.clock = 0;
    if (world.scoreRed !== world.scoreBlue) {
      endMatch(world, world.scoreRed > world.scoreBlue ? RED : BLUE);
    } else if (!world.goldenGoal) {
      world.goldenGoal = true;
      world.clock = 60; // one golden-goal minute, first goal wins
      world.banner = {
        text: 'GOLDEN GOAL',
        sub: 'Next goal wins the derby!',
        t: 0,
      };
      world.events.push({ type: 'golden-goal', at: 0 });
    } else {
      endMatch(world, 'draw');
    }
  }
}

function movePlayerToward(p, tx, ty, speed, dt) {
  const d = dist(p.x, p.y, tx, ty);
  if (d < 2) {
    p.vx *= 0.8;
    p.vy *= 0.8;
    return;
  }
  const s = Math.min(speed, (d / dt) * 0.9);
  p.vx = ((tx - p.x) / d) * s;
  p.vy = ((ty - p.y) / d) * s;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
}

function clampToPitch(p) {
  p.x = clamp(p.x, PITCH.left + 10, PITCH.right - 10);
  p.y = clamp(p.y, PITCH.top + 10, PITCH.bottom - 10);
}

function stepPlayerStamina(p, dt) {
  if (p.sprinting) p.stamina = Math.max(0, p.stamina - 30 * dt);
  else p.stamina = Math.min(100, p.stamina + (p.role === 'keeper' ? 26 : 16) * dt);
  if (p.stamina < 12) p.sprinting = false;
}

function stepAI(world, dt) {
  const b = world.ball;
  const redsHaveIt = world.carrier && world.carrier.team === RED;
  const bluesHaveIt = world.carrier && world.carrier.team === BLUE;
  const loose = !world.carrier;

  for (const p of world.blues) {
    if (p.diving > 0) {
      p.diving -= dt;
      p.x += p.diveX * dt * 2.4;
      p.y += p.diveY * dt * 2.4;
      clampToPitch(p);
      continue;
    }
    if (world.passTarget === p) {
      // Run to the pass's aim point and meet the ball there.
      const aim = world.passAim || { x: b.x, y: b.y };
      movePlayerToward(p, aim.x, aim.y, 230, dt);
      clampToPitch(p);
      stepPlayerStamina(p, dt);
      continue;
    }
    if (p.role === 'keeper') {
      // Shuffle along the line between ball and goal centre.
      const gy = clamp(b.y, 360 - 56, 360 + 56);
      const gx = PITCH.right - 24;
      movePlayerToward(p, gx + (b.x > 900 ? -8 : 0), gy, 150, dt);
      clampToPitch(p);
      continue;
    }
    if (bluesHaveIt && world.carrier === p) {
      // Dribble upfield, away from the nearest Red.
      const near = nearestRedToBall(world);
      const awayX = p.x < near.x ? -1 : 1;
      const tx = clamp(p.x + awayX * 60 - 90, PITCH.left + 20, PITCH.right - 20);
      const ty = clamp(p.y + (p.y < 360 ? -50 : 50), PITCH.top + 20, PITCH.bottom - 20);
      movePlayerToward(p, tx, ty, 165, dt);
    } else if (bluesHaveIt) {
      // Support: push up into space.
      movePlayerToward(p, p.homeX - 120, p.homeY, 120, dt);
    } else if (redsHaveIt || loose) {
      // Press the ball, or chase a loose ball.
      const presser = world.blues
        .filter((q) => q.role !== 'keeper')
        .sort((a, c2) => dist(a.x, a.y, b.x, b.y) - dist(c2.x, c2.y, b.x, b.y))[0];
      if (p === presser) {
        const tired = world.carrier ? world.carrier.stamina < 30 : false;
        movePlayerToward(p, b.x, b.y, tired ? 235 : 205, dt);
      } else {
        // Mark the nearest Red, goal-side.
        let mark = world.reds[0];
        let bd = Infinity;
        for (const r of world.reds) {
          if (r === world.carrier) continue;
          const d = dist(p.x, p.y, r.x, r.y);
          if (d < bd) {
            bd = d;
            mark = r;
          }
        }
        movePlayerToward(p, mark.x - 55, mark.y, 165, dt);
      }
    }
    clampToPitch(p);
    stepPlayerStamina(p, dt);
  }

  // Red teammates (not controlled): spread out, make runs, call for it.
  for (const p of world.reds) {
    if (p === world.controlled) continue;
    if (p.role === 'keeper') {
      const gy = clamp(b.y, 360 - 56, 360 + 56);
      movePlayerToward(p, PITCH.left + 24, gy, 150, dt);
      clampToPitch(p);
      continue;
    }
    if (world.passTarget === p) {
      // Run to the pass's aim point and meet the ball there.
      const aim = world.passAim || { x: b.x, y: b.y };
      movePlayerToward(p, aim.x, aim.y, 230, dt);
      clampToPitch(p);
      stepPlayerStamina(p, dt);
      continue;
    }
    if (loose) {
      // Chase a loose ball if nobody closer is already on it.
      const closest = world.reds
        .filter((q) => q !== world.controlled && q.role !== 'keeper')
        .sort((a, c2) => dist(a.x, a.y, b.x, b.y) - dist(c2.x, c2.y, b.x, b.y))[0];
      if (p === closest) {
        movePlayerToward(p, b.x, b.y, 210, dt);
        clampToPitch(p);
        stepPlayerStamina(p, dt);
        continue;
      }
    }
    if (redsHaveIt) {
      if (p === world.carrier) continue; // cannot happen (carrier is controlled)
      // One runner goes beyond the ball; others hold width.
      const runner =
        world.reds.filter((q) => q !== world.controlled && q.role !== 'keeper')[0] ===
        p;
      const tx = runner
        ? clamp(b.x + 170, PITCH.left + 40, PITCH.right - 60)
        : clamp(p.homeX + 130, PITCH.left + 40, PITCH.right - 60);
      const ty = clamp(p.homeY + (b.y - 360) * 0.35, PITCH.top + 30, PITCH.bottom - 30);
      movePlayerToward(p, tx, ty, runner ? 200 : 140, dt);
    } else {
      // Defending: get goal-side and compact.
      movePlayerToward(
        p,
        clamp(p.homeX + 60, PITCH.left + 30, PITCH.right - 40),
        clamp(p.homeY + (b.y - 360) * 0.3, PITCH.top + 30, PITCH.bottom - 30),
        150,
        dt,
      );
    }
    clampToPitch(p);
    stepPlayerStamina(p, dt);
  }
}

function stepPossession(world, dt) {
  const b = world.ball;
  if (world.carrier) {
    // A Blue pressing the carrier can win it back after crowding them.
    const carrier = world.carrier;
    for (const opp of world.blues) {
      if (carrier.team === BLUE) break;
      if (opp.role === 'keeper' && opp.diving <= 0) {
        // Keeper smothers a ball at his feet.
        if (dist(opp.x, opp.y, b.x, b.y) < 16 && ballSpeed(world) < 60) {
          takeBall(world, opp);
          return;
        }
        continue;
      }
      if (dist(opp.x, opp.y, carrier.x, carrier.y) < 15) {
        opp.pressTimer += dt;
        if (opp.pressTimer > 0.55) {
          opp.pressTimer = 0;
          takeBall(world, opp);
          world.events.push({ type: 'tackle', at: world.clock });
          return;
        }
      } else {
        opp.pressTimer = Math.max(0, opp.pressTimer - dt * 2);
      }
    }
    return;
  }
  // Loose ball: nearest player within reach gathers it — but a ball
  // travelling fast (a shot, not a pass) cannot be gathered by standing
  // still. Only a diving keeper in its path can parry it.
  if (ballSpeed(world) > 300 && !world.passTarget) {
    for (const p of allPlayers(world)) {
      if (p.role !== 'keeper' || p.diving <= 0) continue;
      if (dist(p.x, p.y, b.x, b.y) < 18) {
        // Parry: the ball spills away from goal, dead.
        b.vx = -b.vx * 0.35 + (world.rng() < 0.5 ? -90 : 90);
        b.vy = (world.rng() < 0.5 ? -140 : 140);
        b.vz = 0;
        p.diving = 0;
        world.events.push({ type: 'save', at: world.clock });
        return;
      }
    }
    return; // fast ball runs on to the goal or past it
  }
  // The intended receiver has soft hands: a pass finds them from a
  // little further out than a loose ball can be gathered from.
  if (world.passTarget) {
    const pt = world.passTarget;
    if (dist(pt.x, pt.y, b.x, b.y) < 38) {
      takeBall(world, pt);
      return;
    }
  }
  if (ballSpeed(world) > 700) return; // too hot to control
  let best = null;
  let bd = 24;
  for (const p of allPlayers(world)) {
    const d = dist(p.x, p.y, b.x, b.y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  if (best) {
    // A pass finds its target even through a crowd; anyone else must be close.
    if (world.passTarget && best !== world.passTarget && ballSpeed(world) > 120) {
      // Interception only if a defender is clearly closer than the target.
      const td = dist(world.passTarget.x, world.passTarget.y, b.x, b.y);
      if (bd < td - 14) takeBall(world, best);
      return;
    }
    takeBall(world, best);
  }
}

function takeBall(world, p) {
  world.carrier = p;
  world.possession = p;
  world.passTarget = null;
  world.passAim = null;
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.vz = 0;
  if (p.team === RED) {
    world.controlled = p;
    world.events.push({ type: 'receive', team: RED, at: world.clock });
  } else {
    world.events.push({ type: 'receive', team: BLUE, at: world.clock });
  }
}

// Blue AI with the ball: pass or shoot on its own, so the match plays itself.
function stepBlueDecisions(world, dt) {
  if (world.phase !== 'play') return;
  const c = world.carrier;
  if (!c || c.team !== BLUE) return;
  c.decideT = (c.decideT || 0) + dt;
  if (c.decideT < 0.9) return;
  c.decideT = 0;
  const nearGoal = c.x < PITCH.left + 260;
  const pressed = nearestRedToBall(world);
  const underPressure = dist(pressed.x, pressed.y, c.x, c.y) < 70;
  if (nearGoal && world.rng() < 0.65) {
    // Blue shoots at the left goal, aiming on the goal line.
    const goalY = 360 + (world.rng() < 0.5 ? -52 : 52);
    const tx = PITCH.left - PITCH.goalDepth;
    const ty = goalY;
    const d = dist(c.x, c.y, tx, ty);
    const speed = clamp(430 + d * 0.45, 470, 620);
    world.ball.vx = ((tx - c.x) / d) * speed;
    world.ball.vy = ((ty - c.y) / d) * speed;
    world.ball.vz = 120;
    world.ball.x = c.x + ((tx - c.x) / d) * 20;
    world.ball.y = c.y + ((ty - c.y) / d) * 20;
    const keeper = world.reds.find((p) => p.role === 'keeper');
    keeper.diving = 0.55;
    keeper.diveX = (tx - keeper.x) * 0.55;
    keeper.diveY = (ty - keeper.y) * 0.55 + (world.rng() < 0.5 ? -1 : 1) * range(world.rng, 45, 95);
    world.carrier = null;
    world.possession = null;
    world.excitement = Math.min(1, world.excitement + 0.3);
    world.events.push({ type: 'shoot', team: BLUE, at: world.clock });
  } else if (underPressure || world.rng() < 0.35) {
    // Blue passes to the most open teammate.
    let best = null;
    let bestScore = -Infinity;
    for (const mate of world.blues) {
      if (mate === c) continue;
      const d = dist(c.x, c.y, mate.x, mate.y);
      if (d < 40 || d > 560) continue;
      const forward = c.x - mate.x; // Blues attack left
      const { dist: oppD } = (function () {
        let bd2 = Infinity;
        for (const r of world.reds) {
          const dd = dist(r.x, r.y, mate.x, mate.y);
          if (dd < bd2) bd2 = dd;
        }
        return { dist: bd2 };
      })();
      const score = forward * 0.6 + oppD * 1.4;
      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    if (best) {
      const d = dist(c.x, c.y, best.x, best.y);
      const speed = clamp(300 + d * 0.55, 320, 500);
      world.ball.vx = ((best.x - c.x) / d) * speed;
      world.ball.vy = ((best.y - c.y) / d) * speed;
      world.ball.vz = 0;
      world.ball.x = c.x + ((best.x - c.x) / d) * 20;
      world.ball.y = c.y + ((best.y - c.y) / d) * 20;
      world.passTarget = best;
      world.passAim = { x: best.x, y: best.y };
      world.carrier = null;
      world.possession = null;
      world.events.push({ type: 'pass', team: BLUE, at: world.clock });
    }
  }
}

export function stepWorld(world, input, dt) {
  world.phaseT += dt;
  if (world.banner) {
    world.banner.t += dt;
    if (world.banner.t > 2.6) world.banner = null;
  }
  world.shotFlash = Math.max(0, world.shotFlash - dt * 1.4);
  world.excitement = Math.max(
    0.2,
    world.excitement - dt * (world.phase === 'celebrate' ? 0.05 : 0.12),
  );

  if (world.phase === 'celebrate') {
    stepBall(world, dt);
    if (world.phaseT > 2.2) {
      if (world.pendingWinner) {
        const w = world.pendingWinner;
        world.pendingWinner = null;
        endMatch(world, w);
      } else {
        resetKickoff(world, world.goalScorer === RED ? BLUE : RED);
      }
    }
    return;
  }
  if (world.phase === 'fulltime') {
    stepBall(world, dt);
    return;
  }
  if (world.phase === 'kickoff') {
    // Players hold their kickoff spots; the ball waits on the spot.
    return;
  }

  // --- play phase ---
  stepClock(world, dt);
  if (world.phase !== 'play') return;

  // Human-controlled Red.
  const c = world.controlled;
  if (c) {
    const sprinting = input.sprint && c.stamina > 12;
    c.sprinting = sprinting;
    const base = 168;
    const speed = base * (sprinting ? 1.42 : 1) * (0.82 + (c.stamina / 100) * 0.18);
    const mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const my = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    if (mx !== 0 || my !== 0) {
      const len = Math.sqrt(mx * mx + my * my);
      c.vx = (mx / len) * speed;
      c.vy = (my / len) * speed;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
    } else {
      c.vx *= 0.75;
      c.vy *= 0.75;
    }
    clampToPitch(c);
    stepPlayerStamina(c, dt);
  }

  stepAI(world, dt);
  stepBlueDecisions(world, dt);
  stepBall(world, dt);
  stepPossession(world, dt);
  checkGoal(world);

  // The human always drives the Red nearest the ball when Reds have it,
  // or the nearest Red to the ball when defending — except while a pass
  // they made is still travelling to its target.
  if (!world.passTarget && world.carrier && world.carrier.team === RED) {
    world.controlled = world.carrier;
  } else if (!world.carrier) {
    world.controlled = nearestRedToBall(world);
  }
}

export function scoreLine(world) {
  return `${world.scoreRed} – ${world.scoreBlue}`;
}

export function clockText(world) {
  if (world.goldenGoal && world.phase === 'play') return 'GG';
  const s = Math.max(0, Math.ceil(world.clock));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
