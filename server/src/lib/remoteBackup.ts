import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, createHmac } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { remoteBackupSettingsSchema, type RemoteBackupDto } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { logger } from './logger';
import { decryptSecret, encryptSecret } from './secretBox';
import { backupPath, listBackups } from './autoBackup';
import { backupFailed, backupWorked } from './backupAlerts';

/**
 * Externe Sicherung: Nach jeder Sicherung wird die Datei zusätzlich auf ein externes Ziel kopiert –
 * WebDAV (Nextcloud, Synology, …), S3-kompatibler Speicher (AWS, Backblaze B2, MinIO, …) oder ein Ordner im Container
 * (z. B. eine in Unraid eingebundene SMB-/NFS-Freigabe). Am Ziel werden ältere automatische Sicherungen über die
 * Aufbewahrungsgrenze hinaus gelöscht, manuelle bleiben.
 */
const SETTINGS_KEY = 'remoteBackup';
const STATE_KEY = 'remoteBackupState';
const PURPOSE = 'remote-backup';
const NAME_RE = /^zauberbuch-\d{8}-\d{6}-(auto|manual)(-\d+)?\.json\.gz$/;
const TIMEOUT_MS = 120_000;
/** große Sicherungen dürfen entsprechend länger dauern (gerechnet mit mindestens 50 KB/s) */
const uploadTimeout = (size: number) => TIMEOUT_MS + Math.ceil(size / 50);

type Settings = ReturnType<typeof remoteBackupSettingsSchema.parse> & { pass: string; secretAccessKey: string };
type State = RemoteBackupDto['state'];

export async function getRemoteSettings(): Promise<Settings> {
  const row = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEY } });
  let v: Record<string, unknown> = {};
  try {
    v = row ? JSON.parse(row.value) : {};
  } catch {
    /* leer */
  }
  const parsed = remoteBackupSettingsSchema.safeParse({ ...v, enabled: v.enabled ?? false });
  const base = parsed.success ? parsed.data : remoteBackupSettingsSchema.parse({});
  return { ...base, pass: decryptSecret(String(v.passEnc ?? ''), PURPOSE), secretAccessKey: decryptSecret(String(v.secretEnc ?? ''), PURPOSE) };
}

export async function saveRemoteSettings(input: ReturnType<typeof remoteBackupSettingsSchema.parse>) {
  const old = await getRemoteSettings();
  const { pass, secretAccessKey, ...rest } = input;
  const value = { ...rest, passEnc: encryptSecret(pass ?? old.pass, PURPOSE), secretEnc: encryptSecret(secretAccessKey ?? old.secretAccessKey, PURPOSE) };
  await prisma.appSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value: JSON.stringify(value) }, update: { value: JSON.stringify(value) } });
}

/** Für Tests/Formular: gespeicherte Geheimnisse übernehmen, wenn nicht neu eingegeben */
export async function withSavedSecrets(input: ReturnType<typeof remoteBackupSettingsSchema.parse>): Promise<Settings> {
  const old = await getRemoteSettings();
  return { ...input, pass: input.pass ?? old.pass, secretAccessKey: input.secretAccessKey ?? old.secretAccessKey };
}

export async function getRemoteState(): Promise<State> {
  const row = await prisma.appSetting.findUnique({ where: { key: STATE_KEY } });
  const empty: State = { lastSuccessAt: null, lastFile: null, lastError: null, lastErrorAt: null };
  try {
    return row ? { ...empty, ...JSON.parse(row.value) } : empty;
  } catch {
    return empty;
  }
}
async function setRemoteState(patch: Partial<State>) {
  const value = JSON.stringify({ ...(await getRemoteState()), ...patch });
  await prisma.appSetting.upsert({ where: { key: STATE_KEY }, create: { key: STATE_KEY, value }, update: { value } });
}

export async function remoteDto(): Promise<RemoteBackupDto> {
  const { pass, secretAccessKey, ...s } = await getRemoteSettings();
  return { settings: { ...s, hasPass: !!pass, hasSecret: !!secretAccessKey }, state: await getRemoteState() };
}

