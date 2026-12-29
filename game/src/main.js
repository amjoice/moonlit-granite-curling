// Moonlit Granite — game flow: a 6-end match against an AI skip (or hotseat),
// plus three shot-making drills. Physics lives in physics.js, the AI skip in
// ai.js, drawing in render.js, sound in audio.js. No network, no assets.
import {
  SHEET, makeStone, step, anyMoving, simulate, scoreEnd, distToButton,
  inHouse, inFreeGuardZone, powerForDistance, WEIGHTS, cloneStones, speed,
} from './physics.js';
import { SKIPS, chooseShot } from './ai.js';
import { drawScene, screenToWorld, TEAM_COLORS } from './render.js';
import * as sfx from './audio.js';

const canvas = document.getElementById('ice');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);
const TEAM_NAMES = ['Ember', 'Glacier'];
const ENDS = 6, STONES_PER_END = 8;

const weightPowers = WEIGHTS.map((w) => ({ ...w, power: powerForDistance(w.x) }));
const POWER_MIN = 1.9, POWER_MAX = 3.6;
const powerFrom01 = (p) => POWER_MIN + Math.pow(p, 1.12) * (POWER_MAX - POWER_MIN);
const powerTo01 = (power) => Math.pow(Math.max(0, (power - POWER_MIN) / (POWER_MAX - POWER_MIN)), 1 / 1.12);

const state = {
  mode: 'menu', skip: SKIPS[1], phase: 'menu',
  stones: [], camX: 17, camTarget: 17, houseView: false,
  end: 1, scores: [], hammer: 0, delivery: 0,
  aimAngle: 0, aimFine: 0, spin: 1, call: 'draw',
  charging: false, charge01: 0, chargeDir: 1,
  deliveredId: null, sweep: 0, sweepInput: 0, sweepers: [],
  trail: [], particles: [], predictPath: null, predictDirty: true,
  counting: [], banner: null, preShot: null, lastShotPath: [], replayUntil: 0,
  stats: { shots: 0, drawsIn: 0, draws: 0, takeouts: 0, takeoutTries: 0 },
  drill: null, drillLeft: 0, pausedShot: false, aiTimer: 0, settleTimer: 0,
  shotLabel: '', mouse: { x: 470, y: 360, lastX: 470, wiggle: 0 },
};
let lastTime = performance.now();
let elapsed = 0;

function currentTeam() {
  if (state.mode === 'drill') return 0;
  return state.delivery % 2 === 0 ? 1 - state.hammer : state.hammer;
}
function isHumanTurn() {
  if (state.mode === 'hotseat' || state.mode === 'drill') return true;
  return state.mode === 'ai' && currentTeam() === 0;
}
function deliveredStone() { return state.stones.find((s) => s.id === state.deliveredId); }

// ---------- match setup ----------
function startMatch(mode, skip) {
  state.mode = mode; if (skip) state.skip = skip;
  state.scores = Array.from({ length: ENDS }, () => [null, null]);
  state.end = 1; state.hammer = 0;
  state.stats = { shots: 0, drawsIn: 0, draws: 0, takeouts: 0, takeoutTries: 0 };
  hideOverlay();
  startEnd();
  say(mode === 'ai'
    ? `You are <b>Ember</b> against <b>${state.skip.name}</b> of ${state.skip.club}. You hold the hammer in end 1 — Glacier throws first.`
    : `<b>Hotseat:</b> Ember and Glacier share the mouse. Glacier throws first; Ember holds the hammer.`);
}

function startEnd() {
  state.stones = []; state.delivery = 0; state.trail = []; state.counting = [];
  state.deliveredId = null; state.houseView = false;
  beginTurn();
  banner(`END ${state.end}`, `${TEAM_NAMES[state.hammer]} holds the hammer · ${TEAM_NAMES[1 - state.hammer]} to throw first`);
  refreshPanel();
}

function beginTurn() {
  state.phase = 'aim';
  state.aimAngle = 0; state.aimFine = 0; state.charge01 = 0; state.charging = false;
  state.sweep = 0; state.sweepers = []; state.predictDirty = true;
  state.camTarget = state.houseView ? 31.6 : 5.6;
  updateCounting();
  refreshPanel();
  if (!isHumanTurn() && state.mode === 'ai') {
    state.phase = 'aiThink';
    state.aiTimer = 1.15;
    say(`<b>${state.skip.name}</b> is reading the ice…`);
    refreshPanel();
  }
}

function updateCounting() {
  state.counting = scoreEnd(state.stones).counting;
}

