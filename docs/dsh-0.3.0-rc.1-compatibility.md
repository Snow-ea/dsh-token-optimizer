# DSH 0.3.0-rc.1 compatibility audit

## Scope and evidence

This note audits `dsh-token-optimizer` `0.2.6` against `@deepseek-ai/dsh@0.3.0-rc.1` and records the
adaptation shipped as `0.2.7`. Evidence:

- The installed `0.3.0-rc.1` package versions (16 plugin-facing packages, `cordis` `4.2.0`,
  `schemastery` `3.20.0`, `zod` `4.6.6`) and a declaration diff against the audited `0.2.2-rc.3`
  closure (`.compat-audit/diff030rc1/`).
- The installed upgrade guides from `0.2.2-rc.3` through `0.3.0-rc.1`: `v0.2.2-rc.3`, `v0.2.2-rc.4`,
  `v0.2.2-rc.5`, `v0.2.3-alpha.1` … `v0.2.3-alpha.4`, and `v0.3.0-alpha.1`.
- A gate check through the real launcher (`--profile web --dump-config`) and an isolated composed
  profile running `0.2.7`.
- `tsc` for source and tests, the esbuild client bundle, and `node --test` — 39/39.
- A real headless session on `0.3.0-rc.1`: compress → archive → retrieve → projection.

## Executive conclusion

**Adaptation is required.** The plugin's runtime algorithm does not change, but three host surfaces
moved and one build pin is mandatory:

1. **Executor plugins were renamed to tool registries.** The PTC dispatch-log contract
   (`tools/ptc-dispatch-log`, `PtcDispatchLog`) moved from
   `@deepseek-ai/dsh-tool-executor-ptc` to `@deepseek-ai/dsh-tool-registry-ptc`; the native executor
   became `@deepseek-ai/dsh-tool-registry-native`. The plugin updates its type-only import; the
   runtime waterfall and its `exec.parent` guard are unchanged.
2. **`schemastery` must be single-identity.** The host ships `3.20.0`; the plugin's open range could
   resolve a second copy, which makes the compaction engine's exported `Config` unnameable
   (`TS2742`). The dependency is pinned to `3.20.0`.
3. **The test harness follows 0.3.0's service model.** Provisions are scoped to the fiber that made
   them; projection state cells live on `ctx.sessionData`; the compaction engine registers its
   answered-route projection during `[Service.init]`; and `Session` is now constructed from
   `SessionData` rather than `Session.create`. Tests mount `sessionData` → projections →
   `systemPrompt` → tools/executor on the root context and construct detached sessions through the
   real service.
4. **`cordis` 4.2.0** keeps the public `Context` surface used here (get/on/plugin/provide/logger).
   `useTheme` is a new required standard prop on Slot components, delivered by the host to the
   dashboard component; the plugin had no private theme source, so the client code is unchanged.

No upgrade-guide item touches `ctx.emit`, `sessionQuery.inspectSession`,
`sessionProjections.getProjectionsFromCache`, the working-directory tool, Office tools, or the removed
Rewind bundle, so those guides were reviewed and skipped.

## 1. Declaration diff (0.2.2-rc.3 → 0.3.0-rc.1)

```
pkg                          verdict   removed  added
cordis                       CHANGED        41    107
dsh-agent                    CHANGED        22     93
dsh-client-ui-conversation   CHANGED       120    708
dsh-client-ui-renderer       CHANGED         7    150
dsh-client-ui-session        CHANGED        28     17
dsh-client-ui-slots          CHANGED        15     22
dsh-compaction               CHANGED         6      6
dsh-compaction-basic         CHANGED         9     47
dsh-home-paths               CHANGED         1     36
dsh-llm                      CHANGED        66     89
dsh-scope                    IDENTICAL       0      0
dsh-session                  CHANGED       414    243
dsh-session-projection       CHANGED       151    111
dsh-spill                    IDENTICAL       0      0
dsh-system-prompt            CHANGED        36    154
dsh-token-meter              CHANGED         7      7
dsh-tools                    CHANGED       192    735
schemastery                  IDENTICAL       0      0
```

