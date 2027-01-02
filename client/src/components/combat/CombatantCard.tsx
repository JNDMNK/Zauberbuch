import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronUp, Star, BookOpen, Eye, EyeOff, Handshake, Heart, Minus, Pencil, Plus, ScrollText, Shield, Skull, Swords, Tags, Trash2, UserRound, X , Brain, PawPrint, VenetianMask } from 'lucide-react';
import { Face } from '../Face';
import { DamageInput, checkDamage, type DamageState } from '../DamageInput';
import { DamageValue } from '../DamageValue';
import { CONDITIONS, MAX_ABILITIES, crToXp, type LimitedAbility, type CombatantDto, type CombatantUpdate, type Condition, type ConditionEntry, type HealthStatus } from '@zauberbuch/shared';
import { useWikiLinks } from '../wiki/WikiLinks';
import { CompanionAttacks, CompanionChips } from './Companions';
import { splitRolls } from '../../lib/monsterRolls';
import { RollOrEnter } from '../rolls/OwnRoll';

export const BAR_CLS: Record<HealthStatus, string> = {
  unharmed: 'bg-emerald-600',
  injured: 'bg-amber-500',
  bloodied: 'bg-orange-600',
  down: 'bg-red-700',
};
const STATUS_CLS: Record<HealthStatus, string> = {
  unharmed: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  injured: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  bloodied: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200',
  down: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
};

interface Props {
  c: CombatantDto;
  active: boolean;
  manage: boolean;
  onUpdate: (data: CombatantUpdate) => Promise<void>;
  onHp: (delta: number) => Promise<void>;
  onRemove: () => void;
  /** Monster aus der DM-Datenbank: Werteblock öffnen (nur DM) */
  onOpenCard?: () => void;
  /** Würfel-Verweise (Angriff/Schaden) würfeln – nur DM */
  onRoll?: (href: string, label: string, e: React.MouseEvent) => void;
  /** Zug-Tracker: Aktion/Bonus/Reaktion abhaken */
  onTrack?: (input: { action?: boolean; bonus?: boolean; reaction?: boolean }) => void;
  /** Zug vorplanen bzw. vorgeplanten Zug zeigen */
  planBox?: ReactNode;
  /** DM: Inspiration geben/entziehen (Spielercharaktere) */
  onInspire?: (value: boolean) => void;
  /** Todesrettungswurf würfeln bzw. Stand setzen (DM) */
  onDeathSave?: (input: { action: 'roll'; own?: number } | { action: 'set'; successes: number; failures: number }) => void;
  /** Ziel der Tastenkürzel (Pfeiltasten) */
  targeted?: boolean;
  /** Zähler: bei Änderung Zustandsauswahl öffnen (Taste Z) */
  openConditions?: number;
  /** Begleiter holen oder wegschicken (eigener Charakter bzw. DM) */
  onCompanion?: (rid: string, joined: boolean) => void;
  /** Geschichte des Kampfs (Würfe der Begleiter) */
  storyId: string;
  /** aufgeklappte Zeile der Reihenfolge wieder zuklappen */
  onCollapse?: () => void;
}

