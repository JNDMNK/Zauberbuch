import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { signS3 } from '../src/lib/remoteBackup';
import { CSRF, loginAs, resetDb } from './helpers';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean | Promise<boolean>, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await wait(50);
  }
  return false;
}

/** Mini-Server: WebDAV (PUT/PROPFIND/DELETE) bzw. S3 (PUT/GET list/DELETE) im Speicher */
function mockServer(kind: 'webdav' | 's3') {
  const files = new Map<string, Buffer>();
  const auths: string[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      auths.push(String(req.headers.authorization ?? ''));
      const url = new URL(req.url!, 'http://x');
      const key = decodeURIComponent(url.pathname);
      if (req.method === 'PUT') return void (files.set(key, Buffer.concat(chunks)), res.writeHead(201).end());
      if (req.method === 'DELETE') return void (files.delete(key), res.writeHead(204).end());
      if (kind === 'webdav' && req.method === 'PROPFIND') {
        const items = [...files.keys()].filter((k) => k.startsWith(key)).map((k) => `<d:response><d:href>${encodeURI(k)}</d:href></d:response>`);
        return void res.writeHead(207, { 'Content-Type': 'application/xml' }).end(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>${key}</d:href></d:response>${items.join('')}</d:multistatus>`);
      }
      if (kind === 's3' && req.method === 'GET' && url.searchParams.get('list-type') === '2') {
        const bucket = key.replace(/\/$/, '');
        const prefix = url.searchParams.get('prefix') ?? '';
        const keys = [...files.keys()].filter((k) => k.startsWith(`${bucket}/${prefix}`)).map((k) => `<Contents><Key>${k.slice(bucket.length + 1)}</Key></Contents>`);
        return void res.writeHead(200, { 'Content-Type': 'application/xml' }).end(`<ListBucketResult>${keys.join('')}</ListBucketResult>`);
      }
      res.writeHead(400).end();
    });
  });
  return { server, files, auths };
}

describe('Externe Sicherung', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('AWS-Signatur v4 entspricht dem offiziellen Beispiel', () => {
    const h = signS3({
      method: 'GET',
      url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
      headers: { range: 'bytes=0-9' },
      payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      region: 'us-east-1',
      date: new Date('2013-05-24T00:00:00Z'),
    });
    expect(h.Authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
  });

  describe('Ziele', () => {
    const dav = mockServer('webdav');
    const s3 = mockServer('s3');
    let davUrl = '';
    let s3Url = '';
    beforeAll(async () => {
      await new Promise<void>((r) => dav.server.listen(0, '127.0.0.1', r));
      await new Promise<void>((r) => s3.server.listen(0, '127.0.0.1', r));
      davUrl = `http://127.0.0.1:${(dav.server.address() as AddressInfo).port}/Zauberbuch/`;
      s3Url = `http://127.0.0.1:${(s3.server.address() as AddressInfo).port}`;
    });
    afterAll(() => {
      dav.server.close();
      s3.server.close();
    });

    it('Ordner: Test, Upload nach Sicherung, Aufbewahrung, Status; Passwort nie in der Antwort', async () => {
      const admin = await loginAs('admin', 'admin-password');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zb-remote-'));
      expect((await admin.put('/api/backup/remote').set(CSRF).send({ enabled: true, type: 'folder', folder: 'relativ' })).status).toBe(400);
      expect((await admin.post('/api/backup/remote/test').set(CSRF).send({ type: 'folder', folder: '/gibt/es/nicht' })).body.error.code).toBe('remote_failed');
      expect((await admin.post('/api/backup/remote/test').set(CSRF).send({ type: 'folder', folder: dir })).body.ok).toBe(true);
      expect(fs.readdirSync(dir)).toEqual([]);
      const saved = await admin.put('/api/backup/remote').set(CSRF).send({ enabled: true, type: 'folder', folder: dir, keep: 1, pass: 'geheim' });
      expect(saved.body.settings).toMatchObject({ enabled: true, type: 'folder', hasPass: true });
      expect(JSON.stringify(saved.body)).not.toContain('geheim');
      const run = await admin.post('/api/backup/auto/run').set(CSRF);
      expect(await until(() => fs.readdirSync(dir).includes(run.body.file.name))).toBe(true);
      expect(await until(async () => !!(await admin.get('/api/backup/remote')).body.state.lastSuccessAt)).toBe(true);
      // ohne erneute Eingabe bleibt das Passwort erhalten
      expect((await admin.put('/api/backup/remote').set(CSRF).send({ enabled: true, type: 'folder', folder: dir, keep: 1 })).body.settings.hasPass).toBe(true);
    });

    it('WebDAV mit Anmeldung und Aufräumen alter automatischer Sicherungen', async () => {
      const admin = await loginAs('admin', 'admin-password');
      dav.files.set('/Zauberbuch/zauberbuch-20200101-000000-auto.json.gz', Buffer.from('alt'));
      dav.files.set('/Zauberbuch/zauberbuch-20200102-000000-auto.json.gz', Buffer.from('alt'));
      dav.files.set('/Zauberbuch/zauberbuch-20200101-000000-manual.json.gz', Buffer.from('manuell'));
      expect((await admin.post('/api/backup/remote/test').set(CSRF).send({ type: 'webdav', url: davUrl, user: 'zb', pass: 'pw' })).body.ok).toBe(true);
      expect(dav.auths.at(-1)).toBe(`Basic ${Buffer.from('zb:pw').toString('base64')}`);
      await admin.put('/api/backup/remote').set(CSRF).send({ enabled: true, type: 'webdav', url: davUrl, user: 'zb', pass: 'pw', keep: 1 });
      // manuelle Sicherung hochladen, dann eine automatische simulieren über „jetzt hochladen“
      await admin.post('/api/backup/auto/run').set(CSRF);
      const ok = await until(() => [...dav.files.keys()].some((k) => /-manual(-\d+)?\.json\.gz$/.test(k) && !k.includes('2020')));
      expect(ok).toBe(true);
      await wait(200);
      const keys = [...dav.files.keys()];
      // nur die neueste automatische bleibt (keep 1), manuelle bleiben alle
      expect(keys.filter((k) => k.includes('-auto'))).toEqual(['/Zauberbuch/zauberbuch-20200102-000000-auto.json.gz']);
      expect(keys).toContain('/Zauberbuch/zauberbuch-20200101-000000-manual.json.gz');
    });

    it('S3 (Pfad-Stil) mit Präfix und Signatur', async () => {
      const admin = await loginAs('admin', 'admin-password');
      const cfg = { type: 's3', endpoint: s3Url, region: 'eu-central-1', bucket: 'zb', prefix: 'backups', accessKeyId: 'AKID', secretAccessKey: 'SECRET', pathStyle: true };
      expect((await admin.post('/api/backup/remote/test').set(CSRF).send(cfg)).body.ok).toBe(true);
      expect(s3.auths.at(-1)).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/eu-central-1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
      await admin.put('/api/backup/remote').set(CSRF).send({ ...cfg, enabled: true });
      await admin.post('/api/backup/auto/run').set(CSRF);
      expect(await until(() => [...s3.files.keys()].some((k) => k.startsWith('/zb/backups/zauberbuch-')))).toBe(true);
      const r = await admin.post('/api/backup/remote/run').set(CSRF);
      expect(r.body.state.lastError).toBeNull();
    });
  });
});
