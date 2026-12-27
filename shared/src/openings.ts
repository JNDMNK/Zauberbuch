import { MAX_OPENING, holeWidth, keepSpans, lineLength, onLine, openingAt, openingKeys, openings, parseEdge, sameSeg, setEdges, withSpans, type LeverTarget, type MapPlan, type Opening, type OpeningKind, type PlanLine, type WallStyle } from './mapPlan';

/**
 * Türen, Tore und Fenster in Mauern setzen, breiter oder schmaler machen. Eine breite Öffnung ist ein einziges Element:
 * Sie geht als Ganzes auf und zu und hat ein Schloss und eine Verbindung zu einem Hebel.
 */
type XY = { x: number; y: number };
/** Stelle in einer geraden (key) oder schrägen Mauer (line, at) */
export interface WallSpot {
  key?: string;
  line?: PlanLine;
  at: number;
}

/** wo die Öffnung in einer geraden Mauer hinkommt; hit = vorhandene Öffnung an der Stelle, met = Nachbarn, die in ihr aufgehen */
function fitEdge(p: MapPlan, key: string, q: XY, width: number): Opening & { hit: Opening | null; met: Opening[] } {
  const e = parseEdge(key), h = e.dir === 'h', max = h ? p.cols : p.rows;
  const keyAt = (n: number) => (h ? `h${n},${e.j}` : `v${e.i},${n}`);
  const posOf = (k: string) => (h ? parseEdge(k).i : parseEdge(k).j);
  const hit = openingAt(p, key), base = p.edges[key];
  // an Ecken und Abzweigungen ist Schluss
  const joint = (n: number) => {
    const [x, y] = h ? [n, e.j] : [e.i, n];
    return !!(h ? p.edges[`v${x},${y - 1}`] || p.edges[`v${x},${y}`] : p.edges[`h${x - 1},${y}`] || p.edges[`h${x},${y}`]) || p.lines.some((l) => (l.x1 === x && l.y1 === y) || (l.x2 === x && l.y2 === y));
  };
  const from = hit ? posOf(hit.key) : posOf(key), size = hit?.n ?? 1;
  const grow = (n: number, step: 1 | -1) => {
    // direkt anschließende Öffnungen derselben Art gehen mit auf, alles andere begrenzt
    let near = !!hit;
    for (;;) {
      const next = step > 0 ? n : n - 1, kind = p.edges[keyAt(next)];
      if (next < 0 || next >= max || joint(n)) return n;
      near &&= kind === base;
      if (!near && kind !== (hit ? 'wall' : base)) return n;
      n += step;
    }
  };
  const lo = grow(from, -1), hi = grow(from + size, 1), n = Math.min(width, hi - lo);
  const centre = hit ? from + size / 2 : h ? q.x : q.y;
  const near = openings(p).filter((o) => o.key !== hit?.key && parseEdge(o.key).dir === e.dir && (h ? parseEdge(o.key).j === e.j : parseEdge(o.key).i === e.i));
  let best: { s: number; met: Opening[]; rank: number[] } | null = null;
  // von hinten, damit bei Gleichstand die erste Kante (und damit die Kennung) bleibt
  for (let s = hi - n; s >= lo; s--) {
    if (hit ? (n >= size ? s > from || s + n < from + size : s < from || s + n > from + size) : s > from || s + n <= from) continue;
    const met = near.filter((o) => posOf(o.key) < s + n && posOf(o.key) + o.n > s);
    const inside = met.reduce((sum, o) => sum + Math.min(s + n, posOf(o.key) + o.n) - Math.max(s, posOf(o.key)), 0);
    const rank = [met.reduce((sum, o) => sum + o.n, 0) - inside, -inside, Math.abs(s + n / 2 - centre)];
    const d = best && rank.map((r, k) => r - best!.rank[k]).find((x) => Math.abs(x) > 1e-9);
    if (!best || (d ?? 0) < 0) best = { s, met, rank };
  }
  return { key: keyAt(best!.s), n, kind: hit?.kind ?? 'door', hit, met: best!.met };
}

/** dasselbe in einer schrägen Mauer; zwischen anderen Öffnungen wird sie notfalls schmaler */
function fitHole(l: PlanLine, at: number, width: number) {
  const hit = l.holes.find((h) => Math.abs(h.at - at) < holeWidth(h) / 2) ?? null, centre = hit?.at ?? at;
  let lo = 0.2, hi = lineLength(l) - 0.2;
  for (const h of l.holes) {
    if (h === hit) continue;
    if (h.at < centre) lo = Math.max(lo, h.at + holeWidth(h) / 2);
    else hi = Math.min(hi, h.at - holeWidth(h) / 2);
  }
  const w = Math.max(1, Math.min(width, Math.floor(hi - lo + 1e-6)));
  const mid = hi - lo < 1 - 1e-6 ? centre : Math.max(lo + w / 2, Math.min(hi - w / 2, centre));
  return { hit, w, at: Math.round(mid * 100) / 100 };
}

