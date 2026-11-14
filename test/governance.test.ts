import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { scopeTarget } from '@deepseek-ai/dsh-scope'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import ToolRuntime, { defineTool } from '@deepseek-ai/dsh-tools'
import * as NativeExecutor from '@deepseek-ai/dsh-tool-executor-native'
import { executeOne } from './tool-call.js'
import { SpillArchive, spillIdFor } from '../src/archive.js'
import {
  buildCompressionReplacement,
  compressMedium,
  countCodePoints,
  headTailPreview,
  previewText,
  type CompressionMode,
} from '../src/compression.js'
import type {
  GovernanceReviewInput,
  TokenGovernanceService,
  TokenOptimizerArchiveService,
} from '../src/governance.js'
import { Config, apply, resolveConfig } from '../src/index.js'

// Keep these in sync with the explicit values createHarness() passes to apply().
const SMALL_RESULT_CHARS = 3
const LARGE_RESULT_CHARS = 10000
const MEDIUM_HEAD_CHARS = 4096
const MEDIUM_TAIL_CHARS = 1024
const PREVIEW_CHARS = 1000
const SESSION_ID = 'session-governance'
const FIXTURE = `head\n\n\n${'repeat\n'.repeat(100)}tail`

interface HarnessOptions {
  readonly governance?: boolean
  readonly governor?: TokenGovernanceService
}

interface Harness {
  readonly root: Context
  readonly policy: Context
  readonly archiveRoot: string
  readonly mirrors: string[]
  readonly dispose: () => Promise<void>
}

async function createHarness(options: HarnessOptions = {}): Promise<Harness> {
  const archiveRoot = await mkdtemp(join(tmpdir(), 'dsh-token-optimizer-governance-'))
  const mirrors: string[] = []
  const root = new Context()
  const base = root.plugin({
    async apply(ctx) {
      ctx.provide('llm', {})
      ctx.provide('tokenMeter', {})
      ctx.provide('sessions', {})
      ctx.provide('spillStore', {
        async saveText(input: { content: string }) {
          mirrors.push(input.content)
          return { locator: 'backend-random', bytes: input.content.length, retrievalHint: 'unavailable in test' }
        },
      })
      if (options.governor !== undefined) ctx.provide('tokenGovernance', options.governor)
      await ctx.plugin(SystemPrompt, {})
      await ctx.plugin(ProjectionRegistry)
      await ctx.plugin(ToolRuntime, {})
      await ctx.plugin(NativeExecutor)
    },
  })
  await base
  const optimizer = root.plugin({
    inject: ['tools', 'sessionProjections'],
    async apply(ctx) {
      await apply(ctx, {
        compaction: false,
        smallResultChars: SMALL_RESULT_CHARS,
        largeResultChars: LARGE_RESULT_CHARS,
        mediumHeadChars: MEDIUM_HEAD_CHARS,
        mediumTailChars: MEDIUM_TAIL_CHARS,
        ...(options.governance === undefined ? {} : { governance: options.governance }),
        archiveRoot,
      })
    },
  })
  await optimizer
  return {
    root,
    policy: optimizer.ctx,
    archiveRoot,
    mirrors,
    async dispose() {
      await optimizer.dispose()
      await base.dispose()
      await rm(archiveRoot, { recursive: true, force: true })
    },
  }
}

interface ExpectedCompression {
  readonly text: string
  readonly spillId: string
  readonly mode: CompressionMode
}

/** Recompute TO's deterministic candidate from the public helpers (the 0.2.5 policy). */
function expectedCompression(original: string): ExpectedCompression {
  const originalChars = countCodePoints(original)
  assert.ok(originalChars >= SMALL_RESULT_CHARS, 'fixture must reach the compression threshold')
  const mode: CompressionMode = originalChars >= LARGE_RESULT_CHARS ? 'large' : 'medium'
  const body = mode === 'large'
    ? previewText(original, PREVIEW_CHARS)
    : headTailPreview(compressMedium(original), MEDIUM_HEAD_CHARS, MEDIUM_TAIL_CHARS)
  const spillId = spillIdFor(original)
  const replacement = buildCompressionReplacement(mode, original, body, spillId)
  assert.ok(replacement !== undefined)
  return { text: replacement.text, spillId, mode }
}

