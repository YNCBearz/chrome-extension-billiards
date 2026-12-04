import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { aimGuideDistance } from '../src/aim-guide.ts';
import { cueSpeed } from '../src/controls.ts';
import { FRAME_RATE, FRAME_STRIDE, headString } from '../src/model.ts';
import type { Game, ShotEvent, Stroke, Trajectory } from '../src/model.ts';
import { initializePhysics } from '../src/physics.ts';
import { judgeStroke, newGame, placementError, settleStroke } from '../src/rules.ts';
import { openStorage } from '../src/storage.ts';

const engine = await initializePhysics(await readFile(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url)));
const { layout } = engine;
const ball = (id: number, x: number, y: number) => ({ id, x, y });
const stroke = (v0: number, phi = Math.PI / 2, a = 0, b = 0): Stroke =>
  ({ v0, phi, theta: layout.tilt, a, b, seed: 0 });

function xy(trajectory: Trajectory, id: number, seconds: number) {
  const frame = Math.round(seconds * FRAME_RATE);
  const offset = (frame * trajectory.ballIds.length + trajectory.ballIds.indexOf(id)) * FRAME_STRIDE;
  return [trajectory.frames[offset], trajectory.frames[offset + 1]];
}

test('aim guide extends to the nearest ball, cushion or pocket', () => {
  const { radius, table } = layout;
  const cue = ball(0, 0, -.5);
  const towardEnd = { x: 0, y: 1 };
  const towardSide = { x: 1, y: 0 };
  const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-8);
  const cut = [cue, ball(1, 0, .5), ball(2, radius, 0), ball(3, 0, -.7)];
  near(aimGuideDistance(layout, cue, towardEnd, cut), .5 - Math.sqrt(3) * radius);
  near(aimGuideDistance(layout, cue, towardSide, [cue]), table.width / 2 - radius);
  const miss = [cue, ball(1, 2.01 * radius, 0)];
  near(aimGuideDistance(layout, cue, towardEnd, miss), .5 + table.length / 2 - radius);
  const pocket = table.pockets.find(pocket => pocket.center.x > 0 && pocket.center.y === 0)!;
  near(aimGuideDistance(layout, { x: 0, y: 0 }, towardSide, []), pocket.center.x - pocket.radius);
  const jaw = table.circular.find(jaw => jaw.center.x > 0 && Math.abs(jaw.center.y) < .1)!;
  near(aimGuideDistance(layout, { x: 0, y: jaw.center.y }, towardSide, []), jaw.center.x - jaw.radius - radius);
});

test('9-foot geometry, rack on the foot spot and legal cue placement', () => {
  const game = newGame(layout);
  assert.equal(layout.table.length, 2.54);
  assert.equal(layout.table.width, 1.27);
  assert.equal(layout.radius, 0.028575);
  assert.equal(layout.table.pockets.length, 6);
  assert.equal(game.balls.find(b => b.id === 9)!.y, layout.table.length / 4);
  assert.equal(Math.min(...game.balls.map(b => b.y)), game.balls.find(b => b.id === 1)!.y);
  assert.equal(placementError(game, { x: 0, y: -.725 }), '');
  const line = headString(layout);
  assert.equal(line, -.635);
  assert.equal(placementError(game, { x: 0, y: line - .001 }), '');
  assert.match(placementError(game, { x: 0, y: line }), /開球線後/);
  assert.match(placementError(game, { x: 0, y: line + .001 }), /開球線後/);
  assert.equal(placementError({ ...game, phase: 'ball-in-hand' }, { x: 0, y: line + .001 }), '');
  assert.match(placementError({ ...game, phase: 'ball-in-hand' }, { x: 0, y: .635 }), /重疊/);
  assert.match(placementError(game, { x: .65, y: -.725 }), /桌面/);
});

