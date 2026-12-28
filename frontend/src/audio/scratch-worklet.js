/* global registerProcessor, AudioWorkletProcessor, sampleRate */
/**
 * Scratch synthesiser (v0.256.1) — the sound of a point dragged over rough
 * paper, for drawing sounds (drawing-sounds.ts). Plain JS on purpose: Vite
 * copies it as a same-origin asset, which both the web app and the desktop
 * app's CSP (script-src 'self') allow for audioWorklet.addModule.
 *
 * What a pencil on rough paper sounds like, close up: thousands of tiny
 * catches as the point rides over the paper's tooth. So the sound is made
 * of GRAINS — a few milliseconds of resonant noise each — spawned by
 * DISTANCE travelled, not by time: a slow stroke ticks, a fast one blends
 * into a rasp, exactly as on paper. Under the grains: a soft bed of
 * graphite sliding (pink noise, band-passed) and a little low "body" from
 * the paper and the desk. Grains are panned a little left and right so it
 * sounds close on headphones.
 *
 * AudioParams (smoothed here per sample):
 *   speed     screen px per ms      pressure  0..1      dry  0..1 (ink nib)
 * Voice settings arrive once by port message (see SCRATCH_VOICES).
 */

const MAX_GRAINS = 48;

class ScratchProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'speed', defaultValue: 0, minValue: 0, maxValue: 10, automationRate: 'k-rate' },
      { name: 'pressure', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'dry', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor(options) {
    super();
    this.v = null; // voice settings
    this.alive = true;
    this.speed = 0;
    this.pressure = 0.5;
    this.dist = 0;
    this.nextCatch = 1;
    this.seed = (Math.random() * 4294967296) >>> 0 || 1;
    this.grains = [];
    // Pink noise (Paul Kellet's economy filter) for the sliding bed.
    this.p0 = this.p1 = this.p2 = 0;
    // A second pink source for the right channel's share of the bed, so the
    // sliding hiss has stereo width (voice.width; 0 = mono).
    this.q0 = this.q1 = this.q2 = 0;
    this.bedR = { x1: 0, x2: 0, y1: 0, y2: 0 };
    // Bed band-pass and body low-pass states (RBJ biquads, direct form I).
    this.bed = { x1: 0, x2: 0, y1: 0, y2: 0 };
    this.body = { x1: 0, x2: 0, y1: 0, y2: 0 };
    this.bedC = null;
    this.bodyC = null;
    // Settings come with the node (processorOptions), so the very first
    // block already has them; a port message could arrive too late.
    const setVoice = (voice) => {
      this.v = voice;
      this.bedC = bandpass(voice.bedFreq, voice.bedQ);
      this.bodyC = lowpass(voice.bodyFreq, 0.7);
    };
    const opt = options && options.processorOptions;
    if (opt && opt.voice) setVoice(opt.voice);
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m && m.voice) setVoice(m.voice);
      if (m && m.stop) this.alive = false;
    };
  }

  rnd() {
    // xorshift32: cheap, and no Math.random per sample.
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 4294967296;
  }

  spawn(rough, pressure, dry) {
    const v = this.v;
    if (this.grains.length >= MAX_GRAINS) this.grains.shift();
    // Grain loudness: most catches are small, a few bite (log-normal-ish).
    const r = this.rnd();
    // A rough tooth makes the odd catch bite much harder than the rest.
    const amp = (0.25 + 0.75 * Math.pow(r, 1 + 3 * rough) * (1 + rough)) * (0.4 + 0.6 * pressure) * (1 + 0.8 * dry);
    const f = v.grainLo + (v.grainHi - v.grainLo) * this.rnd();
    const dur = (v.durLo + (v.durHi - v.durLo) * this.rnd()) * (1 + 0.6 * rough) * 0.001 * sampleRate;
    const pan = (this.rnd() * 2 - 1) * v.spread;
    this.grains.push({
      c: bandpass(f, v.grainQ),
      x1: 0, x2: 0, y1: 0, y2: 0,
      env: amp,
      // exp decay to ~1/1000 over `dur` samples, after a 0.3 ms attack
      decay: Math.exp(-6.9 / Math.max(8, dur)),
      attack: Math.max(1, Math.round(0.0003 * sampleRate)),
      t: 0,
      l: Math.sqrt(0.5 * (1 - pan)),
      r: Math.sqrt(0.5 * (1 + pan)),
    });
  }

  process(_inputs, outputs, params) {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] ?? out[0];
    const n = L.length;
    const v = this.v;
    if (!v) {
      L.fill(0);
      if (R !== L) R.fill(0);
      return this.alive;
    }
    const targetSpeed = params.speed[0];
    const targetPress = params.pressure[0];
    const dry = params.dry[0];
    // One-pole smoothing over ~8 ms, applied per block.
    const k = 1 - Math.exp(-n / (0.008 * sampleRate));
    this.speed += (targetSpeed - this.speed) * k;
    this.pressure += (targetPress - this.pressure) * k;
    const speed = this.speed;
    const press = this.pressure;
    const rough = v.rough;
    // Distance per sample, in screen px.
    const step = (speed * 1000) / sampleRate;
    const s01 = Math.min(1, speed / 1.6);
    const bedAmp = v.bed * Math.sqrt(s01) * (0.35 + 0.65 * press);
    const bodyAmp = v.body * s01 * (0.2 + 0.8 * press);
    // Tooth spacing: rougher paper and a dry nib catch more often.
    const tooth = v.toothPx / (1 + 0.6 * rough + 1.5 * dry);
    const bc = this.bedC;
    const width = Math.min(1, Math.max(0, v.width || 0));
    const wNorm = 1 / Math.sqrt((1 - width) * (1 - width) + width * width);
    const yc = this.bodyC;
    for (let i = 0; i < n; i++) {
      // Grains by distance travelled.
      if (step > 0) {
        this.dist += step;
        while (this.dist >= this.nextCatch) {
          this.dist -= this.nextCatch;
          // Exponential gaps: catches are irregular, like real tooth.
          this.nextCatch = tooth * (-Math.log(1 - this.rnd() * 0.999) + 0.05);
          this.spawn(rough, press, dry);
        }
      }
      // Pink noise bed.
      const w = this.rnd() * 2 - 1;
      this.p0 = 0.99765 * this.p0 + w * 0.099046;
      this.p1 = 0.963 * this.p1 + w * 0.2965164;
      this.p2 = 0.57 * this.p2 + w * 1.0526913;
      const pink = (this.p0 + this.p1 + this.p2 + w * 0.1848) * 0.2;
      let bedL = 0;
      let bedR = 0;
      if (bedAmp > 1e-5) {
        bedL = biq(bc, this.bed, pink) * bedAmp;
        if (width > 0) {
          const u = this.rnd() * 2 - 1;
          this.q0 = 0.99765 * this.q0 + u * 0.099046;
          this.q1 = 0.963 * this.q1 + u * 0.2965164;
          this.q2 = 0.57 * this.q2 + u * 1.0526913;
          const pinkR = (this.q0 + this.q1 + this.q2 + u * 0.1848) * 0.2;
          bedR = biq(bc, this.bedR, pink * (1 - width) * wNorm + pinkR * width * wNorm) * bedAmp;
        } else bedR = bedL;
      }
      let bodyS = 0;
      if (bodyAmp > 1e-5) bodyS = biq(yc, this.body, w) * bodyAmp;
      let l = bedL + bodyS;
      let r = bedR + bodyS;
      // Grains.
      for (let g = this.grains.length - 1; g >= 0; g--) {
        const gr = this.grains[g];
        const att = gr.t < gr.attack ? gr.t / gr.attack : 1;
        const x = (this.rnd() * 2 - 1) * gr.env * att;
        const y = biq(gr.c, gr, x);
        l += y * gr.l;
        r += y * gr.r;
        gr.t++;
        if (gr.t >= gr.attack) gr.env *= gr.decay;
        if (gr.env < 1e-4) this.grains.splice(g, 1);
      }
      // Gentle soft clip so a hard, fast scrub never crackles digitally.
      L[i] = softClip(l * v.gain);
      if (R !== L) R[i] = softClip(r * v.gain);
    }
    return this.alive || this.grains.length > 0;
  }
}

