import { useEffect, useRef, useState } from 'react';
import { pacer } from './animate';
import { LIQUIDS, type MapNature } from '@zauberbuch/shared';

/**
 * Bewegtes Wasser, Lava und Säure und sich wiegende Baumkronen über dem Kartenbild. Die Zeichenfläche verzerrt das Bild selbst, und zwar nur dort, wo
 * das Feld flüssig ist UND das Bild die Farbe der Flüssigkeit hat: Boote, Mauern, Ufer und der eingebrannte Nebel stehen
 * dadurch still, auch auf Karten, die vor dieser Version gezeichnet wurden. Ohne WebGL 2 bleibt das Bild einfach stehen.
 */
const VERT = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  uv = vec2(p.x + 1., 1. - p.y) / 2.;
  gl_Position = vec4(p, 0., 1.);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D img, cells, crowns;
uniform vec2 grid;
uniform float t;

vec2 hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  #define G(o) dot(hash(i + o) * 2. - 1., f - o)
  return mix(mix(G(vec2(0)), G(vec2(1, 0)), u.x), mix(G(vec2(0, 1)), G(vec2(1)), u.x), u.y);
}
float ridge(vec2 p) { return 1. - min(1., abs(noise(p)) * 2.6); }
/** Blasen, die an wechselnden Stellen aufsteigen und platzen */
float bubbles(vec2 q, float speed) {
  vec2 i = floor(q);
  vec2 h = hash(i);
  float life = t * speed + h.x * 7., n = floor(life), a = fract(life);
  vec2 at = hash(i + n * 17.) * .5 + .25;
  if (hash(i - n * 5.).x > .45) return 0.;
  float r = .05 + a * .15, d = length(fract(q) - at);
  return smoothstep(.035, 0., abs(d - r)) * (1. - a) * smoothstep(0., .15, a);
}
/** Wie sehr hat das Bild hier die Farbe der Flüssigkeit? 1, 2 = Wasser, 3 = Lava, 4 = Säure */
float match(int kind, vec3 c) {
  float top = max(max(c.r, c.g), max(c.b, .001));
  float lit = smoothstep(.05, .11, top);
  if (kind <= 2) return lit * smoothstep(.2, .38, (c.b - c.r) / top);
  if (kind == 3) return lit * smoothstep(.62, .74, (c.r - c.b) / top) * smoothstep(.18, .32, (c.r - c.g) / top);
  return lit * smoothstep(.5, .66, (c.g - c.b) / top) * smoothstep(.08, .18, (c.g - c.r) / top);
}
void main() {
  vec2 q = uv * grid;
  int kind = int(texelFetch(cells, ivec2(q), 0).r * 255. + .5);
  if (kind == 0) {
    // Baumkronen wiegen sich: innen am meisten, am Rand gar nicht, so bleibt der Übergang zum stehenden Bild unsichtbar
    float crown = texture(crowns, uv).r;
    if (crown < .02) { color = vec4(0); return; }
    vec2 gust = vec2(noise(q * .16 - vec2(t * .3, t * .12)) + .25, noise(q * .16 + vec2(7. - t * .24, t * .2)));
    vec2 leaf = vec2(noise(q * 2.2 + vec2(t * .9, 3.)), noise(q * 2.2 + vec2(9., t * .8)));
    color = vec4(texture(img, uv - (gust * .2 + leaf * .07) * crown / grid).rgb, 1.);
    return;
  }
  vec3 base = texture(img, uv).rgb;
  float m = match(kind, base);
  if (m <= 0.) { color = vec4(0); return; }
  float slow = kind == 3 ? .3 : 1.;
  vec2 d = vec2(noise(q * 1.3 + vec2(t * .35, t * .2) * slow), noise(q * 1.3 + vec2(40. - t * .25, t * .3) * slow));
  vec3 c = texture(img, uv + d * (kind == 3 ? .3 : .22) / grid).rgb;
  // was nicht zur Flüssigkeit gehört (Boot, Ufer), nicht mitverzerren
  c = mix(base, c, match(kind, c));
  // abgedunkelte, nur erinnerte Bereiche leuchten entsprechend schwächer
  float light = clamp(max(max(base.r, base.g), base.b) / (kind == 1 ? .55 : kind == 2 ? .36 : kind == 3 ? .78 : .64), 0., 1.);
  if (kind <= 2) {
    float w = ridge(q * 1.1 + d * .8 + vec2(t * .16, t * .09)) * ridge(q * 1.5 + 9. - d * .8 - vec2(t * .1, t * .15));
    float swell = noise(q * .45 + vec2(t * .22, -t * .12));
    c *= 1. + swell * .45;
    c += vec3(.62, .84, .88) * pow(w, 3.) * light * (kind == 1 ? .42 : .24);
  } else if (kind == 3) {
    float flow = noise(q * .7 + d * 1.2 + vec2(t * .07, t * .045));
    float vein = pow(ridge(q * 1. + d * 1.5 - vec2(t * .05, -t * .07)), 4.);
    c *= 1. + flow * .8 + sin(t * .9 + q.x * .6 + q.y * .4) * .07;
    c += (vec3(1., .62, .16) * vein * .5 + vec3(1., .75, .3) * bubbles(q * 1.1, .28) * .7) * light;
  } else {
    c *= 1. + noise(q * .7 + vec2(t * .18, -t * .13)) * .5;
    c += vec3(.8, 1., .42) * (bubbles(q * 1.7, .5) + bubbles(q * 2.6 + 5.3, .7) * .7) * .6 * light;
  }
  color = vec4(clamp(c, 0., 1.) * m, m);
}`;

const FPS = 30;
/** mehr Bildpunkte bringen bei einer Bewegung nichts, kosten auf Tablet und Fernseher aber Leistung */
const MAX_PIXELS = 2_500_000;

function build(gl: WebGL2RenderingContext) {
  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  const texture = (unit: number, filter: number) => {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  };
  const textures = [texture(0, gl.LINEAR), texture(1, gl.NEAREST), texture(2, gl.LINEAR)];
  gl.useProgram(prog);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const at = (name: string) => gl.getUniformLocation(prog, name);
  gl.uniform1i(at('img'), 0);
  gl.uniform1i(at('cells'), 1);
  gl.uniform1i(at('crowns'), 2);
  return { grid: at('grid'), t: at('t'), free: () => (textures.forEach((x) => gl.deleteTexture(x)), gl.deleteProgram(prog)) };
}

type Props = { /** leer = keine Flüssigkeit */ liquids: string; trees: MapNature['trees']; cols: number; rows: number; /** Adresse des schon geladenen Kartenbilds */ src: string };

/** Bildpunkte je Feld für die Baumkronen */
const CROWN_PX = 8;
function crownMask(trees: MapNature['trees'], cols: number, rows: number) {
  const w = cols * CROWN_PX, h = rows * CROWN_PX, out = new Uint8Array(w * h);
  for (const [x, y, r] of trees)
    for (let j = Math.max(0, Math.floor((y - r) * CROWN_PX)); j < Math.min(h, (y + r) * CROWN_PX); j++)
      for (let i = Math.max(0, Math.floor((x - r) * CROWN_PX)); i < Math.min(w, (x + r) * CROWN_PX); i++) {
        const d = Math.hypot((i + 0.5) / CROWN_PX - x, (j + 0.5) / CROWN_PX - y) / r, k = Math.max(0, Math.min(1, (1 - d) * 1.8));
        out[j * w + i] = Math.max(out[j * w + i], k * k * (3 - 2 * k) * 255);
      }
  return out;
}

export function LiquidLayer({ liquids, trees, cols, rows, src }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<{ gl: WebGL2RenderingContext; grid: WebGLUniformLocation | null; ready: boolean } | null>(null);
  // nach einem Verlust des Grafikspeichers (z. B. Tablet aus dem Ruhezustand) neu aufbauen
  const [restored, setRestored] = useState(0);

  useEffect(() => {
    const cv = ref.current!;
    const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    const parts = gl && !gl.isContextLost() ? build(gl) : null;
    const due = pacer(FPS);
    let raf = 0, stale = false, visible = true;
    const size = () => {
      const k = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / Math.max(1, cv.clientWidth * cv.clientHeight)));
      const w = Math.max(1, Math.round(cv.clientWidth * k)), h = Math.max(1, Math.round(cv.clientHeight * k));
      if (cv.width !== w || cv.height !== h) ((cv.width = w), (cv.height = h), (stale = true));
    };
    const frame = (now: number) => {
      raf = visible ? requestAnimationFrame(frame) : 0;
      if (!gl || !parts || !glRef.current?.ready || (!due(now) && !stale)) return;
      stale = false;
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform1f(parts.t, now / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      cv.dataset.running = '1';
    };
    // außerhalb des Bildschirms nicht rechnen
    const seen = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(frame);
    });
    const resized = new ResizeObserver(size);
    const lost = (e: Event) => {
      e.preventDefault();
      if (glRef.current) glRef.current.ready = false;
    };
    const back = () => setRestored((n) => n + 1);
    cv.addEventListener('webglcontextlost', lost);
    cv.addEventListener('webglcontextrestored', back);
    if (gl && parts) {
      glRef.current = { gl, grid: parts.grid, ready: false };
      size();
      seen.observe(cv);
      resized.observe(cv);
      raf = requestAnimationFrame(frame);
    }
    return () => {
      cancelAnimationFrame(raf);
      seen.disconnect();
      resized.disconnect();
      cv.removeEventListener('webglcontextlost', lost);
      cv.removeEventListener('webglcontextrestored', back);
      parts?.free();
      glRef.current = null;
    };
  }, [restored]);

  useEffect(() => {
    const s = glRef.current;
    if (!s) return;
    const { gl } = s;
    gl.uniform2f(s.grid, cols, rows);
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, cols, rows, 0, gl.RED, gl.UNSIGNED_BYTE, Uint8Array.from({ length: cols * rows }, (_, n) => (LIQUIDS as readonly string[]).indexOf(liquids[n]) + 1));
  }, [liquids, cols, rows, restored]);

  const crowns = JSON.stringify(trees);
  useEffect(() => {
    const gl = glRef.current?.gl;
    if (!gl) return;
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, cols * CROWN_PX, rows * CROWN_PX, 0, gl.RED, gl.UNSIGNED_BYTE, crownMask(JSON.parse(crowns) as MapNature['trees'], cols, rows));
  }, [crowns, cols, rows, restored]);

  useEffect(() => {
    let old = false;
    const img = new Image();
    img.onload = () => {
      const s = glRef.current;
      if (old || !s) return;
      s.gl.activeTexture(s.gl.TEXTURE0);
      s.gl.texImage2D(s.gl.TEXTURE_2D, 0, s.gl.RGB, s.gl.RGB, s.gl.UNSIGNED_BYTE, img);
      s.ready = true;
    };
    img.src = src;
    return () => void (old = true);
  }, [src, restored]);

  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" data-testid="liquid-layer" />;
}
