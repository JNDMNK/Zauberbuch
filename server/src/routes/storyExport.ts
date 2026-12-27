import express, { Router } from "express";
import { randomBytes } from "node:crypto";
import { CLOCK_MAX, CLOCK_MIN, CLOCK_TONES, MAX_CONTAINERS, containerSaveSchema } from "@zauberbuch/shared";
import { prisma } from "../lib/prisma";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors";
import { requireAuth } from "../middleware/auth";
import { storyRole } from "../lib/stories";
import { publishToStory } from "../lib/events";

/**
 * Geschichte exportieren/importieren: Die vorbereiteten Inhalte des DMs (Kampagnenbuch mit Bildern, Karten, Kalender,
 * Handouts, Briefe, NPCs, Quests mit Brettern, Fraktionen, Sitzungspläne, Fortschrittsuhren) als JSON-Datei – zum Sichern, Umziehen oder um ein
 * Abenteuer in einer anderen Runde wiederzuverwenden. Spielerbezogenes (Charaktere, Chat, Würfe, Kämpfe, Gruppenkasse,
 * Mitglieder) bleibt draußen. Beim Import bekommen alle Einträge neue Kennungen; Verweise untereinander (auch in Texten,
 * Bildadressen und JSON-Feldern) werden umgeschrieben.
 */
export const storyExportRouter = Router();
storyExportRouter.use(requireAuth);

export const EXPORT_FORMAT = "zauberbuch-story";

type Kind = "s" | "sn" | "n" | "nn" | "f" | "b" | "d" | "dn";
type Spec = Record<string, Kind>;

/** erlaubte Felder je Tabelle (alles andere wird beim Import ignoriert) */
const SPECS = {
  images: { id: "s", data: "s", public: "b" },
  notes: {
    id: "s",
    title: "s",
    body: "s",
    position: "n",
    parentId: "sn",
    kind: "s",
    status: "s",
    tags: "s",
    pinned: "b",
    gameDate: "s",
    sessionDate: "s",
    xp: "nn",
    tableRows: "s",
    monsters: "s",
    sharedInfo: "s",
    createdAt: "d",
  },
  maps: {
    id: "s",
    name: "s",
    imageUrl: "s",
    cols: "n",
    rows: "n",
    fogEnabled: "b",
    fog: "s",
    fogDetail: "s",
    markers: "s",
    tokens: "s",
    autoFog: "b",
    lighting: "s",
    indoor: "b",
    roofs: "b",
    tvView: "s",
    skies: "s",
    walls: "s",
    links: "s",
    terrain: "s",
    letters: "s",
    lights: "s",
    gridX0: "f",
    gridY0: "f",
    cell: "f",
    aspect: "f",
    plan: "s",
    building: "s",
    floor: "n",
    floorLabel: "s",
  },
  events: {
    id: "s",
    title: "s",
    description: "s",
    year: "n",
    month: "n",
    day: "n",
    yearly: "b",
    public: "b",
    kind: "s",
  },
  handouts: { id: "s", title: "s", body: "s", imageUrl: "sn" },
  letters: {
    id: "s",
    title: "s",
    body: "s",
    imageUrl: "sn",
    kind: "s",
    sender: "s",
    stays: "b",
    note: "s",
  },
  keys: { id: "s", name: "s" },
  npcs: {
    id: "s",
    name: "s",
    role: "s",
    location: "s",
    attitude: "s",
    description: "s",
    imageUrl: "sn",
    revealed: "b",
    dmNoteId: "sn",
  },
  boards: { id: "s", name: "s", description: "s" },
  quests: {
    id: "s",
    title: "s",
    description: "s",
    giverNpcId: "sn",
    giver: "s",
    reward: "s",
    status: "s",
    dueYear: "nn",
    dueMonth: "nn",
    dueDay: "nn",
    public: "b",
    draft: "b",
    boardId: "sn",
    objectives: "s",
    nextQuestId: "sn",
    reputation: "s",
    doneYear: "nn",
    doneMonth: "nn",
    doneDay: "nn",
  },
  factions: {
    id: "s",
    name: "s",
    description: "s",
    reputation: "n",
    public: "b",
  },
  plans: { id: "s", title: "s", steps: "s", current: "n" },
  // Stand und Sichtbarkeit gehören zur Runde: importierte Uhren sind leer und verborgen
  clocks: { id: "s", name: "s", segments: "n", tone: "s", note: "s", createdAt: "d" },
} satisfies Record<string, Spec>;
type Table = keyof typeof SPECS;
const TABLES = Object.keys(SPECS) as Table[];

