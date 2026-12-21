// Compare an existing server with the local production build. Chrome may
// never request a fallback font, a narrow language range or a cached image.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { extname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const base = process.env.URL || 'http://localhost:5173'
const root = fileURLToPath(new URL('../../dist/', import.meta.url))
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const files = (await readdir(root, { recursive: true, withFileTypes: true })).filter((entry) =>
  entry.isFile(),
)
assert.ok(files.length > 0, 'Run npm run build before the asset check')
let cursor = 0,
  count = 0,
  size = 0
async function check() {
  while (cursor < files.length) {
    const file = files[cursor++]
    const path = join(file.parentPath, file.name)
    const route = relative(root, path).split(sep).join('/')
    const url = new URL(route === 'index.html' ? '/' : '/' + route, base)
    const result = await fetch(url, { signal: AbortSignal.timeout(15000) })
    assert.equal(result.status, 200, 'Missing asset ' + url)
    const data = new Uint8Array(await result.arrayBuffer())
    const built = await readFile(path)
    if (route === 'leaderboard.html') {
      // Only the two server-rendered slots vary. Compare every other byte,
      // including the stylesheet, client script and shared chunk references.
      const [head, middle, tail] = built.toString().split(/<!-- Leaderboard(?: summary)? -->/)
      const html = new TextDecoder().decode(data)
      assert.ok(head && middle && tail && html.startsWith(head) && html.endsWith(tail), 'Leaderboard shell')
      const slots = html.slice(head.length, -tail.length).split(middle)
      assert.equal(slots.length, 2)
      assert.match(slots[0], /(?:leads Intermediate in|No Intermediate laps yet)/)
      assert.match(slots[1], /id="board" data-board="intermediate" data-period="all"/)
    } else assert.equal(hash(data), hash(built), 'Unexpected bytes at ' + url)
    const cache = result.headers.get('cache-control')
    if (route.startsWith('assets/')) assert.match(cache, /immutable/)
    if (route === 'index.html') assert.match(cache, /no-cache/)
    const ext = extname(file.name)
    if (ext === '.woff' || ext === '.woff2')
      assert.equal(result.headers.get('content-type'), 'font/' + ext.slice(1))
    if (ext === '.glb') assert.equal(result.headers.get('content-type'), 'model/gltf-binary')
    size += data.length
    count++
  }
}
await Promise.all(Array.from({ length: 4 }, check))
assert.equal(count, files.length)
console.log(count, 'assets matched the build, including fallback fonts.', size, 'bytes')
