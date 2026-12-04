import init, { kernel_version, new_rack_scenario, simulate_json, WasmSampler } from '../vendor/openbilliards/pool_wasm.js';
import { FRAME_RATE, FRAME_STRIDE, POCKETED } from './model.ts';
import type { Layout, Position, ShotEvent, Simulation, Stroke, Table } from './model.ts';

type RawEvent = { t: number; post: unknown[]; kind: 'Rest' | {
  BallBall?: { b1: number; b2: number };
  BallLinearCushion?: { ball: number };
  BallCircularCushion?: { ball: number };
  BallPocket?: { ball: number };
  BallOffTable?: { ball: number };
} };

const UPSTREAM_REVISION = '3456219';
const TABLE_ID = 'wpa-9ft/openbilliards-3456219';
const TIP_RADIUS = 0.0106;

export async function initializePhysics(source: URL | BufferSource) {
  await init({ module_or_path: source });
  type RawBall = { id: number; params: unknown; state: { pos: { x: number; y: number; z: number } } };
  const template: { error?: string; system: { table: Table; balls: RawBall[] }; options: unknown } =
    JSON.parse(new_rack_scenario('nine', 0n));
  if (template.error) throw new Error(template.error);

  const table: Table = template.system.table;
  const rack = template.system.balls;
  const radius = rack[0].state.pos.z;
  const center = rack.find(ball => ball.id === 9)!;
  const rackShift = table.length / 4 - center.state.pos.y;
  const kernel = `${kernel_version()}/${UPSTREAM_REVISION}`;

  const layout: Layout = {
    table, radius, kernel, tableId: TABLE_ID,
    objectBalls: rack.filter(ball => ball.id !== 0).map(({ id, state: { pos } }) => ({
      id, x: pos.x, y: pos.y + rackShift,
    })),
    tilt: Math.PI / 60,
    tipContactLimit: 0.48,
    tipOffsetScale: 1 + TIP_RADIUS / radius,
  };

  function simulate(balls: Position[], stroke: Stroke): Simulation {
    const input = {
      ...template,
      system: {
        ...template.system,
        balls: [...balls].sort((a, b) => a.id - b.id).map(({ id, x, y }) => ({
          id,
          params: template.system.balls[0].params,
          state: { ...template.system.balls[0].state, pos: { x, y, z: radius } },
        })),
      },
      shot: stroke,
    };

    const json = simulate_json(JSON.stringify(input));
    const output: { error?: string; events: RawEvent[] } = JSON.parse(json);
    if (output.error) throw new Error(output.error);
    const rest = output.events.at(-1);
    if (rest?.kind !== 'Rest') throw new Error('物理引擎在全桌停球前結束');

    const events: ShotEvent[] = [];
    for (const { t, kind, post } of output.events) {
      if (kind === 'Rest') continue;
      const collision = kind.BallBall;
      const rail = kind.BallLinearCushion ?? kind.BallCircularCushion;
      if (collision) events.push({
        kind: 'contact', time: t, ball: collision.b1, other: collision.b2,
        updatedBalls: post.length,
      });
      if (rail) events.push({ kind: 'rail', time: t, ball: rail.ball });
      if (kind.BallPocket) events.push({ kind: 'pocket', time: t, ball: kind.BallPocket.ball });
      if (kind.BallOffTable) events.push({ kind: 'off', time: t, ball: kind.BallOffTable.ball });
    }

    const sampler = WasmSampler.from_record_json(json);
    try {
      const ballIds = input.system.balls.map(ball => ball.id);
      const stride = ballIds.length * FRAME_STRIDE;
      const duration = rest.t;
      const lastFrame = Math.ceil(duration * FRAME_RATE);
      const frames = new Float32Array((lastFrame + 1) * stride);
      const buffer = new Float64Array(stride);
      const earlier = new Float64Array(stride);
      const axes = [0, 1, 2];
      for (const event of events) {
        if (event.kind !== 'contact') continue;
        // Both samples precede impact, so rail rebounds and velocity transfers
        // after contact cannot increase the measured closing speed.
        const nearTime = Math.max(0, event.time - .000001);
        const earlyTime = Math.max(0, nearTime - .0001);
        if (nearTime === earlyTime) continue;
        sampler.sample_into(earlyTime, earlier);
        sampler.sample_into(nearTime, buffer);
        const a = ballIds.indexOf(event.ball) * FRAME_STRIDE;
        const b = ballIds.indexOf(event.other) * FRAME_STRIDE;
        const separation = axes.map(axis => buffer[b + axis] - buffer[a + axis]);
        const distance = Math.hypot(...separation);
        if (distance === 0) continue;
        const closing = separation.reduce((total, delta, axis) =>
          total + delta * (earlier[b + axis] - earlier[a + axis] - delta), 0);
        event.speed = Math.max(0, closing / (distance * (nearTime - earlyTime)));
      }
      for (let i = 0; i <= lastFrame; i++) {
        sampler.sample_into(Math.min(i / FRAME_RATE, duration), buffer);
        frames.set(buffer, i * stride);
      }
      const removed = new Set(events.filter(event => event.kind === 'pocket' || event.kind === 'off')
        .map(event => event.ball));
      const final: Position[] = [];
      ballIds.forEach((id, i) => {
        const p = i * FRAME_STRIDE;
        if (!removed.has(id) && buffer[p + 7] !== POCKETED) {
          final.push({ id, x: buffer[p], y: buffer[p + 1] });
        }
      });
      return { final, events, trajectory: { ballIds, duration, frames }, kernel };
    } finally {
      sampler.free();
    }
  }

  return { layout, simulate };
}

export type PhysicsRequest = { kind: 'layout' } | { kind: 'shot'; balls: Position[]; stroke: Stroke };
export type PhysicsReply = { layout: Layout } | { shot: Simulation } | { error: string };
