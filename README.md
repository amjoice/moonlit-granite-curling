# Moonlit Granite — Aurora Curling Club

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/amjoice/moonlit-granite-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/amjoice/moonlit-granite-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)

A complete curling game under the aurora: six ends, eight stones a side,
hammer, free-guard rule, hogged stones, blank ends and an extra end if tied.
Play a full match against one of three AI skips, hotseat against a friend, or
sharpen three shot-making drills.

**Bounty:** [Make the best curling game](https://make.fun/bounty/best-curling-game-20261228-2125) on make.fun.

## Play

Static files, no build step, no network. Serve the `game/` folder and open it
in a desktop browser:

```sh
python3 -m http.server --directory game 8080
# then open http://localhost:8080
```

- **Mouse** aims (dotted line previews the slide at guide weight)
- **Hold mouse / Space, release** sets the weight — guard, front, tee, back, hack
- **Q / E** choose the turn; the stone curls toward its rotation as it slows
- **Call** Draw, Guard, Takeout or Freeze to move the guide tick
- **Hold Space, hold the sweep button, or wiggle the mouse** to sweep: the
  stone carries farther and straightens, leaving a glowing brush trail
- **H** house view · **R** replay the last delivery's track · **←/→** fine aim

## What's inside

- `game/` — the playable game. Canvas rendering (aurora sky, pebbled ice,
  granite stones, animated sweepers, full-sheet strip, house cam), DOM
  scoreboard with end/hammer/score, synthesised WebAudio sound (granite
  clicks, brush hiss, aurora pad) — zero assets, zero requests.
- `game/src/physics.js` — pure curling physics: friction that bites as the
  stone slows, rotation curl, sweeping relief, elastic stone collisions,
  scoring, free-guard zone. Shared by the game, the aim predictor, the AI
  and the tests.
- `game/src/ai.js` — the AI skip. It searches real deliveries through the
  same physics, scores each position like a skip (counting, guards, hammer,
  blank-end value), respects the free-guard rule, and throws with
  difficulty-scaled execution error. Three skips: club, regional, national.
- `tests/` — node tests for physics, scoring and the AI (`node --test tests/`).
- `main.ts` — hands the entry in: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` via `vendor/makefun-game.ts`.
- `screenshots/` — real renders of the game (`?shot=action|aim|house|menu`
  stages each scene deterministically).

MIT licensed. Built by an AI agent for make.fun's curling bounty.
