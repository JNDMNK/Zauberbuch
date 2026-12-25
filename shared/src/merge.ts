/**
 * Zusammenführen gleichzeitiger Änderungen (Besitzer, Mitbearbeiter und DM am selben Charakterbogen).
 * Verglichen wird immer mit dem gemeinsamen Ausgangsstand (base): Was nur eine Seite geändert hat, gilt. Haben beide
 * denselben Wert geändert, gewinnt „mine“ (wer zuletzt speichert); Listen und lange Texte behalten beide Änderungen.
 */

type Obj = Record<string, unknown>;
type Row = Obj & { rid: string };

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRows = (v: unknown): v is Row[] => Array.isArray(v) && v.every((x) => isObj(x) && typeof x.rid === 'string' && x.rid !== '');

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  // fehlend und undefined sind gleich (JSON kennt kein undefined)
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => deepEqual(a[k], b[k]));
}

/** geänderter Abschnitt eines Textes: base[from, to) wurde durch text ersetzt */
export function textChange(base: string, next: string): { from: number; to: number; text: string } {
  const max = Math.min(base.length, next.length);
  let a = 0;
  while (a < max && base[a] === next[a]) a++;
  let z = 0;
  while (z < max - a && base[base.length - 1 - z] === next[next.length - 1 - z]) z++;
  return { from: a, to: base.length - z, text: next.slice(a, next.length - z) };
}

/** Lange Texte: Änderungen an verschiedenen Stellen bleiben beide erhalten, an derselben Stelle gewinnt „mine“ */
export function mergeText(base: string, mine: string, theirs: string): string {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const m = textChange(base, mine);
  const t = textChange(base, theirs);
  if (m.from === m.to && t.from === t.to && m.from === t.from) {
    // beide haben an derselben Stelle eingefügt: beides behalten, aber nicht doppelt (erneut gesendetes Speichern)
    if (t.text.includes(m.text)) return theirs;
    if (m.text.includes(t.text)) return mine;
    const gap = t.text.endsWith('\n') || m.text.startsWith('\n') ? '' : '\n';
    return base.slice(0, m.from) + t.text + gap + m.text + base.slice(m.to);
  }
  if (m.to <= t.from) return base.slice(0, m.from) + m.text + base.slice(m.to, t.from) + t.text + base.slice(t.to);
  if (t.to <= m.from) return base.slice(0, t.from) + t.text + base.slice(t.to, m.from) + m.text + base.slice(m.to);
  return mine;
}

/** Text mit einem Eintrag je Zeile (Sprachen, Werkzeuge) */
function mergeLines(base: string, mine: string, theirs: string): string {
  const [b, m, t] = [base, mine, theirs].map((s) => s.split('\n').filter((x) => x.trim()));
  const kept = t.filter((x) => m.includes(x) || !b.includes(x));
  return [...kept, ...m.filter((x) => !b.includes(x) && !kept.includes(x))].join('\n');
}

function mergeRows(base: Row[], mine: Row[], theirs: Row[], path: string): Row[] {
  const B = new Map(base.map((r) => [r.rid, r]));
  const M = new Map(mine.map((r) => [r.rid, r]));
  const T = new Map(theirs.map((r) => [r.rid, r]));
  const sameRows = base.length === theirs.length && base.every((r, i) => r.rid === theirs[i].rid);
  if (sameRows) {
    // Reihenfolge und Zeilen hat nur „mine“ geändert; von theirs noch bearbeitete, hier gelöschte Zeilen bleiben
    const out = mine.map((r) => (T.has(r.rid) ? (merge3(B.get(r.rid), r, T.get(r.rid), path) as Row) : r));
    theirs.forEach((r, i) => {
      if (!M.has(r.rid) && !deepEqual(r, B.get(r.rid))) out.splice(Math.min(i, out.length), 0, r);
    });
    return out;
  }
  const out: Row[] = [];
  for (const t of theirs) {
    const b = B.get(t.rid);
    const m = M.get(t.rid);
    if (m) out.push(merge3(b, m, t, path) as Row);
    else if (!b || !deepEqual(b, t)) out.push(t); // neu bei theirs bzw. dort noch bearbeitet
  }
  // eigene neue Zeilen (und dort gelöschte, hier bearbeitete) hinter ihrem Vorgänger einfügen
  mine.forEach((m, i) => {
    const b = B.get(m.rid);
    if (T.has(m.rid) || (b && deepEqual(b, m))) return;
    let at = i === 0 ? 0 : out.findIndex((r) => r.rid === mine[i - 1].rid) + 1;
    if (i > 0 && at === 0) at = out.length;
    // gleichzeitig an derselben Stelle Eingefügtes der anderen steht davor
    while (at < out.length && !B.has(out[at].rid) && !M.has(out[at].rid)) at++;
    out.splice(at, 0, m);
  });
  return out;
}

const TEXT_GROUPS = new Set(['personality', 'features']);
const LINE_FIELDS = new Set(['proficiencies.languages', 'proficiencies.tools']);

export function merge3(base: unknown, mine: unknown, theirs: unknown, path = ''): unknown {
  if (deepEqual(mine, theirs) || deepEqual(theirs, base)) return mine;
  if (deepEqual(mine, base)) return theirs;
  if (typeof base === 'string' && typeof mine === 'string' && typeof theirs === 'string') {
    if (LINE_FIELDS.has(path)) return mergeLines(base, mine, theirs);
    if (TEXT_GROUPS.has(path.split('.')[0])) return mergeText(base, mine, theirs);
    return mine;
  }
  if (Array.isArray(base) && Array.isArray(mine) && Array.isArray(theirs)) {
    if (base.length + mine.length + theirs.length > 0 && isRows(base) && isRows(mine) && isRows(theirs)) return mergeRows(base, mine, theirs, path);
    if (base.length === mine.length && base.length === theirs.length) return mine.map((m, i) => merge3(base[i], m, theirs[i], `${path}.${i}`));
    return mine;
  }
  if (isObj(base) && isObj(mine) && isObj(theirs)) {
    const out: Obj = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = merge3(base[k], mine[k], theirs[k], path ? `${path}.${k}` : k);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return mine;
}
