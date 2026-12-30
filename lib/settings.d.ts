/** Shared contract and pure draft logic for the plugin-page compaction settings form. */
/** Host profile entry id that the settings service exposes as the form namespace. */
export declare const SETTINGS_ENTRY_ID = "dsh-token-optimizer";
/** Threshold the bundle ships and the settings page restores. */
export declare const DEFAULT_THRESHOLD_RATIO = 0.625;
/** Model-policy fields the page reads only to preflight a changed threshold. */
export interface ModelPolicySettings {
    readonly provider?: string;
    readonly model?: string;
    readonly thresholdRatio?: number;
    readonly retainTail?: boolean;
    readonly retainRatio?: number;
    readonly retainTokens?: number;
}
/**
 * Volatile settings fields the page sees. Only compaction and thresholdRatio
 * are editable here; the retention fields and modelPolicies are read-only
 * inputs that let the page reject a threshold conflicting with advanced
 * retention settings before saving.
 */
export interface TokenOptimizerSettings {
    readonly compaction?: boolean;
    readonly thresholdRatio?: number;
    readonly retainTail?: boolean;
    readonly retainRatio?: number;
    readonly retainTokens?: number;
    readonly modelPolicies?: readonly ModelPolicySettings[];
}
/** Local, staged form state; nothing is written until Save. */
export interface SettingsDraft {
    readonly compaction: boolean;
    readonly thresholdText: string;
    readonly resetThreshold: boolean;
}
/** A single revision-fenced settings mutation. */
export type SettingsDraftOp = {
    readonly op: 'set';
    readonly path: readonly ['compaction'];
    readonly value: boolean;
} | {
    readonly op: 'set';
    readonly path: readonly ['thresholdRatio'];
    readonly value: number;
} | {
    readonly op: 'unset';
    readonly path: readonly ['thresholdRatio'];
};
/** Client view of DSH's ConfigForm snapshot for this entry. */
export interface SettingsFormSnapshot<T> {
    readonly status: 'loading' | 'ready' | 'unavailable';
    readonly value: T | undefined;
    readonly base: unknown;
    readonly user: unknown;
    readonly revision: number | undefined;
    readonly writable: boolean;
}
/** Client view of DSH's shared ConfigForm for this entry. */
export interface SettingsForm<T> {
    getSnapshot(): SettingsFormSnapshot<T>;
    subscribe(listener: () => void): () => void;
    mutate(ops: readonly SettingsDraftOp[], expectedRevision?: number): Promise<boolean>;
}
/** Client view of DSH's ConfigForms service, sufficient for this page. */
export interface ConfigFormsService {
    get<T>(entryId: string): SettingsForm<T>;
    whileServed(namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void): () => void;
}
/** What a draft would write, and whether its numeric text is acceptable. */
export interface SettingsChangePlan {
    readonly ops: readonly SettingsDraftOp[];
    readonly invalid: boolean;
    readonly dirty: boolean;
    readonly thresholdError?: string;
    readonly retentionError?: string;
}
/** Whether the host currently stores an explicit threshold override. */
export declare function hasStoredThreshold(user: unknown): boolean;
/** The effective compaction switch; omitted means enabled, matching the host. */
export declare function compactionValue(value: unknown): boolean;
/** The effective threshold; an absent or unusable value falls back to the shipped default. */
export declare function thresholdValue(value: unknown, fallback?: number): number;
/** Validation copy for the threshold text, or undefined when it can be saved. */
export declare function thresholdError(text: string): string | undefined;
/** Parse a valid threshold draft; returns undefined for empty or out-of-range text. */
export declare function parseThreshold(text: string): number | undefined;
/**
 * Upstream rejects a retainTail policy whose ratio retention is not strictly
 * below its threshold when the engine config is resolved. The settings page
 * cannot see advanced fields unless the schema exposes them as volatile, so
 * those fields arrive here and this check blocks the doomed save before the
 * Host accepts it. Token retention is capacity-dependent and checked upstream
 * at resolution time instead.
 */
export declare function retentionThresholdError(settings: unknown, threshold: number): string | undefined;
/** Initial draft from the host's accepted values. */
export declare function draftFrom(value: unknown): SettingsDraft;
/**
 * Compare a staged draft with the accepted values. Only changed fields are written;
 * clearing an existing threshold override becomes an `unset` so it re-inherits the bundle default.
 */
export declare function planSettingsChanges(draft: SettingsDraft, current: unknown, user: unknown, base?: unknown): SettingsChangePlan;
//# sourceMappingURL=settings.d.ts.map