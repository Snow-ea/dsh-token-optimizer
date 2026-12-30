import type { Context, Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type { BasicCompactionConfig, ModelCompactPolicyConfig } from '@deepseek-ai/dsh-compaction-basic';
import '@deepseek-ai/dsh-agent';
import '@deepseek-ai/dsh-compaction';
import '@deepseek-ai/dsh-session';
import '@deepseek-ai/dsh-session-projection';
import '@deepseek-ai/dsh-spill';
import '@deepseek-ai/dsh-tools';
export declare const name = "dsh-token-optimizer";
/** Services used by the root result policy; the nested engine declares its own core dependencies. */
export declare const inject: readonly ["tools", "sessionProjections"];
export interface TokenOptimizerConfig extends BasicCompactionConfig {
    /** Results strictly below this code-point count pass through byte-for-byte. */
    smallResultChars?: number;
    /** Results at or above this code-point count use a compact head/tail preview. */
    largeResultChars?: number;
    /** Leading context retained from a normalized medium result. */
    mediumHeadChars?: number;
    /** Trailing context retained from a normalized medium result. */
    mediumTailChars?: number;
    /** Total code-point budget for the large-result symmetric preview. */
    previewChars?: number;
    /** Persistent root for the plugin-owned, session-authorized spill archive. */
    archiveRoot?: string;
    /**
     * The explicit `tokenGovernance` delegation seam. `false` never consults
     * `ctx.get('tokenGovernance')`, so the deterministic result policy is always
     * the final representation and the behavior is byte-for-byte 0.2.5; the
     * passive `tokenOptimizerArchive` service stays available. Omitted means
     * enabled.
     */
    governance?: boolean;
    /**
     * The one-switch control for this plugin's early compaction. `false` never
     * mounts the root `ctx.compaction` engine, so no 62.5% pressure or overflow
     * listener exists, while the tool-result policy, retrieval tool, session
     * projection, and dashboard stay active; omitted means enabled. Turning it
     * off reverts the isolated presets to the stock 90% engine DSH ships, so it
     * disables this plugin's early compaction rather than all compaction.
     *
     * The settings page exposes this field and `thresholdRatio`.
     */
    compaction?: boolean;
}
/**
 * What the loader hands to `apply`: the same row config with the compaction
 * switch, threshold, retention controls, and model policies replaced by live
 * references. Plain `TokenOptimizerConfig` stays accepted too so direct callers
 * and tests can exercise the policy without a loader.
 */
export type TokenOptimizerRuntimeConfig = Omit<TokenOptimizerConfig, 'compaction' | 'thresholdRatio' | 'retainTail' | 'retainRatio' | 'retainTokens' | 'modelPolicies'> & {
    readonly compaction?: Volatile<boolean | undefined>;
    readonly thresholdRatio?: Volatile<number | undefined>;
    readonly retainTail?: Volatile<boolean | undefined>;
    readonly retainRatio?: Volatile<number | undefined>;
    readonly retainTokens?: Volatile<number | undefined>;
    readonly modelPolicies?: Volatile<readonly ModelCompactPolicyConfig[] | undefined>;
};
type EffectiveTokenOptimizerConfig = Omit<TokenOptimizerConfig, 'compaction' | 'thresholdRatio' | 'retainTail' | 'retainRatio' | 'retainTokens' | 'modelPolicies'> & {
    readonly compaction?: boolean | Volatile<boolean | undefined>;
    readonly thresholdRatio?: number | Volatile<number | undefined>;
    readonly retainTail?: boolean | Volatile<boolean | undefined>;
    readonly retainRatio?: number | Volatile<number | undefined>;
    readonly retainTokens?: number | Volatile<number | undefined>;
    readonly modelPolicies?: readonly ModelCompactPolicyConfig[] | Volatile<readonly ModelCompactPolicyConfig[] | undefined>;
};
export interface ResolvedTokenOptimizerConfig {
    readonly smallResultChars: number;
    readonly largeResultChars: number;
    readonly mediumHeadChars: number;
    readonly mediumTailChars: number;
    readonly previewChars: number;
    readonly archiveRoot?: string;
    readonly governance: boolean;
}
/** Loader-facing schema. BasicCompactionEngine performs its cross-field checks. */
export declare const Config: z<TokenOptimizerConfig, TokenOptimizerRuntimeConfig>;
export declare function resolveConfig(config?: EffectiveTokenOptimizerConfig): ResolvedTokenOptimizerConfig;
export { SpillArchive, spillIdFor } from './archive.js';
export { TokenOptimizerCompactionEngine } from './engine.js';
export type { ArchiveOwner, GovernanceReviewInput, GovernanceReviewResult, TokenGovernanceService, TokenOptimizerArchiveService, } from './governance.js';
export declare function apply(ctx: Context, config?: EffectiveTokenOptimizerConfig): Promise<void>;
//# sourceMappingURL=index.d.ts.map