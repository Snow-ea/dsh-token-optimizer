import type { Context, Fiber, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {
  BasicCompactionConfig,
  CompactionPolicyConfig,
  ModelCompactPolicyConfig,
} from '@deepseek-ai/dsh-compaction-basic'
import '@deepseek-ai/dsh-agent'
import '@deepseek-ai/dsh-compaction'
import '@deepseek-ai/dsh-session'
import '@deepseek-ai/dsh-session-projection'
import '@deepseek-ai/dsh-spill'
import '@deepseek-ai/dsh-tools'
// The PTC registry owns the dispatch-log contract (0.3.0 renamed the executor
// plugins to tool registries); import its types without a runtime dependency.
import type {} from '@deepseek-ai/dsh-tool-registry-ptc'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-settings'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { SaveTextSpill, SpillRef } from '@deepseek-ai/dsh-spill'
import { defineTool, RUN_CODE_NAME } from '@deepseek-ai/dsh-tools'
import { SpillArchive, spillIdFor } from './archive.js'
import {
  buildCompressionReplacement,
  compressMedium,
  countCodePoints,
  headTailPreview,
  previewText,
  type CompressionMode,
} from './compression.js'
import { TokenOptimizerCompactionEngine } from './engine.js'
import { createArchiveService } from './governance.js'
import type {
  GovernanceReviewInput,
  GovernanceReviewResult,
  TokenGovernanceService,
  TokenOptimizerArchiveService,
} from './governance.js'
import { tokenOptimizerProjectionDefinition } from './projection-host.js'
import { DEFAULT_THRESHOLD_RATIO } from './settings.js'

export const name = 'dsh-token-optimizer'

/** Services used by the root result policy; the nested engine declares its own core dependencies. */
export const inject = ['tools', 'sessionProjections'] as const

export interface TokenOptimizerConfig extends BasicCompactionConfig {
  /** Results strictly below this code-point count pass through byte-for-byte. */
  smallResultChars?: number
  /** Results at or above this code-point count use a compact head/tail preview. */
  largeResultChars?: number
  /** Leading context retained from a normalized medium result. */
  mediumHeadChars?: number
  /** Trailing context retained from a normalized medium result. */
  mediumTailChars?: number
  /** Total code-point budget for the large-result symmetric preview. */
  previewChars?: number
  /** Persistent root for the plugin-owned, session-authorized spill archive. */
  archiveRoot?: string
  /**
   * The explicit `tokenGovernance` delegation seam. `false` never consults
   * `ctx.get('tokenGovernance')`, so the deterministic result policy is always
   * the final representation and the behavior is byte-for-byte 0.2.5; the
   * passive `tokenOptimizerArchive` service stays available. Omitted means
   * enabled.
   */
  governance?: boolean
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
  compaction?: boolean
}

/**
 * What the loader hands to `apply`: the same row config with the compaction
 * switch, threshold, retention controls, and model policies replaced by live
 * references. Plain `TokenOptimizerConfig` stays accepted too so direct callers
 * and tests can exercise the policy without a loader.
 */
export type TokenOptimizerRuntimeConfig =
  Omit<TokenOptimizerConfig,
    | 'compaction'
    | 'thresholdRatio'
    | 'retainTail'
    | 'retainRatio'
    | 'retainTokens'
    | 'modelPolicies'> & {
    readonly compaction?: Volatile<boolean | undefined>
    readonly thresholdRatio?: Volatile<number | undefined>
    readonly retainTail?: Volatile<boolean | undefined>
    readonly retainRatio?: Volatile<number | undefined>
    readonly retainTokens?: Volatile<number | undefined>
    readonly modelPolicies?: Volatile<readonly ModelCompactPolicyConfig[] | undefined>
  }

type EffectiveTokenOptimizerConfig =
  Omit<TokenOptimizerConfig,
    | 'compaction'
    | 'thresholdRatio'
    | 'retainTail'
    | 'retainRatio'
    | 'retainTokens'
    | 'modelPolicies'> & {
    readonly compaction?: boolean | Volatile<boolean | undefined>
    readonly thresholdRatio?: number | Volatile<number | undefined>
    readonly retainTail?: boolean | Volatile<boolean | undefined>
    readonly retainRatio?: number | Volatile<number | undefined>
    readonly retainTokens?: number | Volatile<number | undefined>
    readonly modelPolicies?:
      | readonly ModelCompactPolicyConfig[]
      | Volatile<readonly ModelCompactPolicyConfig[] | undefined>
  }

export interface ResolvedTokenOptimizerConfig {
  readonly smallResultChars: number
  readonly largeResultChars: number
  readonly mediumHeadChars: number
  readonly mediumTailChars: number
  readonly previewChars: number
  readonly archiveRoot?: string
  readonly governance: boolean
}

const DEFAULT_SMALL_RESULT_CHARS = 1200
const DEFAULT_LARGE_RESULT_CHARS = 12000
const DEFAULT_MEDIUM_HEAD_CHARS = 4096
const DEFAULT_MEDIUM_TAIL_CHARS = 1024
const DEFAULT_PREVIEW_CHARS = 1000
const RETRIEVE_TOOL_NAME = 'retrieve_spill'

/**
 * The compaction policy fields this plugin re-declares for its own loader row.
 *
 * Upstream owns this vocabulary (`CompactionPolicyConfig` in
 * `@deepseek-ai/dsh-compaction-basic`), and a schemastery schema cannot spread
 * another schema, so the plugin restates the fields. The two assertions below
 * are what keep the restatement honest: without them a field added upstream
 * would be silently dropped from this plugin's config row, which is exactly how
 * `headroomTokens` went missing between DSH 0.1.5-rc.1 and 0.1.7-rc.2.
 */
const compactionPolicyFields = {
  thresholdRatio: z.number(),
  headroomTokens: z.number().step(1).min(0),
  retainTail: z.boolean(),
  retainRatio: z.number(),
  retainTokens: z.number().step(1).min(0),
  quoteRatio: z.number(),
  quoteTokens: z.number().step(1).min(0),
  quoteBeforeSummary: z.boolean(),
  includeFailedToolCalls: z.boolean(),
  summarizationProvider: z.string(),
  summarizationModel: z.string(),
  maxTokens: z.number().step(1).min(1),
  minSummaryTokens: z.number().step(1).min(1),
  maxSummaryOmissions: z.number().step(1).min(0),
  summaryToolResultLimits: z.object({
    thresholdChars: z.number().step(1).min(1),
    headChars: z.number().step(1).min(0),
    tailChars: z.number().step(1).min(0),
  }),
  maxPressureFailures: z.number().step(1).min(1),
  maxOverflowRetries: z.number().step(1).min(0),
}

/** Fields one side declares and the other does not, in either direction. */
type FieldDrift<Upstream, Declared> =
  | Exclude<keyof Upstream, keyof Declared>
  | Exclude<keyof Declared, keyof Upstream>

/** `true` only while the two field sets are identical; otherwise `never`. */
type NoFieldDrift<Upstream, Declared> = [FieldDrift<Upstream, Declared>] extends [never]
  ? true
  : never

/**
 * Compile-time guards. Each stops compiling the moment this plugin's schema and
 * upstream's policy vocabulary disagree, in either direction, so an upstream
 * addition or removal surfaces as a build failure instead of a config row that
 * quietly ignores what a user wrote.
 */
const compactionPolicyFieldsMirrorUpstream: NoFieldDrift<
  CompactionPolicyConfig,
  typeof compactionPolicyFields
> = true

const modelPolicyFields = {
  provider: z.string().required(),
  model: z.string().required(),
  ...compactionPolicyFields,
}

const modelPolicySchema = z.object(modelPolicyFields)

const modelPolicyFieldsMirrorUpstream: NoFieldDrift<
  ModelCompactPolicyConfig,
  typeof modelPolicyFields
> = true

/**
 * Top-level policy fields differ from the model-policy copy where the plugin
 * settings page needs live references. The page edits threshold and the
 * compaction switch, and reads retention settings and model policies to reject
 * a threshold that conflicts with them before saving. The upstream field-set
 * guard above still runs against the plain mirror.
 */
const rootCompactionPolicyFields = {
  ...compactionPolicyFields,
  retainTail: compactionPolicyFields.retainTail.volatile().hidden(),
  retainRatio: compactionPolicyFields.retainRatio.volatile().hidden(),
  retainTokens: compactionPolicyFields.retainTokens.volatile().hidden(),
  thresholdRatio: compactionPolicyFields.thresholdRatio.volatile(),
}

/** Loader-facing schema. BasicCompactionEngine performs its cross-field checks. */
export const Config: z<TokenOptimizerConfig, TokenOptimizerRuntimeConfig> = z.object({
  ...rootCompactionPolicyFields,
  modelPolicies: z.array(modelPolicySchema).volatile().hidden(),
  auto: z.boolean(),
  smallResultChars: z.number().step(1).min(1).default(DEFAULT_SMALL_RESULT_CHARS),
  largeResultChars: z.number().step(1).min(1).default(DEFAULT_LARGE_RESULT_CHARS),
  mediumHeadChars: z.number().step(1).min(0).default(DEFAULT_MEDIUM_HEAD_CHARS),
  mediumTailChars: z.number().step(1).min(0).default(DEFAULT_MEDIUM_TAIL_CHARS),
  previewChars: z.number().step(1).min(0).default(DEFAULT_PREVIEW_CHARS),
  archiveRoot: z.string(),
  compaction: z.boolean().volatile(),
  governance: z.boolean().default(true),
})

// Referenced so the guards survive tree-shaking review as intentional code.
void compactionPolicyFieldsMirrorUpstream
void modelPolicyFieldsMirrorUpstream

function assertSafeInteger(name: string, value: number, minimum: number): void {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new Error(`dsh-token-optimizer: ${name} must be a safe integer >= ${minimum}`)
  }
}

