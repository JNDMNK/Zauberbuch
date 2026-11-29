import nodemailer, { type Transporter } from 'nodemailer';
import type { Request } from 'express';
import { config } from '../config';
import { logger } from './logger';

/**
 * E-Mail-Versand über SMTP (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM).
 * Ohne SMTP_HOST ist der Versand aus – „Passwort vergessen“ wird dann nicht angeboten.
 * SMTP_HOST=json (nur für Tests) sammelt die Mails im Speicher.
 */
let transporter: Transporter | null = null;
export const sentMails: { to: string; subject: string; text: string }[] = [];

export const mailEnabled = () => !!config.smtp.host;

function transport(): Transporter {
  if (transporter) return transporter;
  transporter =
    config.smtp.host === 'json'
      ? nodemailer.createTransport({ jsonTransport: true })
      : nodemailer.createTransport({
          host: config.smtp.host,
          port: config.smtp.port,
          secure: config.smtp.secure,
          auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
        });
  return transporter;
}

export async function sendMail(to: string, subject: string, text: string) {
  if (!mailEnabled()) throw new Error('mail_disabled');
  const from = config.smtp.from || config.smtp.user || 'zauberbuch@localhost';
  await transport().sendMail({ from: `Zauberbuch <${from.replace(/^.*<|>.*$/g, '')}>`, to, subject, text });
  if (config.smtp.host === 'json') {
    sentMails.push({ to, subject, text });
    // nur im Testmodus: Inhalt ins Log (für Browser-Tests)
    logger.info(`[Testmail] ${text.replace(/\n+/g, ' ')}`);
  }
  logger.info(`E-Mail „${subject}“ an ${to.replace(/(^.).*(@.*$)/, '$1…$2')} verschickt.`);
}

/** Öffentliche Adresse: APP_URL, sonst aus der Anfrage (hinter dem Reverse Proxy mit X-Forwarded-Proto/Host) */
export function publicBaseUrl(req: Request): string {
  return config.appUrl || `${req.protocol}://${req.get('host')}`;
}

/** Für Tests: Transport neu aufbauen (nach Änderung der Konfiguration) */
export function resetMailer() {
  transporter = null;
  sentMails.length = 0;
}
