import { describe, expect, it } from 'vitest';
import { addRoom, addWall, closeOpening, emptyPlan, floorAt, floorAtPoint, openingNear, openings, paintRoom, placeOpening, planRooms, restyleRoom, restyleWall, roomNear, setEdges, setRound, wallNear, type MapPlan } from '@zauberbuch/shared';

/** zwei Räume nebeneinander: (2,2)–(5,5) und (6,2)–(8,5), Tür dazwischen */
const house = () => setEdges(addRoom(addRoom(emptyPlan(14, 10, 'g'), 2, 2, 4, 4, 'w'), 6, 2, 3, 4, 'w'), ['v6,3'], 'door');
const room = (p: MapPlan, x: number, y: number) => roomNear(p, planRooms(p).rooms, { x, y });

describe('Auswählen im Karten-Editor', () => {
  it('findet Türen, ändert ihre Breite am gemerkten Punkt und mauert sie zu', () => {
    const p = house(), door = openingNear(p, { x: 6.2, y: 3.4 }, 0.35)!;
    expect(door).toMatchObject({ id: 'plan-v6,3', kind: 'door', n: 1, mid: { x: 6, y: 3.5 } });
    expect(openingNear(p, { x: 6.6, y: 3.4 }, 0.35)).toBeNull();
    const wide = placeOpening(p, door.spot, door.mid, 'gate', 3);
    expect(openingNear(wide, door.mid, 0.35)).toMatchObject({ kind: 'gate', n: 3 });
    const shut = closeOpening(wide, openingNear(wide, door.mid, 0.35)!);
    expect(openings(shut)).toEqual([]);
    expect(shut.edges['v6,3']).toBe('wall');
  });

  it('Tür in einer schrägen Mauer', () => {
    const p = addWall(emptyPlan(14, 10, 's'), { x: 2, y: 2 }, { x: 7, y: 7 });
    const wall = wallNear(p, { x: 4.5, y: 4.5 }, 0.3)!;
    expect(wall.line).toBe(p.lines[0]);
    const q = placeOpening(p, wall.spot!, { x: 4.5, y: 4.5 }, 'door', 2);
    const door = openingNear(q, { x: 4.5, y: 4.5 }, 0.3)!;
    expect(door).toMatchObject({ kind: 'door', n: 2 });
    expect(closeOpening(q, door).lines[0].holes).toEqual([]);
    expect(restyleWall(p, wall, 'wood').lines[0].style).toBe('wood');
  });

  it('gerade Mauer reicht bis zur nächsten Ecke oder Abzweigung; die Tür darin bleibt eine Tür', () => {
    const p = house();
    expect(wallNear(p, { x: 3.5, y: 2.1 }, 0.3)!.keys).toEqual(['h2,2', 'h3,2', 'h4,2', 'h5,2']);
    const w = wallNear(p, { x: 6.05, y: 5.5 }, 0.3)!;
    expect(w.keys).toEqual(['v6,2', 'v6,3', 'v6,4', 'v6,5']);
    const q = restyleWall(p, w, 'bars');
    expect([q.edges['v6,3'], q.styles['v6,3'], q.styles['h2,2']]).toEqual(['door', 'bars', undefined]);
    expect(restyleWall(q, wallNear(q, { x: 6, y: 5.5 }, 0.3)!, 'stone').styles).toEqual({});
  });

  it('runde Ecke: eigenes Mauerstück ohne Platz für Türen', () => {
    const p = setRound(house(), '2,2', 2);
    const w = wallNear(p, { x: 2.6, y: 2.6 }, 0.3)!;
    expect([w.spot, w.keys.length]).toEqual([null, 4]);
  });

  it('Raum: Boden und Mauerart nur in diesem Raum', () => {
    const p = house(), r = room(p, 3.5, 3.5)!;
    expect(r).toMatchObject({ floor: 'w', style: 'stone', rect: { i: 2, j: 2, w: 4, h: 4 } });
    expect(r.keys).toHaveLength(16);
    const q = restyleRoom(paintRoom(p, planRooms(p).rooms, r.id, 'm'), r, 'brick');
    expect([floorAt(q, 2, 2), floorAt(q, 5, 5), floorAt(q, 6, 3), floorAt(q, 1, 1)]).toEqual(['m', 'm', 'w', 'g']);
    expect([q.styles['h2,2'], q.styles['v6,3'], q.styles['h7,2']]).toEqual(['brick', 'brick', undefined]);
    expect(room(p, 12, 8)).toBeNull();
  });

  it('schräge Ecken: der Boden endet an der Mauer', () => {
    const p = addRoom(emptyPlan(14, 10, 'g'), 2, 2, 6, 6, 'w', true), r = room(p, 5, 5)!;
    expect(r.lines).toHaveLength(4);
    const q = paintRoom(p, planRooms(p).rooms, r.id, 'm');
    const l = r.lines[0], cx = (l.x1 + l.x2) / 2, cy = (l.y1 + l.y2) / 2, away = (s: number) => ({ x: cx + Math.sign(cx - 5) * s, y: cy + Math.sign(cy - 5) * s });
    expect(floorAtPoint(q, away(0.2).x, away(0.2).y)).toBe('g');
    expect(floorAtPoint(q, away(-0.2).x, away(-0.2).y)).toBe('m');
  });
});
