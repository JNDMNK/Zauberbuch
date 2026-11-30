import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { config } from '../config';

/** Geheimnisse (Passwörter externer Dienste) verschlüsselt speichern – Schlüssel aus dem JWT-Geheimnis */
const key = (purpose: string) => createHash('sha256').update(`${config.jwtSecret}:${purpose}`).digest();

export function encryptSecret(text: string, purpose: string) {
  if (!text) return '';
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(purpose), iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}

/** Leer, wenn nicht entschlüsselbar (z. B. Sicherung auf einer anderen Installation) */
export function decryptSecret(stored: string, purpose: string) {
  if (!stored) return '';
  try {
    const [, iv, tag, data] = stored.split(':');
    const d = createDecipheriv('aes-256-gcm', key(purpose), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return '';
  }
}
