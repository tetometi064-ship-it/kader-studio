# Paywall: chapter 1 free, everything else behind a purchase code

Written 2026-12-31 after auditing the live build (pb-v76). Owner's decision: chapter 1 stays free; the other
24 chapters, the exam, the explanations, the dictionary and the trap dictionary are sold as one purchase.

## 1. What is exposed today

Measured against the live site, not inferred:

| What | Where | Size | Reachable by |
| --- | --- | --- | --- |
| 7,020 statements + VERO/FALSO answer + Arabic translation | `patente/core.json` | 2.5 MB | anyone: `curl` returns 200 in 0.25 s, `access-control-allow-origin: *` |
| Teaching text for all 25 chapters | same file | 65,603 chars | anyone |
| 635 signal cards, 18 trap words, 1,130-word dictionary | same file | - | anyone |
| All 736 figures | `patente/images.json` | 1.8 MB | anyone |
| Audio for chapter 1 (489 x 3 clips) | `patente/audio/` | 73 MB | anyone |
| The whole repo | github.com/tetometi064-ship-it/kader-studio | 170 MB | anyone, including the git history |

The service worker caches `core.json` and `images.json` on the first visit, so every visitor's phone keeps the
paid bank whether or not they ever pay.

The "licence" itself is one boolean in `localStorage`:

```js
const isPaid=()=>!!S.paid;          // S = JSON.parse(localStorage.getItem('pb6'))
```

There is no payment provider and no server call except `core.json` and `images.json`, so there is no licence
endpoint to bypass - the flag is the whole gate. Anything that writes that object unlocks the app.

## 2. Target split

Free (no code): chapter 1 lesson, its 489 statements, search inside chapter 1, word taps inside chapter 1,
and a 10-statement trial drawn from chapter 1 only.

Paid (code required): chapters 2-25 (lesson text, statements, parts), the 30-statement timed exam, the
dictionary screen, the trap dictionary, the cards, the statistics over paid chapters.

## 3. Why not "hide it in the client"

A static site can never make content uncopyable - whatever a browser renders, a buyer can save. The goal is
narrower and achievable: a non-buyer's browser must never receive the paid material, and passing a link or a
file around must not work. That means the paid bytes on the CDN must be useless without a key the buyer gets
from a licence service.

## 4. Design

**Build step** (`tools/build-content.mjs`, in this branch, tested):

```
node tools/build-content.mjs --in patente/core.json --out build/content
```

writes, for the current bank:

| File | Public | Contents | Size |
| --- | --- | --- | --- |
| `meta.json` | yes | chapters, counts, versions, bundle list with sha256 | 51 KB |
| `free.json` | yes | chapter 1 statements, teaching, parts, the 648 dictionary words used there | 210 KB |
| `paid/shared.enc` | yes, sealed | cards, trap dictionary, glossary, remaining dictionary | sealed |
| `paid/ch/02.enc` ... `25.enc` | yes, sealed | one chapter each | sealed, 3.0 MB total |
| `keys.private.json` | **no** | one AES-256 key per sealed bundle | never commit, never deploy |

Sealed format: `{"v":1,"alg":"A256GCM","iv":"…","ct":"…"}` - AES-256-GCM, tag included, tampering rejected
(verified). The public files are ciphertext: they can sit in a public repo and on a public CDN and still be
useless without the keys.

**Licence service** (one small endpoint - Cloudflare Worker, Vercel function, anything):

```
POST /redeem   {code, deviceId}  -> {token, exp, keys:{ "ch/02":"…", "shared":"…" }}
POST /refresh  {token, deviceId} -> same
GET  /health
```

- `code` is what the store issues on purchase (Gumroad / Lemon Squeezy / Stripe payment link + webhook).
- The service verifies the code against the store's webhook record, binds it to at most two `deviceId`s,
  and returns only the bundle keys. The store's secret and `keys.private.json` live in the service's secret
  store, never in the repo.
- `token` is an Ed25519 signature over `{code, deviceId, exp}`. The public key is embedded in the app, so the
  app can re-verify a stored token offline without calling the service.
- Rate-limit `/redeem` per IP and per code; a code that has been redeemed on two devices returns 409.

**Client** (`licence.js`, ~120 lines, replaces `isPaid()`):

1. Boot: fetch `meta.json` + `free.json`, render the shell, the study grid (locked tiles), the trial.
2. `unlock(code)`: `POST /redeem` -> verify the token signature -> keep `{token, keys}` in localStorage ->
   fetch each `paid/**/*.enc`, decrypt with WebCrypto, merge into the same `DATA` object the app already uses
   (`questions`, `teach`, `parts`, `cards`, `dict`, `trapdict`) -> store the merged chapters in IndexedDB.
3. `isPaid()` becomes `licence.valid()`: token present, signature valid, `exp` in the future. Same predicate,
   so every screen keeps working unchanged.
4. Offline: the service worker caches the shell, `meta.json`, `free.json` and the ciphertext; IndexedDB holds
   the decrypted chapters. After the first unlock the app works with no network, and a stored token keeps
   working until `exp` (set 30 days, refreshed whenever the app is online).

## 5. What this does and does not stop

Stops: a non-buyer downloading the bank; a shared link to the site; a shared `core.json`; a shared backup
file; casual copying by someone who never paid; the app's own screens leaking paid statements.

Does not stop: a buyer who extracts what they paid for (impossible to prevent in a browser), or a determined
person who buys once and re-hosts the decrypted JSON. That is the ceiling for a web app; a native app with
server-rendered questions raises it, but not to zero.

## 6. The repository history problem

`core.json` has been public since the first commit. Deleting it from the deployed folder does not remove it
from git history, from forks, or from caches. The 7,020 statements are the Italian ministry's own public
material, but the Arabic translations, the teaching text and the trap analysis are the owner's work and are
already published.

Choose one:

1. **Make the repo private** and host the built site elsewhere (GitHub Pages on a private repo needs a paid
   plan; Cloudflare Pages / Netlify build from a private repo for free). History stays, but it stops being
   public.
2. **Rewrite history** (`git filter-repo --path patente/core.json --invert-paths`), force-push, and accept that
   forks and caches may keep a copy. Old links die.
3. **Accept it** and treat the translations as marketing that is already out; sell the app, the exam engine and
   future updates instead. Cheapest, weakest.

Recommendation: 1, and do it before the first sale, because the content is only going to grow.

## 7. Migration order (nothing here is live yet)

1. Ship the route gates in this branch (they close the in-app leaks without a service).
2. Add `licence.js` + `content.js`, keep `core.json` as a fallback during the transition.
3. Stand up the licence service and the store webhook; test with one real purchase.
4. Run `build-content.mjs`, deploy `content/`, delete `core.json`, `images.json` stays (figures are public
   ministry material, and they are needed for chapter 1 anyway).
5. Delete `patente-test.html` (5.1 MB stale copy of an old build, live at `/kader-studio/patente-test.html`,
   references three assets that 404).
6. Decide the repo question in section 6.

## 8. What ships in this branch instead

The app now has one gate (`canSeeQ`) used by every screen that shows statement text, so a free user sees
chapter 1 only: search, the menu's live search, the cards screen, `#/p/q/<id>`, `#/p/today`, `#/p/trap/<word>`,
the dictionary screen, the trap dictionary and the exam trial. Restoring a backup file no longer hands out the
licence. See the commit message for the full list.