test('rule events are resolved in order and unique balls count on the opening break', () => {
  const contact: ShotEvent = { kind: 'contact', time: 1, ball: 1, other: 0 };
  const rail = (ball: number, time: number): ShotEvent => ({ kind: 'rail', time, ball });
  assert.deepEqual(judgeStroke(1, false, [rail(0, .5), contact]), ['no-rail']);
  assert.deepEqual(judgeStroke(1, false, [contact, rail(0, 1)]), []);
  assert.deepEqual(judgeStroke(1, false, [rail(0, 1)]), ['no-contact']);
  assert.deepEqual(judgeStroke(2, false, [contact, rail(0, 2)]), ['wrong-ball']);
  assert.deepEqual(judgeStroke(1, true, [contact, rail(0, 2), rail(2, 2), rail(2, 3), rail(2, 4), rail(3, 4)]), ['break-rails']);
  assert.deepEqual(judgeStroke(1, true, [contact, ...[2, 3, 4, 5].map(id => rail(id, id))]), []);
});

test('nine-ball combination wins; a later scratch counts once and respots behind an occupied spot', () => {
  const game = { ...newGame(layout), phase: 'aim' } satisfies Game;
  const balls = [ball(0, -.3, -.2), ball(1, 0, .635), ball(9, .2, .2)];
  const events: ShotEvent[] = [
    { kind: 'contact', ball: 0, other: 1, time: 1 },
    { kind: 'contact', ball: 1, other: 9, time: 1.1 },
    { kind: 'pocket', ball: 9, time: 1.2 },
  ];
  const simulation = {
    final: balls.slice(0, 2), events, kernel: layout.kernel,
    trajectory: { frames: new Float32Array(), ballIds: [], duration: 2 },
  };
  const won = settleStroke(game, balls, stroke(1), null, simulation, 100);
  assert.equal(won.phase, 'complete');
  assert.equal(won.finishedAt, 100);
  const scratched = settleStroke(game, balls, stroke(1), null, {
    ...simulation, events: [...events, { kind: 'pocket', ball: 0, time: 1.3 }, { kind: 'off', ball: 2, time: 1.4 }],
  });
  assert.equal(scratched.phase, 'ball-in-hand');
  assert.equal(scratched.foulCount, 1);
  assert.deepEqual(scratched.shots[0].fouls, ['scratch', 'off-table']);
  assert.equal(scratched.balls.some(b => b.id === 0), false);
  assert.ok(scratched.balls.find(b => b.id === 9)!.y >= .635 + 2 * layout.radius);
});

test('real WASM fixed break is deterministic and can win on a legal nine-ball pocket', () => {
  const game = newGame(layout);
  const placed = { x: 0, y: -1.005 };
  const balls = [...game.balls, ball(0, placed.x, placed.y)];
  const p = stroke(cueSpeed(1, true), Math.PI / 2 - 4 * .009);
  const first = engine.simulate(balls, p);
  const second = engine.simulate([...balls].reverse(), p);
  assert.deepEqual(first.events, second.events);
  assert.deepEqual(first.final, second.final);
  assert.deepEqual(first.trajectory.frames, second.trajectory.frames);
  assert.equal(settleStroke(game, balls, p, placed, first).phase, 'complete');
  assert.ok(first.events.some(event => event.kind === 'pocket' && event.ball === 9));
});

test('weak shots use a wider charge range and the opening break has a separate speed cap', () => {
  assert.equal(cueSpeed(0, false), .1);
  assert.equal(cueSpeed(.5, false), .625);
  assert.equal(cueSpeed(1, false), 2.2);
  assert.equal(cueSpeed(1, true), 4.8);
  assert.ok(cueSpeed(.5, true) > cueSpeed(.5, false));
});

test('ball examples distinguish straight, symmetric cuts, a thin contact, and a miss', () => {
  const run = (x: number) => engine.simulate([ball(0, x, -.5), ball(1, 0, 0)], stroke(2));
  const straight = run(0);
  const left = run(-.028);
  const right = run(.028);
  const thin = run(.056);
  const miss = run(.058);
  const contact = left.events.find(event => event.kind === 'contact')!.time;
  const [lx, ly] = xy(left.trajectory, 1, contact + .05);
  const [rx, ry] = xy(right.trajectory, 1, contact + .05);
  assert.ok(lx > 0 && rx < 0 && ly > 0);
  assert.ok(Math.abs(lx + rx) < 1e-5 && Math.abs(ly - ry) < 1e-5);
  assert.ok(straight.final.every(b => Math.abs(b.x) < 1e-6));
  const straightContact = straight.events.find(event => event.kind === 'contact');
  const thinContact = thin.events.find(event => event.kind === 'contact');
  assert.ok(straightContact?.speed && thinContact?.speed);
  assert.ok(thinContact.speed < straightContact.speed / 2);
  assert.ok(!miss.events.some(event => event.kind === 'contact'));
});

