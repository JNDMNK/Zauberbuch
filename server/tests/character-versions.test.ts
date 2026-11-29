import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, prisma, resetDb } from './helpers';

describe('Versionen von Charakterbögen', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('automatisch höchstens alle 30 Minuten, von Hand, wiederherstellen sichert vorher; nur Bearbeiter', async () => {
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const c = (await frodo.agent.post('/api/characters').set(CSRF).send({ name: 'Frodo' })).body.character;
    const put = (level: number, hp: number) => frodo.agent.put(`/api/characters/${c.id}`).set(CSRF).send({ data: { ...c.data, identity: { ...c.data.identity, name: 'Frodo', level }, combat: { ...c.data.combat, hpMax: hp } } });
    await put(1, 10); // erste Änderung → Fassung des Ausgangsstands
    await put(2, 18); // gleich danach → keine weitere
    let list = (await frodo.agent.get(`/api/characters/${c.id}/versions`)).body.versions;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: 'auto', createdBy: 'frodo' });
    // 31 Minuten später → neue automatische Fassung
    await prisma.characterVersion.updateMany({ data: { createdAt: new Date(Date.now() - 31 * 60_000) } });
    await put(3, 25);
    list = (await frodo.agent.get(`/api/characters/${c.id}/versions`)).body.versions;
    expect(list.map((v: { summary: { level: number } }) => v.summary.level)).toEqual([2, 1]);
    // von Hand
    const manual = (await frodo.agent.post(`/api/characters/${c.id}/versions`).set(CSRF).send({ label: 'vor dem Drachen' })).body.version;
    expect(manual).toMatchObject({ kind: 'manual', label: 'vor dem Drachen', summary: { level: 3, hpMax: 25 } });
    // Einzelansicht und Wiederherstellen (Stufe 2)
    const lvl2 = list[0];
    expect((await frodo.agent.get(`/api/characters/${c.id}/versions/${lvl2.id}`)).body.data.combat.hpMax).toBe(18);
    const r = await frodo.agent.post(`/api/characters/${c.id}/versions/${lvl2.id}/restore`).set(CSRF);
    expect(r.body.character.data.identity.level).toBe(2);
    expect(r.body.character.level).toBe(2);
    list = (await frodo.agent.get(`/api/characters/${c.id}/versions`)).body.versions;
    expect(list[0]).toMatchObject({ kind: 'restore', summary: { level: 3 } });
    // Fremde sehen nichts
    expect((await sam.agent.get(`/api/characters/${c.id}/versions`)).status).toBe(404);
    // löschen
    expect((await frodo.agent.delete(`/api/characters/${c.id}/versions/${manual.id}`).set(CSRF)).status).toBe(204);
  });
});
