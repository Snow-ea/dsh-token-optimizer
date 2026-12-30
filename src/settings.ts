/** Shared contract and pure draft logic for the plugin-page compaction settings form. */

/** Host profile entry id that the settings service exposes as the form namespace. */
export const SETTINGS_ENTRY_ID = 'dsh-token-optimizer'

/** Threshold the bundle ships and the settings page restores. */
export const DEFAULT_THRESHOLD_RATIO = 0.625

/** Upstream's default tail retention fraction when a policy names no explicit retention. */
const DEFAULT_RETAIN_RATIO = 0.16

/** Model-policy fields the page reads only to preflight a changed threshold. */
export interface ModelPolicySettings {
  readonly provider?: string
  readonly model?: string
  readonly thresholdRatio?: number
  readonly retainTail?: boolean
  readonly retainRatio?: number
  readonly retainTokens?: number
}

/**
 * Volatile settings fields the page sees. Only compaction and thresholdRatio
 * are editable here; the retention fields and modelPolicies are read-only
 * inputs that let the page reject a threshold conflicting with advanced
 * retention settings before saving.
 */
export interface TokenOptimizerSettings {
  readonly compaction?: boolean
  readonly thresholdRatio?: number
  readonly retainTail?: boolean
  readonly retainRatio?: number
  readonly retainTokens?: number
  readonly modelPolicies?: readonly ModelPolicySettings[]
}

/** Local, staged form state; nothing is written until Save. */
export interface SettingsDraft {
  readonly compaction: boolean
  readonly thresholdText: string
  readonly resetThreshold: boolean
}

/** A single revision-fenced settings mutation. */
export type SettingsDraftOp =
  | { readonly op: 'set'; readonly path: readonly ['compaction']; readonly value: boolean }
  | { readonly op: 'set'; readonly path: readonly ['thresholdRatio']; readonly value: number }
  | { readonly op: 'unset'; readonly path: readonly ['thresholdRatio'] }

/** Client view of DSH's ConfigForm snapshot for this entry. */
export interface SettingsFormSnapshot<T> {
  readonly status: 'loading' | 'ready' | 'unavailable'
  readonly value: T | undefined
  readonly base: unknown
  readonly user: unknown
  readonly revision: number | undefined
  readonly writable: boolean
}

/** Client view of DSH's shared ConfigForm for this entry. */
export interface SettingsForm<T> {
  getSnapshot(): SettingsFormSnapshot<T>
  subscribe(listener: () => void): () => void
  mutate(ops: readonly SettingsDraftOp[], expectedRevision?: number): Promise<boolean>
}

/** Client view of DSH's ConfigForms service, sufficient for this page. */
export interface ConfigFormsService {
  get<T>(entryId: string): SettingsForm<T>
  whileServed(namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void): () => void
}

/** What a draft would write, and whether its numeric text is acceptable. */
export interface SettingsChangePlan {
  readonly ops: readonly SettingsDraftOp[]
  readonly invalid: boolean
  readonly dirty: boolean
  readonly thresholdError?: string
  readonly retentionError?: string
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

/** Whether the host currently stores an explicit threshold override. */
export function hasStoredThreshold(user: unknown): boolean {
  const record = recordOf(user)
  return record !== undefined && Object.hasOwn(record, 'thresholdRatio')
}

/** The effective compaction switch; omitted means enabled, matching the host. */
export function compactionValue(value: unknown): boolean {
  const field = recordOf(value)?.compaction
  return typeof field === 'boolean' ? field : true
}

/** The effective threshold; an absent or unusable value falls back to the shipped default. */
export function thresholdValue(value: unknown, fallback = DEFAULT_THRESHOLD_RATIO): number {
  const field = recordOf(value)?.thresholdRatio
  return typeof field === 'number' && Number.isFinite(field) && field > 0 && field <= 1 ? field : fallback
}

/** Validation copy for the threshold text, or undefined when it can be saved. */
export function thresholdError(text: string): string | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return '请输入 0 到 1 之间的数字'
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value <= 0 || value > 1) return '阈值必须大于 0 且不超过 1'
  return undefined
}

/** Parse a valid threshold draft; returns undefined for empty or out-of-range text. */
export function parseThreshold(text: string): number | undefined {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  const value = Number(trimmed)
  return Number.isFinite(value) && value > 0 && value <= 1 ? value : undefined
}

