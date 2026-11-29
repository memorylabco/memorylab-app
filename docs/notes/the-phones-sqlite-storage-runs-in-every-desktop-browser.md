---
settles: "§ 2: which storage web v2 uses, and how its worker opens SQLite and shares it between tabs; § 3: what to check by hand in Safari, and what tab handling must still cover; § 4: the VFS options, the driver swap, the timings and the download size"
issue: [202, 193]
recorded: 2026-11-28
versions: { "@sqlite.org/sqlite-wasm": 3.54.1-build1, drizzle-orm: 0.45.4, chrome: 158, edge: 158, safari: 26.6.2, "playwright-webkit": "27.2 (webkit-2388)", "playwright-firefox": "159 (firefox-1572)", playwright: 1.65.1, macos: 26.6.2 }
recheck-when: "@sqlite.org/sqlite-wasm or drizzle-orm upgrades, the phone's migrations stop going through the Expo migrator, or a browser changes OPFS sync access handles or Web Locks"
---

# The phone's SQLite storage runs in every desktop browser

## Intent

- Do the phone's storage functions run unchanged on SQLite WASM in a browser that is not cross-origin isolated?
- In Chrome, Edge, Safari and Firefox on desktop, does data survive a reload, does each of two tabs see the other's writes, and does closing either tab lose no write?
- With 20,000 records, does the database open in under a second, and do due notes list in under 100 ms?
- What does the WASM cost to download?

## Decisions

- **Web v2 stores content with the phone's SQLite code, not RxDB.** Every criterion passed in Chrome, Edge, real Safari, Playwright's WebKit and Playwright's Firefox, with `Cross-Origin-Opener-Policy: same-origin-allow-popups`, no `Cross-Origin-Embedder-Policy`, and `crossOriginIsolated === false`.
- **Open SQLite WASM's `opfs-sahpool` VFS in a dedicated worker, through a small Drizzle driver that stands in for `driver.ts`.** Drizzle has no synchronous SQLite WASM driver. One modelled on Drizzle's expo-sqlite session ran `database.ts`'s `openDatabase` (the Expo migrator, the migrations, `fillLoweredColumns`) and all 30 functions `content.ts` exports, unchanged, each giving the expected result.
- **Let one tab hold the database through a Web Lock held for its worker's life, and have the other tabs send calls by name over a BroadcastChannel.** Tabs wait for the lock in the order they asked. When the holder closed, the next one installed the pool and reopened the file from OPFS at the first attempt, in every browser.
- **Keep each call a tab sends until a holder answers it, resend it when a new holder announces itself, and apply each write once by its request id.** A holder can take a write and close before committing it, or commit and close before replying. The holder records the request id in the write's own transaction, so a resent write returns the first result. Without the resend, a write sent to a closing holder was not saved until its own tab took the lock.
- **Install the pool with `preserveOnInitFailure: true` and `forceReinitIfPreviouslyFailed: true`, and retry the install.** By default a failed install deletes the pool, and every later call returns the cached failure.

## Needs your input

- **Check by hand that the database survives quitting your own Safari.** Safari's automation sessions keep website data only for the session, so no script could restart Safari and keep the data. Reload, tab hand-over and reopening in a new tab were checked in real Safari. Recommendation: run it once before the worker is built for real. In `spikes/sqlite-wasm`, from `memorylabco/mono` at `ceaa1c94`, run `npm install && npm run build && npm run preview`. Open `http://localhost:4173/?seed` in Safari and wait for "20000 records". Quit Safari with ⌘Q, then open `http://localhost:4173/?show`. It should show 20000 records on `opfs-sahpool`.
- **Decide how tab handling treats a holder the browser freezes in the background.** A frozen tab keeps its lock but answers nothing, so every other tab's calls would wait. The spike only closed tabs. Recommendation: make it a criterion of the worker's issue, for example by moving the database to the visible tab with `pauseVfs()` and `unpauseVfs()`, which the sahpool VFS provides for this hand-over.

## Reference

- **Results,** medians of 5 cold opens of the 20,509-record database (39.5 MB):

  | Browser | Checks | Open | `dueNotes`, first call | `dueNotes`, warm | `dueNotes` from the page |
  |---|---|---|---|---|---|
  | Chrome 158 (headless) | 17/17 | 82 ms | 9.5 ms | 3.9 ms | 5.9 ms |
  | Edge 158 (headless) | 17/17 | 87 ms | 10 ms | 3.9 ms | 6 ms |
  | Safari 26.6.2 | 17/17 | 72 ms | 12 ms | 5 ms | 8 ms |
  | Playwright WebKit 27.2 | 17/17 | 168 ms | 11 ms | 4 ms | 7 ms |
  | Playwright Firefox 159 | 17/17 | 133 ms | 23 ms | 7.5 ms | 12 ms |