test('draw, follow, side spin, bank and pocket jaw affect sampled trajectories', () => {
  const run = (b: number) => {
    const result = engine.simulate([ball(0, 0, -.27), ball(1, 0, 0)], stroke(2.5, Math.PI / 2, 0, b));
    const t = result.events.find(event => event.kind === 'contact')!.time;
    return xy(result.trajectory, 0, t + .2)[1];
  };
  const draw = run(-.6);
  const center = run(0);
  const follow = run(.6);
  assert.ok(draw < -.057 && draw < center && center < follow);
  const left = engine.simulate([ball(0, 0, -.65)], stroke(1.4, Math.PI / 2, -.57));
  const right = engine.simulate([ball(0, 0, -.65)], stroke(1.4, Math.PI / 2, .57));
  assert.ok(xy(left.trajectory, 0, .1)[0] > 0);
  assert.ok(xy(right.trajectory, 0, .1)[0] < 0);
  const bank = engine.simulate([ball(0, 0, -.4)], stroke(.75, .32));
  assert.deepEqual(bank.events.map(e => e.kind), ['rail']);
  const railAt = bank.events[0].time;
  assert.ok(xy(bank.trajectory, 0, railAt - .08)[0] < xy(bank.trajectory, 0, railAt)[0]);
  assert.ok(xy(bank.trajectory, 0, railAt + .08)[0] < xy(bank.trajectory, 0, railAt)[0]);
  const pocketShot = (y: number) => engine.simulate([ball(0, .1, y), ball(9, .42, y)], stroke(1.35, 0));
  assert.ok(!pocketShot(.045).final.some(b => b.id === 9));
  const rebound = pocketShot(.05);
  assert.ok(rebound.events.some(event => event.kind === 'rail' && event.ball === 9));
  assert.ok(rebound.final.some(b => b.id === 9));
});

test('IndexedDB keeps the ten best, evicts their replays and rejects stale concurrent progress', async () => {
  const factory = new IDBFactory();
  const [first, second] = await Promise.all([openStorage(factory), openStorage(factory)]);
  const g0 = newGame(layout, 'initial');
  const boot = await Promise.all([first.save(g0), second.save(newGame(layout, 'other'))]);
  assert.deepEqual(boot, [true, false]);
  const balls = [ball(0, .1, 0), ball(9, .42, 0)];
  const p = stroke(1.35, 0);
  const simulation = engine.simulate(balls, p);
  const won = settleStroke({ ...g0, phase: 'aim' }, balls, p, null, simulation, 100);
  assert.deepEqual(await Promise.all([first.save(won, g0), second.save(won, g0)]), [true, false]);
  assert.deepEqual(await Promise.all([first.submit(won, 'Mina'), second.submit(won, 'Same game')]), ['ranked', 'ranked']);
  assert.equal((await first.ranks())[0].name, 'Mina');
  let current = won;
  for (let i = 1; i <= 11; i++) {
    const game = { ...won, id: `game-${i}`, foulCount: 11 - i, finishedAt: 100 + i };
    assert.equal(await second.save(game, current), true);
    assert.equal(await first.submit(game, 'Mina'), 'ranked');
    current = game;
  }
  const ranks = await second.ranks();
  assert.equal(ranks.length, 10);
  assert.deepEqual(ranks.slice(0, 2).map(rank => rank.id), ['initial', 'game-11']);
  assert.equal(await first.replay('game-1'), undefined);
  const replay = await second.replay('initial');
  assert.ok(replay);
  assert.deepEqual(replay.shots[0].simulation.trajectory.frames, simulation.trajectory.frames);
});
