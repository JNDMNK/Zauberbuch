import { Router, type Request } from 'express';
import type { Story } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ambienceSchema, patchSchema, displayStateSchema, playEffectSchema, recapForDisplay, type Ambience, type DisplayDto, type DisplaySettingsDto, type DisplayState, type LetterKind } from '@zauberbuch/shared';
import { prisma } from '../lib/prisma';
import { ambientMapId, applyMapAmbience, displayStateOf as stateOf, shownMapId } from '../lib/ambience';
import { diceStats } from './dice';
import { validate } from '../lib/validate';
import { conflict, forbidden, notFound } from '../lib/errors';
import { requireAuth } from '../middleware/auth';
import { storyRole } from '../lib/stories';
import { addDisplayClient, closeDisplayClients, displayCount, publishToDisplays, publishToStory } from '../lib/events';
import { displayMapDto, displayMapImage, displayMapLight, lettersForDisplay } from './maps';
import { faceThumb, npcOnShownMap, portraitThumb, sendFace } from '../lib/faces';
import { displayEncounterDto } from './combat';
import { requestedWidth } from '../lib/imageSizes';
import { sendSound } from './sounds';
import { displayBoard } from './quests';
import { strokesOf } from '../lib/mapStrokes';
import { displayClocks, shrinkClocks } from './clocks';

/**
 * Tisch-Anzeige (z. B. TV am Spieltisch): Der DM erzeugt je Geschichte einen geheimen Link. Wer ihn öffnet, sieht ohne
 * Anmeldung nur, was der DM dorthin schickt – Karte mit der Sicht der ganzen Gruppe, Kampf (wie ein Spieler ihn
 * sieht), ein Handout oder ein Wartebild. Der Link lässt sich jederzeit erneuern oder widerrufen.
 */
export const displayRouter = Router();

const pathOf = (token: string | null) => (token ? `/tisch/${token}` : null);

async function dmStory(req: Request) {
  const storyId = String(req.params.storyId);
  const story = await prisma.story.findUnique({ where: { id: storyId } });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound('story_not_found', 'Story not found');
  if (role !== 'dm') throw forbidden();
  return story;
}

const ambienceOf = (s: Pick<Story, 'displayAmbience'>): Ambience => {
  try {
    return ambienceSchema.parse(JSON.parse(s.displayAmbience || '{}'));
  } catch {
    return ambienceSchema.parse({});
  }
};
const settings = async (s: Pick<Story, 'id' | 'displayToken' | 'displayState' | 'displayRolls' | 'displayAmbience'>): Promise<DisplaySettingsDto> => {
  const state = stateOf(s);
  return { path: pathOf(s.displayToken), state, mapId: await ambientMapId(s.id, state), rolls: s.displayRolls, ambience: ambienceOf(s) };
};

/** Briefe am gerade gezeigten schwarzen Brett */
async function shownLetters(storyId: string, state: DisplayState) {
  if (state.kind !== 'board') return [];
  const ids = await lettersForDisplay(storyId, state.id, state.back ? await shownMapId(storyId, state.back) : null);
  const found = await prisma.letter.findMany({ where: { storyId, id: { in: ids } } });
  return ids.flatMap((id) => found.find((l) => l.id === id) ?? []);
}

const imageIdOf = (url: string | null | undefined) => url?.split('/').pop() ?? null;

// ---------------------------------------------------------------- DM: Link und Inhalt

displayRouter.get('/stories/:storyId', requireAuth, async (req, res) => {
  res.json(await settings(await dmStory(req)));
});

/** Neuen Link erzeugen (ein alter wird ungültig, verbundene Anzeigen werden getrennt) */
displayRouter.post('/stories/:storyId/token', requireAuth, async (req, res) => {
  const story = await dmStory(req);
  if (story.archived) throw conflict('story_archived', 'Story is archived');
  closeDisplayClients(story.id);
  const updated = await prisma.story.update({ where: { id: story.id }, data: { displayToken: randomBytes(24).toString('base64url') } });
  res.json(await settings(updated));
});

displayRouter.delete('/stories/:storyId/token', requireAuth, async (req, res) => {
  const story = await dmStory(req);
  closeDisplayClients(story.id);
  const updated = await prisma.story.update({ where: { id: story.id }, data: { displayToken: null } });
  res.json(await settings(updated));
});

