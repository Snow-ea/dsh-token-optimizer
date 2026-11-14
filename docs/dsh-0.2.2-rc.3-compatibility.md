# DSH 0.2.2-rc.3 compatibility audit

## Scope and evidence

This note audits `dsh-token-optimizer` `0.2.6` against `@deepseek-ai/dsh@0.2.2-rc.3` and records the
adaptation shipped as `0.2.6`. It uses first-party artifacts only:

- The published `0.2.2-rc.3` npm artifacts for every package this plugin compiles against, installed into
  the plugin's own `node_modules` (dev dependencies re-pinned from `0.2.1-rc.5` to `0.2.2-rc.3`;
  `cordis` `4.0.5` → `4.1.0`; `zod` pinned to the runtime's exact `4.6.6`).
- A byte-level declaration diff between the `0.2.1-rc.5` closure and the `0.2.2-rc.3` closure over the
  16 plugin-facing packages plus `cordis` and `schemastery` (`.compat-audit/diff022rc3/`).
- A gate study driven by the launcher's own `evaluatePluginCompatibility` from
  `@deepseek-ai/dsh-app-boot@0.2.2-rc.3`, plus a real `--dump-config` of an isolated profile.
- A real headless end-to-end run on a fresh `0.2.2-rc.3` install: compress → archive → retrieve, the
  projection fold, and a cross-lineage negative control.
- The repository build and test gate: `tsc`, the esbuild client bundle, and `node --test` — 39 tests.

## Executive conclusion

**`0.2.2` is the first DSH release since `0.1.7-rc.2` that changes a contract this plugin actually
uses.** Three adaptations are mandatory, one is a type-only contract move, and one is a build pin:

1. **PTC dispatch-log contract moved.** `tools/ptc-dispatch-log` and `PtcDispatchLog` left
   `dsh-tools` for the new `@deepseek-ai/dsh-tool-executor-ptc` plugin, which now owns the event
   augmentation. The runtime waterfall is unchanged; the plugin adds a type-only import of the executor
   and keeps its listener. No runtime dependency or peer is added.
2. **Projection registration is asynchronous.** `ctx.sessionProjections.register()` now returns
   `Promise<ProjectionHandle<S>>` and its contract requires awaiting it before consumers observe the key.
   The plugin awaits registration.
3. **Tool execution is pluggable and batched.** `tools.execute` now takes a `ToolBatchInput`
   (`calls`, `signal`, `agent`, `toolSet`, `log`) and a native/PTC executor plugin must be mounted.
   The plugin's runtime surface is unchanged (it only registers `retrieve_spill` and listens to
   `tools/post-execute`), but the test harness now mounts
   `@deepseek-ai/dsh-tool-executor-native` and sends one-call batches.
