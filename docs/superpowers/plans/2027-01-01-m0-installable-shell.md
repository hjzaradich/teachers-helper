# Installable Shell (Milestone 0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Mac app the teacher can install herself that keeps a small task list in an encrypted, backed-up data file.

**Architecture:** The Electron main process owns an in-memory SQLite database (sql.js) that is encrypted with AES-256-GCM and written atomically as one file. React windows have no file or Node access and reach the data only through a typed IPC bridge. GitHub Actions tests on Linux on every push, and tests, builds and packages on macOS for the main branch, releases and on request.

**Tech Stack:** Electron 45.8.3, electron-vite 6.0.0, electron-builder 26.18.0, TypeScript 6.0.3 (typescript-eslint 8.79 refuses TypeScript 7), React 19.3, react-router 8 (hash routing), cmdk 1.1, zod 4.6, sql.js 1.17.0, Vitest 5.1, @playwright/test 1.63.0.

**Spec:** `docs/superpowers/specs/2027-01-01-teachers-helper-design.md` (sections 4, 5, 7, 8 "Milestone 0", 10, 11). Overview of all milestones: `docs/superpowers/plans/2027-01-01-build-plan.md`.

## Global Constraints

- Node 22.22 or later for tooling. `electron` pinned to exactly 45.8.3. `@playwright/test` pinned to exactly 1.63.0; never run `playwright install`.
- No compiled add-ons in `dependencies`. `sql.js` stays a runtime dependency and is not bundled.
- Product name `Teacher's Helper`; app id `app.teachershelper.desktop`.
- The app makes no network connections. Pages load only from `app://bundle/`.
- Every window: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`.
- File names under the user-data folder are exactly `vault.thdb`, `vault.keys.json`, `attachments/`, `snapshots/`, `settings.json`.
- Default folders are `<Documents>/Teacher's Helper/Library`, `/Backups` and `/Claude hand-off`.
- Encryption is AES-256-GCM with a random 32-byte data key. Key derivation is scrypt with N=131072, r=8, p=1.
- Passcode: at least 6 characters, normalized to Unicode NFC, never trimmed.
- A change is on disk within 300 ms. Snapshots: at most one a minute, plus one at every lock and quit; keep the newest 10 plus the newest in each of the last 24 clock hours.
- Backups: on the first unlock of each local day, on quit if anything changed, and before any schema change. Keep the newest per day for the 30 most recent days that have one, plus the newest per month for the 12 most recent months.
- Auto-lock after 15 idle minutes by default, adjustable 5 to 60; lock on sleep and on screen lock.
- An existing data file is never overwritten by setup, and a restore always moves the current data aside first.
- `process.platform` is read only in `src/main/platform.ts`.
- `TH_USER_DATA_DIR` and `TH_DOCUMENTS_DIR` relocate data and default folders and are honored in every build. Test hooks exist only when `TH_E2E=1` and the app is not packaged.
- End-to-end tests run with `--trace off`; on Linux under `xvfb-run -a`; pass `--no-sandbox` to Electron only when running as root.
- User-facing text is plain language. No student data exists in this milestone.
- The repository is public. No personal details about the teacher, her school or the project owner go in code, docs, test data, commit messages or release notes.
- Work on branch `m0-installable-shell`, created from `main` before Task 1 with `git switch -c m0-installable-shell`. One commit per task's Commit step. Pushing that branch and `mac-test/*` branches needs no approval.
- A cloud session cannot create tags or releases, delete branches, or write through the GitHub API: those are refused on purpose. The project owner publishes each build (`docs/handoff.md`). Never work around a refusal.
- `gh` commands that use GraphQL fail in a cloud session (`gh repo view`, `gh release view`, `gh pr`). Read GitHub with `gh api 'repos/{owner}/{repo}/…'` instead.
- Signatures of everything a task lists under Consumes are in the source files named in File Structure. Read those files before writing.

## Review Focus

1. A crash or power loss in the middle of a save: on the next open the app loads the last complete data file and discards the half-written temporary file. (Tasks 6, 7 and 9)
2. The backup folder is missing or cannot be written, or a save fails (drive unplugged, synced folder offline, disk full): the failure is shown, nothing in memory is lost, and the app keeps working. (Tasks 6, 10 and 12)
3. A passcode with accents or emoji, or a recovery code typed in lowercase with spaces and the letter O for zero: it unlocks the same as the original. (Task 4)
4. A second copy is opened while one is already running in the menu bar, for example during an update: the first window comes forward and two copies never write the same data file. (Task 1)
5. An older version is reinstalled after a newer one upgraded the data file: the app refuses with a clear message and leaves the file untouched. (Tasks 7 and 8)

## File Structure

```
package.json, tsconfig.json, tsconfig.node.json, tsconfig.web.json
electron.vite.config.ts, electron-builder.yml, vitest.config.ts, eslint.config.js
.github/workflows/ci.yml
build/icon.png
resources/trayTemplate.png, resources/trayTemplate@2x.png
scripts/wait-for-ci.sh
docs/install.md, docs/mac-checklist-m0.md
src/shared/
  ipc-contract.ts      channel names with request and response types; the only place they are declared
  types.ts             VaultState, VaultStatus, UnlockResult, Settings, Task, BackupInfo
src/main/
  index.ts             start-up order, single instance, quit and close behavior, wiring
  platform.ts          isMac; the only file that reads process.platform
  paths.ts             every file location, derived from two roots
  settings.ts          settings.json load, save, clamp
  test-hooks.ts        recorded calls and overrides, only under TH_E2E and unpackaged
  crypto/envelope.ts   encryptBytes, decryptBytes
  crypto/recovery-code.ts
  crypto/keyfile.ts    wrap and unwrap the data key
  crypto/errors.ts     IntegrityError, WrongSecretError
  vault/db.ts          sql.js wrapper
  vault/migrations.ts  numbered migrations and the runner
  vault/atomic-write.ts
  vault/snapshots.ts
  vault/persistence.ts save scheduler
  vault/vault.ts       the state machine that composes the above
  vault/backup.ts
  vault/csv.ts, vault/export-all.ts
  repos/tasks.ts       task SQL
  security/app-protocol.ts, network-block.ts, navigation-guard.ts, auto-lock.ts
  windows/main-window.ts, app-menu.ts, tray.ts
  ipc/register.ts      checkRequest, handle, broadcast
  ipc/handlers/vault.ts, tasks.ts, settings.ts, backup.ts, export.ts
src/preload/index.ts   exposes window.th
src/renderer/index.html
src/renderer/src/
  main.tsx, App.tsx, api.ts, routes.ts
  hooks/useVaultStatus.ts, hooks/useQuery.ts
  screens/FirstRun.tsx, Unlock.tsx, Today.tsx, Settings.tsx, Placeholder.tsx
  components/Sidebar.tsx, CommandPalette.tsx, BackupPanel.tsx, Banners.tsx
  styles/tokens.css, base.css
e2e/
  playwright.config.ts, playwright.packaged.config.ts, fixtures.ts
  launch.spec.ts, smoke.spec.ts, lockdown.spec.ts, first-run.spec.ts, persistence.spec.ts,
  shell.spec.ts, auto-lock.spec.ts, backup-restore.spec.ts, export.spec.ts, settings.spec.ts
```

Unit tests sit beside the file they test as `*.test.ts`.

**Listed under Milestone 0 in the spec but arriving with the milestone that gives them something to act on:** the practice-class choice in first run, the Class view button, the menu bar item's New note, Delete student data, and the per-student Markdown in Export everything (all Milestone 2); labs and rubrics as Markdown in Export everything (Milestones 1 and 2).

---

### Task 1: Skeleton that launches under test

**Files:**
- Create: `package.json`, `tsconfig*.json`, `electron.vite.config.ts`, `vitest.config.ts`, `eslint.config.js`, `.gitignore`, `src/main/index.ts`, `src/main/windows/main-window.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/src/main.tsx`, `src/renderer/src/App.tsx`
- Test: `e2e/playwright.config.ts`, `e2e/fixtures.ts`, `e2e/launch.spec.ts`

**Interfaces:**
- Produces: npm scripts `build`, `typecheck`, `lint`, `test` (`vitest run --passWithNoTests`), `e2e` (`npm run build && playwright test -c e2e/playwright.config.ts`).
- Produces: `createMainWindow(): BrowserWindow` in `src/main/windows/main-window.ts`. Opens at 1200×800, minimum 800×600.
- Produces in `e2e/fixtures.ts`:

```ts
type Ctx = { app: ElectronApplication; page: Page };
// fixtures on the extended `test`
userDataDir: string; documentsDir: string;                      // fresh temp folders per test
launchApp(opts?: { env?: Record<string, string> }): Promise<Ctx>;
relaunch(opts?: { env?: Record<string, string> }): Promise<Ctx>;  // closes the app if it is still running, then starts it on the same folders
launchSecondCopy(): Promise<number>;                            // second process on the same folders; resolves with its exit code
```

The fixture always sets `TH_USER_DATA_DIR`, `TH_DOCUMENTS_DIR` and `TH_E2E=1`. `opts.env` applies to that one launch only.

- [ ] **Step 1: Write the failing tests** in `e2e/launch.spec.ts`

```ts
test("opens one window titled Teacher's Helper", async ({ launchApp }) => {
  const { app, page } = await launchApp();
  await expect(page).toHaveTitle("Teacher's Helper");
  await expect(page.locator('#root')).not.toBeEmpty();
  expect(app.windows()).toHaveLength(1);
});

test('a second copy exits and the first keeps its single window', async ({ launchApp, launchSecondCopy }) => {   // Review Focus 4
  const { app } = await launchApp();
  expect(await launchSecondCopy()).toBe(0);
  expect(app.windows()).toHaveLength(1);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `xvfb-run -a npx playwright test -c e2e/playwright.config.ts --trace off`
Expected: FAIL. There is no config and nothing to launch yet.

- [ ] **Step 3: Scaffold the project and the fixture**

`package.json`: `"version": "0.0.1"`, `"main": "out/main/index.js"`, `"productName": "Teacher's Helper"`, versions from Tech Stack, `sql.js` and `zod` in `dependencies`, everything else in `devDependencies`, and a `"postinstall": "install-electron"` script (Electron 45 has no install script of its own, so without this `npm ci` does not fetch the Electron program). Do not set `"type": "module"`: electron-vite then builds main and preload as CommonJS, which a sandboxed preload requires. In `src/main/index.ts`, in this order before `app.whenReady()`: if `TH_USER_DATA_DIR` is set call `app.setPath('userData', …)`; then `app.requestSingleInstanceLock()`, exiting with code 0 if it returns false; on `second-instance` and on `activate` (a click on the Dock icon), show and focus the main window, creating it if it was closed. `vitest.config.ts` includes only `src/**/*.test.ts`, so Vitest never picks up the Playwright files. Playwright config: `testDir: '.'`, `workers: 2`, `timeout: 30_000`, `use: { trace: 'off' }`.

- [ ] **Step 4: Run all checks**

Run: `npm run lint && npm run typecheck && npm test && xvfb-run -a npm run e2e -- --trace off`
Expected: lint and typecheck clean, `2 passed` from Playwright.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Skeleton app that launches under test"
```

---

### Task 2: Build pipeline, packaged smoke test, install page

**Files:**
- Create: `electron-builder.yml`, `build/icon.png`, `.github/workflows/ci.yml`, `scripts/wait-for-ci.sh`, `e2e/playwright.packaged.config.ts`, `e2e/smoke.spec.ts`, `docs/install.md`
- Modify: `package.json` (scripts `dist:dir`, `dist:mac`, `e2e:packaged`), `e2e/fixtures.ts`, `e2e/playwright.config.ts`

