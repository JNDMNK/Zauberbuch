import { beforeEach, describe, expect, it } from 'vitest';
import { areaMask, computeSightArea, computeVisibility, decodeFog, emptyPlan, planGrid, spellRounds, spellSight, templateCells, templatePath, veilOf, zoneCells, zoneOutline, FOG_SUB, type StoryMapDto } from '@zauberbuch/shared';
import { CSRF, createUser, prisma, resetDb } from './helpers';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const g = planGrid(emptyPlan(20, 10));
const at = (i: number, j: number) => ({ x: (i + 0.5) / 20, y: (j + 0.5) / 10 });
/** Kugel um eine Rasterkreuzung */
const ball = (i: number, j: number, size = 3) => ({ shape: 'sphere' as const, size, ox: i / 20, oy: j / 10, tx: i / 20, ty: j / 10 });
const cell = (i: number, j: number) => j * 20 + i;

describe('Zauberflächen: Regeln', () => {
  const eye = (i: number, j: number, darkvision = 0) => [{ ...at(i, j), darkvision }];

  it('Nebel: niemand sieht hinein, hindurch oder heraus, auch nicht mit Dunkelsicht', () => {
    const veil = veilOf(g, [ball(10, 5)]);
    for (const [light, dv] of [['bright', 0], ['dark', 60]] as const) {
      const out = computeVisibility(g, [], light, eye(2, 5, dv), [], null, null, veil);
      expect(out[cell(7, 5)]).toBe(true);
      for (const n of veil!.cells) expect(out[n]).toBe(false);
      expect(out[cell(14, 5)]).toBe(false);
      expect(out[cell(10, 0)]).toBe(true);
      // mitten darin: nur das eigene Feld
      const inside = computeVisibility(g, [], light, eye(10, 5, dv), [], null, null, veil);
      expect(inside.flatMap((v, n) => (v ? [n] : []))).toEqual([cell(10, 5)]);
    }
  });

  it('das Bild zeigt dieselbe Sicht wie die Felder', () => {
    for (const zn of [ball(10, 5, 4.5), { shape: 'cube' as const, size: 4.5, ox: 0.4, oy: 0.3, tx: 1, ty: 1 }, { shape: 'cone' as const, size: 9, ox: 0.4, oy: 0.5, tx: 0.9, ty: 0.6 }]) {
      const veil = veilOf(g, [zn]);
      for (const [x, y] of [[2, 5], [10, 5], [19, 0]]) {
        const args = [g, [], 'bright', eye(x, y), [], null, null, veil] as Parameters<typeof computeVisibility>;
        const cells = computeVisibility(...args), mask = areaMask(g, computeSightArea(...args));
        const shown = (n: number) => mask[((Math.floor(n / 20) * FOG_SUB + 4) * 20 + (n % 20)) * FOG_SUB + 4] === 1;
        // höchstens am Rand dürfen sich beide unterscheiden
        const off = cells.flatMap((v, n) => (v !== shown(n) ? [n] : []));
        expect(off.length, `${zn.shape} von ${x},${y}: ${off}`).toBeLessThanOrEqual(6);
      }
    }
  });

  it('Umriss und getroffene Felder passen zusammen', () => {
    const inside = (pts: { x: number; y: number }[], x: number, y: number) => pts.reduce((v, a, k) => { const b = pts[(k + 1) % pts.length]; return a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x ? !v : v; }, false);
    for (const shape of ['sphere', 'cone', 'line', 'cube'] as const) {
      // der Würfel beginnt an einer Rasterkreuzung
      const zn = { shape, size: 6, ...(shape === 'cube' ? { ox: 0.45, oy: 0.4 } : { ox: 9.5 / 20, oy: 0.45 }), tx: 15.2 / 20, ty: 0.71 };
      expect(templatePath(g, shape, { x: zn.ox, y: zn.oy }, { x: zn.tx, y: zn.ty }, 6)).toMatch(/^M/);
      const pts = zoneOutline(g, zn);
      const cells = Array.from({ length: 200 }, (_, n) => n).filter((n) => inside(pts, (n % 20) + 0.5, Math.floor(n / 20) + 0.5));
      const hit = zoneCells(g, zn);
      expect(hit).toEqual(templateCells(g, shape, { x: zn.ox, y: zn.oy }, { x: zn.tx, y: zn.ty }, 6));
      expect(cells.filter((n) => !hit.has(n)).length + [...hit].filter((n) => !cells.includes(n)).length, shape).toBeLessThanOrEqual(shape === 'sphere' ? 4 : 2);
    }
  });

  it('Dauer und Sicht aus dem Zauber', () => {
    expect(spellRounds('Konzentration, bis zu 1 Minute')).toBe(10);
    expect(spellRounds('1 Runde')).toBe(1);
    expect(spellRounds(null, 'Concentration, up to 10 minutes')).toBe(100);
    expect(spellRounds('Konzentration, bis zu 1 Stunde')).toBeNull();
    expect(spellRounds('Sofort')).toBeNull();
    expect(spellSight(['Dunkelheit'], [])).toBe('dark');
    expect(spellSight([null, 'Fog Cloud'], [])).toBe('fog');
    expect(spellSight(['Schneesturm'], [null, 'The area is heavily obscured.'])).toBe('fog');
    expect(spellSight(['Dunkelsicht', 'Darkvision'], ['Du siehst im Dunkeln.'])).toBe('clear');
  });
});