type Row = Record<string, unknown>;
const pick = (row: Row, spec: Spec): Row =>
  Object.fromEntries(
    Object.keys(spec)
      .filter((k) => k in row)
      .map((k) => [
        k,
        row[k] instanceof Date ? (row[k] as Date).toISOString() : row[k],
      ]),
  );

async function dmOf(req: express.Request) {
  const storyId = String(req.params.storyId);
  const story = await prisma.story.findUnique({
    where: { id: storyId },
    select: { id: true, name: true, archived: true },
  });
  const role = story ? await storyRole(req.user!, storyId) : null;
  if (!story || !role) throw notFound("story_not_found", "Story not found");
  if (role !== "dm") throw forbidden();
  return story;
}

// ---------------------------------------------------------------- Export

storyExportRouter.get("/stories/:storyId/export", async (req, res) => {
  const story = await dmOf(req);
  const where = { storyId: story.id };
  const [
    images,
    notes,
    maps,
    calendar,
    events,
    handouts,
    letters,
    keys,
    npcs,
    boards,
    quests,
    factions,
    plans,
    clocks,
  ] = await Promise.all([
    prisma.dmNoteImage.findMany({ where }),
    prisma.dmNote.findMany({ where, orderBy: { position: "asc" } }),
    prisma.storyMap.findMany({
      where,
      include: { containers: { include: { items: { orderBy: { position: "asc" } } } } },
    }),
    prisma.storyCalendar.findUnique({ where }),
    prisma.calendarEvent.findMany({ where }),
    prisma.handout.findMany({ where }),
    prisma.letter.findMany({ where }),
    prisma.doorKey.findMany({ where }),
    // Notizen der Spieler zu NPCs und eigene NPCs der Spieler gehören nicht dazu
    prisma.storyNpc.findMany({ where: { ...where, ownerId: null } }),
    prisma.questBoard.findMany({ where }),
    prisma.quest.findMany({ where }),
    prisma.faction.findMany({ where }),
    prisma.sessionPlan.findMany({ where }),
    prisma.storyClock.findMany({ where }),
  ]);
  // Figuren von Charakteren und Kampfteilnehmern gehören zur Runde, nicht zum Abenteuer
  const cleanTokens = (json: string) => {
    try {
      const list = JSON.parse(json) as {
        characterId?: unknown;
        combatantId?: unknown;
      }[];
      return JSON.stringify(
        Array.isArray(list)
          ? list.filter((t) => !t.characterId && !t.combatantId)
          : [],
      );
    } catch {
      return "[]";
    }
  };
  // wer sich an einem Schloss versucht hat, ebenso
  const cleanWalls = (json: string) =>
    json.replace(/"tried":\[[^\]]*\]/g, '"tried":[]');
  const out = {
    format: EXPORT_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    story: { name: story.name },
    calendar: calendar
      ? {
          config: calendar.config,
          year: calendar.year,
          month: calendar.month,
          day: calendar.day,
          hour: calendar.hour,
        }
      : null,
    images: images.map((r) => pick(r, SPECS.images)),
    notes: notes.map((r) => pick(r, SPECS.notes)),
    maps: maps.map((r) => ({
      ...pick({ ...r, tokens: cleanTokens(r.tokens), walls: cleanWalls(r.walls) }, SPECS.maps),
      // Behälter mit Inhalt; für wen sie offen sind und wer etwas nahm, gehört zur Runde
      containers: r.containers.map(
        ({ thingId, name, note, x, y, pp, gp, ep, sp, cp, items }) => ({
          thingId,
          name,
          note,
          x,
          y,
          coins: { pp, gp, ep, sp, cp },
          items: items.map(({ name, qty, magicItemId, catalogId, keyId }) => ({
            name,
            qty,
            magicItemId,
            catalogId,
            keyId,
          })),
        }),
      ),
    })),
    events: events.map((r) => pick(r, SPECS.events)),
    handouts: handouts.map((r) => pick(r, SPECS.handouts)),
    letters: letters.map((r) => pick(r, SPECS.letters)),
    keys: keys.map((r) => pick(r, SPECS.keys)),
    npcs: npcs.map((r) => pick(r, SPECS.npcs)),
    boards: boards.map((r) => pick(r, SPECS.boards)),
    // Angebote an einzelne Charaktere gelten nur in dieser Runde
    quests: quests.map((r) => pick(r, SPECS.quests)),
    factions: factions.map((r) => pick(r, SPECS.factions)),
    plans: plans.map((r) => pick(r, SPECS.plans)),
    clocks: clocks.map((r) => pick(r, SPECS.clocks)),
  };
  const file = `${
    story.name
      .replace(/[^\p{L}\p{N} _-]+/gu, "")
      .trim()
      .replace(/\s+/g, "-") || "geschichte"
  }.zauberbuch.json`;
  res.setHeader(
    "Content-Disposition",
    `attachment; filename*=UTF-8''${encodeURIComponent(file)}`,
  );
  res.json(out);
});