The line counts include declaration-file re-partitioning and doc-comment churn. The plugin-facing
reading:

| Surface | 0.3.0-rc.1 result |
| --- | --- |
| `defineTool`, `ToolDefinition`, `ToolRunContext`, `PostToolDecision` | unchanged |
| `tools/post-execute`, `tools/pre-execute`, `tools/execute`, `tools/result` | unchanged |
| `tools/ptc-dispatch-log` / `PtcDispatchLog` | moved to `dsh-tool-registry-ptc`; payload/semantics identical |
| `ctx.tools.register`, `exec.agent`, `exec.signal` | unchanged |
| `ProjectionDefinition`, `ctx.sessionProjections.register` | still awaited registration; state cells now on `sessionData` |
| `SessionEvent` `tool/result` / `compaction/summary` | fields used by the projection unchanged |
| `BasicCompactionEngine` config/subclass surface | unchanged; 0.3.0 adds model-switch pressure |
| `ContentBlock`, `SpillRef`, `SaveTextSpill`, `dshHomePath` | unchanged |
| `conversation.composer.dock`, `PropsRuntime` | slot unchanged; `useTheme` is a host-supplied standard prop |
| `cordis` public `Context` | unchanged; internal fiber/service scoping changed |

## 2. Package and dependency changes in 0.2.7

- `devDependencies`: all DSH packages `0.2.2-rc.3` → `0.3.0-rc.1`; `@deepseek-ai/cordis`
  `4.1.0` → `4.2.0`; executor dev deps renamed to `dsh-tool-registry-{native,ptc}`.
- `dependencies`: `@deepseek-ai/schemastery` `^3.18.5` → `3.20.0`; `zod` stays `4.6.6`.
- Peer windows are unchanged: `>=0.1.5-rc.1 <0.3.0`. `0.3.0-rc.1` is a prerelease of `0.3.0`
  and therefore still satisfies `<0.3.0`; the **final** `0.3.0` release will need a small re-audit
  before the window is widened.

## 3. Test-harness adaptation

| Old (0.2.2-rc.3) | New (0.3.0-rc.1) |
| --- | --- |
| services provided inside a child `base` plugin were visible to siblings | provisions are scoped to their fiber; tests provide on the root and mount `sessionData → projections → systemPrompt → tools/executor` |
| `ProjectionRegistry` needed no other service | requires `sessionData`; a test `SessionDataService` creates array-backed data |
| `Session.create(id)` + `append(type, data, opts)` | `sessionData.create(id)` → `Session.fromData(data, { mode: 'create' })` + tuple `append([[type, data, opts]])` |
| engine test agent `{}` | session mock with `requestHeader()` (0.3.0 prices model switches at pre-step) |
| native executor import `dsh-tool-executor-native` | `dsh-tool-registry-native` |

## 4. Gate and real composition

The launcher's compatibility implementation still accepts the shipped manifest on `0.3.0-rc.1`.
A live `dsh --profile web --dump-config` on the running `0.3.0-rc.1` desktop runtime composed the
installed optimizer row with no `skipping profile bundle` or `incompatible` line. The isolated
`compat` profile with `dsh-token-optimizer@0.2.7` also dumped cleanly: 428 lines, optimizer row with
`compaction: true`, `governance: true`, `thresholdRatio: 0.625`, `retainRatio: 0.16`, and the
archive root.

## 5. Real headless e2e on 0.3.0-rc.1

Runtime: installed `0.3.0-rc.1`, isolated `DSH_HOME` and `compat` profile (bundles `dsh-base`,
`dsh-headless`, `dsh-token-optimizer@0.2.7`), real `deepseek-account` / `deepseek-flash` route.