export function CombatantCard({ c, active, manage, onUpdate, onHp, onRemove, onOpenCard, onRoll, onInspire, targeted, openConditions, onDeathSave, onTrack, planBox, onCollapse, onCompanion, storyId }: Props) {
  const { t } = useTranslation();
  const location = useLocation();
  const [editing, setEditing] = useState(false);
  const [condOpen, setCondOpen] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (openConditions) setCondOpen(true);
  }, [openConditions]);
  useEffect(() => {
    if (targeted) cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [targeted]);
  // Monster und verbündete NPCs pflegt der DM selbst; Spielercharaktere kommen aus dem Bogen
  const isMonster = c.kind !== 'character';
  const isAlly = c.kind === 'ally';
  // Begleiter: Werte aus dem Bogen, hier ändert man nur TP, Initiative und Zustände
  const pet = c.companion ?? null;
  const editable = isMonster && !pet;
  const down = c.status === 'down';
  // Gegner gelten bei 0 LP als besiegt, Spieler und Verbündete als bewusstlos
  const statusLabel = down && !(isMonster && !isAlly) ? t('combat.status.unconscious') : t(`combat.status.${c.status}`);

  return (
    <article
      ref={cardRef}
      className={`parchment relative flex scroll-mb-32 scroll-mt-32 flex-col gap-3 p-4 transition md:scroll-mb-4 ${targeted ? 'outline-dashed outline-4 outline-offset-4 outline-amber-500' : ''} ${isAlly ? 'border-l-4 !border-l-sky-600 dark:!border-l-sky-400' : !isMonster ? 'border-l-4 !border-l-emerald-600 dark:!border-l-emerald-400' : ''} ${active ? 'ring-4 ring-red-700/70 dark:ring-red-500/70' : ''} ${down ? 'opacity-70' : ''}`}
      aria-current={active ? 'step' : undefined}
      aria-label={c.name}
    >
      {targeted && <span className="absolute -top-3 right-4 rounded-full bg-amber-500 px-2.5 py-0.5 font-display text-xs font-bold uppercase tracking-wider text-neutral-900 shadow">{t('hotkeys.target')}</span>}
      {active && (
        <span className="absolute -top-3 left-4 rounded-full bg-red-700 px-2.5 py-0.5 font-display text-xs font-bold uppercase tracking-wider text-white shadow">{t('combat.yourTurn')}</span>
      )}
      <div className="flex items-start gap-3">
        <InitiativeBadge value={c.initiative} manage={manage} onChange={(initiative) => onUpdate({ initiative })} />
        {c.portraitUrl && <Face src={c.portraitUrl} className="h-12 w-12" />}
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-1.5 break-words font-display text-lg font-bold leading-tight">
            {isAlly ? (
              <Handshake className="h-4 w-4 shrink-0 text-sky-800 dark:text-sky-300" aria-label={t('combat.ally')} />
            ) : isMonster ? (
              <Skull className="h-4 w-4 shrink-0 text-red-800 dark:text-red-400" aria-label={t('combat.monster')} />
            ) : (
              <UserRound className="h-4 w-4 shrink-0 text-emerald-800 dark:text-emerald-400" aria-label={t('combat.player')} />
            )}
            {c.name}
          </h3>
          {isAlly && (
            <span className="badge mt-0.5 bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200">
              {pet && <PawPrint className="mr-1 inline h-3.5 w-3.5" />}
              {pet ? t('companions.combat.of', { kind: t(`companions.kinds.${pet.kind}`), name: pet.master }) : t('combat.allyBadge')}
            </span>
          )}
          {onOpenCard && (
            <button type="button" className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-red-800 underline decoration-dotted underline-offset-2 hover:decoration-solid dark:text-red-300" onClick={onOpenCard} aria-haspopup="dialog">
              <BookOpen className="h-3.5 w-3.5" />
              {t('combat.openStatBlock')}
            </button>
          )}
          {manage && c.hidden && (
            <button type="button" className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-violet-900 px-2.5 py-0.5 text-xs font-semibold text-white hover:bg-violet-800 dark:bg-violet-300 dark:text-ink dark:hover:bg-violet-200" title={t('combat.hidden.hint', { name: c.name })} onClick={() => void onUpdate({ hidden: false })} data-testid="reveal">
              <VenetianMask className="h-3.5 w-3.5" />
              {t('combat.hidden.badge')} · <span className="underline underline-offset-2">{t('combat.hidden.reveal')}</span>
            </button>
          )}
          {c.owner && <p className="text-xs text-parchment-700 dark:text-parchment-400">{t('combat.playedBy', { name: c.owner })}</p>}
          {c.wildShape && (
            <span className="badge mt-0.5 bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" data-testid="wild-shape-badge">
              <PawPrint className="mr-1 inline h-3.5 w-3.5" />
              {t('companions.wildShape.inForm', { form: c.wildShape })}
            </span>
          )}
          {c.kind === 'character' && (manage && onInspire ? (
            <button type="button" onClick={() => onInspire(!c.inspiration)} aria-pressed={c.inspiration} title={t(c.inspiration ? 'inspiration.remove' : 'inspiration.give')} className={`mt-0.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold transition ${c.inspiration ? 'border-amber-500 bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100' : 'border-parchment-400 text-parchment-700 hover:bg-parchment-200 dark:border-night-700 dark:text-parchment-400 dark:hover:bg-night-700'}`}>
              <Star className={`h-3.5 w-3.5 ${c.inspiration ? 'fill-amber-500 text-amber-600' : ''}`} />
              {c.inspiration ? t('inspiration.has') : t('inspiration.give')}
            </button>
          ) : c.inspiration ? (
            <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/60 dark:text-amber-100">
              <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-600" />
              {t('inspiration.has')}
            </span>
          ) : null)}
          {manage && isMonster && c.cr && (
            <p className="text-xs text-parchment-700 dark:text-parchment-400">
              {t('combat.crBadge', { cr: c.cr, xp: crToXp(c.cr)?.toLocaleString('de') ?? '?' })}
            </p>
          )}
          {manage && isMonster && c.hideStats && (
            <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-parchment-700 dark:text-parchment-400">
              <EyeOff className="h-3.5 w-3.5" />
              {t('combat.hiddenForPlayers')}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-center" title={t('combat.ac')}>
          <div className="relative flex h-12 w-11 items-center justify-center">
            <Shield className="absolute inset-0 h-12 w-11 text-parchment-600 dark:text-parchment-500" strokeWidth={1.5} />
            <span className="relative pt-0.5 font-display text-sm font-bold">{c.ac ?? '?'}</span>
          </div>
          <span className="sheet-label">{t('combat.acShort')}</span>
        </div>
        {onCollapse && (
          <button type="button" className="btn-icon -mr-2 shrink-0" onClick={onCollapse} title={t('combat.row.close')} aria-label={t('combat.row.close')} aria-expanded>
            <ChevronUp className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Lebenspunkte */}
      {c.hpCurrent !== null && c.hpMax !== null ? (
        <div>
          <div className="flex items-baseline justify-between text-sm">
            <span className="sheet-label">{t('combat.hp')}</span>
            <span className="font-semibold tabular-nums">
              {c.hpCurrent} / {c.hpMax}
              {c.hpTemp ? <span className="ml-1 text-sky-700 dark:text-sky-300">(+{c.hpTemp})</span> : null}
            </span>
          </div>
          <div
            className="mt-1 h-3 overflow-hidden rounded-full bg-parchment-200 dark:bg-night-700"
            role="meter"
            aria-valuemin={0}
            aria-valuemax={c.hpMax}
            aria-valuenow={c.hpCurrent}
            aria-label={t('combat.hp')}
          >
            <div className={`h-full rounded-full transition-all ${BAR_CLS[c.status]}`} style={{ width: `${c.hpMax > 0 ? Math.max(0, Math.min(100, (c.hpCurrent / c.hpMax) * 100)) : 0}%` }} />
          </div>
          {down && <p className="mt-1 text-xs font-semibold text-red-800 dark:text-red-300">{statusLabel}</p>}
        </div>
      ) : (
        <div className="flex items-center justify-between text-sm">
          <span className="sheet-label">{t('combat.condition')}</span>
          <span className={`badge ${STATUS_CLS[c.status]}`}>{statusLabel}</span>
        </div>
      )}

      {(pet?.own || (manage && isMonster)) && !editing && <HpControls onHp={onHp} />}
      {pet && <CompanionAttacks c={c} storyId={storyId} onDone={() => active && onTrack?.({ action: true })} />}
      {manage && isMonster && !editing && c.tactics && (
        <p className={`flex items-start gap-1.5 rounded-md px-2 py-1 text-sm ${active || (c.hpMax && (c.hpCurrent ?? 0) <= c.hpMax / 2) ? 'bg-amber-100 font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200' : 'italic text-parchment-700 dark:text-parchment-400'}`} data-testid="tactics">
          <Brain className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {c.tactics}
            {c.hpMax && (c.hpCurrent ?? 0) > 0 && (c.hpCurrent ?? 0) <= c.hpMax / 2 && <span className="ml-1 badge bg-red-100 text-red-900">{t('tactics.halfHp')}</span>}
          </span>
        </p>
      )}
      {active && <TurnTracker c={c} onTrack={onTrack} />}
      {planBox}
      {!!c.companions?.length && onCompanion && <CompanionChips list={c.companions} onToggle={onCompanion} />}
      {manage && isMonster && !editing && c.legendary && <LegendaryPips c={c} onUpdate={onUpdate} />}
      {manage && isMonster && !editing && c.abilities.length > 0 && <AbilityPips c={c} onUpdate={onUpdate} />}
      {c.deathSaves && (c.hpCurrent ?? 1) <= 0 && <DeathSaves saves={c.deathSaves} canRoll={c.canDeathSave} manage={manage} onDeathSave={onDeathSave} />}
      {manage && isMonster && !editing && (c.attack || c.description || c.damage) && <DmNotes attack={c.attack} description={c.description} damage={c.damage} onRoll={onRoll} />}
      {manage && isMonster && editing && <MonsterEdit c={c} onCancel={() => setEditing(false)} onSave={async (d) => (await onUpdate(d), setEditing(false))} />}

      {/* Zustände */}
      {(c.conditions.length > 0 || manage) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {c.conditionDetails.map((d) => (
            <span key={d.condition} className={`badge ${d.condition === 'concentrating' ? 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' : 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200'}`} title={d.condition === 'concentrating' ? t('combat.concentrationHint') : undefined}>
              <ConditionName cond={d.condition} />
              {d.note && <span className="ml-1 italic">{d.note}</span>}
              {d.rounds !== null && (
                <span className="ml-1 rounded bg-white/60 px-1 tabular-nums dark:bg-black/30" title={t('combat.roundsLeft', { count: d.rounds })} aria-label={t('combat.roundsLeft', { count: d.rounds })}>
                  {t('combat.roundsShort', { count: d.rounds })}
                </span>
              )}
              {manage && (
                <button type="button" className="ml-1" onClick={() => onUpdate({ conditions: c.conditionDetails.filter((x) => x.condition !== d.condition) })} aria-label={`${t('combat.removeCondition')}: ${t(`combat.conditions.${d.condition}`)}`}>
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
          {manage && (
            <div className="relative">
              <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => setCondOpen((o) => !o)} aria-expanded={condOpen}>
                <Tags className="h-3.5 w-3.5" />
                {t('combat.conditionsButton')}
              </button>
              {condOpen && <ConditionPicker selected={c.conditionDetails} onClose={() => setCondOpen(false)} onChange={(conditions) => onUpdate({ conditions })} />}
            </div>
          )}
        </div>
      )}

      {manage && (
        <div className="mt-auto flex items-center justify-end gap-1 border-t border-parchment-300/70 pt-2 dark:border-night-700">
          {c.characterId && (
            <Link to={`/characters/${c.characterId}`} state={{ from: { to: location.pathname, label: t('nav.combat') } }} className="btn-icon mr-auto" title={t('combat.openSheet')} aria-label={t('combat.openSheet')}>
              <ScrollText className="h-4 w-4" />
            </Link>
          )}
          {editable && (
            <>
              <button
                type="button"
                className={`btn-icon ${c.hidden ? 'text-violet-800 dark:text-violet-300' : ''}`}
                onClick={() => onUpdate({ hidden: !c.hidden })}
                title={t(c.hidden ? 'combat.hidden.reveal' : 'combat.hidden.hide')}
                aria-label={t('combat.hidden.hide')}
                aria-pressed={c.hidden}
              >
                <VenetianMask className="h-4 w-4" />
              </button>
              <button
                type="button"
                className="btn-icon"
                onClick={() => onUpdate({ hideStats: !c.hideStats })}
                title={c.hideStats ? t('combat.showForPlayers') : t('combat.hideForPlayers')}
                aria-label={c.hideStats ? t('combat.showForPlayers') : t('combat.hideForPlayers')}
                aria-pressed={!c.hideStats}
              >
                {c.hideStats ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
              <button type="button" className="btn-icon" onClick={() => setEditing(true)} title={t('common.edit')} aria-label={t('common.edit')}>
                <Pencil className="h-4 w-4" />
              </button>
            </>
          )}
          <button type="button" className="btn-icon text-red-700 dark:text-red-400" onClick={onRemove} title={t('combat.remove')} aria-label={t('combat.remove')}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}
      {!manage && c.characterId && (
        <Link to={`/characters/${c.characterId}`} state={{ from: { to: location.pathname, label: t('nav.combat') } }} className="mt-auto inline-flex items-center gap-1 text-sm underline">
          <ScrollText className="h-4 w-4" />
          {t('combat.openSheet')}
        </Link>
      )}
    </article>
  );
}

/** Initiative-Kreis; für den DM direkt editierbar, klein in den schmalen Zeilen */
export function InitiativeBadge({ value, manage, onChange, small = false }: { value: number | null; manage: boolean; onChange: (v: number | null) => void; small?: boolean }) {
  const { t } = useTranslation();
  const [text, setText] = useState(value === null ? '' : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value === null ? '' : String(value));
  }, [value]);
  const cls = `flex ${small ? 'h-9 w-11 rounded-lg text-base' : 'h-12 w-12 rounded-full text-lg'} shrink-0 items-center justify-center border-2 border-parchment-700 bg-white/70 font-display font-bold dark:border-parchment-400 dark:bg-night-950/50`;
  if (!manage) {
    return (
      <div className={cls} title={t('combat.initiative')} aria-label={`${t('combat.initiative')}: ${value ?? '–'}`}>
        {value ?? '–'}
      </div>
    );
  }
  const commit = () => {
    focused.current = false;
    const trimmed = text.trim();
    const n = trimmed === '' ? null : Number(trimmed);
    if (n !== null && (!Number.isInteger(n) || n < -20 || n > 99)) {
      setText(value === null ? '' : String(value));
      return;
    }
    if (n !== value) onChange(n);
  };
  return (
    <input
      className={`${cls} text-center outline-none focus:ring-2 focus:ring-parchment-500/50`}
      inputMode="numeric"
      value={text}
      placeholder="–"
      onFocus={(e) => {
        focused.current = true;
        e.target.select();
      }}
      onChange={(e) => setText(e.target.value.replace(/[^\d-]/g, '').slice(0, 3))}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      aria-label={t('combat.initiative')}
      title={t('combat.initiative')}
    />
  );
}

/** Schaden/Heilung für Monster */
function HpControls({ onHp }: { onHp: (delta: number) => Promise<void> }) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const n = Number(amount);
  const valid = amount !== '' && Number.isInteger(n) && n > 0;
  const apply = async (sign: 1 | -1) => {
    if (!valid) return;
    setBusy(true);
    try {
      await onHp(sign * n);
      setAmount('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void apply(-1);
      }}
    >
      <input
        className="input !w-20 !py-1 text-center"
        inputMode="numeric"
        value={amount}
        onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 4))}
        placeholder={t('combat.amount')}
        aria-label={t('combat.amount')}
      />
      <button type="submit" className="btn-secondary !px-2 !py-1 text-sm !text-red-800 dark:!text-red-300" disabled={!valid || busy} title={t('combat.damage')}>
        <Minus className="h-4 w-4" />
        {t('combat.damage')}
      </button>
      <button type="button" className="btn-secondary !px-2 !py-1 text-sm !text-emerald-800 dark:!text-emerald-300" disabled={!valid || busy} onClick={() => apply(1)} title={t('combat.heal')}>
        <Heart className="h-4 w-4" />
        {t('combat.heal')}
      </button>
    </form>
  );
}

function MonsterEdit({ c, onSave, onCancel }: { c: CombatantDto; onSave: (d: CombatantUpdate) => Promise<void>; onCancel: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(c.name);
  const [ac, setAc] = useState(c.ac ?? '');
  const [iniBonus, setIniBonus] = useState(String(c.initiativeBonus ?? 0));
  const [cr, setCr] = useState(c.cr ?? '');
  const [hpMax, setHpMax] = useState(String(c.hpMax ?? 0));
  const [hpCurrent, setHpCurrent] = useState(String(c.hpCurrent ?? 0));
  const [attack, setAttack] = useState(c.attack ?? '');
  const [description, setDescription] = useState(c.description ?? '');
  const [tactics, setTactics] = useState(c.tactics ?? '');
  const [damage, setDamage] = useState<DamageState>({ dice: c.damage?.dice ?? '', type: c.damage?.type ?? '' });
  const [legMax, setLegMax] = useState(String(c.legendary?.max ?? 0));
  const [resMax, setResMax] = useState(String(c.legendary?.resistMax ?? 0));
  const [abilities, setAbilities] = useState<LimitedAbility[]>(c.abilities);
  const dmg = checkDamage(damage);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (dmg.error) return;
    void onSave({
      abilities: abilities.map((a) => ({ ...a, name: a.name.trim(), used: Math.min(a.used, a.max) })).filter((a) => a.name),
      damageDice: dmg.value?.dice ?? null,
      damageType: dmg.value?.type ?? null,
      name: name.trim() || c.name,
      ac: ac === '' ? null : Math.min(50, Number(ac)),
      initiativeBonus: Math.max(-10, Math.min(20, Number(iniBonus) || 0)),
      cr: cr.trim(),
      hpMax: Math.min(9999, Number(hpMax) || 0),
      hpCurrent: Math.min(9999, Number(hpCurrent) || 0),
      attack: attack.trim(),
      description: description.trim(),
      tactics: tactics.trim(),
      legendaryMax: Math.min(5, Number(legMax) || 0),
      resistMax: Math.min(5, Number(resMax) || 0),
    });
  };
  const num = (v: string) => v.replace(/\D/g, '').slice(0, 4);
  return (
    <form onSubmit={submit} className="space-y-2 rounded-lg bg-parchment-100/70 p-2 dark:bg-night-900/60">
      <input className="input !py-1" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label={t('combat.monsterName')} />
      <div className="grid grid-cols-5 gap-2">
        <label className="text-xs">
          {t('combat.crShort')}
          <input className="input !px-1 !py-1 text-center" value={cr} maxLength={10} onChange={(e) => setCr(e.target.value)} title={t('combat.cr')} />
        </label>
        <label className="text-xs">
          {t('combat.initiativeBonusShort')}
          <input className="input !py-1 text-center" inputMode="numeric" value={iniBonus} onChange={(e) => setIniBonus(e.target.value.replace(/[^\d-]/g, '').slice(0, 3))} title={t('combat.initiativeBonus')} />
        </label>
        <label className="text-xs">
          {t('combat.acShort')}
          <input className="input !py-1 text-center" inputMode="numeric" value={ac} onChange={(e) => setAc(num(e.target.value))} />
        </label>
        <label className="text-xs">
          {t('combat.hpCurrent')}
          <input className="input !py-1 text-center" inputMode="numeric" value={hpCurrent} onChange={(e) => setHpCurrent(num(e.target.value))} />
        </label>
        <label className="text-xs">
          {t('combat.hpMax')}
          <input className="input !py-1 text-center" inputMode="numeric" value={hpMax} onChange={(e) => setHpMax(num(e.target.value))} />
        </label>
      </div>
      <textarea className="input min-h-[2.5rem] !py-1 text-sm" rows={2} value={attack} maxLength={1000} onChange={(e) => setAttack(e.target.value)} placeholder={t('bestiary.attack')} aria-label={t('bestiary.attack')} />
      <textarea className="input min-h-[3rem] !py-1 text-sm" rows={3} value={description} maxLength={5000} onChange={(e) => setDescription(e.target.value)} placeholder={t('bestiary.description')} aria-label={t('bestiary.description')} />
      <input className="input !py-1 text-sm" value={tactics} maxLength={300} onChange={(e) => setTactics(e.target.value)} placeholder={t('tactics.placeholder')} aria-label={t('tactics.label')} />
      <DamageInput value={damage} onChange={setDamage} compact />
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs">
          {t('combat.legendary.actions')}
          <input className="input !py-1 text-center" inputMode="numeric" value={legMax} onChange={(e) => setLegMax(e.target.value.replace(/\D/g, '').slice(0, 1))} />
        </label>
        <label className="text-xs">
          {t('combat.legendary.resistances')}
          <input className="input !py-1 text-center" inputMode="numeric" value={resMax} onChange={(e) => setResMax(e.target.value.replace(/\D/g, '').slice(0, 1))} />
        </label>
      </div>
      <AbilitiesEdit value={abilities} onChange={setAbilities} />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary !py-1 text-sm" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn-primary !py-1 text-sm" disabled={dmg.error !== null}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

/** Name eines Zustands; ist im Wiki eine Regel damit verknüpft, öffnet ein Klick die Regel */
function ConditionName({ cond }: { cond: Condition }) {
  const { t } = useTranslation();
  const links = useWikiLinks();
  const label = t(`combat.conditions.${cond}`);
  const rule = links?.data.entries.find((e) => e.kind === 'rule' && e.data.condition === cond);
  const target = rule && links?.data.targets.get(`e-${rule.id}`);
  if (!target || !links) return <>{label}</>;
  return (
    <button type="button" className="underline decoration-dotted underline-offset-2 hover:decoration-solid" onClick={() => links.open(target)} title={t('combat.showRule', { name: rule.name })}>
      {label}
    </button>
  );
}

/** Zustände wählen; je Zustand optional Dauer in Runden, bei Konzentration der Zauber */
function ConditionPicker({ selected, onChange: send, onClose }: { selected: ConditionEntry[]; onChange: (c: ConditionEntry[]) => Promise<void>; onClose: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  // Solange die Auswahl offen ist, gilt der lokale Stand; Speichern nacheinander, damit sich Anfragen nicht überholen
  const [sel, setSel] = useState<ConditionEntry[]>(selected);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const onChange = (next: ConditionEntry[]) => {
    queue.current = queue.current.then(() => send(next)).catch(() => undefined);
  };
  const commit = (next: ConditionEntry[]) => {
    setSel(next);
    onChange(next);
  };
  const toggle = (cond: Condition, on: boolean) => commit(on ? [...sel.filter((x) => x.condition !== cond), { condition: cond, rounds: null, note: '' }] : sel.filter((x) => x.condition !== cond));
  // Zahl/Notiz erst beim Verlassen des Feldes speichern
  const patchLocal = (cond: Condition, patch: Partial<ConditionEntry>) => setSel((l) => l.map((x) => (x.condition === cond ? { ...x, ...patch } : x)));
  const save = () => onChange(sel);
  useEffect(() => {
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="parchment absolute bottom-full left-0 z-30 mb-1 max-h-[70vh] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto p-3 text-sm">
      <p className="mb-2 text-xs text-parchment-700 dark:text-parchment-400">{t('combat.durationHint')}</p>
      <ul className="space-y-1">
        {CONDITIONS.map((cond) => {
          const entry = sel.find((x) => x.condition === cond);
          return (
            <li key={cond} className="flex flex-wrap items-center gap-1.5">
              <label className="chip-check !px-2.5 !py-0.5">
                <input type="checkbox" checked={!!entry} onChange={(e) => toggle(cond, e.target.checked)} />
                {t(`combat.conditions.${cond}`)}
              </label>
              {entry && (
                <>
                  {cond === 'concentrating' && (
                    <input
                      className="input !w-28 !py-0.5 text-xs"
                      value={entry.note}
                      maxLength={80}
                      placeholder={t('combat.spellPlaceholder')}
                      aria-label={t('combat.spellPlaceholder')}
                      onChange={(e) => patchLocal(cond, { note: e.target.value })}
                      onBlur={save}
                      onKeyDown={(e) => e.key === 'Enter' && save()}
                    />
                  )}
                  <input
                    type="number"
                    min={1}
                    max={100}
                    className="input !w-16 !py-0.5 text-center text-xs"
                    value={entry.rounds ?? ''}
                    placeholder="∞"
                    title={t('combat.rounds')}
                    aria-label={`${t('combat.rounds')}: ${t(`combat.conditions.${cond}`)}`}
                    onChange={(e) => patchLocal(cond, { rounds: e.target.value === '' ? null : Math.max(1, Math.min(100, Math.trunc(Number(e.target.value)) || 1)) })}
                    onBlur={save}
                    onKeyDown={(e) => e.key === 'Enter' && save()}
                  />
                  <span className="text-xs text-parchment-700 dark:text-parchment-400">{t('combat.roundsUnit')}</span>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" className="btn-ghost mt-2 w-full justify-center !py-1 text-xs" onClick={() => (save(), onClose())}>
        <Plus className="h-3.5 w-3.5 rotate-45" />
        {t('common.close')}
      </button>
    </div>
  );
}

/** Angriff und Beschreibung (nur für den DM sichtbar) */
function DmNotes({ attack, description, damage, onRoll }: { attack: string | null; description: string | null; damage: CombatantDto['damage']; onRoll?: (href: string, label: string, e: React.MouseEvent) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg bg-parchment-100/70 px-3 py-2 text-sm dark:bg-night-900/60">
      {attack && (
        <p className="flex items-start gap-1.5">
          <Swords className="mt-0.5 h-4 w-4 shrink-0 text-parchment-700 dark:text-parchment-400" aria-label={t('bestiary.attack')} />
          <span className="whitespace-pre-wrap break-words">
            {onRoll
              ? splitRolls(attack).map((p, i) =>
                  typeof p === 'string' ? (
                    <span key={i}>{p}</span>
                  ) : (
                    <button key={i} type="button" className="roll-link" onClick={(e) => onRoll(p.href, '', e)}>
                      🎲 {p.label}
                    </button>
                  ),
                )
              : attack}
          </span>
        </p>
      )}
      {damage && (
        <p className={`flex flex-wrap items-center gap-2 ${attack ? 'mt-1' : ''}`}>
          <DamageValue damage={damage} />
          {onRoll && /^\d{1,2}[dDwW]\d{1,3}([+-]\d{1,3})?$/.test(damage.dice.replace(/\s/g, '')) && (
            <button type="button" className="roll-link" onClick={(e) => onRoll(`#roll:dmg:${damage.dice.replace(/\s/g, '').replace(/[wW]/, 'd').toLowerCase()}`, '', e)} aria-label={t('monsterRoll.rollDamage')}>
              🎲 {t('monsterRoll.rollDamage')}
            </button>
          )}
        </p>
      )}
      {description && (
        <>
          <button type="button" className="mt-1 text-xs font-semibold underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? t('bestiary.hideDescription') : t('bestiary.showDescription')}
          </button>
          {open && <p className="mt-1 whitespace-pre-wrap break-words text-parchment-900 dark:text-parchment-200">{description}</p>}
        </>
      )}
      <p className="mt-1 inline-flex items-center gap-1 text-[0.7rem] text-parchment-700 dark:text-parchment-400">
        <EyeOff className="h-3 w-3" />
        {t('bestiary.dmOnly')}
      </p>
    </div>
  );
}

/** Todesrettungswürfe (Spielercharakter bei 0 TP): je drei Kreise für Erfolge und Fehlschläge */
function DeathSaves({ saves, canRoll, manage, onDeathSave }: { saves: { successes: number; failures: number }; canRoll: boolean; manage: boolean; onDeathSave?: Props['onDeathSave'] }) {
  const { t } = useTranslation();
  const dead = saves.failures >= 3;
  const stable = !dead && saves.successes >= 3;
  const dot = (kind: 'successes' | 'failures', i: number) => {
    const filled = saves[kind] > i;
    const cls = kind === 'successes' ? (filled ? 'bg-emerald-600 border-emerald-700' : 'border-emerald-700/60') : filled ? 'bg-red-700 border-red-800' : 'border-red-800/60';
    const next = { ...saves, [kind]: filled && saves[kind] === i + 1 ? i : i + 1 };
    return manage && onDeathSave ? (
      <button key={i} type="button" onClick={() => onDeathSave({ action: 'set', ...next })} className={`h-4 w-4 rounded-full border-2 ${cls}`} aria-label={`${t(`deathSaves.${kind}`)} ${i + 1}`} />
    ) : (
      <span key={i} className={`h-4 w-4 rounded-full border-2 ${cls}`} aria-hidden="true" />
    );
  };
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${dead ? 'border-neutral-500 bg-neutral-200/60 dark:bg-neutral-800/60' : stable ? 'border-emerald-600/60 bg-emerald-50 dark:bg-emerald-950/40' : 'border-red-700/40 bg-red-50 dark:bg-red-950/30'}`} aria-label={t('deathSaves.title')}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-display text-xs font-bold uppercase tracking-wider">{t('deathSaves.title')}</span>
        <span className="flex items-center gap-1" title={t('deathSaves.successes')}>
          <span className="text-xs">{t('deathSaves.successShort')}</span>
          {[0, 1, 2].map((i) => dot('successes', i))}
        </span>
        <span className="flex items-center gap-1" title={t('deathSaves.failures')}>
          <span className="text-xs">{t('deathSaves.failureShort')}</span>
          {[0, 1, 2].map((i) => dot('failures', i))}
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        {dead ? (
          <span className="font-semibold">💀 {t('deathSaves.dead')}</span>
        ) : stable ? (
          <span className="font-semibold text-emerald-800 dark:text-emerald-300">{t('deathSaves.stable')}</span>
        ) : (
          canRoll &&
          onDeathSave && (
            <RollOrEnter busy={false} rollLabel={t('deathSaves.roll')} label={t('rolls.ownDie', { die: 20 })} min={1} max={20} onRoll={(own) => onDeathSave({ action: 'roll', ...(own !== undefined && { own }) })} />
          )
        )}
        {manage && onDeathSave && (saves.successes > 0 || saves.failures > 0) && (
          <button type="button" className="btn-ghost ml-auto !px-2 !py-0.5 text-xs" onClick={() => onDeathSave({ action: 'set', successes: 0, failures: 0 })}>
            {t('deathSaves.reset')}
          </button>
        )}
      </div>
    </div>
  );
}

/** Zug-Tracker: Aktion, Bonusaktion, Reaktion und Bewegung des Teilnehmers am Zug */
function TurnTracker({ c, onTrack }: { c: CombatantDto; onTrack?: (input: { action?: boolean; bonus?: boolean; reaction?: boolean }) => void }) {
  const { t, i18n } = useTranslation();
  const st = c.turnState;
  const can = c.canTrack && !!onTrack;
  const over = c.speed !== null && st.moved > c.speed;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs" aria-label={t('combat.turn.title')} data-testid="turn-tracker">
      {(['action', 'bonus', 'reaction'] as const).map((k) => (
        <button
          key={k}
          type="button"
          disabled={!can}
          aria-pressed={st[k]}
          onClick={() => onTrack?.({ [k]: !st[k] })}
          className={`rounded-full border px-2 py-0.5 font-semibold transition ${st[k] ? 'border-parchment-500 bg-parchment-300/60 text-parchment-700 line-through dark:border-night-700 dark:bg-night-700 dark:text-parchment-400' : 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'} disabled:cursor-default`}
          title={t(st[k] ? 'combat.turn.used' : 'combat.turn.free')}
        >
          {t(`combat.turn.${k}`)}
        </button>
      ))}
      <span className={`ml-auto tabular-nums ${over ? 'font-semibold text-red-700 dark:text-red-400' : 'text-parchment-700 dark:text-parchment-400'}`} title={t('combat.turn.movedHint')}>
        {t('combat.turn.moved', { m: st.moved.toLocaleString(i18n.language), speed: c.speed !== null ? ` / ${c.speed.toLocaleString(i18n.language)}` : '' })}
      </span>
    </div>
  );
}

/** Boss-Monster: legendäre Aktionen und Resistenzen als Punkte (Klick verbraucht bzw. gibt zurück) */
const abilityLimit = (t: (k: string, o?: Record<string, unknown>) => string, a: Pick<LimitedAbility, 'max' | 'recharge'>) => (a.recharge === null ? t('combat.abilities.day', { count: a.max }) : a.recharge === 6 ? t('combat.abilities.recharge6') : t('combat.abilities.recharge', { n: a.recharge }));

/** Begrenzte Fähigkeiten zum Abhaken: „Aufladung 5–6“ würfelt der Server zu Zugbeginn zurück, „2/Tag“ nicht */
function AbilityPips({ c, onUpdate }: { c: CombatantDto; onUpdate: (d: CombatantUpdate) => Promise<void> }) {
  const { t } = useTranslation();
  const set = (n: number, used: number) => void onUpdate({ abilities: c.abilities.map((a, i) => (i === n ? { ...a, used } : a)) });
  return (
    <div className="rounded-lg bg-amber-50/70 px-2 py-1 dark:bg-amber-950/30" data-testid="abilities">
      {c.abilities.map((a, n) => (
        <div key={`${a.name}-${n}`} className="flex items-center text-sm">
          <span className="min-w-0 flex-1 break-words">
            <span className={a.used >= a.max ? 'text-parchment-700 line-through dark:text-parchment-400' : ''}>{a.name}</span>{' '}
            <span className="whitespace-nowrap text-xs text-parchment-700 dark:text-parchment-400">({abilityLimit(t, a)})</span>
          </span>
          {Array.from({ length: a.max }, (_, i) => {
            const left = a.max - a.used;
            return (
              <button key={i} type="button" className="flex h-7 w-7 shrink-0 items-center justify-center" onClick={() => set(n, i < left ? a.used + 1 : Math.max(0, a.used - 1))} aria-label={t('combat.abilities.state', { name: a.name, left, max: a.max })}>
                <span className={`h-4 w-4 rounded-full border-2 border-amber-600 ${i < left ? 'bg-amber-500' : ''}`} />
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const LIMITS = [...[5, 6, 4, 3, 2].map((recharge) => ({ max: 1, recharge })), ...[1, 2, 3, 4, 5].map((max) => ({ max, recharge: null }))];
function AbilitiesEdit({ value, onChange }: { value: LimitedAbility[]; onChange: (l: LimitedAbility[]) => void }) {
  const { t } = useTranslation();
  const change = (n: number, d: Partial<LimitedAbility>) => onChange(value.map((a, i) => (i === n ? { ...a, ...d } : a)));
  const key = (a: Pick<LimitedAbility, 'max' | 'recharge'>) => `${a.recharge ?? 'd'}-${a.max}`;
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs">{t('combat.abilities.title')}</legend>
      {value.map((a, n) => (
        <div key={n} className="flex items-center gap-1">
          <input className="input min-w-0 flex-1 !py-1 text-sm" value={a.name} maxLength={80} onChange={(e) => change(n, { name: e.target.value })} placeholder={t('combat.abilities.name')} aria-label={t('combat.abilities.name')} />
          <select className="input !w-auto !py-1 text-sm" value={key(a)} onChange={(e) => change(n, LIMITS.find((l) => key(l) === e.target.value) ?? {})} aria-label={t('combat.abilities.limit')}>
            {(LIMITS.some((l) => key(l) === key(a)) ? LIMITS : [...LIMITS, a]).map((l) => (
              <option key={key(l)} value={key(l)}>
                {abilityLimit(t, l)}
              </option>
            ))}
          </select>
          <button type="button" className="btn-icon shrink-0" onClick={() => onChange(value.filter((_, i) => i !== n))} aria-label={t('combat.abilities.remove', { name: a.name })} title={t('combat.abilities.remove', { name: a.name })}>
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
      {value.length < MAX_ABILITIES && (
        <button type="button" className="btn-ghost !px-2 !py-0.5 text-xs" onClick={() => onChange([...value, { name: '', max: 1, used: 0, recharge: 5 }])}>
          <Plus className="h-3.5 w-3.5" />
          {t('combat.abilities.add')}
        </button>
      )}
    </fieldset>
  );
}

function LegendaryPips({ c, onUpdate }: { c: CombatantDto; onUpdate: (d: CombatantUpdate) => Promise<void> }) {
  const { t } = useTranslation();
  const l = c.legendary!;
  const row = (label: string, max: number, used: number, key: 'legendaryUsed' | 'resistUsed') =>
    max > 0 && (
      <div className="flex items-center gap-1.5 text-xs">
        <span className="sheet-label flex-1">{label}</span>
        {Array.from({ length: max }, (_, i) => (
          <button key={i} type="button" className={`h-4 w-4 rounded-full border-2 border-amber-600 ${i < max - used ? 'bg-amber-500' : 'bg-transparent'}`} onClick={() => void onUpdate({ [key]: i < max - used ? used + 1 : Math.max(0, used - 1) })} aria-label={`${label}: ${max - used}/${max}`} />
        ))}
      </div>
    );
  return (
    <div className="space-y-1 rounded-lg bg-amber-50/70 p-2 dark:bg-amber-950/30" data-testid="legendary">
      {row(t('combat.legendary.actions'), l.max, l.used, 'legendaryUsed')}
      {row(t('combat.legendary.resistances'), l.resistMax, l.resistUsed, 'resistUsed')}
    </div>
  );
}
