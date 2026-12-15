# DSH 0.3.0-rc.2 compatibility audit

## Scope and evidence

This note audits `dsh-token-optimizer` `0.2.7` against the installed `@deepseek-ai/dsh@0.3.0-rc.2` runtime and records the verdict: **no adaptation is required**. Evidence:

- A file-by-file declaration diff from `0.3.0-rc.1` to `0.3.0-rc.2` for the 17 plugin-facing packages
  plus `cordis` and `schemastery` (`.compat-audit/diff030rc2/`).
- The host dependency pins read from the installed `app.asar`: `cordis 4.2.0`, `schemastery 3.20.0`,
  `zod 4.6.6` — all unchanged from `0.3.0-rc.1`.
- The `dsh-v0.3.0-rc.2` release notes (2026-12-14): Computer Use enablement and code signing, a
  startup fix for the deprecated `agents` configuration in legacy profiles, a session-panel
  expansion fix, and a `cua-mcp` profile template. None touches the plugin API.
- A real gate run: the web profile with `dsh-token-optimizer@0.2.7` installed, `--profile web
  --dump-config` exits 0 with 1,496 lines, no `skipping profile bundle` line, and the optimizer
  row intact (`compaction: true`, `governance: true`, `thresholdRatio: 0.625`, `retainRatio: 0.16`).
- A live desktop session on `0.3.0-rc.2` where the plugin compressed an 8,001-character tool result
  to a `mode=medium` span (spill id `sha256:33ef1f7f…`) and `retrieve_spill` returned the full
  8,001 characters.
- The dev closure moved to `0.3.0-rc.2`; `tsc`, the client bundle, `verify:build-committed`, and
  39/39 tests pass.

## Executive conclusion

**No plugin adaptation is needed.** `0.2.7` loads and behaves identically on `0.3.0-rc.2`:

| Surface | Finding |
| --- | --- |
| Plugin-facing declarations | 17 packages compared; 15 byte-identical, 2 differ only in comments (3 lines) |
| `cordis` / `schemastery` | `4.2.0` / `3.20.0`, declarations byte-identical |
| `zod` | `4.6.6` |
| Peer gate | `>=0.1.5-rc.1 <0.3.0` still admits `0.3.0-rc.2`; the real launcher reports no skip |
| Runtime behaviour | live compress → archive → retrieve works unchanged |
| Build and tests | 39/39 with the `0.3.0-rc.2` dev closure |

### The only declaration changes

```
pkg                      changed file            removed   added   nature
dsh-session-projection   lib/types/index.d.ts          2       2   comment
dsh-tools                lib/types/contracts.d.ts      1       1   comment
```

`dsh-session-projection/lib/types/index.d.ts` rewords two comment lines and moves the design-note
link from `proposed` to `implemented`; `dsh-tools/lib/types/contracts.d.ts` moves one comment link
from `implemented` to `archived`. Every other declaration is byte-identical, and every
`package.json` differs only in lockstep version strings — no dependency was added or removed.

## Repository change

Only the dev dependency closure moved, to keep type checking and tests pinned to the current runtime:

- `devDependencies`: the 20 `@deepseek-ai/*` entries `0.3.0-rc.1` → `0.3.0-rc.2`, with a regenerated
  `pnpm-lock.yaml`.
- No `src/` or `lib/` change, no dependency or peer-range change, and no version bump: `0.2.7` is
  unchanged and remains the current release.

## Checklist

- [x] Declaration diff `0.3.0-rc.1` → `0.3.0-rc.2` (17 packages + `cordis` + `schemastery`).
- [x] Release-notes review (`dsh-v0.3.0-rc.2`).
- [x] Dev closure moved to `0.3.0-rc.2`; `tsc`, client bundle, 39/39 tests.
- [x] `verify:build-committed` passes (the committed client bundle still equals the build output).
- [x] Real `--profile web --dump-config` gate on `0.3.0-rc.2`.
- [x] Live desktop compress → archive → retrieve on `0.3.0-rc.2`.
- [ ] Full `0.3.0` re-audit and peer-window widening (pending the final release).
