import type { EffectName } from '@zauberbuch/shared';

/**
 * Eingebaute kurze Geräusche: hier berechnet statt als Audiodateien mitgeliefert (keine fremden Rechte, kein größeres
 * Image). Jede Funktion liefert einen Kanal mit SAMPLE_RATE; `renderEffect` gleicht die Lautstärke an.
 */
export const SAMPLE_RATE = 44_100;
const TAU = Math.PI * 2;

/** wiederholbarer Zufall, damit ein Geräusch immer gleich klingt */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const buffer = (seconds: number) => new Float32Array(Math.round(seconds * SAMPLE_RATE));
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** weicher Übergang 0 → 1 zwischen a und b */
const ramp = (t: number, a: number, b: number) => {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};
/** Werte an Zeitpunkten, dazwischen weich verbunden */
function curve(points: [number, number][]) {
  return (t: number) => {
    let i = 1;
    while (i < points.length - 1 && t > points[i][0]) i++;
    const [t0, v0] = points[i - 1];
    const [t1, v1] = points[i];
    return v0 + (v1 - v0) * ramp(t, t0, t1);
  };
}

/** Filter mit veränderlicher Frequenz (state variable, nach Simper) */
function filter() {
  let a = 0;
  let b = 0;
  return (x: number, freq: number, q: number) => {
    const g = Math.tan((Math.PI * Math.min(freq, SAMPLE_RATE * 0.45)) / SAMPLE_RATE);
    const k = 1 / q;
    const h = 1 / (1 + g * (g + k));
    const v3 = x - b;
    const band = h * (a + g * v3);
    const low = b + g * band;
    a = 2 * band - a;
    b = 2 * low - b;
    return { low, band: band * k, high: x - k * band - low };
  };
}

/** angeschlagener Körper: Teiltöne [Frequenz, Stärke, Abklingzeit] ab `at` */
function strike(out: Float32Array, at: number, partials: [number, number, number][], gain = 1) {
  const from = Math.round(at * SAMPLE_RATE);
  for (const [f, amp, decay] of partials) {
    const n = Math.min(out.length - from, Math.round(decay * 7 * SAMPLE_RATE));
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      out[from + i] += Math.sin(TAU * f * t) * amp * gain * Math.exp(-t / decay) * Math.min(1, t / 0.0006);
    }
  }
}
/** kurzer Rauschstoß um eine Frequenz */
function burst(out: Float32Array, at: number, freq: number, q: number, decay: number, gain: number, rnd: () => number) {
  const f = filter();
  const from = Math.round(at * SAMPLE_RATE);
  const n = Math.min(out.length - from, Math.round(decay * 7 * SAMPLE_RATE));
  for (let i = 0; i < n; i++) out[from + i] += f(rnd() * 2 - 1, freq, q).band * gain * Math.exp(-i / SAMPLE_RATE / decay);
}

