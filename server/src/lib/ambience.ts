import { ambienceSchema, type Ambience } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { publishToDisplays, publishToStory } from './events';

const parse = (raw: string): Ambience => {
  try {
    return ambienceSchema.parse(JSON.parse(raw || '{}'));
  } catch {
    return ambienceSchema.parse({});
  }
};

/**
 * Geräuschkulisse/Wetter der Tisch-Anzeige aus anderen Bereichen ändern (Reise-Modus, Karten); ungültige Geräusche
 * werden ignoriert. `publish = false`, wenn der Aufrufer die Anzeige ohnehin gleich benachrichtigt.
 */
export async function updateAmbience(storyId: string, patch: Partial<Ambience>, publish = true) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { displayAmbience: true } });
  if (!story) return;
  const next = ambienceSchema.parse({ ...parse(story.displayAmbience), ...patch });
  if (next.soundId && !(await prisma.storySound.count({ where: { id: next.soundId, storyId } }))) return;
  if (!next.soundId) next.playing = false;
  await prisma.story.update({ where: { id: storyId }, data: { displayAmbience: JSON.stringify(next) } });
  if (!publish) return;
  publishToDisplays(storyId, { type: 'display', storyId });
  publishToStory(storyId, { type: 'display', storyId }, 'dm');
}

/** Geräuschkulisse und Wetter einer Karte übernehmen (falls hinterlegt) */
export async function applyMapAmbience(storyId: string, mapId: string, publish = true) {
  const m = await prisma.storyMap.findFirst({ where: { id: mapId, storyId }, select: { soundId: true, weather: true } });
  if (!m) return;
  const patch: Partial<Ambience> = {};
  if (m.soundId) Object.assign(patch, { soundId: m.soundId, playing: true });
  if (m.weather && m.weather !== 'keep') patch.weather = m.weather as Ambience['weather'];
  if (Object.keys(patch).length) await updateAmbience(storyId, patch, publish);
}
