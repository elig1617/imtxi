/**
 * Projection + normalisation of raw SmartSuite records.
 *
 * `project()` is the gate: it reads ONLY the slugs named in the table's
 * allow-list (plus id and last_updated) and returns a plain row. The raw
 * record object is never stored, logged or passed further.
 *
 * SmartSuite REST values come in several shapes depending on field type
 * (plain value, {value: ...}, {date: ...}, arrays of either). The parsers
 * below accept each shape seen so far and return null for anything else.
 */
import type { Column, ColumnType, TableSpec } from "../lib/allowlist.ts";

export type Row = Record<string, string | number | boolean | string[] | null>;

export interface ProjectedRecord {
  id: string;
  updatedAt: Date | null;
  row: Row;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function scalarText(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "string") {
    const s = v.trim();
    // SmartSuite occasionally serialises empties as the word "null".
    return s === "" || s === "null" ? null : s;
  }
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (isObj(v)) {
    for (const k of ["value", "title", "label", "text"]) {
      if (k in v) return scalarText(v[k]);
    }
  }
  return null;
}

function toArray(v: unknown): unknown[] {
  if (v == null) return [];
  return Array.isArray(v) ? v.flat(2) : [v];
}

export function parseText(v: unknown): string | null {
  if (Array.isArray(v)) return parseTexts(v)?.join(", ") || null;
  return scalarText(v);
}

export function parseTexts(v: unknown): string[] | null {
  const out = toArray(v)
    .map(scalarText)
    .filter((s): s is string => s !== null);
  return out.length ? out : null;
}

export function parseLinks(v: unknown): string[] | null {
  const out = toArray(v)
    .map((x) => (isObj(x) ? scalarText(x.id ?? x.value) : scalarText(x)))
    .filter((s): s is string => s !== null && /^[A-Za-z0-9_-]{6,64}$/.test(s));
  return out.length ? out : null;
}

export function parseNumber(v: unknown): number | null {
  if (Array.isArray(v)) return parseNumber(v[0]);
  if (isObj(v)) return parseNumber(v.value ?? v.amount);
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const s = v.replace(/[$,\s]/g, "");
    if (s === "" || s === "null") return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Returns YYYY-MM-DD (dates in SmartSuite are date-only for every field we use). */
export function parseDate(v: unknown): string | null {
  if (Array.isArray(v)) return parseDate(v[0]);
  if (isObj(v)) return parseDate(v.date ?? v.to_date ?? v.from_date ?? v.on ?? null);
  if (typeof v !== "string" || v.trim() === "" || v === "null") return null;
  const iso = v.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export function parseTimestamp(v: unknown): Date | null {
  if (isObj(v)) return parseTimestamp(v.on ?? v.date ?? null);
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseBool(v: unknown): boolean | null {
  if (Array.isArray(v)) return parseBool(v[0]);
  if (typeof v === "boolean") return v;
  if (v == null || v === "") return false;
  if (typeof v === "string") return ["true", "yes", "1"].includes(v.toLowerCase());
  if (typeof v === "number") return v !== 0;
  if (isObj(v)) return parseBool(v.value);
  return null;
}

export function parseEmail(v: unknown): string | null {
  const s = parseText(Array.isArray(v) ? v[0] : v);
  if (!s) return null;
  const e = s.toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

const PARSERS: Record<ColumnType, (v: unknown) => Row[string]> = {
  text: parseText,
  texts: parseTexts,
  link: (v) => parseLinks(v)?.[0] ?? null,
  links: parseLinks,
  number: parseNumber,
  date: parseDate,
  status: (v) => parseText(Array.isArray(v) ? v[0] : v),
  statuses: parseTexts,
  bool: parseBool,
  email: parseEmail,
};

export function parseColumn(col: Column, raw: unknown): Row[string] {
  return PARSERS[col.type](raw);
}

/**
 * The gate. Reads only allow-listed keys from `raw`; nothing else in the
 * object is touched.
 */
export function project(spec: TableSpec, raw: unknown): ProjectedRecord | null {
  if (!isObj(raw)) return null;
  const id = scalarText(raw.id);
  if (!id || !/^[A-Za-z0-9]{6,64}$/.test(id)) return null;
  const row: Row = {};
  for (const col of spec.columns) {
    row[col.column] = parseColumn(col, raw[col.slug]);
  }
  return { id, updatedAt: parseTimestamp(raw.last_updated), row };
}
