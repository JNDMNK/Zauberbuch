import { OWN_MAX_SIZE, THINGS, type Material, type OwnThing, type PartShape, type ThingPart } from '@zauberbuch/shared';
import { S, glow, rng, type Ctx } from './sketch';
import { DRAW } from './things';

/** Farbe, Kontur und Muster der Materialien im Objekt-Baukasten */
const MAT: Record<Material, { col: string; ink: string; look?: 'grain' | 'speck' | 'shine' | 'weave' | 'wave' | 'leaf' | 'glow' }> = {
  wood: { col: '#9a6a3c', ink: '#3d220e', look: 'grain' },
  darkwood: { col: '#5d3a1d', ink: '#26140a', look: 'grain' },
  stone: { col: '#a8a091', ink: '#38302a', look: 'speck' },
  darkstone: { col: '#5f5a58', ink: '#1d1a19', look: 'speck' },
  iron: { col: '#7b8288', ink: '#1d2024', look: 'shine' },
  gold: { col: '#d6a83a', ink: '#4d360c', look: 'shine' },
  bone: { col: '#e6dcc4', ink: '#5d5240', look: 'speck' },
  leather: { col: '#7a5230', ink: '#33200f', look: 'speck' },
  red: { col: '#9c332e', ink: '#3a0f0d', look: 'weave' },
  blue: { col: '#2f5f7a', ink: '#122733', look: 'weave' },
  green: { col: '#4f6f3a', ink: '#1c2d14', look: 'weave' },
  purple: { col: '#69407f', ink: '#271333', look: 'weave' },
  white: { col: '#efe8d8', ink: '#6b5836', look: 'weave' },
  black: { col: '#2b2725', ink: '#0d0b0a' },
  water: { col: '#3f8dad', ink: '#17404f', look: 'wave' },
  leaf: { col: '#5f8034', ink: '#2c4420', look: 'leaf' },
  ember: { col: '#d9481a', ink: '#4a1408', look: 'glow' },
  crystal: { col: '#5fb8dc', ink: '#174a63', look: 'shine' },
};

/** Umriss einer Form, Ursprung in der Mitte, w × h in Pixeln */
function outline(c: Ctx, shape: PartShape, w: number, h: number) {
  const x = w / 2, y = h / 2;
  const poly = (n: number, off: number, r = (_k: number) => 1) => {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + off;
      c.lineTo(Math.cos(a) * x * r(k), Math.sin(a) * y * r(k));
    }
    c.closePath();
  };
  c.beginPath();
  if (shape === 'rect') c.rect(-x, -y, w, h);
  else if (shape === 'rounded') c.roundRect(-x, -y, w, h, Math.min(w, h) * 0.3);
  else if (shape === 'triangle') (c.moveTo(0, -y), c.lineTo(x, y), c.lineTo(-x, y), c.closePath());
  else if (shape === 'hexagon') poly(6, 0);
  else if (shape === 'star') poly(10, -Math.PI / 2, (k) => (k % 2 ? 0.42 : 1));
  else if (shape === 'cross') {
    const a = x / 3, b = y / 3;
    for (const [px, py] of [[-a, -y], [a, -y], [a, -b], [x, -b], [x, b], [a, b], [a, y], [-a, y], [-a, b], [-x, b], [-x, -b], [-a, -b]]) c.lineTo(px, py);
    c.closePath();
  } else {
    c.ellipse(0, 0, x, y, 0, 0, Math.PI * 2);
    if (shape === 'ring') (c.moveTo(x * 0.62, 0), c.ellipse(0, 0, x * 0.62, y * 0.62, 0, 0, Math.PI * 2, true));
  }
}

