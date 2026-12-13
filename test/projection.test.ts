import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId, type SessionEvent } from '@deepseek-ai/dsh-session'
import { Session } from '@deepseek-ai/dsh-session-store'
import ProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { installTestSessionData } from './session-data.js'
import { formatCompressionNotice } from '../src/compression.js'
import { tokenOptimizerProjectionDefinition } from '../src/projection-host.js'

test('token optimizer projection folds compressed tool results and compaction', () => {
  const notice = formatCompressionNotice(
    'medium',
    2400,
    1200,
    `sha256:${'c'.repeat(64)}`,
  )
  const toolEvent = {
    type: 'tool/result',
    data: {
      turn: 0,
      step: 0,
      // Built with the real constructor: DSH 0.1.7-rc.2 dropped the `tool-result`
      // wrapper block, so a hand-rolled fixture would silently stop matching the
      // production shape (which is exactly how this test first caught the change).
      message: createToolResultMessage({
        callId: ToolCallId('call-fold'),
        content: [{ type: 'text', text: `body\n\n${notice}` }],
        isError: false,
      }),
    },
  } as unknown as SessionEvent
  const compactionEvent = {
    type: 'compaction/summary',
    data: { shadowedTokenCount: 300 },
  } as unknown as SessionEvent

  const afterTool = tokenOptimizerProjectionDefinition.apply(
    tokenOptimizerProjectionDefinition.init(),
    toolEvent,
  )
  const afterCompaction = tokenOptimizerProjectionDefinition.apply(afterTool, compactionEvent)

  assert.equal(afterTool.compressedResults, 1)
  assert.equal(afterTool.savedChars, 1200)
  assert.equal(afterTool.savedTokens, 300)
  assert.equal(afterCompaction.compactionCount, 1)
  assert.equal(afterCompaction.compactedTokens, 300)
  assert.deepEqual(tokenOptimizerProjectionDefinition.stateSchema.parse(afterCompaction), afterCompaction)
  assert.ok(tokenOptimizerProjectionDefinition.wire)
  assert.deepEqual(tokenOptimizerProjectionDefinition.wire.view(afterCompaction), afterCompaction)
})

test('projection registry folds the new on-demand Session log API', async () => {
  const notice = formatCompressionNotice(
    'medium',
    2400,
    1200,
    `sha256:${'d'.repeat(64)}`,
  )
  const root = new Context()
  installTestSessionData(root)
  const registry = root.plugin(ProjectionRegistry)
  await registry
  const sessionId = SessionId('session-projection')
  const session = Session.fromData(await root.sessionData.create(sessionId), { mode: 'create' })
  session.append([
    [
      'tool/result',
      {
        turn: 0,
        step: 0,
        message: createToolResultMessage({
          callId: ToolCallId('call-projection'),
          content: [{ type: 'text', text: `body\n\n${notice}` }],
          isError: false,
        }),
      },
      { surfaceOp: 'append' },
    ],
  ])

  const registration = await root.sessionProjections.register(tokenOptimizerProjectionDefinition)

  assert.equal(session.seq, 1)
  assert.equal(session.snapshotEvents().length, 1)
  const state = registration.stateOf(session) as { savedChars: number; compressedResults: number } | undefined
  assert.equal(state?.savedChars, 1200)
  assert.equal(state?.compressedResults, 1)

  await registration.dispose()
  await registry.dispose()
})
