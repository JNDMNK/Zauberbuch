import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, Network, Plus, Trash2 } from 'lucide-react';
import { RELATION_TONES, type RelationDto, type RelationGraphDto, type RelationNodeDto, type RelationTone } from '@zauberbuch/shared';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useToast } from '../../context/ToastContext';
import { useLiveEvent } from '../../hooks/useLiveEvents';

const TONE_COLOR: Record<RelationTone, string> = { ally: '#0891b2', friend: '#16a34a', family: '#d97706', neutral: '#64748b', rival: '#ea580c', enemy: '#dc2626' };
const TONE_DASH: Partial<Record<RelationTone, string>> = { neutral: '6 5', rival: '10 5' };
const NODE_COLOR: Record<string, string> = { pc: '#2563eb', faction: '#7c3aed', friendly: '#16a34a', neutral: '#64748b', hostile: '#dc2626', unknown: '#a16207' };
const key = (n: { kind: string; id: string }) => `${n.kind}:${n.id}`;

/** Beziehungsnetz: Knoten im Kreis, Verbindungen farbig nach Art; Klick auf einen Knoten hebt seine Verbindungen hervor */
export function RelationsPanel({ storyId, readOnly }: { storyId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [g, setG] = useState<RelationGraphDto | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const load = useCallback(() => {
    api.relations(storyId).then(setG, () => setG(null));
  }, [storyId]);
  useEffect(load, [load]);
  useLiveEvent((e) => (e.type === 'relations' || e.type === 'npcs' || e.type === 'factions') && e.storyId === storyId, load);
  const manage = !!g?.canManage && !readOnly;
  const byKey = useMemo(() => new Map((g?.nodes ?? []).map((n) => [key(n), n])), [g]);
  const used = useMemo(() => {
    const ks = new Set<string>();
    for (const r of g?.relations ?? []) (ks.add(`${r.fromKind}:${r.fromId}`), ks.add(`${r.toKind}:${r.toId}`));
    return (g?.nodes ?? []).filter((n) => ks.has(key(n)));
  }, [g]);
  if (!g || (!manage && g.relations.length === 0) || g.nodes.length < 2) return null;
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      load();
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  };
  const name = (kind: string, id: string) => byKey.get(`${kind}:${id}`)?.name ?? '?';
  return (
    <section className="space-y-3" id="relations" data-testid="relations">
      <h2 className="flex items-center gap-2 border-b border-parchment-400/60 pb-1 font-display text-xl font-bold dark:border-night-700">
        <Network className="h-5 w-5" />
        {t('relations.title')}
      </h2>
      {used.length > 1 ? <Graph nodes={used} relations={g.relations} focus={focus} onFocus={setFocus} /> : <p className="text-sm italic">{t('relations.empty')}</p>}
      <Legend />
      {manage && <AddRelation nodes={g.nodes} onAdd={(input) => act(() => api.createRelation(storyId, input))} />}
      {manage && g.relations.length > 0 && (
        <ul className="divide-y divide-parchment-300 text-sm dark:divide-night-700" aria-label={t('relations.list')}>
          {g.relations.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 py-1.5" data-testid="relation-row">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TONE_COLOR[r.tone] }} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <strong>{name(r.fromKind, r.fromId)}</strong> – <strong>{name(r.toKind, r.toId)}</strong>
                <span className="text-parchment-700 dark:text-parchment-400">
                  {' '}
                  · {t(`relations.tones.${r.tone}`)}
                  {r.label && ` · ${r.label}`}
                </span>
              </span>
              <button type="button" className="btn-icon h-7 w-7" title={r.public ? t('relations.public') : t('relations.private')} aria-label={r.public ? t('relations.makePrivate') : t('relations.makePublic')} onClick={() => void act(() => api.updateRelation(r.id, { ...r, public: !r.public }))}>
                {r.public ? <Eye className="h-3.5 w-3.5 text-emerald-700" /> : <EyeOff className="h-3.5 w-3.5 opacity-60" />}
              </button>
              <button type="button" className="btn-icon h-7 w-7 text-red-700 dark:text-red-400" aria-label={t('common.delete')} onClick={() => void act(() => api.deleteRelation(r.id))}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Legend() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-parchment-700 dark:text-parchment-400">
      {RELATION_TONES.map((tone) => (
        <span key={tone} className="inline-flex items-center gap-1">
          <svg width="22" height="6" aria-hidden="true">
            <line x1="1" y1="3" x2="21" y2="3" stroke={TONE_COLOR[tone]} strokeWidth="3" strokeDasharray={TONE_DASH[tone]?.replace(/\d+/g, (n) => String(Math.ceil(Number(n) / 2)))} />
          </svg>
          {t(`relations.tones.${tone}`)}
        </span>
      ))}
      <span className="inline-flex items-center gap-1">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: NODE_COLOR.pc }} />
        {t('relations.kinds.pc')}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="h-2.5 w-2.5 rotate-45" style={{ background: NODE_COLOR.faction }} />
        {t('relations.kinds.faction')}
      </span>
    </div>
  );
}

function Graph({ nodes, relations, focus, onFocus }: { nodes: RelationNodeDto[]; relations: RelationDto[]; focus: string | null; onFocus: (k: string | null) => void }) {
  const { t } = useTranslation();
  const W = 820;
  const H = Math.max(380, Math.min(640, 200 + nodes.length * 22));
  const cx = W / 2, cy = H / 2;
  const rx = W / 2 - 110, ry = H / 2 - 55;
  const pos = new Map(nodes.map((n, i) => {
    const a = -Math.PI / 2 + (i / nodes.length) * Math.PI * 2;
    return [key(n), { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }];
  }));
  // mehrere Verbindungen zwischen demselben Paar: als Bögen nebeneinander
  const pairCount = new Map<string, number>();
  const edges = relations.map((r) => {
    const a = `${r.fromKind}:${r.fromId}`, b = `${r.toKind}:${r.toId}`;
    const pk = [a, b].sort().join('|');
    const i = pairCount.get(pk) ?? 0;
    pairCount.set(pk, i + 1);
    return { r, a, b, i };
  });
  const lit = (a: string, b: string) => !focus || focus === a || focus === b;
  return (
    <div className="parchment overflow-x-auto p-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto block w-full min-w-[520px] max-w-4xl [--relations-halo:#fdf8ee] dark:[--relations-halo:#1e1a26]" role="img" aria-label={t('relations.title')} onClick={() => onFocus(null)}>
        {edges.map(({ r, a, b, i }) => {
          const p = pos.get(a)!, q = pos.get(b)!;
          const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
          const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
          const off = i === 0 ? 0 : (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 34;
          const kx = mx - (dy / len) * off, ky = my + (dx / len) * off;
          const on = lit(a, b);
          return (
            <g key={r.id} opacity={on ? 1 : 0.12}>
              <path d={`M ${p.x} ${p.y} Q ${kx} ${ky} ${q.x} ${q.y}`} fill="none" stroke={TONE_COLOR[r.tone]} strokeWidth={focus && on ? 3.5 : 2.5} strokeDasharray={TONE_DASH[r.tone]} />
              {r.label && (
                <text x={(p.x + 2 * kx + q.x) / 4} y={(p.y + 2 * ky + q.y) / 4} textAnchor="middle" dominantBaseline="middle" fontSize="12" fill={TONE_COLOR[r.tone]} stroke="var(--relations-halo, #fdf8ee)" strokeWidth="4" paintOrder="stroke" fontWeight="600">
                  {r.label}
                </text>
              )}
            </g>
          );
        })}
        {nodes.map((n) => {
          const k = key(n), p = pos.get(k)!;
          const color = n.kind === 'npc' ? NODE_COLOR[n.attitude ?? 'unknown'] ?? NODE_COLOR.unknown : NODE_COLOR[n.kind];
          const on = !focus || focus === k || relations.some((r) => (`${r.fromKind}:${r.fromId}` === focus && `${r.toKind}:${r.toId}` === k) || (`${r.toKind}:${r.toId}` === focus && `${r.fromKind}:${r.fromId}` === k));
          return (
            <g key={k} transform={`translate(${p.x} ${p.y})`} opacity={on ? 1 : 0.3} className="cursor-pointer" onClick={(e) => (e.stopPropagation(), onFocus(focus === k ? null : k))} role="button" aria-label={`${t(`relations.kinds.${n.kind}`)}: ${n.name}`} aria-pressed={focus === k} data-testid="relation-node">
              {n.kind === 'faction' ? <rect x="-15" y="-15" width="30" height="30" transform="rotate(45)" fill={color} stroke="white" strokeWidth="3" /> : <circle r="17" fill={color} stroke={n.kind === 'pc' ? '#fde047' : 'white'} strokeWidth="3" />}
              <text y="5" textAnchor="middle" fontSize="13" fontWeight="700" fill="white" pointerEvents="none">
                {n.name.slice(0, 1).toUpperCase()}
              </text>
              <text y="36" textAnchor="middle" fontSize="13" fontWeight={focus === k ? 800 : 600} fill="currentColor" stroke="var(--relations-halo, #fdf8ee)" strokeWidth="4" paintOrder="stroke">
                {n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function AddRelation({ nodes, onAdd }: { nodes: RelationNodeDto[]; onAdd: (input: Omit<RelationDto, 'id'>) => Promise<void> }) {
  const { t } = useTranslation();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [tone, setTone] = useState<RelationTone>('ally');
  const [label, setLabel] = useState('');
  const [pub, setPub] = useState(false);
  const options = (
    <>
      <option value="">{t('relations.pick')}</option>
      {(['pc', 'faction', 'npc'] as const).map((kind) => {
        const list = nodes.filter((n) => n.kind === kind);
        return list.length ? (
          <optgroup key={kind} label={t(`relations.kindsPlural.${kind}`)}>
            {list.map((n) => (
              <option key={key(n)} value={key(n)}>
                {n.name}
              </option>
            ))}
          </optgroup>
        ) : null;
      })}
    </>
  );
  const split = (v: string) => {
    const [kind, ...rest] = v.split(':');
    return { kind: kind as RelationDto['fromKind'], id: rest.join(':') };
  };
  return (
    <form
      className="flex flex-wrap items-end gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (!from || !to || from === to) return;
        const a = split(from), b = split(to);
        void onAdd({ fromKind: a.kind, fromId: a.id, toKind: b.kind, toId: b.id, tone, label: label.trim(), public: pub }).then(() => (setLabel(''), setTo('')));
      }}
    >
      <label className="block">
        <span className="label">{t('relations.from')}</span>
        <select className="input !w-auto" value={from} onChange={(e) => setFrom(e.target.value)} required>
          {options}
        </select>
      </label>
      <label className="block">
        <span className="label">{t('relations.to')}</span>
        <select className="input !w-auto" value={to} onChange={(e) => setTo(e.target.value)} required>
          {options}
        </select>
      </label>
      <label className="block">
        <span className="label">{t('relations.tone')}</span>
        <select className="input !w-auto" value={tone} onChange={(e) => setTone(e.target.value as RelationTone)}>
          {RELATION_TONES.map((x) => (
            <option key={x} value={x}>
              {t(`relations.tones.${x}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="block min-w-[10rem] flex-1">
        <span className="label">{t('relations.label')}</span>
        <input className="input" value={label} maxLength={80} placeholder={t('relations.labelPlaceholder')} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label className="flex items-center gap-1.5 pb-2">
        <input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} />
        {t('relations.visible')}
      </label>
      <button type="submit" className="btn-secondary" disabled={!from || !to || from === to}>
        <Plus className="h-4 w-4" />
        {t('relations.add')}
      </button>
    </form>
  );
}