function look(c: Ctx, m: Material, w: number, h: number) {
  const r = rng(m.length * 97 + Math.round(w) * 3 + Math.round(h));
  const kind = MAT[m].look;
  const n = Math.min(260, Math.round((w * h) / 70));
  const x = () => (r() - 0.5) * w, y = () => (r() - 0.5) * h;
  if (kind === 'grain') {
    const long = w >= h;
    c.strokeStyle = 'rgba(40,20,6,.42)';
    c.lineWidth = 1.3;
    c.beginPath();
    for (let k = 11; k < (long ? h : w); k += 11) long ? (c.moveTo(-w / 2, k - h / 2), c.lineTo(w / 2, k - h / 2)) : (c.moveTo(k - w / 2, -h / 2), c.lineTo(k - w / 2, h / 2));
    c.stroke();
  } else if (kind === 'speck' || kind === 'leaf') {
    for (let k = 0; k < n; k++) {
      c.fillStyle = kind === 'leaf' ? ['#8aa84e', '#76963f', '#4b6b2b'][k % 3] : k % 2 ? 'rgba(20,14,10,.2)' : 'rgba(255,250,235,.22)';
      c.beginPath();
      if (kind === 'leaf') c.ellipse(x(), y(), 5, 3, r() * 6, 0, 7);
      else c.arc(x(), y(), 0.7 + r() * 1.5, 0, 7);
      c.fill();
    }
  } else if (kind === 'weave') {
    c.strokeStyle = 'rgba(255,240,220,.13)';
    c.lineWidth = 1.4;
    c.beginPath();
    for (let k = -h; k < w + h; k += 7) (c.moveTo(k - w / 2, -h / 2), c.lineTo(k - w / 2 - h, h / 2));
    c.stroke();
  } else if (kind === 'wave') {
    c.strokeStyle = 'rgba(225,245,250,.5)';
    c.lineWidth = 1.8;
    for (let k = 0; k < n / 7 + 1; k++) {
      const a = x(), b = y();
      c.beginPath(), c.moveTo(a - 7, b), c.quadraticCurveTo(a, b - 5, a + 7, b), c.stroke();
    }
  } else if (kind) {
    const g = c.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    const mid = kind === 'glow' ? 'rgba(255,214,90,.75)' : 'rgba(255,255,255,.5)';
    g.addColorStop(0, 'rgba(255,255,255,.12)'), g.addColorStop(0.35, mid), g.addColorStop(0.6, 'rgba(255,255,255,0)'), g.addColorStop(1, 'rgba(0,0,0,.28)');
    c.fillStyle = g;
    c.fillRect(-w / 2, -h / 2, w, h);
  }
}

/** ein Baustein, Ursprung = Mitte des Bausteins */
export function drawPart(c: Ctx, p: Pick<ThingPart, 'shape' | 'mat' | 'thing' | 'w' | 'h'>) {
  if (p.shape === 'thing') {
    if (!p.thing) return;
    const { w, h } = THINGS[p.thing];
    c.save();
    c.scale(p.w / w, p.h / h);
    c.lineCap = 'butt';
    DRAW[p.thing](c, w * S, h * S);
    c.restore();
    return;
  }
  const w = p.w * S, h = p.h * S, m = MAT[p.mat];
  c.save();
  outline(c, p.shape, w, h);
  c.fillStyle = m.col;
  c.fill('evenodd');
  c.save();
  c.clip('evenodd');
  look(c, p.mat, w, h);
  c.restore();
  outline(c, p.shape, w, h);
  c.strokeStyle = m.ink;
  c.lineWidth = Math.min(2.4, Math.max(1, Math.min(w, h) * 0.12));
  c.lineJoin = 'round';
  c.stroke();
  c.restore();
}

/** ganzes Objekt, Ursprung in der Mitte */
export function drawOwn(c: Ctx, d: Pick<OwnThing, 'w' | 'h' | 'light' | 'parts'>) {
  // fertige Lichtobjekte bringen ihren Schein selbst mit
  if (d.light && !d.parts.some((p) => p.thing && 'light' in THINGS[p.thing])) glow(c, (Math.min(d.w, d.h, OWN_MAX_SIZE) / 2) * S + 24);
  for (const p of d.parts) {
    c.save();
    c.translate((p.x - d.w / 2) * S, (p.y - d.h / 2) * S);
    c.rotate((p.a * Math.PI) / 180);
    drawPart(c, p);
    c.restore();
  }
}