/** Read a plain config value or the current snapshot of a loader-supplied volatile reference. */
function configValue<T>(value: T | Volatile<T | undefined> | undefined): T | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'object' && value !== null && typeof (value as { get?: unknown }).get === 'function') {
    return (value as Volatile<T | undefined>).get() as T | undefined
  }
  return value as T
}

export function resolveConfig(config: EffectiveTokenOptimizerConfig = {}): ResolvedTokenOptimizerConfig {
  const resolved = {
    smallResultChars: config.smallResultChars ?? DEFAULT_SMALL_RESULT_CHARS,
    largeResultChars: config.largeResultChars ?? DEFAULT_LARGE_RESULT_CHARS,
    mediumHeadChars: config.mediumHeadChars ?? DEFAULT_MEDIUM_HEAD_CHARS,
    mediumTailChars: config.mediumTailChars ?? DEFAULT_MEDIUM_TAIL_CHARS,
    previewChars: config.previewChars ?? DEFAULT_PREVIEW_CHARS,
    archiveRoot: config.archiveRoot,
    governance: config.governance ?? true,
  }

  assertSafeInteger('smallResultChars', resolved.smallResultChars, 1)
  assertSafeInteger('largeResultChars', resolved.largeResultChars, 1)
  assertSafeInteger('mediumHeadChars', resolved.mediumHeadChars, 0)
  assertSafeInteger('mediumTailChars', resolved.mediumTailChars, 0)
  assertSafeInteger('previewChars', resolved.previewChars, 0)
  if (resolved.largeResultChars <= resolved.smallResultChars) {
    throw new Error('dsh-token-optimizer: largeResultChars must be greater than smallResultChars')
  }
  if (resolved.archiveRoot !== undefined && resolved.archiveRoot.trim().length === 0) {
    throw new Error('dsh-token-optimizer: archiveRoot must not be blank')
  }
  return resolved
}