// ---------------------------------------------------------------- Import

const ID_RE = /^[a-z0-9]{10,40}$/;
const IMAGE_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const LIMITS: Record<Table, number> = {
  images: 2000,
  notes: 5000,
  maps: 500,
  events: 5000,
  handouts: 2000,
  letters: 2000,
  keys: 2000,
  npcs: 5000,
  boards: 200,
  quests: 5000,
  factions: 500,
  plans: 500,
  clocks: 500,
};
const largeJson = express.json({ limit: "300mb" });

/** Feld prüfen und in den passenden Typ bringen; undefined = weglassen (Standardwert der Datenbank) */
function coerce(v: unknown, kind: Kind): unknown {
  switch (kind) {
    case "s":
      return typeof v === "string" ? v.slice(0, 2_000_000) : undefined;
    case "sn":
      return v === null
        ? null
        : typeof v === "string"
          ? v.slice(0, 2000)
          : undefined;
    case "n":
      return typeof v === "number" && Number.isInteger(v) && Math.abs(v) < 1e9
        ? v
        : undefined;
    case "nn":
      return v === null ? null : coerce(v, "n");
    case "f":
      return typeof v === "number" && Number.isFinite(v) ? v : undefined;
    case "b":
      return typeof v === "boolean" ? v : undefined;
    case "d":
    case "dn":
      return typeof v === "string" && !Number.isNaN(Date.parse(v))
        ? new Date(v)
        : kind === "dn" && v === null
          ? null
          : undefined;
  }
}

storyExportRouter.post("/stories/:storyId/import", async (req, res, next) => {
  const story = await dmOf(req);
  if (story.archived) throw conflict("story_archived", "Story is archived");
  largeJson(req, res, (err?: unknown) => {
    if (err) return next(err);
    importInto(story.id, req.body as unknown).then(
      (counts) => res.status(201).json({ imported: counts }),
      next,
    );
  });
});

