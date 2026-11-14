import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import ToolRuntime, { defineTool } from '@deepseek-ai/dsh-tools'
import * as NativeExecutor from '@deepseek-ai/dsh-tool-executor-native'
import { executeOne } from './tool-call.js'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { spillIdFor } from '../src/archive.js'
import {
  buildCompressionReplacement,
  compressMedium,
  countCodePoints,
  headTailPreview,
} from '../src/compression.js'
import type { GovernanceReviewInput, TokenGovernanceService } from '../src/governance.js'
import { apply } from '../src/index.js'

/**
 * Last-mile regression coverage for the governor delegation seam.
 *
 * A real headless run (2026-10-31, dsh-token-optimizer 0.2.6 + dsh-token-governor
 * 0.1.0, DSH 0.2.1-rc.5) once looked like the governor's review result never
 * reached the model because the visible tool result was still the TO marker.
 * The actual cause was that the governor's `to-preview` representation IS the
 * host's deterministic candidate (PROTOCOL §5 rule 4), so there was no distinct
 * content to observe. These tests lock the host half of that contract: whatever
 * the governor returns must become the final `tools/result` content verbatim,
 * through the same pipeline shape the real host uses (prepended policies such as
 * dsh-spill-policy, then TO, then later listeners).
 */

const SESSION_ID = 'session-last-mile'
const SMALL_RESULT_CHARS = 3
const LARGE_RESULT_CHARS = 10000
const MEDIUM_HEAD_CHARS = 4096
const MEDIUM_TAIL_CHARS = 1024
const FIXTURE = `head\n\n\n${'repeat\n'.repeat(100)}tail`

interface Harness {
  readonly root: Context
  readonly policy: Context
  readonly dispose: () => Promise<void>
}

async function createHarness(governor?: TokenGovernanceService): Promise<Harness> {
  const archiveRoot = await mkdtemp(join(tmpdir(), 'dsh-token-optimizer-last-mile-'))
  const root = new Context()
  const base = root.plugin({
    async apply(ctx) {
      ctx.provide('llm', {})
      ctx.provide('tokenMeter', {})
      ctx.provide('sessions', {})
      ctx.provide('spillStore', {
        async saveText(input: { content: string }) {
          return { locator: 'backend-random', bytes: input.content.length, retrievalHint: 'unavailable in test' }
        },
      })
      if (governor !== undefined) ctx.provide('tokenGovernance', governor)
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
        archiveRoot,
      })
    },
  })
  await optimizer
  return {
    root,
    policy: optimizer.ctx,
    async dispose() {
      await optimizer.dispose()
      await base.dispose()
      await rm(archiveRoot, { recursive: true, force: true })
    },
  }
}