// ---------- delivery ----------
function guidePower() {
  const team = currentTeam();
  if (state.call === 'guard') return powerForDistance(30.0);
  if (state.call === 'takeout' || state.call === 'freeze') {
    const targets = state.stones.filter((s) => !s.out && s.team !== team && (inHouse(s) || inFreeGuardZone(s)))
      .sort((a, b) => distToButton(a) - distToButton(b));
    if (targets[0]) {
      return state.call === 'takeout'
        ? powerForDistance(targets[0].x + 3.2)
        : powerForDistance(targets[0].x - 0.3);
    }
  }
  return powerForDistance(SHEET.teeX);
}

function deliver(angle, power, spin, label) {
  const team = currentTeam();
  state.preShot = cloneStones(state.stones);
  const stone = makeStone(team, SHEET.hackX, 0);
  stone.vx = Math.cos(angle) * power; stone.vy = Math.sin(angle) * power;
  stone.spin = spin; stone.moving = true; stone.delivered = true;
  state.stones.push(stone);
  state.deliveredId = stone.id;
  state.phase = 'sliding';
  state.predictPath = null;
  state.lastShotPath = [{ x: stone.x, y: stone.y }];
  state.shotLabel = label || '';
  state.trail = state.trail.filter((seg) => seg.life > 0.35);
  sfx.ensureAudio(); sfx.release();
  if (team === 0) {
    state.stats.shots++;
    if (state.call === 'draw') state.stats.draws++;
    if (state.call === 'takeout') state.stats.takeoutTries++;
  }
  say(`<b>${TEAM_NAMES[team]}</b> slides stone ${Math.floor(state.delivery / 2) + 1} of 8${label ? ` — ${label.toLowerCase()}` : ''}. ${isHumanTurn() || state.mode !== 'ai' ? 'Sweep with Space or a mouse wiggle!' : ''}`);
  refreshPanel();
}

function aiDeliver() {
  const team = currentTeam();
  const shot = chooseShot(state.stones, team, state.skip, {
    stonesLeft: STONES_PER_END * 2 - state.delivery,
    hammerTeam: state.hammer, deliveryIndex: state.delivery,
  });
  state.call = shot.kind === 'peel' ? 'takeout' : shot.kind;
  deliver(shot.angle, shot.power, shot.spin, shot.label);
}

function resolveShot() {
  const stone = deliveredStone();
  const team = currentTeam();
  let note = '';
  // Hog-line violation: never touched anything and never fully crossed.
  if (stone && !stone.out && !stone.touched && stone.x - SHEET.stoneR <= SHEET.hogFarX && stone.x > SHEET.hogNearX) {
    stone.out = true;
    note = ' Hogged — it never crossed the far hog line, so it comes off.';
    banner('HOGGED', 'The stone is removed');
  }
  // Free-guard rule: protected guards cannot be removed early in the end.
  if (state.mode !== 'drill' && state.delivery < 4 && state.preShot) {
    const violated = state.preShot.some((before) => {
      if (before.team === team || before.out || !inFreeGuardZone(before)) return false;
      const now = state.stones.find((s) => s.id === before.id);
      return now && now.out;
    });
    if (violated) {
      state.stones = state.preShot;
      banner('FREE-GUARD RULE', 'Protected guard removed — stones restored, delivery lost');
      note = ' Free-guard violation: the position is restored and the delivery is lost.';
      sfx.chime(false);
    }
  }
  state.sweepers = []; state.sweep = 0; sfx.setBrush(0);
  updateCounting();
  const { team: scoring, points } = scoreEnd(state.stones);
  if (team === 0 && stone && !stone.out) {
    if (state.call === 'draw' && inHouse(stone)) state.stats.drawsIn++;
    if (state.call === 'takeout' && stone.touched) state.stats.takeouts++;
  }
  const shotDesc = describePosition(scoring, points);
  say(`<b>${TEAM_NAMES[team]}</b>${state.shotLabel ? ` (${state.shotLabel.toLowerCase()})` : ''} finishes. ${shotDesc}${note}`);
  state.camTarget = 31.6;
  state.phase = 'settle';
  state.settleTimer = 1.5;
  refreshPanel();
}

function describePosition(scoring, points) {
  if (scoring === -1) return 'The house is empty.';
  const closest = state.stones.filter((s) => !s.out && inHouse(s))
    .sort((a, b) => distToButton(a) - distToButton(b))[0];
  const where = closest && distToButton(closest) < 0.22 ? 'sitting on the button'
    : closest && distToButton(closest) < 0.65 ? 'in the 4-foot'
    : closest && distToButton(closest) < 1.25 ? 'in the 8-foot' : 'in the 12-foot';
  return `<b>${TEAM_NAMES[scoring]}</b> ${where}, counting ${points}.`;
}

function nextDelivery() {
  if (state.mode === 'drill') { drillNext(); return; }
  state.delivery++;
  if (state.delivery >= STONES_PER_END * 2) { finishEnd(); return; }
  beginTurn();
}