/** Anfang und Ende der Öffnung, die ein Tipp an dieser Stelle setzen würde */
export function openingPreview(p: MapPlan, spot: WallSpot, q: XY, width: number): [XY, XY] | null {
  if (spot.line) {
    const f = fitHole(spot.line, spot.at, width);
    return [onLine(spot.line, f.at - f.w / 2), onLine(spot.line, f.at + f.w / 2)];
  }
  if (!spot.key) return null;
  const f = fitEdge(p, spot.key, q, width), e = parseEdge(f.key);
  return [{ x: e.i, y: e.j }, e.dir === 'h' ? { x: e.i + f.n, y: e.j } : { x: e.i, y: e.j + f.n }];
}

/** Schlösser und Hebel folgen einer Tür, deren Kennung sich geändert hat */
function carry(p: MapPlan, from: string[], to: string): MapPlan {
  const old = new Set(from);
  if (![...old].some((id) => id !== to)) return p;
  const swap = (ids: string[]) => [...new Set(ids.map((id) => (old.has(id) ? to : id)))];
  return { ...p, ...(p.locked && { locked: swap(p.locked) }), ...(p.locks && { locks: Object.fromEntries(Object.entries(p.locks).reverse().map(([id, v]) => [old.has(id) ? to : id, v])) }), things: p.things.map((t) => (t.lever ? { ...t, lever: { ...t.lever, targets: swap(t.lever.targets) } } : t)) };
}

/**
 * Tür, Tor oder Fenster an dieser Stelle setzen; style = Mauerart, falls dort noch keine Mauer steht. Vorhandene Öffnungen bekommen die
 * gewählte Art und Breite; ist beides schon so, wird wieder Mauer daraus.
 */
export function placeOpening(p: MapPlan, spot: WallSpot, q: XY, kind: OpeningKind, width = 1, style?: WallStyle): MapPlan {
  if (spot.line) return toggleHole(p, spot.line, spot.at, kind, width);
  if (!spot.key) return p;
  const { hit, met, key, n } = fitEdge(p, spot.key, q, width);
  if (hit && hit.kind === kind && hit.key === key && hit.n === n) return setEdges(p, openingKeys(hit), 'wall');
  const keys = openingKeys({ key, n }), old = [...(hit ? [hit] : []), ...met];
  let out = setEdges(p, old.flatMap(openingKeys), 'wall');
  out = setEdges(out, keys, kind, p.edges[spot.key] ? undefined : style);
  out = keepSpans(p, out, new Set(keys));
  if (n > 1) out = withSpans(out, { ...out.spans, [key]: n });
  return carry(out, old.map((o) => `plan-${o.key}`), `plan-${key}`);
}

/** Tür oder Fenster in eine schräge Mauer setzen; dieselbe Art und Breite noch einmal entfernt sie */
export function toggleHole(p: MapPlan, l: PlanLine, at: number, kind: OpeningKind, width = 1): MapPlan {
  const f = fitHole(l, at, width);
  const put = (holes: PlanLine['holes']) => ({ ...p, lines: p.lines.map((x) => (sameSeg(x, l) ? { ...x, holes } : x)) });
  if (f.hit && f.hit.kind === kind && holeWidth(f.hit) === f.w && f.hit.at === f.at) return put(l.holes.filter((h) => h !== f.hit));
  const rest = l.holes.filter((h) => h !== f.hit && Math.abs(h.at - f.at) >= (holeWidth(h) + f.w) / 2 - 1e-6);
  const next = put([...rest, { at: f.at, kind, ...(f.w > 1 && { w: f.w }) }].sort((a, b) => a.at - b.at));
  const id = (x: number) => `plan-l${l.x1}.${l.y1}.${l.x2}.${l.y2}-h${Math.round(x * 100)}`;
  return f.hit ? carry(next, [id(f.hit.at)], id(f.at)) : next;
}

/** Öffnung an dieser Kante ganz entfernen, sonst nur das Mauerstück */
export function eraseEdge(p: MapPlan, key: string): MapPlan {
  const o = openingAt(p, key);
  return setEdges(p, o ? openingKeys(o) : [key], null);
}

/** Abstand zu einer Tür (auf ganzer Breite) oder einem Licht, in Feldern */
export function targetDistance(t: LeverTarget, q: XY): number {
  const { x: hx, y: hy } = t.half ?? { x: 0, y: 0 }, len = hx * hx + hy * hy;
  const k = len ? Math.max(-1, Math.min(1, ((q.x - t.x) * hx + (q.y - t.y) * hy) / len)) : 0;
  return Math.hypot(t.x + k * hx - q.x, t.y + k * hy - q.y);
}
export const OPENING_WIDTHS = Array.from({ length: MAX_OPENING }, (_, n) => n + 1);