**Interfaces:**
- Consumes: `launchApp`, `relaunch`, `launchSecondCopy` from Task 1.
- Produces: when `TH_APP_PATH` is set, all three fixture functions start that executable instead of the build output, with the same environment and the same `--no-sandbox` rule.
- Produces: npm script `e2e:packaged` = `playwright test -c e2e/playwright.packaged.config.ts`. That config has `testMatch: 'smoke.spec.ts'`. `e2e/playwright.config.ts` gains `testIgnore: 'smoke.spec.ts'`, so `npm run e2e` never runs the packaged test.
- Produces: on Linux `dist/linux-unpacked/teachers-helper`. On a Mac `dist/Teachers-Helper-<version>-arm64.dmg` and `-x64.dmg`, with the app folders at `dist/mac-arm64/Teacher's Helper.app` and `dist/mac/Teacher's Helper.app`.
- Produces: a Mac build on request, by pushing a commit that changes code to a branch named `mac-test/<anything>`. A push that brings only notes, or no new commit, starts no run.
- Produces: `scripts/wait-for-ci.sh <branch>`, which waits for the GitHub run of the current commit on that branch, prints each job's result and the names of the files it produced, and exits 0 only if the run succeeded.

- [ ] **Step 1: Write the failing test** in `e2e/smoke.spec.ts`

```ts
test('the packaged app starts', async ({ launchApp }) => {
  const { app, page } = await launchApp();
  expect(await app.evaluate(({ app }) => app.isPackaged)).toBe(true);
  await expect(page).toHaveTitle("Teacher's Helper");
  await expect(page.locator('#root')).not.toBeEmpty();
});
```

- [ ] **Step 2: Write the packaged config and the `e2e:packaged` script, then run the test to see it fail**

Run: `TH_APP_PATH=dist/linux-unpacked/teachers-helper xvfb-run -a npm run e2e:packaged -- --trace off`
Expected: FAIL, executable not found.

- [ ] **Step 3: Write `electron-builder.yml` and teach the fixture about `TH_APP_PATH`**

`appId: app.teachershelper.desktop`; `productName: Teacher's Helper`; `directories.output: dist`; `files: [out/**, package.json]`; `linux.target: dir`; `linux.executableName: teachers-helper`; `mac.target: dmg` for `arm64` and `x64`; `mac.category: public.app-category.education`; `mac.identity: "-"` (an ad-hoc signature; confirm the key against the electron-builder 26 docs, and see Step 8 for the check that proves it); `mac.hardenedRuntime: false`; `artifactName: Teachers-Helper-${version}-${arch}.${ext}`. Scripts: `dist:dir` = `npm run build && electron-builder --dir --publish never`; `dist:mac` = `npm run build && electron-builder --mac --publish never`.

Checked with electron-builder 26.18 before this plan was handed over:
- `executableName` must sit under `linux`. At the top level it also renames the Mac app folder to `teachers-helper.app`.
- The program file inside the Mac app is named `Teacher's`, not `Teacher's Helper`. Refer to it as the one file in `Contents/MacOS/`.
- The app declares `LSMinimumSystemVersion` 13.0 on both chip types.

- [ ] **Step 4: Run the packaged smoke test**

Run: `npm run dist:dir && TH_APP_PATH=dist/linux-unpacked/teachers-helper xvfb-run -a npm run e2e:packaged -- --trace off`
Expected: `1 passed`. Then `xvfb-run -a npm run e2e -- --trace off` still reports `2 passed`.

- [ ] **Step 5: Write `.github/workflows/ci.yml`**

