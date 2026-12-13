import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { WikiEntryDto, WikiLevelFeature, WikiTrait } from '@zauberbuch/shared';
import { Markdown } from '../Markdown';
import { SourceBadge } from '../sources/SourceFields';
import { LinkedText } from './WikiLinks';
import { ClassSpells, useSpellClass } from './ClassSpells';
import { useActiveStory } from '../../hooks/useActiveStory';
import { resolveCaster } from '../../lib/levelUp';

/** Zeile „Bezeichnung: Wert“ (leere Werte werden ausgelassen) */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (children === '' || children === null || children === undefined) return null;
  return (
    <p className="leading-snug">
      <span className="font-semibold text-parchment-900 dark:text-parchment-200">{label}:</span> {children}
    </p>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="border-b border-parchment-400/70 pb-1 font-display text-xl font-bold dark:border-night-700">{title}</h3>
      {children}
    </section>
  );
}

function Traits({ list, selfKey }: { list: WikiTrait[]; selfKey: string }) {
  return (
    <div className="space-y-2">
      {list.map((f, i) => (
        <Markdown links selfKey={selfKey} key={i} className="!space-y-1 break-words">
          {f.name ? `***${f.name.replace(/\*/g, '')}.*** ${f.text}` : f.text}
        </Markdown>
      ))}
    </div>
  );
}

function LevelFeatures({ list, selfKey }: { list: WikiLevelFeature[]; selfKey: string }) {
  const { t } = useTranslation();
  return (
    <ol className="space-y-2">
      {list.map((f, i) => (
        <li key={i} className="flex gap-3">
          <span
            className="mt-0.5 flex h-7 min-w-[2.75rem] shrink-0 items-center justify-center rounded-full border border-parchment-500 px-2 font-display text-xs font-bold tabular-nums dark:border-night-700"
            title={t('wiki.level')}
          >
            {t('wiki.levelShort', { n: f.level })}
          </span>
          <Markdown links selfKey={selfKey} className="!space-y-1 min-w-0 flex-1 break-words">
            {f.name ? `**${f.name.replace(/\*/g, '')}.** ${f.text}` : f.text}
          </Markdown>
        </li>
      ))}
    </ol>
  );
}

