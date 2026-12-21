import test from 'node:test'
import assert from 'node:assert/strict'
import { gameCard, inviteCard, isInvite } from '../../server/social.js'

// Keep the expected origin independent of social.js so a wrong value fails here.
const origin = 'https://f1.ameeet.dev/'

function urls(html) {
  return [...html.matchAll(/(?:href|content)="(https?:[^"]*)"/g)].map((m) => m[1])
}

test('the game card names the public origin as its identity and image host', () => {
  assert.ok(gameCard.includes(`<link rel="canonical" href="${origin}" />`))
  assert.ok(gameCard.includes(`<meta property="og:url" content="${origin}" />`))
  assert.ok(gameCard.includes(`<meta property="og:image" content="${origin}social/sepang-gridline.png" />`))
  assert.ok(gameCard.includes(`<meta name="twitter:image" content="${origin}social/sepang-gridline.png" />`))
  assert.doesNotMatch(gameCard, /noindex/)
})

test('the invite card uses the public image host without a shared identity', () => {
  assert.ok(inviteCard.includes(`<meta property="og:image" content="${origin}social/invite-gridline.png" />`))
  assert.ok(inviteCard.includes(`<meta name="twitter:image" content="${origin}social/invite-gridline.png" />`))
  assert.ok(inviteCard.includes('<meta name="robots" content="noindex" />'))
  assert.doesNotMatch(inviteCard, /canonical|og:url/)
  assert.ok(inviteCard.includes('<meta name="referrer" content="strict-origin" />'))
  assert.doesNotMatch(inviteCard, /application\/ld\+json/)
})

test('the game describes its platform, public URL and grid size in structured data', () => {
  const game = JSON.parse(gameCard.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1])
  assert.equal(game['@type'], 'VideoGame')
  assert.equal(game.url, origin)
  assert.equal(game.name, 'Gridline')
  assert.equal(game.gamePlatform, 'Web browser')
  assert.deepEqual(game.numberOfPlayers, { '@type': 'QuantitativeValue', minValue: 1, maxValue: 8 })
  assert.ok(gameCard.includes(`<meta name="description" content="${game.description}" />`))
})

test('every absolute URL in both cards is on the public origin', () => {
  const all = [...urls(gameCard), ...urls(inviteCard)]
  assert.equal(all.length, 6)
  for (const url of all) assert.ok(url.startsWith(origin), url)
})

test('only a five-character room selects the invite card', () => {
  const invite = (search) => isInvite(new URL('/' + search, origin))
  assert.equal(invite('?room=%20abC2d%20'), true)
  assert.equal(invite('?room=ABCDE6'), false)
  assert.equal(invite(''), false)
})
