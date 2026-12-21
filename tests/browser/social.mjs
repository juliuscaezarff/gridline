// Run against a local production server after npm run build. All requests,
// including the ones for absolute preview URLs, stay on that server.
import { returningDriver } from '../support/returning-driver.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { get } from 'node:http'
import { brotliDecompressSync } from 'node:zlib'
import { chromium } from 'playwright'

const base = new URL(process.env.URL || 'http://127.0.0.1:5173')
assert.equal(base.protocol, 'http:')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
const origin = 'https://f1.ameeet.dev/'
const publicTitle = 'Multiplayer Formula Racing Game at Sepang | Gridline'
const build = await readFile(new URL('../../dist/index.html', import.meta.url), 'utf8')

// Check byte length and content negotiation before any automatic decoding.
async function crawl(path, encoding = 'identity') {
  const response = await new Promise((resolve, reject) =>
    get(
      new URL(path, base),
      {
        signal: AbortSignal.timeout(10000),
        headers: {
          Host: 'spoof.invalid',
          'X-Forwarded-Host': 'proxy.invalid',
          'User-Agent': 'Twitterbot/1.0',
          'Accept-Encoding': encoding,
        },
      },
      resolve,
    ).on('error', reject),
  )
  const chunks = []
  for await (const chunk of response) chunks.push(chunk)
  const bytes = Buffer.concat(chunks)
  const { headers } = response
  assert.equal(response.statusCode, 200)
  assert.equal(Number(headers['content-length']), bytes.length)
  return { bytes, headers }
}

async function html(path, invite, encoding) {
  const { bytes, headers } = await crawl(path, encoding)
  const br = encoding === 'gzip, br' || encoding === 'br;q=0.8'
  assert.equal(headers['content-type'], 'text/html; charset=utf-8')
  assert.equal(headers['content-encoding'], br ? 'br' : undefined)
  assert.equal(headers.vary, 'Accept-Encoding')
  assert.equal(headers['cache-control'], invite ? 'private,no-store' : 'no-cache')
  if (invite) assert.equal(headers['referrer-policy'], 'strict-origin')
  return (br ? brotliDecompressSync(bytes) : bytes).toString()
}

const invite = await html('/?room=Z2Q7B', true)
assert.doesNotMatch(invite, /Z2Q7B|room=|spoof\.invalid|proxy\.invalid/i)
assert.equal(invite.slice(invite.indexOf('<body')), build.slice(build.indexOf('<body')))
for (const encoding of ['identity', 'gzip, br', 'br;q=0.8', 'br;q=0, gzip']) {
  for (const [path, valid] of [
    ['/', false],
    ['/?room=Z2Q7B', true],
    ['/?room=', false],
    ['/index.html?src=PRIVATE&room=%20abC2d%20', true],
    ['/?room=ABCDE6', false],
    ['/?room=12345&room=shorter', true],
    ['/?room=bad&room=ABCDE', false],
    ['/?room=ABCDE&next=%22%3E%3Cscript%3E', true],
    ['/?room=%22%3E%3Cscript%3E', false],
    ['/?room=A-B_2', false],
    ['/?unrelated=Z2Q7B', false],
    ['/?room=AB%00CD', false],
    ['/index.html', false],
  ]) {
    assert.ok((await html(path, valid, encoding)) === (valid ? invite : build), path + ' ' + encoding)
  }
}
assert.equal(await (await fetch(new URL('/health?room=ABCDE', base))).text(), 'ok')
assert.equal((await fetch(new URL('/social/missing.jpg?room=ABCDE', base))).status, 404)
const icon = await crawl('/mark.svg?room=ABCDE', 'gzip, br')
assert.equal(icon.headers['content-type'], 'image/svg+xml')
assert.equal(icon.headers['content-encoding'], 'br')
assert.ok(
  brotliDecompressSync(icon.bytes).equals(await readFile(new URL('../../dist/mark.svg', import.meta.url))),
)
console.log(
  'Root and invite responses match across plain, Brotli and refused Brotli requests. Static routes intact.',
)

