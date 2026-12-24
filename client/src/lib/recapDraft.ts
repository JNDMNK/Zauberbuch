import type { TFunction } from 'i18next';
import type { SessionRecapDto } from '@zauberbuch/shared';

/** Sitzungsbericht als Markdown-Entwurf: Erzählteil aus Kämpfen, Beute und Quests, darunter die Fakten */

export const RECAP_SECTIONS = ['session', 'participants', 'encounters', 'quests', 'loot', 'dice'] as const;
export type RecapSection = (typeof RECAP_SECTIONS)[number];
export type RecapSource = { title: string; startsAt: string } | { day: string };
/** Beiträge fassen 10.000 Zeichen; der Rest bleibt für eigene Ergänzungen */
const MAX_STORY = 5000;

const listOf = (names: string[], lang: string) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(names);

/** „Ork 1, Ork 2, Warg“ → „2× Ork, Warg“ */
function grouped(names: string[]): string[] {
  const counts = new Map<string, number>();
  for (const n of names) {
    const base = n.replace(/\s+#?\d+$/, '') || n;
    counts.set(base, (counts.get(base) ?? 0) + 1);
  }
  return [...counts].map(([n, c]) => (c > 1 ? `${c}× ${n}` : n));
}

export const recapLootText = (l: SessionRecapDto['loot'][number], t: TFunction) =>
  l.kind === 'coins'
    ? Object.entries(l.coins ?? {})
        .map(([k, v]) => `${v} ${t(`party.coinShort.${k}`)}`)
        .join(', ') + (l.text ? ` (${l.text})` : '')
    : l.text;

/** Erzähltext in ganzen Sätzen; leer, wenn an dem Abend nichts erfasst wurde */
export function recapStory(recap: SessionRecapDto, t: TFunction, lang: string, sections: Set<RecapSection>): string {
  const out: string[] = [];
  if (sections.has('encounters'))
    for (const e of recap.encounters) {
      const s = [e.defeated.length ? t('recap.story.won', { name: e.name, count: e.rounds, foes: listOf(grouped(e.defeated), lang) }) : t('recap.story.fight', { name: e.name, count: e.rounds })];
      const down = e.down.filter((n) => !e.died.includes(n));
      if (down.length) s.push(t('recap.story.down', { count: down.length, names: listOf(down, lang) }));
      if (e.died.length) s.push(t('recap.story.died', { count: e.died.length, names: listOf(e.died, lang) }));
      for (const n of e.notes) s.push(/[.!?…]$/.test(n) ? n : `${n}.`);
      out.push(s.join(' '));
    }
  if (sections.has('loot') && recap.loot.length) {
    const coins: Record<string, number> = {};
    for (const l of recap.loot) for (const [k, v] of Object.entries(l.coins ?? {})) coins[k] = (coins[k] ?? 0) + v;
    const parts = [...(Object.keys(coins).length ? [recapLootText({ kind: 'coins', coins, text: '', by: null }, t)] : []), ...recap.loot.filter((l) => l.kind === 'item').map((l) => l.text)];
    out.push(t('recap.story.loot', { list: listOf(parts, lang) }));
  }
  if (sections.has('quests') && recap.quests.length) out.push(t('recap.story.quests', { count: recap.quests.length, list: listOf(recap.quests.map((q) => t('recap.quote', { text: q.title })), lang) }));
  let text = '';
  for (const p of out) {
    if (text.length + p.length > MAX_STORY) break;
    text += (text ? '\n\n' : '') + p;
  }
  return text;
}

export function recapDraft(recap: SessionRecapDto, source: RecapSource, t: TFunction, lang: string, sections: Set<RecapSection> = new Set(RECAP_SECTIONS)): { title: string; body: string } {
  const L: string[] = [`## ${t('recap.md.story')}`, '', recapStory(recap, t, lang, sections) || t('recap.md.storyPlaceholder'), ''];
  const day = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } as const;
  const date = new Date('day' in source ? `${source.day}T12:00:00` : source.startsAt);
  if (sections.has('session')) {
    const label = 'day' in source ? date.toLocaleDateString(lang, day) : date.toLocaleString(lang, { ...day, hour: '2-digit', minute: '2-digit' });
    L.push(`## ${t('recap.md.session')}`, '', 'day' in source || !source.title ? label : `**${source.title}** – ${label}`, '');
  }
  if (sections.has('participants') && recap.participants.length) L.push(`## ${t('recap.md.participants')}`, '', recap.participants.join(', '), '');
  if (sections.has('encounters') && recap.encounters.length) {
    L.push(`## ${t('recap.md.encounters')}`, '');
    for (const e of recap.encounters) {
      const parts = [t('recap.rounds', { count: e.rounds })];
      if (e.defeated.length) parts.push(`${t('recap.defeated')}: ${e.defeated.join(', ')}`);
      if (e.xp.length) parts.push(`${t('recap.xp')}: ${e.xp.map((x) => `${x.name} ${x.xp.toLocaleString(lang)}`).join(', ')}`);
      L.push(`- [${e.name}](/combat/${e.id}) – ${parts.join(' · ')}`);
    }
    L.push('');
  }
  if (sections.has('quests') && recap.quests.length) L.push(`## ${t('recap.md.quests')}`, '', ...recap.quests.map((q) => `- ${q.title}${q.reward ? ` – ${t('recap.reward')}: ${q.reward.replace(/\s+/g, ' ')}` : ''}`), '');
  if (sections.has('loot') && recap.loot.length) L.push(`## ${t('recap.md.loot')}`, '', ...recap.loot.map((l) => `- ${recapLootText(l, t)}${l.by ? ` – ${l.by}` : ''}`), '');
  if (sections.has('dice') && recap.dice.total) L.push(`## ${t('recap.md.dice')}`, '', t('recap.diceLine', { total: recap.dice.total, crits: recap.dice.crits, fumbles: recap.dice.fumbles }), '');
  return { title: t('recap.md.title', { date: date.toLocaleDateString(lang) }), body: L.join('\n').trim() + '\n' };
}
