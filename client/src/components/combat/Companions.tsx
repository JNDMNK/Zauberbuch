import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dices, PawPrint, Plus, X } from 'lucide-react';
import { emptyCharacterSheet, formatModifier, type BeastAttack, type CombatantDto } from '@zauberbuch/shared';
import { AttackRollDialog } from '../sheet/AttackRoll';
import { SheetContext, type SheetCtx } from '../sheet/SheetContext';

/** Angriffe eines Begleiters direkt aus dem Kampf würfeln (Besitzer und DM) */
export function CompanionAttacks({ c, storyId, onDone }: { c: CombatantDto; storyId: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [attack, setAttack] = useState<BeastAttack | null>(null);
  const master = c.companion?.master ?? '';
  // kommt der Zugwechsel erst an, während gewürfelt wird, zählt der neue Stand
  const latest = useRef(onDone);
  latest.current = onDone;
  // der Würfeldialog braucht vom Bogen nur den Namen, unter dem der Wurf im Verlauf steht
  const ctx = useMemo<SheetCtx>(() => {
    const sheet = emptyCharacterSheet();
    sheet.identity.name = master;
    return {
      sheet,
      set: () => undefined,
      readOnly: true,
      lifestyles: [],
      languages: [],
      tools: [],
      gods: [],
      items: { data: null, reload: () => undefined },
      catalog: [],
      storyId,
      characterId: null,
      sources: null,
      milestone: { active: false, level: null, isStoryDm: false, grant: async () => undefined, inspire: async () => undefined },
    };
  }, [master, storyId]);
  const attacks = c.companion?.attacks ?? [];
  if (!attacks.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="companion-attacks">
      {attacks.map((a, i) => (
        <button key={i} type="button" className="btn-secondary !px-2 !py-1 text-sm" onClick={() => setAttack(a)} title={t('attackRoll.button', { name: a.name })}>
          <Dices className="h-4 w-4" />
          {a.name || t('sheet.attack.name')}
          <span className="font-normal opacity-80">
            {formatModifier(a.bonus)}
            {a.damage ? ` · ${a.damage}` : ''}
          </span>
        </button>
      ))}
      {attack && (
        <SheetContext.Provider value={ctx}>
          <AttackRollDialog name={`${c.name}: ${attack.name || t('sheet.attack.name')}`} bonus={attack.bonus} damage={attack.damage} mod={0} damageType={attack.damageType} onClose={() => setAttack(null)} onDone={() => latest.current()} />
        </SheetContext.Provider>
      )}
    </div>
  );
}

/** Auf der Karte des Charakters: seine Begleiter in den Kampf holen oder wegschicken */
export function CompanionChips({ list, onToggle }: { list: NonNullable<CombatantDto['companions']>; onToggle: (rid: string, joined: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs" data-testid="companion-chips">
      <span className="sheet-label inline-flex items-center gap-1">
        <PawPrint className="h-3.5 w-3.5" />
        {t('companions.combat.label')}
      </span>
      {list.map((x) => {
        const label = t(x.joined ? 'companions.combat.dismiss' : 'companions.combat.call', { name: x.name });
        return (
          <button
            key={x.rid}
            type="button"
            aria-pressed={x.joined}
            aria-label={label}
            title={label}
            onClick={() => onToggle(x.rid, !x.joined)}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-semibold transition ${x.joined ? 'border-sky-600 bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' : 'border-parchment-400 text-parchment-700 hover:bg-parchment-200 dark:border-night-700 dark:text-parchment-400 dark:hover:bg-night-700'}`}
          >
            {x.name}
            {x.joined ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
          </button>
        );
      })}
    </div>
  );
}
