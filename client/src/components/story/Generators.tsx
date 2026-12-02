import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Coins, Copy, Dices, MessageSquareQuote, Plus, Shuffle, Sparkles, UserRound, Wine } from 'lucide-react';
import { GENERATOR_PEOPLES, LOOT_TIERS, generateLoot, generateNpc, generateRumor, generateTavern, type GeneratedLoot, type GeneratedNpc, type GeneratedRumor, type GeneratedTavern, type GeneratorPeople, type LootTier } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';

type Kind = 'npc' | 'tavern' | 'rumor' | 'loot';

/** DM: Zufallsgeneratoren (NPC, Taverne, Gerüchte, Beute) mit Übernehmen ins NPC-Verzeichnis, Kampagnenbuch oder die Gruppenkasse */
export function GeneratorsButton({ storyId }: { storyId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary !py-1" onClick={() => setOpen(true)} title={t('gen.hint')}>
        <Sparkles className="h-4 w-4" />
        {t('gen.button')}
      </button>
      {open && <GeneratorsDialog storyId={storyId} onClose={() => setOpen(false)} />}
    </>
  );
}

function GeneratorsDialog({ storyId, onClose }: { storyId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [kind, setKind] = useState<Kind>('npc');
  const [people, setPeople] = useState<GeneratorPeople | ''>('');
  const [tier, setTier] = useState<LootTier>('1-4');
  const [npc, setNpc] = useState<GeneratedNpc>(() => generateNpc());
  const [tavern, setTavern] = useState<GeneratedTavern>(() => generateTavern());
  const [rumors, setRumors] = useState<GeneratedRumor[]>(() => [generateRumor(), generateRumor(), generateRumor()]);
  const [catalog, setCatalog] = useState<{ id: string; name: string; weight: number }[]>([]);
  const [loot, setLoot] = useState<GeneratedLoot>(() => generateLoot('1-4'));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.catalog(storyId).then((r) => setCatalog(r.items.map((i) => ({ id: i.id, name: i.name, weight: i.weight }))), () => undefined);
  }, [storyId]);
  const again = () => {
    if (kind === 'npc') setNpc(generateNpc(people || undefined));
    if (kind === 'tavern') setTavern(generateTavern());
    if (kind === 'rumor') setRumors([generateRumor(), generateRumor(), generateRumor()]);
    if (kind === 'loot') setLoot(generateLoot(tier, catalog));
  };
  const coinText = (c: GeneratedLoot['coins']) => (['pp', 'gp', 'ep', 'sp', 'cp'] as const).filter((k) => c[k]).map((k) => `${c[k]} ${t(`party.coinShort.${k}`)}`).join(', ') || '–';
  const texts: Record<Kind, () => { title: string; body: string }> = {
    npc: () => ({ title: npc.name, body: `**${t(`gen.peoples.${npc.people}`)}** · ${npc.job}\n\n- ${t('gen.quirk')}: ${npc.quirk}\n- ${t('gen.motive')}: ${npc.motive}\n- ${t('gen.voice')}: ${npc.voice}` }),
    tavern: () => ({ title: tavern.name, body: `- ${t('gen.host')}: ${tavern.host}\n- ${t('gen.special')}: ${tavern.special}\n- ${t('gen.drink')}: ${tavern.drink}\n- ${t('gen.mood')}: ${tavern.mood}\n- ${t('gen.guests')}: ${tavern.guests.join('; ')}` }),
    rumor: () => ({ title: t('gen.rumorTitle'), body: rumors.map((r) => `- ${r.text} *(${r.truth})*`).join('\n') }),
    loot: () => ({ title: t('gen.lootTitle', { tier }), body: [`- ${t('gen.coins')}: ${coinText(loot.coins)}`, ...loot.gems.map((g) => `- ${g.name} (${g.value} GM)`), ...(loot.trinket ? [`- ${loot.trinket}`] : []), ...loot.items.map((i) => `- ${i.name}`)].join('\n') }),
  };
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const chip = (active: boolean) => `flex items-center gap-1 rounded-full border px-3 py-1 text-sm ${active ? 'border-parchment-800 bg-parchment-800 text-parchment-50 dark:border-parchment-300 dark:bg-parchment-300 dark:text-ink' : 'border-parchment-500/60 hover:bg-parchment-200 dark:border-night-700 dark:hover:bg-night-700'}`;
  const icons = { npc: UserRound, tavern: Wine, rumor: MessageSquareQuote, loot: Coins };
  const row = (label: string, value: string) => (
    <p>
      <span className="sheet-label">{label}: </span>
      {value}
    </p>
  );
  return (
    <Modal open onClose={onClose} title={t('gen.title')} size="max-w-xl">
      <div className="space-y-3" data-testid="generators">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {(['npc', 'tavern', 'rumor', 'loot'] as const).map((k) => {
            const Icon = icons[k];
            return (
              <button key={k} type="button" role="tab" aria-selected={kind === k} className={chip(kind === k)} onClick={() => setKind(k)}>
                <Icon className="h-4 w-4" />
                {t(`gen.kinds.${k}`)}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {kind === 'npc' && (
            <select className="input !w-auto !py-1" value={people} onChange={(e) => setPeople(e.target.value as GeneratorPeople | '')} aria-label={t('gen.people')}>
              <option value="">{t('gen.anyPeople')}</option>
              {GENERATOR_PEOPLES.map((p) => (
                <option key={p} value={p}>
                  {t(`gen.peoples.${p}`)}
                </option>
              ))}
            </select>
          )}
          {kind === 'loot' && (
            <select className="input !w-auto !py-1" value={tier} onChange={(e) => setTier(e.target.value as LootTier)} aria-label={t('gen.tier')}>
              {LOOT_TIERS.map((x) => (
                <option key={x} value={x}>
                  {t('gen.tierLabel', { tier: x })}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="btn-primary ml-auto !py-1" onClick={again}>
            <Shuffle className="h-4 w-4" />
            {t('gen.again')}
          </button>
        </div>
        <div className="parchment space-y-1.5 p-4 text-sm" data-testid="generated">
          {kind === 'npc' && (
            <>
              <p className="font-display text-xl font-bold">{npc.name}</p>
              <p className="italic">
                {t(`gen.peoples.${npc.people}`)} · {npc.job}
              </p>
              {row(t('gen.quirk'), npc.quirk)}
              {row(t('gen.motive'), npc.motive)}
              {row(t('gen.voice'), npc.voice)}
            </>
          )}
          {kind === 'tavern' && (
            <>
              <p className="font-display text-xl font-bold">{tavern.name}</p>
              {row(t('gen.host'), tavern.host)}
              {row(t('gen.special'), tavern.special)}
              {row(t('gen.drink'), tavern.drink)}
              {row(t('gen.mood'), tavern.mood)}
              {row(t('gen.guests'), tavern.guests.join('; '))}
            </>
          )}
          {kind === 'rumor' && (
            <ul className="list-disc space-y-1 pl-5">
              {rumors.map((r, i) => (
                <li key={i}>
                  {r.text} <span className="text-xs italic text-parchment-700 dark:text-parchment-400">({r.truth})</span>
                </li>
              ))}
            </ul>
          )}
          {kind === 'loot' && (
            <>
              {row(t('gen.coins'), coinText(loot.coins))}
              {loot.gems.length > 0 && row(t('gen.gems'), loot.gems.map((g) => `${g.name} (${g.value} GM)`).join(', '))}
              {loot.trinket && row(t('gen.trinket'), loot.trinket)}
              {loot.items.length > 0 && row(t('gen.items'), loot.items.map((i) => i.name).join(', '))}
              <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('gen.lootHint')}</p>
            </>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-ghost !py-1" onClick={() => void navigator.clipboard?.writeText(`${texts[kind]().title}\n\n${texts[kind]().body}`).then(() => toast.success(t('gen.copied')))}>
            <Copy className="h-4 w-4" />
            {t('gen.copy')}
          </button>
          {kind === 'npc' && (
            <button type="button" className="btn-secondary !py-1" disabled={busy} onClick={() => void run(() => api.createNpc(storyId, { name: npc.name, role: npc.job, description: texts.npc().body }), t('gen.savedNpc'))}>
              <Plus className="h-4 w-4" />
              {t('gen.toNpc')}
            </button>
          )}
          {kind !== 'npc' && kind !== 'loot' && (
            <button type="button" className="btn-secondary !py-1" disabled={busy} onClick={() => void run(() => api.createDmNote(storyId, { ...texts[kind](), kind: kind === 'tavern' ? 'place' : 'clue' }), t('gen.savedNote'))}>
              <Plus className="h-4 w-4" />
              {t('gen.toNote')}
            </button>
          )}
          {kind === 'loot' && (
            <button
              type="button"
              className="btn-secondary !py-1"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (Object.values(loot.coins).some((v) => v > 0)) await api.partyCoins(storyId, { delta: loot.coins, note: t('gen.lootNote') });
                  for (const g of loot.gems) await api.partyAddItem(storyId, { name: `${g.name} (${g.value} GM)`, qty: 1, weight: 0 });
                  if (loot.trinket) await api.partyAddItem(storyId, { name: loot.trinket, qty: 1, weight: 0 });
                  for (const i of loot.items) await api.partyAddItem(storyId, { name: i.name, qty: 1, weight: i.weight, ref: i.ref });
                }, t('gen.savedLoot'))
              }
            >
              <Dices className="h-4 w-4" />
              {t('gen.toParty')}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