async function executeFixture(harness: Harness, toolName: string, callId: string, original: string) {
  const tool = defineTool({
    name: toolName,
    description: 'last-mile seam fixture',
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

/** The deterministic candidate TO would expose without a governor. */
function deterministicCandidate(original: string): string {
  const originalChars = countCodePoints(original)
  assert.ok(originalChars >= SMALL_RESULT_CHARS && originalChars < LARGE_RESULT_CHARS)
  const replacement = buildCompressionReplacement(
    'medium',
    original,
    headTailPreview(compressMedium(original), MEDIUM_HEAD_CHARS, MEDIUM_TAIL_CHARS),
    spillIdFor(original),
  )
  assert.ok(replacement !== undefined)
  return replacement.text
}

function textOf(content: readonly ContentBlock[]): string {
  return content.map((block) => (block.type === 'text' ? block.text : '')).join('')
}

test('the governor content becomes the final tools/result content verbatim', async () => {
  const governed = [{ type: 'text' as const, text: 'GOVERNED LAST-MILE CONTENT' }]
  const calls: GovernanceReviewInput[] = []
  const harness = await createHarness({
    async review(input) {
      calls.push(input)
      return { content: governed, meta: { representation: 'slm-summary' } }
    },
  })
  try {
    const observed: string[] = []
    harness.policy.on('tools/result', (_exec, result) => {
      observed.push(textOf(result.content))
      return undefined
    })
    const result = await executeFixture(harness, 'last_mile_plain', 'call-last-mile', FIXTURE)
    assert.equal(calls.length, 1)
    assert.deepEqual(result.content, governed)
    // The last-mile observer (host tools/result) sees exactly the review content.
    assert.deepEqual(observed, ['GOVERNED LAST-MILE CONTENT'])
  } finally {
    await harness.dispose()
  }
})

test('a prepended upstream policy such as dsh-spill-policy cannot clobber governed content', async () => {
  const governed = [{ type: 'text' as const, text: 'GOVERNED THROUGH UPSTREAM POLICY' }]
  const harness = await createHarness({
    async review() {
      return { content: governed }
    },
  })
  try {
    // dsh-spill-policy registers with { prepend: true } and calls next(), then
    // keeps the decision when the content needs no bounding. That makes it the
    // outermost post-execute listener; it must observe the governed decision.
    let upstreamSaw: string | undefined
    harness.policy.on(
      'tools/post-execute',
      async (_exec, _result, next) => {
        const decision = await next()
        upstreamSaw = decision.kind === 'accept' && decision.content !== undefined
          ? textOf(decision.content)
          : undefined
        return decision
      },
      { prepend: true },
    )
    const observed: string[] = []
    harness.policy.on('tools/result', (_exec, result) => {
      observed.push(textOf(result.content))
      return undefined
    })
    const result = await executeFixture(harness, 'last_mile_upstream', 'call-upstream', FIXTURE)
    assert.equal(upstreamSaw, 'GOVERNED THROUGH UPSTREAM POLICY')
    assert.deepEqual(result.content, governed)
    assert.deepEqual(observed, ['GOVERNED THROUGH UPSTREAM POLICY'])
  } finally {
    await harness.dispose()
  }
})

test('a later content-replacing listener wins and TO does not re-govern or re-compress it', async () => {
  let calls = 0
  const harness = await createHarness({
    async review() {
      calls += 1
      return { content: [{ type: 'text', text: 'GOVERNOR CONTENT' }] }
    },
  })
  try {
    harness.policy.on('tools/post-execute', async (_exec, _result, next) => {
      await next()
      return { kind: 'accept', content: [{ type: 'text', text: 'DOWNSTREAM CONTENT' }] }
    })
    const result = await executeFixture(harness, 'last_mile_downstream', 'call-downstream', FIXTURE)
    // TO early-returns the downstream decision: it neither consults the governor
    // nor appends its own compression notice.
    assert.equal(calls, 0)
    assert.deepEqual(result.content, [{ type: 'text', text: 'DOWNSTREAM CONTENT' }])
  } finally {
    await harness.dispose()
  }
})

test('a to-preview fallback equals the deterministic candidate, so the host result is expected', async () => {
  // What the real governor returns for PROTOCOL §5 rule 4: the deterministic
  // candidate verbatim. The final content therefore looks exactly like TO's own
  // marker; that is not a dropped review result, and this test pins the equality.
  const deterministic = deterministicCandidate(FIXTURE)
  const harness = await createHarness({
    async review() {
      return { content: [{ type: 'text', text: deterministic }], meta: { representation: 'to-preview' } }
    },
  })
  try {
    const governed = await executeFixture(harness, 'last_mile_to_preview', 'call-to-preview', FIXTURE)
    assert.equal(textOf(governed.content), deterministic)
  } finally {
    await harness.dispose()
  }
  const plain = await createHarness()
  try {
    const direct = await executeFixture(plain, 'last_mile_plain_control', 'call-plain-control', FIXTURE)
    assert.equal(textOf(direct.content), deterministic)
  } finally {
    await plain.dispose()
  }
})