/** Inhalt der Anzeige setzen (Rechte und Verweise sind schon geprüft) */
export async function setDisplayState(story: Story, state: DisplayState): Promise<Story> {
  // Karte mit eigener Geräuschkulisse/eigenem Wetter: startet automatisch, wenn sie neu auf die Anzeige kommt (auch als Karte eines Kampfs)
  const mapId = await ambientMapId(story.id, state);
  if (mapId && mapId !== (await ambientMapId(story.id, stateOf(story)))) await applyMapAmbience(story.id, mapId, false);
  const updated = await prisma.story.update({ where: { id: story.id }, data: { displayState: JSON.stringify(state) } });
  await shrinkClocks(story.id);
  publishToDisplays(story.id, { type: 'display', storyId: story.id });
  publishToStory(story.id, { type: 'display', storyId: story.id }, 'dm');
  return updated;
}

/** Inhalt umschalten: Karte, Kampf oder Handout dieser Geschichte bzw. Wartebild */
displayRouter.put('/stories/:storyId/state', requireAuth, async (req, res) => {
  const story = await dmStory(req);
  const state = validate(displayStateSchema, req.body);
  if (state.kind === 'scene') {
    const imageId = imageIdOf(state.imageUrl);
    if (imageId && !(await prisma.dmNoteImage.count({ where: { id: imageId, storyId: story.id } }))) throw notFound();
  } else if (state.kind !== 'idle' && state.kind !== 'stats') {
    const where = { id: state.id, storyId: story.id };
    const found =
      state.kind === 'map' ? await prisma.storyMap.count({ where }) : state.kind === 'combat' ? await prisma.encounter.count({ where }) : state.kind === 'board' ? await prisma.questBoard.count({ where }) : state.kind === 'recap' ? await prisma.boardPost.count({ where: { ...where, deletedAt: null } }) : await prisma.handout.count({ where });
    if (!found) throw notFound();
  }
  if (state.kind === 'board' && state.back) {
    const where = { id: state.back.id, storyId: story.id };
    if (!(state.back.kind === 'map' ? await prisma.storyMap.count({ where }) : await prisma.encounter.count({ where }))) throw notFound();
    // zeigt die Anzeige diese Karte schon (z. B. als Kampf), geht es genau dorthin zurück
    const now = stateOf(story);
    const from = now.kind === 'board' ? now.back : now;
    if ((from?.kind === 'map' || from?.kind === 'combat') && (await shownMapId(story.id, from)) === (await shownMapId(story.id, state.back))) state.back = from;
  }
  res.json(await settings(await setDisplayState(story, state)));
});

/** Geräuschkulisse und Wetter setzen (DM); die Audiodatei muss zur Geschichte gehören */
displayRouter.put('/stories/:storyId/ambience', requireAuth, async (req, res) => {
  const story = await dmStory(req);
  const next = ambienceSchema.parse({ ...ambienceOf(story), ...validate(patchSchema(ambienceSchema), req.body) });
  if (next.soundId && !(await prisma.storySound.count({ where: { id: next.soundId, storyId: story.id, kind: 'music' } }))) throw notFound();
  if (!next.soundId) next.playing = false;
  const updated = await prisma.story.update({ where: { id: story.id }, data: { displayAmbience: JSON.stringify(next) } });
  publishToDisplays(story.id, { type: 'display', storyId: story.id });
  publishToStory(story.id, { type: 'display', storyId: story.id }, 'dm');
  res.json(await settings(updated));
});

/** Kurzes Geräusch über der Musik abspielen; displays = so viele Anzeigen sind gerade verbunden */
displayRouter.post('/stories/:storyId/effects', requireAuth, async (req, res) => {
  const story = await dmStory(req);
  const input = validate(playEffectSchema, req.body);
  if ('soundId' in input && !(await prisma.storySound.count({ where: { id: input.soundId, storyId: story.id, kind: 'effect' } }))) throw notFound();
  publishToDisplays(story.id, { type: 'display_sound', storyId: story.id, volume: ambienceOf(story).effectVolume, ...input });
  res.json({ displays: displayCount(story.id) });
});

/** Würfe auf der Anzeige ein-/ausschalten */
displayRouter.put('/stories/:storyId/rolls', requireAuth, async (req, res) => {
  const story = await dmStory(req);
  const { rolls } = validate(z.object({ rolls: z.boolean() }), req.body);
  const updated = await prisma.story.update({ where: { id: story.id }, data: { displayRolls: rolls } });
  publishToStory(story.id, { type: 'display', storyId: story.id }, 'dm');
  res.json(await settings(updated));
});

