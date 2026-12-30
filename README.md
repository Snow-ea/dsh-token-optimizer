# dsh-token-optimizer

Deterministic, recoverable tool-result compression and cache-aware compaction for DeepSeek Harness `0.4.0-rc.2`.

[中文文档](README.zh.md)

## What it does

- Compresses large successful text tool results before they repeatedly enter the model context.
- Compresses PTC sub-dispatch log copies without changing the complete structured values received by `run_code` programs.
- Archives every lossy replacement and exposes `retrieve_spill` for exact, session-authorized recovery.
- Provides a root-level `BasicCompactionEngine` adapter with a 62.5% default threshold while preserving DSH's cache-aware replay, branded Session API, and routed image accounting.
- Adds a compact composer-dock readout for the plugin's own token savings, compression count, and spill count without duplicating DSH's native statistics.
- Provides the early-compaction switch and trigger threshold on the plugin's own **Settings** tab in DSH 0.4, persisted through DSH's settings form and applied live.
- Declares a localized title, description, and icon so Plugin Manager shows it as a first-class bundle.

## Install

Install the `0.3.0` bundle into a DSH `0.4.0-rc.2` Web profile:

```sh
dsh plugin --profile web add dsh-token-optimizer@0.3.0
```

Restart the existing `dsh web` process after installation. The bundle enables recoverable tool-result compression, spill retrieval, projection, the compact composer readout, the plugin Settings tab, and the 62.5% automatic compaction engine across all four shipped agent modes. No user preset copy is required.

The root engine observes each agent's pressure and overflow lifecycle. In Standard, PTC, and Creator modes it runs before the isolated stock engine, so the surface is reduced at 62.5% and the stock 90% fallback has no second reduction to perform. Minimal mode has no preset compaction group and uses the root engine directly. The optional [`preset-cordis.yml`](preset-cordis.yml) fragment remains for deployments that deliberately want to replace a preset's isolated provider itself; do not edit shipped presets. DSH `0.4.0-rc.2` ships the four presets as extra patch layers inside its Web bundle, so a user-copied preset from an older DSH should be revalidated against the current composition before reuse.

DSH `0.4.0-rc.2` ships its own spill subsystem (`dsh-spill-local` plus `dsh-spill-policy` at `maxInlineTokens: 12500`). The optimizer keeps its durable archive as the retrieval authority and mirrors each replacement into that backend when it is present, so the two coexist without compressing the same result twice.

Since DSH `0.1.7-rc.1` the host checks a plugin's `@deepseek-ai/dsh*` peer ranges at startup. **`0.2.0-rc.2` turned that check from fail-soft into fail-closed:** a bundle whose ranges do not match the runtime is refused outright rather than disabled in place. This plugin declares `>=0.1.5-rc.1 <0.4.0`, so one release covers `0.1.5-rc.3` through `0.4.0-rc.x` while explicitly refusing the unaudited final `0.4.0`. The previous `^0.1.5-rc.1` range could not reach `0.2.0` — a caret on a `0.x` version only authorises patch movement, which is why `0.2.2` is skipped on every `0.2.x` runtime. `0.2.1-rc.2` adds an optional `engines.dsh` range that would take precedence over the peers when present; this plugin deliberately keeps the peer form, so exactly one requirement surface stays authoritative. See [the 0.2.0-rc.2 peer-gate section](docs/dsh-0.2.0-rc.2-compatibility.md#1-the-peer-gate-and-why-022-stops-loading) and [the 0.2.1-rc.2 gate section](docs/dsh-0.2.1-rc.2-compatibility.md#1-the-peer-gate-in-021-rc2-enginesdsh-joins-peer-arithmetic-is-unchanged) for the measured matrices.

## Configuration

### Plugin Settings tab

In DSH 0.4.0-rc.2, open **Plugins → Token Optimizer → Settings**. The form edits two fields:

- **Early context compaction** (`compaction`, on by default): turning it off disables only this plugin's early compaction; tool-result compression, spill retrieval, and the dashboard remain active, and DSH's stock 90% fallback still applies.
- **Trigger threshold** (`thresholdRatio`, default `0.625`, valid range `(0, 1]`): the occupancy ratio at which this plugin compacts early.