function softClip(x) {
  return x / (1 + Math.abs(x));
}

function biq(c, s, x) {
  const y = c.b0 * x + c.b1 * s.x1 + c.b2 * s.x2 - c.a1 * s.y1 - c.a2 * s.y2;
  s.x2 = s.x1;
  s.x1 = x;
  s.y2 = s.y1;
  s.y1 = y;
  return y;
}

/** RBJ band-pass (constant 0 dB peak). */
function bandpass(f, q) {
  const w = (2 * Math.PI * Math.min(f, sampleRate * 0.45)) / sampleRate;
  const al = Math.sin(w) / (2 * q);
  const a0 = 1 + al;
  return { b0: al / a0, b1: 0, b2: -al / a0, a1: (-2 * Math.cos(w)) / a0, a2: (1 - al) / a0 };
}

/** RBJ low-pass. */
function lowpass(f, q) {
  const w = (2 * Math.PI * Math.min(f, sampleRate * 0.45)) / sampleRate;
  const al = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + al;
  return { b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, b2: (1 - c) / 2 / a0, a1: (-2 * c) / a0, a2: (1 - al) / a0 };
}

registerProcessor('happypaint-scratch', ScratchProcessor);

/**
 * Rasp: the pencil played from a real recording (`pencil-rasp.mp3`, CC0).
 * The recording is a bank of pure rasp with the silences cut out. While the
 * pen moves, overlapping Hann-windowed slices (`grainMs`) are read from
 * random places in it, so it never loops audibly; speed sets the loudness and
 * a slight rise in pitch (a faster pencil sounds brighter), pressure adds
 * weight, and a still pen fades out. One long-lived node serves every stroke,
 * so the bank is copied into the audio thread once.
 */
