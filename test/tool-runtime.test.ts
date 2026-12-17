import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { scopeTarget } from '@deepseek-ai/dsh-scope'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ToolRuntime, { defineTool } from '@deepseek-ai/dsh-tools'
import { mountCoreServices } from './runtime.js'
import { executeOne } from './tool-call.js'
import { SpillArchive } from '../src/archive.js'
import { apply } from '../src/index.js'

interface CreateRuntimeOptions {
  /** Match a preset that limits its native root with tool-registry-native's allow list. */
  readonly nativeAllow?: readonly string[]
  readonly withNativeRegistry?: boolean
}

async function createRuntime(options: CreateRuntimeOptions = {}): Promise<{
  readonly root: Context
  readonly policy: Context
  readonly archiveRoot: string
  readonly mirrors: string[]
  readonly dispose: () => Promise<void>
}> {
  const archiveRoot = await mkdtemp(join(tmpdir(), 'dsh-token-optimizer-test-'))
  const mirrors: string[] = []
  const root = new Context()
  const disposeCore = await mountCoreServices(root, {
    spillStore: {
      async saveText(input: { content: string }) {
        mirrors.push(input.content)
        return { locator: 'backend-random', bytes: input.content.length, retrievalHint: 'unavailable in test' }
      },
    },
    ...(options.nativeAllow === undefined ? {} : { nativeAllow: options.nativeAllow }),
    ...(options.withNativeRegistry === undefined ? {} : { withNativeRegistry: options.withNativeRegistry }),
  })
  const optimizer = root.plugin({
    inject: ['tools', 'sessionProjections'],
    async apply(ctx) {
      await apply(ctx, {
        compaction: false,
        smallResultChars: 3,
        largeResultChars: 10000,
        mediumHeadChars: 4096,
        mediumTailChars: 1024,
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
      await disposeCore()
      await rm(archiveRoot, { recursive: true, force: true })
    },
  }
}

test('ToolRuntime compresses a normal accepted result and retrieve restores it', async () => {
  const runtime = await createRuntime()
  try {
    const tool = defineTool({
      name: 'optimizer_fixture',
      description: 'test fixture',
      parameters: {},
      output: {
        schema: { type: 'string' },
        render(_args, value) {
          return [{ type: 'text', text: value }]
        },
      },
      async execute() {
        return `head\n\n\n${'repeat\n'.repeat(100)}tail`
      },
    })
    runtime.policy.tools.register(tool)
    const controller = new AbortController()
    const agent = { session: { id: 'session-test', header: {} } }
    const result = await executeOne(runtime.policy.tools, {
      callId: 'call-test',
      name: 'optimizer_fixture',
      arguments: {},
      agent: agent as never,
      signal: controller.signal,
    })

    assert.equal(result.isError, false)
    const text = result.content[0]
    assert.equal(text.type, 'text')
    assert.match(text.text, /SPILL_ID: sha256:[a-f0-9]{64}/)
    assert.match(text.text, /Content was trimmed, not lost/)
    assert.match(text.text, /\[line repeated x100\]/)
    const spillId = /SPILL_ID: (sha256:[a-f0-9]{64})/.exec(text.text)?.[1]
    assert.ok(spillId)

    const retrieve = await executeOne(runtime.policy.tools, {
      callId: 'call-retrieve',
      name: 'retrieve_spill',
      arguments: { spillId, offset: 0, limit: 200 },
      agent: agent as never,
      signal: controller.signal,
    })
    assert.equal(retrieve.isError, false)
    const retrieved = retrieve.content[0]
    assert.equal(retrieved.type, 'text')
    assert.match(retrieved.text, /repeat\nrepeat\nrepeat/)

    const reopenedArchive = new SpillArchive(runtime.archiveRoot)
    assert.match(await reopenedArchive.retrieve('session-test', undefined, spillId), /repeat\nrepeat\nrepeat/)
    assert.equal(runtime.mirrors.length, 1)
    assert.match(runtime.mirrors[0] ?? '', /repeat\nrepeat\nrepeat/)
  } finally {
    await runtime.dispose()
  }
})

test('a chat-restricted native root skips spilling when retrieve_spill is hidden (0.3.0-rc.3)', async () => {
  const runtime = await createRuntime({ nativeAllow: ['optimizer_fixture'] })
  try {
    const original = `head\n\n\n${'repeat\n'.repeat(100)}tail`
    const tool = defineTool({
      name: 'optimizer_fixture',
      description: 'test fixture',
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
    runtime.policy.tools.register(tool)
    const agent = { session: { id: 'session-chat-restricted', header: {} } }
    assert.deepEqual(runtime.root.tools.getAll(agent as never).map(definition => definition.name), ['optimizer_fixture'])
    assert.equal(runtime.root.tools.get('retrieve_spill', agent as never), undefined)

    const result = await executeOne(runtime.policy.tools, {
      callId: 'call-chat-restricted',
      name: 'optimizer_fixture',
      arguments: {},
      agent: agent as never,
    })
    assert.equal(result.isError, false)
    assert.equal(result.content[0]?.type, 'text')
    assert.equal(result.content[0]?.text, original)
    assert.doesNotMatch(result.content[0]?.text ?? '', /SPILL_ID:/)
    assert.equal(runtime.mirrors.length, 0)
  } finally {
    await runtime.dispose()
  }
})

test('a PTC root that exposes only run_code still allows compression', async () => {
  const runtime = await createRuntime({ withNativeRegistry: false })
  try {
    const original = `head\n\n\n${'program\n'.repeat(100)}tail`
    const tool = defineTool({
      name: 'ptc_program_fixture',
      description: 'test fixture',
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
    runtime.policy.tools.register(tool)
    const agent = { session: { id: 'session-ptc-root', header: {} } }
    const programEntry = { name: 'run_code' } as never
    runtime.root.tools.setRoot({
      register() { return () => {} },
      include() { return () => {} },
      get(name: string) { return name === 'run_code' ? programEntry : name === 'ptc_program_fixture' ? tool : undefined },
      getAll() { return [programEntry] },
    })
    assert.deepEqual(runtime.root.tools.getAll(agent as never).map(definition => definition.name), ['run_code'])

    const result = await executeOne(runtime.policy.tools, {
      callId: 'call-ptc-root',
      name: 'ptc_program_fixture',
      arguments: {},
      agent: agent as never,
    })
    assert.equal(result.isError, false)
    assert.match(result.content[0]?.type === 'text' ? result.content[0].text : '', /SPILL_ID: sha256:[a-f0-9]{64}/)
  } finally {
    await runtime.dispose()
  }
})
test('PTC dispatch logs are compressed and archived through the scoped waterfall', async () => {
  const runtime = await createRuntime()
  try {
    const original = `head\n\n\n${'dispatch\n'.repeat(100)}tail`
    const agent = { session: { id: 'session-ptc', header: {} } }
    const content = [{ type: 'text' as const, text: original }]
    const shaped = await runtime.policy.waterfall(
      scopeTarget(runtime.policy.tools, agent),
      'tools/ptc-dispatch-log',
      {
        exec: { agent } as never,
        agent: agent as never,
        subCallId: 'call-ptc:code:1' as never,
        name: 'read',
        isError: false,
        content,
      },
      async () => content,
    )

    assert.deepEqual(content, [{ type: 'text', text: original }])
    assert.equal(shaped[0]?.type, 'text')
    const text = shaped[0]?.type === 'text' ? shaped[0].text : ''
    assert.match(text, /SPILL_ID: sha256:[a-f0-9]{64}/)
    assert.match(text, /\[line repeated x100\]/)
    const spillId = /SPILL_ID: (sha256:[a-f0-9]{64})/.exec(text)?.[1]
    assert.ok(spillId)

    const reopenedArchive = new SpillArchive(runtime.archiveRoot)
    assert.equal(await reopenedArchive.retrieve('session-ptc', undefined, spillId), original)
    assert.deepEqual(runtime.mirrors, [original])
  } finally {
    await runtime.dispose()
  }
})

test('post-execute skips a downstream value replacement', async () => {
  const runtime = await createRuntime()
  try {
    const tool = defineTool({
      name: 'value_replacement_fixture',
      description: 'test fixture',
      parameters: {},
      output: {
        schema: { type: 'string' },
        render(_args, value) {
          return [{ type: 'text', text: value }]
        },
      },
      async execute() {
        return 'x'.repeat(200)
      },
    })
    runtime.policy.tools.register(tool)
    runtime.policy.on('tools/post-execute', async (_exec, _result, next) => {
      await next()
      return { kind: 'accept', value: 'downstream replacement' }
    })
    const result = await executeOne(runtime.policy.tools, {
      callId: 'call-value',
      name: 'value_replacement_fixture',
      arguments: {},
    })
    assert.equal(result.isError, false)
    assert.equal(result.content[0]?.type, 'text')
    assert.equal(result.content[0]?.text, 'downstream replacement')
  } finally {
    await runtime.dispose()
  }
})

test('post-execute preserves a failed tool result without spilling it', async () => {
  const runtime = await createRuntime()
  try {
    const tool = defineTool({
      name: 'failure_fixture',
      description: 'test fixture',
      parameters: {},
      output: {
        schema: { type: 'string' },
        render(_args, value) {
          return [{ type: 'text', text: value }]
        },
      },
      async execute() {
        throw new Error('fixture failure '.repeat(80))
      },
    })
    runtime.policy.tools.register(tool)
    const result = await executeOne(runtime.policy.tools, {
      callId: 'call-failure',
      name: 'failure_fixture',
      arguments: {},
      agent: { session: { id: 'session-failure', header: {} } } as never,
    })
    assert.equal(result.isError, true)
    assert.equal(result.content[0]?.type, 'text')
    assert.doesNotMatch(result.content[0]?.text ?? '', /SPILL_ID:/)
    assert.equal(runtime.mirrors.length, 0)
  } finally {
    await runtime.dispose()
  }
})
