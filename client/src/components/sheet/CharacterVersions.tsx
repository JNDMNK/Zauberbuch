import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, History, Save, Trash2 } from 'lucide-react';
import { ABILITIES, COIN_KEYS, type CharacterDto, type CharacterSheet, type CharacterVersionDto } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../Modal';
import { ConfirmDialog } from '../ConfirmDialog';
import { Spinner } from '../ui';

/** Unterschiede zwischen einer alten Fassung und dem aktuellen Bogen (wichtigste Felder) */
function diffSheets(t: (k: string, o?: Record<string, unknown>) => string, old: CharacterSheet, cur: CharacterSheet): [string, string, string][] {
  const out: [string, string, string][] = [];
  const add = (label: string, a: unknown, b: unknown) => {
    const x = String(a ?? '');
    const y = String(b ?? '');
    if (x !== y) out.push([label, x || '–', y || '–']);
  };
  add(t('sheet.characterName'), old.identity.name, cur.identity.name);
  add(t('sheet.classLevel'), old.identity.classLevel, cur.identity.classLevel);
  add(t('sheet.level'), old.identity.level, cur.identity.level);
  add(t('sheet.xp'), old.identity.xp, cur.identity.xp);
  for (const a of ABILITIES) add(t(`sheet.ability.${a}`), old.abilities[a], cur.abilities[a]);
  add(t('sheet.hpMax'), old.combat.hpMax, cur.combat.hpMax);
  add(t('sheet.hpCurrent'), old.combat.hpCurrent, cur.combat.hpCurrent);
  add(t('sheet.ac'), old.combat.ac, cur.combat.ac);
  add(t('versions.hitDice'), old.combat.hitDiceTotal, cur.combat.hitDiceTotal);
  add(t('versions.coins'), COIN_KEYS.map((k) => old.coins[k]).join(' / '), COIN_KEYS.map((k) => cur.coins[k]).join(' / '));
  const items = (s: CharacterSheet) => new Map(s.inventory.filter((i) => i.name.trim()).map((i) => [i.name.trim(), i.qty]));
  const io = items(old);
  const ic = items(cur);
  const gone = [...io.keys()].filter((n) => !ic.has(n));
  const added = [...ic.keys()].filter((n) => !io.has(n));
  if (gone.length || added.length) out.push([t('versions.items'), gone.join(', ') || '–', added.join(', ') || '–']);
  const spells = (s: CharacterSheet) => new Set(s.spellcasting.spells.filter((x) => x.name.trim()).map((x) => x.name.trim()));
  const so = spells(old);
  const sc = spells(cur);
  const sGone = [...so].filter((n) => !sc.has(n));
  const sAdded = [...sc].filter((n) => !so.has(n));
  if (sGone.length || sAdded.length) out.push([t('versions.spells'), sGone.join(', ') || '–', sAdded.join(', ') || '–']);
  const len = (s: CharacterSheet) => s.features.classFeatures.length + s.features.moreFeatures.length + s.features.racialTraits.length;
  if (len(old) !== len(cur)) out.push([t('versions.features'), t('versions.chars', { n: len(old) }), t('versions.chars', { n: len(cur) })]);
  return out;
}