async function executeFixture(harness: Harness, toolName: string, callId: string, original: string) {
  const tool = defineTool({
    name: toolName,
    description: 'governance seam test fixture',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render(_args, value) {
        return [{ type: 'text', text: value }]
      },
    },
    async execute() {
      return original
    },
  })
  harness.policy.tools.register(tool)
  return executeOne(harness.policy.tools, {
    callId,
    name: toolName,
    arguments: {},
    agent: { session: { id: SESSION_ID, header: {} } } as never,
  })
}

test('resolveConfig keeps the governance switch, defaulting to true', () => {
  assert.equal(resolveConfig({}).governance, true)
  assert.equal(resolveConfig({ governance: false }).governance, false)
  // The loader schema is what the profile actually runs; both layers agree.
  assert.equal((Config({}) as { governance?: boolean }).governance, true)
  assert.equal((Config({ governance: false }) as { governance?: boolean }).governance, false)
})

test('without a governor the deterministic result is byte-for-byte the 0.2.5 policy', async () => {
  const harness = await createHarness()
  try {
    const expected = expectedCompression(FIXTURE)
    const result = await executeFixture(harness, 'governance_fixture_plain', 'call-plain', FIXTURE)
    assert.equal(result.isError, false)
    assert.deepEqual(result.content, [{ type: 'text', text: expected.text }])
    assert.deepEqual(harness.mirrors, [FIXTURE])

    const archiveService = harness.policy.get('tokenOptimizerArchive') as TokenOptimizerArchiveService
    assert.equal(archiveService.spillIdFor(FIXTURE), expected.spillId)
    assert.equal(await archiveService.retrieve({ sessionId: SESSION_ID }, expected.spillId), FIXTURE)
  } finally {
    await harness.dispose()
  }
})

test('skipCompression returns the pre-compression decision after archiving the original', async () => {
  const calls: GovernanceReviewInput[] = []
  const governor: TokenGovernanceService = {
    async review(input) {
      calls.push(input)
      return { skipCompression: true, meta: { representation: 'raw' } }
    },
  }
  const harness = await createHarness({ governor })
  try {
    const expected = expectedCompression(FIXTURE)
    const result = await executeFixture(harness, 'governance_fixture_skip', 'call-skip', FIXTURE)
    assert.deepEqual(result.content, [{ type: 'text', text: FIXTURE }])
    assert.doesNotMatch(result.content[0]?.type === 'text' ? result.content[0].text : '', /SPILL_ID:/)

    assert.equal(calls.length, 1)
    const input = calls[0] as GovernanceReviewInput
    assert.equal(input.sessionId, SESSION_ID)
    assert.equal(input.callId, 'call-skip')
    assert.equal(input.toolName, 'governance_fixture_skip')
    assert.deepEqual(input.arguments, {})
    assert.equal(input.original, FIXTURE)
    assert.equal(input.originalChars, countCodePoints(FIXTURE))
    assert.equal(input.spillId, expected.spillId)
    assert.equal(input.deterministicMode, expected.mode)
    assert.equal(input.deterministicText, expected.text)
    assert.equal(input.resultValue, FIXTURE)
    assert.equal(input.parentSessionId, undefined)

    // The original is archived before the governor is consulted, so "raw" is recoverable.
    assert.equal(await new SpillArchive(harness.archiveRoot).retrieve(SESSION_ID, undefined, expected.spillId), FIXTURE)
  } finally {
    await harness.dispose()
  }
})

test('governor content overrides the candidate and keeps additionalContexts', async () => {
  const governed = [{ type: 'text' as const, text: 'GOVERNED REPRESENTATION' }]
  const governor: TokenGovernanceService = {
    async review() {
      return { content: governed, meta: { representation: 'slm-summary', confidence: 0.9 } }
    },
  }
  const harness = await createHarness({ governor })
  try {
    const context = { role: 'user', content: [{ type: 'text', text: 'governor context' }] } as never
    harness.policy.on('tools/post-execute', async (_exec, _result, next) => {
      const decision = await next()
      return { ...decision, additionalContexts: [context] } as never
    })
    const result = await executeFixture(harness, 'governance_fixture_content', 'call-content', FIXTURE)
    assert.deepEqual(result.content, governed)
    assert.deepEqual(result.additionalContexts, [context])
  } finally {
    await harness.dispose()
  }
})

