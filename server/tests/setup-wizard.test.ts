import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, resetDb } from './helpers';

describe('Einrichtungs-Assistent', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('liefert den Stand für Admins und merkt sich den Abschluss', async () => {
    const admin = await createUser('chef', 'admin');
    const frodo = await createUser('frodo');
    expect((await frodo.agent.get('/api/setup')).status).toBe(403);
    let s = (await admin.agent.get('/api/setup')).body;
    expect(s).toMatchObject({ done: false, users: 1, stories: 0 });
    await admin.agent.post('/api/stories').set(CSRF).send({ name: 'Moria', memberIds: [frodo.user.id] });
    expect((await admin.agent.put('/api/setup').set(CSRF).send({ done: true })).body).toEqual({ done: true });
    s = (await admin.agent.get('/api/setup')).body;
    expect(s).toMatchObject({ done: true, stories: 1 });
    expect((await admin.agent.put('/api/setup').set(CSRF).send({ done: false })).body).toEqual({ done: false });
  });
});
