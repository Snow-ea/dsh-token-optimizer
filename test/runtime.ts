import type { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeExecutor from '@deepseek-ai/dsh-tool-registry-native'
import { TestSessionDataService } from './session-data.js'

export interface MountCoreOptions {
  readonly spillStore?: unknown
  readonly extraServices?: Readonly<Record<string, unknown>>
  readonly withSystemPrompt?: boolean
  readonly withTools?: boolean
}

/**
 * 0.3.0 scopes provisions to the fiber that made them: services provided inside
 * a child plugin are not visible to sibling plugins. Unit tests therefore mount
 * every service on the root context, in dependency order (sessionData →
 * projections → systemPrompt → tools/executor), and return a disposer.
 */
export async function mountCoreServices(
  root: Context,
  options: MountCoreOptions = {},
): Promise<() => Promise<void>> {
  root.provide('llm', {})
  root.provide('tokenMeter', {})
  root.provide('sessions', {})
  if (options.spillStore !== undefined) root.provide('spillStore', options.spillStore)
  for (const [key, value] of Object.entries(options.extraServices ?? {})) root.provide(key, value)
  new TestSessionDataService(root)

  const fibers: Array<{ dispose(): unknown | Promise<unknown> }> = []
  fibers.push(await root.plugin(ProjectionRegistry))
  if (options.withSystemPrompt !== false) fibers.push(await root.plugin(SystemPrompt, {}))
  if (options.withTools !== false) {
    fibers.push(await root.plugin(ToolRuntime, {}))
    fibers.push(await root.plugin(NativeExecutor))
  }
  return async () => {
    for (const fiber of fibers.reverse()) await fiber.dispose()
  }
}