**Save** writes through DSH's settings form into the profile's `cordis.patch.yml` and applies live, without reloading the plugin. Before writing, the page checks the new threshold against the effective `retainTail` retention ratio, including model policies that inherit the threshold, and blocks a threshold that is not above it so this class of config the engine would reject is not saved silently. The form confirms a successful write or reports a refused one. The profile config remains the single source of truth; the YAML examples below still work for manual overrides and for the remaining policy fields.

This plugin's early compaction is controlled by one boolean, `compaction`, which defaults to on:

```yaml
# Turn the plugin's 62.5% early compaction off
- id: dsh-token-optimizer
  config:
    compaction: false
```

With it off, no root `ctx.compaction` provider and no pressure/overflow listener is registered, while tool-result compression, `retrieve_spill`, the session projection, and the dashboard all stay active. Three things to know:

1. It disables this plugin's early compaction, not all compaction: the isolated stock engines shipped with Standard, PTC, and Creator still fall back at 90%, so you return to the DSH default you had before installing the plugin. Minimal has no compaction group and therefore no compaction at all once it is off.
2. A profile patch **replaces** a plugin's whole `config` instead of deep-merging it. Every field left unwritten falls back to the value the shipped bundle sets, so a switch-only override is safe and a regression test locks that equivalence; write the other fields out when you also want to change them.
3. With the switch off, non-Web profiles no longer need the compaction overlay described in the compatibility notes, because the root provider is never claimed. While the switch is on, that overlay is still required, and its absence fails loudly with `service "compaction" has been registered at <BasicCompactionEngine>` rather than degrading silently.

The threshold itself defaults to `0.625` and can be changed:

```yaml
- id: dsh-token-optimizer
  config:
    thresholdRatio: 0.5
```

DSH 0.4.0-rc.1 changed the default compaction form to a checkpoint that quotes the newest dialogue as text (`quoteRatio` / `quoteTokens`). `dsh-token-optimizer` follows that default and no longer ships the old `retainRatio: 0.16` value: without `retainTail`, `retainRatio` and `retainTokens` have no effect. To keep the newest messages as the original tail instead, use `retainTail: true` with a `retainRatio` below `thresholdRatio`, or with `retainTokens`. The new policy fields all pass through this plugin's schema; `compactionRetries` was removed upstream.

## Verify

```sh
pnpm install
pnpm run check
npm pack --dry-run
```

The 58-test suite covers deterministic compression, persistent recovery, session lineage authorization, compaction defaults, schema-mirrored policy fields, volatile settings and live engine reconciliation, settings-form validation (including retention-policy preflight), client slot registration, DSH projection behavior, and real tool-runtime integration.

## Compatibility

| dsh-token-optimizer | DeepSeek Harness | Status |
| --- | --- | --- |
| `0.1.9` | `0.1.1-rc.2` | Superseded |
| `0.2.0` | `0.1.2-rc.1` | Superseded |
| `0.2.1` | `0.1.5-rc.1` | Superseded |
| `0.2.2` | `0.1.5-rc.1` … `0.1.7-rc.2` | Superseded |
| `0.2.3` | `0.1.5-rc.1` … `0.2.x` | Superseded |
| `0.2.4` | `0.1.5-rc.1` … `0.2.x` | Superseded |
| `0.2.5` | `0.1.5-rc.1` … `0.2.x` | Superseded |
| `0.2.6` | `0.1.5-rc.1` … `0.2.x` | Superseded |
| `0.2.7` | `0.1.5-rc.1` … `0.3.0-rc.x` | Superseded |
| `0.2.8` | `0.1.5-rc.1` … `0.3.0-rc.x` | Superseded |
| `0.2.9` | `0.1.5-rc.1` … `0.4.0-rc.x` | Superseded |
| `0.3.0` | `0.1.5-rc.1` … `0.4.0-rc.x` | Current release |