function compactionConfigOf(config: EffectiveTokenOptimizerConfig): BasicCompactionConfig {
  const retainTail = configValue(config.retainTail)
  const retainRatio = configValue(config.retainRatio)
  const retainTokens = configValue(config.retainTokens)
  const modelPolicies = configValue(config.modelPolicies)
  return {
    thresholdRatio: configValue(config.thresholdRatio) ?? DEFAULT_THRESHOLD_RATIO,
    ...(retainRatio === undefined ? {} : { retainRatio }),
    ...(retainTokens === undefined ? {} : { retainTokens }),
    ...(config.summarizationProvider === undefined
      ? {}
      : { summarizationProvider: config.summarizationProvider }),
    ...(config.summarizationModel === undefined
      ? {}
      : { summarizationModel: config.summarizationModel }),
    ...(config.maxTokens === undefined ? {} : { maxTokens: config.maxTokens }),
    ...(retainTail === undefined ? {} : { retainTail }),
    ...(config.quoteRatio === undefined ? {} : { quoteRatio: config.quoteRatio }),
    ...(config.quoteTokens === undefined ? {} : { quoteTokens: config.quoteTokens }),
    ...(config.quoteBeforeSummary === undefined
      ? {}
      : { quoteBeforeSummary: config.quoteBeforeSummary }),
    ...(config.includeFailedToolCalls === undefined
      ? {}
      : { includeFailedToolCalls: config.includeFailedToolCalls }),
    ...(config.minSummaryTokens === undefined ? {} : { minSummaryTokens: config.minSummaryTokens }),
    ...(config.maxSummaryOmissions === undefined
      ? {}
      : { maxSummaryOmissions: config.maxSummaryOmissions }),
    ...(config.summaryToolResultLimits === undefined
      ? {}
      : { summaryToolResultLimits: config.summaryToolResultLimits }),
    ...(config.maxPressureFailures === undefined
      ? {}
      : { maxPressureFailures: config.maxPressureFailures }),
    ...(config.maxOverflowRetries === undefined
      ? {}
      : { maxOverflowRetries: config.maxOverflowRetries }),
    ...(config.headroomTokens === undefined ? {} : { headroomTokens: config.headroomTokens }),
    ...(modelPolicies === undefined ? {} : { modelPolicies: [...modelPolicies] }),
    ...(config.auto === undefined ? {} : { auto: config.auto }),
  }
}

