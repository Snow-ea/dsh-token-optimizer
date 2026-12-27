# DSH 0.4.0-rc.1 compatibility audit

## Scope and evidence

This note audits `dsh-token-optimizer` `0.2.8` against the installed `@deepseek-ai/dsh@0.4.0-rc.1` runtime and records the adaptation shipped as `0.2.9`. Evidence:

- A full source-tree hash diff from `dsh-v0.3.0-rc.5` to `dsh-v0.4.0-rc.1`: 26,562 non-directory entries, 6,956 changed (1,099 added, 559 deleted, 5,298 modified; 485 are `package.json` files); `.compat-audit/diff040rc1/source-changed.txt`. Symlinks were compared by target.
- A file-level npm tarball diff of all 20 `@deepseek-ai` dev-closure packages: 737 files changed, including 74 `.d.ts` files and 77 runtime JS files.
- Installed `app.asar` versions: `@deepseek-ai/dsh@0.4.0-rc.1`, `@deepseek-ai/cordis@4.3.0`, `@deepseek-ai/schemastery@3.21.0`, `zod@4.6.6`.
- The `dsh-v0.4.0-rc.1` release notes (published 2026-12-26T16:14:27Z) summarize the changes since `0.3.0-rc.5`. The generated upgrade guides for `0.4.0-alpha.1` through `alpha.3` plus the `v0.3.0-rc.4` guide batch cover the migration requirements.
- A real gate run with the 0.2.9 tarball in an isolated compat profile: `--profile compat --dump-config` exits 0 with 447 lines, zero `skipping`/`incompatible` lines, and the optimizer row at `thresholdRatio: 0.625` without the retired `retainRatio` key.
- A real headless rc.1 session: a 38,499-character read result became a 1,325-character `mode=large` spill (`saved=37174`); five `retrieve_spill` windows reconstructed the exact 38,499-character original, whose SHA-256 equals the spill id. The `tokenOptimizer` projection folded `originalChars 38499 / retainedChars 1325 / savedChars 37174 / savedTokens 9293 / compressedResults 1 / spilledResults 1`.
- The dev closure moved to `0.4.0-rc.1`; `tsc` for source and tests, the client bundle, and 41/41 tests pass.

## Executive conclusion

**Adaptation is required.** The compaction policy vocabulary changed in a way that breaks the plugin's schema drift assertions and its engine config forwarder. No other plugin-consumed contract requires a source change; the remaining large upstream API refactors are outside the plugin's surfaces.

### What changed that matters

| Surface | Finding |
| --- | --- |
| `dsh-compaction-basic` policy keys | Nine new `CompactionPolicyConfig` fields: `retainTail`, `quoteRatio`, `quoteTokens`, `quoteBeforeSummary`, `includeFailedToolCalls`, `minSummaryTokens`, `maxSummaryOmissions`, `summaryToolResultLimits`, `maxPressureFailures`. `compactionRetries` was removed; an unknown key now fails plugin load. |
| Compaction defaults | `thresholdRatio` default is now 0.9, `headroomTokens` 32768, and the pressure formula no longer deducts the request output cap. The default recent-context form is now a quoted-dialogue checkpoint; `retainTail: true` is needed for an original-message tail. |
| Compaction summary limits | Summary output caps now follow `minSummaryTokens` and the summary model's context window; the new fields are optional, so omitted policy fields take the upstream defaults. |
| Cordis 4.3.0 | Event options must be objects (the plugin passes no third argument), and the service-key separator changed (the plugin uses no dotted service keys). No plugin change was needed. |
| Agent/tool/session refactors | The `agents.create`/`AgentFactory.start`, `agent/request-finish`, tool-registry selector, PTC `scoped-repl`, message-source and other API migrations touch no API this plugin imports or listens to. |
| Client contracts | The conversation/renderer/session/slots declarations changed heavily, but the plugin's slot name, projection types, and component contract still compile and the dashboard still loads. |

### The adaptation (0.2.9)

- `src/index.ts` mirrors all 17 current policy fields in the loader schema, removing `compactionRetries` and adding the nine new fields; the existing two compile-time `NoFieldDrift` assertions now pass again.
- `compactionConfigOf` forwards every new field through to `BasicCompactionEngine`; the all-fields test now covers the new object-valued `summaryToolResultLimits` and the normalized `modelPolicies` defaults.
- The shipped compaction config drops its `retainRatio: 0.16` value. Under rc.1 that key has no effect without `retainTail: true`; the plugin follows the new default quoted-recent-dialogue checkpoint instead of silently keeping an obsolete setting. Users who want the old raw tail can set `retainTail: true` and size it with `retainRatio` or `retainTokens`.
- The peer window widens from `>=0.1.5-rc.1 <0.3.0` to `>=0.1.5-rc.1 <0.4.0`, admitting `0.4.0-rc.1` while still refusing the final `0.4.0` until it is audited. The dev pins move to `dsh 0.4.0-rc.1`, `cordis 4.3.0`, `schemastery 3.21.0`; `zod` stays at 4.6.6.
- Version `0.2.9`; rebuilt `lib/` and the wrapped `lib/client.js` stay in the release commit.

## Checklist

- [x] Full `0.3.0-rc.5` -> `0.4.0-rc.1` source-tree diff and 20-package npm tarball diff.
- [x] Release-notes and upgrade-guide review.
- [x] Compaction schema mirror, config forwarder, and tests updated; `tsc` source and tests pass.
- [x] Client bundle rebuilt; 41/41 tests pass.
- [x] Real isolated `--dump-config` gate and real headless compress -> archive -> retrieve -> projection run.
- [ ] Full `0.4.0` re-audit and peer-window widening (pending the final release).