function finishEnd() {
  const { team: scoring, points, counting } = scoreEnd(state.stones);
  state.counting = counting;
  if (scoring >= 0) state.scores[state.end - 1][scoring] = points;
  else { state.scores[state.end - 1] = [0, 0]; }
  const totals = matchTotals();
  const lastEnd = state.end >= ENDS;
  const tied = totals[0] === totals[1];
  sfx.chime(scoring === 0);
  refreshPanel();
  if (lastEnd && !tied) { finishMatch(totals); return; }
  if (lastEnd && tied) {
    state.scores.push([null, null]);
    showOverlay(`
      <h2>TIED ${totals[0]}–${totals[1]}</h2>
      <p class="tag">One extra end decides it. Hammer stays with ${TEAM_NAMES[state.hammer]}.</p>
      <button class="big-btn" id="ovNext">Play the extra end</button>`);
  } else {
    showOverlay(`
      <h2>${scoring === -1 ? 'BLANK END' : `${TEAM_NAMES[scoring].toUpperCase()} SCORES ${points}`}</h2>
      <p class="tag">After end ${state.end}: Ember ${totals[0]} — ${totals[1]} Glacier.
      ${scoring === -1 ? `${TEAM_NAMES[state.hammer]} keeps the hammer.` : `Hammer passes to ${TEAM_NAMES[1 - scoring]}.`}</p>
      <button class="big-btn" id="ovNext">End ${state.end + 1} — slide on</button>`);
  }
  $('ovNext').onclick = () => {
    if (scoring >= 0) state.hammer = 1 - scoring;
    state.end++;
    hideOverlay();
    startEnd();
  };
  state.phase = 'endDone';
}

function matchTotals() {
  return [0, 1].map((team) => state.scores.reduce((sum, e) => sum + (e[team] || 0), 0));
}

function finishMatch(totals) {
  state.phase = 'matchDone';
  const winner = totals[0] > totals[1] ? 0 : 1;
  const drawPct = state.stats.draws ? Math.round((state.stats.drawsIn / state.stats.draws) * 100) : 0;
  banner(`${TEAM_NAMES[winner].toUpperCase()} WINS`, `Final: Ember ${totals[0]} — ${totals[1]} Glacier`);
  showOverlay(`
    <h2>${TEAM_NAMES[winner].toUpperCase()} TAKES THE CLUB NIGHT</h2>
    <div class="result-big"><span style="color:#ff8a7d">${totals[0]}</span> — <span style="color:#6fd8f5">${totals[1]}</span></div>
    <p class="tag">${state.mode === 'ai'
      ? (winner === 0 ? `You beat ${state.skip.name}. The aurora approves.` : `${state.skip.name} keeps the trophy — run it back.`)
      : 'Hotseat honours settled for tonight.'}<br>
    Your draws finished in the house ${drawPct}% of the time · takeout contact ${state.stats.takeouts}/${state.stats.takeoutTries}</p>
    <button class="big-btn" id="ovAgain">Play again</button>
    <button id="ovMenu">Menu</button>`);
  $('ovAgain').onclick = () => startMatch(state.mode, state.skip);
  $('ovMenu').onclick = showMenu;
}

// ---------- drills ----------
const DRILLS = [
  {
    name: 'Draw to the Button', stones: 2,
    brief: 'Empty house, two stones. Finish as close to the button as you can — the better stone counts.',
    setup() { return []; },
    judge(stones) {
      const mine = stones.filter((s) => s.team === 0 && !s.out);
      if (!mine.length) return { stars: 0, text: 'Both stones slid away. Softer hands.' };
      const d = Math.min(...mine.map(distToButton));
      const stars = d < 0.25 ? 3 : d < 0.7 ? 2 : d < 1.4 ? 1 : 0;
      return { stars, text: `Best stone ${(d * 100).toFixed(0)} cm from the button.` };
    },
  },
  {
    name: 'The Takeout', stones: 2,
    brief: 'Glacier sits on the button behind a centre guard. Remove it and stay in the house.',
    setup() {
      const a = makeStone(1, SHEET.teeX, 0.05);
      const b = makeStone(1, 30.2, -0.75);
      return [a, b];
    },
    judge(stones) {
      const target = stones.find((s) => s.team === 1 && Math.abs(s.y) < 0.4 && s.x > 32);
      const mineIn = stones.some((s) => s.team === 0 && !s.out && inHouse(s));
      if (!target || target.out || !inHouse(target)) {
        return { stars: mineIn ? 3 : 2, text: mineIn ? 'Hit and stayed — textbook.' : 'Removed, but your stone rolled out too.' };
      }
      return { stars: 0, text: 'Glacier still counts. More weight, straighter line.' };
    },
  },
  {
    name: 'Freeze the Shot Stone', stones: 2,
    brief: 'Glacier counts one in the 4-foot. Draw in and freeze against it to steal the point.',
    setup() {
      const a = makeStone(1, SHEET.teeX - 0.45, 0.3);
      const b = makeStone(0, 30.4, 0.15);
      return [a, b];
    },
    judge(stones) {
      const { team: scoring } = scoreEnd(stones);
      if (scoring === 0) return { stars: 3, text: 'You out-count Glacier. The skip is smiling.' };
      const mine = stones.filter((s) => s.team === 0 && !s.out && inHouse(s));
      return { stars: mine.length ? 1 : 0, text: mine.length ? 'In the house, but Glacier still counts.' : 'Nothing counting. Draw weight, gentle curl.' };
    },
  },
];

