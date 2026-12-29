// Moonlit Granite — pure curling physics. No DOM here: the same module drives
// the live game, the AI skip's shot search, the aim predictor and node tests.
// World units are metres. x runs hack -> far house, y is across the sheet.

export const SHEET = {
  hackX: 0,          // delivery point
  hogNearX: 6.4,     // near hog line
  hogFarX: 27.4,     // far hog line: a stone must fully cross it
  teeX: 34.0,        // centre of the house (the button)
  backX: 36.6,       // back line: stones fully past it are out
  halfWidth: 2.375,  // sheet is 4.75 m wide
  houseR: 1.83,      // 12-foot ring radius
  stoneR: 0.145,
};

export const RINGS = [
  { r: 1.83, name: '12-foot' },
  { r: 1.22, name: '8-foot' },
  { r: 0.61, name: '4-foot' },
  { r: 0.15, name: 'button' },
];

const BASE_FRICTION = 0.115;   // m/s^2 deceleration on pebbled ice
const SWEEP_RELIEF = 0.42;     // sweeping cuts friction by up to this fraction
const CURL = 0.016;            // lateral acceleration from rotation, scaled by spin
const RESTITUTION = 0.92;      // granite on granite is lively
const STOP_SPEED = 0.012;

let nextId = 1;
export function makeStone(team, x, y) {
  return {
    id: nextId++, team, x, y, vx: 0, vy: 0, spin: 0, angle: Math.random() * 6.28,
    moving: false, out: false, delivered: false, touched: false, trail: [],
  };
}

export function cloneStones(stones) {
  return stones.map((s) => ({ ...s, trail: [] }));
}

export function speed(s) { return Math.hypot(s.vx, s.vy); }
export function distToButton(s) { return Math.hypot(s.x - SHEET.teeX, s.y); }
export function inHouse(s) { return distToButton(s) <= SHEET.houseR + SHEET.stoneR; }
export function inPlay(s) {
  return !s.out && Math.abs(s.y) <= SHEET.halfWidth + SHEET.stoneR && s.x <= SHEET.backX + SHEET.stoneR;
}
// Free-guard zone: between far hog line and tee line, outside the house.
export function inFreeGuardZone(s) {
  return s.x > SHEET.hogFarX && s.x < SHEET.teeX && !inHouse(s) && Math.abs(s.y) < SHEET.halfWidth;
}

/**
 * Advance every stone by dt seconds.
 * opts.sweep: 0..1 sweeping effort applied to opts.sweepStoneId (the delivered
 * stone); sweeping lowers its friction and straightens its curl.
 * Returns collision events [{a, b, impact}] for sound and commentary.
 */
