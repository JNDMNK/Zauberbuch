import { beforeEach, describe, expect, it } from 'vitest';
import { importAll } from '../src/routes/backup';
import { objectSource } from '../src/lib/backupFile';
import { CSRF, app, createUser, prisma, request, resetDb, exportAll } from './helpers';

describe('Passkeys', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('Optionen für Registrierung und Anmeldung; unbekannte Passkeys werden abgelehnt; Verwaltung nur eigener', async () => {
    const frodo = await createUser('frodo');
    const sam = await createUser('sam');
    const reg = (await frodo.agent.post('/api/passkeys/register/options').set(CSRF).set('Host', 'zauberbuch.example')).body;
    expect(reg).toMatchObject({ rp: { name: 'Zauberbuch', id: 'zauberbuch.example' }, user: { name: 'frodo' }, authenticatorSelection: { residentKey: 'required' } });
    expect(reg.challenge).toEqual(expect.any(String));
    // ohne vorherige Optionen bzw. mit Unsinn
    expect((await sam.agent.post('/api/passkeys/register').set(CSRF).send({ response: { id: 'x' } })).body.error.code).toBe('passkey_expired');
    expect((await frodo.agent.post('/api/passkeys/register').set(CSRF).send({ response: { id: 'x' } })).body.error.code).toBe('passkey_failed');

    const login = (await request(app).post('/api/passkeys/login/options').set(CSRF)).body;
    expect(login.options.allowCredentials).toEqual([]);
    expect((await request(app).post('/api/passkeys/login').set(CSRF).send({ flowId: login.flowId, response: { id: 'unbekannt' } })).body.error.code).toBe('passkey_unknown');
    // Herausforderung ist nur einmal gültig
    expect((await request(app).post('/api/passkeys/login').set(CSRF).send({ flowId: login.flowId, response: { id: 'unbekannt' } })).body.error.code).toBe('passkey_expired');

    // Verwaltung (Eintrag direkt angelegt)
    await prisma.passkey.create({ data: { id: 'cred-1', userId: frodo.user.id, publicKey: Buffer.from([1, 2, 3, 250]), name: 'Laptop' } });
    expect((await frodo.agent.get('/api/passkeys')).body.passkeys).toEqual([expect.objectContaining({ id: 'cred-1', name: 'Laptop', lastUsedAt: null })]);
    expect((await sam.agent.patch('/api/passkeys/cred-1').set(CSRF).send({ name: 'Meins' })).status).toBe(404);
    expect((await frodo.agent.patch('/api/passkeys/cred-1').set(CSRF).send({ name: 'Handy' })).body.passkey.name).toBe('Handy');
    expect((await sam.agent.delete('/api/passkeys/cred-1').set(CSRF)).status).toBe(404);
    expect((await frodo.agent.delete('/api/passkeys/cred-1').set(CSRF)).status).toBe(204);
  });

  it('Gesamtsicherung enthält Binärspalten (Passkey-Schlüssel) und stellt sie wieder her', async () => {
    const frodo = await createUser('frodo');
    const key = Buffer.from([0, 1, 2, 127, 128, 255]);
    await prisma.passkey.create({ data: { id: 'cred-2', userId: frodo.user.id, publicKey: key, name: 'Stick' } });
    const backup = await exportAll();
    const row = (backup.tables.Passkey as { id: string; publicKey: string }[])[0];
    expect(row.publicKey).toBe(`hex:${key.toString('hex').toUpperCase()}`);
    await prisma.passkey.deleteMany();
    await importAll(objectSource(backup), 'test');
    const restored = await prisma.passkey.findUnique({ where: { id: 'cred-2' } });
    expect(Buffer.from(restored!.publicKey).equals(key)).toBe(true);
  });
});