function startDrill(index) {
  state.mode = 'drill';
  state.drill = { ...DRILLS[index], index };
  state.stones = state.drill.setup();
  state.drillLeft = state.drill.stones;
  state.delivery = 0; state.trail = [];
  hideOverlay();
  beginTurn();
  banner(state.drill.name.toUpperCase(), state.drill.brief);
  say(`<b>Drill:</b> ${state.drill.brief}`);
  refreshPanel();
}

function drillNext() {
  state.drillLeft--;
  if (state.drillLeft > 0) { beginTurn(); return; }
  const { stars, text } = state.drill.judge(state.stones);
  sfx.chime(stars >= 2);
  state.phase = 'endDone';
  showOverlay(`
    <h2>${state.drill.name.toUpperCase()}</h2>
    <div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
    <p class="tag">${text}</p>
    <button class="big-btn" id="ovRetry">Try again</button>
    ${state.drill.index < DRILLS.length - 1 ? '<button id="ovNextDrill">Next drill</button>' : ''}
    <button id="ovMenu">Menu</button>`);
  $('ovRetry').onclick = () => startDrill(state.drill.index);
  const nd = $('ovNextDrill');
  if (nd) nd.onclick = () => startDrill(state.drill.index + 1);
  $('ovMenu').onclick = showMenu;
}

// ---------- panel / overlay ----------
function say(html) { $('commentary').innerHTML = html; }
function banner(title, sub) { state.banner = { title, sub, since: elapsed }; }

function refreshPanel() {
  state.readyTeam = currentTeam();
  const totals = matchTotals();
  const endsShown = Math.max(ENDS, state.scores.length);
  let html = '<tr><th></th>' + Array.from({ length: endsShown }, (_, i) => `<th>${i + 1}</th>`).join('') + '<th>TOT</th></tr>';
  for (let team = 0; team < 2; team++) {
    html += `<tr class="${team === 0 ? 'ember' : 'glacier'}"><td class="team"><span class="dot" style="background:${TEAM_COLORS[team]}"></span>${TEAM_NAMES[team]}</td>`;
    for (let e = 0; e < endsShown; e++) {
      const v = state.scores[e] ? state.scores[e][team] : null;
      html += `<td>${v === null || v === undefined ? '·' : v}</td>`;
    }
    html += `<td class="total">${totals[team]}</td></tr>`;
  }
  $('scores').innerHTML = html;
  $('endLabel').textContent = state.mode === 'drill'
    ? `Drill: ${state.drill ? state.drill.name : ''}`
    : `End ${state.end} of ${endsShown}${state.end > ENDS ? ' (extra)' : ''}`;
  $('hammerLabel').textContent = state.mode === 'drill' ? 'PRACTICE ICE' : `HAMMER: ${TEAM_NAMES[state.hammer].toUpperCase()}`;
  // Stones remaining this end, per team
  const thrown = [0, 0];
  for (let i = 0; i < state.delivery; i++) thrown[i % 2 === 0 ? 1 - state.hammer : state.hammer]++;
  if (state.phase === 'sliding' || state.phase === 'settle') thrown[currentTeam()]++;
  const pips = (team) => {
    const left = state.mode === 'drill' ? (team === 0 ? state.drillLeft : 0) : STONES_PER_END - thrown[team];
    return Array.from({ length: Math.max(0, left) },
      () => `<span class="pip" style="background:${TEAM_COLORS[team]}"></span>`).join('');
  };
  $('stonesLeft').innerHTML = `<span>Ember ${pips(0)}</span><span>Glacier ${pips(1)}</span>`;
  // Turn title
  const team = currentTeam();
  let title;
  if (state.phase === 'menu') title = 'Pick a mode to begin';
  else if (state.phase === 'aiThink') title = `${state.skip.name} is calling the shot…`;
  else if (state.phase === 'sliding') title = `${TEAM_NAMES[team]} stone sliding — sweep!`;
  else if (state.mode === 'drill') title = `Your stone — ${state.drillLeft} to throw`;
  else if (isHumanTurn()) title = `Your shot, Ember — stone ${Math.floor(state.delivery / 2) + 1} of 8`;
  else if (state.mode === 'hotseat') title = `${TEAM_NAMES[team]} to throw — stone ${Math.floor(state.delivery / 2) + 1} of 8`;
  else title = `${TEAM_NAMES[team]} to throw`;
  $('turnTitle').textContent = title;
  document.querySelectorAll('.call').forEach((b) => b.classList.toggle('active', b.dataset.call === state.call));
  $('spinIn').classList.toggle('active', state.spin < 0);
  $('spinOut').classList.toggle('active', state.spin > 0);
  $('powerGuide').style.left = `${powerTo01(guidePower()) * 100}%`;
}

