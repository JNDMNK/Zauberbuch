import { beforeEach, describe, expect, it } from 'vitest';
import { characterSheetSchema, mergeSheets, mergeText, sheetPatch, type CharacterSheet } from '@zauberbuch/shared';
import { CSRF, createUser, resetDb } from './helpers';

const sheet = (o: Record<string, unknown> = {}) => characterSheetSchema.parse(o);
const names = (s: CharacterSheet) => s.inventory.map((i) => i.name);
const items = (...n: string[]) => ({ inventory: n.map((name) => ({ name, rid: name })) });

describe('Gleichzeitige Änderungen zusammenführen', () => {
  it('Texte: verschiedene Stellen bleiben, gleiche Stelle „mine“, nichts doppelt', () => {
    expect(mergeText('a\nb\nc', 'A\nb\nc', 'a\nb\nC')).toBe('A\nb\nC');
    expect(mergeText('a\nb\nc', 'a\nb\nC', 'A\nb\nc')).toBe('A\nb\nC');
    expect(mergeText('', 'mein', 'dein')).toBe('dein\nmein');
    expect(mergeText('x', 'x neu', 'x neu')).toBe('x neu');
    // Antwort ging verloren, dieselbe Einfügung kommt noch einmal
    expect(mergeText('', 'mein', 'dein\nmein')).toBe('dein\nmein');
    expect(mergeText('alt', 'mein', 'dein')).toBe('mein');
  });

  it('Felder: nur eigene Änderungen gelten, bei Gleichstand gewinnt „mine“', () => {
    const base = sheet({ combat: { hpCurrent: 30, ac: '15' } });
    const m = mergeSheets(base, sheet({ combat: { hpCurrent: 30, ac: '17' } }), sheet({ combat: { hpCurrent: 18, ac: '16' } }));
    expect(m.combat).toMatchObject({ hpCurrent: 18, ac: '17' });
  });

  it('Listen: hinzufügen, löschen und ändern zugleich', () => {
    const base = sheet(items('Seil', 'Fackel', 'Zelt'));
    const mine = sheet(items('Seil', 'Zelt', 'Meins'));
    const theirs = sheet(items('Seil', 'Fackel', 'Zelt', 'Deins'));
    theirs.inventory[2].qty = 3;
    const m = mergeSheets(base, mine, theirs);
    expect(names(m)).toEqual(['Seil', 'Zelt', 'Deins', 'Meins']);
    expect(m.inventory[1].qty).toBe(3);
    // hier gelöscht, dort bearbeitet: bleibt
    const edited = sheet(items('Seil', 'Fackel', 'Zelt'));
    edited.inventory[1].qty = 5;
    expect(names(mergeSheets(base, sheet(items('Seil', 'Zelt')), edited))).toEqual(['Seil', 'Fackel', 'Zelt']);
    // erneut gesendet: keine doppelte Zeile
    expect(names(mergeSheets(base, mine, m))).toEqual(names(m));
  });

  it('Sprachen: ein Eintrag je Zeile', () => {
    const l = (languages: string) => sheet({ proficiencies: { languages } });
    expect(mergeSheets(l('Elfisch\nZwergisch'), l('Elfisch\nOrkisch'), l('Elfisch\nZwergisch\nDrakonisch')).proficiencies.languages).toBe('Elfisch\nDrakonisch\nOrkisch');
  });

  it('Kennungen: alte Bögen ohne bekommen bei jedem Lesen dieselben, doppelte werden ersetzt', () => {
    const raw = { inventory: [{ name: 'Seil' }, { name: 'Fackel', rid: 'r0' }, { name: 'Kopie', rid: 'r0' }] };
    const ids = sheet(raw).inventory.map((i) => i.rid);
    expect(new Set(ids).size).toBe(3);
    expect(sheet(raw).inventory.map((i) => i.rid)).toEqual(ids);
    expect(sheet(JSON.parse(JSON.stringify(sheet(raw)))).inventory.map((i) => i.rid)).toEqual(ids);
  });
});

describe('Mitbearbeiter speichern gleichzeitig', () => {
  beforeEach(async () => {
    await resetDb();
  });

  async function setup() {
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const id = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Vaelor' })).body.character.id as string;
    await frodo.agent.put(`/api/characters/${id}/settings`).set(CSRF).send({ storyId: null, editorIds: [sam.user.id] });
    const load = async () => characterSheetSchema.parse((await frodo.agent.get(`/api/characters/${id}`)).body.character.data);
    return { frodo, sam, id, load };
  }

  it('beide vom selben Stand aus: alles bleibt, auch bei vielen Anfragen zugleich', async () => {
    const { frodo, sam, id, load } = await setup();
    const base = await load();
    const put = (who: typeof sam, i: number) => {
      const mine = structuredClone(base);
      mine.inventory.push({ rid: `x${i}`, name: `Ding ${i}`, qty: 1, weight: 0, ref: null });
      if (i === 0) mine.combat.ac = '17';
      if (i === 1) mine.combat.speed = '9 m';
      return who.agent.put(`/api/characters/${id}`).set(CSRF).send(sheetPatch(base, mine)!);
    };
    const r = await Promise.all(Array.from({ length: 8 }, (_, i) => put(i % 2 ? sam : frodo, i)));
    expect(r.map((x) => x.status)).toEqual(Array(8).fill(200));
    const s = await load();
    expect(names(s).sort()).toEqual(Array.from({ length: 8 }, (_, i) => `Ding ${i}`));
    expect(s.combat).toMatchObject({ ac: '17', speed: '9 m' });
    expect(s.identity.name).toBe('Vaelor');
  });

  it('ohne Ausgangsstand (alte Seite) ersetzt der ganze Bogen; Fremde dürfen nicht', async () => {
    const { frodo, id, load } = await setup();
    const data = await load();
    data.combat.ac = '12';
    expect((await frodo.agent.put(`/api/characters/${id}`).set(CSRF).send({ data })).status).toBe(200);
    expect((await load()).combat.ac).toBe('12');
    const fremd = await createUser('gollum');
    expect((await fremd.agent.put(`/api/characters/${id}`).set(CSRF).send({ data: {}, base: {} })).status).toBe(404);
  });

  it('Notizen: Änderung am Text überschreibt Titel und andere Absätze nicht', async () => {
    const { frodo, sam, id } = await setup();
    const base = { title: 'Vogt', body: 'eins\nzwei\ndrei', category: 'npc', pinned: false, sharedWithDm: false };
    const n = (await frodo.agent.post(`/api/characters/${id}/notes`).set(CSRF).send(base)).body.note;
    await sam.agent.put(`/api/characters/${id}/notes/${n.id}`).set(CSRF).send({ ...base, title: 'Der Vogt', body: 'EINS\nzwei\ndrei', base });
    const r = await frodo.agent.put(`/api/characters/${id}/notes/${n.id}`).set(CSRF).send({ ...base, body: 'eins\nzwei\nDREI', pinned: true, base });
    expect(r.body.note).toMatchObject({ title: 'Der Vogt', body: 'EINS\nzwei\nDREI', pinned: true });
  });
});