interface CompactionRuntime {
  /** Reconcile the child engine with the current volatile config values. */
  sync(): Promise<void>
}

/**
 * Own the child compaction engine across live settings edits. The upstream
 * engine resolves its config at construction, so a threshold change restarts
 * that child through its fiber; switching compaction off removes the root
 * provider without touching the result policy, archive, or retrieval tool.
 */
function createCompactionRuntime(ctx: Context, config: EffectiveTokenOptimizerConfig): CompactionRuntime {
  let engine: Fiber | undefined
  let tail: Promise<void> = Promise.resolve()

  const reconcile = async (): Promise<void> => {
    if (configValue(config.compaction) === false) {
      if (engine !== undefined) {
        const current = engine
        engine = undefined
        await current.dispose()
      }
      return
    }

    const nextConfig = compactionConfigOf(config)
    if (engine === undefined) {
      const created = ctx.plugin(TokenOptimizerCompactionEngine, nextConfig)
      await created
      engine = created
    } else {
      await engine.update(nextConfig)
    }
  }

  return {
    sync() {
      const run = tail.then(reconcile, reconcile)
      tail = run.then(() => undefined, () => undefined)
      return run
    },
  }
}

export { SpillArchive, spillIdFor } from './archive.js'
export { TokenOptimizerCompactionEngine } from './engine.js'
export type {
  ArchiveOwner,
  GovernanceReviewInput,
  GovernanceReviewResult,
  TokenGovernanceService,
  TokenOptimizerArchiveService,
} from './governance.js'

function flattenText(content: readonly ContentBlock[]): string | undefined {
  let text = ''
  for (const block of content) {
    if (block.type !== 'text') return undefined
    text += block.text
  }
  return text
}

interface CompressionCandidate {
  readonly spillId: string
  readonly text: string
  readonly mode: CompressionMode
  readonly originalChars: number
}

function compressionCandidate(
  original: string,
  resolved: ResolvedTokenOptimizerConfig,
): CompressionCandidate | undefined {
  const originalChars = countCodePoints(original)
  if (originalChars < resolved.smallResultChars) return undefined

  const mode: CompressionMode =
    originalChars >= resolved.largeResultChars ? 'large' : 'medium'
  const body = mode === 'large'
    ? previewText(original, resolved.previewChars)
    : headTailPreview(
        compressMedium(original),
        resolved.mediumHeadChars,
        resolved.mediumTailChars,
      )
  const spillId = spillIdFor(original)
  const replacement = buildCompressionReplacement(mode, original, body, spillId)
  return replacement === undefined
    ? undefined
    : { spillId, text: replacement.text, mode, originalChars }
}