test('a throwing governor falls back to the deterministic candidate', async () => {
  let calls = 0
  const governor: TokenGovernanceService = {
    async review() {
      calls += 1
      throw new Error('governor exploded')
    },
  }
  const harness = await createHarness({ governor })
  try {
    const expected = expectedCompression(FIXTURE)
    const result = await executeFixture(harness, 'governance_fixture_throw', 'call-throw', FIXTURE)
    assert.equal(calls, 1)
    assert.deepEqual(result.content, [{ type: 'text', text: expected.text }])
  } finally {
    await harness.dispose()
  }
})

test('an empty or undefined review result falls back to the deterministic candidate', async () => {
  let calls = 0
  const governor: TokenGovernanceService = {
    async review() {
      calls += 1
      return calls === 1 ? undefined : { content: [], meta: { representation: 'raw' } }
    },
  }
  const harness = await createHarness({ governor })
  try {
    const expected = expectedCompression(FIXTURE)
    const first = await executeFixture(harness, 'governance_fixture_empty_a', 'call-empty-a', FIXTURE)
    assert.deepEqual(first.content, [{ type: 'text', text: expected.text }])
    const second = await executeFixture(harness, 'governance_fixture_empty_b', 'call-empty-b', FIXTURE)
    assert.deepEqual(second.content, [{ type: 'text', text: expected.text }])
    assert.equal(calls, 2)
  } finally {
    await harness.dispose()
  }
})

test('archive service verifies hashes, keeps lineage authorization, and never governs retrieve_spill', async () => {
  const calls: GovernanceReviewInput[] = []
  const governor: TokenGovernanceService = {
    async review(input) {
      calls.push(input)
      return undefined
    },
  }
  const harness = await createHarness({ governor })
  try {
    const expected = expectedCompression(FIXTURE)
    await executeFixture(harness, 'governance_fixture_archive', 'call-archive', FIXTURE)
    assert.equal(calls.length, 1)

    const service = harness.policy.get('tokenOptimizerArchive') as TokenOptimizerArchiveService
    assert.equal(typeof service.spillIdFor, 'function')
    assert.equal(service.spillIdFor(FIXTURE), expected.spillId)
    assert.equal(service.spillIdFor('other content'), spillIdFor('other content'))

    assert.equal(await service.has({ sessionId: SESSION_ID }, expected.spillId), true)
    assert.equal(await service.retrieve({ sessionId: SESSION_ID }, expected.spillId), FIXTURE)
    assert.equal(await service.has({ sessionId: 'session-foreign' }, expected.spillId), false)
    assert.equal(await service.retrieve({ sessionId: 'session-foreign' }, expected.spillId), undefined)
    assert.equal(await service.has({ sessionId: SESSION_ID }, `sha256:${'0'.repeat(64)}`), false)
    assert.equal(await service.retrieve({ sessionId: SESSION_ID }, 'not-a-spill-id'), undefined)

    // A child session reads through the lineage record its parent saved.
    const parentContent = 'lineage parent payload'
    const parentSpillId = spillIdFor(parentContent)
    await new SpillArchive(harness.archiveRoot).save('session-parent', undefined, parentSpillId, parentContent)
    const childOwner = { sessionId: 'session-child', parentSessionId: 'session-parent' }
    assert.equal(await service.has(childOwner, parentSpillId), true)
    assert.equal(await service.retrieve(childOwner, parentSpillId), parentContent)

    // Corrupted bytes are a failed hash check, not a throw.
    const corruptContent = 'corrupt me'
    const corruptSpillId = spillIdFor(corruptContent)
    await new SpillArchive(harness.archiveRoot).save(SESSION_ID, undefined, corruptSpillId, corruptContent)
    const sessionDigest = createHash('sha256').update(SESSION_ID, 'utf8').digest('hex')
    const corruptPath = join(
      harness.archiveRoot,
      'sessions',
      sessionDigest,
      'artifacts',
      `${corruptSpillId.slice('sha256:'.length)}.txt`,
    )
    await writeFile(corruptPath, 'tampered')
    assert.equal(await service.has({ sessionId: SESSION_ID }, corruptSpillId), false)
    assert.equal(await service.retrieve({ sessionId: SESSION_ID }, corruptSpillId), undefined)

    // retrieve_spill itself is not governed even though its result is large.
    const retrieved = await executeOne(harness.policy.tools, {
      callId: 'call-retrieve',
      name: 'retrieve_spill',
      arguments: { spillId: expected.spillId, offset: 0, limit: 200 },
      agent: { session: { id: SESSION_ID, header: {} } } as never,
    })
    assert.equal(retrieved.isError, false)
    const block = retrieved.content[0]
    assert.ok(block !== undefined)
    assert.equal(block.type, 'text')
    assert.match(block.text, /^Retrieved chars 0-200 of \d+\./)
    assert.doesNotMatch(block.text, /SPILL_ID:/)
    assert.equal(calls.length, 1)
  } finally {
    await harness.dispose()
  }
})

