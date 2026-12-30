/**
 * Repository checks: syntax, manifest, version single source, build freshness.
 * Usage: node scripts/check.mjs
 */
import { spawnSync } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const failures = []

function fail(message) {
  failures.push(message)
}

async function text(relative) {
  return readFile(path.join(ROOT, relative), 'utf8')
}

async function mtime(relative) {
  return (await stat(path.join(ROOT, relative))).mtimeMs
}

function syntax(relative) {
  const result = spawnSync(process.execPath, ['--check', path.join(ROOT, relative)], { stdio: 'inherit' })
  if (result.status !== 0) fail(`syntax error: ${relative}`)
}

for (const file of ['index.js', 'client.js', 'src/client.js', 'web/overlay.js', 'scripts/build-client.mjs', 'scripts/check.mjs']) {
  syntax(file)
}

const pkg = JSON.parse(await text('package.json'))
for (const field of ['name', 'version', 'exports', 'files', 'dsh']) {
  if (pkg[field] === undefined) fail(`package.json missing ${field}`)
}
if (!pkg.exports['./client']) fail('package.json exports missing ./client')
if (!pkg.files.includes('client.js')) fail('package.json files missing client.js')
if (!pkg.files.includes('web/overlay.js')) fail('package.json files missing web/overlay.js')
if (!pkg.dsh.client) fail('package.json missing dsh.client')

const patch = await text('cordis.patch.yml')
const patchNames = [`name: ${pkg.name}`, `name: "${pkg.name}"`, `name: '${pkg.name}'`]
if (!patchNames.some((line) => patch.includes(line))) {
  fail(`cordis.patch.yml does not mount package name ${pkg.name}`)
}

const client = await text('client.js')
const overlay = await text('web/overlay.js')
if (client.includes('__DSH_OVERLAY_SOURCE__')) fail('client.js still contains the overlay placeholder (run build)')
if (client.includes('__DSH_VERSION__')) fail('client.js still contains the version placeholder (run build)')
if (!client.includes(JSON.stringify(overlay))) fail('client.js does not embed the current web/overlay.js (run build)')
if (!client.includes(JSON.stringify(pkg.version))) fail(`client.js does not embed package version ${pkg.version}`)

for (const file of ['README.md', 'LICENSE', 'CHANGELOG.md']) {
  if (!pkg.files.includes(file)) fail(`package.json files missing ${file}`)
  try {
    await stat(path.join(ROOT, file))
  } catch (error) {
    fail(`missing ${file}`)
  }
}
if (!pkg.engines || !pkg.engines.dsh) fail('package.json missing engines.dsh')
if (pkg.private === true) fail('package.json is still private')

if (await mtime('client.js') < await mtime('src/client.js')) fail('client.js is older than src/client.js (run build)')
if (await mtime('client.js') < await mtime('web/overlay.js')) fail('client.js is older than web/overlay.js (run build)')

if (failures.length) {
  console.error('\ncheck failed:')
  for (const failure of failures) console.error(` - ${failure}`)
  process.exit(1)
}
console.log(`check ok (v${pkg.version})`)
