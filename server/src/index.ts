import { config, ensureDataDirs, resolveJwtSecret } from './config';
import { createApp } from './app';
import { ensureAdmin, seedExamples } from './bootstrap';
import { initFileLogging, logger } from './lib/logger';
import { configureSqlite, prisma } from './lib/prisma';
import { purgeDeletedBoardPosts } from './routes/board';
import { seedCatalog } from './routes/catalog';
import { backfillBackgroundFields, backfillSubclassSources, seedWiki } from './routes/wiki';
import { exploreAllMaps } from './routes/maps';
import { purgeTrash } from './lib/trash';
import { purgeNotifications } from './lib/notifications';
import { closeAllClients } from './lib/events';
import { backfillEnglish } from './lib/englishSeed';
import { startAutoBackups } from './lib/autoBackup';
import { exportAll } from './routes/backup';
import { startPollReminders } from './routes/polls';
import { loadMailSettings } from './lib/mailer';
import { initPush } from './lib/push';

async function main() {
  ensureDataDirs();
  initFileLogging();
  resolveJwtSecret();
  await configureSqlite();
  await ensureAdmin();
  await seedExamples();
  await seedCatalog();
  await seedWiki();
  await backfillSubclassSources();
  await backfillBackgroundFields();
  await backfillEnglish();
  await exploreAllMaps();
  startAutoBackups(exportAll);
  startPollReminders();
  initPush();
  await loadMailSettings();

  // Papierkorb und gelöschte Beiträge (90 Tage) und alte Benachrichtigungen bereinigen – beim Start und danach alle 12 Stunden
  const purge = () =>
    Promise.all([purgeDeletedBoardPosts(), purgeTrash(), purgeNotifications()]).catch((err) => logger.error('Bereinigung fehlgeschlagen', err));
  await purge();
  setInterval(purge, 12 * 60 * 60 * 1000).unref();

  const app = createApp();
  const server = app.listen(config.port, '0.0.0.0', () => {
    logger.info(`Zauberbuch ${config.version} läuft auf Port ${config.port} (Daten: ${config.dataDir})`);
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} empfangen, fahre herunter …`);
    closeAllClients();
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error('Start fehlgeschlagen', err);
  process.exit(1);
});
