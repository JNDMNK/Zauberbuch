import { beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { CSRF, createUser, resetDb } from './helpers';

describe('Verkleinerte Bilder (?w=)', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('liefert große Karten in Breitenstufen als WebP, kleine unverändert', async () => {
    const dm = await createUser('meister', 'dungeonmaster');
    const story = (await dm.agent.post('/api/stories').set(CSRF).send({ name: 'Moria' })).body.story;
    const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#7a5' } }).png().toBuffer();
    const { url } = (await dm.agent.post(`/api/dm-notes/stories/${story.id}/images`).set(CSRF).send({ image: `data:image/png;base64,${big.toString('base64')}` })).body;
    const orig = await dm.agent.get(url).buffer(true);
    expect(orig.headers['content-type']).toBe('image/png');
    const small = await dm.agent.get(`${url}?w=900`).buffer(true);
    expect(small.headers['content-type']).toBe('image/webp');
    expect((await sharp(small.body as Buffer).metadata()).width).toBe(960);
    const map = (await dm.agent.post(`/api/maps/stories/${story.id}`).set(CSRF).send({ name: 'Halle', imageUrl: url, cols: 30, rows: 20 })).body.map;
    await dm.agent.put(`/api/maps/${map.id}`).set(CSRF).send({ shown: true });
    const thumb = await dm.agent.get(`/api/maps/${map.id}/image?w=480`).buffer(true);
    expect((await sharp(thumb.body as Buffer).metadata()).width).toBe(480);
    // größer als das Original: unverändert
    expect((await dm.agent.get(`${url}?w=5000`).buffer(true)).headers['content-type']).toBe('image/png');
  });
});
