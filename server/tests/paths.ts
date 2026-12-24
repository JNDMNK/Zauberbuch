import path from 'node:path';

/** TEST_TMP: eigener Ordner je Teil, um die Tests aufgeteilt (--shard) gleichzeitig laufen zu lassen */
export const TMP_DIR = path.resolve(import.meta.dirname, process.env.TEST_TMP ?? '.tmp');
export const TEST_DB = path.join(TMP_DIR, 'test.db');