const MAX_RASP = 12;

class RaspProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'speed', defaultValue: 0, minValue: 0, maxValue: 10, automationRate: 'k-rate' },
      { name: 'pressure', defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.bank = o.bank instanceof Float32Array ? o.bank : new Float32Array(0);
    this.v = o.voice || {};
    this.grains = [];
    this.env = 0;
    this.press = 0.5;
    this.wait = 0;
    this.seed = 0x9e3779b9 ^ Math.floor(Math.random() * 0xffffffff);
    this.attack = 1 - Math.exp(-1 / (0.008 * sampleRate));
    this.release = 1 - Math.exp(-1 / (0.045 * sampleRate));
  }

  rnd() {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 4294967296;
  }

  spawn(s01) {
    const v = this.v;
    const bank = this.bank;
    const lo = v.grainLoMs || 50;
    const hi = v.grainHiMs || 120;
    const len = Math.max(64, Math.round(((lo + (hi - lo) * this.rnd()) / 1000) * sampleRate));
    const rLo = v.rateLo || 0.9;
    const rHi = v.rateHi || 1.12;
    const rate = (rLo + (rHi - rLo) * s01) * (1 + (this.rnd() - 0.5) * (v.rateJitter || 0.08));
    const span = len * rate + 4;
    if (bank.length < span + 2) return;
    if (this.grains.length >= MAX_RASP) this.grains.shift();
    const pan = (this.rnd() * 2 - 1) * (v.spread || 0);
    this.grains.push({
      pos: this.rnd() * (bank.length - span),
      rate,
      len,
      t: 0,
      l: Math.sqrt(0.5 * (1 - pan)),
      r: Math.sqrt(0.5 * (1 + pan)),
    });
  }

  process(_inputs, outputs, params) {
    const out = outputs[0];
    const L = out[0];
    const R = out[1] || out[0];
    const n = L.length;
    const v = this.v;
    const speed = params.speed[0];
    this.press += (params.pressure[0] - this.press) * 0.2;
    const s01 = Math.min(1, speed / 1.6);
    // Loudness: a curve on speed (slow strokes stay audible), pressure adds weight.
    const target = speed > 0.01 ? (v.gain || 1) * Math.pow(s01, v.speedCurve || 0.6) * (0.35 + 0.65 * this.press) : 0;
    if (target === 0 && this.env < 1e-5 && this.grains.length === 0) return true;
    const overlap = v.overlap || 3;
    // Random slices sum in power: the windows' mean power is 0.375 each.
    const norm = 1 / Math.sqrt(0.375 * overlap);
    const bank = this.bank;
    // A stroke starts: fill the bed at once with grains already part-way in
    // (staggered phases), not one grain fading up over half its length,
    // which made the pencil ~50 ms late (v0.267.0). env's 8 ms attack
    // smooths the entry.
    if (target > 0 && this.grains.length === 0) {
      for (let k = 0; k < overlap; k++) {
        this.spawn(s01);
        const g = this.grains[this.grains.length - 1];
        if (g) g.t = Math.round((g.len * (k + 1)) / (overlap + 1));
      }
      this.wait = 0;
    }
    for (let i = 0; i < n; i++) {
      this.env += (target - this.env) * (target > this.env ? this.attack : this.release);
      if (target > 0) {
        if (--this.wait <= 0) {
          this.spawn(s01);
          const g = this.grains[this.grains.length - 1];
          const len = g ? g.len : 0.08 * sampleRate;
          this.wait = (len / overlap) * (0.6 + 0.8 * this.rnd());
        }
      }
      let l = 0;
      let r = 0;
      for (let k = this.grains.length - 1; k >= 0; k--) {
        const g = this.grains[k];
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * g.t) / g.len);
        const p = g.pos;
        const j = p | 0;
        const f = p - j;
        const x = (bank[j] * (1 - f) + bank[j + 1] * f) * w;
        l += x * g.l;
        r += x * g.r;
        g.pos += g.rate;
        if (++g.t >= g.len) this.grains.splice(k, 1);
      }
      const e = this.env * norm;
      L[i] = softClip(l * e);
      if (R !== L) R[i] = softClip(r * e);
    }
    return true;
  }
}

registerProcessor('happypaint-rasp', RaspProcessor);
