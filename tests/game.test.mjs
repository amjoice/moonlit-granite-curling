// Node tests for the pure modules: physics, scoring and the AI skip.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SHEET, makeStone, simulate, scoreEnd, powerForDistance, inFreeGuardZone,
} from '../game/src/physics.js';
import { SKIPS, chooseShot, evaluate } from '../game/src/ai.js';

test('tee weight stops on the button with no turn', () => {
  const { shot } = simulate([], 0, 0, powerForDistance(SHEET.teeX), 0);
  assert.ok(Math.abs(shot.x - SHEET.teeX) < 0.15, `stopped at ${shot.x}`);
  assert.ok(Math.abs(shot.y) < 0.02);
});

test('turn curls the stone toward its rotation, about half a metre', () => {
  const power = powerForDistance(SHEET.teeX);
  const inTurn = simulate([], 0, 0, power, -1).shot;
  const outTurn = simulate([], 0, 0, power, 1).shot;
  assert.ok(inTurn.y < -0.3 && inTurn.y > -0.9, `in-turn y=${inTurn.y}`);
  assert.ok(outTurn.y > 0.3 && outTurn.y < 0.9, `out-turn y=${outTurn.y}`);
});

test('sweeping carries the stone farther and straightens it', () => {
  const power = powerForDistance(32.5);
  const plain = simulate([], 0, 0, power, 1, 0).shot;
  const swept = simulate([], 0, 0, power, 1, 1).shot;
  assert.ok(swept.x > plain.x + 1.2, `${plain.x} -> ${swept.x}`);
  assert.ok(Math.abs(swept.y) < Math.abs(plain.y));
});

test('a takeout removes the shot stone and the shooter stays near', () => {
  const target = makeStone(1, SHEET.teeX, 0);
  const { stones, shot } = simulate([target], 0, 0, powerForDistance(SHEET.teeX + 3.2), 0);
  const after = stones.find((s) => s.id === target.id);
  assert.ok(after.out || after.x > SHEET.teeX + 1.5, `target ended at ${after.x}`);
  assert.ok(Math.abs(shot.x - SHEET.teeX) < 1.6, `shooter ended at ${shot.x}`);
});

test('scoring counts only stones beating the opponent best', () => {
  const stones = [
    makeStone(0, SHEET.teeX - 0.2, 0.1),
    makeStone(0, SHEET.teeX + 0.4, 0),
    makeStone(1, SHEET.teeX + 0.8, 0),
    makeStone(0, SHEET.teeX + 1.2, 0),
  ];
  const { team, points } = scoreEnd(stones);
  assert.equal(team, 0);
  assert.equal(points, 2);
  assert.equal(scoreEnd([]).team, -1);
});

test('free-guard zone is hog-to-tee outside the house', () => {
  assert.ok(inFreeGuardZone(makeStone(1, 30.2, 0)));
  assert.ok(!inFreeGuardZone(makeStone(1, SHEET.teeX, 0)));
  assert.ok(!inFreeGuardZone(makeStone(1, 26.0, 0)));
});

test('the AI skip finds a legal, sensible shot and respects free guards', () => {
  const stones = [makeStone(0, SHEET.teeX - 0.3, 0.2), makeStone(0, 30.3, -0.1)];
  for (const skip of SKIPS) {
    const shot = chooseShot(stones, 1, skip,
      { stonesLeft: 13, hammerTeam: 0, deliveryIndex: 2 }, () => 0.5);
    assert.ok(shot.power > 2.2 && shot.power < 3.8, `power ${shot.power}`);
    const { stones: after } = simulate(stones, 1, shot.angle, shot.power, shot.spin);
    const guard = after.find((s) => s.id === stones[1].id);
    assert.ok(!guard.out, `${skip.name} removed a protected guard`);
  }
});

test('evaluate prefers counting over being counted against', () => {
  const good = [makeStone(0, SHEET.teeX, 0.1)];
  const bad = [makeStone(1, SHEET.teeX, 0.1)];
  assert.ok(evaluate(good, 0, 8, 0) > evaluate(bad, 0, 8, 0));
});