// ---------------------------------------------------------------- Anzeige (ohne Anmeldung, nur mit Link)

async function byToken(req: Request) {
  const token = String(req.params.token);
  const story = token.length >= 20 ? await prisma.story.findUnique({ where: { displayToken: token } }) : null;
  if (!story) throw notFound('display_not_found', 'Display link not found');
  return story;
}

displayRouter.get('/t/:token', async (req, res) => {
  const story = await byToken(req);
  const state = stateOf(story);
  const base = `/api/display/t/${story.displayToken}`;
  const out: DisplayDto = { storyName: story.name, state, map: null, encounter: null, handout: null, board: null, scene: null, diceStats: null, recap: null, clocks: await displayClocks(story.id), ambience: { ...ambienceOf(story), soundUrl: null, soundName: null } };
  if (out.ambience.soundId) {
    const snd = await prisma.storySound.findFirst({ where: { id: out.ambience.soundId, storyId: story.id }, select: { id: true, name: true } });
    if (snd) Object.assign(out.ambience, { soundUrl: `${base}/sounds/${snd.id}`, soundName: snd.name });
  }
  if (state.kind === 'combat') out.encounter = await displayEncounterDto(state.id, story.id, base);
  const mapId = await shownMapId(story.id, state);
  if (mapId) {
    const m = await prisma.storyMap.findFirst({ where: { id: mapId, storyId: story.id } });
    if (m) out.map = await displayMapDto(m, base);
  }
  if (state.kind === 'handout') {
    const h = await prisma.handout.findFirst({ where: { id: state.id, storyId: story.id } });
    if (h) out.handout = { id: h.id, title: h.title, body: h.body, imageUrl: h.imageUrl ? `${base}/handouts/${h.id}/image` : null };
  }
  if (state.kind === 'scene') out.scene = { title: state.title, subtitle: state.subtitle, imageUrl: state.imageUrl ? `${base}/scene/${imageIdOf(state.imageUrl)}` : null };
  if (state.kind === 'board') {
    const board = await displayBoard(state.id, story.id);
    if (board)
      out.board = {
        ...board,
        // Bilder im Text lädt die Anzeige ohne Anmeldung nicht, nur das Bild des Briefs hat eine eigene Adresse
        letters: (await shownLetters(story.id, state)).map((l) => ({ id: l.id, title: l.title, body: l.body.replace(/!\[[^\]]*\]\([^)]*\)/g, ''), kind: l.kind as LetterKind, sender: l.sender, imageUrl: l.imageUrl ? `${base}/letters/${l.id}/image?v=${imageIdOf(l.imageUrl)}` : null })),
      };
  }
  if (state.kind === 'recap') {
    const p = await prisma.boardPost.findFirst({ where: { id: state.id, storyId: story.id, deletedAt: null }, select: { title: true, body: true, createdAt: true } });
    if (p) out.recap = { title: p.title, body: recapForDisplay(p.body), date: p.createdAt.toISOString() };
  }
  if (state.kind === 'stats') out.diceStats = await diceStats(story.id, 'session');
  res.setHeader('Cache-Control', 'no-store');
  res.json(out);
});

displayRouter.get('/t/:token/events', async (req, res) => {
  const story = await byToken(req);
  addDisplayClient(story.id, res);
});

displayRouter.get('/t/:token/maps/:mapId/image', async (req, res) => {
  const story = await byToken(req);
  const mapId = String(req.params.mapId);
  if ((await shownMapId(story.id, stateOf(story))) !== mapId) throw notFound();
  const m = await prisma.storyMap.findFirst({ where: { id: mapId, storyId: story.id } });
  const img = m ? await displayMapImage(m, requestedWidth(req.query.w)) : null;
  if (!img) throw notFound();
  res.setHeader('Content-Type', img.type);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(img.data);
});

/** Zeichnungen auf der gerade gezeigten Karte */
displayRouter.get('/t/:token/maps/:mapId/drawings', async (req, res) => {
  const story = await byToken(req);
  const mapId = String(req.params.mapId);
  if ((await shownMapId(story.id, stateOf(story))) !== mapId) throw notFound();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ strokes: (await strokesOf(mapId)).map((s) => ({ ...s, userId: '' })) });
});

/** Lichtstimmung der gerade gezeigten Karte */
displayRouter.get('/t/:token/maps/:mapId/light', async (req, res) => {
  const story = await byToken(req);
  const mapId = String(req.params.mapId);
  if ((await shownMapId(story.id, stateOf(story))) !== mapId) throw notFound();
  const m = await prisma.storyMap.findFirst({ where: { id: mapId, storyId: story.id } });
  if (!m) throw notFound();
  const img = await displayMapLight(m);
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(img);
});