test('governance:false never consults an installed governor', async () => {
  let calls = 0
  const governor: TokenGovernanceService = {
    async review() {
      calls += 1
      return { skipCompression: true }
    },
  }
  const harness = await createHarness({ governor, governance: false })
  try {
    const expected = expectedCompression(FIXTURE)
    const result = await executeFixture(harness, 'governance_fixture_disabled', 'call-disabled', FIXTURE)
    assert.equal(calls, 0)
    assert.deepEqual(result.content, [{ type: 'text', text: expected.text }])
  } finally {
    await harness.dispose()
  }
})

test('a governor loaded after the optimizer is picked up at call time', async () => {
  const harness = await createHarness()
  let calls = 0
  const governor: TokenGovernanceService = {
    async review() {
      calls += 1
      return { skipCompression: true }
    },
  }
  const late = harness.root.plugin({
    async apply(ctx) {
      ctx.provide('tokenGovernance', governor)
    },
  })
  await late
  try {
    const result = await executeFixture(harness, 'governance_fixture_late', 'call-late', FIXTURE)
    // Profile bundle order installs the governor after TO; `ctx.get` is read per call.
    assert.equal(calls, 1)
    assert.deepEqual(result.content, [{ type: 'text', text: FIXTURE }])
  } finally {
    await late.dispose()
    await harness.dispose()
  }
})

test('PTC dispatch logs go through the same governance seam', async () => {
  const calls: GovernanceReviewInput[] = []
  const governor: TokenGovernanceService = {
    async review(input) {
      calls.push(input)
      return { content: [{ type: 'text', text: 'GOVERNED PTC LOG' }] }
    },
  }
  const harness = await createHarness({ governor })
  try {
    const sessionId = 'session-ptc-governed'
    const agent = { session: { id: sessionId, header: {} } }
    const content = [{ type: 'text' as const, text: FIXTURE }]
    const shaped = await harness.policy.waterfall(
      scopeTarget(harness.policy.tools, agent as never),
      'tools/ptc-dispatch-log',
      {
        exec: { agent, arguments: { code: 'fixture code' } } as never,
        agent: agent as never,
        subCallId: 'call-ptc:code:1' as never,
        name: 'read',
        isError: false,
        content,
      },
      async () => content,
    )
    assert.deepEqual(shaped, [{ type: 'text', text: 'GOVERNED PTC LOG' }])
    assert.equal(calls.length, 1)
    const input = calls[0] as GovernanceReviewInput
    assert.equal(input.sessionId, sessionId)
    assert.equal(input.callId, 'call-ptc:code:1')
    assert.equal(input.toolName, 'read')
    assert.deepEqual(input.arguments, { code: 'fixture code' })
    assert.equal(input.original, FIXTURE)
    assert.equal(input.resultValue, undefined)
    assert.equal(
      await new SpillArchive(harness.archiveRoot).retrieve(sessionId, undefined, input.spillId),
      FIXTURE,
    )
  } finally {
    await harness.dispose()
  }
})

test('PTC dispatch skipCompression keeps the settled content unchanged', async () => {
  const governor: TokenGovernanceService = {
    async review() {
      return { skipCompression: true }
    },
  }
  const harness = await createHarness({ governor })
  try {
    const sessionId = 'session-ptc-skip'
    const agent = { session: { id: sessionId, header: {} } }
    const content = [{ type: 'text' as const, text: FIXTURE }]
    const shaped = await harness.policy.waterfall(
      scopeTarget(harness.policy.tools, agent as never),
      'tools/ptc-dispatch-log',
      {
        exec: { agent, arguments: {} } as never,
        agent: agent as never,
        subCallId: 'call-ptc:code:2' as never,
        name: 'read',
        isError: false,
        content,
      },
      async () => content,
    )
    assert.deepEqual(shaped, content)
  } finally {
    await harness.dispose()
  }
})