Triggers: `push` (all branches and tags `v*`) and `workflow_dispatch`. Branch pushes that touch only `.superpowers/**`, `docs/**` or `*.md` are skipped with `paths-ignore`, so ledger and notes commits cost no build time. Top-level `permissions: contents: read`. Three jobs. The `actions/*` versions could not be looked up from a cloud session, so start each at `@v4` and raise it if the run log warns that it is out of date.
- `test` on `ubuntu-latest`, always: `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` (lets Electron's sandbox start on the runner); Node 22; `npm ci`; lint; typecheck; unit tests; `xvfb-run -a npm run e2e -- --trace off`; then Step 4's first command.
- `mac` on `macos-latest`, only when the ref is `refs/heads/main`, starts with `refs/tags/v` or `refs/heads/mac-test/`, or the event is `workflow_dispatch`: Node 22; `npm ci`; `npm run e2e -- --trace off`; `npm run dist:mac`; fail unless `codesign -dv "dist/mac-arm64/Teacher's Helper.app" 2>&1` contains `Signature=adhoc`; fail unless `/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "dist/mac-arm64/Teacher's Helper.app/Contents/Info.plist"` prints `13.0`; run `npm run e2e:packaged -- --trace off` with `TH_APP_PATH` set to the one file in `dist/mac-arm64/Teacher's Helper.app/Contents/MacOS/`; upload both DMGs as one artifact named `dmg`.
- `release`, only for tags `v*`, after `mac`, with `permissions: contents: write` and `GH_TOKEN: ${{ github.token }}`: download the `dmg` artifact; fail unless the tag equals `v` followed by the `version` in `package.json`; then attach the DMGs to the release for that tag. The project owner normally creates that release in GitHub, which is what creates the tag, so the release usually exists already: `gh release upload "$GITHUB_REF_NAME" *.dmg --clobber`. If `gh release view "$GITHUB_REF_NAME"` fails because there is none, create it with `gh release create "$GITHUB_REF_NAME" *.dmg --verify-tag --generate-notes`, adding `--prerelease` when the tag starts with `v0.0.`.

- [ ] **Step 6: Write `scripts/wait-for-ci.sh`** (executable)

```bash
#!/usr/bin/env bash
# Waits for the GitHub Actions run of the current commit on a branch or tag.
# Prints each job's result and the run's artifact names.
# Exits 0 only if the run succeeded.  Usage: scripts/wait-for-ci.sh <branch-or-tag>
set -euo pipefail
ref="$1"
sha="$(git rev-parse HEAD)"
api='repos/{owner}/{repo}/actions/runs'
id=""
for _ in $(seq 1 60); do            # up to 5 minutes for the run to appear
  id="$(gh api "$api?branch=$ref&head_sha=$sha&per_page=1" --jq '.workflow_runs[0].id // empty')"
  [ -n "$id" ] && break
  sleep 5
done
[ -n "$id" ] || { echo "No run appeared for $ref at $sha" >&2; exit 2; }
for _ in $(seq 1 180); do           # up to 60 minutes for it to finish
  [ "$(gh api "$api/$id" --jq .status)" = completed ] && break
  sleep 20
done
gh api "$api/$id/jobs" --jq '.jobs[] | "\(.name): \(.conclusion)"'
gh api "$api/$id/artifacts" --jq '.artifacts[] | "artifact: \(.name)"'
[ "$(gh api "$api/$id" --jq .conclusion)" = success ]
```

It picks the run by commit, so it never reports an older run of the same branch. It uses only REST reads, which work from a cloud session. It can take longer than one command is allowed to run in the foreground, so run it in the background.

- [ ] **Step 7: Write `docs/install.md`**

Sections, in this order: What you need (macOS 13 Ventura or later: Apple menu, About This Mac shows the version); Where to get it (the repository's Releases page, with its full link); Which file to download (Apple menu, About This Mac: "Chip: Apple" means the arm64 file, "Processor: Intel" means x64); Install (open the DMG, drag to Applications); First open (the warning is expected; System Settings, Privacy & Security, scroll to Security, Open Anyway, within about an hour of the first attempt); If that does not work (Terminal: `xattr -cr "/Applications/Teacher's Helper.app"`, then open again; or copy the app from a USB stick); The Documents prompt (choose Allow); Installing a newer version (quit from the menu bar icon, replace the app, data is untouched); Where your data lives; Removing the app.

- [ ] **Step 8: Commit, push and verify on GitHub's Mac**

```bash
git add -A && git commit -m "Build pipeline, packaged smoke test, install page"
git push -u origin m0-installable-shell && git push origin HEAD:refs/heads/mac-test/m0
scripts/wait-for-ci.sh mac-test/m0
```

Expected: `test: success`, `mac: success`, `artifact: dmg`, exit code 0. The `release` job is skipped. A red `mac` job is this task's to fix: the ad-hoc signature setting, the app folder paths and the Mac launch are proven only here.

If GitHub refuses the push because it contains a workflow file, stop. Report it as BLOCKED with GitHub's message. Do not move the workflow elsewhere or split the push.

**After this task, for the managing session, not the implementer:** ask the project owner to publish pre-release `v0.0.1` from branch `m0-installable-shell`, following "Publishing a build" in `docs/handoff.md`, so the teacher can try installing it. Do not wait for it: carry on with Task 3. When the owner says it is published, check it with `gh api 'repos/{owner}/{repo}/releases/tags/v0.0.1' --jq '[.prerelease, (.assets | length)]'`, expecting `[true,2]`. If she reports it will not open after every step in the install page, stop and raise the signing fallback in spec section 11 before Task 15.

---

### Task 3: Lockdown: no network, safe links

**Files:**
- Create: `src/main/security/app-protocol.ts`, `network-block.ts`, `navigation-guard.ts`, `src/main/test-hooks.ts`
- Modify: `src/main/index.ts`, `src/main/windows/main-window.ts`
- Test: `e2e/lockdown.spec.ts`

**Interfaces:**
- Produces: `registerAppScheme(): void` (before ready) and `serveAppBundle(rendererDir: string): void` (after ready), serving the built renderer at `app://bundle/` with the header `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`.
- Produces: `installNetworkBlock(session: Session): void`. Cancels every request whose scheme is not `app:`, `devtools:`, `data:` or `blob:`. The dev-server origin is allowed only when the app is not packaged and `ELECTRON_RENDERER_URL` is set.
- Produces: `installNavigationGuard(win: BrowserWindow, openExternal: (url: string) => void): void`. Navigation away from `app://bundle/` and every `window.open` is prevented. `http:`, `https:` and `mailto:` URLs are passed to `openExternal`; all others are dropped.
- Produces: `globalThis.__thTest` in the main process when `TH_E2E=1` and not packaged: `{ openExternalCalls: string[]; printCalls: number; nextFolderPick: string | null; setIdleSeconds(n: number): void }`. Later tasks add to this object and never create another.

- [ ] **Step 1: Write the failing tests** in `e2e/lockdown.spec.ts`

```ts
// A server on this machine that allows any page to read it. Without the block both requests reach it,
// so this test fails until the block exists. (Checked on Electron 45.8.3 before hand-over.)
test('a request to a server is blocked, from the page and from the main process', async ({ launchApp }) => {
  let hits = 0;
  const server = createServer((_req, res) => { hits += 1; res.setHeader('Access-Control-Allow-Origin', '*'); res.end('ok'); });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  try {
    const { app, page } = await launchApp();
    const fromPage = await page.evaluate((u) => fetch(u).then(() => 'reached', () => 'blocked'), url);
    const fromMain = await app.evaluate(({ net }, u) => net.fetch(u).then(() => 'reached', () => 'blocked'), url);
    expect([fromPage, fromMain, hits]).toEqual(['blocked', 'blocked', 0]);
  } finally {
    server.close();
  }
});

test('the page comes from the app bundle and inline scripts do not run', async ({ launchApp }) => {
  const { page } = await launchApp();
  expect(page.url()).toMatch(/^app:\/\/bundle\//);
  const ran = await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__inline = 1';
    document.head.appendChild(s);
    return (window as unknown as { __inline?: number }).__inline ?? null;
  });
  expect(ran).toBeNull();
});

test('web links open outside the app and other links go nowhere', async ({ launchApp }) => {
  const { app, page } = await launchApp();
  const before = page.url();
  for (const href of ['https://example.com/', 'file:///etc/hosts', 'javascript:void(0)']) {
    await page.evaluate((h) => { const a = document.createElement('a'); a.href = h; a.textContent = 'x'; document.body.appendChild(a); a.click(); a.remove(); }, href);
  }
  expect(page.url()).toBe(before);
  expect(await app.evaluate(() => (globalThis as any).__thTest.openExternalCalls)).toEqual(['https://example.com/']);
});
```

- [ ] **Step 2: Run to see them fail**

Run: `xvfb-run -a npm run e2e -- --trace off lockdown`
Expected: 3 failed.

- [ ] **Step 3: Implement the three modules and wire them** in `index.ts` (scheme registration before ready; serve, block and guard after ready; the window loads `app://bundle/index.html`).

- [ ] **Step 4: Run to see them pass**

Run: `xvfb-run -a npm run e2e -- --trace off`
Expected: all passed, including Task 1's tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Block all network requests and guard navigation"
```

---

### Task 4: Encryption: envelope, recovery code, key file

**Files:**
- Create: `src/main/crypto/errors.ts`, `envelope.ts`, `recovery-code.ts`, `keyfile.ts`
- Test: `src/main/crypto/envelope.test.ts`, `recovery-code.test.ts`, `keyfile.test.ts`

**Interfaces:**
- Produces:

```ts
class IntegrityError extends Error {}
class WrongSecretError extends Error {}

// layout: 'THV1' (4 bytes) | iv (12) | auth tag (16) | ciphertext. `label` is bound as additional authenticated data.
function encryptBytes(key: Buffer, plaintext: Uint8Array, label: string): Buffer
function decryptBytes(key: Buffer, envelope: Uint8Array, label: string): Buffer   // throws IntegrityError

const RECOVERY_CODE_PATTERN: RegExp                 // /^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/
function generateRecoveryCode(): string             // 24 Crockford base32 characters in six groups of four
function normalizeRecoveryCode(input: string): string   // uppercase; drop spaces and hyphens; O→0; I and L→1; regroup in fours

interface KdfParams { name: 'scrypt'; N: number; r: number; p: number }
const DEFAULT_KDF: KdfParams                        // { name: 'scrypt', N: 131072, r: 8, p: 1 }
interface WrappedKey { salt: string; wrapped: string }   // base64
interface KeyFile { version: 1; kdf: KdfParams; passcode: WrappedKey; recovery: WrappedKey }
function createKeyFile(passcode: string, recoveryCode: string, kdf?: KdfParams): { keyFile: KeyFile; dataKey: Buffer }
function unlockWithPasscode(keyFile: KeyFile, passcode: string): Buffer          // throws WrongSecretError
function unlockWithRecoveryCode(keyFile: KeyFile, code: string): Buffer          // throws WrongSecretError
function rewrapPasscode(keyFile: KeyFile, dataKey: Buffer, newPasscode: string): KeyFile
```

The data key is wrapped with `encryptBytes(kek, dataKey, 'datakey')`. Passcodes are normalized with `String.prototype.normalize('NFC')` and nothing else. `rewrapPasscode` keeps every other field of the key file, including ones it does not know, so another way to unlock (Touch ID) can be added later without a new file format.

- [ ] **Step 1: Write the failing tests**

```ts
// envelope.test.ts
it('round-trips and is bound to its label', () => {
  const key = randomBytes(32);
  const env = encryptBytes(key, Buffer.from('hello'), 'vault');
  expect(env.subarray(0, 4).toString()).toBe('THV1');
  expect(env.length).toBe(4 + 12 + 16 + 5);
  expect(decryptBytes(key, env, 'vault').toString()).toBe('hello');
  expect(() => decryptBytes(key, env, 'datakey')).toThrow(IntegrityError);
});
it('rejects a flipped bit, a truncated file, an empty file and a wrong key', () => {
  const key = randomBytes(32);
  const env = encryptBytes(key, Buffer.from('hello'), 'vault');
  const flipped = Buffer.from(env); flipped[flipped.length - 1] ^= 1;
  for (const bad of [flipped, env.subarray(0, 20), Buffer.alloc(0)]) expect(() => decryptBytes(key, bad, 'vault')).toThrow(IntegrityError);
  expect(() => decryptBytes(randomBytes(32), env, 'vault')).toThrow(IntegrityError);
});
it('never produces the same output twice', () => {
  const key = randomBytes(32);
  expect(encryptBytes(key, Buffer.from('x'), 'vault').equals(encryptBytes(key, Buffer.from('x'), 'vault'))).toBe(false);
});

// recovery-code.test.ts
it('generates six groups of four', () => { expect(generateRecoveryCode()).toMatch(RECOVERY_CODE_PATTERN); });
it('forgives case, spacing and look-alike letters', () => {                                   // Review Focus 3
  expect(normalizeRecoveryCode(' o0il abcd-efgh 2345 6789 wxyz ')).toBe('0011-ABCD-EFGH-2345-6789-WXYZ');
});

// keyfile.test.ts  (FAST = { name: 'scrypt', N: 1024, r: 8, p: 1 })
it('unlocks with the passcode or the recovery code, and nothing else', () => {
  const code = generateRecoveryCode();
  const { keyFile, dataKey } = createKeyFile('correct horse', code, FAST);
  expect(dataKey).toHaveLength(32);
  expect(unlockWithPasscode(keyFile, 'correct horse').equals(dataKey)).toBe(true);
  expect(unlockWithRecoveryCode(keyFile, code.toLowerCase().replaceAll('-', ' ')).equals(dataKey)).toBe(true);
  expect(() => unlockWithPasscode(keyFile, 'correct horsf')).toThrow(WrongSecretError);
  expect(JSON.parse(JSON.stringify(keyFile))).toEqual(keyFile);
});
it('uses the strong settings by default', () => {
  expect(createKeyFile('correct horse', generateRecoveryCode()).keyFile.kdf).toEqual({ name: 'scrypt', N: 131072, r: 8, p: 1 });
});
it('treats composed and decomposed accents as the same passcode, and spaces as significant', () => {   // Review Focus 3
  const { keyFile, dataKey } = createKeyFile('Ame\u0301lie42\u{1F9EA}', generateRecoveryCode(), FAST);
  expect(unlockWithPasscode(keyFile, 'Am\u00e9lie42\u{1F9EA}').equals(dataKey)).toBe(true);
  expect(() => unlockWithPasscode(keyFile, ' Am\u00e9lie42\u{1F9EA}')).toThrow(WrongSecretError);
});
it('rewraps for a new passcode without changing the data key, the recovery code or unknown fields', () => {
  const code = generateRecoveryCode();
  const { keyFile, dataKey } = createKeyFile('first-pass', code, FAST);
  const next = rewrapPasscode({ ...keyFile, future: 1 } as KeyFile, dataKey, 'second-pass');
  expect(() => unlockWithPasscode(next, 'first-pass')).toThrow(WrongSecretError);
  expect(unlockWithPasscode(next, 'second-pass').equals(dataKey)).toBe(true);
  expect(unlockWithRecoveryCode(next, code).equals(dataKey)).toBe(true);
  expect(next).toHaveProperty('future', 1);
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run src/main/crypto`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement the four modules** with `node:crypto` (`randomBytes`, `scryptSync` with `maxmem: 256 * 1024 * 1024`, `createCipheriv('aes-256-gcm')`).

- [ ] **Step 4: Run to see them pass**

Run: `npx vitest run src/main/crypto`
Expected: 9 passed.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Encryption envelope, recovery code and key file"
```

---

### Task 5: Database and migrations

**Files:**
- Create: `src/main/vault/db.ts`, `src/main/vault/migrations.ts`
- Test: `src/main/vault/db.test.ts`, `migrations.test.ts`

**Interfaces:**
- Produces:

```ts
type SqlValue = string | number | null | Uint8Array;
class Db {
  static create(): Promise<Db>;
  static open(bytes: Uint8Array): Promise<Db>;
  run(sql: string, params?: SqlValue[]): void;
  all<T extends object>(sql: string, params?: SqlValue[]): T[];
  get<T extends object>(sql: string, params?: SqlValue[]): T | undefined;
  transaction<T>(fn: () => T): T;          // rolls back and rethrows if fn throws
  userVersion(): number;
  export(): Uint8Array;
  close(): void;
}
class NewerVersionError extends Error {}
interface Migration { version: number; name: string; up(db: Db): void }
const MIGRATIONS: Migration[];
function latestVersion(migrations?: Migration[]): number;
function migrate(db: Db, migrations?: Migration[]): { from: number; to: number };   // each migration in its own transaction; sets PRAGMA user_version
```

Migration 1 (`init`) creates `task(id TEXT PRIMARY KEY, title TEXT NOT NULL, due_date TEXT, done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`. `Db` turns `PRAGMA foreign_keys` on at `create` and `open`, and again after every `export`.

- [ ] **Step 1: Write the failing tests**

```ts
it('migrates a new database to the latest version, once', async () => {
  const db = await Db.create();
  expect(migrate(db)).toEqual({ from: 0, to: 1 });
  expect(migrate(db)).toEqual({ from: 1, to: 1 });
  expect(db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name)).toContain('task');
});
it('refuses a database from a newer app', async () => {
  const db = await Db.create(); db.run('PRAGMA user_version = 99');
  expect(() => migrate(db)).toThrow(NewerVersionError);
});
it('leaves nothing behind when a migration fails', async () => {
  const db = await Db.create();
  const broken: Migration[] = [{ version: 1, name: 'bad', up: (d) => { d.run('CREATE TABLE a(x)'); d.run('NOT SQL'); } }];
  expect(() => migrate(db, broken)).toThrow();
  expect(db.userVersion()).toBe(0);
  expect(db.all("SELECT name FROM sqlite_master WHERE name='a'")).toEqual([]);
});
it('rolls a transaction back on error', async () => {
  const db = await Db.create(); migrate(db);
  expect(() => db.transaction(() => { db.run("INSERT INTO task(id,title,created_at) VALUES('1','t','2027-01-04')"); throw new Error('stop'); })).toThrow('stop');
  expect(db.get<{ n: number }>('SELECT count(*) AS n FROM task')!.n).toBe(0);
});
it('survives export and reopen with foreign keys still on', async () => {
  const db = await Db.create(); migrate(db);
  db.run("INSERT INTO task(id,title,created_at) VALUES('1','Order yeast','2027-01-04')");
  const copy = await Db.open(db.export());
  expect(copy.get<{ title: string }>('SELECT title FROM task')!.title).toBe('Order yeast');
  for (const d of [db, copy]) expect(d.get<{ foreign_keys: number }>('PRAGMA foreign_keys')!.foreign_keys).toBe(1);
});
```

- [ ] **Step 2: Run to see them fail** with `npx vitest run src/main/vault/db.test.ts src/main/vault/migrations.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement `Db` over `sql.js` and the migration runner.** Load sql.js once per process, passing it `wasmBinary` read from `require.resolve('sql.js/dist/sql-wasm.wasm')` so it also loads inside the packaged app.
- [ ] **Step 4: Run to see them pass.** Expected: 5 passed.
- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "SQLite wrapper and migrations"
```

---

### Task 6: Saving: atomic write, save scheduler, snapshots

**Files:**
- Create: `src/main/vault/atomic-write.ts`, `snapshots.ts`, `persistence.ts`
- Test: `atomic-write.test.ts`, `snapshots.test.ts`, `persistence.test.ts` beside them

**Interfaces:**
- Produces:

```ts
function writeFileAtomic(path: string, bytes: Uint8Array): Promise<void>;   // write `${path}.tmp`, fsync, rename over path, fsync the folder
function cleanStaleTemp(path: string): Promise<void>;                        // delete `${path}.tmp` if present

interface Clock { now(): Date }
interface SnapshotInfo { id: string; path: string; takenAt: Date }
class Snapshots {
  constructor(dir: string, clock: Clock);
  maybeTake(encrypted: Uint8Array, opts?: { force?: boolean }): Promise<boolean>;   // true if one was written
  list(): Promise<SnapshotInfo[]>;                                                  // newest first
  prune(): Promise<void>;
}
// file name: vault-YYYYMMDDTHHmmssSSSZ.thdb in UTC; id is the file name

class Persistence {
  constructor(o: { vaultPath: string; snapshots: Snapshots; encrypt(bytes: Uint8Array): Buffer; delayMs?: number; onError(e: Error): void; onSaved?(): void });
  markDirty(getBytes: () => Uint8Array): void;
  flush(opts?: { snapshot?: boolean }): Promise<void>;
  readonly pending: boolean;
}
```

`delayMs` defaults to 200, which leaves time for the write inside the 300 ms limit. The timer starts at the first unsaved change and is not restarted by later ones. A change that arrives while a write is in flight causes one more write after it. A save calls `getBytes` and `encrypt` synchronously when it starts, writes the vault, then calls `maybeTake`, then `prune`. `onSaved` is called after every vault write that succeeds. `flush()` with nothing unsaved waits for a write in flight and starts none; with `{ snapshot: true }` it still takes a forced snapshot, from the encrypted data file already on disk. Once the data file is written the save has succeeded: a failed snapshot or prune is logged, and does not reject, retry or call `onError`. `flush()` rejects if its write fails. After a failed write `onError` is called, `pending` stays true, and the scheduler tries again by itself every 5 seconds until a write succeeds; a `markDirty` or `flush` in the meantime tries again at once.

- [ ] **Step 1: Write the failing tests**

```ts
// atomic-write.test.ts
it('replaces the file and leaves no temp file', async () => {
  await writeFileAtomic(p, Buffer.from('one')); await writeFileAtomic(p, Buffer.from('two'));
  expect(readFileSync(p, 'utf8')).toBe('two'); expect(existsSync(p + '.tmp')).toBe(false);
});
it('keeps the old file when the write cannot complete', async () => {
  await writeFileAtomic(p, Buffer.from('one'));
  mkdirSync(p + '.tmp');                                   // makes the temp write fail
  await expect(writeFileAtomic(p, Buffer.from('two'))).rejects.toThrow();
  expect(readFileSync(p, 'utf8')).toBe('one');
});
it('clears a temp file left by a crash and leaves the vault alone', async () => {      // Review Focus 1
  await writeFileAtomic(p, Buffer.from('good')); writeFileSync(p + '.tmp', 'half-writ');
  await cleanStaleTemp(p);
  expect(existsSync(p + '.tmp')).toBe(false); expect(readFileSync(p, 'utf8')).toBe('good');
});

// snapshots.test.ts  (clock is a settable fake)
it('takes at most one a minute unless forced', async () => {
  clock.set('2027-01-04T12:00:00Z'); expect(await snaps.maybeTake(bytes)).toBe(true);
  clock.set('2027-01-04T12:00:30Z'); expect(await snaps.maybeTake(bytes)).toBe(false);
  clock.set('2027-01-04T12:00:31Z'); expect(await snaps.maybeTake(bytes, { force: true })).toBe(true);
  clock.set('2027-01-04T12:01:31Z'); expect(await snaps.maybeTake(bytes)).toBe(true);
  expect((await snaps.list()).map((s) => s.id)[0]).toBe('vault-20270104T120131000Z.thdb');
});
it('keeps the newest ten plus one per hour for a day', async () => {
  for (let h = 29; h >= 0; h--) { clock.set(new Date(Date.UTC(2027, 0, 5, 12, 30) - h * 3_600_000)); await snaps.maybeTake(bytes, { force: true }); }
  clock.set('2027-01-05T12:30:00Z'); await snaps.prune();
  const kept = await snaps.list();
  expect(kept).toHaveLength(24);
  expect(kept.at(-1)!.takenAt.toISOString()).toBe('2027-01-04T13:30:00.000Z');
});
it('keeps only ten when they all fall in one hour', async () => {
  for (let m = 16; m <= 30; m++) { clock.set(`2027-01-04T12:${m}:00Z`); await snaps.maybeTake(bytes, { force: true }); }
  await snaps.prune(); expect(await snaps.list()).toHaveLength(10);
});

// persistence.test.ts  (fake timers; `encrypt` is the identity so files can be read back; `writes()` counts the `encrypt` calls that returned; `saved` counts `onSaved` calls)
it('writes once, within 300 ms of the first change', async () => {
  for (let i = 0; i < 5; i++) { p.markDirty(getBytes); await vi.advanceTimersByTimeAsync(20); }
  expect(writes()).toBe(0); await vi.advanceTimersByTimeAsync(200); expect(writes()).toBe(1);
  await p.flush(); expect(writes()).toBe(1); expect(p.pending).toBe(false);   // the file write itself is real I/O, so wait for it
});
it('flush writes at once and forces a snapshot when asked', async () => {
  p.markDirty(getBytes); await p.flush({ snapshot: true });
  expect(writes()).toBe(1); expect(await snaps.list()).toHaveLength(1);
});
it('a change during a write is saved by a following write', async () => {
  p.markDirty(() => Buffer.from('v1')); await vi.advanceTimersByTimeAsync(300);
  p.markDirty(() => Buffer.from('v2')); await p.flush();
  expect(readFileSync(vaultPath, 'utf8')).toBe('v2');
});
it('reports a failed save, stays pending, and succeeds on the next try', async () => {   // Review Focus 2
  failNextEncrypt(); p.markDirty(getBytes); await vi.advanceTimersByTimeAsync(300);
  expect(errors).toHaveLength(1); expect(p.pending).toBe(true);
  await p.flush(); expect(p.pending).toBe(false); expect(existsSync(vaultPath)).toBe(true); expect(saved).toBe(1);
});
it('tries again by itself five seconds after a failed save', async () => {               // Review Focus 2
  failNextEncrypt(); p.markDirty(getBytes); await vi.advanceTimersByTimeAsync(300);
  expect(writes()).toBe(0); await vi.advanceTimersByTimeAsync(5000); expect(writes()).toBe(1);
  await p.flush(); expect(p.pending).toBe(false); expect(errors).toHaveLength(1);
});
it('flush rejects when the write fails, and nothing is marked saved', async () => {      // Review Focus 2
  failNextEncrypt(); p.markDirty(getBytes);
  await expect(p.flush()).rejects.toThrow(); expect(p.pending).toBe(true);
});
```

- [ ] **Step 2: Run to see them fail** with `npx vitest run src/main/vault`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement the three modules.**
- [ ] **Step 4: Run to see them pass.** Expected: 12 passed in the three new files.
- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Atomic saves, save scheduler and snapshots"
```

---

### Task 7: Vault: create, unlock, lock, recover

**Files:**
- Create: `src/main/paths.ts`, `src/main/vault/vault.ts`, `src/shared/types.ts`
- Test: `src/main/paths.test.ts`, `src/main/vault/vault.test.ts`

**Interfaces:**
- Consumes: Task 4 (`createKeyFile`, `unlockWithPasscode`, `unlockWithRecoveryCode`, `rewrapPasscode`, `encryptBytes`, `decryptBytes`, `normalizeRecoveryCode`, `RECOVERY_CODE_PATTERN`, `KdfParams`), Task 5 (`Db`, `migrate`, `MIGRATIONS`, `Migration`, `NewerVersionError`), Task 6 (`Persistence`, `Snapshots`, `writeFileAtomic`, `cleanStaleTemp`, `Clock`, `SnapshotInfo`).
- Produces:

```ts
// shared/types.ts
type VaultState = 'none' | 'locked' | 'unlocked';
type UnlockResult = { ok: true } | { ok: false; reason: 'wrong-passcode' | 'corrupt' | 'newer-version' };

// main/paths.ts
interface Paths { userData: string; vaultFile: string; keysFile: string; attachmentsDir: string; snapshotsDir: string; settingsFile: string;
  defaultLibraryDir: string; defaultBackupDir: string; defaultHandoffDir: string }
function resolvePaths(userData: string, documents: string): Paths;

// main/vault/vault.ts
class VaultLockedError extends Error {}
class Vault extends EventEmitter {
  constructor(paths: Paths, opts?: { clock?: Clock; kdf?: KdfParams; migrations?: Migration[]; beforeMigrate?: () => Promise<void> });
  state(): VaultState;                                       // read from disk when not unlocked: 'none' when there is nothing to open, see below
  create(passcode: string, recoveryCode: string): Promise<void>;   // throws if there is anything to open; writes both files before resolving
  unlock(passcode: string): Promise<UnlockResult>;
  unlockWithRecovery(recoveryCode: string, newPasscode: string): Promise<UnlockResult>;
  lock(): Promise<void>;                                     // flush with a forced snapshot, then drop key and database; rejects and stays unlocked if the flush fails
  changePasscode(current: string, next: string): Promise<boolean>;
  verifyPasscode(passcode: string): boolean;
  read<T>(fn: (db: Db) => T): T;                             // throws VaultLockedError
  write<T>(fn: (db: Db) => T, tables: string[]): T;          // transaction; markDirty; emits 'changed'
  flush(): Promise<void>;
  recoverOptions(): Promise<SnapshotInfo[]>;
  recoverFrom(snapshotId: string, passcode: string): Promise<UnlockResult>;
  // emits: 'state' (VaultState), 'changed' (string[]), 'save-error' (Error), 'saved' ()
}
```

`unlock` order: derive the key, run `cleanStaleTemp`, decrypt (`IntegrityError` gives `corrupt`), open, and if the stored version is older than the latest, call `beforeMigrate`, force a snapshot, then migrate. `NewerVersionError` gives `newer-version` and touches nothing on disk. `recoverFrom` checks that the snapshot decrypts with the passcode's key, renames the damaged file to `vault.damaged-<timestamp>.thdb`, writes the snapshot in its place, then unlocks. A passcode shorter than 6 characters is rejected by `create`, `changePasscode` and `unlockWithRecovery`; `create` also rejects a recovery code that does not match `RECOVERY_CODE_PATTERN` after normalizing. The keys file is written with `writeFileAtomic`. If the flush inside `lock()` fails, `lock()` rejects and the vault stays unlocked, so unsaved changes are never dropped. `state()` is `none` when neither file exists, or when only the keys file does and there are no snapshots (setup was interrupted). If one file is missing otherwise, it is `locked`, and `unlock` gives `corrupt`, so a copy can be restored. `create` moves a keys file left by an interrupted setup aside under another name, and never overwrites or deletes it. Before it drops the key, `lock()` makes sure the data file on disk still opens with it and the keys file is still whole, and writes them again if not. Overlapping `lock()` calls share one lock, and locking a locked vault does nothing. `create` writes the keys file first and removes it again if the data file cannot be written, so setup can be retried. `unlockWithRecovery` saves the new passcode when the data file is `corrupt` too, so a snapshot can be restored with it; for `newer-version` it changes nothing on disk.

- [ ] **Step 1: Write the failing tests** (temp folder per test; `FAST` kdf with N=1024; `code = generateRecoveryCode()`)

```ts
it('resolves every path from two roots', () => {
  const p = resolvePaths('/u', '/d');
  expect(p).toMatchObject({ vaultFile: '/u/vault.thdb', keysFile: '/u/vault.keys.json', attachmentsDir: '/u/attachments', snapshotsDir: '/u/snapshots',
    settingsFile: '/u/settings.json', defaultLibraryDir: "/d/Teacher's Helper/Library", defaultBackupDir: "/d/Teacher's Helper/Backups",
    defaultHandoffDir: "/d/Teacher's Helper/Claude hand-off" });
});
it('creates, locks and unlocks', async () => {
  expect(v.state()).toBe('none');
  await v.create('correct horse', code); expect(v.state()).toBe('unlocked');
  await v.lock(); expect(v.state()).toBe('locked');
  expect(() => v.read((db) => db.all('SELECT 1'))).toThrow(VaultLockedError);
  expect(await v.unlock('wrong horse')).toEqual({ ok: false, reason: 'wrong-passcode' });
  expect(await v.unlock('correct horse')).toEqual({ ok: true });
});
it('rejects a short passcode', async () => { await expect(v.create('abc12', code)).rejects.toThrow(); expect(v.state()).toBe('none'); });
it('never overwrites an existing vault', async () => {
  await v.create('correct horse', code); await v.lock();
  const before = readFileSync(paths.vaultFile);
  await expect(new Vault(paths, { kdf: FAST }).create('another pass', generateRecoveryCode())).rejects.toThrow();
  expect(readFileSync(paths.vaultFile).equals(before)).toBe(true);
});
it('keeps data across a restart and never writes it in the clear', async () => {
  await v.create('correct horse', code);
  v.write((db) => db.run("INSERT INTO task(id,title,created_at) VALUES('1','Ask office about roster export','2027-01-04')"), ['task']);
  await v.flush();
  const raw = readFileSync(paths.vaultFile);
  expect(raw.subarray(0, 4).toString()).toBe('THV1');
  expect(raw.includes('roster export')).toBe(false); expect(raw.includes('SQLite format 3')).toBe(false);
  const again = new Vault(paths, { kdf: FAST }); expect(again.state()).toBe('locked');
  await again.unlock('correct horse');
  expect(again.read((db) => db.get<{ title: string }>('SELECT title FROM task'))!.title).toBe('Ask office about roster export');
});
it('the recovery code sets a new passcode', async () => {
  await v.create('correct horse', code); await v.lock();
  expect(await v.unlockWithRecovery(code.toLowerCase(), 'new passcode')).toEqual({ ok: true });
  await v.lock();
  expect((await v.unlock('correct horse')).ok).toBe(false); expect((await v.unlock('new passcode')).ok).toBe(true);
});
it('changes the passcode only with the current one', async () => {
  await v.create('correct horse', code);
  expect(await v.changePasscode('nope', 'another one')).toBe(false);
  expect(await v.changePasscode('correct horse', 'another one')).toBe(true);
  expect(v.verifyPasscode('another one')).toBe(true);
});
it('reports a damaged file and recovers from a snapshot', async () => {                  // Review Focus 1
  await v.create('correct horse', code);
  v.write((db) => db.run("INSERT INTO task(id,title,created_at) VALUES('1','kept','2027-01-04')"), ['task']);
  await v.lock();
  writeFileSync(paths.vaultFile, readFileSync(paths.vaultFile).subarray(0, 10));
  expect(await v.unlock('correct horse')).toEqual({ ok: false, reason: 'corrupt' });
  const options = await v.recoverOptions(); expect(options.length).toBeGreaterThanOrEqual(1);
  expect(await v.recoverFrom(options[0].id, 'correct horse')).toEqual({ ok: true });
  expect(v.read((db) => db.get<{ title: string }>('SELECT title FROM task'))!.title).toBe('kept');
});
it('stays unlocked when the last save cannot be written', async () => {                    // Review Focus 2
  await v.create('correct horse', code);
  v.write((db) => db.run("INSERT INTO task(id,title,created_at) VALUES('1','unsaved','2027-01-04')"), ['task']);
  mkdirSync(paths.vaultFile + '.tmp');                       // makes the write fail
  await expect(v.lock()).rejects.toThrow(); expect(v.state()).toBe('unlocked');
  rmdirSync(paths.vaultFile + '.tmp');
  await v.lock(); expect(v.state()).toBe('locked');
});
it('refuses a file from a newer version and leaves it untouched', async () => {            // Review Focus 5
  const newer = new Vault(paths, { kdf: FAST, migrations: [...MIGRATIONS, { version: 2, name: 'future', up: () => {} }] });
  await newer.create('correct horse', code); await newer.lock();
  const before = readFileSync(paths.vaultFile);
  expect(await new Vault(paths, { kdf: FAST }).unlock('correct horse')).toEqual({ ok: false, reason: 'newer-version' });
  expect(readFileSync(paths.vaultFile).equals(before)).toBe(true);
});
it('snapshots and calls beforeMigrate before upgrading an older file', async () => {
  await v.create('correct horse', code); await v.lock();
  const calls: string[] = [];
  const upgraded = new Vault(paths, { kdf: FAST, migrations: [...MIGRATIONS, { version: 2, name: 'next', up: (db) => db.run('CREATE TABLE t2(x)') }],
    beforeMigrate: async () => { calls.push('backup'); } });
  const snapshotsBefore = readdirSync(paths.snapshotsDir).length;
  expect(await upgraded.unlock('correct horse')).toEqual({ ok: true });
  expect(calls).toEqual(['backup']); expect(readdirSync(paths.snapshotsDir).length).toBeGreaterThan(snapshotsBefore);
});
```

- [ ] **Step 2: Run to see them fail** with `npx vitest run src/main/paths.test.ts src/main/vault/vault.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement `resolvePaths` and `Vault`.**
- [ ] **Step 4: Run to see them pass.** Expected: 11 passed.
- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Vault: create, unlock, lock, recover"
```

---

### Task 8: Bridge to the windows, first run, unlock

**Files:**
- Create: `src/shared/ipc-contract.ts`, `src/main/settings.ts`, `src/main/ipc/register.ts`, `src/main/ipc/handlers/vault.ts`, `handlers/settings.ts`, `src/renderer/src/api.ts`, `hooks/useVaultStatus.ts`, `screens/FirstRun.tsx`, `screens/Unlock.tsx`, `styles/tokens.css`, `styles/base.css`
- Modify: `src/preload/index.ts`, `src/main/index.ts`, `src/main/test-hooks.ts`, `src/renderer/src/App.tsx`, `src/shared/types.ts`, `e2e/fixtures.ts`
- Test: `src/main/settings.test.ts`, `src/main/ipc/register.test.ts`, `e2e/first-run.spec.ts`

**Interfaces:**
- Consumes: `Vault` and `Paths` (Task 7), `generateRecoveryCode` (Task 4), `__thTest` (Task 3).
- Produces:

```ts
// shared/types.ts
interface VaultStatus { state: VaultState }
interface Settings { libraryDir: string; backupDir: string; handoffDir: string; autoLockMinutes: number; shortcut: string;
  windowBounds: { x: number; y: number; width: number; height: number } | null }

// shared/ipc-contract.ts: channel → [request, response]
interface IpcInvoke {
  'vault:status': [void, VaultStatus];
  'vault:newRecoveryCode': [void, { recoveryCode: string }];       // generates a code; stores nothing
  'vault:create': [{ passcode: string; recoveryCode: string }, void];
  'vault:unlock': [{ passcode: string }, UnlockResult];
  'vault:unlockWithRecovery': [{ recoveryCode: string; newPasscode: string }, UnlockResult];
  'vault:lock': [void, void];
  'settings:get': [void, Settings];
  'settings:update': [Partial<Settings>, Settings];
  'dialog:pickFolder': [{ title: string; defaultPath?: string }, string | null];
  'print:window': [void, void];
}
interface IpcEvents { 'vault:state': VaultStatus; 'data:changed': { tables: string[] }; 'save:error': { message: string }; 'save:ok': null }

// preload: window.th
interface ThBridge {
  invoke<K extends keyof IpcInvoke>(channel: K, req: IpcInvoke[K][0]): Promise<IpcInvoke[K][1]>;
  on<K extends keyof IpcEvents>(channel: K, cb: (payload: IpcEvents[K]) => void): () => void;
}

// main/settings.ts
class SettingsStore { constructor(file: string, defaults: Settings); get(): Settings; update(patch: Partial<Settings>): Settings }

// main/ipc/register.ts
function checkRequest<T>(a: { senderUrl: string; allowedOrigins: string[]; schema: z.ZodType<T>; payload: unknown; requiresUnlocked: boolean; unlocked: boolean }):
  { ok: true; value: T } | { ok: false; error: 'bad-sender' | 'bad-request' | 'locked' };
function handle<K extends keyof IpcInvoke>(channel: K, schema: z.ZodType<IpcInvoke[K][0]>,
  fn: (req: IpcInvoke[K][0]) => Promise<IpcInvoke[K][1]> | IpcInvoke[K][1], opts?: { requiresUnlocked?: boolean }): void;
function broadcast<K extends keyof IpcEvents>(channel: K, payload: IpcEvents[K]): void;

// e2e/fixtures.ts
function completeFirstRun(ctx: Ctx, passcode: string): Promise<{ recoveryCode: string }>;   // ends on Today
function unlock(page: Page, passcode: string): Promise<void>;                               // ends on Today
```

`handle` runs every request through `checkRequest`. Allowed origins are `app://bundle`, plus the dev server when unpackaged. Settings defaults: the three default folders from `Paths`, `autoLockMinutes: 15`, `shortcut: 'Control+Alt+N'`, `windowBounds: null`. `SettingsStore.update` clamps `autoLockMinutes` to 5..60 and writes synchronously (`writeFileSync` to `settings.json.tmp`, then `renameSync`), so the new value is on disk when it returns and two updates in a row cannot collide. `settings:update` creates a folder it is given and rejects the change if it cannot. Under test hooks, `dialog:pickFolder` returns `__thTest.nextFolderPick` and leaves it set, `print:window` increments `__thTest.printCalls`, and `TH_TEST_EXTRA_MIGRATION=1` builds the vault with one extra no-op migration.

`App.tsx` shows `FirstRun` for state `none`, `Unlock` for `locked`, and a `Today` heading for `unlocked`. No vault, key file or folder is created until `Finish`, so closing the app during first run leaves no data behind. If `Finish` fails, the screen says so in plain words and can be tried again. The fixture helpers never use `__thTest`, because Task 9 runs them on the packaged app.

Screen copy (exact):
- First run, step 1: heading `Choose a passcode`; help `At least 6 characters. Without it or your recovery code, your data cannot be opened.`; two fields `Passcode` and `Type it again`; button `Continue`, disabled until both match and are 6 or more characters.
- Step 2: heading `Your recovery code`; the code in an element with test id `recovery-code`; text `If you forget your passcode, this code is the only way back to your data. Nobody else has it.`; button `Print`; checkbox `I have printed or written down this code`; `Continue` disabled until ticked.
- Step 3: heading `Where things are kept`; rows `Teaching library`, `Backups`, `Claude hand-off`, each with its path and `Change…`; button `Finish`, which saves the three folders and then calls `vault:create`.
- Unlock: heading `Teacher's Helper is locked`; field `Passcode`; button `Unlock`; error `That passcode is not right.`; link `Use my recovery code`, which swaps in fields `Recovery code`, `New passcode`, `Type it again`, button `Set passcode and unlock`, error `That recovery code is not right.`
- Unlock, for `newer-version`: `This data was last opened by a newer version of Teacher's Helper. Install the newest version to open it.`

- [ ] **Step 1: Write the failing tests**

```ts
// settings.test.ts
it('clamps auto-lock minutes and persists', () => {
  expect(store.update({ autoLockMinutes: 3 }).autoLockMinutes).toBe(5);
  expect(store.update({ autoLockMinutes: 61 }).autoLockMinutes).toBe(60);
  expect(new SettingsStore(file, defaults).get().autoLockMinutes).toBe(60);
});
it('falls back to defaults when the file is damaged', () => { writeFileSync(file, '{not json'); expect(new SettingsStore(file, defaults).get()).toEqual(defaults); });

// register.test.ts
it('rejects a foreign sender, a malformed payload and a locked vault', () => {
  const base = { allowedOrigins: ['app://bundle'], schema: z.object({ passcode: z.string() }), senderUrl: 'app://bundle/index.html', payload: { passcode: 'x' }, requiresUnlocked: true, unlocked: true };
  expect(checkRequest(base)).toEqual({ ok: true, value: { passcode: 'x' } });
  expect(checkRequest({ ...base, senderUrl: 'https://evil.example/' })).toEqual({ ok: false, error: 'bad-sender' });
  expect(checkRequest({ ...base, payload: { passcode: 1 } })).toEqual({ ok: false, error: 'bad-request' });
  expect(checkRequest({ ...base, unlocked: false })).toEqual({ ok: false, error: 'locked' });
});

// first-run.spec.ts
test('first run: passcode, recovery code, folders, then Today', async ({ launchApp, documentsDir, userDataDir }) => {
  const { app, page } = await launchApp();
  await page.getByLabel('Passcode', { exact: true }).fill('abc12'); await page.getByLabel('Type it again').fill('abc12');
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse'); await page.getByLabel('Type it again').fill('correct horse');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('recovery-code')).toHaveText(/^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/);
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await page.getByRole('button', { name: 'Print' }).click();
  expect(await app.evaluate(() => (globalThis as any).__thTest.printCalls)).toBe(1);
  await page.getByLabel('I have printed or written down this code').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(`${documentsDir}/Teacher's Helper/Library`)).toBeVisible();
  expect(existsSync(`${userDataDir}/vault.thdb`)).toBe(false);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  for (const d of ['Library', 'Backups', 'Claude hand-off']) expect(existsSync(`${documentsDir}/Teacher's Helper/${d}`)).toBe(true);
});
test('after a restart the passcode is required; a wrong one is refused', async ({ launchApp, relaunch }) => {
  await completeFirstRun(await launchApp(), 'correct horse');
  const { page } = await relaunch();
  await page.getByLabel('Passcode').fill('wrong horse'); await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('That passcode is not right.')).toBeVisible();
  await page.getByLabel('Passcode').fill('correct horse'); await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});
test('the recovery code opens the app and sets a new passcode', async ({ launchApp, relaunch }) => {
  const { recoveryCode } = await completeFirstRun(await launchApp(), 'correct horse');
  const { page } = await relaunch();
  await page.getByRole('link', { name: 'Use my recovery code' }).click();
  await page.getByLabel('Recovery code').fill(recoveryCode.toLowerCase());
  await page.getByLabel('New passcode').fill('battery staple'); await page.getByLabel('Type it again').fill('battery staple');
  await page.getByRole('button', { name: 'Set passcode and unlock' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});
test('data from a newer version is refused and left untouched', async ({ launchApp, relaunch, userDataDir }) => {   // Review Focus 5
  await completeFirstRun(await launchApp({ env: { TH_TEST_EXTRA_MIGRATION: '1' } }), 'correct horse');
  const { page } = await relaunch();
  const before = readFileSync(`${userDataDir}/vault.thdb`);
  await page.getByLabel('Passcode').fill('correct horse'); await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('Install the newest version to open it.')).toBeVisible();
  expect(readFileSync(`${userDataDir}/vault.thdb`).equals(before)).toBe(true);
});
```

- [ ] **Step 2: Run to see them fail.** Run: `npx vitest run src/main/settings.test.ts src/main/ipc && xvfb-run -a npm run e2e -- --trace off first-run`. Expected: FAIL.
- [ ] **Step 3: Implement the contract, preload bridge, `checkRequest` and `handle`, the two handler files, `SettingsStore`, the two screens and the two fixture helpers.** The preload runs sandboxed, so it imports only from `electron`.
- [ ] **Step 4: Run to see them pass.** Run: `npm test && xvfb-run -a npm run e2e -- --trace off`. Expected: all passed.
- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "IPC bridge, first run and unlock screens"
```

---

### Task 9: Tasks and a minimal Today

**Files:**
- Create: `src/main/repos/tasks.ts`, `src/main/ipc/handlers/tasks.ts`, `src/renderer/src/hooks/useQuery.ts`, `src/renderer/src/screens/Today.tsx`
- Modify: `src/shared/ipc-contract.ts`, `src/shared/types.ts`, `src/main/index.ts`, `src/renderer/src/App.tsx`, `e2e/fixtures.ts`, `e2e/smoke.spec.ts`
- Test: `src/main/repos/tasks.test.ts`, `e2e/persistence.spec.ts`

**Interfaces:**
- Consumes: `Vault.read`, `Vault.write`, `handle`, `broadcast`, `completeFirstRun`, `unlock`.
- Produces:

```ts
interface Task { id: string; title: string; dueDate: string | null; done: boolean; createdAt: string }
function listTasks(db: Db): Task[];     // not done first; then due date ascending with no date last; then createdAt
function addTask(db: Db, input: { title: string; dueDate?: string | null }, now: Date): Task;   // trims; throws on empty or over 500 characters
function setTaskDone(db: Db, id: string, done: boolean): void;
function deleteTask(db: Db, id: string): void;
// contract additions, all requiresUnlocked
'tasks:list': [void, Task[]]; 'tasks:add': [{ title: string; dueDate?: string | null }, Task];
'tasks:setDone': [{ id: string; done: boolean }, void]; 'tasks:delete': [{ id: string }, void];
// renderer
function useQuery<K extends keyof IpcInvoke>(channel: K, req: IpcInvoke[K][0], tables: string[]): { data: IpcInvoke[K][1] | undefined; error: string | null };
// e2e/fixtures.ts
function addTask(page: Page, title: string): Promise<void>;     // types into New task, presses Enter, waits for the checkbox
```

`useQuery` refetches when a `data:changed` event names one of its tables. The main process forwards the vault's `changed` event as `data:changed`, `save-error` as `save:error` and `saved` as `save:ok`. Today shows a field labelled `New task`, a list of tasks each with a checkbox named by its title, and a `Delete` button per task. A ticked checkbox shows as ticked at once, before the refetch confirms it, so Playwright's `.check()` sees the change.

- [ ] **Step 1: Write the failing tests**

```ts
// tasks.test.ts
it('orders open tasks by due date, then undated, then done', () => {
  addTask(db, { title: 'undated' }, new Date('2027-01-04T08:00:00Z'));
  const b = addTask(db, { title: 'later', dueDate: '2027-01-09' }, new Date('2027-01-04T08:01:00Z'));
  const c = addTask(db, { title: 'sooner', dueDate: '2027-01-05' }, new Date('2027-01-04T08:02:00Z'));
  setTaskDone(db, c.id, true);
  expect(listTasks(db).map((t) => t.title)).toEqual(['later', 'undated', 'sooner']);
  expect(b).toMatchObject({ dueDate: '2027-01-09', done: false });
});
it('trims titles, keeps emoji, and refuses empty or very long ones', () => {
  expect(addTask(db, { title: '  Order yeast 🧪  ' }, now).title).toBe('Order yeast 🧪');
  expect(() => addTask(db, { title: '   ' }, now)).toThrow();
  expect(() => addTask(db, { title: 'x'.repeat(501) }, now)).toThrow();
});

// persistence.spec.ts, and the same first test added to smoke.spec.ts for the packaged app: the milestone's "done when"
test('a task survives quitting and reopening, and is not readable on disk', async ({ launchApp, relaunch, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await addTask(ctx.page, 'Ask office about roster export');
  await ctx.page.getByRole('checkbox', { name: 'Ask office about roster export' }).check();
  const { page } = await relaunch(); await unlock(page, 'correct horse');
  await expect(page.getByRole('checkbox', { name: 'Ask office about roster export' })).toBeChecked();
  expect(readFileSync(`${userDataDir}/vault.thdb`).includes('roster export')).toBe(false);
});
test('killing the app around a save never damages the data file', async ({ launchApp, relaunch }) => {       // Review Focus 1
  let ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  for (let i = 1; i <= 3; i++) {
    await addTask(ctx.page, `task ${i}`);
    await ctx.page.waitForTimeout(i * 150);                      // 150, 300, 450 ms: before, at and after the save
    ctx.app.process().kill('SIGKILL');
    ctx = await relaunch(); await unlock(ctx.page, 'correct horse');
    expect(await ctx.page.getByRole('checkbox').count()).toBeLessThanOrEqual(i);
  }
  await expect(ctx.page.getByRole('checkbox', { name: 'task 3' })).toBeVisible();
});
```

- [ ] **Step 2: Run to see them fail.** Expected: FAIL, module and screen missing.
- [ ] **Step 3: Implement the repo, handlers, `useQuery`, the Today screen and the fixture helper.** Quitting must flush: in `index.ts`, the first `before-quit` is prevented, `vault.lock()` is awaited, then the app quits for real.
- [ ] **Step 4: Run to see them pass.** Run: `npm test && xvfb-run -a npm run e2e -- --trace off`, then `npm run dist:dir && TH_APP_PATH=dist/linux-unpacked/teachers-helper xvfb-run -a npm run e2e:packaged -- --trace off`. Expected: all passed, and `2 passed` for the packaged app.
- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Tasks and a minimal Today screen"
```

---

### Task 10: Shell: sidebar, search box, menus, menu bar item

**Files:**
- Create: `src/main/platform.ts`, `src/renderer/src/routes.ts`, `components/Sidebar.tsx`, `components/CommandPalette.tsx`, `components/Banners.tsx`, `screens/Placeholder.tsx`, `src/main/windows/app-menu.ts`, `src/main/windows/tray.ts`, `resources/trayTemplate.png`, `resources/trayTemplate@2x.png`
- Modify: `src/renderer/src/App.tsx`, `src/main/index.ts`, `src/main/windows/main-window.ts`, `electron-builder.yml`, `.github/workflows/ci.yml`
- Test: `src/main/windows/tray.test.ts`, `app-menu.test.ts`, `e2e/shell.spec.ts`

**Interfaces:**
- Consumes: `vault:lock`, the `save:error` and `save:ok` events, the vault's `state` event, `SettingsStore` (`windowBounds`), and the fixture helpers `completeFirstRun` and `unlock` (Task 8) and `addTask` (Task 9).
- Produces:

```ts
// main/platform.ts
const isMac: boolean;

// renderer/src/routes.ts
const ROUTES = [
  { path: '/today', label: 'Today' }, { path: '/classes', label: 'Classes' }, { path: '/grading', label: 'Grading' },
  { path: '/teaching', label: 'Teaching' }, { path: '/claude-drafts', label: 'Claude drafts' },
  { path: '/school-setup', label: 'School setup' }, { path: '/settings', label: 'Settings' },
] as const;
interface PaletteCommand { id: string; label: string; run(): void }
function registerPaletteCommand(cmd: PaletteCommand): () => void;      // later tasks add "Back up now" and "Export everything"

// renderer/src/components/Banners.tsx
function showBanner(id: string, text: string): void; function clearBanner(id: string): void;

// main
function buildTrayMenu(state: VaultState, actions: { open(): void; lock(): void; quit(): void }): MenuItemConstructorOptions[];
function buildAppMenu(actions: { lock(): void; quit(): void }): MenuItemConstructorOptions[];
```

Tray labels are `Open Teacher's Helper`, `Lock` (enabled only when unlocked) and `Quit`. The app menu has `Lock` with accelerator `CmdOrCtrl+L`, the standard Edit menu (`role: 'editMenu'`), and Quit. Closing the main window hides it; the process stays alive with the tray item. The two tray images are copied beside the packaged app with `extraResources` in `electron-builder.yml` (from `resources/`, to the resources folder's top level) and loaded from `process.resourcesPath` when packaged, from `resources/` otherwise. If the tray cannot be created (a test machine with no tray host), the app logs it and carries on. Quit locks the vault first; if that fails because the last save could not be written, the app does not quit and shows the window with the banner below. The window restores `windowBounds` at start and saves it when moved, resized or closed. The shell shows a `Lock` button in the top bar. When the vault locks, the route resets to `/today`, so every unlock lands on Today. `CmdOrCtrl+K` opens the palette, which lists the seven routes and a `Lock` command. Placeholder screens show the route's label as a heading and the line `This arrives in a later build.` After a `save:error` a banner reads `Your latest changes are not saved yet. Teacher's Helper will keep trying.` and clears on the next `save:ok`. Colors follow `prefers-color-scheme`.

- [ ] **Step 1: Write the failing tests**

```ts
// tray.test.ts
it('offers Open, Lock and Quit, with Lock only when unlocked', () => {
  const labels = (s: VaultState) => buildTrayMenu(s, actions).filter((i) => i.label).map((i) => [i.label, i.enabled !== false]);
  expect(labels('unlocked')).toEqual([["Open Teacher's Helper", true], ['Lock', true], ['Quit', true]]);
  expect(labels('locked')).toEqual([["Open Teacher's Helper", true], ['Lock', false], ['Quit', true]]);
});
// app-menu.test.ts
it('has Lock on CmdOrCtrl+L and a standard Edit menu', () => {
  const menu = buildAppMenu(actions);
  const items = menu.flatMap((m) => (Array.isArray(m.submenu) ? m.submenu : []));
  expect(items.find((i) => i.label === 'Lock')!.accelerator).toBe('CmdOrCtrl+L');
  expect(menu.some((m) => m.role === 'editMenu')).toBe(true);
});

// shell.spec.ts
test('the sidebar lists the seven areas in order and navigates', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await expect(ctx.page.getByRole('navigation').getByRole('link')).toHaveText(['Today', 'Classes', 'Grading', 'Teaching', 'Claude drafts', 'School setup', 'Settings']);
  await ctx.page.getByRole('link', { name: 'Teaching' }).click();
  await expect(ctx.page.getByRole('heading', { name: 'Teaching' })).toBeVisible();
  await expect(ctx.page.getByText('This arrives in a later build.')).toBeVisible();
});
test('the search box jumps to a screen', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await ctx.page.keyboard.press('ControlOrMeta+K'); await ctx.page.keyboard.type('sett'); await ctx.page.keyboard.press('Enter');
  await expect(ctx.page.getByRole('heading', { name: 'Settings' })).toBeVisible();
});
test('Lock hides everything until the passcode is entered, then returns to Today', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await addTask(ctx.page, 'Private thing');
  await ctx.page.getByRole('link', { name: 'Teaching' }).click();
  await ctx.page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(ctx.page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();
  await expect(ctx.page.getByText('Private thing')).toHaveCount(0);
  await unlock(ctx.page, 'correct horse');
  await expect(ctx.page.getByRole('checkbox', { name: 'Private thing' })).toBeVisible();
});
test('closing the window keeps the app running', async ({ launchApp }) => {
  const { app } = await launchApp();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()))).toEqual([false]);
});
test('the window reopens at its last size', async ({ launchApp, relaunch }) => {
  const { app } = await launchApp();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(850, 620));
  const again = await relaunch();
  expect(await again.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize())).toEqual([850, 620]);
});
test('colors follow light and dark', async ({ launchApp }) => {
  const { page } = await launchApp();
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' }); const light = await background();
  await page.emulateMedia({ colorScheme: 'dark' }); expect(await background()).not.toBe(light);
});
```

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement the sidebar, palette (cmdk), placeholder screens, banners, menus, tray and window memory.** Hash routing with react-router. The tray menu is rebuilt on every vault `state` event.
- [ ] **Step 4: Run to see them pass.** Run: `npm test && xvfb-run -a npm run e2e -- --trace off`. Expected: all passed. Then `npm run dist:dir && test -f dist/linux-unpacked/resources/trayTemplate.png`. Expected: exit code 0. Add that check to the `test` job in `ci.yml`, and `test -f "dist/mac-arm64/Teacher's Helper.app/Contents/Resources/trayTemplate.png"` to the `mac` job, so a build without its menu bar icon fails.
- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "App shell: sidebar, search box, menus, menu bar item"
```