/** Zauberwirken einer Klasse: Art, Attribut und Zauberplätze je Stufe */
function SlotTable({ caster }: { caster: ReturnType<typeof resolveCaster> }) {
  const { t } = useTranslation();
  const rows = Array.from({ length: 20 }, (_, i) => caster.slots(i + 1) ?? []);
  const maxGrade = caster.type ? Math.max(1, ...rows.map((r) => r.reduce((m, v, i) => (v > 0 ? i + 1 : m), 0))) : 0;
  const cantrips = Array.from({ length: 20 }, (_, i) => caster.cantrips(i + 1));
  const showCantrips = cantrips.some((v) => (v ?? 0) > 0);
  return (
    <div className="space-y-2">
      {caster.type && (
        <p className="text-sm">
          <span className="font-semibold">{t('wiki.class.casterType')}:</span> {t(`wiki.class.casterTypes.${caster.type}`)}
          {caster.ability && (
            <>
              {' · '}
              <span className="font-semibold">{t('sheet.spellAbility')}:</span> {t(`sheet.ability.${caster.ability}`)}
            </>
          )}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[22rem] text-center text-sm tabular-nums">
          <thead>
            <tr className="text-xs text-parchment-700 dark:text-parchment-400">
              <th className="py-1 text-left font-semibold">{t('wiki.level')}</th>
              {showCantrips && <th className="py-1 font-semibold">{t('sheet.cantrips')}</th>}
              {caster.extras.map((c, k) => (
                <th key={`x${k}`} className="py-1 font-semibold">
                  {c.name}
                </th>
              ))}
              {Array.from({ length: maxGrade }, (_, g) => (
                <th key={g} className="py-1 font-semibold">
                  {t('spell.levelOrdinal', { level: g + 1 })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-parchment-300/70 dark:border-night-700">
                <td className="py-0.5 text-left font-semibold">{i + 1}</td>
                {showCantrips && <td>{cantrips[i] || '–'}</td>}
                {caster.extras.map((c, k) => (
                  <td key={`x${k}`}>{c.values[i] || '–'}</td>
                ))}
                {Array.from({ length: maxGrade }, (_, g) => (
                  <td key={g} className={r[g] ? '' : 'text-parchment-400 dark:text-night-700'}>
                    {r[g] || '–'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Vollständige Ansicht eines Wiki-Eintrags (Volk oder Klasse) */
export function WikiDetail({ entry, findEntry, onOpen }: { entry: WikiEntryDto; findEntry?: (kind: WikiEntryDto['kind'], name: string) => WikiEntryDto | undefined; onOpen?: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const selfKey = `e-${entry.id}`;
  // Geschichten-Ansicht: Unterklassen aus anderen Quellen ausblenden
  const { allowed, restricted } = useActiveStory();
  const subclasses = entry.kind === 'class' ? entry.data.subclasses.filter((s) => allowed(s.sourceId ?? entry.sourceId)) : [];
  const hiddenSubclasses = entry.kind === 'class' ? entry.data.subclasses.length - subclasses.length : 0;
  const spellClass = useSpellClass(entry.kind === 'class' ? entry.name : '');
  const caster = entry.kind === 'class' ? resolveCaster(entry, spellClass) : null;
  return (
    <div className="space-y-5">
      <SourceBadge sourceId={entry.sourceId} full className="!text-sm" />
      {entry.summary && <p className="text-lg italic">{entry.summary}</p>}
      {entry.description && (
        <Markdown links selfKey={selfKey} className="break-words">
          {entry.description}
        </Markdown>
      )}

      {entry.kind === 'race' ? (
        <>
          <Section title={t('wiki.race.traitsTitle')}>
            <div className="space-y-1">
              <Fact label={t('wiki.race.abilityIncrease')}>{entry.data.abilityIncrease}</Fact>
              <Fact label={t('wiki.race.age')}>{entry.data.age}</Fact>
              <Fact label={t('wiki.race.alignment')}>{entry.data.alignment}</Fact>
              <Fact label={t('wiki.race.size')}>{entry.data.size}</Fact>
              <Fact label={t('wiki.race.speed')}>{entry.data.speed}</Fact>
              <Fact label={t('wiki.race.languages')}>{entry.data.languages ? <LinkedText text={entry.data.languages} selfKey={selfKey} /> : ''}</Fact>
            </div>
            {entry.data.traits.length > 0 && <Traits selfKey={selfKey} list={entry.data.traits} />}
          </Section>
          {entry.data.subraces.length > 0 && (
            <Section title={t('wiki.race.subraces')}>
              {entry.data.subraces.map((s, i) => (
                <div key={i} className="space-y-2 rounded-lg bg-parchment-200/40 p-3 dark:bg-night-900/40">
                  <h4 className="font-display text-lg font-bold">{s.name}</h4>
                  <Fact label={t('wiki.race.abilityIncrease')}>{s.abilityIncrease}</Fact>
                  {s.description && (
                    <Markdown links selfKey={selfKey} className="break-words">
                      {s.description}
                    </Markdown>
                  )}
                  {s.traits.length > 0 && <Traits selfKey={selfKey} list={s.traits} />}
                </div>
              ))}
            </Section>
          )}
        </>
      ) : entry.kind === 'class' ? (
        <>
          <Section title={t('wiki.class.hitPoints')}>
            <div className="space-y-1">
              <Fact label={t('wiki.class.hitDie')}>{entry.data.hitDie ? `1${entry.data.hitDie.replace('d', 'W')}` : ''}</Fact>
              <Fact label={t('wiki.class.hpFirst')}>{entry.data.hpFirst}</Fact>
              <Fact label={t('wiki.class.hpHigher')}>{entry.data.hpHigher}</Fact>
              <Fact label={t('wiki.class.primaryAbility')}>{entry.data.primaryAbility}</Fact>
            </div>
          </Section>
          <Section title={t('wiki.class.proficiencies')}>
            <div className="space-y-1">
              <Fact label={t('wiki.class.armor')}>{entry.data.armor ? <LinkedText text={entry.data.armor} selfKey={selfKey} /> : ''}</Fact>
              <Fact label={t('wiki.class.weapons')}>{entry.data.weapons ? <LinkedText text={entry.data.weapons} selfKey={selfKey} /> : ''}</Fact>
              <Fact label={t('wiki.class.tools')}>{entry.data.tools ? <LinkedText text={entry.data.tools} selfKey={selfKey} /> : ''}</Fact>
              <Fact label={t('wiki.class.saves')}>{entry.data.saves}</Fact>
              <Fact label={t('wiki.class.skills')}>{entry.data.skills}</Fact>
            </div>
          </Section>
          {entry.data.equipment && (
            <Section title={t('wiki.class.equipment')}>
              <Markdown links selfKey={selfKey} className="break-words">
                {entry.data.equipment}
              </Markdown>
            </Section>
          )}
          {entry.data.spellcasting && (
            <Section title={t('wiki.class.spellcasting')}>
              <Markdown links selfKey={selfKey} className="break-words">
                {entry.data.spellcasting}
              </Markdown>
            </Section>
          )}
          {caster && (caster.type || caster.extras.length > 0 || Array.from({ length: 20 }, (_, i) => caster.cantrips(i + 1) ?? 0).some((v) => v > 0)) && (
            <Section title={caster.type ? t('wiki.class.casting') : t('wiki.class.classTable')}>
              <SlotTable caster={caster} />
            </Section>
          )}
          <ClassSpells lists={caster?.lists ?? []} wikiClassId={entry.id} wrap={(content) => <Section title={t('wiki.class.spellList')}>{content}</Section>} />
          {entry.data.features.length > 0 && (
            <Section title={t('wiki.class.features')}>
              <LevelFeatures selfKey={selfKey} list={entry.data.features} />
            </Section>
          )}
          {(subclasses.length > 0 || hiddenSubclasses > 0) && (
            <Section title={entry.data.subclassTitle || t('wiki.class.subclasses')}>
              {restricted && hiddenSubclasses > 0 && <p className="text-sm italic text-parchment-700 dark:text-parchment-400">{t('storySources.hiddenSubclasses', { count: hiddenSubclasses })}</p>}
              {subclasses.map((s, i) => (
                <div key={i} className="space-y-2 rounded-lg bg-parchment-200/40 p-3 dark:bg-night-900/40">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <h4 className="font-display text-lg font-bold">{s.name}</h4>
                    <SourceBadge sourceId={s.sourceId} full />
                  </div>
                  {s.description && (
                    <Markdown links selfKey={selfKey} className="break-words">
                      {s.description}
                    </Markdown>
                  )}
                  {s.features.length > 0 && <LevelFeatures selfKey={selfKey} list={s.features} />}
                </div>
              ))}
            </Section>
          )}
        </>
      ) : entry.kind === 'god' ? (
        <Section title={t('wiki.god.title')}>
          <div className="space-y-1">
            <Fact label={t('wiki.god.pantheon')}>{entry.data.pantheon}</Fact>
            <Fact label={t('wiki.god.alignment')}>{entry.data.alignment ? t(`wiki.god.alignments.${entry.data.alignment}`) : ''}</Fact>
            <Fact label={t('wiki.god.domains')}>{entry.data.domains}</Fact>
            <Fact label={t('wiki.god.symbol')}>{entry.data.symbol}</Fact>
          </div>
        </Section>
      ) : entry.kind === 'rule' ? (
        (entry.data.category || entry.data.condition) && (
          <div className="flex flex-wrap gap-1.5">
            {entry.data.category && <span className="badge bg-parchment-200 text-parchment-900 dark:bg-night-700 dark:text-parchment-200">{t(`wiki.rule.categories.${entry.data.category}`)}</span>}
            {entry.data.condition && (
              <span className="badge bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200">{t('wiki.rule.inCombat', { name: t(`combat.conditions.${entry.data.condition}`) })}</span>
            )}
          </div>
        )
      ) : entry.kind === 'language' ? (
        <Section title={t('wiki.language.title')}>
          <div className="space-y-1">
            <Fact label={t('wiki.language.type')}>{entry.data.type ? t(`wiki.language.types.${entry.data.type}`) : ''}</Fact>
            <Fact label={t('wiki.language.speakers')}>{entry.data.speakers}</Fact>
            <Fact label={t('wiki.language.script')}>{entry.data.script}</Fact>
          </div>
        </Section>
      ) : entry.kind === 'feat' ? (
        <Section title={t('wiki.feat.title')}>
          <div className="space-y-1">
            <Fact label={t('wiki.feat.category')}>{entry.data.category ? t(`wiki.feat.categories.${entry.data.category}`) : ''}</Fact>
            <Fact label={t('wiki.feat.prerequisite')}>{entry.data.prerequisite ? <LinkedText text={entry.data.prerequisite} selfKey={selfKey} /> : t('wiki.feat.none')}</Fact>
            <Fact label={t('wiki.race.abilityIncrease')}>{entry.data.abilityIncrease}</Fact>
            {entry.data.repeatable && <Fact label={t('wiki.feat.repeatable')}>{t('wiki.feat.repeatableText')}</Fact>}
          </div>
          {entry.data.benefits && (
            <Markdown links selfKey={selfKey} className="break-words">
              {entry.data.benefits}
            </Markdown>
          )}
        </Section>
      ) : (
        <>
          {(entry.data.abilityScores.length > 0 || entry.data.feat) && (
            <Section title={t('wiki.background.abilityAndFeat')}>
              <div className="space-y-1">
                <Fact label={t('wiki.background.abilityScores')}>{entry.data.abilityScores.map((a) => t(`sheet.ability.${a}`)).join(', ')}</Fact>
                {entry.data.feat && (
                  <Fact label={t('wiki.background.feat')}>
                    {(() => {
                      const feat = findEntry?.('feat', entry.data.feat);
                      return feat && onOpen ? (
                        <button type="button" className="font-semibold underline decoration-dotted underline-offset-2 hover:decoration-solid" onClick={() => onOpen(feat.id)}>
                          {entry.data.feat}
                        </button>
                      ) : (
                        entry.data.feat
                      );
                    })()}
                  </Fact>
                )}
              </div>
            </Section>
          )}
          <Section title={t('wiki.background.proficiencies')}>
            <div className="space-y-1">
              <Fact label={t('wiki.background.skills')}>{entry.data.skills}</Fact>
              <Fact label={t('wiki.background.tools')}>{entry.data.tools ? <LinkedText text={entry.data.tools} selfKey={selfKey} /> : ''}</Fact>
              <Fact label={t('wiki.background.languages')}>{entry.data.languages ? <LinkedText text={entry.data.languages} selfKey={selfKey} /> : ''}</Fact>
            </div>
          </Section>
          {entry.data.equipment && (
            <Section title={t('wiki.class.equipment')}>
              <Markdown links selfKey={selfKey} className="break-words">
                {entry.data.equipment}
              </Markdown>
            </Section>
          )}
          {(entry.data.feature.name || entry.data.feature.text) && (
            <Section title={`${t('wiki.background.feature')}: ${entry.data.feature.name}`}>
              <Markdown links selfKey={selfKey} className="break-words">
                {entry.data.feature.text}
              </Markdown>
            </Section>
          )}
          {(['personalityTraits', 'ideals', 'bonds', 'flaws'] as const).some((k) => entry.data[k].length > 0) && (
            <Section title={t('wiki.background.characteristics')}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {(
                  [
                    ['personalityTraits', 8],
                    ['ideals', 6],
                    ['bonds', 6],
                    ['flaws', 6],
                  ] as const
                ).map(([k]) =>
                  entry.data[k].length === 0 ? null : (
                    <div key={k}>
                      <h4 className="font-display font-bold">{t(`wiki.background.${k}`)}</h4>
                      <table className="mt-1 w-full text-sm">
                        <thead>
                          <tr className="text-left text-xs text-parchment-700 dark:text-parchment-400">
                            <th className="w-10 pb-1 font-semibold">{`W${entry.data[k].length}`}</th>
                            <th className="pb-1 font-semibold">{t(`wiki.background.${k}One`)}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {entry.data[k].map((line, i) => (
                            <tr key={i} className="border-t border-parchment-300/70 align-top dark:border-night-700">
                              <td className="py-1 font-semibold tabular-nums">{i + 1}</td>
                              <td className="py-1">
                                <Markdown links selfKey={selfKey} className="!space-y-0">
                                  {line}
                                </Markdown>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ),
                )}
              </div>
            </Section>
          )}
        </>
      )}
      <p className="text-xs text-parchment-700 dark:text-parchment-400">
        {entry.updatedBy ? t('wiki.updated', { date: new Date(entry.updatedAt).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }), user: entry.updatedBy }) : t('wiki.srdNote')}
      </p>
    </div>
  );
}