/** einfacher Raumklang (Schroeder): Hall mit `seconds` Nachklang */
function reverb(dry: Float32Array, seconds: number, mix: number, damp = 0.35) {
  const out = Float32Array.from(dry);
  const sum = new Float32Array(dry.length);
  for (const d of [1557, 1617, 1491, 1422, 1277, 1188]) {
    const line = new Float32Array(d);
    const g = Math.pow(0.001, d / SAMPLE_RATE / seconds);
    let last = 0;
    for (let i = 0; i < dry.length; i++) {
      const y = line[i % d];
      last = y * (1 - damp) + last * damp;
      line[i % d] = dry[i] + last * g;
      sum[i] += y / 6;
    }
  }
  for (const d of [225, 556]) {
    const line = new Float32Array(d);
    for (let i = 0; i < sum.length; i++) {
      const y = line[i % d];
      const x = sum[i] + y * 0.5;
      line[i % d] = x;
      sum[i] = y - x * 0.5;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] += sum[i] * mix;
  return out;
}

const RECIPES: Record<EffectName, () => Float32Array> = {
  // Reibung: viele kleine Rucke regen das Holz an, erst langsam knarrend, dann höher quietschend
  doorCreak() {
    const out = buffer(2.6);
    const rnd = random(11);
    const rate = curve([[0, 28], [0.5, 75], [1.1, 210], [1.5, 300], [1.9, 170], [2.3, 45]]);
    const level = curve([[0, 0], [0.12, 0.7], [1.2, 1], [1.8, 0.8], [2.3, 0]]);
    const wood = [[390, 7], [760, 11], [1240, 14], [2080, 16], [3150, 14]].map(([f, q]) => ({ f, q, run: filter() }));
    let phase = 0;
    let next = 1;
    let kick = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / SAMPLE_RATE;
      phase += rate(t) / SAMPLE_RATE;
      if (phase >= next) {
        next += 0.82 + rnd() * 0.36;
        kick = 0.7 + rnd() * 0.6;
      }
      kick *= 0.93;
      const x = (kick + (rnd() - 0.5) * 0.05) * level(t);
      const bend = 1 + (rate(t) - 150) / 1400;
      for (const w of wood) out[i] += w.run(x, w.f * bend, w.q).band;
    }
    return reverb(out, 0.7, 0.35);
  },
  doorSlam() {
    const out = buffer(1.8);
    const rnd = random(5);
    burst(out, 0.02, 160, 0.7, 0.07, 3.2, rnd);
    burst(out, 0.02, 900, 0.6, 0.02, 1.3, rnd);
    strike(out, 0.02, [[62, 1.2, 0.13], [118, 0.8, 0.09], [213, 0.45, 0.06], [347, 0.25, 0.04]]);
    // das Schloss klappert nach
    for (const [at, g] of [[0.09, 0.22], [0.15, 0.12], [0.2, 0.06]]) strike(out, at, [[1720, 1, 0.012], [2890, 0.7, 0.01]], g);
    return reverb(out, 1.3, 0.5);
  },
  knock() {
    const out = buffer(1.7);
    const rnd = random(8);
    [0.02, 0.36, 0.69].forEach((at, i) => {
      const g = [0.9, 0.8, 1][i];
      strike(out, at, [[142, 1, 0.045], [268, 0.8, 0.03], [455, 0.45, 0.018], [830, 0.2, 0.01]], g);
      burst(out, at, 1400, 0.8, 0.004, 0.9 * g, rnd);
    });
    return reverb(out, 0.6, 0.3);
  },
  // Krachen, dann rollendes Grollen in unregelmäßigen Wellen
  thunder() {
    const out = buffer(7);
    const rnd = random(21);
    const main = filter();
    const deep = filter();
    const swells = Array.from({ length: 11 }, (_, i) => ({ at: 0.25 + i * 0.5 + rnd() * 0.35, w: 0.16 + rnd() * 0.3, g: (0.5 + rnd() * 0.8) * Math.exp(-i * 0.2) }));
    const cutoff = curve([[0, 5200], [0.35, 1500], [1.6, 420], [6, 110]]);
    for (let i = 0; i < out.length; i++) {
      const t = i / SAMPLE_RATE;
      let env = Math.exp(-t / 0.22) * 1.1 + 0.16 * Math.exp(-t / 2.4);
      for (const s of swells) env += s.g * Math.exp(-(((t - s.at) / s.w) ** 2));
      const n = rnd() * 2 - 1;
      out[i] = Math.tanh((main(n, cutoff(t), 0.6).low + deep(n, 80, 1).low * 3) * env * 1.7) * (1 - ramp(t, 5.4, 6.9));
    }
    for (let i = 0; i < 26; i++) burst(out, 0.01 + rnd() * rnd() * 0.7, 900 + rnd() * 2600, 0.8, 0.012 + rnd() * 0.02, 0.9 * rnd(), rnd);
    return reverb(out, 2.4, 0.45, 0.6);
  },
  // zwei Wölfe: einer nah, einer antwortet weiter weg
  wolf() {
    const out = buffer(7);
    const rnd = random(33);
    const howl = (at: number, len: number, pitch: number, gain: number) => {
      const f = curve([[0, 290], [0.12, 420], [0.3, 640], [0.62, 610], [0.85, 520], [1, 330]]);
      const level = curve([[0, 0], [0.14, 0.75], [0.35, 1], [0.75, 0.8], [1, 0]]);
      const mouth = filter();
      const breath = filter();
      let phase = 0;
      let drift = 0;
      const n = Math.round(len * SAMPLE_RATE);
      for (let i = 0; i < n; i++) {
        const x = i / n;
        drift += (rnd() - 0.5) * 0.0009 - drift * 0.0004;
        const hz = f(x) * pitch * (1 + drift + 0.012 * ramp(x, 0.35, 0.6) * Math.sin(TAU * 5.2 * (i / SAMPLE_RATE)));
        phase += (TAU * hz) / SAMPLE_RATE;
        const voice = Math.sin(phase) + 0.42 * Math.sin(2 * phase + 0.4) + 0.2 * Math.sin(3 * phase + 1.1) + 0.07 * Math.sin(4 * phase);
        const v = voice + mouth(voice, 780, 2).band * 0.7 + breath(rnd() * 2 - 1, hz * 2, 3).band * 0.12;
        out[Math.round(at * SAMPLE_RATE) + i] += v * level(x) * gain;
      }
    };
    howl(0.05, 3.3, 1, 1);
    howl(2.5, 3, 1.17, 0.35);
    return reverb(out, 2.8, 0.8, 0.45);
  },
  // tiefe raue Stimme durch einen großen Rachen
  roar() {
    const out = buffer(3.8);
    const rnd = random(44);
    const pitch = curve([[0, 62], [0.5, 98], [1.6, 84], [3, 46]]);
    const level = curve([[0, 0], [0.22, 0.8], [0.7, 1], [1.8, 0.85], [3.1, 0]]);
    const open = curve([[0, 0.75], [0.6, 1.25], [1.8, 1.05], [3, 0.65]]);
    const throat = [[310, 3, 1], [690, 4, 0.8], [1350, 4, 0.45], [2500, 3, 0.2]].map(([f, q, g]) => ({ f, q, g, run: filter() }));
    let phase = 0;
    let jitter = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / SAMPLE_RATE;
      jitter = jitter * 0.9992 + (rnd() - 0.5) * 0.012;
      phase += (pitch(t) * (1 + jitter)) / SAMPLE_RATE;
      const saw = 2 * (phase % 1) - 1;
      const sub = 2 * ((phase / 2) % 1) - 1;
      const rasp = (rnd() * 2 - 1) * (0.55 + 0.45 * Math.sin(TAU * phase));
      const x = saw * 0.7 + sub * 0.5 + rasp * 0.9;
      let v = 0;
      for (const th of throat) v += th.run(x, th.f * open(t), th.q).band * th.g;
      out[i] = Math.tanh(v * 2.2) * level(t);
    }
    return reverb(out, 1.8, 0.4, 0.5);
  },
  swords() {
    const out = buffer(2.2);
    const rnd = random(55);
    for (const [at, g, p] of [[0.02, 1, 1], [0.34, 0.75, 1.13], [0.55, 0.9, 0.94]]) {
      burst(out, at, 4200, 0.5, 0.008, 1.6 * g, rnd);
      strike(out, at, [[1130, 0.35, 0.09], [2170, 0.6, 0.2], [3410, 0.75, 0.26], [3465, 0.5, 0.24], [5230, 0.5, 0.17], [7080, 0.35, 0.11], [9150, 0.2, 0.07]].map(([f, a, d]) => [f * p, a, d] as [number, number, number]), g * 0.6);
    }
    return reverb(out, 1, 0.25, 0.15);
  },
  explosion() {
    const out = buffer(4);
    const rnd = random(66);
    const lp = filter();
    const rubble = filter();
    const cutoff = curve([[0, 7000], [0.12, 2600], [0.8, 500], [3, 120]]);
    let phase = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / SAMPLE_RATE;
      phase += (TAU * (30 + 60 * Math.exp(-t / 0.12))) / SAMPLE_RATE;
      const n = rnd() * 2 - 1;
      const fire = lp(n, cutoff(t), 0.6).low * (Math.exp(-t / 0.55) + 0.25 * Math.exp(-t / 1.4));
      const stones = rubble(rnd() < 0.0016 ? n * 9 : 0, 1700, 1.5).band * ramp(t, 0.35, 0.7) * Math.exp(-t / 1.1);
      out[i] = Math.tanh((fire * 3 + Math.sin(phase) * 1.1 * Math.exp(-t / 0.45)) * Math.min(1, t / 0.002)) + stones;
    }
    return reverb(out, 1.9, 0.35, 0.55);
  },
  bell() {
    const out = buffer(6);
    const rnd = random(77);
    const f = 233;
    burst(out, 0.01, 2400, 0.7, 0.006, 0.8, rnd);
    strike(out, 0.01, [[f * 0.5, 0.5, 1.5], [f * 0.502, 0.25, 1.4], [f, 0.8, 1], [f * 1.19, 0.65, 0.85], [f * 1.5, 0.35, 0.65], [f * 2, 0.8, 0.7], [f * 2.006, 0.4, 0.68], [f * 2.67, 0.35, 0.4], [f * 3.01, 0.3, 0.32], [f * 4.17, 0.25, 0.2], [f * 5.43, 0.18, 0.13], [f * 6.79, 0.12, 0.08]]);
    return reverb(out, 2.2, 0.3);
  },
  horn() {
    const out = buffer(4.6);
    const rnd = random(88);
    const tone = (at: number, len: number, hz: number) => {
      const lp = filter();
      const level = curve([[0, 0], [0.09, 0.85], [len * 0.55, 1], [len, 0]]);
      let phase = 0;
      for (let i = 0; i < len * SAMPLE_RATE; i++) {
        const t = i / SAMPLE_RATE;
        // der Ton wird von unten angeblasen und heller, je lauter er ist
        phase += (hz * (1 - 0.05 * Math.exp(-t / 0.05) + 0.004 * Math.sin(TAU * 4.6 * t) * ramp(t, 0.5, 1))) / SAMPLE_RATE;
        let v = 0;
        for (let h = 1; h <= 14; h++) v += Math.sin(TAU * phase * h) / h ** 0.9;
        out[Math.round(at * SAMPLE_RATE) + i] += lp(v + (rnd() - 0.5) * 0.25, 260 + 1500 * level(t) ** 2, 0.8).low * level(t);
      }
    };
    tone(0.02, 0.75, 146.8);
    tone(0.72, 2.3, 220);
    return reverb(out, 2.4, 0.55, 0.4);
  },
  magic() {
    const out = buffer(3.4);
    const rnd = random(99);
    const scale = [0, 2, 4, 7, 9];
    for (let i = 0; i < 26; i++) {
      const at = 0.02 + (i / 26) ** 0.85 * 1.35 + rnd() * 0.04;
      const step = Math.floor(i / 2) + Math.floor(rnd() * 3);
      const hz = 523.25 * 2 ** ((scale[step % 5] + 12 * Math.floor(step / 5)) / 12);
      strike(out, at, [[hz, 0.5, 0.28], [hz * 1.004, 0.3, 0.3], [hz * 2.76, 0.18, 0.1]], 0.4 + 0.6 * rnd());
    }
    const air = filter();
    for (let i = 0; i < out.length; i++) {
      const t = i / SAMPLE_RATE;
      out[i] += air(rnd() * 2 - 1, 900 + 5200 * ramp(t, 0, 1.3), 5).band * 0.8 * ramp(t, 0, 1) * (1 - ramp(t, 1.1, 2));
    }
    return reverb(out, 2.4, 0.6, 0.15);
  },
  coins() {
    const out = buffer(1.6);
    const rnd = random(111);
    for (let i = 0; i < 15; i++) {
      const at = 0.02 + i * 0.045 + rnd() * 0.05;
      const f = 3300 + rnd() * 2600;
      strike(out, at, [[f, 0.8, 0.05 + rnd() * 0.05], [f * 1.53, 0.6, 0.05], [f * 2.31, 0.3, 0.025]], (0.35 + 0.65 * rnd()) * (1 - i / 22));
      burst(out, at, 6500, 0.8, 0.003, 0.25, rnd);
    }
    return reverb(out, 0.5, 0.2, 0.1);
  },
};

/** Geräusch berechnen: ohne Gleichanteil, gleich laut ausgesteuert, am Ende weich ausgeblendet */
export function renderEffect(name: EffectName): Float32Array {
  const out = RECIPES[name]();
  let last = 0;
  let base = 0;
  let peak = 0;
  const fade = Math.round(0.08 * SAMPLE_RATE);
  for (let i = 0; i < out.length; i++) {
    // Hochpass bei rund 20 Hz
    base = 0.9971 * (base + out[i] - last);
    last = out[i];
    out[i] = base * Math.min(1, (out.length - 1 - i) / fade);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < out.length; i++) out[i] *= 0.92 / peak;
  return out;
}
