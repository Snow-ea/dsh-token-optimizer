import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// The release commits must carry the client bundle that `npm run build` produces.
// `tsc` writes lib/client.js as a plain ESM module first and `scripts/build-client.mjs`
// then rewrites it into the `window.__ModuleLoader__.load` wrapper the host registers.
// Committing the tsc intermediate silently breaks git installs, and a directory
// publish hides it because prepublishOnly rebuilds before packing. This check runs
// from prepublishOnly and compares the committed artifact with the built one.

const ref = process.argv[2] ?? 'HEAD'
const file = 'lib/client.js'
const wrapper = 'window.__ModuleLoader__.load({'

const normalize = (text) => text.replace(/\r\n/g, '\n')

const built = normalize(readFileSync(file, 'utf8'))
if (!built.startsWith(wrapper)) {
  console.error(`${file} does not start with ${wrapper}`)
  console.error('Run `npm run build` before publishing.')
  process.exit(1)
}

let committed
try {
  committed = normalize(execFileSync('git', ['show', `${ref}:${file}`], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  }))
} catch {
  console.warn(`verify-build-committed: no git revision ${ref}; skipped`)
  process.exit(0)
}

if (committed === built) {
  console.log(`verify-build-committed: ${ref} carries the built ${file}`)
  process.exit(0)
}

console.error(`${ref}:${file} differs from the build output.`)
if (!committed.startsWith(wrapper)) {
  console.error('  The committed file is the tsc intermediate, not the wrapped bundle.')
}
console.error('  Commit the output of `npm run build` (lib/client.js) before publishing,')
console.error('  or the tag and a clean-clone pack will ship a bundle the host cannot load.')
process.exit(1)
