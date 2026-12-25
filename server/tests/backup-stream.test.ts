import fs from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { CSRF, createUser, exportAll, loginAs, prisma, resetDb } from './helpers';
import { config } from '../src/config';
import { createBackup } from '../src/lib/autoBackup';
import { backupFailed, backupWorked } from '../src/lib/backupAlerts';
import { BATCH_BYTES, checkBackup, objectSource, parseBackup } from '../src/lib/backupFile';
import { exclusive, startJob, waitForJob } from '../src/lib/backupJobs';

const TRICKY = 'Zeile 1\nZeile "2" \\ {[}] , äöü € 🐉 \\" \u0001';

async function parse(text: string, chunk: number) {
  const bytes = Buffer.from(text);
  const rows: { table: string; json: string }[] = [];
  const it = parseBackup(
    (async function* () {
      for (let i = 0; i < bytes.length; i += chunk) yield bytes.subarray(i, i + chunk);
    })(),
  );
  let r = await it.next();
  for (; !r.done; r = await it.next()) rows.push(r.value);
  return { meta: r.value, rows: rows.map((x) => ({ table: x.table, row: JSON.parse(x.json) })) };
}

describe('Gesamtsicherung Stück für Stück', () => {
  beforeEach(async () => {
    await resetDb();
    await prisma.appSetting.deleteMany();
    fs.rmSync(config.backupDir, { recursive: true, force: true });
  });

  it('liest jede Schreibweise und jede Stückelung gleich', async () => {
    const file = { format: 'zauberbuch-backup', tables: { A: [{ id: 1, t: TRICKY, 'tables': { x: [{ y: 'z' }] } }, { id: 2 }], Leer: [], B: [{ a: null, b: [1, [2]] }] }, version: 1 };
    const rows = [
      { table: 'A', row: file.tables.A[0] },
      { table: 'A', row: file.tables.A[1] },
      { table: 'B', row: file.tables.B[0] },
    ];
    for (const text of [JSON.stringify(file), JSON.stringify(file, null, 2), `\uFEFF${JSON.stringify(file)}`]) {
      for (const chunk of [1, 2, 3, 7, 64, 100_000]) {
        const r = await parse(text, chunk);
        expect(r.rows).toEqual(rows);
        expect(r.meta).toEqual({ format: 'zauberbuch-backup', version: 1, tables: { A: [], Leer: [], B: [] } });
      }
    }
  });

  it('weist abgeschnittene und fremde Dateien ab', async () => {
    const text = JSON.stringify(await exportAll());
    for (const bad of ['', '[]', '{}', 'kein json', text.slice(0, -1), text.slice(0, text.length / 2), `${text}x`, '{"tables":{"User":[1]}}', '{"tables":[]}', text.replace('"version":1', '"version":2')]) {
      const source = { read: () => parseBackup((async function* () { yield Buffer.from(bad); })()) };
      await expect(checkBackup(source), bad.slice(0, 40)).rejects.toMatchObject({ code: 'backup_invalid' });
    }
  });

  it('mehrere Stücke, große Binärdaten und Sonderzeichen kommen unverändert zurück; hochladen, prüfen, einspielen', async () => {
    const admin = await loginAs('admin', 'admin-password');
    const frodo = await createUser('frodo');
    const data = Buffer.alloc(BATCH_BYTES + 12_345, 0).map((_, i) => (i * 7) % 251);
    const story = await prisma.story.create({ data: { name: TRICKY } });
    for (const name of ['groß', TRICKY]) await prisma.storySound.create({ data: { storyId: story.id, name, mime: 'audio/mpeg', size: data.length, data: Buffer.from(data) } });
    await prisma.appSetting.createMany({ data: Array.from({ length: 1201 }, (_, i) => ({ key: `t${String(i).padStart(4, '0')}`, value: `${TRICKY}${i}` })) });
    const before = await exportAll();
    expect(before.tables.AppSetting.filter((r) => /^t\d{4}$/.test(String(r.key)))).toHaveLength(1201);

    // gleiche Datei, wie sie frühere Versionen geschrieben haben (kompaktes JSON, gzip)
    const file = gzipSync(JSON.stringify(before), { level: 1 });
    expect((await frodo.agent.post('/api/backup/uploads').set(CSRF)).status).toBe(403);
    const { id } = (await admin.post('/api/backup/uploads').set(CSRF)).body;
    const put = (offset: number, part: Buffer, who = admin) => who.put(`/api/backup/uploads/${id}?offset=${offset}`).set(CSRF).set('Content-Type', 'application/octet-stream').send(part);
    const half = Math.floor(file.length / 2);
    expect((await put(0, file.subarray(0, half), frodo.agent)).status).toBe(403);
    expect((await put(0, file.subarray(0, half))).body.size).toBe(half);
    // noch unvollständig, und nichts doppelt
    expect((await admin.post(`/api/backup/uploads/${id}/check`).set(CSRF)).body.error.code).toBe('backup_invalid');
    expect((await put(0, file.subarray(0, half))).body.error.code).toBe('backup_upload_offset');
    expect((await put(half, file.subarray(half))).body.size).toBe(file.length);

    const check = await admin.post(`/api/backup/uploads/${id}/check`).set(CSRF);
    expect(check.body.counts).toMatchObject({ StorySound: 2, AppSetting: before.tables.AppSetting.length });
    await prisma.storySound.deleteMany();
    await prisma.appSetting.deleteMany();
    expect((await admin.post(`/api/backup/uploads/${id}/restore`).set(CSRF).send({})).body.error.code).toBe('confirm_required');
    const restored = await admin.post(`/api/backup/uploads/${id}/restore`).set(CSRF).send({ confirm: true });
    expect(restored.status).toBe(200);
    const after = await exportAll();
    expect(after.tables.AppSetting).toEqual(before.tables.AppSetting);
    expect(JSON.stringify(after.tables.StorySound) === JSON.stringify(before.tables.StorySound)).toBe(true);
    // danach ist die hochgeladene Datei weg
    expect(fs.readdirSync(config.backupDir).filter((f) => f.startsWith('upload-'))).toEqual([]);
  });

  it('eine fehlerhafte Datei ändert nichts am Bestand', async () => {
    const admin = await loginAs('admin', 'admin-password');
    await prisma.appSetting.create({ data: { key: 'bleibt', value: 'ja' } });
    const backup = await exportAll();
    backup.tables.AppSetting.push({ key: 'bleibt', value: 'doppelt' });
    const r = await admin.post('/api/backup/import').set(CSRF).send({ backup, confirm: true });
    expect(r.body.error.code).toBe('backup_import_failed');
    expect((await prisma.appSetting.findUnique({ where: { key: 'bleibt' } }))?.value).toBe('ja');
    await expect(checkBackup(objectSource(null))).rejects.toMatchObject({ code: 'backup_invalid' });
  });

  it('nur eine Sicherung gleichzeitig; langes Warten endet mit einer Kennung zum Nachfragen', async () => {
    const admin = await loginAs('admin', 'admin-password');
    let finish = (_: string) => {};
    const id = startJob(() => new Promise<string>((r) => (finish = r)));
    expect(await waitForJob(id, 10)).toEqual({ job: id });
    expect((await admin.post('/api/backup/auto/run').set(CSRF)).body.error.code).toBe('backup_busy');
    await expect(exclusive(async () => 1)).rejects.toMatchObject({ code: 'backup_busy' });
    finish('fertig');
    expect((await admin.get(`/api/backup/jobs/${id}`)).body).toBe('fertig');
    expect((await admin.get('/api/backup/jobs/gibt-es-nicht')).status).toBe(404);
    expect((await admin.post('/api/backup/auto/run').set(CSRF)).status).toBe(201);
  });

  it('halbe Dateien bleiben nicht liegen, wenn das Sichern scheitert', async () => {
    const file = await createBackup('manual');
    expect(JSON.parse(gunzipSync(fs.readFileSync(`${config.backupDir}/${file.name}`)).toString()).format).toBe('zauberbuch-backup');
    const url = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'file:/gibt/es/nicht.db';
    try {
      await expect(createBackup('auto')).rejects.toThrow();
    } finally {
      process.env.DATABASE_URL = url;
    }
    expect(fs.readdirSync(config.backupDir).filter((f) => !f.startsWith('vor-'))).toEqual([file.name]);
  });

  it('warnt Admins einmal, dann wöchentlich, und nach einem Erfolg wieder sofort', async () => {
    const frodo = await createUser('frodo');
    const list = () => prisma.notification.findMany({ where: { type: { in: ['backup_failed', 'backup_remote_failed'] } } });
    const t0 = Date.now();
    await backupFailed('auto', new Error('Vorspann\nPlatte voll'), t0);
    await backupFailed('auto', new Error('Platte voll'), t0 + 3600_000);
    let sent = await list();
    expect(sent).toHaveLength(1);
    expect(sent[0].userId).not.toBe(frodo.user.id);
    expect(sent[0].data).toContain('Platte voll');
    expect(sent[0].data).not.toContain('Vorspann');
    await backupFailed('remote', new Error('HTTP 507'), t0);
    await backupFailed('auto', new Error('Platte voll'), t0 + 8 * 24 * 3600_000);
    expect(await list()).toHaveLength(3);
    await backupWorked('auto');
    await backupFailed('auto', new Error('Platte voll'), t0 + 8 * 24 * 3600_000 + 1);
    sent = await list();
    expect(sent.filter((n) => n.type === 'backup_failed')).toHaveLength(3);
  });
});