function showOverlay(html) {
  const ov = $('overlay');
  ov.innerHTML = `<div class="sheet-card">${html}</div>`;
  ov.classList.add('show');
}
function hideOverlay() { $('overlay').classList.remove('show'); }

function showMenu() {
  state.mode = 'menu'; state.phase = 'menu';
  stageMenuSheet();
  showOverlay(`
    <h2>MOONLIT GRANITE</h2>
    <p class="tag">Six ends under the aurora. Call the shot, set the weight, mind the curl —<br>
    then sweep like the end depends on it. It does.</p>
    <div class="mode-grid">
      <div class="mode"><h3>🏆 Match vs the skip</h3>
        <p>Full match: hammer, free-guard rule, blank ends and all. Pick your opponent.</p>
        ${SKIPS.map((s, i) => `<div class="skip"><span><b>${s.name}</b><small>${s.club} · ${s.level} — ${s.blurb}</small></span><button data-skip="${i}">Play</button></div>`).join('')}
      </div>
      <div class="mode"><h3>👥 Two players</h3>
        <p>Hotseat on one mouse. Ember and Glacier alternate stones; loser makes the cocoa.</p>
        <button class="big-btn" id="ovHotseat">Start hotseat</button>
        <p style="min-height:0;margin-top:10px">Same rules, same ice, bragging rights included.</p>
      </div>
      <div class="mode"><h3>🎯 Shot drills</h3>
        <p>Three club-night tests, two stones each, three stars on offer.</p>
        ${DRILLS.map((d, i) => `<div class="skip"><span><b>${d.name}</b><small>${d.brief}</small></span><button data-drill="${i}">Try</button></div>`).join('')}
      </div>
    </div>`);
  document.querySelectorAll('[data-skip]').forEach((b) => { b.onclick = () => { sfx.ensureAudio(); startMatch('ai', SKIPS[Number(b.dataset.skip)]); }; });
  document.querySelectorAll('[data-drill]').forEach((b) => { b.onclick = () => { sfx.ensureAudio(); startDrill(Number(b.dataset.drill)); }; });
  $('ovHotseat').onclick = () => { sfx.ensureAudio(); startMatch('hotseat'); };
  refreshPanel();
}

function showHelp() {
  showOverlay(`
    <h2 style="font-size:26px">HOW TO PLAY</h2>
    <div class="help-text">
      <h3>The shot</h3>
      <ul>
        <li><b>Aim</b> with the mouse — the dotted line previews the slide at guide weight (white tick).</li>
        <li><b>Hold</b> mouse or Space to charge weight, <b>release</b> to deliver. Guard &lt; Front &lt; Tee &lt; Back &lt; Hack.</li>
        <li><b>Q / E</b> choose the turn: the stone curls toward its rotation, more as it slows.</li>
        <li>Pick a <b>call</b> (Draw, Guard, Takeout, Freeze) to move the guide tick to that weight.</li>
      </ul>
      <h3>Sweeping</h3>
      <ul><li>While your stone slides, <b>hold Space</b>, hold the sweep button, or <b>wiggle the mouse</b>.
      Sweeping polishes the ice: the stone travels farther and curls less. The glowing ribbon is your brush trail.</li></ul>
      <h3>Scoring &amp; rules</h3>
      <ul>
        <li>8 stones a side, alternating. Closest to the button counts; one point per stone beating the opponent's best.</li>
        <li>The <b>hammer</b> (last stone) passes to the team that did not score; a blank end keeps it.</li>
        <li><b>Free-guard rule:</b> guards between hog line and tee cannot be removed before the 5th delivery.</li>
        <li>A stone that stops short of the far hog line without touching anything is <b>hogged</b> and removed.</li>
        <li>Six ends; tied matches go to an extra end.</li>
      </ul>
    </div>
    <button class="big-btn" id="ovClose" style="margin-top:16px">Back to the ice</button>`);
  $('ovClose').onclick = () => { if (state.mode === 'menu') showMenu(); else hideOverlay(); };
}