4. **Zod identity must be single.** `0.2.2-rc.3` packages pin `zod` `4.6.6`; a second copy (npm
   resolved the plugin's `^4.4.3` to `4.6.7`) makes the projection's `ZodType` structurally foreign and
   tsc rejects `stateSchema`. The plugin pins `zod` to `4.6.6`.
5. **`cordis` 4.1.0 is a compile-only move for this plugin.** Its declarations add internal fiber and
   event machinery; the public `Context` surface used here (`get`, `on`, `plugin`, `provide`,
   `logger`) is unchanged. Two cosmetic differences: logger level constants are renumbered, and
   `once` accepts `string | symbol`.

The peer window stays `>=0.1.5-rc.1 <0.3.0`. The gate implementation's compatibility function is
byte-identical to `0.2.1-rc.5`; the real gate loads `0.2.6` on `0.2.2-rc.3` and refuses `0.3.0`, and
the isolated profile composes the optimizer row with zero skip diagnostics.

## 1. Declaration diff

```
pkg                          verdict   removed  added
cordis                       CHANGED        52     77
dsh-agent                    CHANGED        91    148
dsh-client-ui-conversation   CHANGED       144   2954
dsh-client-ui-renderer       IDENTICAL       0      0
dsh-client-ui-session        CHANGED         1     12
dsh-client-ui-slots          CHANGED        20     66
dsh-compaction               IDENTICAL       0      0
dsh-compaction-basic         CHANGED         3     10
dsh-home-paths               IDENTICAL       0      0
dsh-llm                      CHANGED        18    139
dsh-scope                    IDENTICAL       0      0
dsh-session                  CHANGED        19     63
dsh-session-projection       CHANGED        47    186
dsh-spill                    IDENTICAL       0      0
dsh-system-prompt            CHANGED        13     19
dsh-token-meter              CHANGED        42     87
dsh-tools                    CHANGED       567    339
schemastery                  IDENTICAL       0      0
```

Line counts overstate the changes because `0.2.2` re-partitioned several packages' declaration files
(`dsh-tools` gained `contracts`/`events`/`pipeline`/`executor` and dropped `types`/`ptc`/`testing`)
and rewrote doc comments. The plugin-facing reading is below.

### 1.1 What the plugin actually consumes

| Consumed surface | 0.2.2-rc.3 result |
| --- | --- |
| `defineTool`, `ToolDefinition`, `ToolRunContext`, `ToolExecution`, `PostToolDecision` | unchanged |
| `tools/post-execute` payload and waterfall | unchanged |
| `tools/pre-execute`, `tools/execute`, `tools/result` | unchanged event names; batch executor is a service-layer change |
| `ctx.tools.register` / `defineTool.output.render` / `exec.agent` / `exec.signal` | unchanged |
| `ContentBlock`, `ToolCallId` | unchanged |
| `SessionEvent` `tool/result` and `compaction/summary` | unchanged shape used by the projection |
| `ProjectionDefinition` | widened from `K extends keyof SessionProjectionStateMap` to `K extends string`; `wire` gains optional `summary`; plugin definition still satisfies it |
| `SessionProjectionService.register` | **now `Promise<ProjectionHandle<S>>`; must be awaited** |
| `tokenUsage` / `contextPressure` projection fields | unchanged |
| `conversation.composer.dock` slot | word-for-word identical |
| `PropsRuntime`, `SpillRef`, `SaveTextSpill`, `dshHomePath` | unchanged |
| `BasicCompactionEngine` | subclass surface unchanged; `0.2.2` adds model-switch pressure and a `compaction` request purpose |
| `tools/ptc-dispatch-log` | **moved to `@deepseek-ai/dsh-tool-executor-ptc`**; identical payload and semantics |
| `cordis` `Context` | unchanged public methods; internal fiber declarations grew |

### 1.2 The PTC contract move

`dsh-tools` 0.2.2 no longer declares `PtcDispatchLog` or the `tools/ptc-dispatch-log` waterfall.
The new `@deepseek-ai/dsh-tool-executor-ptc` package declares them itself (its
`lib/types/runtime-types.d.ts` augments `@deepseek-ai/cordis`) and its bridge still runs the waterfall
over each settled sub-dispatch before appending the durable `tool/ptc-dispatch` event. The contract text
is explicit that only the logged copy changes: the program already received the structured value and the
model sees neither.

The plugin therefore adds:

```ts
import type {} from '@deepseek-ai/dsh-tool-executor-ptc'
```

This is erased at runtime, so it adds no dependency to the published bundle and cannot affect the peer
gate. The listener code is unchanged. Nested PTC executions now also traverse `tools/post-execute`, but
the plugin deliberately keeps its `exec.parent !== undefined` guard, so a nested result is compressed
exactly once and only in the dispatch-log copy.

### 1.3 Asynchronous projection registration

`0.2.2` documents registration as awaitable and warns that consumers must await before publishing.
The plugin now writes:

```ts
await ctx.sessionProjections.register(tokenOptimizerProjectionDefinition)
```

The old callable return value is deprecated. The e2e projection cache confirms the awaited unit is live:
`tokenOptimizer` folds in the same cache record as `tokenUsage`, `contextPressure`, `turnBoundary`, and
the other stock rows.

### 1.4 Zod 4.6.6

`@deepseek-ai/dsh-session-projection` depends on `zod` `4.6.6` exactly, while the plugin declared
`^4.4.3`. With a flat npm tree the plugin received `4.6.7` and tsc reported
`ZodObject<...> is not assignable to ZodType<...>` because the two physical zod packages have distinct
private type identities. Pinning `zod` to `4.6.6` collapses the tree to one copy and the error disappears.
This is a type-identity constraint, not a runtime validation change.

## 2. Gate: the algorithm is unchanged, the runtime is accepted

The launcher's `evaluatePluginCompatibility` body and `pluginCompatibilityWarning` are byte-identical
between `0.2.1-rc.5` and `0.2.2-rc.3`; `0.2.2` only adds a validated `runtimeVersionOf` entry check and
extra platform/startup diagnostics around it.

Matrix from the real `0.2.2-rc.3` function against the shipped `0.2.6` manifest (14 gate-checked
`@deepseek-ai/dsh*` peers, all `>=0.1.5-rc.1 <0.3.0`, deliberately no `engines.dsh`):

| runtime | shipped range |
| --- | --- |
| `0.1.5-rc.1` … `0.2.1-rc.5` | LOAD |
| `0.2.2-rc.1` | LOAD |
| `0.2.2-rc.2` | LOAD |
| `0.2.2-rc.3` | LOAD |
| `0.3.0` | SKIP |

The isolated profile composed with the real launcher: exit 0, 458-line tree, no
`skipping profile bundle`, no `incompatible` line, optimizer row at line 413 with
`compaction: true`, `thresholdRatio: 0.625`, `retainRatio: 0.16`, `archiveRoot`, dashboard projection,
and `retrieve_spill`.

## 3. Build and tests

- `tsc -p tsconfig.json` (declarations + emit): clean, default Node heap.
- esbuild client bundle: 6,133-byte wrapper, same options as `scripts/build-client.mjs`.
- `tsc -p tsconfig.test.json` + `node --test --test-isolation=none`: **39/39 pass**.
- Test adaptation only: one-call batch adapter, native executor mount, new `agent/pre-step` payload
  (`modelSelection`), awaited projection registration, and the `stateOf` cast.

## 4. Real headless e2e on 0.2.2-rc.3

Runtime: `@deepseek-ai/dsh@0.2.2-rc.3`, `dsh-app-boot@0.2.2-rc.3`, isolated `DSH_HOME` with an
isolated `compat` profile (bundles `dsh-base`, `dsh-headless`, `dsh-token-optimizer@0.2.6`), real model
route `deepseek-account` / `deepseek-flash`. The stock `compaction-basic` / `tool-result-pruner` rows
are stood down by an overlay and the account route is re-enabled with `desktopPlatform: win32`.

| Step | Result |
| --- | --- |
| `read` a 36,454-byte / 402-line file | tool result rendered as 38,499 chars |
| optimizer replacement | 1,325 chars, `mode=large`, `SPILL_ID sha256:37113e22…0ec821` |
| durable artifact | 38,499 bytes; SHA-256 = `37113e22…0ec821`, byte-for-byte equal to the spill id |
| `retrieve_spill` on the same lineage | `Retrieved chars 0-120 of 38499`, correct first content line |
| cross-lineage retrieve | `SPILL_ID is unavailable for this session lineage` |
| `tokenOptimizer` projection | `originalChars 38499, retainedChars 1325, savedChars 37174, savedTokens 9293, compressedResults 1, spilledResults 1` |
| stock projections | `tokenUsage` and `contextPressure` folded in the same cache record |

### 4.1 PTC e2e limitation (host, not plugin)

The PTC executor is present in the `0.2.2-rc.3` base closure and composes as a row
(`tool-executor-ptc`, disabled by default). A PTC session was attempted with the native executor
disabled; every `run_code` invocation failed before executing user code with
`worker-exit: spawn EPERM`. This is the known host-level Windows spawn failure, not a plugin or
contract defect. The PTC seam is covered by the unit test that drives the
`tools/ptc-dispatch-log` waterfall directly (compression, archive save, mirror), and by the executor
package's own bridge source. The native path is covered end to end above.

## 5. Release checklist

- [x] Re-pin dev closure to `0.2.2-rc.3` (16 packages, `cordis` 4.1.0, `zod` 4.6.6).
- [x] Declaration diff and plugin-surface review.
- [x] Type-only PTC contract import; no new peer.
- [x] Await projection registration.
- [x] Test harness adapted to batch execution and native executor.
- [x] `tsc` + client bundle + 39/39 tests.
- [x] Gate matrix and isolated `--dump-config`.
- [x] Headless e2e: compress, archive, retrieve, projection, cross-lineage refusal.
- [x] GitHub: `main` at `fe85b84` and annotated tag `v0.2.6` (pushed manually; remote refs verified through the GitHub API).
- [x] npm published `dsh-token-optimizer@0.2.6`: `dist-tags.latest`, `gitHead fe85b84`, 49 files / 75,690 B,
      sha512 `5O6nKBOZa8hcfM5Cur2+X9sCQyCw/iSBxmeiSz+08OrmyrbDFP0CMMaONKCa0MRBeBhBbINglr0wQ+rHNM1jrA==`.
- [x] Web profile installed `0.2.6`: `--dump-config` exit 0, 1,365-line tree, zero skip/incompatible lines,
      optimizer row present with `governance: true`.
- [x] Desktop profile dependency upgraded to `0.2.6`; it stays out of `dsh.profile.bundles`.
- [ ] PTC e2e on a host where spawn works (blocked locally by `spawn EPERM`).