- **What each timing covers:**
  - **Open:** from the page's navigation start to the worker holding the lock, with the pool installed, `openDatabase` returned (migrations already applied, so the migrator only checks) and the database ready for calls. It includes fetching and compiling the page, the worker and the WASM from localhost, served `Cache-Control: no-store`. Chrome, Edge, Firefox and WebKit started a new browser process on the same profile for every run. Safari opened a new tab once every other tab had closed, in the same session.
  - **`dueNotes`, first call:** the first query after opening, timed inside the worker. 1,142 notes are due, returned as parsed documents. `openDatabase`'s `fillLoweredColumns` has already scanned the content table, as it does in the app.
  - **Warm:** the median of the next 10 calls. **From the page:** one call from the page and back, including the reply's structured clone.
- **Records:** 8,000 notes (with flashcards, clozes, tags and review data), 11,590 review records keyed by note and date, 365 review days, 40 decks and 5 topics. They were written through `storePull` in pulls of 500, which took 1.3 to 2.4 s for the 20,000.
- **Download,** of the files the page fetches:

  | File | Uncompressed | gzip -9 | Brotli 11 |
  |---|---|---|---|
  | `sqlite3.wasm` | 879,084 B | 407,291 B | 352,905 B |
  | Worker bundle (SQLite's JS, Drizzle, the phone's storage, React) | 307,965 B | 92,795 B | 81,646 B |

  The build also emits `sqlite3-worker1` and `sqlite3-opfs-async-proxy`, which the page never fetches.
- **The driver swap:** the spike's Vite config resolves `./driver` imported from `ux/mobileapp/src/storage/` to its own `wasmDriver.ts`, loads `.sql` files as strings for `drizzle/migrations.js`, and aliases `drizzle-orm` to `ux/mobileapp/node_modules/drizzle-orm`, so the driver and `content.ts` share one copy of Drizzle. `mapResultRow` is exported by `drizzle-orm` but missing from its types.
- **The Expo migrator imports React** for its `useMigrations` hook, so React lands in the worker bundle.
- **`opfs-sahpool` options used:** `{ name: 'opfs-sahpool', directory: '.memorylab-spike', clearOnInit: false, preserveOnInitFailure: true, forceReinitIfPreviouslyFailed: true }`. The database is opened as `/memorylab.db`, and `dbVfsName()` reports `opfs-sahpool`.
- **The write record** is a table outside the phone's schema: `spike_applied (id text primary key, result text not null)`.
- **Traps:**
  - Playwright's WebKit keeps OPFS in `~/Library/WebKit/org.webkit.Playwright/WebsiteData`, whatever profile directory it is given, so a database outlives its profile.
  - Safari's WebDriver returns an object's keys in another order. `storePush` compares documents as JSON, so documents a script passes back to it through WebDriver are never marked pushed.
  - A status check that reads every page before a timing, such as `pragma integrity_check`, warms the cache the first call is meant to be timed without.
- **To reproduce:** in `spikes/sqlite-wasm`, which this repository doesn't hold (check out `memorylabco/mono` at `ceaa1c94`), run `npm install`, `npx playwright install firefox webkit`, then `npm run measure -- <chrome|msedge|firefox|webkit|safari> 5`. Safari needs `safaridriver --enable` and Develop → Allow Remote Automation. Each run writes `results/<browser>.json`.

## Limits

- Everything ran on one Mac: an Apple M4 with 24 GB, macOS 26.6.2, without CPU throttling. Phone browsers were not run.
- Firefox was Playwright's patched build 159 (`firefox-1572`, a Nightly app), not release Firefox, which this Mac does not have.
- In real Safari, data surviving a restart was not observed, and the automation session's storage may not live on disk as a normal profile's does.
- Chrome and Edge ran headless.
- Open times exclude downloading over a real network: the files came from localhost.
- Firefox, Safari and WebKit report time in whole milliseconds without cross-origin isolation.
- Tabs were closed through the automation drivers. A browser crash, a killed process, and a tab frozen or discarded in the background were not tried.
- Of the storage functions, only `dueNotes` was timed. `searchNotes`, `searchCards` and `tags` scan every note and were not measured.
- A write a tab starts just as it closes, before its worker passes it on, was saved in every browser, but nothing guarantees it.
