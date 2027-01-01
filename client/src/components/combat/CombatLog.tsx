import { useStoredFlag } from '../../hooks/useStoredFlag';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Dices, Megaphone, ScrollText, Send, Trash2, VenetianMask } from 'lucide-react';
import type { CombatLogDto, CombatLogKind, CombatUndoDto } from '@zauberbuch/shared';
import { api, type CombatLogRollDto } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';
import { Spinner } from '../ui';

/** Text eines Protokolleintrags; forPlayers = Zahlen verdeckter Monster weglassen (für die Infotafel) */
export function logText(t: TFunction, e: CombatLogDto, forPlayers = false): string {
  const d = e.data;
  const hideNumbers = forPlayers && e.hidden;
  const amount = hideNumbers ? null : (d.amount ?? null);
  const cond = d.condition ? t(`combat.conditions.${d.condition}`) + (d.note ? ` (${d.note})` : '') : '';
  switch (e.kind) {
    case 'turn':
      return t(d.back ? 'combatLog.turnBack' : 'combatLog.turn', { name: d.name });
    case 'damage':
    case 'heal':
      return amount === null ? t(`combatLog.${e.kind}Hidden`, { name: d.name }) : t(`combatLog.${e.kind}`, { name: d.name, amount, from: d.from, to: d.to });
    case 'down':
      return t(d.character ? 'combatLog.downCharacter' : 'combatLog.down', { name: d.name });
    case 'condition_on':
      return t(d.rounds ? 'combatLog.conditionOnRounds' : 'combatLog.conditionOn', { name: d.name, condition: cond, count: d.rounds ?? 0 });
    case 'condition_off':
      return t('combatLog.conditionOff', { name: d.name, condition: cond });
    case 'expired':
      return t('combatLog.expired', { name: d.name, condition: cond });
    case 'zone_expired':
      return t('combatLog.zoneExpired', { name: d.name || t(`maps.templateShapes.${d.shape ?? 'sphere'}`) });
    case 'concentration_check':
      return hideNumbers || d.dc == null ? t('combatLog.concentrationCheckHidden', { name: d.name }) : t('combatLog.concentrationCheck', { name: d.name, dc: d.dc, spell: d.note ? ` (${d.note})` : '' });
    case 'concentration_save':
      return hideNumbers || d.total == null ? t(d.success ? 'combatLog.concentrationKeptHidden' : 'combatLog.concentrationFailedHidden', { name: d.name }) : t(d.success ? 'combatLog.concentrationKept' : 'combatLog.concentrationFailed', { name: d.name, total: d.total, dc: d.dc });
    case 'concentration_lost':
      return t('combatLog.concentrationLost', { name: d.name, spell: d.note ? ` (${d.note})` : '' });
    case 'wild_shape_ended':
      return t('combatLog.wildShapeEnded', { name: d.name, form: d.note ?? '' });
    case 'initiative':
      return t('combatLog.initiative', { list: (d.rolls ?? []).map((r) => `${r.name} ${r.total}`).join(', ') });
    case 'join':
      return t('combatLog.join', { names: (d.names ?? []).join(', ') });
    case 'leave':
      return t('combatLog.leave', { name: d.name });
    case 'recharge':
      return t(d.success ? 'combatLog.recharged' : 'combatLog.notRecharged', { name: d.name, ability: d.ability, roll: d.roll });
    case 'event':
      return t('combatLog.event', { name: d.name });
    case 'end':
      return t('combatLog.end');
    case 'resume':
      return t('combatLog.resume');
    case 'note':
      return d.text ?? '';
    case 'loot': {
      const to = (x?: string) => (!x || x === 'party' ? t('loot.toPartyShort') : x.startsWith('split:') ? t('loot.splitShort', { names: x.slice(6) }) : x);
      const coinPart = Object.entries(d.coins ?? {}).map(([k, v]) => `${v} ${t(`party.coinShort.${k}`)}`).join(', ');
      const parts = [...(coinPart ? [`${coinPart} → ${to(d.coinsTo)}`] : []), ...(d.items ?? []).map((i) => `${i.qty > 1 ? `${i.qty}× ` : ''}${i.name} → ${to(i.to)}`)];
      return t('loot.log', { list: parts.join(' · ') });
    }
    case 'death_save':
      return t(`deathSaves.log.${d.result ?? 'success'}`, { name: d.name, roll: d.roll, successes: d.successes ?? 0, failures: d.failures ?? 0 });
    case 'undo': {
      const { undone, ...data } = d;
      const known = undone && undone !== 'turn' && t(`undo.kinds.${undone}`, { name: d.name, defaultValue: '' });
      return t('combatLog.undo', { what: known || logText(t, { ...e, kind: (undone ?? 'note') as CombatLogKind, data }, forPlayers) });
    }
    case 'xp':
      return t('combatLog.xp', { list: (d.awards ?? []).map((a) => `${a.name} ${a.xp.toLocaleString()} ${t('xp.unit')}`).join(', ') });
  }
}

