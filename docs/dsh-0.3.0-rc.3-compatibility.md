# DSH 0.3.0-rc.3 compatibility audit

## Scope and evidence

This note audits `dsh-token-optimizer` `0.2.7` against the installed `@deepseek-ai/dsh@0.3.0-rc.3` runtime and records the adaptation shipped as `0.2.8`. Evidence:

- A full source-tree diff from the `dsh-v0.3.0-rc.2` tag to `dsh-v0.3.0-rc.3` (26,007 files, 713 changed; `.compat-audit/diff030rc3/`), plus a file-level npm tarball diff of the 20 `@deepseek-ai` dev-closure packages, `cordis` and `schemastery`.
- The installed `app.asar` versions: `cordis 4.2.1`, `schemastery 3.20.1`, `zod 4.6.6` (the first two moved by a patch release; their source and declarations are byte-identical to 4.2.0 / 3.20.0).
- The four installed `v0.3.0-rc.2` upgrade guides (`chat-tools`, `computer-use-skill`, `cua-default-enabled`, `cua-native-cleanup`). Only `chat-tools` reaches a surface this plugin uses.
- The `dsh-v0.3.0-rc.3` release notes (2026-12-16): Computer Use on by default, CUA preview and input-cleanup fixes, and a fix that stops Chat mode from offering unrelated plugin tools.
- A real gate run: the web profile with `dsh-token-optimizer@0.2.7` installed, `--profile web --dump-config` exits 0 with 1,507 lines, `skipping`/`incompatible` count 0, and the optimizer row intact (`compaction: true`, `governance: true`, `thresholdRatio: 0.625`, `retainRatio: 0.16`).
- An isolated `DSH_HOME` compat profile with the 0.2.8 tarball: `--profile compat --dump-config` exits 0 with 439 lines and no skip. A real headless session on the rc.3 runtime compressed a 38,499-character read result to 1,325 characters (`mode=large`, spill id `sha256:94529a88…`), the archive artifact's SHA-256 equals the spill id, five `retrieve_spill` calls returned it in windows, the final answer was correct, and the `tokenOptimizer` projection folded `originalChars 38499 / retainedChars 1325 / savedChars 37174 / savedTokens 9293 / compressedResults 1 / spilledResults 1`.
- The dev closure moved to `0.3.0-rc.3`; `tsc` for source and tests, the esbuild client bundle, and 41/41 tests pass.

## Executive conclusion

**Adaptation is required: one scoped regression appears in the new Chat preset.**

In 0.3.0-rc.3 the built-in `chat` preset (Web and `sdk-preset`) adds a `tool-registry-native` row with the new `config.allow: [web_search, web_fetch]` option. That option wraps the native root's `get`/`getAll`, so it also hides the root-registered `retrieve_spill` tool from the Chat agent.

`dsh-token-optimizer`'s `tools/post-execute` listener is registered at the root and is not preset-scoped: it still saw Chat's `web_search`/`web_fetch` results, compressed them, and returned a SPILL_ID notice telling the model to call `retrieve_spill`. In Chat that call now fails with `UNKNOWN_TOOL`, leaving the trimmed content unrecoverable. Reproduced with the rc.3 `tool-registry-native` allow wrapper: `tool names: allowed_fixture`, `retrieve visible? false`, a 327-character compressed result carrying a SPILL_ID, and `Error: unknown tool "retrieve_spill"; tools you can call directly: allowed_fixture`.

### What changed in 0.3.0-rc.3 that matters

| Surface | rc.2 | rc.3 | Plugin impact |
| --- | --- | --- | --- |
| `dsh-tools`, `dsh-compaction*`, `dsh-session*`, `dsh-token-meter`, `dsh-spill`, all `dsh-client-ui-*` packages | — | source byte-identical | none |
| `cordis` / `schemastery` | 4.2.0 / 3.20.0 | 4.2.1 / 3.20.1 | patch release; only `package.json` differs |
| `dsh-tool-registry-native` | no options | new optional `allow: string[]` config | Chat passes the allow list; hides `retrieve_spill` |
| chat preset (web-app and sdk-preset) | no native-registry row | native root with the allow list; optional working-directory context | triggers the regression |
| computer-use / app-cast, ui-approval, ui-user-questions, working-directory-context | — | CUA on by default, first-use notice, question deadlines | reviewed; none is imported or used by this plugin |

Every other changed package is documentation, tests, generated catalogs, or a CUA / interaction / UI feature that this plugin does not import. No declaration this plugin consumes changed.

### The fix (0.2.8)

- New `retrievalReachable(ctx, exec.agent)` guard in `src/index.ts`. Before a spill notice is created (and before archive save or governance), the post-execute hook asks `ctx.tools.getAll(exec.agent)` whether the agent can still reach the content: `retrieve_spill` directly, or the PTC `run_code` entry.
  - A restricted native root (Chat) offers neither: the result passes through byte-for-byte uncompressed, with no archive record and no dangling spill notice.
  - Standard native roots still offer `retrieve_spill`: behavior is unchanged.
  - A PTC root exposes only `run_code` through `getAll()` while every registration remains callable as a program binding: compression still runs (controlled by a PTC-shaped-root test).
  - If `getAll` throws, the guard declines compression instead of turning a successful tool result into an error.
- Two new tests in `test/tool-runtime.test.ts`: a chat-restricted native root skips compression; a PTC-shaped root still compresses. `test/runtime.ts` gains the `nativeAllow` / `withNativeRegistry` options used to mount these roots.
- The dev closure moves to `0.3.0-rc.3`; the exact `schemastery` pin moves `3.20.0` -> `3.20.1` and the `cordis` dev pin `4.2.0` -> `4.2.1`.
- Peer window unchanged: `>=0.1.5-rc.1 <0.3.0` still admits `0.3.0-rc.3` and still refuses the final `0.3.0`.
- No change to default thresholds, compaction, or the unrestricted result path.

## Verification

- `pnpm run check`: source tsc + client esbuild + 41/41 tests pass on the rc.3 dev closure.
- Before the guard: the chat allow-list simulation compressed the fixture and retrieval failed as `UNKNOWN_TOOL`; after it: the same fixture returned its full 711 characters with no `SPILL_ID` and no archive mirror.
- `verify:build-committed` passes (the committed `lib/client.js` still equals the build output).
- Real rc.3 headless e2e (isolated profile, 0.2.8 tarball): 38,499-character read result -> 1,325-character `mode=large` spill, archive SHA-256 == spill id, `retrieve_spill` in five windows, correct `TAIL-LINE-030 e2e sentinel` answer, projection as recorded above; the model retrieved all windows without errors.

## Checklist

- [x] Full rc.2 -> rc.3 source and declaration diff.
- [x] Installed upgrade-guide review (all four `v0.3.0-rc.2` guides).
- [x] Release-notes review (`dsh-v0.3.0-rc.3`).
- [x] Chat allow-list regression reproduced and fixed.
- [x] New chat-restricted-root and PTC-root tests; 41/41 tests pass.
- [x] Dev closure moved to `0.3.0-rc.3`; `cordis 4.2.1`, `schemastery 3.20.1` pins.
- [x] Real `--profile web --dump-config` gate on `0.3.0-rc.3` (exit 0, 1,507 lines, zero skip).
- [x] Isolated 0.2.8 profile gate and real rc.3 headless compress -> archive -> retrieve -> projection e2e.
- [ ] Live Chat-preset end-to-end on the Web UI (the native-allow wrapper is covered by the unit harness).
- [ ] Full `0.3.0` re-audit and peer-window widening (pending the final release).
