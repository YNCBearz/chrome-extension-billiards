import type { ShotEvent } from './model.ts';

const sampleNames = ['light', 'contact', 'hard', 'secondary'] as const;
type Sample = typeof sampleNames[number];
const LOOKAHEAD = .035;
const MAX_LATENESS = .08;

export class CollisionAudio {
  private readonly files = Promise.all(sampleNames.map(async name => {
    const response = await fetch(`${import.meta.env.BASE_URL}audio/ball-${name}.wav`);
    if (!response.ok) throw new Error(`Could not load ${name}`);
    return response.arrayBuffer();
  })).catch(() => undefined);
  private context?: AudioContext;
  private output?: DynamicsCompressorNode;
  private samples = new Map<Sample, AudioBuffer>();

  prepare() {
    try {
      if (!this.context) {
        const context = new AudioContext();
        const output = context.createDynamicsCompressor();
        output.threshold.value = -9;
        output.ratio.value = 8;
        output.attack.value = .001;
        output.connect(context.destination);
        this.context = context;
        this.output = output;
        void this.files.then(async files => {
          if (!files) return;
          const decoded = await Promise.all(files.map(file => context.decodeAudioData(file)));
          sampleNames.forEach((name, i) => this.samples.set(name, decoded[i]));
        }).catch(() => {});
      }
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
    } catch {
      // Audio availability should not interrupt a shot or replay.
    }
  }

  forShot(events: ShotEvent[]) {
    const contacts = events.filter(event => event.kind === 'contact');
    const playing = new Set<AudioBufferSourceNode>();
    let next = 0;

    const advance = (elapsed: number) => {
      const { context, output, samples } = this;
      if (!context || !output || !samples.size || context.state !== 'running') return;
      const now = context.currentTime;
      const play = (sample: Sample, volume: number, at: number) => {
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = samples.get(sample) ?? null;
        gain.gain.value = volume;
        source.connect(gain).connect(output);
        source.onended = () => {
          playing.delete(source);
          source.disconnect();
          gain.disconnect();
        };
        playing.add(source);
        source.start(at);
      };

      while (next < contacts.length && contacts[next].time <= elapsed + LOOKAHEAD) {
        const hit = contacts[next++];
        if (hit.time < elapsed - MAX_LATENESS) continue;
        const speed = hit.speed ?? .8;
        if (speed < .015) continue;
        const strength = Math.min(1, Math.sqrt(speed / 3));
        const cluster = (hit.updatedBalls ?? 0) >= 4 && speed >= 1.65;
        const sample = speed < .35 ? 'light' : speed < 1.65 || cluster ? 'contact' : 'hard';
        const at = now + Math.max(0, hit.time - elapsed);
        play(sample, .06 + .74 * strength, at);

        // The kernel can resolve a rack contact as one batch. A quieter
        // layer gives the simultaneous contacts the sound of a cluster.
        if (cluster) {
          play('secondary', .23 * strength, at + .006);
          play('light', .16 * strength, at + .012);
        }
      }
    };

    return {
      advance,
      cancel: () => { for (const source of playing) source.stop(); },
    };
  }
}
