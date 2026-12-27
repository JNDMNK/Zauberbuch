import { ambienceSchema, displayStateSchema, type Ambience, type DisplayState } from '@zauberbuch/shared';
import { prisma } from './prisma';
import { publishToDisplays, publishToStory } from './events';

const parse = (raw: string): Ambience => {
  try {
    return ambienceSchema.parse(JSON.parse(raw || '{}'));
  } catch {
    return ambienceSchema.parse({});
  }
};

/** Was die Tisch-Anzeige gerade zeigt */
export const displayStateOf = (s: { displayState: string }): DisplayState => {
  try {
    const r = displayStateSchema.safeParse(JSON.parse(s.displayState));
    return r.success ? r.data : { kind: 'idle' };
  } catch {
    return { kind: 'idle' };
  }
};

/** Karte, die dabei zu sehen ist (direkt oder als Karte des gezeigten Kampfs) */
export async function shownMapId(storyId: string, state: DisplayState): Promise<string | null> {
  if (state.kind === 'map') return state.id;
  if (state.kind === 'combat') return (await prisma.encounter.findFirst({ where: { id: state.id, storyId }, select: { mapId: true } }))?.mapId ?? null;
  return null;
}

/** Karte, deren Musik und Wetter gerade gelten: wie shownMapId, auch während darüber ein von ihr geöffnetes Brett zu sehen ist */
export const ambientMapId = (storyId: string, state: DisplayState) => shownMapId(storyId, state.kind === 'board' && state.back ? state.back : state);

/**
 * Geräuschkulisse/Wetter der Tisch-Anzeige aus anderen Bereichen ändern (Reise-Modus, Karten); ungültige Geräusche
 * werden ignoriert. `publish = false`, wenn der Aufrufer die Anzeige ohnehin gleich benachrichtigt.
 */
export async function updateAmbience(storyId: string, patch: Partial<Ambience>, publish = true) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { displayAmbience: true } });
  if (!story) return;
  const next = ambienceSchema.parse({ ...parse(story.displayAmbience), ...patch });
  if (patch.soundId && !(await prisma.storySound.count({ where: { id: patch.soundId, storyId, kind: 'music' } }))) {
    // gelöschte Audiodatei: was gerade läuft bleibt, das Wetter gilt trotzdem
    const old = parse(story.displayAmbience);
    Object.assign(next, { soundId: old.soundId, playing: old.playing });
  }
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

/** Musik oder Wetter einer Karte geändert, die gerade auf der Tisch-Anzeige zu sehen ist: sofort übernehmen */
export async function mapAmbienceChanged(map: { id: string; storyId: string; soundId: string | null }, input: { soundId?: string | null; weather?: Ambience['weather'] | 'keep' }) {
  if (input.soundId === undefined && input.weather === undefined) return;
  const story = await prisma.story.findUnique({ where: { id: map.storyId }, select: { displayState: true, displayAmbience: true } });
  if (!story || (await ambientMapId(map.storyId, displayStateOf(story))) !== map.id) return;
  const patch: Partial<Ambience> = {};
  if (input.soundId) Object.assign(patch, { soundId: input.soundId, playing: true });
  // „keine“ hält nur die Musik dieser Karte an, nicht eine von Hand gestartete
  else if (input.soundId === null && map.soundId && parse(story.displayAmbience).soundId === map.soundId) patch.playing = false;
  if (input.weather && input.weather !== 'keep') patch.weather = input.weather;
  if (Object.keys(patch).length) await updateAmbience(map.storyId, patch);
}

/** Ein Kampf hat eine andere Karte bekommen: zeigt die Anzeige ihn gerade, starten Musik und Wetter der neuen Karte */
export async function encounterMapChanged(storyId: string, encounterId: string, mapId: string) {
  const story = await prisma.story.findUnique({ where: { id: storyId }, select: { displayState: true } });
  const shown = story && displayStateOf(story);
  const state = shown?.kind === 'board' ? shown.back : shown;
  if (state?.kind === 'combat' && state.id === encounterId) await applyMapAmbience(storyId, mapId);
}