`0.3.0` is a feature release on `0.4.0-rc.2`. The composer dock now shows only the three readings DSH does not already provide — **Token savings**, **Compression count**, and **Spill count** — and yields width to the native statistics instead of squeezing them into ellipses. Compaction settings move to the plugin's own **Settings** tab: `compaction` and `thresholdRatio` are volatile fields, saved through DSH's settings form, and reconciled into the child compaction engine without remounting the plugin. The page also reads `retainTail`/`retainRatio`/`retainTokens` and `modelPolicies` through hidden volatile fields so it can block a threshold conflicting with tail retention before saving. The rc.2 re-audit found no plugin-facing change: only `dsh-client-ui-conversation`'s client bundle and frame-clearance CSS differ from rc.1, with zero `.d.ts` changes. See [the 0.4.0-rc.2 compatibility audit](docs/dsh-0.4.0-rc.2-compatibility.md).

`0.2.9` adapts to `0.4.0-rc.1`. `dsh-compaction-basic` added `retainTail`, `quoteRatio`, `quoteTokens`, `quoteBeforeSummary`, `includeFailedToolCalls`, `minSummaryTokens`, `maxSummaryOmissions`, `summaryToolResultLimits`, and `maxPressureFailures` to its policy vocabulary, and removed `compactionRetries`. The plugin's schema and engine forwarder now carry every field through the same two compile-time drift assertions, and the peer window widens to `<0.4.0`. Its default compaction follows the new quoted-recent-dialogue checkpoint instead of shipping the now-inert `retainRatio: 0.16` value; set `retainTail: true` to keep the newest messages as an original tail. `cordis` moves to 4.3.0 and `schemastery` to 3.21.0. See [the 0.4.0-rc.1 compatibility audit](docs/dsh-0.4.0-rc.1-compatibility.md).

`0.2.8` adapts to `0.3.0-rc.3`. The built-in Chat preset now limits its native tool registry to `web_search`/`web_fetch` through the new `tool-registry-native` `allow` option, which also hides the root-registered `retrieve_spill`. The optimizer now skips tool-result compression when neither `retrieve_spill` nor the PTC `run_code` entry is visible in the calling agent's scope, so Chat keeps the full result instead of a spill notice whose retriever fails as `UNKNOWN_TOOL`; PTC program bindings still compress. `cordis` 4.2.1 and `schemastery` 3.20.1 are the new exact pins; no other plugin-facing declaration changed. See [the 0.3.0-rc.3 compatibility audit](docs/dsh-0.3.0-rc.3-compatibility.md).

`0.2.0` removed the retired `dsh-client-runtime` dependency, uses the split Conversation/Renderer/Session client graph, folds projections through the on-demand Session log API, and handles PTC durable dispatch logs. See [the 0.1.2-rc.1 compatibility research](docs/dsh-0.1.2-rc.1-compatibility.md).

`0.2.1` adapts to the `SpillSource` discriminated union that `dsh-spill` gained — tool producers must now declare `kind: 'tool'` — and raises every declared DSH range to `0.1.5-rc.1`. No other plugin surface changed between the two releases. See [the 0.1.5-rc.1 compatibility audit](docs/dsh-0.1.5-rc.1-compatibility.md).

`0.2.2` adapts to `0.1.7-rc.2`: it follows the removal of the `tool-result` wrapper block, adopts the awaited `agent/created` contract, mirrors the new upstream `headroomTokens` field behind two compile-time drift assertions, and declares plugin metadata for Plugin Manager. The `compaction` switch can also now turn the plugin's early compaction off. It keeps supporting `0.1.5-rc.3`, because the host's peer check accepts `^0.1.5-rc.1` for the whole `0.1.x` line. See [the 0.1.7-rc.2 compatibility audit](docs/dsh-0.1.7-rc.2-compatibility.md).

`0.2.4` adapts to `0.2.1-rc.2`. No plugin-facing declaration changed in a way this plugin can observe, and no source line changed: thirteen of the sixteen audited packages differ at the `.d.ts` level, but every difference is additive, internal, or a doc-comment rewrite, the three core contract packages (`dsh-compaction-basic`, `dsh-session-projection`, `dsh-spill`) are byte-identical, and `cordis` 4.0.5 / `schemastery` 3.18.5 emit identical declarations. The release re-pins the tested closure and certifies compress → archive → retrieve on a real `0.2.1-rc.2` headless session. See [the 0.2.1-rc.2 compatibility audit](docs/dsh-0.2.1-rc.2-compatibility.md).

