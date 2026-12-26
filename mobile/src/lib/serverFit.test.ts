// Guards against records that the phone saves but the server refuses: they
// stay "waiting to sync" for ever (21 Dec 2026: the server lacked a column).
// Reads the server's rules from supabase/schema.sql and checks the app
// against them. When one fails: change the app, or change schema.sql AND run
// the change on the live server (supabase/add-missing-columns.sql adds new
// columns; other changes need their own alter statement).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EDIT_SCHEMAS } from './editing.ts';

const here = dirname(fileURLToPath(import.meta.url));
const schemaSql = readFileSync(join(here, '../../../supabase/schema.sql'), 'utf8');
const syncTs = readFileSync(join(here, 'sync.ts'), 'utf8');

interface Col {
  kind: 'text' | 'number' | 'other';
  len?: number;
  /** Largest value the column holds (decimal(p,s)). */
  max?: number;
  req: boolean;
  /** From a check: the value must be >= min (or > min when `above`). */
  min?: number;
  above?: boolean;
}

function serverRules(sql: string): Record<string, Record<string, Col>> {
  const rules: Record<string, Record<string, Col>> = {};
  const type = (ty: string): Pick<Col, 'kind' | 'len' | 'max'> => {
    const v = ty.match(/^varchar\((\d+)\)/i);
    if (v) return { kind: 'text', len: Number(v[1]) };
    const d = ty.match(/^(?:decimal|numeric)\((\d+),\s*(\d+)\)/i);
    if (d) return { kind: 'number', max: 10 ** (Number(d[1]) - Number(d[2])) - 10 ** -Number(d[2]) };
    if (/^(int|integer|smallint|bigint)\b/i.test(ty)) return { kind: 'number' };
    if (/^text\b/i.test(ty)) return { kind: 'text' };
    return { kind: 'other' };
  };
  const add = (table: string, line: string) => {
    const m = line.split('--')[0].trim().match(/^([a-z_][a-z0-9_]*)\s+(.+)$/i);
    if (!m || /^(primary|unique|constraint|check|foreign)$/i.test(m[1])) return;
    const rest = m[2];
    const c: Col = { ...type(rest), req: /not null|primary key/i.test(rest) };
    const chk = rest.match(new RegExp(`check\\s*\\(\\s*(?:${m[1]} is null or\\s*)?\\(?\\s*${m[1]}\\s*(>=|>)\\s*(-?[\\d.]+)`, 'i'));
    if (chk) {
      c.min = Number(chk[2]);
      c.above = chk[1] === '>';
    }
    (rules[table] ??= {})[m[1]] = c;
  };
  for (const m of sql.matchAll(/create table if not exists (\w+)\s*\(([\s\S]*?)\n\);/g)) {
    for (const line of m[2].split('\n')) add(m[1], line);
  }
  for (const m of sql.matchAll(/alter table (\w+) add column if not exists ([^;]+);/gi)) add(m[1], m[2].replace(/\s+/g, ' '));
  for (const m of sql.matchAll(/alter table (\w+) alter column (\w+) type ([^;]+);/gi)) {
    Object.assign(rules[m[1]][m[2]], type(m[3]));
  }
  for (const m of sql.matchAll(/alter table (\w+) alter column (\w+) drop not null;/gi)) rules[m[1]][m[2]].req = false;
  return rules;
}

const rules = serverRules(schemaSql);

/** table → the fields the app sends it (every .from('t').upsert/update/insert({...}) in sync.ts). */
function appSends(src: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of src.matchAll(/\.from\('(\w+)'\)\s*\.(?:upsert|update|insert)\(\s*\{([\s\S]*?)\n\s*\}/g)) {
    const keys = [...m[2].matchAll(/^\s*(\w+):/gm)].map((k) => k[1]);
    out[m[1]] = [...new Set([...(out[m[1]] ?? []), ...keys])];
  }
  return out;
}

