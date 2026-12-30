/**
 * Build the client bundle:
 *  - embed web/overlay.js into src/client.js (the desktop shell runs on the
 *    dsh-app: protocol, so the client cannot fetch overlay.js at runtime);
 *  - inject the package version as the single version source.
 *
 * Usage: node scripts/build-client.mjs
 */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const TEMPLATE = path.join(ROOT, 'src', 'client.js')
const OVERLAY = path.join(ROOT, 'web', 'overlay.js')
const OUTPUT = path.join(ROOT, 'client.js')
const PACKAGE = path.join(ROOT, 'package.json')
const OVERLAY_PLACEHOLDER = '__DSH_OVERLAY_SOURCE__'
const VERSION_PLACEHOLDER = '__DSH_VERSION__'

const [template, overlay, pkg] = await Promise.all([
  readFile(TEMPLATE, 'utf8'),
  readFile(OVERLAY, 'utf8'),
  readFile(PACKAGE, 'utf8'),
])

const version = JSON.parse(pkg).version
if (!version) throw new Error('package.json has no version')

const count = (text, needle) => text.split(needle).length - 1
if (count(template, OVERLAY_PLACEHOLDER) !== 1) {
  throw new Error(`expected exactly one ${OVERLAY_PLACEHOLDER} in src/client.js`)
}
if (count(template, VERSION_PLACEHOLDER) !== 1) {
  throw new Error(`expected exactly one ${VERSION_PLACEHOLDER} in src/client.js`)
}

// Function replacements: a string value would interpret `$&`, `$'`, `$<name>`
// sequences that appear in the overlay source.
let bundle = template.replace(OVERLAY_PLACEHOLDER, () => JSON.stringify(overlay))
bundle = bundle.replace(VERSION_PLACEHOLDER, () => JSON.stringify(version))

if (!bundle.includes(JSON.stringify(overlay))) {
  throw new Error('overlay embed verification failed')
}

await writeFile(OUTPUT, bundle)
console.log(`built ${path.relative(ROOT, OUTPUT)} v${version} (${bundle.length} bytes)`)