/** Bilder von Charakteren, Monstern und NPCs, die die Anzeige gerade zeigt (Karte oder Kampf) */
displayRouter.get('/t/:token/portraits/:characterId', async (req, res) => {
  const story = await byToken(req);
  const state = stateOf(story), cid = String(req.params.characterId);
  const mapId = await shownMapId(story.id, state);
  const shown =
    (!!mapId && (await prisma.storyMap.count({ where: { id: mapId, storyId: story.id, tokens: { contains: `"characterId":"${cid}"` } } })) > 0) ||
    (state.kind === 'combat' && (await prisma.combatant.count({ where: { characterId: cid, character: { storyId: story.id }, encounterId: state.id, encounter: { storyId: story.id } } })) > 0);
  if (!shown) throw notFound();
  sendFace(res, await portraitThumb(cid));
});
displayRouter.get('/t/:token/faces/combatant/:id', async (req, res) => {
  const story = await byToken(req);
  const state = stateOf(story), id = String(req.params.id);
  const c = await prisma.combatant.findFirst({ where: { id, hidden: false, encounter: { storyId: story.id } }, select: { encounterId: true } });
  const mapId = c && (await shownMapId(story.id, state));
  const shown = !!c && ((state.kind === 'combat' && c.encounterId === state.id) || (!!mapId && (await prisma.storyMap.count({ where: { id: mapId, storyId: story.id, tokens: { contains: `"combatantId":"${id}"` } } })) > 0));
  if (!shown) throw notFound();
  sendFace(res, await faceThumb(story.id, 'combatant', id));
});
displayRouter.get('/t/:token/faces/npc/:id', async (req, res) => {
  const story = await byToken(req);
  const id = String(req.params.id);
  const mapId = await shownMapId(story.id, stateOf(story));
  if (!mapId || !(await npcOnShownMap(story.id, id, mapId))) throw notFound();
  sendFace(res, await faceThumb(story.id, 'npc', id));
});

async function sendStoryImage(res: import('express').Response, storyId: string, imageId: string | null | undefined) {
  const img = imageId ? await prisma.dmNoteImage.findFirst({ where: { id: imageId, storyId } }) : null;
  const m = img?.data.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
  if (!m) throw notFound();
  res.setHeader('Content-Type', m[1]);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.send(Buffer.from(m[2], 'base64'));
}

/** gerade gewählte Audiodatei (mit Range-Unterstützung, damit Browser spulen/streamen können) */
displayRouter.get('/t/:token/sounds/:soundId', async (req, res) => {
  const story = await byToken(req);
  if (ambienceOf(story).soundId !== req.params.soundId) throw notFound();
  await sendSound(req, res, story.id, String(req.params.soundId));
});

/** eigene kurze Geräusche der Geschichte (die Kennung kennt nur, wer das Signal des DMs bekommen hat) */
displayRouter.get('/t/:token/effects/:soundId', async (req, res) => {
  const story = await byToken(req);
  const id = String(req.params.soundId);
  if (!(await prisma.storySound.count({ where: { id, storyId: story.id, kind: 'effect' } }))) throw notFound();
  await sendSound(req, res, story.id, id);
});

displayRouter.get('/t/:token/scene/:imageId', async (req, res) => {
  const story = await byToken(req);
  const state = stateOf(story);
  if (state.kind !== 'scene' || imageIdOf(state.imageUrl) !== req.params.imageId) throw notFound();
  await sendStoryImage(res, story.id, imageIdOf(state.imageUrl));
});

displayRouter.get('/t/:token/letters/:letterId/image', async (req, res) => {
  const story = await byToken(req);
  const l = (await shownLetters(story.id, stateOf(story))).find((x) => x.id === req.params.letterId);
  if (!l) throw notFound();
  await sendStoryImage(res, story.id, imageIdOf(l.imageUrl));
});

displayRouter.get('/t/:token/handouts/:handoutId/image', async (req, res) => {
  const story = await byToken(req);
  const state = stateOf(story);
  if (state.kind !== 'handout' || state.id !== req.params.handoutId) throw notFound();
  const h = await prisma.handout.findFirst({ where: { id: state.id, storyId: story.id } });
  const imageId = h?.imageUrl?.split('/').pop();
  await sendStoryImage(res, story.id, imageId);
});
