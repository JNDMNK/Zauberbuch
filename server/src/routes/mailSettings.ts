import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../lib/validate';
import { badRequest } from '../lib/errors';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { config } from '../config';
import { mailEnabled, saveMailSettings, sendMail, smtpSettings, smtpSource } from '../lib/mailer';

/** Verwaltung → E-Mail: SMTP-Einstellungen ansehen, speichern, Testmail senden (nur Admin) */
export const mailSettingsRouter = Router();
mailSettingsRouter.use(requireAuth, requireAdmin);

const view = () => {
  const s = smtpSettings();
  return {
    settings: { host: s.host === 'json' ? '' : s.host, port: s.port, secure: s.secure, user: s.user, from: s.from, appUrl: s.appUrl, hasPassword: !!s.pass },
    source: smtpSource(),
    // Umgebungsvariablen als Rückfall (ohne Passwort)
    env: { host: config.smtp.host, port: config.smtp.port, secure: config.smtp.secure, user: config.smtp.user, from: config.smtp.from, appUrl: config.appUrl },
    enabled: mailEnabled(),
  };
};

mailSettingsRouter.get('/', (_req, res) => res.json(view()));

const settingsSchema = z.object({
  host: z.string().trim().max(200).regex(/^[\w.-]*$/, 'smtp_host_invalid'),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  user: z.string().trim().max(200),
  /** fehlt = altes Passwort behalten, '' = entfernen */
  pass: z.string().max(500).optional(),
  from: z.string().trim().max(200).refine((v) => v === '' || z.string().email().safeParse(v.replace(/^.*<|>.*$/g, '')).success, 'email_invalid'),
  appUrl: z.string().trim().max(300).refine((v) => v === '' || /^https?:\/\/[^\s/]+(\/.*)?$/i.test(v), 'app_url_invalid'),
});

mailSettingsRouter.put('/', async (req, res) => {
  const input = validate(settingsSchema, req.body);
  await saveMailSettings(input);
  res.json(view());
});

/** Testmail an die angegebene Adresse bzw. die eigene; Fehlermeldung des Servers wird zurückgegeben */
mailSettingsRouter.post('/test', async (req, res) => {
  const { to } = validate(z.object({ to: z.string().trim().email().max(200).optional() }), req.body);
  const target = to || req.user!.email;
  if (!target) throw badRequest('smtp_no_recipient', 'No recipient (enter an address or set your e-mail in the account)');
  if (!mailEnabled()) throw badRequest('mail_disabled', 'E-mail is not configured');
  try {
    const en = req.user!.language === 'en';
    await sendMail(target, en ? 'Zauberbuch test e-mail' : 'Zauberbuch-Testmail', en ? 'This is a test e-mail from Zauberbuch. Sending e-mail works.' : 'Dies ist eine Testmail von Zauberbuch. Der E-Mail-Versand funktioniert.');
  } catch (err) {
    throw badRequest('smtp_failed', (err as Error).message.slice(0, 300));
  }
  res.json({ sent: target });
});
