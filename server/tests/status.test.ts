import { describe, expect, it, beforeEach } from 'vitest';
import { createUser, loginAs, resetDb } from './helpers';

describe('Status-Seite', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('liefert Kennzahlen und Hinweise nur für Admins', async () => {
    const admin = await loginAs('admin', 'admin-password');
    const r = await admin.get('/api/admin/status');
    expect(r.status).toBe(200);
    const s = r.body.status;
    expect(s.version).toBeTruthy();
    expect(s.counts.users).toBeGreaterThanOrEqual(1);
    expect(s.counts.sessions).toBeGreaterThanOrEqual(1);
    expect(s.database.size).toBeGreaterThan(0);
    expect(s.backups).toHaveProperty('enabled');
    expect(s.warnings.map((w: { key: string }) => w.key)).toEqual(expect.arrayContaining(['mailOff', 'admin2fa']));
    const frodo = await createUser('frodo');
    expect((await frodo.agent.get('/api/admin/status')).status).toBe(403);
  });
});
