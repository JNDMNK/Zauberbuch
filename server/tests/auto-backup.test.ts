import fs from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, loginAs, resetDb } from './helpers';
import { prisma } from '../src/lib/prisma';
import { config } from '../src/config';
import { createBackup, listBackups } from '../src/lib/autoBackup';
import { exportAll } from '../src/routes/backup';

describe('Automatische Sicherungen', () => {
  beforeEach(async () => {
    await resetDb();
    await prisma.appSetting.deleteMany();
    fs.mkdirSync(config.backupDir, { recursive: true });
    for (const f of fs.readdirSync(config.backupDir)) if (/^zauberbuch-.*\.json\.gz$/.test(f)) fs.unlinkSync(`${config.backupDir}/${f}`);
  });

  it('Einstellungen, jetzt sichern, herunterladen, wiederherstellen, löschen; nur Admin', async () => {
    const admin = await loginAs('admin', 'admin-password');
    const frodo = await createUser('frodo');
    expect((await frodo.agent.get('/api/backup/auto')).status).toBe(403);

    const start = (await admin.get('/api/backup/auto')).body;
    expect(start.settings).toEqual({ enabled: true, intervalHours: 24, keep: 14 });
    expect((await admin.put('/api/backup/auto/settings').set(CSRF).send({ enabled: true, intervalHours: 0, keep: 3 })).status).toBe(400);
    expect((await admin.put('/api/backup/auto/settings').set(CSRF).send({ enabled: false, intervalHours: 12, keep: 3 })).body.settings).toEqual({ enabled: false, intervalHours: 12, keep: 3 });

    // Daten anlegen, sichern
    await admin.post('/api/stories').set(CSRF).send({ name: 'Vor der Sicherung' });
    const run = await admin.post('/api/backup/auto/run').set(CSRF);
    expect(run.status).toBe(201);
    const file = run.body.file;
    expect(file).toMatchObject({ kind: 'manual', restorable: true });
    expect(file.name).toMatch(/^zauberbuch-\d{8}-\d{6}-manual\.json\.gz$/);

    // Herunterladen liefert die gz-Datei
    const dl = await admin.get(`/api/backup/files/${file.name}`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(dl.status).toBe(200);
    expect((dl.body as Buffer).subarray(0, 2).toString('hex')).toBe('1f8b');
    expect((await admin.get('/api/backup/files/..%2Fzauberbuch.db')).status).toBe(404);
    expect((await admin.get('/api/backup/files/nicht-da.json.gz')).status).toBe(404);

    // Änderung nach der Sicherung, dann wiederherstellen
    await admin.post('/api/stories').set(CSRF).send({ name: 'Nach der Sicherung' });
    expect((await admin.post(`/api/backup/files/${file.name}/restore`).set(CSRF).send({})).status).toBe(400);
    const restored = await admin.post(`/api/backup/files/${file.name}/restore`).set(CSRF).send({ confirm: true });
    expect(restored.status).toBe(200);
    const names = (await prisma.story.findMany()).map((s) => s.name);
    expect(names).toEqual(['Vor der Sicherung']);
    expect(restored.body.files.some((f: { kind: string }) => f.kind === 'safety')).toBe(true);
    // Einstellungen wurden mit gesichert und sind wieder da
    expect((await admin.get('/api/backup/auto')).body.settings.keep).toBe(3);

    // Löschen
    const del = await admin.delete(`/api/backup/files/${file.name}`).set(CSRF);
    expect(del.body.files.some((f: { name: string }) => f.name === file.name)).toBe(false);
  });

  it('Aufbewahrung: nur automatische Sicherungen über der Grenze werden gelöscht', async () => {
    await prisma.appSetting.create({ data: { key: 'autoBackup', value: JSON.stringify({ enabled: true, intervalHours: 24, keep: 2 }) } });
    const manual = await createBackup('manual', exportAll);
    for (let i = 0; i < 3; i++) await createBackup('auto', exportAll);
    const list = listBackups().filter((b) => b.name.startsWith('zauberbuch-'));
    expect(list.filter((b) => b.kind === 'auto')).toHaveLength(2);
    expect(list.some((b) => b.name === manual.name)).toBe(true);
  });
});
