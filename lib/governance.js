import { SpillArchive, spillIdFor } from './archive.js';
/**
 * The single implementation of the archive service exposed by `apply()`.
 *
 * This helper is a local addition, not part of PROTOCOL §1. `retrieve`
 * re-verifies the content hash and converts every failure (invalid SPILL_ID,
 * missing artifact, foreign session, corrupt bytes) into `undefined`; `has`
 * is exactly "retrieve succeeded", per the protocol's "try retrieve and verify
 * the hash" wording.
 */
export function createArchiveService(archive) {
    async function retrieve(owner, spillId) {
        try {
            const content = await archive.retrieve(owner.sessionId, owner.parentSessionId, spillId);
            return spillIdFor(content) === spillId ? content : undefined;
        }
        catch {
            return undefined;
        }
    }
    return {
        spillIdFor,
        async has(owner, spillId) {
            return (await retrieve(owner, spillId)) !== undefined;
        },
        retrieve,
    };
}
//# sourceMappingURL=governance.js.map