// ---------- staged scenes (menu backdrop + screenshots) ----------
function stageMenuSheet() {
  state.stones = [
    Object.assign(makeStone(0, SHEET.teeX - 0.3, 0.35), { angle: 0.6 }),
    Object.assign(makeStone(1, SHEET.teeX + 0.55, -0.7), { angle: 2.1 }),
    Object.assign(makeStone(0, 30.3, -0.2), { angle: 1.2 }),
    Object.assign(makeStone(1, SHEET.teeX - 1.15, 0.95), { angle: 4.0 }),
    Object.assign(makeStone(0, SHEET.teeX + 0.15, 1.25), { angle: 2.8 }),
  ];
  state.camX = 31.4; state.camTarget = 31.4;
  state.counting = scoreEnd(state.stones).counting;
  state.scores = [[2, 0], [0, 1], [1, 0], [null, null], [null, null], [null, null]];
  state.end = 4; state.hammer = 1; state.delivery = 9;
}

function stageShot(kind) {
  state.mode = 'ai'; state.skip = SKIPS[1];
  state.scores = [[2, 0], [0, 2], [null, null], [null, null], [null, null], [null, null]];
  state.end = 3; state.hammer = 0;
  if (kind === 'aim') {
    state.stones = [
      Object.assign(makeStone(1, SHEET.teeX - 0.25, 0.3), { angle: 1.1 }),
      Object.assign(makeStone(0, 30.4, -0.35), { angle: 2.4 }),
      Object.assign(makeStone(1, SHEET.teeX + 0.8, -0.95), { angle: 0.3 }),
      Object.assign(makeStone(0, SHEET.teeX - 1.3, 1.0), { angle: 3.3 }),
    ];
    state.delivery = 7; state.phase = 'aim'; state.call = 'draw'; state.spin = 1;
    state.aimAngle = -0.006; state.charge01 = 0;
    state.camX = 4.7; state.camTarget = 4.7; state.pausedShot = true;
    state.predictPath = simulate(state.stones, 0, state.aimAngle, guidePower(), state.spin).path;
    updateCounting(); refreshPanel();
    say('<b>Your shot, Ember.</b> The dotted line is the draw at tee weight — hold to charge, release to slide, then sweep it home.');
    return;
  }
  // action + house share a crowded end
  const delivered = Object.assign(makeStone(0, kind === 'house' ? 32.9 : 29.7, kind === 'house' ? 0.18 : 0.42),
    { angle: 0.9, moving: true, vx: 0.85, vy: -0.05, spin: 1, delivered: true });
  state.stones = [
    Object.assign(makeStone(0, SHEET.teeX - 0.28, 0.24), { angle: 2.0 }),
    Object.assign(makeStone(0, 30.35, -0.3), { angle: 1.4 }),
    Object.assign(makeStone(1, SHEET.teeX + 0.78, -0.88), { angle: 0.5 }),
    Object.assign(makeStone(1, SHEET.teeX - 1.22, 0.98), { angle: 3.6 }),
    Object.assign(makeStone(1, SHEET.teeX + 0.1, 1.32), { angle: 5.1 }),
    Object.assign(makeStone(0, SHEET.teeX + 1.45, 0.38), { angle: 2.9 }),
    delivered,
  ];
  state.deliveredId = delivered.id;
  state.delivery = 11; state.phase = 'sliding'; state.call = 'draw';
  state.camX = kind === 'house' ? 31.7 : 30.6;
  state.camTarget = state.camX;
  state.pausedShot = true;
  state.sweep = 0.9;
  state.sweepers = [
    { x: delivered.x - 0.62, y: delivered.y - 0.48, side: -1, phase: 0, team: 0, active: true },
    { x: delivered.x - 0.62, y: delivered.y + 0.48, side: 1, phase: 2.2, team: 0, active: true },
  ];
  state.trail = [];
  for (let i = 0; i < 26; i++) {
    const x = delivered.x - i * 0.34;
    state.trail.push({ x1: x, y1: delivered.y + Math.sin(i * 0.5) * 0.05, x2: x - 0.34, y2: delivered.y + Math.sin((i + 1) * 0.5) * 0.05, life: 1 - i / 30 });
  }
  updateCounting(); refreshPanel();
  if (kind === 'house') { banner('EMBER COUNTING TWO', 'End 3 · hammer with Ember · Glacier to throw'); state.banner.since = -1; }
  say(kind === 'house'
    ? '<b>End 3:</b> Ember counting two, gold rings on the shot stones. Glacier has the last word before the hammer.'
    : '<b>Ember</b> draws behind the centre guard — sweepers working, brush trail glowing, counting one and drawing for two.');
}

