/**
 * Drawing sounds (v0.256.1): the scratch of a pencil, the rasp of charcoal,
 * a nib on paper, a felt marker's squeak and an airbrush hiss — generated
 * live with Web Audio from filtered noise, so there are no audio files and no
 * audible loop. Off by default (state/drawing-sounds-store.ts).
 *
 * One voice per stroke: looped white noise → the family's filters → a
 * "grain" amplifier modulated by a crackle signal (the paper's tooth) → the
 * voice gain → the master volume. Speed (screen px/ms, so zoom does not
 * change the sound) and pressure set the loudness and brightness; a stroke
 * that stops moving falls silent within ~0.1 s, except the airbrush, which
 * hisses while held. A dip-ink nib running dry scratches harder.
 *
 * Framework-free: the canvas calls begin / update / end.
 */

export type SoundFamily = 'pencil' | 'charcoal' | 'ink' | 'marker' | 'airbrush';

interface FilterSpec {
  type: BiquadFilterType;
  freq: number;
  q: number;
}

export interface FamilyVoice {
  filters: FilterSpec[];
  /** Loudness at full speed and pressure, before the master volume. */
  gain: number;
  /** How much the paper's grain chops the sound (0 smooth .. 1 crackly). */
  grain: number;
  /** Crackle playback rate at full speed (1 = the buffer's own rate). */
  grainRate: number;
  /** How much speed drives loudness (0 = the airbrush: pressure only). */
  speedSens: number;
  /** How far the filters brighten at full speed (fraction of their freq). */
  brighten: number;
}

export const FAMILY_VOICES: Record<SoundFamily, FamilyVoice> = {
  // Graphite: a fine, bright dry scratch with a fine tooth.
  pencil: {
    filters: [
      { type: 'highpass', freq: 1800, q: 0.7 },
      { type: 'bandpass', freq: 4200, q: 0.9 },
    ],
    gain: 0.55,
    grain: 0.55,
    grainRate: 1.6,
    speedSens: 1,
    brighten: 0.35,
  },
  // Charcoal and chalk: lower, broader and rougher.
  charcoal: {
    filters: [
      { type: 'highpass', freq: 600, q: 0.7 },
      { type: 'bandpass', freq: 2000, q: 0.6 },
    ],
    gain: 0.7,
    grain: 0.8,
    grainRate: 1.1,
    speedSens: 1,
    brighten: 0.3,
  },
  // A steel nib: thin and high, quiet; scratchier as it runs dry.
  ink: {
    filters: [
      { type: 'highpass', freq: 3500, q: 0.7 },
      { type: 'bandpass', freq: 6500, q: 1.8 },
    ],
    gain: 0.4,
    grain: 0.35,
    grainRate: 2.2,
    speedSens: 1,
    brighten: 0.25,
  },
  // Felt on paper: a soft, low, smooth squeak.
  marker: {
    filters: [
      { type: 'bandpass', freq: 1100, q: 1.4 },
      { type: 'lowpass', freq: 2600, q: 0.7 },
    ],
    gain: 0.5,
    grain: 0.15,
    grainRate: 0.8,
    speedSens: 1,
    brighten: 0.2,
  },
  // A steady, faint hiss while the trigger is held.
  airbrush: {
    filters: [
      { type: 'highpass', freq: 4500, q: 0.7 },
      { type: 'lowpass', freq: 12000, q: 0.7 },
    ],
    gain: 0.22,
    grain: 0,
    grainRate: 1,
    speedSens: 0,
    brighten: 0,
  },
};

/**
 * Grain-synthesis settings for the scratchy families (scratch-worklet.js):
 * a point catching on the paper's tooth, grains spawned by distance. The
 * pencil is voiced for rough drawing paper (user ask, 2026-12-25).
 */
export interface ScratchVoice {
  /** Mean screen px between catches on the tooth. */
  toothPx: number;
  /** 0 smooth .. 1 very rough paper: more, longer, louder catches. */
  rough: number;
  grainLo: number;
  grainHi: number;
  grainQ: number;
  /** Grain length range, ms. */
  durLo: number;
  durHi: number;
  /** The sliding bed (pink noise) and the low paper/desk body. */
  bed: number;
  bedFreq: number;
  bedQ: number;
  body: number;
  bodyFreq: number;
  /** Stereo spread of the grains (0 mono .. 1 wide). */
  spread: number;
  /** Stereo width of the sliding bed (0 mono .. 1 two independent hisses). */
  width?: number;
  gain: number;
}