/** Beschreibung der Aktion, die „Rückgängig“ zurücknimmt */
export function undoText(t: TFunction, u: CombatUndoDto): string {
  const what = u.entry ? logText(t, { id: u.id, round: 0, createdAt: '', secret: false, ...u.entry }) : t(`undo.kinds.${u.kind}`, { name: u.name });
  return u.more > 0 ? t('undo.more', { what, count: u.more }) : what;
}

const rollText = (t: TFunction, r: CombatLogRollDto) => t('combatLog.roll', { who: r.characterName || r.user, label: r.label ? ` – ${r.label}` : '', expression: r.expression, total: r.total });

type Item = { at: string; round: number; entry?: CombatLogDto; roll?: CombatLogRollDto };

type LogData = { entries: CombatLogDto[]; rolls: CombatLogRollDto[] };

/** Zwei Seiten zusammenführen (ältere zuerst, doppelte raus) */
function joinPages(a: LogData, b: LogData): LogData {
  const ids = new Set(b.entries.map((e) => e.id));
  const rids = new Set(b.rolls.map((r) => r.id));
  return { entries: [...a.entries.filter((e) => !ids.has(e.id)), ...b.entries], rolls: [...a.rolls.filter((r) => !rids.has(r.id)), ...b.rolls] };
}

/** Würfe der Runde zuordnen, in der sie gefallen sind */
function buildItems(data: LogData, withRolls: boolean): Item[] {
  const list: Item[] = data.entries.map((e) => ({ at: e.createdAt, round: e.round, entry: e }));
  if (withRolls)
    for (const r of data.rolls) {
      const before = [...data.entries].reverse().find((e) => e.createdAt <= r.createdAt);
      list.push({ at: r.createdAt, round: before?.round ?? 1, roll: r });
    }
  return list.sort((a, b) => a.at.localeCompare(b.at));
}

