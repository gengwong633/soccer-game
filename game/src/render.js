// Canvas rendering for Floodlight Derby.
// One job: draw the match — pitch, stands, crowd, players, ball,
// scoreboard and banners — from a world state. It never mutates it.

import { PITCH, clockText } from './world.js';
import { mulberry32 } from './random.js';

const W = 1280;
const H = 720;
const CY = (PITCH.top + PITCH.bottom) / 2;

const CROWD_COLORS = [
  '#e8b4b8', '#f2d38a', '#9fc3e8', '#c9a86a', '#dfe6ee',
  '#e08a7a', '#8ab8a0', '#d9c2e8', '#f0e0c0', '#a8c8d8',
];

// Seeded crowd dots, fixed for the life of the page.
function buildCrowd(seed) {
  const rng = mulberry32(seed * 7919 + 13);
  const dots = [];
  const band = (x0, x1, y0, y1, n) => {
    for (let i = 0; i < n; i++) {
      dots.push({
        x: x0 + rng() * (x1 - x0),
        y: y0 + rng() * (y1 - y0),
        r: 2.4 + rng() * 2.2,
        c: CROWD_COLORS[Math.floor(rng() * CROWD_COLORS.length)],
        ph: rng() * Math.PI * 2,
        sp: 2 + rng() * 3,
      });
    }
  };
  band(30, 1250, 18, 82, 260); // north stand
  band(30, 1250, 640, 702, 260); // south stand
  band(16, 68, 96, 624, 120); // west stand
  band(1212, 1264, 96, 624, 120); // east stand
  return dots;
}

let crowdCache = null;
let crowdSeed = -1;