export const SCRATCH_VOICES: Partial<Record<SoundFamily, ScratchVoice>> = {
  // Voiced against a close-miked ASMR recording of a pencil writing on
  // paper (reference only; nothing of it ships): bright, a bump at 1.3–2.4
  // kHz from the catches, a broad sizzle peaking near 9 kHz, almost no low
  // end, a dense smooth texture rather than separate ticks, wide stereo.
  pencil: {
    toothPx: 0.8, rough: 0.85, grainLo: 1300, grainHi: 2600, grainQ: 1.6, durLo: 0.8, durHi: 2.5,
    bed: 1.0, bedFreq: 9800, bedQ: 1.4, body: 0, bodyFreq: 900, spread: 0.6, width: 0.7, gain: 4.4,
  },
  charcoal: {
    toothPx: 1.6, rough: 1, grainLo: 900, grainHi: 3800, grainQ: 1.5, durLo: 2.5, durHi: 8,
    bed: 0.5, bedFreq: 1600, bedQ: 0.6, body: 0.35, bodyFreq: 300, spread: 0.4, gain: 2.6,
  },
  ink: {
    toothPx: 3.5, rough: 0.3, grainLo: 3800, grainHi: 7500, grainQ: 4, durLo: 0.6, durHi: 1.8,
    bed: 0.12, bedFreq: 6000, bedQ: 1.5, body: 0.08, bodyFreq: 600, spread: 0.2, gain: 3.4,
  },
};

/** A voice played from a real recording (the worklet's rasp processor). */
export interface RaspVoice {
  /** Slice length range, ms. */
  grainLoMs: number;
  grainHiMs: number;
  /** Slices sounding at once, on average. */
  overlap: number;
  /** Playback rate at a slow and at full speed (a faster pencil is brighter). */
  rateLo: number;
  rateHi: number;
  /** Random rate change per slice (fraction). */
  rateJitter: number;
  /** Stereo spread of the slices (0 mono .. 1 wide). */
  spread: number;
  /** Loudness exponent on speed (< 1: slow strokes stay audible). */
  speedCurve: number;
  gain: number;
}

/**
 * Brushes played from a recording rather than synthesised. Pencil: "Pencil on
 * Paper" by Sahand11 (Freesound 716975, CC0), cut to `pencil-rasp.mp3`
 * (THIRD_PARTY_NOTICES.md). The synthesised scratch voice stays as the
 * fallback while the file loads or where it cannot.
 */
export const RASP_VOICES: Partial<Record<SoundFamily, RaspVoice>> = {
  pencil: {
    grainLoMs: 50, grainHiMs: 120, overlap: 3, rateLo: 0.9, rateHi: 1.12, rateJitter: 0.08,
    spread: 0.8, speedCurve: 0.6, gain: 8,
  },
};

/** Screen speed (CSS px/ms) that counts as "full speed". */
export const FULL_SPEED = 1.6;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : Number.isFinite(v) ? v : 0);

/**
 * The voice's loudness (before the master volume) and filter brightening for
 * a pen moving at `speed` with `pressure`, `dry` 0..1 for a dip-ink nib.
 * Pure, so it is tested without audio.
 */
export function voiceLevel(
  v: FamilyVoice,
  speed: number,
  pressure: number,
  dry = 0,
): { gain: number; bright: number; grain: number } {
  const s = clamp01(speed / FULL_SPEED);
  const p = clamp01(pressure);
  // Sound rises fast at the start of a movement and levels off (sqrt): a
  // slow stroke is audible, a fast one is not shrill.
  const motion = v.speedSens > 0 ? Math.sqrt(s) * v.speedSens + (1 - v.speedSens) : 1;
  const press = 0.35 + 0.65 * p;
  const d = clamp01(dry);
  return {
    gain: v.gain * motion * press * (1 + 0.5 * d),
    bright: 1 + v.brighten * (s - 0.5),
    grain: Math.min(1, v.grain + (1 - v.grain) * 0.8 * d),
  };
}

/** Master gain for a volume slider value 0..1 (perceptual: squared). */
export function masterGain(volume: number): number {
  const v = clamp01(volume);
  return v * v * 0.8;
}

/** A recording-played voice: the shared rasp node of its family. */
interface RaspNodeVoice {
  kind: 'rasp';
  spec: FamilyVoice;
  node: AudioWorkletNode;
}

/** A grain-synthesis voice (the worklet). */
interface ScratchNodeVoice {
  kind: 'scratch';
  spec: FamilyVoice;
  node: AudioWorkletNode;
  out: GainNode;
}