/** Kampf-Protokoll: Zeitleiste nach Runden; der DM schreibt eigene Einträge und veröffentlicht auf der Infotafel */
export function CombatLog({ encounterId, storyId, name, manage }: { encounterId: string; storyId: string; name: string; manage: boolean }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [data, setData] = useState<LogData | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // neueste Seite (wird live neu geladen) + bereits nachgeladene ältere Seiten
  const latest = useRef<LogData>({ entries: [], rolls: [] });
  const older = useRef<LogData>({ entries: [], rolls: [] });
  const show = () => setData(joinPages(older.current, latest.current));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [withRolls, setWithRolls] = useState(true);
  const [open, setOpen] = useStoredFlag('zb-combatlog-open', true);
  const load = useCallback(() => {
    api.combatLog(encounterId).then(
      (r) => {
        latest.current = r;
        if (!older.current.entries.length) setHasMore(r.hasMore);
        show();
      },
      () => setData((d) => d ?? { entries: [], rolls: [] }),
    );
  }, [encounterId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    older.current = { entries: [], rolls: [] };
    load();
  }, [load]);
  const loadOlder = async () => {
    const first = data?.entries[0];
    if (!first) return;
    setLoadingOlder(true);
    try {
      const r = await api.combatLog(encounterId, { before: first.id });
      older.current = joinPages(r, older.current);
      setHasMore(r.hasMore);
      show();
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setLoadingOlder(false);
    }
  };
  useLiveEvent((e) => (e.type === 'combat' || e.type === 'dice') && e.storyId === storyId, load);

  const items = useMemo(() => (data ? buildItems(data, withRolls) : []), [data, withRolls]);
  const rounds = [...new Set(items.map((i) => i.round))];

  const addNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    setBusy(true);
    try {
      await api.addCombatNote(encounterId, note.trim());
      setNote('');
      load();
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const publish = async () => {
    if (!data) return;
    setBusy(true);
    // das ganze Protokoll, nicht nur die geladenen Seiten
    const full = hasMore ? await api.combatLog(encounterId, { all: true }).catch(() => data) : data;
    // nur, was Spieler sehen dürfen: keine verdeckten Würfe, keine Zahlen verdeckter Monster, nichts von Verborgenen
    const visible: Item[] = buildItems(full, withRolls).filter((i) => !i.entry?.secret && (!i.roll || i.roll.visibility === 'public'));
    const body = [...new Set(visible.map((i) => i.round))]
      .map((r) => `**${t('combatLog.round', { round: r })}**\n\n${visible.filter((i) => i.round === r).map((i) => `- ${i.entry ? logText(t, i.entry, true) : rollText(t, i.roll!)}`).join('\n')}`)
      .join('\n\n');
    try {
      await api.publishCombatLog(encounterId, t('combatLog.postTitle', { name }), body.slice(0, 20000));
      toast.success(t('combatLog.published'));
    } catch (err) {
      toast.error(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };
  const time = (iso: string) => new Date(iso).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' });

  return (
    <section className="parchment space-y-3 p-4" aria-label={t('combatLog.title')}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 font-display text-lg font-bold">
          <button type="button" className="flex items-center gap-2" aria-expanded={open} onClick={() => setOpen(!open)}>
            <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} />
            <ScrollText className="h-5 w-5" />
            {t('combatLog.title')}
            {!open && data && <span className="text-sm font-normal text-parchment-700 dark:text-parchment-400">({t('combatLog.entries', { count: data.entries.length })}{hasMore ? '+' : ''})</span>}
          </button>
        </h2>
        {open && (<>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={withRolls} onChange={(e) => setWithRolls(e.target.checked)} />
          <Dices className="h-4 w-4" />
          {t('combatLog.withRolls')}
        </label>
        {manage && (
          <button type="button" className="btn-secondary !py-1 text-sm" disabled={busy || !data?.entries.length} onClick={() => void publish()} title={t('combatLog.publishHint')}>
            <Megaphone className="h-4 w-4" />
            {t('combatLog.publish')}
          </button>
        )}
        </>)}
      </div>
      {open && manage && (
        <form onSubmit={addNote} className="flex gap-2">
          <input className="input flex-1 !py-1.5" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t('combatLog.notePlaceholder')} aria-label={t('combatLog.note')} />
          <button type="submit" className="btn-primary !px-3" disabled={busy || !note.trim()} aria-label={t('combatLog.addNote')} title={t('combatLog.addNote')}>
            {busy ? <Spinner className="h-4 w-4" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      )}
      {!open ? null : !data ? (
        <Spinner />
      ) : items.length === 0 ? (
        <p className="text-sm italic text-parchment-700 dark:text-parchment-400">{t('combatLog.empty')}</p>
      ) : (
        <div className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
          {hasMore && (
            <button type="button" className="btn-ghost w-full justify-center text-xs" onClick={() => void loadOlder()} disabled={loadingOlder} data-testid="combat-log-older">
              {loadingOlder ? <Spinner className="h-4 w-4" /> : t('combatLog.loadOlder')}
            </button>
          )}
          {rounds.map((r) => (
            <div key={r}>
              <h3 className="sheet-label sticky top-0 bg-parchment-50/90 py-0.5 dark:bg-night-800/90">{t('combatLog.round', { round: r })}</h3>
              <ul className="space-y-1 text-sm">
                {items
                  .filter((i) => i.round === r)
                  .map((i) => (
                    <li key={i.entry?.id ?? i.roll!.id} className={`group flex gap-2 ${i.roll ? 'text-parchment-700 dark:text-parchment-400' : ''}`}>
                      <span className="w-11 shrink-0 text-xs tabular-nums opacity-70">{time(i.at)}</span>
                      <span className={`flex-1 ${i.entry?.kind === 'note' ? 'italic' : ''} ${i.entry?.kind === 'down' ? 'font-semibold text-red-800 dark:text-red-300' : ''} ${i.entry?.kind === 'turn' ? 'font-semibold' : ''}`}>
                        {i.roll && <Dices className="mr-1 inline h-3.5 w-3.5" />}
                        {i.entry ? logText(t, i.entry) : rollText(t, i.roll!)}
                        {i.entry?.kind === 'note' && i.entry.data.author && <span className="not-italic opacity-60"> – {i.entry.data.author}</span>}
                        {manage && i.entry?.secret && <VenetianMask className="ml-1 inline h-3.5 w-3.5 opacity-60" aria-label={t('combatLog.secretHint')} />}
                        {manage && i.entry?.hidden && !i.entry.secret && <span className="ml-1 text-xs opacity-60" title={t('combatLog.hiddenHint')}>👁</span>}
                        {i.roll?.visibility === 'dm' && <span className="ml-1 text-xs opacity-60">({t('combatLog.hiddenRoll')})</span>}
                      </span>
                      {manage && i.entry?.kind === 'note' && (
                        <button type="button" className="btn-icon h-6 w-6 opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => void api.deleteCombatLogEntry(encounterId, i.entry!.id).then(load)} aria-label={t('common.delete')}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