// ---------- input ----------
canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const px = (e.clientX - rect.left) * (canvas.width / rect.width);
  const py = (e.clientY - rect.top) * (canvas.height / rect.height);
  state.mouse.wiggle = Math.min(1, state.mouse.wiggle + Math.abs(px - state.mouse.lastX) / 90);
  state.mouse.lastX = px; state.mouse.x = px; state.mouse.y = py;
  if (state.phase === 'aim' && isHumanTurn() && !state.pausedShot) {
    const w = screenToWorld(state, px, py);
    const angle = Math.atan2(w.y, Math.max(6, w.x));
    state.aimAngle = Math.max(-0.085, Math.min(0.085, angle));
    state.predictDirty = true;
  }
});
canvas.addEventListener('mousedown', () => {
  sfx.ensureAudio();
  if (state.phase === 'aim' && isHumanTurn() && !state.pausedShot) {
    state.charging = true; state.charge01 = 0; state.chargeDir = 1;
  }
});
window.addEventListener('mouseup', () => {
  if (state.charging && state.phase === 'aim') {
    state.charging = false;
    if (state.charge01 > 0.04) {
      deliver(state.aimAngle + state.aimFine, powerFrom01(state.charge01), state.spin,
        `${state.call[0].toUpperCase()}${state.call.slice(1)} called`);
    }
    state.charge01 = 0;
  }
});
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  sfx.ensureAudio();
  if (e.code === 'KeyQ') { state.spin = -1; state.predictDirty = true; refreshPanel(); }
  if (e.code === 'KeyE') { state.spin = 1; state.predictDirty = true; refreshPanel(); }
  if (e.code === 'ArrowLeft') { state.aimFine -= 0.0016; state.predictDirty = true; }
  if (e.code === 'ArrowRight') { state.aimFine += 0.0016; state.predictDirty = true; }
  if (e.code === 'KeyH') toggleHouse();
  if (e.code === 'KeyR' && state.lastShotPath.length > 2) {
    state.predictPath = state.lastShotPath; state.replayUntil = elapsed + 2.6;
    say('<b>Replay:</b> the track of the last delivery, dotted on the ice.');
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (state.phase === 'aim' && isHumanTurn() && !state.pausedShot) {
      state.charging = true; state.charge01 = 0; state.chargeDir = 1;
    }
  }
  if (e.code === 'Enter' && state.phase === 'aim' && isHumanTurn() && !state.pausedShot) {
    deliver(state.aimAngle + state.aimFine, guidePower(), state.spin, 'Guide weight');
  }
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Space' && state.charging && state.phase === 'aim') {
    state.charging = false;
    if (state.charge01 > 0.04) deliver(state.aimAngle + state.aimFine, powerFrom01(state.charge01), state.spin,
      `${state.call[0].toUpperCase()}${state.call.slice(1)} called`);
    state.charge01 = 0;
  }
});
function toggleHouse() {
  state.houseView = !state.houseView;
  if (state.phase === 'aim') state.camTarget = state.houseView ? 31.6 : 5.6;
  say(state.houseView ? '<b>House view.</b> Aim from here, or press H to return to the hack.' : '<b>Hack view.</b> Mouse aims, hold to charge.');
}
document.querySelectorAll('.call').forEach((b) => {
  b.onclick = () => { state.call = b.dataset.call; state.predictDirty = true; sfx.uiTick(); refreshPanel(); };
});
$('spinIn').onclick = () => { state.spin = -1; state.predictDirty = true; refreshPanel(); };
$('spinOut').onclick = () => { state.spin = 1; state.predictDirty = true; refreshPanel(); };
$('houseBtn').onclick = toggleHouse;
$('helpBtn').onclick = showHelp;
$('menuBtn').onclick = showMenu;
$('muteBtn').onclick = () => {
  sfx.ensureAudio();
  const m = !sfx.isMuted();
  sfx.setMuted(m);
  $('muteBtn').textContent = m ? 'Sound: off' : 'Sound: on';
};
let sweepHeld = false;
$('sweepBtn').addEventListener('mousedown', () => { sweepHeld = true; $('sweepBtn').classList.add('held'); sfx.ensureAudio(); });
window.addEventListener('mouseup', () => { sweepHeld = false; $('sweepBtn').classList.remove('held'); });

// ---------- main loop ----------
function updateMeters() {
  const shownPower = state.charging ? state.charge01 : powerTo01(guidePower());
  $('powerFill').style.width = `${shownPower * 100}%`;
  const power = powerFrom01(shownPower);
  let nearest = weightPowers[0];
  for (const w of weightPowers) if (Math.abs(w.power - power) < Math.abs(nearest.power - power)) nearest = w;
  $('weightName').textContent = state.phase === 'aim'
    ? `${nearest.name} weight${state.charging ? '' : ' (guide)'}`
    : nearest.name;
  $('sweepFill').style.width = `${state.sweep * 100}%`;
  $('sweepName').textContent = state.sweep > 0.65 ? 'hard sweeping!' : state.sweep > 0.2 ? 'sweeping' : 'brushes ready';
}