interface Voice {
  kind: 'noise';
  family: SoundFamily;
  spec: FamilyVoice;
  noise: AudioBufferSourceNode;
  crackle: AudioBufferSourceNode;
  filters: BiquadFilterNode[];
  grainAmp: GainNode;
  grainDepth: GainNode;
  out: GainNode;
}

/** Seconds a moving stroke keeps sounding after its last pointer move. */
/**
 * Seconds the sound waits for the next pen move before it falls silent. A
 * pointermove comes every frame (~17 ms, ~33 ms if one is dropped); longer
 * than that and the scratch outlasts the hand (0.07 until v0.267.0: the
 * marker went on ~190 ms after the pen stopped).
 */
const HOLD = 0.045;
/** Speed smoothing time constant, ms (see update). */
export const SPEED_TAU = 15;

export class DrawingSounds {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private crackleBuf: AudioBuffer | null = null;
  private voice: Voice | ScratchNodeVoice | RaspNodeVoice | null = null;
  /** Recording-played voices, one long-lived node per family, once loaded. */
  private rasp = new Map<SoundFamily, AudioWorkletNode>();
  /** The recordings: loading, ready (at least tried), or failed. */
  private raspState: 'none' | 'loading' | 'ready' | 'failed' = 'none';
  /** The scratch worklet: loading, ready, or failed (then the noise voice). */
  private worklet: 'none' | 'loading' | 'ready' | 'failed' = 'none';
  private last: { x: number; y: number; t: number } | null = null;
  private speed = 0;
  private volume = 0.6;
  /** Unsupported or failed (no Web Audio): stay silent, never throw. */
  private broken = false;

  setVolume(v: number): void {
    this.volume = clamp01(v);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(masterGain(this.volume), this.ctx.currentTime, 0.05);
  }

  /** True while a stroke's voice is playing. */
  get playing(): boolean {
    return this.voice !== null;
  }

  private ensure(): AudioContext | null {
    if (this.broken) return null;
    try {
      if (!this.ctx) {
        const Ctor: typeof AudioContext | undefined =
          typeof window !== 'undefined'
            ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
            : undefined;
        if (!Ctor) {
          this.broken = true;
          return null;
        }
        const ctx = new Ctor();
        this.ctx = ctx;
        this.master = ctx.createGain();
        this.master.gain.value = masterGain(this.volume);
        this.master.connect(ctx.destination);
        this.noiseBuf = makeNoise(ctx, 2);
        this.crackleBuf = makeCrackle(ctx, 3);
        this.loadWorklet(ctx);
      }
      // A browser starts audio suspended until a user gesture; begin() is
      // called from pointerdown, which counts.
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
      return this.ctx;
    } catch {
      this.broken = true;
      return null;
    }
  }

  private loadWorklet(ctx: AudioContext): void {
    if (this.worklet !== 'none' || !ctx.audioWorklet) {
      if (!ctx.audioWorklet) this.worklet = 'failed';
      return;
    }
    this.worklet = 'loading';
    ctx.audioWorklet
      .addModule(new URL('./scratch-worklet.js', import.meta.url).href)
      .then(() => {
        this.worklet = 'ready';
        this.loadRasp(ctx);
      })
      .catch(() => {
        this.worklet = 'failed';
      });
  }