| Step | Result |
| --- | --- |
| `read` a 36,454-byte / 402-line file (no limit) | rendered tool result 38,499 chars |
| optimizer replacement | 1,325 chars, `mode=large`, `SPILL_ID sha256:e1f17538…b62647` |
| durable artifact | 38,499 bytes; SHA-256 `e1f17538…b62647`, equal to the spill id |
| `retrieve_spill` on the same lineage | `Retrieved chars 0-120 of 38499`, first content line correct |
| `tokenOptimizer` projection | `originalChars 38499, retainedChars 1325, savedChars 37174, savedTokens 9293, compressedResults 1, spilledResults 1` |

The PTC end-to-end path remains blocked on this host by the known `worker-exit: spawn EPERM` failure,
so its contract is covered by the unit test that drives the `tools/ptc-dispatch-log` waterfall
directly; the native path is covered end to end above.

## 6. Release checklist

- [x] Declaration diff and upgrade-guide review (v0.2.2-rc.3 … v0.3.0-alpha.1).
- [x] PTC/native registry rename and type-only import update.
- [x] `schemastery` 3.20.0 pin.
- [x] Test harness adapted to scoped provisions, `sessionData`, detached Sessions, engine request header.
- [x] `tsc` source + tests, client bundle, 39/39 tests.
- [x] Real gate and isolated `--dump-config`.
- [x] Headless e2e: compress, archive, retrieve, projection.
- [x] `npm publish` of `0.2.7` and registry payload verification.
- [x] GitHub `main` and annotated `v0.2.7` on `c214a7a`.
- [x] Web profile install and gate re-check on `0.3.0-rc.1`.
- [x] Stale `lib/client.js` in the release commit repaired on `main`.
- [ ] PTC e2e on a host where the PTC worker can spawn.
- [ ] Final `0.3.0` re-audit and peer-window widening.

## 7. Release verification

`0.2.7` was published from this working copy after the tag was cut, so the audit closes with the
registry, ref and install evidence rather than the local build alone.

| Surface | Evidence |
| --- | --- |
| npm | `dist-tags.latest = 0.2.7`, `gitHead c214a7a`, 50 files, 78,893-byte tarball, 266,557 bytes unpacked, `sha512-wksZP8ZBRGT2fiefTHuYuYomUvR7fGRoeqeo68T0um8bHIgdNTUUpm7GXIZYBxrQWITLy3mASy0QMUkwlddMZA==` |
| GitHub | `main = c214a7a`, annotated tag `v0.2.7` = `d2b1ff8` → `c214a7a` |
| Payload | the registry tarball extracts to the same 50 files, hashes included, as a `npm pack` of the repaired tree |
| Web profile | `dsh-token-optimizer@0.2.7` installed; `--profile web --dump-config` exits 0 with 1,459 lines, the optimizer row and configuration intact, and no `skipping profile bundle` line |
| Desktop profile | dependency and `node_modules` both `0.2.7`; the already-running app keeps `0.2.6` in memory until restart, and the two share identical runtime behaviour |

### Client bundle shipped stale in the release commit

`npm run build` writes `lib/client.js` twice: `tsc` emits the plain ESM module, then
`scripts/build-client.mjs` bundles it and wraps the result in `window.__ModuleLoader__.load`, the
form the host's client loader registers. The `0.2.7` release commit captured the `tsc` intermediate
(4,548 bytes, starting with `import * as React from 'react'`), so the tag and a clean-clone
`npm pack` carried a module the host cannot load. The registry tarball was unaffected because
`prepublishOnly` reran the build before packing and shipped the wrapped 6,134-byte bundle.

The gap is repaired on `main` by committing the build output: a clean tree now reproduces the
published payload byte for byte, and `npm run build` is idempotent against the committed file.
The `v0.2.7` tag is deliberately not moved — npm already carries the correct payload and its
`gitHead` still resolves to the tagged commit — so the only behaviour that changes is that
git-based installs and clean-clone packs now match what the registry serves.

`prepublishOnly` now runs `verify:build-committed` after the build and test gate. It compares the
committed `lib/client.js` with the freshly built one and refuses to publish when they differ,
naming the tsc-intermediate case explicitly; outside a git checkout the check reports that it was
skipped instead of failing.