function asRetrievedContent(content: string, offset: number, totalChars: number): ContentBlock[] {
  const end = Math.min(totalChars, offset + countCodePoints(content))
  const header = `Retrieved chars ${offset}-${end} of ${totalChars}.`
  return [{ type: 'text', text: `${header}\n${content}` }]
}

function buildRetrieveTool(archive: SpillArchive) {
  return defineTool({
    name: RETRIEVE_TOOL_NAME,
    description: 'Retrieve an exact archived spill by SPILL_ID in bounded character windows.',
    parameters: {
      spillId: {
        type: 'string',
        required: true,
        description: 'The SPILL_ID displayed by dsh-token-optimizer.',
      },
      offset: {
        type: 'integer',
        description: 'Zero-based Unicode code-point offset. Values below zero use zero.',
      },
      limit: {
        type: 'integer',
        description: 'Maximum Unicode code points to return. It is capped at 8192.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          spillId: { type: 'string', required: true },
          content: { type: 'string', required: true },
          offset: { type: 'integer', required: true },
          totalChars: { type: 'integer', required: true },
          hasMore: { type: 'boolean', required: true },
        },
      },
      render(_args, value) {
        return asRetrievedContent(value.content, value.offset, value.totalChars)
      },
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      const sessionId = exec.agent?.session.id
      if (sessionId === undefined) throw new Error('retrieve_spill requires a session owner')

      const parentSessionId = exec.agent?.session.header.parentSession
      const original = await archive.retrieve(
        String(sessionId),
        parentSessionId === undefined ? undefined : String(parentSessionId),
        args.spillId,
      )
      exec.signal.throwIfAborted()
      const offset = Number.isSafeInteger(args.offset) && (args.offset ?? 0) >= 0 ? args.offset ?? 0 : 0
      const requestedLimit = Number.isSafeInteger(args.limit) && (args.limit ?? 0) > 0 ? args.limit ?? 0 : 4000
      const limit = Math.min(requestedLimit, 8192)
      const points = Array.from(original)
      const content = points.slice(offset, offset + limit).join('')
      return {
        spillId: args.spillId,
        content,
        offset,
        totalChars: points.length,
        hasMore: offset + countCodePoints(content) < points.length,
      }
    },
  })
}

async function mirrorToSpillStore(
  ctx: Context,
  input: SaveTextSpill,
): Promise<void> {
  const spillStore = ctx.get('spillStore') as
    | { saveText(input: SaveTextSpill): Promise<SpillRef> }
    | undefined
  if (spillStore === undefined) {
    ctx.logger.warn('dsh-token-optimizer: no ctx.spillStore backend; durable archive remains available')
    return
  }

  try {
    await spillStore.saveText(input)
  } catch (error) {
    ctx.logger.warn(`dsh-token-optimizer: ctx.spillStore mirror failed: ${String(error)}; durable archive remains available`)
  }
}

/**
 * Resolve the governor at call time rather than at apply time: the profile
 * harness loads bundle rows in order (TO before the governor), so a governor
 * that becomes available after this plugin is already running must still be
 * picked up without a reload. `enabled` is the `governance` config switch.
 */
function governanceServiceOf(ctx: Context, enabled: boolean): TokenGovernanceService | undefined {
  if (!enabled) return undefined
  const candidate = ctx.get('tokenGovernance') as Partial<TokenGovernanceService> | undefined
  return candidate !== undefined && typeof candidate.review === 'function'
    ? (candidate as TokenGovernanceService)
    : undefined
}

/**
 * Whether the model can follow a spill notice for this call.
 *
 * A native root can be narrowed per scope: DSH 0.3.0-rc.3's chat preset limits
 * its tool-registry-native root to web_search/web_fetch, which also hides this
 * plugin's root-registered retrieve_spill. Emitting a spill notice there would
 * point the model at a tool that fails as UNKNOWN_TOOL and the trimmed content
 * would be unrecoverable, so such a result must pass through uncompressed.
 *
 * A PTC root is different: getAll() exposes only its run_code program entry,
 * while every registration stays callable as a program binding. `run_code`
 * therefore means retrieval is still reachable from the model's program.
 */