async function importInto(storyId: string, body: unknown) {
  if (
    !body ||
    typeof body !== "object" ||
    (body as Row).format !== EXPORT_FORMAT
  )
    throw badRequest("import_format", "Not a Zauberbuch story export");
  const data = body as Row;
  // 1. Zeilen einsammeln und prüfen
  const rows = {} as Record<Table, Row[]>;
  for (const t of TABLES) {
    const list = Array.isArray(data[t]) ? (data[t] as unknown[]) : [];
    if (list.length > LIMITS[t])
      throw badRequest("import_too_large", `Too many entries: ${t}`);
    rows[t] = list.filter(
      (r): r is Row =>
        !!r &&
        typeof r === "object" &&
        typeof (r as Row).id === "string" &&
        ID_RE.test((r as Row).id as string),
    );
  }
  rows.images = rows.images.filter(
    (r) => typeof r.data === "string" && IMAGE_RE.test(r.data),
  );
  // 2. neue Kennungen; alle Vorkommen alter Kennungen (auch in Texten/JSON/Bildadressen) umschreiben
  const ids = new Map<string, string>();
  for (const t of TABLES)
    for (const r of rows[t])
      if (!ids.has(r.id as string))
        ids.set(r.id as string, `c${randomBytes(12).toString("hex")}`);
  const re = ids.size
    ? new RegExp(
        [...ids.keys()].sort((a, b) => b.length - a.length).join("|"),
        "g",
      )
    : null;
  const remap = (s: string) => (re ? s.replace(re, (m) => ids.get(m) ?? m) : s);
  const fresh = new Set(ids.values());
  const clean = {} as Record<Table, Row[]>;
  for (const t of TABLES) {
    const spec: Spec = SPECS[t];
    clean[t] = rows[t].map((r) => {
      const out: Row = {};
      for (const [k, kind] of Object.entries(spec)) {
        let v = coerce(r[k], kind);
        if (typeof v === "string" && t !== "images") v = remap(v);
        else if (k === "id") v = ids.get(r.id as string);
        if (v !== undefined) out[k] = v;
      }
      return { ...out, storyId };
    });
  }
  // Pflichtfelder / Verweise auf Nicht-Exportiertes
  const has = (r: Row, ...keys: string[]) =>
    keys.every((k) => r[k] !== undefined);
  const ref = (v: unknown) =>
    typeof v === "string" && fresh.has(v) ? v : null;
  const imageOk = (v: unknown) =>
    typeof v === "string" &&
    /^\/api\/dm-notes\/images\/([a-z0-9]{10,40})$/.test(v) &&
    fresh.has(v.split("/").pop()!);
  clean.notes = clean.notes
    .filter((r) => has(r, "title"))
    .map((r) => ({ ...r, parentId: ref(r.parentId) }));
  clean.maps = clean.maps.filter(
    (r) => has(r, "name", "cols", "rows") && imageOk(r.imageUrl),
  );
  clean.events = clean.events.filter((r) =>
    has(r, "title", "year", "month", "day"),
  );
  clean.handouts = clean.handouts
    .filter((r) => has(r, "title"))
    .map((r) => ({ ...r, imageUrl: imageOk(r.imageUrl) ? r.imageUrl : null }));
  clean.letters = clean.letters
    .filter((r) => has(r, "title"))
    .map((r) => ({
      ...r,
      kind: r.kind === "note" ? "note" : "letter",
      imageUrl: imageOk(r.imageUrl) ? r.imageUrl : null,
    }));
  clean.keys = clean.keys.filter((r) => has(r, "name"));
  clean.npcs = clean.npcs
    .filter((r) => has(r, "name"))
    .map((r) => ({
      ...r,
      imageUrl: imageOk(r.imageUrl) ? r.imageUrl : null,
      dmNoteId: ref(r.dmNoteId),
    }));
  clean.boards = clean.boards.filter((r) => has(r, "name"));
  clean.quests = clean.quests
    .filter((r) => has(r, "title"))
    .map((r) => ({
      ...r,
      giverNpcId: ref(r.giverNpcId),
      boardId: ref(r.boardId),
      nextQuestId: ref(r.nextQuestId),
    }));
  clean.factions = clean.factions
    .filter((r) => has(r, "name"))
    .map((r) => ({
      ...r,
      reputation: Math.max(-3, Math.min(3, Number(r.reputation ?? 0))),
    }));
  clean.plans = clean.plans.filter((r) => has(r, "title"));
  clean.clocks = clean.clocks
    .filter((r) => has(r, "name"))
    .map((r) => ({
      ...r,
      segments: Math.max(CLOCK_MIN, Math.min(CLOCK_MAX, Number(r.segments ?? 6))),
      tone: CLOCK_TONES.find((t) => t === r.tone) ?? "danger",
    }));
  // Behälter der Karten (ältere Dateien haben keine)
  const kept = new Set(clean.maps.map((r) => r.id));
  const containers = rows.maps.flatMap((r) => {
    const mapId = ids.get(r.id as string)!;
    const seen = new Set<string>();
    const raw: unknown[] =
      kept.has(mapId) && Array.isArray(r.containers) ? r.containers : [];
    return raw.slice(0, MAX_CONTAINERS).flatMap((c) => {
      const v = containerSaveSchema.safeParse(c);
      if (!v.success) return [];
      const { name, note, x, y, coins, items } = v.data;
      const thingId =
        v.data.thingId && !seen.has(v.data.thingId) ? v.data.thingId : null;
      if (thingId) seen.add(thingId);
      const create = items.map((i, position) => ({
        ...i,
        keyId: (i.keyId && ids.get(i.keyId)) || null,
        position,
      }));
      return [
        { mapId, thingId, name, note, x, y, ...coins, items: { create } },
      ];
    });
  });
  // 3. schreiben (in einer Transaktion; Bretter vor Quests wegen Fremdschlüssel)
  const cal =
    data.calendar && typeof data.calendar === "object"
      ? (data.calendar as Row)
      : null;
  const calendar =
    cal &&
    typeof cal.config === "string" &&
    !(await prisma.storyCalendar.findUnique({ where: { storyId } }))
      ? cal
      : null;
  type Many = { createMany: (a: { data: never[] }) => Promise<unknown> };
  const MODEL: Record<Table, string> = {
    images: "dmNoteImage",
    notes: "dmNote",
    maps: "storyMap",
    events: "calendarEvent",
    handouts: "handout",
    letters: "letter",
    keys: "doorKey",
    npcs: "storyNpc",
    boards: "questBoard",
    quests: "quest",
    factions: "faction",
    plans: "sessionPlan",
    clocks: "storyClock",
  };
  await prisma.$transaction(
    async (tx) => {
      for (const t of TABLES) {
        const model = (tx as unknown as Record<string, Many>)[MODEL[t]];
        for (let i = 0; i < clean[t].length; i += 200)
          await model.createMany({
            data: clean[t].slice(i, i + 200) as never[],
          });
      }
      for (const data of containers) await tx.mapContainer.create({ data });
      if (calendar)
        await tx.storyCalendar.create({
          data: {
            storyId,
            config: calendar.config as string,
            year: Number(coerce(calendar.year, "n") ?? 1),
            month: Number(coerce(calendar.month, "n") ?? 0),
            day: Number(coerce(calendar.day, "n") ?? 1),
            hour: Number(coerce(calendar.hour, "n") ?? 8),
          },
        });
    },
    { timeout: 120_000 },
  );
  for (const type of [
    "board",
    "maps",
    "npcs",
    "quests",
    "calendar",
    "factions",
  ] as const)
    publishToStory(storyId, { type, storyId });
  publishToStory(storyId, { type: "plans", storyId }, "dm");
  publishToStory(storyId, { type: "letters", storyId }, "dm");
  publishToStory(storyId, { type: "clocks", storyId }, "dm");
  return {
    ...Object.fromEntries(TABLES.map((t) => [t, clean[t].length])),
    calendar: !!calendar,
  } as Record<Table, number> & { calendar: boolean };
}
