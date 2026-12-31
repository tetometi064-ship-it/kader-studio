#!/usr/bin/env node
/* Split patente/core.json into a free bundle and encrypted paid bundles.
 *
 * node tools/build-content.mjs --in patente/core.json --out build/content
 *
 * Output:
 * meta.json public chapter list, counts, versions (no statement text)
 * free.json public chapter 1 only: statements, teaching, parts, its dictionary words
 * paid/shared.enc sealed cards, trap dictionary, repeated/alwaysT/alwaysF/mixed
 * paid/ch/NN.enc sealed one per paid chapter: statements, teaching, parts
 * keys.private.json SECRET one AES-256 key per bundle. Never commit, never deploy.
 * Upload it to the licence service; delete it after.
 *
 * Sealed file format: {"v":1,"alg":"A256GCM","iv":"b64","ct":"b64"} (ct includes the GCM tag).
 * The app decrypts with WebCrypto using the key the licence service returns after a code is redeemed.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const IN = arg('in', 'patente/core.json');
const OUT = arg('out', 'build/content');
const FREE_CH = +(arg('free-chapter', '1'));
const KEYFILE = arg('keys', path.join(OUT, 'keys.private.json'));

const core = JSON.parse(fs.readFileSync(IN, 'utf8'));
const freeQ = core.questions.filter(q => +q[1] === FREE_CH);
const paidChs = [...new Set(core.questions.map(q => +q[1]))].filter(n => n !== FREE_CH).sort((a, b) => a - b);

/* dictionary words that appear anywhere in the free chapter, so word taps keep working there */
const freeText = freeQ.map(q => q[4]).join(' ') + ' ' + JSON.stringify(core.teach[String(FREE_CH)] || {}) + ' ' + JSON.stringify(core.parts[String(FREE_CH)] || {});
const freeDict = (core.dict || []).filter(e => (e.forms && e.forms.length ? e.forms : [e.it]).some(f => freeText.includes(f)));

const free = {
 v: 1,
 meta: core.meta,
 chapters: core.chapters.filter(c => +c.n === FREE_CH),
 questions: freeQ,
 teach: { [FREE_CH]: core.teach[String(FREE_CH)] },
 parts: { [FREE_CH]: core.parts[String(FREE_CH)] },
 dict: freeDict,
 audio: core.audio,
 freeChapter: FREE_CH,
 paidChapters: paidChs,
};

const shared = {
 v: 1,
 cards: (core.cards || []).filter(c => +c[1] !== FREE_CH),
 trapdict: core.trapdict,
 repeated: core.repeated, alwaysT: core.alwaysT, alwaysF: core.alwaysF, mixed: core.mixed,
 glossary: core.glossary,
 dict: (core.dict || []).filter(e => !freeDict.includes(e)),
 videos: core.videos,
};

const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const seal = (obj, key) => {
 const iv = crypto.randomBytes(12);
 const c = crypto.createCipheriv('aes-256-gcm', key, iv);
 const ct = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final(), c.getAuthTag()]);
 return { v: 1, alg: 'A256GCM', iv: iv.toString('base64'), ct: ct.toString('base64') };
};

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'paid', 'ch'), { recursive: true });

const keys = { v: 1, created: new Date().toISOString(), bundles: {} };
const bundles = [];

function writeBundle(name, obj, sealed) {
 const plain = Buffer.from(JSON.stringify(obj), 'utf8');
 const key = crypto.randomBytes(32);
 const file = path.join(OUT, sealed ? path.join('paid', name + '.enc') : name + '.json');
 fs.mkdirSync(path.dirname(file), { recursive: true });
 fs.writeFileSync(file, JSON.stringify(sealed ? seal(obj, key) : obj));
 if (sealed) keys.bundles[name] = key.toString('base64');
 bundles.push({ name, sealed, bytes: fs.statSync(file).size, sha256: sha(plain), items: (obj.questions || []).length });
}

writeBundle('free', free, false);
writeBundle('shared', shared, true);
for (const n of paidChs) {
 writeBundle('ch/' + String(n).padStart(2, '0'), {
 v: 1,
 chapter: core.chapters.find(c => +c.n === n),
 questions: core.questions.filter(q => +q[1] === n),
 teach: core.teach[String(n)] || null,
 parts: core.parts[String(n)] || [],
 }, true);
}

const meta = {
 v: 1,
 contentVersion: sha(JSON.stringify(bundles)),
 built: new Date().toISOString(),
 bank: core.meta,
 stats: core.stats,
 chapters: core.chapters,
 counts: Object.fromEntries(core.chapters.map(c => [c.n, core.questions.filter(q => +q[1] === c.n).length])),
 freeChapter: FREE_CH,
 paidChapters: paidChs,
 bundles: bundles.map(({ name, sealed, bytes, sha256, items }) => ({ name, sealed, bytes, sha256, items })),
};
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta));
fs.writeFileSync(KEYFILE, JSON.stringify(keys, null, 2));

const total = d => fs.readdirSync(d, { recursive: true }).reduce((s, f) => { const p = path.join(d, f); return s + (fs.statSync(p).isFile() ? fs.statSync(p).size : 0); }, 0);
console.log(JSON.stringify({
 out: OUT,
 freeBytes: fs.statSync(path.join(OUT, 'free.json')).size,
 paidBytes: total(path.join(OUT, 'paid')),
 metaBytes: fs.statSync(path.join(OUT, 'meta.json')).size,
 bundles: bundles.length,
 freeQuestions: freeQ.length,
 freeDictWords: freeDict.length,
 keys: Object.keys(keys.bundles).length,
 keyFile: KEYFILE,
}, null, 2));