interface RetentionChoice {
  readonly retainRatio?: number
  readonly retainTokens?: number
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function retentionChoice(record: Record<string, unknown>, fallback: RetentionChoice): RetentionChoice {
  const retainTokens = finiteNumber(record.retainTokens)
  if (retainTokens !== undefined) return { retainTokens }
  const retainRatio = finiteNumber(record.retainRatio)
  return retainRatio === undefined ? fallback : { retainRatio }
}

/**
 * Upstream rejects a retainTail policy whose ratio retention is not strictly
 * below its threshold when the engine config is resolved. The settings page
 * cannot see advanced fields unless the schema exposes them as volatile, so
 * those fields arrive here and this check blocks the doomed save before the
 * Host accepts it. Token retention is capacity-dependent and checked upstream
 * at resolution time instead.
 */
export function retentionThresholdError(settings: unknown, threshold: number): string | undefined {
  const root = recordOf(settings)
  if (root === undefined) return undefined
  const rootRetainTail = typeof root.retainTail === 'boolean' ? root.retainTail : false
  const rootRetention = retentionChoice(root, { retainRatio: DEFAULT_RETAIN_RATIO })
  if (rootRetainTail && rootRetention.retainRatio !== undefined && rootRetention.retainRatio >= threshold) {
    return `当前高级配置启用了保留尾部（retainTail），保留比例 retainRatio（${rootRetention.retainRatio}）必须低于触发阈值（${threshold}）。请提高阈值，或先在高级配置中关闭 retainTail。`
  }
  const policies = Array.isArray(root.modelPolicies) ? root.modelPolicies : []
  for (const item of policies) {
    const policy = recordOf(item)
    if (policy === undefined) continue
    const retainTail = typeof policy.retainTail === 'boolean' ? policy.retainTail : rootRetainTail
    if (!retainTail) continue
    const policyThreshold = finiteNumber(policy.thresholdRatio) ?? threshold
    const retention = retentionChoice(policy, rootRetention)
    if (retention.retainRatio === undefined || retention.retainRatio < policyThreshold) continue
    const provider = typeof policy.provider === 'string' && policy.provider !== '' ? policy.provider : '未知 provider'
    const model = typeof policy.model === 'string' && policy.model !== '' ? policy.model : '未知模型'
    return `模型策略 ${provider}/${model} 的保留尾部比例 retainRatio（${retention.retainRatio}）必须低于其生效阈值（${policyThreshold}）。请提高阈值，或调整该模型策略的 retainTail / retainRatio / thresholdRatio。`
  }
  return undefined
}

/** Initial draft from the host's accepted values. */
export function draftFrom(value: unknown): SettingsDraft {
  return {
    compaction: compactionValue(value),
    thresholdText: String(thresholdValue(value)),
    resetThreshold: false,
  }
}

/**
 * Compare a staged draft with the accepted values. Only changed fields are written;
 * clearing an existing threshold override becomes an `unset` so it re-inherits the bundle default.
 */
export function planSettingsChanges(
  draft: SettingsDraft,
  current: unknown,
  user: unknown,
  base?: unknown,
): SettingsChangePlan {
  const ops: SettingsDraftOp[] = []

  if (draft.compaction !== compactionValue(current)) {
    ops.push({ op: 'set', path: ['compaction'], value: draft.compaction })
  }

  let error: string | undefined
  let effectiveThreshold = thresholdValue(current)
  if (draft.resetThreshold) {
    effectiveThreshold = thresholdValue(base)
    if (hasStoredThreshold(user)) ops.push({ op: 'unset', path: ['thresholdRatio'] })
  } else {
    error = thresholdError(draft.thresholdText)
    if (error === undefined) {
      const next = parseThreshold(draft.thresholdText)
      if (next !== undefined) effectiveThreshold = next
      if (next !== undefined && next !== thresholdValue(current)) {
        ops.push({ op: 'set', path: ['thresholdRatio'], value: next })
      }
    }
  }
  const retentionError = draft.compaction && error === undefined
    ? retentionThresholdError(current, effectiveThreshold)
    : undefined

  return {
    ops,
    invalid: error !== undefined || retentionError !== undefined,
    dirty: ops.length > 0 || error !== undefined || retentionError !== undefined,
    ...(error === undefined ? {} : { thresholdError: error }),
    ...(retentionError === undefined ? {} : { retentionError }),
  }
}
