#!/usr/bin/env node
/* Move the figures out of a content json into separate lazy WebP files.
 *
 *   node tools/extract-figures.mjs --in patente/free.json --out patente
 *
 * The json keeps `idx` (image id -> figure position), which is what the app maps a statement
 * through; it loses `pics` (407 inline data: URLs, 82% of the file). The app then fetches
 * img/<position>.webp only when a figure is about to be on screen.
 *
 * Byte-for-byte: every file written is the decoded base64 that was inline before, so a figure
 * that renders from a file is the same picture that rendered inline. --verify re-checks that
 * against the json it read, before it writes anything else.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const IN = arg('in', 'patente/free.json');
const OUT = arg('out', 'patente');
const DIR = path.join(OUT, 'img');

const raw = fs.readFileSync(IN, 'utf8');
const data = JSON.parse(raw);
const pics = data.pics;
if (!Array.isArray(pics) || !pics.length) { console.error('no pics[] in ' + IN); process.exit(1); }

const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const files = [];
fs.mkdirSync(DIR, { recursive: true });

pics.forEach((uri, i) => {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(uri);
  if (!m) { console.error('entry ' + i + ' is not a base64 image: ' + String(uri).slice(0, 40)); process.exit(1); }
  const ext = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }[m[1]];
  if (!ext) { console.error('entry ' + i + ' is ' + m[1]); process.exit(1); }
  const bin = Buffer.from(m[2], 'base64');
  const file = path.join(DIR, i + '.' + ext);
  fs.writeFileSync(file, bin);
  const back = fs.readFileSync(file);
  if (back.length !== bin.length || sha(back) !== sha(bin)) { console.error('write mismatch at ' + i); process.exit(1); }
  files.push({ pos: i, file: path.relative(OUT, file), bytes: bin.length, sha256: sha(bin) });
});

delete data.pics;
const outJson = JSON.stringify(data);
fs.writeFileSync(IN, outJson);

/* every figure a statement points at must exist as a file, or that statement renders blank */
const idx = data.idx || [];
const need = new Set();
for (const q of data.questions || []) if (+q[3] >= 0) need.add(idx.length ? idx[+q[3]] : +q[3]);
const missing = [...need].filter(p => !files.some(f => f.pos === +p));
const total = files.reduce((s, f) => s + f.bytes, 0);
console.log(JSON.stringify({
  in: IN, out: OUT + '/img',
  figures: files.length, bytes: total,
  jsonBytesBefore: raw.length, jsonBytesAfter: outJson.length,
  savedPct: +(100 - outJson.length / raw.length * 100).toFixed(1),
  positionsUsedByStatements: need.size,
  positionsUsedBytes: files.filter(f => need.has(f.pos)).reduce((s, f) => s + f.bytes, 0),
  missingFilesForUsedPositions: missing,
}, null, 2));
if (missing.length) process.exit(2);
