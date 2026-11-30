import { z } from 'zod';
import { passwordSchema } from './schemas';

/** Konto-Sicherheit: Passwort vergessen (E-Mail), Zwei-Faktor-Anmeldung (TOTP) und Passkeys (WebAuthn) */

export const forgotPasswordSchema = z.object({ identifier: z.string().trim().min(1).max(200) });
export const resetPasswordSchema = z.object({ token: z.string().min(20).max(200), password: passwordSchema });

/** Eigene E-Mail-Adresse ändern (leer = entfernen); aktuelles Passwort zur Bestätigung */
export const changeEmailSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .refine((v) => v === '' || z.string().email().safeParse(v).success, 'email_invalid'),
  currentPassword: z.string().min(1).max(200),
});

/** 6-stelliger Code der Authenticator-App oder Wiederherstellungscode („abcd-efgh“) */
const code = z.string().trim().min(6).max(20);
export const totpEnableSchema = z.object({ code });
export const totpDisableSchema = z.object({ currentPassword: z.string().min(1).max(200), code });
export const loginSecondFactorSchema = z.object({ ticket: z.string().min(10).max(2000), code });

export interface TotpSetupDto {
  /** otpauth://-Link für Authenticator-Apps */
  uri: string;
  /** Geheimnis zum Abtippen (Base32) */
  secret: string;
  /** QR-Code als Data-URL */
  qr: string;
}

export interface PasskeyDto {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export const passkeyNameSchema = z.object({ name: z.string().trim().min(1).max(60) });

/** Angemeldetes Gerät (Konto → Angemeldete Geräte) */
export interface AuthSessionDto {
  id: string;
  browser: string;
  os: string;
  mobile: boolean;
  ip: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}