function crowd(seed) {
  if (!crowdCache || crowdSeed !== seed) {
    crowdCache = buildCrowd(seed);
    crowdSeed = seed;
  }
  return crowdCache;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawStands(ctx, world, t) {
  // Dusk-blue bowl around the pitch.
  ctx.fillStyle = '#101d42';
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#16264f');
  g.addColorStop(0.5, '#0e1a3a');
  g.addColorStop(1, '#131f45');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Stand tiers.
  ctx.fillStyle = '#1b2c5e';
  ctx.fillRect(14, 8, W - 28, 80);
  ctx.fillRect(14, 632, W - 28, 80);
  ctx.fillRect(8, 96, 62, PITCH.bottom - PITCH.top);
  ctx.fillRect(1210, 96, 62, PITCH.bottom - PITCH.top);

  // Crowd dots, bouncing with the excitement.
  const ex = world.excitement;
  for (const d of crowd(world.seed)) {
    const bounce = Math.abs(Math.sin(t * d.sp + d.ph)) * (2 + ex * 9);
    ctx.fillStyle = d.c;
    ctx.beginPath();
    ctx.arc(d.x, d.y - bounce, d.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mexican wave ripple after a goal: a bright band sweeping the stands.
  if (world.phase === 'celebrate') {
    const sweep = ((world.phaseT * 260) % (W + 200)) - 100;
    ctx.fillStyle = 'rgba(255, 214, 90, 0.20)';
    ctx.fillRect(sweep - 60, 8, 120, 80);
    ctx.fillRect(sweep - 60, 632, 120, 80);
  }

  // Floodlight towers at the four corners, with warm light pools.
  const towers = [
    [52, 52], [W - 52, 52], [52, H - 52], [W - 52, H - 52],
  ];
  for (const [tx, ty] of towers) {
    const glow = ctx.createRadialGradient(tx, ty, 4, tx, ty, 150);
    glow.addColorStop(0, 'rgba(255, 236, 170, 0.55)');
    glow.addColorStop(0.5, 'rgba(255, 220, 130, 0.14)');
    glow.addColorStop(1, 'rgba(255, 220, 130, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(tx - 150, ty - 150, 300, 300);
    ctx.fillStyle = '#3a4768';
    ctx.fillRect(tx - 3, ty - 26, 6, 52);
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.arc(tx, ty - 28, 9, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPitch(ctx, t) {
  const { left, right, top, bottom } = PITCH;
  // Mowing stripes.
  const stripeW = (right - left) / 12;
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#2e8b47' : '#2a7d40';
    ctx.fillRect(left + i * stripeW, top, stripeW + 1, bottom - top);
  }
  // Subtle floodlight shimmer sweeping the grass.
  const shimmer = 0.05 + 0.03 * Math.sin(t * 0.7);
  ctx.fillStyle = `rgba(255, 240, 180, ${shimmer.toFixed(3)})`;
  ctx.fillRect(left, top, right - left, bottom - top);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 3;
  // Boundary.
  ctx.strokeRect(left, top, right - left, bottom - top);
  // Halfway line + centre circle + spot.
  ctx.beginPath();
  ctx.moveTo((left + right) / 2, top);
  ctx.lineTo((left + right) / 2, bottom);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc((left + right) / 2, CY, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc((left + right) / 2, CY, 4, 0, Math.PI * 2);
  ctx.fill();
  // Penalty boxes + six-yard boxes + spots.
  for (const side of [0, 1]) {
    const x0 = side === 0 ? left : right;
    const dir = side === 0 ? 1 : -1;
    ctx.strokeRect(
      side === 0 ? left : right - 150,
      CY - 130,
      150,
      260,
    );
    ctx.strokeRect(
      side === 0 ? left : right - 62,
      CY - 74,
      62,
      148,
    );
    ctx.beginPath();
    ctx.arc(x0 + dir * 104, CY, 4, 0, Math.PI * 2);
    ctx.fill();
    // Penalty arc.
    ctx.beginPath();
    ctx.arc(
      x0 + dir * 104,
      CY,
      52,
      side === 0 ? -Math.PI / 3.1 : Math.PI - Math.PI / 3.1,
      side === 0 ? Math.PI / 3.1 : Math.PI + Math.PI / 3.1,
    );
    ctx.stroke();
    // Corner arcs.
    for (const cy2 of [top, bottom]) {
      ctx.beginPath();
      ctx.arc(x0, cy2, 14, side === 0 ? 0 : Math.PI / 2, side === 0 ? Math.PI / 2 : Math.PI);
      ctx.stroke();
    }
  }
}

function drawGoals(ctx) {
  const { left, right, goalHalf, goalDepth } = PITCH;
  for (const side of [0, 1]) {
    const x0 = side === 0 ? left - goalDepth : right;
    const dir = side === 0 ? -1 : 1;
    // Net: pale grid behind the mouth.
    ctx.fillStyle = 'rgba(240, 244, 250, 0.16)';
    ctx.fillRect(x0, CY - goalHalf, goalDepth, goalHalf * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(x0 + (goalDepth / 4) * i, CY - goalHalf);
      ctx.lineTo(x0 + (goalDepth / 4) * i, CY + goalHalf);
      ctx.stroke();
    }
    for (let i = 1; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(x0, CY - goalHalf + (goalHalf * 2 / 6) * i);
      ctx.lineTo(x0 + goalDepth * dir * 0 + goalDepth, CY - goalHalf + (goalHalf * 2 / 6) * i);
      ctx.stroke();
    }
    // Posts + crossbar in white.
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x0, CY - goalHalf);
    ctx.lineTo(x0 + goalDepth * (side === 0 ? 0 : 0) + (side === 0 ? 0 : 0), CY - goalHalf);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x0, CY - goalHalf);
    ctx.lineTo(x0, CY + goalHalf);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x0 - 3, CY - goalHalf - 3, 6, 6);
    ctx.fillRect(x0 - 3, CY + goalHalf - 3, 6, 6);
  }
}

function drawPlayer(ctx, p, world, t) {
  const isRed = p.team === 'reds';
  const shirt = isRed ? '#e63946' : '#2f6fd0';
  const shorts = isRed ? '#f4f1e8' : '#1c2f57';
  const controlled = world.controlled === p;

  // Controlled-player ring.
  if (controlled) {
    ctx.strokeStyle = '#ffd65a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 22 + Math.sin(t * 5) * 1.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffd65a';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('YOU', p.x, p.y - 30);
  }

  // Shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(p.x + 3, p.y + 12, 13, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Diving keeper leans sideways.
  const lean = p.diving > 0 ? 0.5 : 0;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(lean * (p.diveY >= 0 ? 1 : -1) * 0.9);
  // Body: shirt circle + shorts arc.
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.arc(0, 0, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shorts;
  ctx.beginPath();
  ctx.arc(0, 7, 10, 0, Math.PI);
  ctx.fill();
  // Number, readable at a glance.
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(p.num), 0, -1);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';

  // Stamina bar under the controlled player.
  if (controlled) {
    const w = 44;
    const x = p.x - w / 2;
    const y = p.y + 24;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    roundRect(ctx, x - 1, y - 1, w + 2, 7, 3);
    ctx.fill();
    ctx.fillStyle = p.stamina > 35 ? '#7ee081' : '#ffb703';
    roundRect(ctx, x, y, Math.max(2, (w * p.stamina) / 100), 5, 2);
    ctx.fill();
  }
}

function drawBall(ctx, world) {
  const b = world.ball;
  // Motion trail so the ball reads at speed, even shrunk small.
  for (let i = b.trail.length - 1; i >= 1; i--) {
    const tp = b.trail[i];
    const a = 0.22 * (1 - i / b.trail.length);
    ctx.fillStyle = `rgba(255, 255, 255, ${a.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(tp.x, tp.y - tp.z * 0.55, 8.5 - i * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  const lift = b.z * 0.55; // a rising ball draws higher and smaller
  const scale = 1 - Math.min(0.25, b.z / 500);
  const bx = b.x;
  const by = b.y - lift;
  // Shadow stays on the grass.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
  ctx.beginPath();
  ctx.ellipse(b.x + 2, b.y + 6, 8 * scale, 3.5 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  // White ball with black patches.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(bx, by, 8 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#1a1a1a';
  ctx.beginPath();
  ctx.arc(bx - 2.5 * scale, by - 2 * scale, 2.6 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx + 3 * scale, by + 2.5 * scale, 2.2 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx + 2 * scale, by - 4 * scale, 1.8 * scale, 0, Math.PI * 2);
  ctx.fill();
}

function drawScoreboard(ctx, world) {
  const x = 430;
  const y = 10;
  const w = 420;
  const h = 62;
  ctx.fillStyle = 'rgba(8, 14, 34, 0.88)';
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = '#ffd65a';
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 10);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ff6b6b';
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.fillText('REDS', x + 78, y + 24);
  ctx.fillStyle = '#6ea8ff';
  ctx.fillText('BLUES', x + w - 78, y + 24);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.fillText(
    `${world.scoreRed} – ${world.scoreBlue}`,
    x + w / 2,
    y + 25,
  );
  ctx.fillStyle = '#ffd65a';
  ctx.font = 'bold 15px system-ui, sans-serif';
  const clock = clockText(world);
  const label = world.goldenGoal && world.phase === 'play'
    ? `GOLDEN GOAL  ·  ${clock}`
    : world.phase === 'fulltime'
      ? 'FULL TIME'
      : `${clock}  ·  ${world.phase === 'kickoff' ? 'KICK OFF' : 'DERBY'}`;
  ctx.fillText(label, x + w / 2, y + 51);
  ctx.textBaseline = 'alphabetic';
}

function drawHelpStrip(ctx, world) {
  ctx.textAlign = 'center';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(230, 236, 248, 0.92)';
  const line =
    world.phase === 'kickoff'
      ? 'Press SPACE to kick off  ·  WASD / arrows move  ·  SPACE pass  ·  ENTER shoot  ·  SHIFT sprint'
      : 'WASD / arrows move  ·  SPACE pass (or click a teammate)  ·  ENTER shoot (or click the goal)  ·  SHIFT sprint';
  ctx.fillText(line, W / 2, H - 14);
}

function drawBanner(ctx, world) {
  const b = world.banner;
  if (!b) return;
  const pop = b.t < 0.25 ? b.t / 0.25 : 1;
  const alpha = b.t > 2.1 ? Math.max(0, 1 - (b.t - 2.1) / 0.5) : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(W / 2, 300);
  ctx.scale(pop, pop);
  ctx.textAlign = 'center';
  ctx.font = 'bold 92px system-ui, sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.strokeText(b.text, 0, 0);
  ctx.fillStyle = b.text === 'GOAL!' ? '#ffd65a' : '#ffffff';
  ctx.fillText(b.text, 0, 0);
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.lineWidth = 6;
  ctx.strokeText(b.sub, 0, 52);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(b.sub, 0, 52);
  ctx.restore();
}

function drawKickoffHint(ctx, world) {
  if (world.phase !== 'kickoff') return;
  ctx.textAlign = 'center';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.strokeText('Press SPACE to kick off', W / 2, 210);
  ctx.fillText('Press SPACE to kick off', W / 2, 210);
}

export function render(ctx, world, t) {
  ctx.clearRect(0, 0, W, H);
  drawStands(ctx, world, t);
  drawPitch(ctx, t);
  drawGoals(ctx);
  // Draw players sorted so lower ones overlap upper ones.
  const players = [...world.reds, ...world.blues].sort((a, b) => a.y - b.y);
  for (const p of players) drawPlayer(ctx, p, world, t);
  drawBall(ctx, world);
  // Goal flash: a warm wash over the pitch.
  if (world.shotFlash > 0) {
    ctx.fillStyle = `rgba(255, 214, 90, ${(world.shotFlash * 0.10).toFixed(3)})`;
    ctx.fillRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
  }
  drawScoreboard(ctx, world);
  drawHelpStrip(ctx, world);
  drawKickoffHint(ctx, world);
  drawBanner(ctx, world);
}