---

### Task 11: Auto-lock

**Files:**
- Create: `src/main/security/auto-lock.ts`
- Modify: `src/main/index.ts`, `src/main/test-hooks.ts`
- Test: `src/main/security/auto-lock.test.ts`, `e2e/auto-lock.spec.ts`

**Interfaces:**
- Consumes: `Vault.lock`, `Vault.state`, `SettingsStore.get`.
- Produces:

```ts
class AutoLock {
  constructor(o: { getIdleSeconds(): number; getMinutes(): number; isUnlocked(): boolean; lock(): void; pollMs?: number });
  start(): void; stop(): void;
  onSystemEvent(event: 'suspend' | 'lock-screen'): void;
}
```

`pollMs` defaults to 10 000, and to 500 under test hooks. `index.ts` feeds it `powerMonitor.getSystemIdleTime()` and the `suspend` and `lock-screen` events. Under test hooks the idle reading is 0 until `__thTest.setIdleSeconds(n)` is called, and `n` from then on, so a test machine that has sat untouched never locks the app by itself.

- [ ] **Step 1: Write the failing tests**

```ts
it('locks once when idle time reaches the setting', () => {            // fake timers, 15 minutes
  idle = 899; vi.advanceTimersByTime(10_000); expect(lock).toHaveBeenCalledTimes(0);
  idle = 900; vi.advanceTimersByTime(10_000); expect(lock).toHaveBeenCalledTimes(1);
});
it('follows a changed setting', () => { minutes = 5; idle = 300; vi.advanceTimersByTime(10_000); expect(lock).toHaveBeenCalledTimes(1); });
it('does nothing while already locked', () => { unlocked = false; idle = 5000; vi.advanceTimersByTime(10_000); expect(lock).not.toHaveBeenCalled(); });
it('locks at once on sleep or screen lock', () => { auto.onSystemEvent('suspend'); auto.onSystemEvent('lock-screen'); expect(lock).toHaveBeenCalledTimes(2); });

// auto-lock.spec.ts
test('locks after the idle limit', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await ctx.app.evaluate(() => (globalThis as any).__thTest.setIdleSeconds(901));
  await expect(ctx.page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible({ timeout: 5000 });
});
```

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement `AutoLock` and wire it.**
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Auto-lock on idle, sleep and screen lock"
```

---

### Task 12: Backups and restore

**Files:**
- Create: `src/main/vault/backup.ts`, `src/main/ipc/handlers/backup.ts`, `src/renderer/src/components/BackupPanel.tsx`
- Modify: `src/shared/ipc-contract.ts`, `src/shared/types.ts`, `src/main/index.ts`, `src/renderer/src/App.tsx` (the `/settings` route, the backup banner), `screens/FirstRun.tsx`, `screens/Unlock.tsx`, `screens/Settings.tsx` (created here with the heading `Settings` and only the panel)
- Test: `src/main/vault/backup.test.ts`, `e2e/backup-restore.spec.ts`

**Interfaces:**
- Consumes: `Paths`, `Vault` (`flush`, `lock`, `unlock`, `recoverOptions`, `recoverFrom`, the `beforeMigrate` option, the `state` event), `SettingsStore`, `registerPaletteCommand`, `showBanner`, `Clock`, and the fixture helpers `completeFirstRun` and `addTask`.
- Produces:

```ts
interface BackupInfo { id: string; createdAt: string; appVersion: string; bytes: number }
type BackupReason = 'daily' | 'quit' | 'manual' | 'pre-migration';
class Backups {
  constructor(o: { paths: Paths; getBackupDir(): string; clock: Clock; appVersion: string });
  run(reason: BackupReason): Promise<{ ok: true; info: BackupInfo } | { ok: false; error: string }>;   // copies the files on disk; never throws
  list(dir?: string): Promise<BackupInfo[]>;       // newest first; skips folders without a valid manifest.json
  prune(): Promise<void>;
  dueToday(): Promise<boolean>;
  restore(id: string, dir?: string): Promise<{ movedAsideTo: string }>;
  status(): { lastOkAt: string | null; lastError: string | null };
}
// folder: TH-backup-YYYY-MM-DDTHHmmss in local time, holding vault.thdb, vault.keys.json, attachments/ and manifest.json (written last)
// if a folder of that name exists, -2, -3 and so on is appended; the manifest's createdAt has milliseconds and decides the order
// contract additions
'backup:list': [{ dir?: string }, BackupInfo[]]; 'backup:runNow': [void, { ok: boolean; error?: string }];
'backup:restore': [{ id: string; dir?: string; passcode: string }, UnlockResult]; 'backup:status': [void, { lastOkAt: string | null; lastError: string | null }];
'vault:recoverOptions': [void, { id: string; takenAt: string }[]]; 'vault:recoverFrom': [{ id: string; passcode: string }, UnlockResult];
// event additions
'backup:error': { message: string }; 'backup:changed': null      // 'backup:changed' after every run, whether it worked or not
```

`run` calls are queued, so only one backup is written at a time. `restore` first copies the current vault, keys file and attachments to `<userData>/pre-restore-<timestamp>/`, skipping any that do not exist, and never deletes that folder. The `backup:restore` handler first checks that the backup opens with what was typed, before anything is changed: a wrong passcode gives `wrong-passcode`, a damaged backup `corrupt`, one from a newer app `newer-version`, and the current data stays as it is. Then it locks the vault if it is unlocked, restores, and unlocks with the passcode. The field also takes the recovery code: the data is restored and left locked, `{ ok: true }` is returned, and the Unlock screen's recovery form sets a new passcode. A successful `run` prunes. Callers flush the vault before `run`. Triggers wired in `index.ts`: whenever the vault becomes unlocked and `dueToday()`; on quit, after the lock, if the vault changed since the last backup (a failed backup never stops the quit, and one that hangs holds it for at most 15 seconds); as the vault's `beforeMigrate`.

Screens: `BackupPanel` shows `Last backup: <time>` or the last error, a `Back up now` button, and a list with `Restore…` per backup, refreshed on every `backup:changed`. Clicking `Restore…` reveals a `Passcode` field and a `Restore` button under that backup; neither is on screen before that. The panel also shows the note `A backup opens with the passcode you had when it was made, or with your recovery code.` A failed backup also raises the banner `The backup did not work. Check the backup folder in Settings.` First run step 1 gets a link `Restore from a backup`, which replaces step 1 with a restore view: the backups in the default folder, `Choose another folder…`, and per backup `Restore…`, which reveals the `Passcode` field and `Restore` button in the same way. The Unlock screen, on `corrupt`, shows `Your data file is damaged. Choose a copy to restore.` with snapshots and backups listed newest first; `Restore…` there reuses the passcode just entered.

- [ ] **Step 1: Write the failing tests**

```ts
it('writes a complete backup folder', async () => {
  clock.set(new Date(2027, 0, 4, 15, 30, 0));
  const r = await backups.run('manual'); expect(r.ok).toBe(true);
  const dir = join(backupDir, 'TH-backup-2027-01-04T153000');
  expect(readdirSync(dir).sort()).toEqual(['attachments', 'manifest.json', 'vault.keys.json', 'vault.thdb']);
  expect(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))).toMatchObject({ appVersion: '0.1.0' });
});
it('is due once per local day', async () => {
  clock.set(new Date(2027, 0, 4, 8, 0)); expect(await backups.dueToday()).toBe(true);
  await backups.run('daily'); expect(await backups.dueToday()).toBe(false);
  clock.set(new Date(2027, 0, 5, 0, 1)); expect(await backups.dueToday()).toBe(true);
});
it('keeps 30 recent days and the newest of each of 12 months', async () => {
  // 28 backups at noon on the 1st and 15th of each month from 2027-01 through 2028-02, then one at noon each day 2028-03-01..10
  seedBackups(backupDir, [...semiMonthly('2027-01', '2028-02'), ...daily('2028-03-01', '2028-03-10')]);
  clock.set(new Date(2028, 2, 10, 12, 0)); await backups.prune();
  const kept = (await backups.list()).map((b) => b.id);
  expect(kept).toHaveLength(31);
  expect(kept.at(-1)).toBe('TH-backup-2027-04-15T120000');
  expect(kept).not.toContain('TH-backup-2027-04-01T120000');
});
it('reports an unusable backup folder without throwing', async () => {                 // Review Focus 2
  writeFileSync(join(tmp, 'blocker'), ''); getDir = () => join(tmp, 'blocker', 'Backups');
  const r = await backups.run('daily');
  expect(r.ok).toBe(false); expect(backups.status().lastError).toBeTruthy();
});
it('never reuses a folder when two backups fall in the same second', async () => {
  clock.set(new Date(2027, 0, 4, 15, 30, 0));
  await backups.run('daily'); await backups.run('manual');
  expect(readdirSync(backupDir).sort()).toEqual(['TH-backup-2027-01-04T153000', 'TH-backup-2027-01-04T153000-2']);
});
it('restore moves the current data aside first', async () => {
  await backups.run('manual'); writeFileSync(paths.vaultFile, 'changed since');
  const { movedAsideTo } = await backups.restore((await backups.list())[0].id);
  expect(readFileSync(join(movedAsideTo, 'vault.thdb'), 'utf8')).toBe('changed since');
  expect(readFileSync(paths.vaultFile, 'utf8')).not.toBe('changed since');
});

