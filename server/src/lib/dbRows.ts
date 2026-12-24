/** Werkzeuge für rohe Tabellenzeilen als JSON (Gesamt-Sicherung und Papierkorb) */
export const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;
const literal = (s: string) => `'${s.replace(/'/g, "''")}'`;

export interface Column {
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

const isBlob = (c: Column) => /blob/i.test(c.type ?? '');

/** SQL-Ausdruck: Zeile als JSON-Objekt; Binärspalten kann JSON nicht enthalten → als Hex-Text („hex:…“) */
export function rowToJson(cols: Column[]): string {
  return `json_object(${cols.map((c) => `${literal(c.name)}, ${isBlob(c) ? `CASE WHEN ${ident(c.name)} IS NULL THEN NULL ELSE 'hex:' || hex(${ident(c.name)}) END` : ident(c.name)}`).join(', ')})`;
}

/** SQL-Ausdruck: Wert einer Spalte aus dem JSON-Objekt in `source` lesen (Gegenstück zu rowToJson) */
export function columnFromJson(c: Column, source: string): string {
  const v = `json_extract(${source}, ${literal(`$."${c.name.replace(/"/g, '\\"')}"`)})`;
  return isBlob(c) ? `CASE WHEN ${v} LIKE 'hex:%' THEN unhex(substr(${v}, 5)) ELSE ${v} END` : v;
}