describe('Zauberflächen auf der Karte', () => {
  beforeEach(resetDb);

  async function setup() {
    const dm = await createUser('meister', 'dungeonmaster'), frodo = await createUser('frodo'), sam = await createUser('sam');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id, sam.user.id] })).body.story;
    const fc = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo', storyId: story.id })).body.character;
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: PNG })).body;
    const mk = async (name: string): Promise<StoryMapDto> => (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name, imageUrl: url, cols: 20, rows: 10 })).body.map;
    const m = await mk('Feld');
    await dm.agent.put(`/api/maps/${m.id}`).set(CSRF).send({
      shown: true, fogEnabled: true, autoFog: true,
      tokens: [{ id: 'f', ...at(2, 5), label: 'Frodo', characterId: fc.id }, { id: 'ork', ...at(15, 5), label: 'Ork' }, { id: 'spion', ...at(5, 2), label: 'Spion', visible: false }],
    });
    const view = async (u: typeof dm, id = m.id): Promise<StoryMapDto> => (await u.agent.get(`/api/maps/stories/${story.id}`)).body.maps.find((x: StoryMapDto) => x.id === id);
    const share = (u: typeof dm, body: object) => u.agent.post(`/api/maps/${m.id}/templates`).set(CSRF).send(body);
    const names = (x: StoryMapDto) => x.tokens.map((t) => t.label);
    return { dm, frodo, sam, story, fc, m, mk, view, share, names };
  }
  type S = Awaited<ReturnType<typeof setup>>;
  /** Kampf mit drei Gegnern auf der Karte; Initiative 20, 10, 5 */
  async function fight({ dm, story, m }: S) {
    const enc = (await dm.agent.post('/api/combat/encounters').set(CSRF).send({ storyId: story.id, name: 'Kampf' })).body.encounter;
    for (const [name, initiative] of [['A', 20], ['B', 10], ['C', 5]] as const) {
      const r = await dm.agent.post(`/api/combat/encounters/${enc.id}/monsters`).set(CSRF).send({ name, hpMax: 10 });
      const c = r.body.encounter.combatants.find((x: { name: string }) => x.name === name);
      await dm.agent.patch(`/api/combat/combatants/${c.id}`).set(CSRF).send({ initiative });
    }
    await dm.agent.patch(`/api/combat/encounters/${enc.id}`).set(CSRF).send({ mapId: m.id });
    const turn = (direction = 1) => dm.agent.post(`/api/combat/encounters/${enc.id}/turn`).set(CSRF).send({ direction });
    return { id: enc.id as string, turn };
  }

  it('Nebelwolke verdeckt den Ork und gibt ihn wieder frei; ohne Angaben bleibt alles wie früher', async () => {
    const s = await setup();
    expect(s.names(await s.view(s.frodo))).toContain('Ork');
    const plain = (await s.share(s.frodo, ball(10, 5))).body.map.templates[0];
    expect(plain).toMatchObject({ rounds: null, follow: null, sight: 'clear' });
    expect(plain).not.toHaveProperty('anchor');
    expect(s.names(await s.view(s.frodo))).toContain('Ork');
    const r = await s.dm.agent.put(`/api/maps/${s.m.id}/templates/${plain.id}`).set(CSRF).send({ sight: 'fog' });
    expect(r.body.map.templates[0]).toMatchObject({ sight: 'fog', label: '', rounds: null });
    const p = await s.view(s.frodo);
    expect(s.names(p)).not.toContain('Ork');
    expect(decodeFog(p.visible, 200)[cell(15, 5)]).toBe(false);
    const sight = (await s.dm.agent.get(`/api/maps/${s.m.id}/sight?from=f&to=ork`)).body.sight;
    expect(sight.forth).toMatchObject({ sees: false, blockedBy: 'zone' });
    expect((await s.sam.agent.put(`/api/maps/${s.m.id}/templates/${plain.id}`).set(CSRF).send({ sight: 'clear' })).status).toBe(403);
    await s.frodo.agent.delete(`/api/maps/${s.m.id}/templates/${plain.id}`).set(CSRF);
    expect(s.names(await s.view(s.frodo))).toContain('Ork');
  });

  it('Einträge aus früheren Versionen gelten weiter', async () => {
    const s = await setup();
    await prisma.storyMap.update({ where: { id: s.m.id }, data: { templates: JSON.stringify([{ id: 'alt', ...ball(10, 5), label: 'Feuerball', by: s.frodo.user.id, byName: 'frodo' }]) } });
    expect((await s.view(s.sam)).templates).toEqual([{ id: 'alt', ...ball(10, 5), label: 'Feuerball', by: s.frodo.user.id, byName: 'frodo', rounds: null, follow: null, sight: 'clear' }]);
  });

  it('Dunkelheit löscht eine Laterne, Nebel nicht', async () => {
    const s = await setup();
    await s.dm.agent.put(`/api/maps/${s.m.id}`).set(CSRF).send({ lighting: 'dark', lights: [{ id: 'l', ...at(14, 5), bright: 3 }] });
    expect(s.names(await s.view(s.frodo))).toContain('Ork');
    const zn = (await s.share(s.dm, { ...ball(14, 2, 6), sight: 'dark' })).body.map;
    expect(zn.glows).toEqual([]);
    expect(s.names(await s.view(s.frodo))).not.toContain('Ork');
  });

  it('wandert mit der Figur; Spieler heften nur an Sichtbares', async () => {
    const s = await setup();
    expect((await s.share(s.frodo, { ...ball(3, 3), follow: 'spion' })).status).toBe(404);
    const z = (await s.share(s.frodo, { ...ball(3, 3), follow: 'f' })).body.map.templates[0];
    expect([z.ox, z.oy]).toEqual([at(2, 5).x, at(2, 5).y]);
    await s.frodo.agent.put(`/api/maps/${s.m.id}/tokens/f`).set(CSRF).send(at(6, 7));
    const t = (await s.view(s.frodo)).templates[0];
    expect(t.ox).toBeCloseTo(at(6, 7).x);
    expect(t.oy).toBeCloseTo(at(6, 7).y);
    // lösen: bleibt, wo sie gerade ist
    await s.frodo.agent.put(`/api/maps/${s.m.id}/templates/${z.id}`).set(CSRF).send({ follow: null });
    await s.frodo.agent.put(`/api/maps/${s.m.id}/tokens/f`).set(CSRF).send(at(1, 1));
    const still = (await s.view(s.frodo)).templates[0];
    expect(still.follow).toBeNull();
    expect(still.ox).toBeCloseTo(at(6, 7).x);
  });

  it('verborgene Figur: Spieler erfahren nichts von ihrer Fläche, auch nicht durch fehlende Sicht', async () => {
    const s = await setup();
    await s.share(s.dm, { ...ball(5, 2), follow: 'spion', sight: 'dark' });
    const before = await s.view(s.frodo);
    expect(before.templates).toEqual([]);
    expect(decodeFog(before.visible, 200)[cell(5, 2)]).toBe(true);
    const tokens = (await s.view(s.dm)).tokens.map(({ mine: _m, portraitUrl: _p, ...t }) => ({ ...t, visible: true }));
    await s.dm.agent.put(`/api/maps/${s.m.id}`).set(CSRF).send({ tokens });
    const after = await s.view(s.frodo);
    // die Dunkelheit ist zu sehen, wer darin steht, nicht
    expect(after.templates).toHaveLength(1);
    expect(after.templates[0].follow).toBeNull();
    expect(s.names(after)).not.toContain('Spion');
  });

  it('wandernde Fläche hinter einer Mauer verrät ihre Figur nicht', async () => {
    const s = await setup();
    await s.dm.agent.put(`/api/maps/${s.m.id}`).set(CSRF).send({ walls: [{ id: 'w', x1: 0.5, y1: 0, x2: 0.5, y2: 1, kind: 'wall' }] });
    await s.share(s.dm, { ...ball(15, 5), follow: 'ork' });
    expect((await s.view(s.frodo)).templates).toEqual([]);
    expect((await s.view(s.dm)).templates).toHaveLength(1);
  });

  it('Dauer: zählt zu Beginn des Zugs, in dem sie entstand; Protokoll, Rückgängig, Kampfende', async () => {
    const s = await setup();
    const e = await fight(s);
    await e.turn(); // A
    await e.turn(); // B
    await s.share(s.dm, { ...ball(10, 5), label: 'Nebelwolke', rounds: 2, sight: 'fog' });
    await s.share(s.dm, { ...ball(3, 8), label: 'Ewig' });
    const left = async () => Object.fromEntries((await s.view(s.dm)).templates.map((x) => [x.label, x.rounds]));
    await e.turn(); // C
    await e.turn(); // A, neue Runde
    expect(await left()).toEqual({ Nebelwolke: 2, Ewig: null });
    await e.turn(); // B
    expect(await left()).toEqual({ Nebelwolke: 1, Ewig: null });
    await e.turn();
    await e.turn();
    expect(s.names(await s.view(s.frodo))).not.toContain('Ork');
    const r = await e.turn(); // B: abgelaufen
    expect(r.body.notices).toContainEqual({ type: 'zoneExpired', name: 'Nebelwolke', shape: 'sphere' });
    expect(await left()).toEqual({ Ewig: null });
    expect(s.names(await s.view(s.frodo))).toContain('Ork');
    const log = (await s.frodo.agent.get(`/api/combat/encounters/${e.id}/log`)).body;
    expect(JSON.stringify(log)).toContain('zone_expired');
    // zurücknehmen bringt die Fläche mit ihrer letzten Runde wieder
    const undo = async () => {
      const { undo: u } = (await s.dm.agent.get(`/api/combat/encounters/${e.id}`)).body.encounter;
      expect((await s.dm.agent.post(`/api/combat/encounters/${e.id}/undo/${u.id}`).set(CSRF)).status).toBe(200);
    };
    await undo();
    expect(await left()).toEqual({ Nebelwolke: 1, Ewig: null });
    await s.dm.agent.patch(`/api/combat/encounters/${e.id}`).set(CSRF).send({ ended: true });
    expect(await left()).toEqual({ Ewig: null });
    await undo();
    expect(await left()).toEqual({ Nebelwolke: 1, Ewig: null });
  });

  it('ist der Zaubernde besiegt oder fort, läuft die Dauer trotzdem ab', async () => {
    const s = await setup();
    const e = await fight(s);
    await e.turn();
    await e.turn(); // B
    await s.share(s.dm, { ...ball(10, 5), label: 'Wolke', rounds: 2 });
    const b = (await s.dm.agent.get(`/api/combat/encounters/${e.id}`)).body.encounter.combatants.find((c: { name: string }) => c.name === 'B');
    await s.dm.agent.post(`/api/combat/combatants/${b.id}/hp`).set(CSRF).send({ delta: -10 });
    for (let n = 0; n < 3; n++) await e.turn(); // C, A, an B vorbei zu C
    expect((await s.view(s.dm)).templates[0].rounds).toBe(1);
    await s.dm.agent.delete(`/api/combat/combatants/${b.id}`).set(CSRF);
    await e.turn(); // neue Runde
    expect((await s.view(s.dm)).templates).toEqual([]);
  });

  it('entfernter Teilnehmer: seine wandernde Fläche geht mit und kommt beim Zurücknehmen wieder', async () => {
    const s = await setup();
    const e = await fight(s);
    const tk = (await s.view(s.dm)).tokens.find((t) => t.label === 'A')!;
    await s.share(s.dm, { ...ball(1, 1), follow: tk.id });
    await s.dm.agent.delete(`/api/combat/combatants/${tk.combatantId}`).set(CSRF);
    expect((await s.view(s.dm)).templates).toEqual([]);
    const { undo } = (await s.dm.agent.get(`/api/combat/encounters/${e.id}`)).body.encounter;
    await s.dm.agent.post(`/api/combat/encounters/${e.id}/undo/${undo.id}`).set(CSRF);
    const [z] = (await s.view(s.dm)).templates;
    expect(z.ox).toBeCloseTo(tk.x);
  });

  it('reist mit ihrer Figur auf die nächste Karte', async () => {
    const s = await setup();
    const cellar = await s.mk('Keller');
    await s.dm.agent.put(`/api/maps/${s.m.id}`).set(CSRF).send({ links: [{ id: 't', ...at(1, 1), targetMapId: cellar.id, tx: 0.5, ty: 0.5 }] });
    await s.share(s.frodo, { ...ball(3, 3), label: 'Geister', follow: 'f' });
    await s.share(s.frodo, { ...ball(9, 3), label: 'Liegt' });
    await s.dm.agent.post(`/api/maps/${s.m.id}/links/t/travel`).set(CSRF).send({ party: true });
    expect((await s.view(s.dm)).templates.map((x) => x.label)).toEqual(['Liegt']);
    const there = await s.view(s.dm, cellar.id);
    const f = there.tokens.find((t) => t.id === 'f')!;
    expect(there.templates).toHaveLength(1);
    expect(there.templates[0].ox).toBeCloseTo(f.x);
    expect(there.templates[0].oy).toBeCloseTo(f.y);
  });
});
