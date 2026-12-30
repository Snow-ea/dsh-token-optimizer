# DSH 0.4.0-rc.2 compatibility audit

## Verdict

`dsh-token-optimizer` `0.2.9` needs no source adaptation for DSH `0.4.0-rc.2`. Release `0.3.0` moves its development closure to rc.2 and ships the settings-page and dashboard optimizations described in the README.

## Evidence

- The installed runtime is `@deepseek-ai/dsh@0.4.0-rc.2`; `0.2.9` loaded in the Desktop profile and the dashboard rendered. The installed Cordis, schemastery, and zod versions are unchanged from rc.1: `4.3.0`, `3.21.0`, and `4.6.6`.
- All 20 `@deepseek-ai/*` packages in the plugin's dependency/peer closure were compared between the published rc.1 and rc.2 npm tarballs. Only `dsh-client-ui-conversation` changed, in `lib/client.js` and `src/client/skeleton/ConversationRoot.module.css`; no `.d.ts` file changed and no other package changed a byte outside `package.json`.
- The changed CSS is the header/body frame-clearance carry for the window controls. The changed client bundle contains that CSS plus the same public slot contract; the conversation slot this plugin uses (`conversation.composer.dock`) is unchanged.
- The `dsh-v0.4.0-rc.2` release notes list two fixes: new files created by `write`/`apply_patch`-family tools now use mode 0644 instead of 0600, and a fork-button display fix for some completed or manually stopped turns. Neither touches the plugin's contracts.
- Relevant rc.2 runtime packages used by the plugin's checks still typecheck and run: `dsh-compaction-basic` (including its `Config` and engine exports), `dsh-session-projection`, `dsh-spill`, `dsh-tools`, and the three client UI contracts in the peer list.

## 0.3.0 verification

- `tsc` for source and tests passes; **58/58 tests** pass across 9 files. New coverage includes volatile `Config` output, live compaction-switch, threshold, retention, and model-policy reconciliation, settings-draft validation (including retention-policy preflight), and client slot registration.
- An isolated `compat` profile with the packed `0.3.0` tarball runs `dsh --profile compat --dump-config` with exit 0, 447 lines, and zero skipping/incompatible rows.
- A real headless rc.2 session on the packed `0.3.0` tarball compressed a 38,505-character read result into a 1,325-character `mode=large` spill (`saved=37180`); `retrieve_spill` windows reconstructed the original. A second headless run on the artifact containing the settings preflight reproduced the same spill and projection: `originalChars 38505 / retainedChars 1325 / savedChars 37180 / savedTokens 9295 / compressedResults 1 / spilledResults 1`.
- The Desktop profile was upgraded to `0.3.0` and exercised in the running UI. The composer dock shows only **Token 节省**, **压缩**, and **Spill** while DSH's native turn/step/speed, token/cache-hit, and context-ring readings remain complete. The plugin's **Settings** tab renders both fields; saving the compaction switch off and back on, changing the threshold, and restoring the default all persisted through DSH's settings form, and an out-of-range threshold blocked saving with an inline error. With `retainTail: true` and `retainRatio: 0.5` temporarily present in the profile YAML, entering `0.4` produced the retention-conflict alert and kept Save disabled; after the YAML override was removed, the form returned to the inherited 0.625 threshold. Test overrides were removed afterwards, leaving the profile config at the bundle defaults.

## Notes

- The settings page introduced in `0.3.0` depends on DSH 0.4's `configForms` service and the plugin manager's `plugins.bundle.config` slot. Both integrations are optional child scopes; profiles on older DSH versions keep the dashboard and compaction features without the page.
- To preflight the engine's retention-versus-threshold invariant in the browser, `0.3.0` also declares `retainTail`, `retainRatio`, `retainTokens`, and `modelPolicies` as hidden volatile fields. They remain advanced profile-YAML settings and are not rendered by the page; live YAML edits to them are reconciled into the child engine too.
- The preflight covers every threshold-dependent validation `BasicCompactionEngine` performs while resolving its config. If the child engine still cannot start for an unrelated reason, such as a conflicting root compaction provider, DSH's settings write remains accepted and the host logs the apply error; the page does not have a separate host-apply status channel.
- `0.2.9` remains the prior release for `0.4.0-rc.1`; the peer window stays `>=0.1.5-rc.1 <0.4.0`, which accepts rc.2 but not a future final `0.4.0`.
