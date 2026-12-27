import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { agentEvents } from '@deepseek-ai/dsh-agent'
import TokenOptimizerCompactionEngine from '../src/engine.js'
import { mountCoreServices } from './runtime.js'
import { apply } from '../src/index.js'

test('engine entry defaults compaction pressure to 62.5 percent', async () => {
  const root = new Context()
  const disposeCore = await mountCoreServices(root, { withSystemPrompt: false, withTools: false })
  const engine = root.plugin(TokenOptimizerCompactionEngine, { auto: false })
  await engine
  assert.equal(root.compaction.constructor.name, 'TokenOptimizerCompactionEngine')
  assert.equal((root.compaction as TokenOptimizerCompactionEngine).config.thresholdRatio, 0.625)
  await engine.dispose()
  await disposeCore()
})

test('root engine registers an automatic pressure listener', async () => {
  const root = new Context()
  const disposeCore = await mountCoreServices(root, { withSystemPrompt: false, withTools: false })
  const engineFiber = root.plugin(TokenOptimizerCompactionEngine)
  await engineFiber

  let calls = 0
  const engine = root.compaction as TokenOptimizerCompactionEngine
  engine.compactIfNeeded = async (_agent, trigger, _signal) => {
    assert.equal(trigger, 'pressure')
    calls += 1
    return null
  }
  const agent = {
    session: { id: 'session-engine-pressure', header: {}, requestHeader: () => undefined },
  } as never
  await agentEvents(root, agent).waterfall(
    'agent/pre-step',
    {
      messages: [],
      turn: 0,
      step: 0,
      signal: new AbortController().signal,
      modelSelection: {} as never,
    },
    async () => ({ kind: 'enter', messages: [] }),
  )

  assert.equal(calls, 1)
  await engineFiber.dispose()
  await disposeCore()
})

test('policy startup is atomic when a compaction provider already exists', async () => {
  const root = new Context()
  const disposeCore = await mountCoreServices(root, {
    extraServices: { compaction: {} },
    spillStore: { async saveText() { return { locator: 'x', bytes: 0, retrievalHint: 'x' } } },
  })
  const policy = root.plugin({
    inject: ['tools', 'sessionProjections'],
    async apply(ctx) {
      await apply(ctx, { compaction: true, auto: false })
    },
  })
  await assert.rejects(async () => await policy)
  assert.equal(root.tools.get('retrieve_spill'), undefined)
  await disposeCore()
})

/** Mirrors the config the shipped `cordis.patch.yml` installs for this bundle. */
const BUNDLE_CONFIG = {
  compaction: true,
  thresholdRatio: 0.625,
  auto: true,
  smallResultChars: 1200,
  largeResultChars: 12000,
  previewChars: 1000,
  mediumHeadChars: 4096,
  mediumTailChars: 1024,
} as const

async function bootOptimizer(config: Parameters<typeof apply>[1]): Promise<{
  root: Context
  dispose: () => Promise<void>
}> {
  const root = new Context()
  const disposeCore = await mountCoreServices(root, {
    spillStore: { async saveText() { return { locator: 'x', bytes: 0, retrievalHint: 'x' } } },
  })
  const policy = root.plugin({
    inject: ['tools', 'sessionProjections'],
    async apply(ctx) {
      await apply(ctx, config)
    },
  })
  await policy
  return {
    root,
    async dispose() {
      await policy.dispose()
      await disposeCore()
    },
  }
}

test('the root compaction switch is on when omitted and reaches the engine as 62.5 percent', async () => {
  const boot = await bootOptimizer({})
  try {
    const engine = boot.root.compaction as TokenOptimizerCompactionEngine | undefined
    assert.equal(engine?.constructor.name, 'TokenOptimizerCompactionEngine')
    assert.equal(engine?.config.thresholdRatio, 0.625)
  } finally {
    await boot.dispose()
  }
})

test('switching root compaction off drops the engine and keeps the retrieval tool', async () => {
  const boot = await bootOptimizer({ compaction: false })
  try {
    assert.equal(boot.root.compaction, undefined)
    assert.notEqual(boot.root.tools.get('retrieve_spill'), undefined)
  } finally {
    await boot.dispose()
  }
})

test('a switch-only override resolves the same engine as the shipped bundle config', async () => {
  const full = await bootOptimizer({ ...BUNDLE_CONFIG })
  const minimal = await bootOptimizer({ compaction: true })
  try {
    const shipped = full.root.compaction as TokenOptimizerCompactionEngine
    const override = minimal.root.compaction as TokenOptimizerCompactionEngine
    assert.equal(override.config.thresholdRatio, shipped.config.thresholdRatio)
    assert.equal(override.config.auto, shipped.config.auto)
    assert.equal(
      (override.config as { retainRatio?: number }).retainRatio,
      (shipped.config as { retainRatio?: number }).retainRatio,
    )
  } finally {
    await full.dispose()
    await minimal.dispose()
  }
})

/**
 * Companion to the compile-time schema guards in `src/index.ts`. Those guards
 * force a field upstream adds to appear in this plugin's loader schema; this
 * test forces it to also survive `compactionConfigOf` into the engine. Both
 * halves are needed: `headroomTokens` went missing from the schema *and* from
 * the forwarder, and a forgotten forwarder still type-checks because every
 * `BasicCompactionConfig` field is optional.
 */
test('every compaction policy field reaches the engine through the plugin config', async () => {
  const policy = {
    thresholdRatio: 0.5,
    headroomTokens: 4096,
    retainTail: true,
    retainRatio: 0.25,
    quoteRatio: 0.1,
    quoteTokens: 2048,
    quoteBeforeSummary: true,
    includeFailedToolCalls: true,
    summarizationProvider: 'policy-provider',
    summarizationModel: 'policy-model',
    maxTokens: 2048,
    minSummaryTokens: 1024,
    maxSummaryOmissions: 2,
    summaryToolResultLimits: { thresholdChars: 1000, headChars: 600, tailChars: 300 },
    maxPressureFailures: 2,
    maxOverflowRetries: 4,
    auto: false,
  } as const
  const modelPolicies = [{ provider: 'policy-provider', model: 'policy-model', thresholdRatio: 0.4 }]
  const boot = await bootOptimizer({ ...policy, modelPolicies })
  try {
    const engine = boot.root.compaction as TokenOptimizerCompactionEngine
    const resolved = engine.config as unknown as Record<string, unknown>
    for (const [field, expected] of Object.entries(policy)) {
      if (typeof expected === 'object') {
        assert.deepEqual(resolved[field], expected, `compaction field "${field}" did not reach the engine`)
      } else {
        assert.equal(resolved[field], expected, `compaction field "${field}" did not reach the engine`)
      }
    }
    const resolvedPolicies = resolved.modelPolicies as Array<Record<string, unknown>>
    assert.equal(resolvedPolicies.length, 1)
    assert.equal(resolvedPolicies[0]?.provider, 'policy-provider')
    assert.equal(resolvedPolicies[0]?.model, 'policy-model')
    assert.equal(resolvedPolicies[0]?.thresholdRatio, 0.4)
  } finally {
    await boot.dispose()
  }
})
