import { initializePhysics } from './physics.ts';
import type { PhysicsReply, PhysicsRequest } from './physics.ts';

const engine = initializePhysics(new URL('../vendor/openbilliards/pool_wasm_bg.wasm', import.meta.url));
engine.catch(() => { /* Each request reports initialization errors to the caller. */ });

self.addEventListener('message', async ({ data }: MessageEvent<PhysicsRequest>) => {
  try {
    const { layout, simulate } = await engine;
    if (data.kind === 'layout') {
      self.postMessage({ layout } satisfies PhysicsReply);
    } else {
      const shot = simulate(data.balls, data.stroke);
      self.postMessage({ shot } satisfies PhysicsReply, { transfer: [shot.trajectory.frames.buffer] });
    }
  } catch (error) {
    self.postMessage({ error: String(error) } satisfies PhysicsReply);
  }
});