function update(dt) {
  if (state.pausedShot) { updateMeters(); return; }
  elapsed += dt;
  // Camera glide
  const stone = deliveredStone();
  if (state.phase === 'sliding' && stone && !stone.out) {
    state.camTarget = Math.max(5.6, Math.min(31.7, stone.x + 1.2));
  }
  state.camX += (state.camTarget - state.camX) * Math.min(1, dt * 3.2);
  // Trail and particles fade
  for (const seg of state.trail) seg.life -= dt * 0.05;
  state.trail = state.trail.filter((s) => s.life > 0.02);
  for (const p of state.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 1.4; }
  state.particles = state.particles.filter((p) => p.life > 0);

  if (state.phase === 'aiThink') {
    state.aiTimer -= dt;
    if (state.aiTimer <= 0) aiDeliver();
  }
  if (state.charging && state.phase === 'aim') {
    state.charge01 += state.chargeDir * dt / 1.55;
    if (state.charge01 >= 1) { state.charge01 = 1; state.chargeDir = -1; }
    if (state.charge01 <= 0) { state.charge01 = 0; state.chargeDir = 1; }
    state.predictDirty = true;
  }
  if (state.phase === 'aim' && isHumanTurn() && state.predictDirty) {
    const power = state.charging ? powerFrom01(state.charge01) : guidePower();
    const { path } = simulate(state.stones, currentTeam(), state.aimAngle + state.aimFine, power, state.spin);
    state.predictPath = path;
    state.predictDirty = false;
  }
  if (state.replayUntil && elapsed > state.replayUntil) { state.predictPath = null; state.replayUntil = 0; }

  if (state.phase === 'sliding') {
    // Sweeping input: space, button, or mouse wiggle — only for the thrower.
    const humanSweeping = (keys.has('Space') || sweepHeld || state.mouse.wiggle > 0.25)
      && (state.mode !== 'ai' || currentTeam() === 0);
    const aiSweeping = state.mode === 'ai' && currentTeam() === 1 && stone && !stone.out
      && speed(stone) < 1.15 && stone.x > SHEET.hogNearX;
    const target = humanSweeping ? 1 : aiSweeping ? 0.8 : 0;
    state.sweep += (target - state.sweep) * Math.min(1, dt * 7);
    state.mouse.wiggle *= Math.pow(0.02, dt);
    sfx.setBrush(state.sweep);
    const before = stone ? { x: stone.x, y: stone.y } : null;
    // Slides run at double clock speed: real draw weight takes ~23 s to
    // arrive, which is honest curling and dull television.
    const events = step(state.stones, dt * 2, { sweep: state.sweep, sweepStoneId: state.deliveredId });
    for (const ev of events) {
      sfx.click(ev.impact);
      const hit = state.stones.find((s) => s.id === ev.b);
      if (hit) burst(hit.x, hit.y, Math.min(14, 4 + ev.impact * 9));
      if (ev.impact > 0.55) banner('BIG HIT', 'Granite on granite — the house reshuffles');
    }
    if (stone && !stone.out && speed(stone) > 0.05) {
      state.lastShotPath.push({ x: stone.x, y: stone.y });
      if (state.sweep > 0.22 && before) {
        state.trail.push({ x1: before.x, y1: before.y, x2: stone.x, y2: stone.y, life: 1 });
        if (Math.random() < 0.5) burst(stone.x + 0.25, stone.y, 1, '#bfeaff');
      }
      state.sweepers = stone.x > 1.6 ? [
        { x: stone.x - 0.62, y: stone.y - 0.48, side: -1, phase: 0, team: stone.team, active: state.sweep > 0.2 },
        { x: stone.x - 0.62, y: stone.y + 0.48, side: 1, phase: 2.2, team: stone.team, active: state.sweep > 0.2 },
      ] : [];
    }
    updateCounting();
    if (!anyMoving(state.stones)) resolveShot();
  }
  if (state.phase === 'settle') {
    state.settleTimer -= dt;
    if (state.settleTimer <= 0) nextDelivery();
  }
  updateMeters();
}

function burst(x, y, n, color = '#e8f6ff') {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 0.3 + Math.random() * 0.9;
    state.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.7, size: 1.6 + Math.random() * 2, color });
  }
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  update(dt);
  drawScene(ctx, state, elapsed);
  requestAnimationFrame(frame);
}

// Boot: staged screenshot scenes via ?shot=, otherwise the menu.
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot === 'action' || shot === 'aim' || shot === 'house') stageShot(shot);
else showMenu();
requestAnimationFrame(frame);
