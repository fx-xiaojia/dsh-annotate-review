/**
 * dsh-annotate-review host half.
 *
 * The client embeds the overlay and captures screenshots itself, so the plugin
 * has no hard host dependency. When a web server is present, `/health`
 * reports the running version for troubleshooting; there is deliberately no
 * report/shot route (the desktop GUI runs on dsh-app: and cannot POST here).
 */

import { readFileSync } from 'node:fs'

export const name = 'dsh-annotate-review'

const VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
const PREFIX = '/dsh-annotate-review'

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

export function apply(ctx) {
  ctx.inject(['webServer'], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: `${PREFIX}/health`,
      handler: async (_req, res) => {
        sendJson(res, 200, { ok: true, name, version: VERSION })
      },
    }))
  })
}
