# Floodlight Derby

[![make.fun](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/gengwong633/soccer-game/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/gengwong633/soccer-game/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)

A small-sided street-football match under floodlights — a complete,
playable soccer game in plain HTML, CSS and canvas JavaScript, built for
the [make.fun best soccer game bounty](https://make.fun/bounty/best-soccer-game-20261207-1600).

You control the **Ember Reds** against the **Azure Blues**, 4v4, in a
3-minute derby. First to 3 goals wins, or the higher score at full time;
a draw goes to golden goal.

## Play

Run `node serve.ts` and open http://localhost:8080 — no build step, no
network requests.

- **Move:** WASD / arrow keys
- **Pass:** SPACE, or click a teammate — the ball travels along the ground to them
- **Shoot:** ENTER, or click the goal — the ball rises and curves at the far corner
- **Sprint:** hold SHIFT — drains stamina, which refills when you stop sprinting

Teammates spread out and make runs, opponents press the ball-carrier and
mark, and the keeper dives at shots. A goal brings a flash, a GOAL!
banner and a crowd wave; full time brings the whistle and the final score.

## Deterministic states

- `?shot=start&seed=1` — kickoff lineups
- `?shot=play&seed=1` — mid-match pass in flight, Reds 1–0, 01:47 left
- `?shot=play2&seed=1` — shot rising at goal, keeper diving
- `?shot=end&seed=1` — full time, Reds 2–1

## Layout

- `game/index.html` — page shell
- `game/styles.css` — page chrome
- `game/src/random.js` — seeded randomness
- `game/src/world.js` — match state, physics, rules, AI
- `game/src/render.js` — canvas drawing: pitch, stands, crowd, scoreboard
- `game/src/input.js` — keyboard + mouse
- `game/src/audio.js` — WebAudio kick, whistle and crowd (no audio files)
- `game/src/shots.js` — deterministic screenshot states
- `game/src/main.js` — frame loop and wiring
- `main.ts` — make.fun entrypoint: copies `game/` + `screenshots/` and writes `dossier.json`
