import { beforeEach, describe, expect, it } from 'vitest';
import changelog from '../src/changelog.json';
import { config } from '../src/config';
import { createUser, loginAs, resetDb } from './helpers';

const parts = (v: string) => v.split('.').map(Number) as [number, number, number];

describe('Änderungsverlauf', () => {
  beforeEach(resetDb);

  it('zählt ohne Lücken hoch, neueste Version zuerst', () => {
    expect(changelog.at(-1)!.version).toBe('1.0.0');
    changelog.slice(0, -1).forEach((entry, i) => {
      const older = changelog[i + 1];
      const [a, b, c] = parts(older.version);
      expect([`${a + 1}.0.0`, `${a}.${b + 1}.0`, `${a}.${b}.${c + 1}`], `${entry.version} nach ${older.version}`).toContain(entry.version);
      expect(entry.date >= older.date, `Datum von ${entry.version}`).toBe(true);
    });
  });

  it('nennt jede Änderung kurz und in beiden Sprachen', () => {
    for (const e of changelog) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.de.length, e.version).toBeGreaterThan(0);
      expect(e.de.length, e.version).toBeLessThanOrEqual(4);
      expect(e.en.length, e.version).toBe(e.de.length);
      for (const line of [...e.de, ...e.en]) {
        expect(line.trim(), e.version).not.toBe('');
        expect(line.length, line).toBeLessThanOrEqual(90);
      }
    }
  });

  it('liefert Version und Verlauf, den Verlauf nur für Admins', async () => {
    if (!process.env.APP_VERSION) expect(config.version).toBe(changelog[0].version);
    const admin = await loginAs('admin', 'admin-password');
    const r = await admin.get('/api/admin/status/changelog');
    expect(r.status).toBe(200);
    expect(r.body.entries).toEqual(changelog);
    const frodo = await createUser('frodo');
    expect((await frodo.agent.get('/api/admin/status/changelog')).status).toBe(403);
  });
});
