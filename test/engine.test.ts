import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { agentEvents } from '@deepseek-ai/dsh-agent'
import TokenOptimizerCompactionEngine from '../src/engine.js'
import { mountCoreServices } from './runtime.js'
import { Config, apply } from '../src/index.js'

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

/** A test-only volatile reference with a setter, mirroring the loader's live config. */
function holding<T>(initial: T): { get(): T; set(value: T): void } {
  let value = initial
  return {
    get: () => value,
    set: (next: T) => { value = next },
  }
}

async function waitFor(predicate: () => boolean, message: string): Promise<void> {
  const deadline = Date.now() + 1000
  while (!predicate()) {
    if (Date.now() > deadline) assert.fail(message)
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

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

test('the loader schema exposes threshold, switch, retention, and model policies as volatile settings', () => {
  const parsed = Config({
    ...BUNDLE_CONFIG,
    retainTail: true,
    retainRatio: 0.25,
    modelPolicies: [{ provider: 'policy-provider', model: 'policy-model', thresholdRatio: 0.4 }],
  })
  assert.equal(parsed.compaction?.get(), true)
  assert.equal(parsed.thresholdRatio?.get(), 0.625)
  assert.equal(parsed.retainTail?.get(), true)
  assert.equal(parsed.retainRatio?.get(), 0.25)
  assert.equal(parsed.modelPolicies?.get()?.[0]?.provider, 'policy-provider')
})

test('live volatile updates switch the root compaction engine off and on without remounting', async () => {
  const compaction = holding(true)
  const threshold = holding(0.625)
  const boot = await bootOptimizer({ compaction, thresholdRatio: threshold, auto: false })
  try {
    assert.equal(boot.root.compaction?.constructor.name, 'TokenOptimizerCompactionEngine')
    const tool = boot.root.tools.get('retrieve_spill')

    compaction.set(false)
    boot.root.emit('loader/volatile-update', [['compaction']])
    await waitFor(() => boot.root.compaction === undefined, 'engine should unload when the setting turns off')
    assert.equal(boot.root.tools.get('retrieve_spill'), tool)

    compaction.set(true)
    boot.root.emit('loader/volatile-update', [['compaction']])
    await waitFor(
      () => boot.root.compaction?.constructor.name === 'TokenOptimizerCompactionEngine',
      'engine should return when the setting turns on',
    )
    assert.equal((boot.root.compaction as TokenOptimizerCompactionEngine).config.thresholdRatio, 0.625)
  } finally {
    await boot.dispose()
  }
})

test('a live threshold update restarts the child engine with the accepted value', async () => {
  const threshold = holding(0.625)
  const boot = await bootOptimizer({ compaction: true, thresholdRatio: threshold, auto: false })
  try {
    const tool = boot.root.tools.get('retrieve_spill')
    threshold.set(0.5)
    boot.root.emit('loader/volatile-update', [['thresholdRatio']])
    await waitFor(
      () => (boot.root.compaction as TokenOptimizerCompactionEngine | undefined)?.config.thresholdRatio === 0.5,
      'engine should be recreated with the new threshold',
    )
    assert.equal(boot.root.tools.get('retrieve_spill'), tool)
  } finally {
    await boot.dispose()
  }
})

test('live retention and model-policy updates reach the engine without remounting', async () => {
  const threshold = holding(0.625)
  const retainTail = holding(false)
  const retainRatio = holding(0.16)
  const modelPolicies = holding<readonly { provider: string; model: string; thresholdRatio: number }[]>([])
  const boot = await bootOptimizer({
    compaction: true,
    thresholdRatio: threshold,
    retainTail,
    retainRatio,
    modelPolicies,
    auto: false,
  })
  try {
    retainTail.set(true)
    retainRatio.set(0.3)
    modelPolicies.set([{ provider: 'policy-provider', model: 'policy-model', thresholdRatio: 0.5 }])
    boot.root.emit('loader/volatile-update', [['retainTail'], ['retainRatio'], ['modelPolicies']])
    await waitFor(() => {
      const engine = boot.root.compaction as TokenOptimizerCompactionEngine | undefined
      return engine?.config.retainTail === true
        && engine.config.retainRatio === 0.3
        && engine.config.modelPolicies[0]?.thresholdRatio === 0.5
    }, 'engine should be recreated with the new retention policy')
  } finally {
    await boot.dispose()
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