export function step(stones, dt, opts = {}) {
  const events = [];
  const sub = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / sub;
  for (let k = 0; k < sub; k++) {
    for (const s of stones) {
      if (s.out || !s.moving) continue;
      const v = speed(s);
      if (v <= STOP_SPEED) { s.vx = 0; s.vy = 0; s.moving = false; continue; }
      const swept = s.id === opts.sweepStoneId ? (opts.sweep || 0) : 0;
      // Friction grows slightly as the stone slows (pebble bite), which is
      // what makes draw weight a skill: the last metre is the hard one.
      let friction = BASE_FRICTION * (1 + 0.55 * Math.exp(-v * 2.2));
      friction *= 1 - SWEEP_RELIEF * swept;
      const ux = s.vx / v, uy = s.vy / v;
      // Curl: rotation drags the stone sideways, stronger late in the slide.
      const curlAccel = CURL * s.spin * (1 - 0.75 * swept) * Math.max(0, Math.min(1, 0.3 + (1.7 - v)));
      const ax = -friction * ux - curlAccel * uy;
      const ay = -friction * uy + curlAccel * ux;
      s.vx += ax * h; s.vy += ay * h;
      if (s.vx * ux + s.vy * uy <= 0) { s.vx = 0; s.vy = 0; s.moving = false; continue; }
      s.x += s.vx * h; s.y += s.vy * h;
      s.angle += s.spin * h * 0.9;
      if (Math.abs(s.y) > SHEET.halfWidth + SHEET.stoneR || s.x > SHEET.backX + SHEET.stoneR || s.x < -1.5) {
        s.out = true; s.moving = false;
      }
    }
    // Stone-stone collisions: equal masses, elastic with restitution.
    for (let i = 0; i < stones.length; i++) {
      const a = stones[i];
      if (a.out) continue;
      for (let j = i + 1; j < stones.length; j++) {
        const b = stones[j];
        if (b.out) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const min = SHEET.stoneR * 2;
        if (d2 >= min * min || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        const overlap = (min - d) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const along = rvx * nx + rvy * ny;
        if (along >= 0) continue;
        const impulse = (-(1 + RESTITUTION) * along) / 2;
        a.vx -= impulse * nx; a.vy -= impulse * ny;
        b.vx += impulse * nx; b.vy += impulse * ny;
        // A struck stone picks up a whisper of the shooter's rotation.
        b.spin += a.spin * 0.18; a.spin *= 0.82;
        a.moving = speed(a) > STOP_SPEED; b.moving = speed(b) > STOP_SPEED;
        a.touched = true; b.touched = true;
        if (-along > 0.08) events.push({ a: a.id, b: b.id, impact: -along });
      }
    }
  }
  return events;
}

export function anyMoving(stones) { return stones.some((s) => s.moving && !s.out); }

/** Simulate a delivery to rest. Used by the AI and the aim predictor. */
export function simulate(stones, team, angle, power, spin, sweep = 0) {
  const sim = cloneStones(stones);
  const shot = makeStone(team, SHEET.hackX, 0);
  shot.vx = Math.cos(angle) * power; shot.vy = Math.sin(angle) * power;
  shot.spin = spin; shot.moving = true; shot.delivered = true;
  sim.push(shot);
  const path = [{ x: shot.x, y: shot.y }];
  let t = 0;
  while (anyMoving(sim) && t < 40) {
    step(sim, 1 / 60, { sweep, sweepStoneId: shot.id });
    t += 1 / 60;
    if (path.length === 0 || Math.hypot(shot.x - path[path.length - 1].x, shot.y - path[path.length - 1].y) > 0.8) {
      path.push({ x: shot.x, y: shot.y });
    }
  }
  return { stones: sim, shot, path, seconds: t };
}

/**
 * Score an end: the team with the stone closest to the button scores one for
 * every stone closer than the opponent's best. Returns {team, points} with
 * team = -1 for a blank end.
 */
export function scoreEnd(stones) {
  const live = stones.filter((s) => inPlay(s) && inHouse(s));
  if (!live.length) return { team: -1, points: 0, counting: [] };
  const sorted = [...live].sort((a, b) => distToButton(a) - distToButton(b));
  const winner = sorted[0].team;
  const counting = [];
  for (const s of sorted) {
    if (s.team !== winner) break;
    counting.push(s.id);
  }
  return { team: winner, points: counting.length, counting };
}

/** Shot power (initial m/s) that stops near targetX with no contact. */
const powerCache = new Map();
export function powerForDistance(targetX, sweep = 0) {
  const key = `${targetX.toFixed(2)}:${sweep}`;
  if (powerCache.has(key)) return powerCache.get(key);
  let power;
  if (targetX > SHEET.backX - 0.4) {
    // Through-the-house weights: extrapolate from tee weight (distance grows
    // with the square of release speed on this ice).
    power = powerForDistance(SHEET.teeX, sweep) * Math.sqrt(targetX / SHEET.teeX);
  } else {
    // Invert by bisection on the real integrator so the weight guide is honest.
    let lo = 0.5, hi = 4.2;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const { shot } = simulate([], 0, 0, mid, 0, sweep);
      if (shot.x < targetX) lo = mid; else hi = mid;
    }
    power = (lo + hi) / 2;
  }
  powerCache.set(key, power);
  return power;
}

// Named weights for the power meter, as fractions of a full-power delivery.
export const WEIGHTS = [
  { name: 'Guard', x: 29.6 },
  { name: 'Front house', x: 32.6 },
  { name: 'Tee', x: SHEET.teeX },
  { name: 'Back house', x: 35.4 },
  { name: 'Hack', x: 36.4 },
];