// backup-restore.spec.ts
test('a backup brings the data back after the data files are lost', async ({ launchApp, relaunch, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await addTask(ctx.page, 'Order yeast');
  await ctx.page.getByRole('link', { name: 'Settings' }).click(); await ctx.page.getByRole('button', { name: 'Back up now' }).click();
  await expect(ctx.page.getByRole('button', { name: 'Restore…' })).toHaveCount(2);   // the first-unlock backup, then this one with the task in it
  await ctx.app.close(); rmSync(`${userDataDir}/vault.thdb`); rmSync(`${userDataDir}/vault.keys.json`);
  const { page } = await relaunch();
  await page.getByRole('link', { name: 'Restore from a backup' }).click();
  await page.getByRole('button', { name: 'Restore…' }).first().click();
  await page.getByLabel('Passcode', { exact: true }).fill('correct horse'); await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});
test('a damaged data file offers a recent copy', async ({ launchApp, relaunch, userDataDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await addTask(ctx.page, 'Order yeast');
  await ctx.app.close(); writeFileSync(`${userDataDir}/vault.thdb`, 'garbage');
  const { page } = await relaunch();
  await page.getByLabel('Passcode').fill('correct horse'); await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('Your data file is damaged. Choose a copy to restore.')).toBeVisible();
  await page.getByRole('button', { name: 'Restore…' }).first().click();
  await expect(page.getByRole('checkbox', { name: 'Order yeast' })).toBeVisible();
});
test('an unusable backup folder shows a warning and the app keeps working', async ({ launchApp, documentsDir }) => {   // Review Focus 2
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse');
  await ctx.page.getByRole('link', { name: 'Settings' }).click();
  await expect(ctx.page.getByText(/Last backup: /)).toBeVisible();                 // the first-unlock backup has finished writing
  const backups = `${documentsDir}/Teacher's Helper/Backups`;
  rmSync(backups, { recursive: true }); writeFileSync(backups, 'not a folder');
  await ctx.page.getByRole('button', { name: 'Back up now' }).click();
  await expect(ctx.page.getByText('The backup did not work. Check the backup folder in Settings.')).toBeVisible();
  await ctx.page.getByRole('link', { name: 'Today' }).click(); await addTask(ctx.page, 'Still works');
});
```

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement `Backups`, the handlers, the panel, and the two recovery entry points.** Register the palette command `Back up now`.
- [ ] **Step 4: Run to see them pass.** Run: `npm test && xvfb-run -a npm run e2e -- --trace off`. Expected: all passed.
- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Backups, restore, and recovery from a damaged file"
```

---

### Task 13: Export everything

**Files:**
- Create: `src/main/vault/csv.ts`, `src/main/vault/export-all.ts`, `src/main/ipc/handlers/export.ts`
- Modify: `src/shared/ipc-contract.ts`, `src/main/index.ts` (registers the export handlers), `screens/Settings.tsx`
- Test: `src/main/vault/csv.test.ts`, `export-all.test.ts`, `e2e/export.spec.ts`

**Interfaces:**
- Consumes: `Db`, `SqlValue`, `Vault.verifyPasscode`, `Vault.read`, `dialog:pickFolder`, `registerPaletteCommand`, and the fixture helpers `completeFirstRun` and `addTask`.
- Produces:

```ts
function toCsv(columns: string[], rows: SqlValue[][]): string;     // RFC 4180, CRLF line ends, null as empty
function exportAll(db: Db, targetDir: string, now: Date, appVersion: string): Promise<{ path: string; fileCount: number }>;
// contract additions, all requiresUnlocked
'export:checkPasscode': [{ passcode: string }, { ok: boolean }];   // Vault.verifyPasscode; asked before the folder dialog
'export:all': [{ passcode: string; targetDir: string }, { ok: true; path: string; fileCount: number } | { ok: false; reason: 'wrong-passcode' | 'write-failed' }];
'export:reveal': [void, void];       // shows the most recent export folder in Finder; takes no path from the window
```

`exportAll` reads everything it needs from the database before its first `await`, so a lock cannot interrupt it. It writes `<targetDir>/Teacher's Helper export YYYY-MM-DD HHmm/` (local time) holding `tables/<table>.csv` for every user table (UTF-8 with a byte-order mark), `database.sqlite` (unencrypted), and `README.txt` naming the files. The Settings section reads `Export everything`, with the warning `This export is not encrypted. Anyone who can open the folder can read it.`, a field labelled exactly `Passcode` and a `Choose folder and export` button. On success it shows the path and a `Show in Finder` button.

- [ ] **Step 1: Write the failing tests**

```ts
it('quotes commas, quotes and line breaks', () => {
  expect(toCsv(['a', 'b'], [['x,y', 'he said "hi"'], ['line1\nline2', null]])).toBe('a,b\r\n"x,y","he said ""hi"""\r\n"line1\nline2",\r\n');
});
it('writes every table, a plain database and a readme', async () => {
  db.run("INSERT INTO task(id,title,created_at) VALUES('1','Order yeast','2027-01-04T08:00:00Z')");
  const { path, fileCount } = await exportAll(db, tmp, new Date(2027, 0, 4, 15, 5), '0.1.0');
  expect(basename(path)).toBe("Teacher's Helper export 2027-01-04 1505");
  expect(fileCount).toBe(3);
  expect(readFileSync(join(path, 'tables/task.csv'), 'utf8')).toBe('\ufeffid,title,due_date,done,created_at\r\n1,Order yeast,,0,2027-01-04T08:00:00Z\r\n');
  expect(readFileSync(join(path, 'database.sqlite')).subarray(0, 15).toString()).toBe('SQLite format 3');
});

// export.spec.ts
test('export asks for the passcode and writes readable files', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await addTask(ctx.page, 'Order yeast');
  await ctx.app.evaluate((_, d) => { (globalThis as any).__thTest.nextFolderPick = d; }, documentsDir);
  await ctx.page.getByRole('link', { name: 'Settings' }).click();
  await ctx.page.getByLabel('Passcode', { exact: true }).fill('wrong'); await ctx.page.getByRole('button', { name: 'Choose folder and export' }).click();
  await expect(ctx.page.getByText('That passcode is not right.')).toBeVisible();
  expect(readdirSync(documentsDir).filter((n) => n.includes('export'))).toEqual([]);
  await ctx.page.getByLabel('Passcode', { exact: true }).fill('correct horse'); await ctx.page.getByRole('button', { name: 'Choose folder and export' }).click();
  await expect(ctx.page.getByRole('button', { name: 'Show in Finder' })).toBeVisible();
  const folder = readdirSync(documentsDir).find((n) => n.startsWith("Teacher's Helper export"))!;
  expect(readFileSync(join(documentsDir, folder, 'tables/task.csv'), 'utf8')).toContain('Order yeast');
});
```

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement `toCsv`, `exportAll`, the handlers and the Settings section.** Register the palette command `Export everything`, which opens Settings at that section.
- [ ] **Step 4: Run to see them pass.** Expected: all passed.
- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Export everything to ordinary files"
```

---

### Task 14: Settings screen

**Files:**
- Modify: `src/renderer/src/screens/Settings.tsx`, `src/shared/ipc-contract.ts`, `src/main/ipc/handlers/vault.ts`
- Test: `e2e/settings.spec.ts`

**Interfaces:**
- Consumes: `settings:get`, `settings:update`, `dialog:pickFolder`, `Vault.changePasscode`, `BackupPanel`, the export section from Task 13, and the fixture helper `completeFirstRun`. The three folder rows are labelled `Teaching library`, `Backups` and `Claude hand-off`, as in first run.
- Produces: contract addition `'vault:changePasscode': [{ current: string; next: string }, { ok: boolean }]` (requires unlocked), and `'app:version': [void, string]` for `About`.

Sections in order: `Folders` (three rows with `Change…`; under Backups the note `Earlier backups stay in the old folder.`; a folder that cannot be used shows `That folder cannot be used.`), `Security` (`Lock after idle minutes`, a number field; fields `Current passcode`, `New passcode`, `Type it again`, button `Change passcode`, confirmation `Passcode changed.`, errors `That passcode is not right.` and `At least 6 characters.`), `Backups`, `Export everything`, `About` (version number).

- [ ] **Step 1: Write the failing tests**

```ts
test('idle minutes are kept between 5 and 60', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await ctx.page.getByRole('link', { name: 'Settings' }).click();
  const field = ctx.page.getByLabel('Lock after idle minutes');
  await field.fill('3'); await field.blur(); await expect(field).toHaveValue('5');
  await field.fill('61'); await field.blur(); await expect(field).toHaveValue('60');
});
test('changing the passcode takes effect at the next unlock', async ({ launchApp }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await ctx.page.getByRole('link', { name: 'Settings' }).click();
  await ctx.page.getByLabel('Current passcode').fill('correct horse'); await ctx.page.getByLabel('New passcode').fill('battery staple');
  await ctx.page.getByLabel('Type it again').fill('battery staple'); await ctx.page.getByRole('button', { name: 'Change passcode' }).click();
  await expect(ctx.page.getByText('Passcode changed.')).toBeVisible();
  await ctx.page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(ctx.page.getByRole('heading', { name: "Teacher's Helper is locked" })).toBeVisible();   // Settings, with its three passcode fields, is gone
  await ctx.page.getByLabel('Passcode', { exact: true }).fill('correct horse'); await ctx.page.getByRole('button', { name: 'Unlock' }).click();
  await expect(ctx.page.getByText('That passcode is not right.')).toBeVisible();
  await ctx.page.getByLabel('Passcode', { exact: true }).fill('battery staple'); await ctx.page.getByRole('button', { name: 'Unlock' }).click();
  await expect(ctx.page.getByRole('heading', { name: 'Today' })).toBeVisible();
});
test('a folder can be changed and is created if missing', async ({ launchApp, documentsDir }) => {
  const ctx = await launchApp(); await completeFirstRun(ctx, 'correct horse'); await ctx.page.getByRole('link', { name: 'Settings' }).click();
  await ctx.app.evaluate((_, d) => { (globalThis as any).__thTest.nextFolderPick = d + '/Elsewhere'; }, documentsDir);
  await ctx.page.getByRole('row', { name: /Teaching library/ }).getByRole('button', { name: 'Change…' }).click();
  await expect(ctx.page.getByText(`${documentsDir}/Elsewhere`)).toBeVisible();
  expect(existsSync(`${documentsDir}/Elsewhere`)).toBe(true);
});
```

- [ ] **Step 2: Run to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement the remaining sections and the handler.**
- [ ] **Step 4: Run the whole suite.** Run: `npm run lint && npm run typecheck && npm test && xvfb-run -a npm run e2e -- --trace off`. Expected: all passed.
- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Settings screen"
```

