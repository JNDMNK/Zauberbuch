import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Request } from 'express';
import { config } from '../config';
import { prisma } from './prisma';
import { logger } from './logger';

/**
 * E-Mail-Versand über SMTP. Die Einstellungen kommen aus der Verwaltung (Admin → E-Mail) oder, wenn dort nichts
 * eingetragen ist, aus den Umgebungsvariablen (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM, APP_URL).
 * Ohne Server ist der Versand aus – „Passwort vergessen“ wird dann nicht angeboten.
 * SMTP_HOST=json (nur für Tests) sammelt die Mails im Speicher (mit MAIL_OUTBOX_DIR zusätzlich als mails.jsonl).
 */
export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  appUrl: string;
}

const SETTINGS_KEY = 'mail';
let transporter: Transporter | null = null;
/** In der Verwaltung gespeicherte Einstellungen (null = keine, dann Umgebungsvariablen) */
let saved: SmtpSettings | null = null;
export const sentMails: { to: string; subject: string; text: string }[] = [];

const fromEnv = (): SmtpSettings => ({ ...config.smtp, appUrl: config.appUrl });

/** Wirksame Einstellungen: Verwaltung vor Umgebungsvariablen */
export const smtpSettings = (): SmtpSettings => (saved?.host ? saved : fromEnv());
export const smtpSource = (): 'admin' | 'env' | 'none' => (saved?.host ? 'admin' : config.smtp.host ? 'env' : 'none');
export const mailEnabled = () => !!smtpSettings().host;

// Passwort verschlüsselt speichern (Schlüssel aus dem JWT-Geheimnis) – steht so auch in Sicherungen nicht im Klartext
const key = () => createHash('sha256').update(`${config.jwtSecret}:smtp`).digest();
function encrypt(text: string) {
  if (!text) return '';
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}
function decrypt(stored: string) {
  if (!stored) return '';
  try {
    const [, iv, tag, data] = stored.split(':');
    const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    // anderes JWT-Geheimnis (z. B. Sicherung auf neuer Installation) → Passwort neu eintragen
    logger.warn('Gespeichertes SMTP-Passwort konnte nicht entschlüsselt werden – bitte in der Verwaltung neu eintragen.');
    return '';
  }
}

/** Gespeicherte Einstellungen laden (Start, nach Wiederherstellung einer Sicherung) */
export async function loadMailSettings() {
  const row = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEY } }).catch(() => null);
  saved = null;
  if (row) {
    try {
      const v = JSON.parse(row.value) as Omit<SmtpSettings, 'pass'> & { passEnc?: string };
      saved = { host: v.host ?? '', port: v.port ?? 587, secure: !!v.secure, user: v.user ?? '', from: v.from ?? '', appUrl: v.appUrl ?? '', pass: decrypt(v.passEnc ?? '') };
    } catch {
      saved = null;
    }
  }
  transporter = null;
}

/** Einstellungen der Verwaltung speichern; pass undefined = altes Passwort behalten. host leer = Umgebungsvariablen nutzen */
export async function saveMailSettings(input: Omit<SmtpSettings, 'pass'> & { pass?: string }) {
  const pass = input.pass === undefined ? (saved?.pass ?? '') : input.pass;
  const value = { host: input.host, port: input.port, secure: input.secure, user: input.user, from: input.from, appUrl: input.appUrl.replace(/\/+$/, ''), passEnc: encrypt(pass) };
  await prisma.appSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value: JSON.stringify(value) }, update: { value: JSON.stringify(value) } });
  await loadMailSettings();
}

function transport(): Transporter {
  if (transporter) return transporter;
  const s = smtpSettings();
  transporter =
    s.host === 'json'
      ? nodemailer.createTransport({ jsonTransport: true })
      : nodemailer.createTransport({ host: s.host, port: s.port, secure: s.secure, auth: s.user ? { user: s.user, pass: s.pass } : undefined, connectionTimeout: 15_000, greetingTimeout: 15_000 });
  return transporter;
}

export async function sendMail(to: string, subject: string, text: string) {
  const s = smtpSettings();
  if (!s.host) throw new Error('mail_disabled');
  const from = (s.from || s.user || 'zauberbuch@localhost').replace(/^.*<|>.*$/g, '');
  await transport().sendMail({ from: `Zauberbuch <${from}>`, to, subject, text });
  if (s.host === 'json') {
    sentMails.push({ to, subject, text });
    // nur im Testmodus: Inhalt ins Log bzw. als Datei (MAIL_OUTBOX_DIR, für Browser-Tests)
    logger.info(`[Testmail] ${text.replace(/\n+/g, ' ')}`);
    if (process.env.MAIL_OUTBOX_DIR) {
      await mkdir(process.env.MAIL_OUTBOX_DIR, { recursive: true });
      await appendFile(join(process.env.MAIL_OUTBOX_DIR, 'mails.jsonl'), `${JSON.stringify({ to, subject, text })}\n`);
    }
  }
  logger.info(`E-Mail „${subject}“ an ${to.replace(/(^.).*(@.*$)/, '$1…$2')} verschickt.`);
}

/** Öffentliche Adresse: aus der Verwaltung bzw. APP_URL, sonst aus der Anfrage (Reverse Proxy mit X-Forwarded-Proto/Host) */
export function publicBaseUrl(req: Request): string {
  return (saved?.appUrl || config.appUrl).replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`;
}

/** Für Tests: Transport neu aufbauen (nach Änderung der Konfiguration) */
export function resetMailer() {
  transporter = null;
  sentMails.length = 0;
}