function retrievalReachable(ctx: Context, scope: object | undefined): boolean {
  try {
    const offered = ctx.tools.getAll(scope)
    return offered.some(tool => tool.name === RETRIEVE_TOOL_NAME || tool.name === RUN_CODE_NAME)
  } catch {
    // A missing/unavailable registry must never turn a successful tool result
    // into an error; declining to compress is the safe outcome.
    return false
  }
}

/**
 * One governor review with a hard fallback: any throw or rejection (including
 * a timeout rejection from the governor) keeps TO's deterministic policy.
 */
async function reviewGoverned(
  ctx: Context,
  governor: TokenGovernanceService,
  input: GovernanceReviewInput,
): Promise<GovernanceReviewResult | undefined> {
  try {
    return await governor.review(input)
  } catch (error) {
    ctx.logger.warn(
      `dsh-token-optimizer: tokenGovernance review failed; keeping the deterministic result: ${String(error)}`,
    )
    return undefined
  }
}

export async function apply(ctx: Context, config: EffectiveTokenOptimizerConfig = {}): Promise<void> {
  const resolved = resolveConfig(config)
  const archive = new SpillArchive(resolved.archiveRoot)

  const compaction = createCompactionRuntime(ctx, config)
  await compaction.sync()
  // This plugin ships its own settings page. Tell the Host not to synthesize
  // an automatic schema-only page for the same volatile fields if a future
  // client starts consuming `autoGenerate`; the Settings service stays optional.
  ctx.inject(['settings'], (settingsCtx) => {
    settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber))
  })
  // Volatile-only edits arrive here after the loader has committed the fresh
  // snapshots. Every compaction control the schema exposes shares one
  // reconciliation path, so switching compaction off, changing the threshold,
  // and editing the retention fields the page validates against never touch a
  // half-updated pair.
  ctx.on('loader/volatile-update', async () => {
    try {
      await compaction.sync()
    } catch (error) {
      ctx.logger.warn(`dsh-token-optimizer: could not apply compaction settings: ${String(error)}`)
    }
  })

  // PROTOCOL §1.1: the archive is a passive, content-addressed capability for
  // the governance layer (and any layer that can compute sha256(content)). The
  // `governance` switch below only gates the active review calls.
  const archiveService: TokenOptimizerArchiveService = createArchiveService(archive)
  ctx.provide('tokenOptimizerArchive', archiveService)

  // 0.2.2 makes registration asynchronous: await it before consumers can observe
  // the projection key.
  await ctx.sessionProjections.register(tokenOptimizerProjectionDefinition)
  ctx.tools.register(buildRetrieveTool(archive))
  // DSH 0.1.7-rc.2 runs `agent/created` listeners serially and holds the first
  // model request until they settle, and it types the listener as returning
  // `Promise<undefined> | undefined`. Returning the write instead of dropping it
  // both satisfies that contract and closes the race where a `retrieve_spill`
  // in the very first turn could outrun the session's lineage record. Failures
  // are still swallowed, so a broken archive can never veto agent creation.
  ctx.on('agent/created', async ({ agent }) => {
    const parentSessionId = agent.session.header.parentSession
    try {
      await archive.recordSession(
        String(agent.session.id),
        parentSessionId === undefined ? undefined : String(parentSessionId),
      )
    } catch (error) {
      ctx.logger.warn(`dsh-token-optimizer: could not record session lineage: ${String(error)}`)
    }
    return undefined
  })

  ctx.on('tools/ptc-dispatch-log', async (dispatch, next) => {
    const content = await next()
    if (dispatch.name === RETRIEVE_TOOL_NAME) return content

    const original = flattenText(content)
    const sessionId = dispatch.agent?.session.id
    if (original === undefined || sessionId === undefined) return content

    const candidate = compressionCandidate(original, resolved)
    if (candidate === undefined) return content

    const parentSessionId = dispatch.agent?.session.header.parentSession
    try {
      await archive.save(
        String(sessionId),
        parentSessionId === undefined ? undefined : String(parentSessionId),
        candidate.spillId,
        original,
      )
    } catch (error) {
      ctx.logger.warn(`dsh-token-optimizer: archive save failed; keeping ${dispatch.name} PTC log inline: ${String(error)}`)
      return content
    }

    await mirrorToSpillStore(ctx, {
      owner: { sessionId },
      source: { kind: 'tool', toolName: dispatch.name, callId: dispatch.subCallId, label: 'dispatch' },
      suggestedName: `${dispatch.name}-dispatch.txt`,
      content: original,
    })

    const governor = governanceServiceOf(ctx, resolved.governance)
    if (governor !== undefined) {
      const governed = await reviewGoverned(ctx, governor, {
        sessionId: String(sessionId),
        callId: String(dispatch.subCallId),
        toolName: dispatch.name,
        // PtcDispatchLog only exposes the outer run_code execution; the settled
        // sub-call's own arguments are not in the event payload, so this is the
        // read-only snapshot the protocol's `exec.arguments` refers to here.
        arguments: dispatch.exec?.arguments,
        original,
        originalChars: candidate.originalChars,
        spillId: candidate.spillId,
        deterministicText: candidate.text,
        deterministicMode: candidate.mode,
        resultValue: undefined,
        ...(parentSessionId === undefined ? {} : { parentSessionId: String(parentSessionId) }),
      })
      if (governed?.skipCompression === true) return content
      if (Array.isArray(governed?.content) && governed.content.length > 0) return governed.content
    }

    return [{ type: 'text', text: candidate.text }]
  })

  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    if (
      result.isError ||
      decision.kind !== 'accept' ||
      Object.hasOwn(decision, 'value') ||
      Object.hasOwn(decision, 'content') ||
      exec.parent !== undefined ||
      exec.name === RETRIEVE_TOOL_NAME
    ) {
      return decision
    }

    const original = flattenText(result.content)
    const sessionId = exec.agent?.session.id
    if (original === undefined || sessionId === undefined) return decision

    const candidate = compressionCandidate(original, resolved)
    if (candidate === undefined) return decision
    if (!retrievalReachable(ctx, exec.agent)) return decision

    const parentSessionId = exec.agent?.session.header.parentSession
    try {
      await archive.save(
        String(sessionId),
        parentSessionId === undefined ? undefined : String(parentSessionId),
        candidate.spillId,
        original,
      )
    } catch (error) {
      ctx.logger.warn(`dsh-token-optimizer: archive save failed; keeping ${exec.name} result inline: ${String(error)}`)
      return decision
    }

    await mirrorToSpillStore(ctx, {
      owner: { sessionId },
      source: { kind: 'tool', toolName: exec.name, callId: exec.callId, label: 'result' },
      suggestedName: `${exec.name}.txt`,
      content: original,
    })
    exec.signal.throwIfAborted()

    const governor = governanceServiceOf(ctx, resolved.governance)
    if (governor !== undefined) {
      const governed = await reviewGoverned(ctx, governor, {
        sessionId: String(sessionId),
        callId: String(exec.callId),
        toolName: exec.name,
        arguments: exec.arguments,
        original,
        originalChars: candidate.originalChars,
        spillId: candidate.spillId,
        deterministicText: candidate.text,
        deterministicMode: candidate.mode,
        resultValue: result.value,
        ...(parentSessionId === undefined ? {} : { parentSessionId: String(parentSessionId) }),
      })
      // PROTOCOL §1 rules 4-6: explicit skip means "keep the pre-compression
      // decision"; non-empty content replaces the deterministic candidate; an
      // absent/empty result defers to TO's own policy.
      if (governed?.skipCompression === true) return decision
      if (Array.isArray(governed?.content) && governed.content.length > 0) {
        return decision.additionalContexts === undefined
          ? { kind: 'accept', content: governed.content }
          : {
              kind: 'accept',
              content: governed.content,
              additionalContexts: decision.additionalContexts,
            }
      }
    }

    return decision.additionalContexts === undefined
      ? { kind: 'accept', content: [{ type: 'text', text: candidate.text }] }
      : {
          kind: 'accept',
          content: [{ type: 'text', text: candidate.text }],
          additionalContexts: decision.additionalContexts,
        }
  })
}