`0.2.7` adapts to `0.3.0-rc.1`. The executor plugins were renamed to tool registries, so the PTC dispatch-log contract moved from `@deepseek-ai/dsh-tool-executor-ptc` to `@deepseek-ai/dsh-tool-registry-ptc`; the plugin updates its type-only import while the runtime waterfall and its nested-compression guard stay unchanged. `schemastery` is pinned to the runtime's exact `3.20.0` (a second copy makes the compaction engine's exported `Config` type unnameable, TS2742), and the test harness follows 0.3.0's scoped provisions, `sessionData`-backed projection cells, new detached `Session` construction, and the engine's request-header lookup. `cordis` moves to `4.2.0`; the public `Context` surface used here is unchanged. The `useTheme` standard prop reaches the dashboard from the host, so the client component needs no private theme source. The `<0.3.0` peer window still accepts `0.3.0-rc.1`; the final `0.3.0` release will be re-audited before it is admitted. Certified on a real `0.3.0-rc.1` headless session: a 38,499-character tool result compressed to a 1,325-character `mode=large` spill, the artifact SHA-256 matched the spill id, `retrieve_spill` recovered it on the same lineage, and the `tokenOptimizer` projection folded the saving. See [the 0.3.0-rc.1 compatibility audit](docs/dsh-0.3.0-rc.1-compatibility.md).

`0.2.6` adapts to `0.2.2-rc.3`. This is the first release since `0.1.7-rc.2` that changes contracts the plugin actually uses: `tools/ptc-dispatch-log` moved from `dsh-tools` to the new `@deepseek-ai/dsh-tool-executor-ptc` plugin (type-only import; runtime listener unchanged), `ctx.sessionProjections.register` became asynchronous and must be awaited, tool execution became a pluggable batch executor (test harness adapted; runtime surface unchanged), and `zod` is pinned to the runtime's `4.6.6` so the projection schema keeps a single type identity. `cordis` moves to `4.1.0`; its public `Context` surface is unchanged. The `>=0.1.5-rc.1 <0.3.0` peer window still loads through `0.2.2-rc.3` and still refuses `0.3.0`. Certified end to end on a real `0.2.2-rc.3` headless session: a 38,499-character tool result compressed to a `mode=large` 1,325-character spill whose SHA-256 artifact matched the spill id, `retrieve_spill` recovered it on the same lineage, a cross-lineage retrieve was refused, and the `tokenOptimizer` projection folded the saving. See [the 0.2.2-rc.3 compatibility audit](docs/dsh-0.2.2-rc.3-compatibility.md).

`0.2.5` adapts to `0.2.1-rc.5`. Fifteen of the sixteen audited packages are byte-identical at the `.d.ts` level; the only change is `dsh-client-ui-conversation`, and it is purely additive (View tabs and pins, the header More menu, draft handling, `MessageSubmissionState.newSession`/`agentPreset`), so no source line changed and all 24 tests pass on the real `0.2.1-rc.5` closure. The launcher's gate implementation is byte-identical to `0.2.1-rc.2`, the existing `>=0.1.5-rc.1 <0.3.0` peer window still loads through `0.2.1-rc.5` and still refuses `0.3.0`, and a real headless `0.2.1-rc.5` session was certified end to end: a 34,532-character tool result compressed to a `mode=large` spill with a matching SHA-256 artifact, `retrieve_spill` recovered it in a later turn, and the `tokenOptimizer` projection folded the saving. See [the 0.2.1-rc.5 compatibility audit](docs/dsh-0.2.1-rc.5-compatibility.md).

`0.2.3` adapts to `0.2.0-rc.2`. No plugin-facing declaration changed in a way this plugin can observe — fourteen of the sixteen audited packages are byte-identical at the `.d.ts` level, and the two that moved (`dsh-session`'s repair internals, `dsh-client-ui-conversation`'s submission analytics) are outside its surface, so the `0.2.2` sources compile and all 24 tests pass unchanged. The release exists because the launcher's peer gate became fail-closed: the declared range moves to `>=0.1.5-rc.1 <0.3.0`, which is what keeps the bundle loading on `0.2.x` while still covering `0.1.x`. See [the 0.2.0-rc.2 compatibility audit](docs/dsh-0.2.0-rc.2-compatibility.md).

The DSH packages remain optional peer dependencies so the profile runtime supplies the matching services.

## License

[MIT](LICENSE)