/** Versionen eines Charakterbogens: ansehen, vergleichen, wiederherstellen, von Hand sichern */
export function CharacterVersions({ characterId, current, onRestored, onClose }: { characterId: string; current: CharacterSheet; onRestored: (c: CharacterDto) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const [list, setList] = useState<CharacterVersionDto[] | null>(null);
  const [open, setOpen] = useState<{ id: string; data: CharacterSheet | null } | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<CharacterVersionDto | null>(null);
  const load = () => api.characterVersions(characterId).then((r) => setList(r.versions), () => setList([]));
  useEffect(() => void load(), [characterId]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = async (v: CharacterVersionDto) => {
    if (open?.id === v.id) return setOpen(null);
    setOpen({ id: v.id, data: null });
    try {
      const r = await api.characterVersion(characterId, v.id);
      setOpen({ id: v.id, data: r.data });
    } catch (err) {
      toast.error(errorMessage(t, err));
      setOpen(null);
    }
  };
  const date = (iso: string) => new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <Modal open onClose={onClose} title={t('versions.title')} size="max-w-3xl">
      <div className="space-y-4">
        <p className="text-sm text-parchment-700 dark:text-parchment-400">{t('versions.hint')}</p>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await api.saveCharacterVersion(characterId, label.trim());
              setLabel('');
              toast.success(t('versions.saved'));
              await load();
            } catch (err) {
              toast.error(errorMessage(t, err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <input className="input min-w-[14rem] flex-1" value={label} maxLength={100} onChange={(e) => setLabel(e.target.value)} placeholder={t('versions.labelPlaceholder')} aria-label={t('versions.label')} />
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            {t('versions.saveNow')}
          </button>
        </form>
        {!list ? (
          <Spinner />
        ) : list.length === 0 ? (
          <p className="italic">{t('versions.empty')}</p>
        ) : (
          <ul className="divide-y divide-parchment-300/70 dark:divide-night-700">
            {list.map((v) => (
              <li key={v.id} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{date(v.createdAt)}</span>
                  <span className={`badge ${v.kind === 'manual' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' : v.kind === 'restore' ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200'}`}>{t(`versions.kinds.${v.kind}`)}</span>
                  {v.label && <span className="italic">„{v.label}“</span>}
                  <span className="text-xs text-parchment-700 dark:text-parchment-400">
                    {t('versions.summary', { level: v.summary.level, hp: v.summary.hpMax, xp: v.summary.xp.toLocaleString(i18n.language), items: v.summary.items, spells: v.summary.spells })}
                    {v.createdBy && ` · ${v.createdBy}`}
                  </span>
                  <span className="ml-auto flex gap-1">
                    <button type="button" className="btn-ghost !px-2 !py-0.5 text-sm" onClick={() => void toggle(v)} aria-expanded={open?.id === v.id}>
                      {open?.id === v.id ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      {t('versions.compare')}
                    </button>
                    <button type="button" className="btn-secondary !px-2 !py-0.5 text-sm" onClick={() => setConfirm(v)}>
                      <History className="h-4 w-4" />
                      {t('versions.restore')}
                    </button>
                    {v.kind === 'manual' && (
                      <button type="button" className="btn-icon h-8 w-8 text-red-700 dark:text-red-400" onClick={() => void api.deleteCharacterVersion(characterId, v.id).then(load)} aria-label={t('common.delete')} title={t('common.delete')}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </span>
                </div>
                {open?.id === v.id && (
                  <div className="mt-2 rounded-lg bg-parchment-100/70 p-3 text-sm dark:bg-night-900/60">
                    {!open.data ? (
                      <Spinner />
                    ) : (() => {
                      const d = diffSheets(t, open.data, current);
                      return d.length === 0 ? (
                        <p className="italic">{t('versions.noDiff')}</p>
                      ) : (
                        <table className="w-full">
                          <thead>
                            <tr className="text-left text-xs uppercase text-parchment-700 dark:text-parchment-400">
                              <th className="py-1 pr-2" />
                              <th className="py-1 pr-2">{t('versions.then')}</th>
                              <th className="py-1">{t('versions.now')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {d.map(([label, a, b]) => (
                              <tr key={label} className="border-t border-parchment-300/70 align-top dark:border-night-700">
                                <td className="py-1 pr-2 font-semibold">{label}</td>
                                <td className="py-1 pr-2 text-red-800 dark:text-red-300">{a}</td>
                                <td className="py-1 text-emerald-800 dark:text-emerald-300">{b}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      );
                    })()}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        title={t('versions.restoreTitle')}
        message={t('versions.restoreText', { date: confirm ? date(confirm.createdAt) : '' })}
        confirmLabel={t('versions.restore')}
        danger={false}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try {
            const r = await api.restoreCharacterVersion(characterId, confirm.id);
            toast.success(t('versions.restored'));
            onRestored(r.character);
          } catch (err) {
            toast.error(errorMessage(t, err));
          }
          setConfirm(null);
        }}
      />
    </Modal>
  );
}
