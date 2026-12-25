import { useEffect, useId, useMemo, useRef } from 'react';
import { FOG_SUB, computeDaylight, decodeFogDetail, exploredMask, gridOf, reliefOf, roomShade, shadeSvg, sightPath, type FogDetail, type ShadeLayer, type StoryMapDto, type MapGrid, type SightArea } from '@zauberbuch/shared';
import { gridBoxStyle } from './gridStyle';

/** Schleier in Teilfeld-Auflösung: `hidden` über Unerkundetem, `seen` über Erkundetem (Deckkraft 0–1) */
export function paintVeil(cv: HTMLCanvasElement, g: MapGrid, cells: boolean[], detail: FogDetail, hidden: number, seen: number) {
  cv.width = g.cols * FOG_SUB;
  cv.height = g.rows * FOG_SUB;
  const c = cv.getContext('2d')!;
  const img = c.createImageData(cv.width, cv.height);
  exploredMask(g, cells, detail).forEach((open, i) => {
    img.data[i * 4] = 11;
    img.data[i * 4 + 1] = 8;
    img.data[i * 4 + 2] = 6;
    img.data[i * 4 + 3] = Math.round((open ? seen : hidden) * 255);
  });
  c.putImageData(img, 0, 0);
}

/** Sichtbereich aus einem Schleier ausschneiden (Zeichenfläche in Rasterkoordinaten) */
export function cutSight(c: CanvasRenderingContext2D, area: SightArea) {
  c.save();
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = '#000';
  c.fill(new Path2D(sightPath(area.near)));
  if (area.far.length && area.lit.length) {
    c.clip(new Path2D(sightPath(area.lit)));
    c.fill(new Path2D(sightPath(area.far)));
  }
  c.restore();
}

/** Schatten in Räumen auf eine Zeichenfläche in Rasterkoordinaten */
export function paintShade(c: CanvasRenderingContext2D, layers: ShadeLayer[], scratch: HTMLCanvasElement) {
  for (const l of layers) {
    scratch.width = c.canvas.width;
    scratch.height = c.canvas.height;
    const s = scratch.getContext('2d')!;
    s.setTransform(c.getTransform());
    s.fill(new Path2D(sightPath(l.area)));
    s.globalCompositeOperation = 'destination-out';
    s.fill(new Path2D(sightPath(l.cut)));
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = l.alpha;
    c.drawImage(scratch, 0, 0);
    c.restore();
  }
}

/** Dämmrige und dunkle Räume für den DM; Spielern brennt der Server dieselben Schatten ins Bild */
export function RoomShade({ map }: { map: StoryMapDto }) {
  const id = useId();
  const g = gridOf(map);
  const html = useMemo(() => {
    const day = map.indoor ? computeDaylight(g, map.walls, map.lighting, map.skies) : null;
    const lamps = [...map.tokens.filter((x) => x.light > 0).map((x) => ({ x: x.x, y: x.y, bright: x.light })), ...map.lights.filter((x) => x.on)];
    return day && shadeSvg(roomShade(g, map.walls, day, lamps, reliefOf(map)), id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.indoor, map.walls, map.lighting, map.skies, map.tokens, map.lights, map.heights, map.cols, map.rows, map.gridX0, map.gridY0, map.cell, map.aspect, id]);
  if (!html) return null;
  // nur Zahlen aus shadeSvg, kein Text von außen
  return <svg className="pointer-events-none absolute" style={gridBoxStyle(g)} viewBox={`0 0 ${g.cols} ${g.rows}`} preserveAspectRatio="none" aria-hidden="true" data-testid="room-shade" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Nebel für den DM: halbdurchsichtig über Unerkundetem; mit `sight` zusätzlich dunkel, was die Gruppe gerade nicht sieht */
export function DmFog({ g, cells, detail, painted, sight }: { g: MapGrid; cells: boolean[]; detail: string; painted: Set<number>; sight: SightArea | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const id = useId();
  useEffect(() => {
    const parts = decodeFogDetail(detail);
    // eben übermalte Felder sind schon ganz offen bzw. verdeckt, bevor der Server antwortet
    painted.forEach((n) => parts.delete(n));
    paintVeil(ref.current!, g, cells, parts, 0.55, 0);
  }, [g, cells, detail, painted]);
  const paths = useMemo(() => sight && { near: sightPath(sight.near), far: sightPath(sight.far), lit: sightPath(sight.lit) }, [sight]);
  return (
    <>
      <canvas ref={ref} className="pointer-events-none absolute" style={gridBoxStyle(g)} aria-hidden="true" data-testid="dm-fog" />
      {paths && (
        <svg className="pointer-events-none absolute" style={gridBoxStyle(g)} viewBox={`0 0 ${g.cols} ${g.rows}`} preserveAspectRatio="none" aria-hidden="true" data-testid="party-sight">
          <clipPath id={`${id}l`}>
            <path d={paths.lit} />
          </clipPath>
          <mask id={`${id}m`} maskUnits="userSpaceOnUse" x={0} y={0} width={g.cols} height={g.rows}>
            <rect width={g.cols} height={g.rows} fill="#fff" />
            <path d={paths.near} />
            {paths.far && paths.lit && <path d={paths.far} clipPath={`url(#${id}l)`} />}
          </mask>
          <rect width={g.cols} height={g.rows} fillOpacity={0.5} mask={`url(#${id}m)`} />
        </svg>
      )}
    </>
  );
}