  /** Fetch and decode the recordings, and make one rasp node per family. */
  private loadRasp(ctx: AudioContext): void {
    if (this.raspState !== 'none') return;
    this.raspState = 'loading';
    const voice = RASP_VOICES.pencil;
    if (!voice) {
      this.raspState = 'ready';
      return;
    }
    fetch(new URL('./pencil-rasp.mp3', import.meta.url).href)
      .then((r) => {
        if (!r.ok) throw new Error(`pencil-rasp: HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => {
        if (!this.master) throw new Error('no master');
        const bank = new Float32Array(buf.getChannelData(0));
        const node = new AudioWorkletNode(ctx, 'happypaint-rasp', {
          numberOfInputs: 0,
          outputChannelCount: [2],
          processorOptions: { bank, voice },
        });
        node.connect(this.master);
        this.rasp.set('pencil', node);
        this.raspState = 'ready';
      })
      .catch(() => {
        // The synthesised scratch voice plays instead.
        this.raspState = 'failed';
      });
  }

  /** Prepare audio ahead of the first stroke (e.g. when the setting is
   *  switched on), so the worklet is loaded by then. Must be called from a
   *  user gesture to also unlock playback. */
  warm(): void {
    this.ensure();
  }

  private beginScratch(ctx: AudioContext, family: SoundFamily, sv: ScratchVoice, pressure: number): boolean {
    if (this.worklet !== 'ready' || !this.master) return false;
    try {
      const node = new AudioWorkletNode(ctx, 'happypaint-scratch', {
        numberOfInputs: 0,
        outputChannelCount: [2],
        processorOptions: { voice: sv },
      });
      const out = ctx.createGain();
      out.gain.value = 1;
      node.connect(out);
      out.connect(this.master);
      node.parameters.get('pressure')?.setValueAtTime(Math.min(1, Math.max(0, pressure)), ctx.currentTime);
      this.voice = { kind: 'scratch', spec: FAMILY_VOICES[family], node, out };
      return true;
    } catch {
      return false;
    }
  }

  /** A stroke starts (call from pointerdown). */
  begin(family: SoundFamily, x: number, y: number, t: number, pressure: number): void {
    this.end();
    const ctx = this.ensure();
    if (!ctx || !this.master || !this.noiseBuf || !this.crackleBuf) return;
    const rn = this.rasp.get(family);
    if (rn) {
      const now = ctx.currentTime;
      const sp = rn.parameters.get('speed');
      sp?.cancelScheduledValues(now);
      sp?.setValueAtTime(0, now);
      rn.parameters.get('pressure')?.setValueAtTime(clamp01(pressure), now);
      this.voice = { kind: 'rasp', spec: FAMILY_VOICES[family], node: rn };
      this.last = { x, y, t };
      this.speed = 0;
      return;
    }
    const sv = SCRATCH_VOICES[family];
    if (sv && this.beginScratch(ctx, family, sv, pressure)) {
      this.last = { x, y, t };
      this.speed = 0;
      return;
    }
    try {
      const spec = FAMILY_VOICES[family];
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuf;
      noise.loop = true;
      const crackle = ctx.createBufferSource();
      crackle.buffer = this.crackleBuf;
      crackle.loop = true;
      const filters = spec.filters.map((f) => {
        const n = ctx.createBiquadFilter();
        n.type = f.type;
        n.frequency.value = f.freq;
        n.Q.value = f.q;
        return n;
      });
      const grainAmp = ctx.createGain();
      grainAmp.gain.value = 1 - spec.grain;
      const grainDepth = ctx.createGain();
      grainDepth.gain.value = spec.grain;
      const out = ctx.createGain();
      out.gain.value = 0;
      let node: AudioNode = noise;
      for (const f of filters) {
        node.connect(f);
        node = f;
      }
      node.connect(grainAmp);
      crackle.connect(grainDepth);
      grainDepth.connect(grainAmp.gain); // gain = (1 − grain) + grain × crackle
      grainAmp.connect(out);
      out.connect(this.master);
      // Start each stroke at a random point in the noise, so no two sound alike.
      noise.start(0, Math.random() * this.noiseBuf.duration);
      crackle.start(0, Math.random() * this.crackleBuf.duration);
      this.voice = { kind: 'noise', family, spec, noise, crackle, filters, grainAmp, grainDepth, out };
      this.last = { x, y, t };
      this.speed = 0;
      if (spec.speedSens === 0) this.apply(pressure, 0, false);
    } catch {
      this.voice = null;
    }
  }

  /** The pen moved (call per pointermove with screen px and ms). */
  update(x: number, y: number, t: number, pressure: number, dry = 0): void {
    const v = this.voice;
    if (!v || !this.ctx) return;
    const l = this.last;
    if (l && t > l.t) {
      const raw = Math.hypot(x - l.x, y - l.y) / (t - l.t);
      // Low-pass the speed: per-event speed is noisy and would flutter. The
      // weight follows the time between events (SPEED_TAU), so a 120 Hz pen
      // and a 60 Hz mouse follow the hand equally fast (v0.267.0).
      const k = 1 - Math.exp(-(t - l.t) / SPEED_TAU);
      this.speed += (Math.min(raw, FULL_SPEED * 3) - this.speed) * k;
    }
    this.last = { x, y, t };
    this.apply(pressure, dry, true);
  }

  private apply(pressure: number, dry: number, moving: boolean): void {
    const v = this.voice;
    const ctx = this.ctx;
    if (!v || !ctx) return;
    const now = ctx.currentTime;
    if (v.kind === 'scratch' || v.kind === 'rasp') {
      const sp = v.node.parameters.get('speed');
      if (sp) {
        sp.cancelScheduledValues(now);
        sp.setValueAtTime(Math.min(10, this.speed), now);
        // The pen stopped (no move came to cancel this): the scratch stops.
        if (moving) sp.setValueAtTime(0, now + HOLD);
      }
      v.node.parameters.get('pressure')?.setTargetAtTime(Math.min(1, Math.max(0, pressure)), now, 0.02);
      v.node.parameters.get('dry')?.setTargetAtTime(Math.min(1, Math.max(0, dry)), now, 0.05);
      return;
    }
    const lv = voiceLevel(v.spec, this.speed, pressure, dry);
    const g = v.out.gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(lv.gain, now, 0.012);
    // Fall silent when the pen stops (no more moves to cancel this), except
    // the airbrush, which hisses while it is held.
    if (moving && v.spec.speedSens > 0) g.setTargetAtTime(0, now + HOLD, 0.02);
    v.spec.filters.forEach((f, i) => {
      v.filters[i].frequency.setTargetAtTime(Math.min(16000, f.freq * lv.bright), now, 0.05);
    });
    v.grainAmp.gain.setTargetAtTime(1 - lv.grain, now, 0.05);
    v.grainDepth.gain.setTargetAtTime(lv.grain, now, 0.05);
    v.crackle.playbackRate.setTargetAtTime(
      Math.max(0.3, v.spec.grainRate * (0.4 + 0.6 * clamp01(this.speed / FULL_SPEED))),
      now,
      0.05,
    );
  }

  /** The stroke ended or was cancelled: fade out and free the voice. */
  end(): void {
    const v = this.voice;
    this.voice = null;
    this.last = null;
    if (!v || !this.ctx) return;
    if (v.kind === 'rasp') {
      // The node is shared and stays: just stop it (it fades over ~45 ms).
      try {
        const sp = v.node.parameters.get('speed');
        sp?.cancelScheduledValues(this.ctx.currentTime);
        sp?.setValueAtTime(0, this.ctx.currentTime);
      } catch {
        // dropped
      }
      return;
    }
    if (v.kind === 'scratch') {
      try {
        const now = this.ctx.currentTime;
        v.node.parameters.get('speed')?.setValueAtTime(0, now);
        v.out.gain.setTargetAtTime(0, now + 0.05, 0.03);
        v.node.port.postMessage({ stop: true });
        setTimeout(() => {
          try {
            v.node.disconnect();
            v.out.disconnect();
          } catch {
            // already gone
          }
        }, 400);
      } catch {
        // dropped
      }
      return;
    }
    try {
      const now = this.ctx.currentTime;
      v.out.gain.cancelScheduledValues(now);
      v.out.gain.setTargetAtTime(0, now, 0.03);
      v.noise.stop(now + 0.25);
      v.crackle.stop(now + 0.25);
      v.noise.onended = () => {
        try {
          v.out.disconnect();
        } catch {
          // already gone
        }
      };
    } catch {
      // a voice that cannot stop is dropped; the context outlives it
    }
  }
}

/** Looped white noise (mono). */
function makeNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/**
 * The paper's tooth as an amplitude signal around 1 (0..~2.5): mostly a
 * gentle rumble, with sparse sharp bumps where the point catches a fibre.
 */
export function crackleSamples(n: number, sampleRate: number, rnd: () => number = Math.random): Float32Array {
  const d = new Float32Array(n);
  let slow = 1;
  let bump = 0;
  // ~180 catches a second at the buffer's own rate; each decays in ~3 ms.
  const pCatch = 180 / sampleRate;
  const decay = Math.exp(-1 / (0.003 * sampleRate));
  const smooth = 1 - Math.exp(-1 / (0.02 * sampleRate));
  let sum = 0;
  for (let i = 0; i < n; i++) {
    slow += (0.6 + rnd() * 0.8 - slow) * smooth;
    if (rnd() < pCatch) bump = 0.8 + rnd() * 1.2;
    bump *= decay;
    d[i] = slow + bump;
    sum += d[i];
  }
  // Normalise to mean 1 so the grain never changes the average loudness much.
  const mean = sum / Math.max(1, n);
  for (let i = 0; i < n; i++) d[i] /= mean;
  return d;
}

function makeCrackle(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  buf.getChannelData(0).set(crackleSamples(n, ctx.sampleRate));
  return buf;
}

/** The app's one sound player. */
export const drawingSounds = new DrawingSounds();
