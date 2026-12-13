import type { Context } from '@deepseek-ai/cordis'
import { checkSessionLog, type SessionHeader, type SessionId } from '@deepseek-ai/dsh-session'
import {
  ArraySessionData,
  SessionDataService,
  type SessionData,
  type SessionDataCreateOptions,
  type SessionDataReadOptions,
  type SessionDataWriteOptions,
} from '@deepseek-ai/dsh-session-data'

/**
 * 0.3.0 moves projection state cells onto `ctx.sessionData`, and the compaction
 * engine registers its answered-route projection during activation. Unit tests
 * therefore need a session-data service before the projection registry mounts.
 * This is the in-memory implementation: it creates array-backed data and never
 * opens stored data.
 */
export class TestSessionDataService extends SessionDataService {
  protected async createData(
    header: SessionHeader,
    options: SessionDataCreateOptions,
  ): Promise<SessionData> {
    const log = checkSessionLog(
      header.id,
      header,
      options.seed ?? [],
      options.inheritedEventCount,
      'detached',
    )
    return new ArraySessionData(log, this)
  }

  async open(
    _id: SessionId,
    _options: SessionDataWriteOptions | SessionDataReadOptions,
  ): Promise<never> {
    throw new Error('the test session-data service does not open stored data')
  }
}

/** Mount the in-memory `sessionData` service on `ctx`. */
export function installTestSessionData(ctx: Context): void {
  new TestSessionDataService(ctx)
}
