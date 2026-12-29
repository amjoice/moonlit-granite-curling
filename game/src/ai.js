// The AI skip. It does not cheat: it searches real deliveries through the
// same physics the player slides on, scores each resulting position the way
// a skip reads an end, then throws the best one it found — with execution
// error set by difficulty, so a club skip misses like a club skip.
import { SHEET, simulate, scoreEnd, distToButton, inHouse, inFreeGuardZone, powerForDistance } from './physics.js';

export const SKIPS = [
  { name: 'Maren Holt', club: 'Harbour Lights', level: 'Club', error: 0.055, search: 90, blurb: 'Steady draw weight, hates a crowded house.' },
  { name: 'Ilya Sorin', club: 'Night Ferry', level: 'Regional', error: 0.032, search: 170, blurb: 'Hits and stays. Guards early, peels late.' },
  { name: 'Sable Quinn', club: 'Aurora Works', level: 'National', error: 0.016, search: 300, blurb: 'Reads ice like print. Rarely gives the button away.' },
];

// How good is this position for `team`, given stones still to come?
export function evaluate(stones, team, stonesLeft, hammerTeam) {
  const { team: scoring, points } = scoreEnd(stones);
  let value = 0;
  if (scoring === team) value += 2.2 + points * 1.15;
  else if (scoring === 1 - team) value -= 2.2 + points * 1.15;
  // Shot stone quality and buried stones are worth keeping.
  const live = stones.filter((s) => !s.out && inHouse(s));
  const mine = live.filter((s) => s.team === team).sort((a, b) => distToButton(a) - distToButton(b));
  const theirs = live.filter((s) => s.team !== team).sort((a, b) => distToButton(a) - distToButton(b));
  if (mine[0]) value += Math.max(0, 1.4 - distToButton(mine[0])) * 0.9;
  if (theirs[0]) value -= Math.max(0, 1.4 - distToButton(theirs[0])) * 0.9;
  // Guards in front of our counting stones protect them.
  for (const s of stones) {
    if (s.out || !inFreeGuardZone(s)) continue;
    const guardsMine = mine.length && Math.abs(s.y - mine[0].y) < 0.55;
    if (s.team === team) value += guardsMine ? 0.34 : 0.1;
    else value -= 0.12;
  }
  // With hammer and stones running out, a blank is better than giving up one.
  if (hammerTeam === team && stonesLeft <= 2 && scoring === -1) value += 0.55;
  if (hammerTeam !== team && stonesLeft <= 2 && scoring === team && points === 1) value -= 0.2;
  return value;
}

function candidateShots(stones, team) {
  const teePower = powerForDistance(SHEET.teeX);
  const shots = [];
  const targets = [];
  // Draws to spots around the button, biased to open ice.
  for (const tx of [32.9, 33.5, SHEET.teeX, 34.5, 35.1]) {
    for (const ty of [-1.1, -0.55, 0, 0.55, 1.1]) targets.push({ x: tx, y: ty, kind: 'draw' });
  }
  // Guards on the centre line and corners.
  for (const ty of [-0.9, -0.35, 0, 0.35, 0.9]) targets.push({ x: 30.1, y: ty, kind: 'guard' });
  // Takeouts / raises on every opposing stone that matters, plus freezes.
  for (const s of stones) {
    if (s.out || s.team === team) continue;
    if (inHouse(s) || inFreeGuardZone(s)) {
      targets.push({ x: s.x, y: s.y, kind: 'takeout', hit: s });
      targets.push({ x: s.x - 0.32, y: s.y, kind: 'freeze', hit: s });
    }
  }
  for (const t of targets) {
    const baseAngle = Math.atan2(t.y, t.x - SHEET.hackX);
    const basePower = t.kind === 'takeout'
      ? powerForDistance(t.x + 3.4)
      : powerForDistance(Math.hypot(t.x, t.y));
    for (const spin of [-1, 1]) {
      // Aim off to allow for curl: the stone bends toward its spin side.
      const curlAllowance = 0.0105 * spin * (t.x / SHEET.teeX);
      shots.push({
        angle: baseAngle - curlAllowance, power: basePower, spin,
        kind: t.kind, label: labelFor(t),
      });
      if (t.kind === 'takeout') {
        shots.push({ angle: baseAngle - curlAllowance, power: basePower * 1.07, spin, kind: 'peel', label: 'Peel it out' });
      }
    }
    void teePower;
  }
  return shots;
}

function labelFor(t) {
  if (t.kind === 'guard') return Math.abs(t.y) < 0.2 ? 'Centre guard' : 'Corner guard';
  if (t.kind === 'takeout') return 'Takeout';
  if (t.kind === 'freeze') return 'Freeze to it';
  if (Math.hypot(t.x - SHEET.teeX, t.y) < 0.4) return 'Draw to the button';
  return t.x < SHEET.teeX - 0.6 ? 'Draw front house' : 'Draw back house';
}

/**
 * Pick a delivery for `team`. ctx: {stonesLeft, hammerTeam, deliveryIndex}.
 * Returns {angle, power, spin, kind, label} with difficulty error applied.
 */
export function chooseShot(stones, team, skip, ctx, rng = Math.random) {
  const candidates = candidateShots(stones, team);
  // Shuffle then cap the search so weaker skips genuinely look at less.
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  let best = null;
  for (const c of candidates.slice(0, skip.search)) {
    // Free-guard rule: never pick a shot that removes a protected guard.
    const { stones: after } = simulate(stones, team, c.angle, c.power, c.spin);
    if (ctx.deliveryIndex < 4) {
      const removedGuard = stones.some((s) => {
        if (s.team === team || s.out || !inFreeGuardZone(s)) return false;
        const now = after.find((a) => a.id === s.id);
        return now && now.out;
      });
      if (removedGuard) continue;
    }
    const value = evaluate(after, team, ctx.stonesLeft, ctx.hammerTeam)
      + (c.kind === 'draw' ? 0.03 : 0);
    if (!best || value > best.value) best = { ...c, value };
  }
  if (!best) best = { angle: 0, power: powerForDistance(SHEET.teeX), spin: 1, kind: 'draw', label: 'Draw to the button' };
  // Execution error: angle and weight wobble, scaled by the skip's level.
  const wobble = () => (rng() + rng() + rng() - 1.5) / 1.5;
  best.angle += wobble() * skip.error * 0.11;
  best.power *= 1 + wobble() * skip.error * 0.85;
  return best;
}
