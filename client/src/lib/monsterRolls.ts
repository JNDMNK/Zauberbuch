import type { TFunction } from 'i18next';
import { api } from './api';

/**
 * Würfelbare Angaben in Werteblöcken: Angriffsbonus („+4 zum Treffen“, „+4 auf Treffer“, „+4 to hit“, 2024 „Nahkampfangriffswurf: +4“) und Schaden in Klammern
 * („5 (1W6 + 2)“). Werden im Markdown zu Verweisen `#roll:atk:4` bzw. `#roll:dmg:1d6+2`.
 */
const ATTACK_RE = /([+−-]\s?\d{1,2})(\s+(?:zum\s+Treffen|auf\s+Treffer|to\s+hit))/gi;
const ATTACK_2024_RE = /((?:angriffswurf|attack\s+roll):\s*)([+−-]\s?\d{1,2})(?!\d|\s+(?:zum|auf|to)\s)/gi;
const DAMAGE_RE = /\((\d{1,2})\s*[WwDd]\s*(\d{1,3})(?:\s*([+−-])\s*(\d{1,3}))?\)/g;

export function markRolls(text: string): string {
  return text
    .replace(ATTACK_2024_RE, (_m, before: string, bonus: string) => `${before}[${bonus}](#roll:atk:${bonus.replace(/\s/g, '').replace('−', '-')})`)
    .replace(ATTACK_RE, (_m, bonus: string, rest: string) => `[${bonus}${rest}](#roll:atk:${bonus.replace(/\s/g, '').replace('−', '-')})`)
    .replace(DAMAGE_RE, (m, n: string, d: string, sign?: string, mod?: string) => `[${m}](#roll:dmg:${n}d${d}${sign ? (sign === '+' ? '+' : '-') + mod : ''})`);
}

/** Text in Stücke mit würfelbaren Angaben zerlegen (für Klartext ohne Markdown) */
export function splitRolls(text: string): (string | { label: string; href: string })[] {
  const marked = markRolls(text);
  const out: (string | { label: string; href: string })[] = [];
  const re = /\[([^\]]+)\]\((#roll:[^)]+)\)/g;
  let last = 0;
  for (const m of marked.matchAll(re)) {
    if (m.index! > last) out.push(marked.slice(last, m.index));
    out.push({ label: m[1], href: m[2] });
    last = m.index! + m[0].length;
  }
  if (last < marked.length) out.push(marked.slice(last));
  return out;
}

export type RollMode = 'normal' | 'advantage' | 'disadvantage';

/** #roll:… → Würfel; crit verdoppelt die Schadenswürfel */
export function parseRollHref(href: string, crit = false): { pool: Record<string, number>; modifier: number; kind: 'atk' | 'dmg' } | null {
  const atk = /^#roll:atk:([+-]?\d{1,2})$/.exec(href);
  if (atk) return { pool: { '20': 1 }, modifier: Number(atk[1]), kind: 'atk' };
  const dmg = /^#roll:dmg:(\d{1,2})d(\d{1,3})([+-]\d{1,3})?$/.exec(href);
  if (!dmg) return null;
  const sides = Number(dmg[2]);
  if (![4, 6, 8, 10, 12, 20, 100].includes(sides)) return null;
  return { pool: { [String(sides)]: Math.min(20, Number(dmg[1]) * (crit ? 2 : 1)) }, modifier: Number(dmg[3] ?? 0), kind: 'dmg' };
}

/** Fairer Würfel im Browser (ohne Geschichte) */
function die(sides: number) {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / sides) * sides;
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return (buf[0] % sides) + 1;
}

export interface RollResult {
  total: number;
  expression: string;
  dice: { sides: number; value: number; dropped?: number }[];
}

/** Würfeln: mit Geschichte auf dem Server (Würfelverlauf, verdeckt oder offen), sonst im Browser */
export async function rollMonster(storyId: string | null, roll: NonNullable<ReturnType<typeof parseRollHref>>, mode: RollMode, label: string, monster: string, visibility: 'dm' | 'public', own?: number): Promise<RollResult> {
  if (storyId) {
    const r = (await api.serverRoll(storyId, { pool: roll.pool as Record<'20', number>, modifier: roll.modifier, mode: roll.kind === 'atk' ? mode : 'normal', label, characterName: monster, visibility, ...(own !== undefined && { own }) })).roll;
    return { total: r.total, expression: r.expression, dice: r.dice };
  }
  const dice: RollResult['dice'] = [];
  for (const [s, n] of Object.entries(roll.pool))
    for (let k = 0; k < n; k++) {
      const sides = Number(s);
      if (sides === 20 && roll.kind === 'atk' && mode !== 'normal') {
        const a = die(20);
        const b = die(20);
        const keep = mode === 'advantage' ? Math.max(a, b) : Math.min(a, b);
        dice.push({ sides, value: keep, dropped: keep === a ? b : a });
      } else dice.push({ sides, value: die(sides) });
    }
  const expression = Object.entries(roll.pool).map(([s, n]) => `${n}W${s}`).join(' + ') + (roll.modifier ? ` ${roll.modifier > 0 ? '+' : '−'} ${Math.abs(roll.modifier)}` : '');
  if (own !== undefined) return { total: own, expression, dice: [] };
  return { total: dice.reduce((n, d) => n + d.value, 0) + roll.modifier, expression, dice };
}

/** Kurzer Text für die Meldung, z. B. „Ork – Krummsäbel: 17 (1W20 + 4: 13)“ */
export function rollToast(t: TFunction, monster: string, label: string, r: RollResult) {
  const nat = r.dice.find((d) => d.sides === 20)?.value;
  const extra = r.dice.length === 1 && r.dice[0].sides === 20 ? (nat === 20 ? ` – ${t('monsterRoll.crit')}` : nat === 1 ? ` – ${t('monsterRoll.fumble')}` : '') : '';
  return `${monster}${label ? ` – ${label}` : ''}: ${r.total} (${r.expression}: ${r.dice.map((d) => (d.dropped !== undefined ? `${d.value}/${d.dropped}` : d.value)).join(', ')})${extra}`;
}