test('the rules reader finds every table and the columns that caused trouble', () => {
  assert.ok(Object.keys(rules).length >= 22);
  assert.equal(rules.pre_sampling_surveys.fixed_sampling_date.kind, 'other');
  assert.equal(rules.packhouse_inward.pulp_temp_celsius.max, 99.9);
  assert.equal(rules.packhouse_inward.assigned_holding_room.len, 32);
  assert.equal(rules.pallet_records.packhouse_qc_id.req, false);
  assert.equal(rules.belt_events.belt_no.min, 0);
  assert.equal(rules.belt_events.belt_no.above, true);
  assert.equal(rules.cold_chain_logs.round_no.min, 1);
  assert.equal(rules.dispatch_pallet_mapping.is_mini_pallet.kind, 'number');
});

test('every field the app sends exists on the server (schema.sql)', () => {
  const sends = appSends(syncTs);
  assert.ok(Object.keys(sends).length >= 22, 'sync.ts payloads not found');
  const missing: string[] = [];
  for (const [table, keys] of Object.entries(sends)) {
    for (const k of keys) if (!rules[table]?.[k]) missing.push(`${table}.${k}`);
  }
  assert.deepEqual(missing, [], 'add these to supabase/schema.sql and run add-missing-columns.sql on the server');
});

test('Correct cannot blank a field the server requires', () => {
  const bad: string[] = [];
  for (const [kind, s] of Object.entries(EDIT_SCHEMAS)) {
    for (const f of s.fields) {
      const col = rules[s.table]?.[f.col];
      if (!col) {
        bad.push(`${kind}.${f.col}: not on the server`);
        continue;
      }
      // Required text sent through truncStr goes as '' when emptied: fine.
      const sentAsText = new RegExp(`\\b${f.col}: truncStr\\(`).test(syncTs);
      if (col.req && !f.required && !f.keepOnceSet && !(col.kind === 'text' && sentAsText)) bad.push(`${kind}.${f.col}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('Correct cannot save text longer than the server keeps', () => {
  const bad: string[] = [];
  for (const [kind, s] of Object.entries(EDIT_SCHEMAS)) {
    for (const f of s.fields) {
      const col = rules[s.table]?.[f.col];
      if (col?.kind !== 'text' || !col.len || f.type !== 'text') continue;
      if (!f.maxLength || f.maxLength > col.len) bad.push(`${kind}.${f.col} (server ${col.len}, form ${f.maxLength ?? 'none'})`);
    }
  }
  assert.deepEqual(bad, []);
});

test('Correct cannot save a number the server refuses', () => {
  const bad: string[] = [];
  for (const [kind, s] of Object.entries(EDIT_SCHEMAS)) {
    for (const f of s.fields) {
      const col = rules[s.table]?.[f.col];
      if (col?.kind !== 'number' || (f.type !== 'int' && f.type !== 'decimal')) continue;
      // Too big: only the small decimals can realistically overflow.
      if (col.max !== undefined && col.max < 1000 && !f.temp && f.max === undefined) bad.push(`${kind}.${f.col}: no upper limit (server ${col.max})`);
      if (col.max !== undefined && f.max !== undefined && f.max > col.max) bad.push(`${kind}.${f.col}: limit ${f.max} > server ${col.max}`);
      if (col.min !== undefined) {
        const ok = f.min !== undefined && (col.above ? f.min > col.min : f.min >= col.min);
        if (!ok) bad.push(`${kind}.${f.col}: lowest allowed ${col.above ? '>' : '>='} ${col.min}, form ${f.min ?? 'none'}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test('add-missing-columns.sql knows every column in schema.sql', () => {
  const script = readFileSync(join(here, '../../../supabase/add-missing-columns.sql'), 'utf8');
  const listed = new Set([...script.matchAll(/\('(\w+)','(\w+)','/g)].map((m) => `${m[1]}.${m[2]}`));
  // A table's own key column is made with the table, so the script skips it.
  const pk = new Set([...schemaSql.matchAll(/create table if not exists (\w+)\s*\(\s*(\w+)[^,\n]*primary key/g)].map((m) => `${m[1]}.${m[2]}`));
  const missing: string[] = [];
  for (const [t, cols] of Object.entries(rules)) for (const c of Object.keys(cols)) if (!pk.has(`${t}.${c}`) && !listed.has(`${t}.${c}`)) missing.push(`${t}.${c}`);
  assert.deepEqual(missing, [], 'add these lines to supabase/add-missing-columns.sql');
});