// ---------------------------------------------------------------- Ziele

interface Target {
  /** lädt eine Datei hoch, ohne sie ganz in den Speicher zu lesen */
  put(name: string, file: string): Promise<void>;
  list(): Promise<string[]>;
  remove(name: string): Promise<void>;
}

async function http(url: string, init: RequestInit & { headers?: Record<string, string> }, timeout = TIMEOUT_MS): Promise<Response> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
  if (!res.ok && res.status !== 404) {
    const text = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    throw new Error(`HTTP ${res.status}${text ? `: ${text}` : ''}`);
  }
  return res;
}

function webdav(s: Settings): Target {
  const base = s.url.endsWith('/') ? s.url : `${s.url}/`;
  const auth: Record<string, string> = s.user ? { Authorization: `Basic ${Buffer.from(`${s.user}:${s.pass}`).toString('base64')}` } : {};
  return {
    async put(name, file) {
      const body = await fs.openAsBlob(file);
      await http(base + encodeURIComponent(name), { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/gzip' }, body }, uploadTimeout(body.size));
    },
    async list() {
      const res = await http(base, { method: 'PROPFIND', headers: { ...auth, Depth: '1', 'Content-Type': 'application/xml' }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>' });
      if (res.status === 404) throw new Error('HTTP 404: folder not found');
      const xml = await res.text();
      return [...xml.matchAll(/<(?:[\w-]+:)?href>([^<]+)<\/(?:[\w-]+:)?href>/gi)].map((m) => decodeURIComponent(m[1].replace(/\/$/, '').split('/').pop() ?? ''));
    },
    async remove(name) {
      await http(base + encodeURIComponent(name), { method: 'DELETE', headers: auth });
    },
  };
}

const sha256hex = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();
const rfc3986 = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** AWS-Signatur Version 4 (Header) – auch für S3-kompatible Dienste */
export function signS3(opts: { method: string; url: URL; headers: Record<string, string>; payloadHash: string; accessKeyId: string; secret: string; region: string; date: Date }) {
  const amzDate = opts.date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const headers: Record<string, string> = { ...opts.headers, host: opts.url.host, 'x-amz-content-sha256': opts.payloadHash, 'x-amz-date': amzDate };
  const names = Object.keys(headers).map((k) => k.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
  const canonicalUri = opts.url.pathname.split('/').map((seg) => rfc3986(decodeURIComponent(seg))).join('/') || '/';
  const query = [...opts.url.searchParams.entries()]
    .map(([k, v]) => [rfc3986(k), rfc3986(v)])
    .sort(([a, x], [b, y]) => (a === b ? x.localeCompare(y) : a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonical = [opts.method, canonicalUri, query, names.map((n) => `${n}:${lower[n]}\n`).join(''), names.join(';'), opts.payloadHash].join('\n');
  const scope = `${day}/${opts.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonical)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${opts.secret}`, day), opts.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(toSign).digest('hex');
  return { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${opts.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

function s3(s: Settings): Target {
  const endpoint = new URL(s.endpoint);
  const prefix = s.prefix ? `${s.prefix.replace(/^\/+|\/+$/g, '')}/` : '';
  const region = s.region || 'us-east-1';
  const urlFor = (key: string, query = '') => {
    const u = s.pathStyle ? new URL(`${endpoint.origin}${endpoint.pathname.replace(/\/$/, '')}/${s.bucket}/${key}`) : new URL(`${endpoint.protocol}//${s.bucket}.${endpoint.host}/${key}`);
    if (query) u.search = query;
    return u;
  };
  const send = (method: string, url: URL, body?: { blob: Blob; hash: string }, extra: Record<string, string> = {}) => {
    const payloadHash = body?.hash ?? sha256hex('');
    const headers = signS3({ method, url, headers: extra, payloadHash, accessKeyId: s.accessKeyId, secret: s.secretAccessKey, region, date: new Date() });
    delete (headers as Record<string, string>).host;
    return http(url.toString(), { method, headers, body: body?.blob }, uploadTimeout(body?.blob.size ?? 0));
  };
  return {
    async put(name, file) {
      const hash = createHash('sha256');
      await pipeline(fs.createReadStream(file), hash);
      await send('PUT', urlFor(prefix + name), { blob: await fs.openAsBlob(file), hash: hash.digest('hex') }, { 'content-type': 'application/gzip' });
    },
    async list() {
      const names: string[] = [];
      let token = '';
      for (let i = 0; i < 20; i++) {
        const q = new URLSearchParams({ 'list-type': '2', prefix });
        if (token) q.set('continuation-token', token);
        const res = await send('GET', urlFor('', q.toString()));
        if (res.status === 404) throw new Error('HTTP 404: bucket not found');
        const xml = await res.text();
        names.push(...[...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1].slice(prefix.length)));
        token = /<NextContinuationToken>([^<]+)</.exec(xml)?.[1] ?? '';
        if (!token) break;
      }
      return names;
    },
    async remove(name) {
      await send('DELETE', urlFor(prefix + name));
    },
  };
}

function folder(s: Settings): Target {
  const dir = path.resolve(s.folder);
  return {
    async put(name, file) {
      if (!fs.existsSync(dir)) throw new Error(`folder not found: ${dir}`);
      await fs.promises.copyFile(file, path.join(dir, `${name}.tmp`));
      await fs.promises.rename(path.join(dir, `${name}.tmp`), path.join(dir, name));
    },
    async list() {
      return fs.promises.readdir(dir);
    },
    async remove(name) {
      await fs.promises.unlink(path.join(dir, name));
    },
  };
}

const targetFor = (s: Settings): Target => (s.type === 's3' ? s3(s) : s.type === 'folder' ? folder(s) : webdav(s));

/** Verbindung prüfen: kleine Testdatei schreiben, auflisten, löschen */
export async function testRemote(s: Settings) {
  const t = targetFor(s);
  const name = `zauberbuch-test-${Date.now()}.txt`;
  const file = path.join(os.tmpdir(), name);
  try {
    await fs.promises.writeFile(file, 'Zauberbuch – Testdatei der externen Sicherung, kann gelöscht werden.\n');
    await t.put(name, file);
  } finally {
    await fs.promises.rm(file, { force: true });
  }
  const listed = (await t.list()).includes(name);
  await t.remove(name);
  if (!listed) throw new Error('test file not listed');
}

let running: Promise<void> | null = null;

/** Sicherungsdatei hochladen und am Ziel aufräumen; Fehler landen im Status (nie geworfen) */
export function uploadToRemote(name: string): Promise<void> {
  const job = (running ?? Promise.resolve()).then(async () => {
    const s = await getRemoteSettings();
    if (!s.enabled || !NAME_RE.test(name)) return;
    try {
      const t = targetFor(s);
      await t.put(name, backupPath(name));
      // aufräumen: nur automatische Sicherungen über die Grenze hinaus
      const autos = (await t.list()).filter((n) => NAME_RE.test(n) && n.includes('-auto')).sort().reverse();
      for (const old of autos.slice(s.keep)) await t.remove(old).catch((err) => logger.warn(`Externe Sicherung ${old} konnte nicht gelöscht werden: ${(err as Error).message}`));
      await setRemoteState({ lastSuccessAt: new Date().toISOString(), lastFile: name, lastError: null });
      await backupWorked('remote');
      logger.info(`Externe Sicherung hochgeladen: ${name} (${s.type})`);
    } catch (err) {
      await setRemoteState({ lastError: (err as Error).message, lastErrorAt: new Date().toISOString() });
      logger.error(`Externe Sicherung fehlgeschlagen (${s.type}): ${(err as Error).message}`);
      await backupFailed('remote', err);
    }
  });
  running = job.finally(() => {
    if (running === job) running = null;
  });
  return job;
}

/** Neueste vorhandene Sicherung jetzt hochladen */
export async function uploadLatest() {
  const latest = listBackups().find((b) => NAME_RE.test(b.name));
  if (!latest) throw new Error('no_backup');
  await uploadToRemote(latest.name);
  return latest.name;
}
