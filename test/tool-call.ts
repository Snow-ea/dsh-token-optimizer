import type { Agent } from '@deepseek-ai/dsh-agent'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import type { ToolExecutionResult, ToolsService } from '@deepseek-ai/dsh-tools'

export interface ExecuteOneOptions {
  readonly callId: string
  readonly name: string
  readonly arguments?: unknown
  readonly agent?: Agent
  readonly signal?: AbortSignal
}

/**
 * DSH 0.2.2 replaced the single-call `tools.execute` convenience with a batch
 * executor. Tests keep asserting on one call's result, so this adapter sends a
 * one-call batch and returns that call's outcome plus the batch-level contexts.
 */
export async function executeOne(
  tools: ToolsService,
  options: ExecuteOneOptions,
): Promise<ToolExecutionResult & { additionalContexts: readonly UserMessage[] }> {
  const batch = await tools.execute({
    calls: [
      {
        type: 'tool-call',
        id: options.callId as never,
        name: options.name,
        arguments: JSON.stringify(options.arguments ?? {}),
      },
    ],
    signal: options.signal ?? new AbortController().signal,
    ...(options.agent === undefined ? {} : { agent: options.agent }),
  })
  const entry = batch.results[0]
  if (entry === undefined) throw new Error('tool batch produced no result')
  return Object.assign({}, entry.result, { additionalContexts: batch.additionalContexts }) as ToolExecutionResult & {
    additionalContexts: readonly UserMessage[]
  }
}