const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'],
})
try {
  const page = await browser.newPage({ javaScriptEnabled: false })
  for (const [document, title, filename] of [
    [build, publicTitle, 'sepang-gridline.png'],
    [invite, 'Race me at Sepang — Gridline', 'invite-gridline.png'],
  ]) {
    // Parse exactly the HTML returned above without fetching the game.
    await page.goto('about:blank')
    await page.setContent(document)
    async function meta(name) {
      const attr = name.startsWith('og:') ? 'property' : 'name'
      const node = page.locator(`head meta[${attr}="${name}"]`)
      assert.equal(await node.count(), 1, name)
      return node.getAttribute('content')
    }
    const canonical = page.locator('head link[rel=canonical]')
    const description = await meta('description')
    if (document === invite) {
      assert.match(description, /press Join/)
      assert.equal(await canonical.count(), 0)
      assert.equal(await page.locator('meta[property="og:url"]').count(), 0)
      assert.equal(await meta('robots'), 'noindex')
    } else {
      assert.match(description, /solo.*friends/i)
      assert.equal(await canonical.getAttribute('href'), origin)
      assert.equal(await meta('og:url'), origin)
    }
    assert.equal(await page.title(), title)
    assert.equal(await meta('twitter:card'), 'summary_large_image')
    assert.equal(await meta('og:site_name'), 'Gridline')
    assert.equal(await meta('og:type'), 'website')
    assert.equal(await meta('og:image:type'), 'image/png')
    assert.equal(await meta('og:image:width'), '1731')
    assert.equal(await meta('og:image:height'), '909')
    const alt = await meta('og:image:alt')
    assert.ok(alt && alt.includes('Gridline'))
    const path = 'social/' + filename
    for (const prefix of ['og:', 'twitter:']) {
      assert.equal(await meta(prefix + 'title'), title)
      assert.equal(await meta(prefix + 'description'), description)
      assert.equal(await meta(prefix + 'image'), origin + path)
      assert.equal(await meta(prefix + 'image:alt'), alt)
    }
    const { bytes, headers } = await crawl(path, 'gzip, br')
    assert.equal(headers['content-type'], 'image/png')
    assert.equal(headers['content-encoding'], undefined)
    assert.ok(bytes.equals(await readFile(new URL('../../dist/' + path, import.meta.url))))
    await page.goto(new URL(path, base).href)
    assert.deepEqual(
      await page.locator('img').evaluate((i) => [i.naturalWidth, i.naturalHeight]),
      [1731, 909],
    )
    console.log(title, description, filename, bytes.length, 'bytes, decoded 1731 × 909.')
  }
  await page.close()

  const errors = []
  const host = await browser.newPage()
  const guest = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  async function capture(name) {
    if (process.env.CAPTURE)
      await guest.screenshot({
        path: 'test-results/social/' + name + '.jpg',
        mask: [guest.locator('#code, .invite b')],
        maskColor: '#131d29',
      })
  }
  for (const p of [host, guest]) {
    p.setDefaultTimeout(35000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (new URL(r.url()).pathname.startsWith('/social/')) errors.push('Game fetched artwork')
    })
  }
  // Capture the real Copy invite action without replacing the system clipboard.
  await host.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(value) {
          window.copied = value
        },
      },
    }),
  )
  await returningDriver(host)
  await host.goto(base.href)
  assert.equal(await host.title(), publicTitle)
  await host.locator('[data-a=multi]').click()
  await host.locator('[data-a=create]').click()
  const code = await host.locator('.invite b').textContent()
  await host.locator('[data-a=copy]').click()
  const link = await host.evaluate(() => window.copied)
  assert.equal(link, base.origin + '/?room=' + code)
  let connections = 0
  guest.on('websocket', (ws) => {
    if (new URL(ws.url()).pathname === '/race') connections++
  })
  await guest.goto(link)
  assert.equal(await guest.title(), 'Race me at Sepang — Gridline')
  assert.equal(await guest.locator('#code').inputValue(), code)
  assert.equal(connections, 0)
  assert.equal(await host.locator('.roster > div').count(), 1)
  await capture('guest-prefill')
  await guest.locator('[data-a=join]').tap()
  await guest.locator('.name-prompt [value=save]').tap()
  for (const p of [host, guest]) {
    await p.locator('.roster > div:nth-child(2)').waitFor()
    assert.equal(await p.locator('.invite b').textContent(), code)
  }
  await capture('guest-joined')
  assert.equal(connections, 1)
  assert.deepEqual(errors, [])
  console.log(
    'Copied invite opened on phone. No auto-join. Two seats after Join. No artwork fetched by the game.',
  )
} finally {
  await browser.close()
}
