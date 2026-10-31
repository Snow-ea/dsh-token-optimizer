import { SpillArchive, spillIdFor } from './archive.js'

/**
 * The L2 (dsh-token-optimizer) side of the LCG representation-governance seam.
 *
 * These declarations are the frozen cross-layer contract from
 * `dsh-token-governor/docs/PROTOCOL.zh.md` §1 and must stay structurally
 * identical to the governor's copy: the two packages never import each other,
 * so a silent change on one side would not be caught by the other's compiler.
 * That is also why nothing here is widened — the reviewed result's `content`
 * blocks are declared exactly as the protocol declares them (`{ type: 'text';
 * text: string }`, which happens to be a subset of DSH's `ContentBlock`).
 */

/** Session identity plus the optional resume lineage the archive authorizes. */
export interface ArchiveOwner {
  sessionId: string
  parentSessionId?: string
}

/** Content-addressed read-only view of the TO spill archive (service key `tokenOptimizerArchive`). */
export interface TokenOptimizerArchiveService {
  /** 'sha256:' + hex(64). Identical to SpillArchive's content addressing. */
  spillIdFor(content: string): string
  has(owner: ArchiveOwner, spillId: string): Promise<boolean>
  /** Resolves to undefined when the artifact is missing, foreign, or corrupt; never throws. */
  retrieve(owner: ArchiveOwner, spillId: string): Promise<string | undefined>
}

/**
 * One already-archived deterministic TO result offered to the governor.
 * Every text field is a snapshot: the governor must not mutate it.
 */
export interface GovernanceReviewInput {
  sessionId: string
  callId: string
  toolName: string
  /** exec.arguments (read-only snapshot). */
  arguments?: unknown
  /** Complete pre-compression text (flattenText(result.content)). */
  original: string
  originalChars: number
  /** 'sha256:...', already persisted by TO's archive.save. */
  spillId: string
  /** TO's deterministic candidate (medium/large shape). */
  deterministicText: string
  deterministicMode: 'medium' | 'large'
  /** result.value, possibly undefined (a PTC dispatch log has no canonical value). */
  resultValue?: unknown
  /** The session that owns the result, per the TO record. */
  parentSessionId?: string
}

/** What the governor may decide for one result. */
export interface GovernanceReviewResult {
  /** When provided it becomes the final model-visible content (overrides TO's candidate). An empty array means "not provided". */
  content?: { type: 'text'; text: string }[]
  /** true → TO returns the pre-compression decision unchanged. */
  skipCompression?: boolean
  meta?: {
    /** raw | to-preview | extracted | slm-summary | pointer | duplicate-stub | governed */
    representation: string
    confidence?: number
    /** Fallback reason code: timeout | low-confidence | invalid-json | grounding | gate-blocked | archive-missing */
    fallback?: string
    /** Recoverable pointers: spillId / refId */
    pointers?: string[]
  }
}

/** Optional cordis service key `tokenGovernance`; the governor provides it. */
export interface TokenGovernanceService {
  review(input: GovernanceReviewInput): Promise<GovernanceReviewResult | undefined>
}

/**
 * The single implementation of the archive service exposed by `apply()`.
 *
 * This helper is a local addition, not part of PROTOCOL §1. `retrieve`
 * re-verifies the content hash and converts every failure (invalid SPILL_ID,
 * missing artifact, foreign session, corrupt bytes) into `undefined`; `has`
 * is exactly "retrieve succeeded", per the protocol's "try retrieve and verify
 * the hash" wording.
 */
export function createArchiveService(archive: SpillArchive): TokenOptimizerArchiveService {
  async function retrieve(owner: ArchiveOwner, spillId: string): Promise<string | undefined> {
    try {
      const content = await archive.retrieve(owner.sessionId, owner.parentSessionId, spillId)
      return spillIdFor(content) === spillId ? content : undefined
    } catch {
      return undefined
    }
  }

  return {
    spillIdFor,
    async has(owner, spillId) {
      return (await retrieve(owner, spillId)) !== undefined
    },
    retrieve,
  }
}