---

### Task 15: Mac checklist and version 0.1.0

**Files:**
- Create: `docs/mac-checklist-m0.md`
- Modify: `package.json` (version `0.1.0`)

- [ ] **Step 1: Write `docs/mac-checklist-m0.md`** with these items, each with a yes/no box and a line for notes:

1. Which Mac: chip and macOS version, from Apple menu, About This Mac. (The app needs macOS 13 or later.)
2. The DMG opened and the app dragged to Applications.
3. First open: the exact words of the warning; whether Open Anyway appeared in System Settings; whether the app then opened.
4. A prompt about the Documents folder appeared and was allowed.
5. A passcode was set, and Print on the recovery code opened the print dialog.
6. A task was added; after Quit (⌘Q) and reopening, the passcode was asked for and the task was still there.
7. The menu bar icon is visible; Open, Lock and Quit each work.
8. Closing the window with the red button leaves the icon in the menu bar, and Open brings the window back.
9. ⌘K opens the search box; ⌘L locks.
10. After closing the lid for a minute, the app is locked.
11. Switching the Mac between light and dark changes the app.
12. Settings, Back up now: a dated folder appears in Documents, Teacher's Helper, Backups.
13. Anything confusing, slow or wrong.

- [ ] **Step 2: Set the version to `0.1.0` and run the whole suite**

Run: `npm run lint && npm run typecheck && npm test && xvfb-run -a npm run e2e -- --trace off && npm run dist:dir && TH_APP_PATH=dist/linux-unpacked/teachers-helper xvfb-run -a npm run e2e:packaged -- --trace off`
Expected: all passed.

- [ ] **Step 3: Commit and check the Mac build**

```bash
git add -A && git commit -m "Version 0.1.0 with Mac checklist"
git push origin m0-installable-shell && git push origin HEAD:refs/heads/mac-test/m0
scripts/wait-for-ci.sh mac-test/m0
```

Expected: `test: success`, `mac: success`, `artifact: dmg`, exit code 0.

Publishing `v0.1.0` is not part of this task. The project owner does it after the final whole-branch review: see "Finishing a milestone" in `docs/handoff.md`.
