// Server and build only. Both cards are constant, including their origin.
// A link must not reveal whether the room exists or who has joined it.
const origin = 'https://f1.ameeet.dev/'

export function isInvite(url) {
  // Match the first room value and normalization in src/main.js.
  const code = url.searchParams.get('room')?.trim().toUpperCase()
  return /^[A-Z0-9]{5}$/.test(code || '')
}

function card({ title, description, image, alt, invite = false }) {
  const src = origin + 'social/' + image
  // Let the shared URL remain the destination for invites. A root canonical
  // can collapse cards together and a room-specific one would expose the code.
  const identity = invite
    ? '<meta name="robots" content="noindex" />\n    <meta name="referrer" content="strict-origin" />'
    : `<link rel="canonical" href="${origin}" />
    <meta property="og:url" content="${origin}" />
    <script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'VideoGame',
      name: 'Gridline',
      url: origin,
      image: src,
      description,
      genre: 'Racing',
      gamePlatform: 'Web browser',
      numberOfPlayers: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 8 },
    })}</script>`
  return `<title>${title}</title>
    <meta name="description" content="${description}" />
    ${identity}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Gridline" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:image" content="${src}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1731" />
    <meta property="og:image:height" content="909" />
    <meta property="og:image:alt" content="${alt}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${src}" />
    <meta name="twitter:image:alt" content="${alt}" />`
}

export const gameCard = card({
  title: 'Multiplayer Formula Racing Game at Sepang | Gridline',
  description:
    'Play Gridline in your browser. Drive solo at Sepang, race computer drivers or invite up to seven friends. Use a keyboard, touchscreen or controller.',
  image: 'sepang-gridline.png',
  alt: 'Gridline above a red Formula car speeding along a striped kerb.',
})

export const inviteCard = card({
  invite: true,
  title: 'Race me at Sepang — Gridline',
  description: 'Open the link and press Join to enter the private race room. Your code is already filled in.',
  image: 'invite-gridline.png',
  alt: 'Gridline. Race me? Red and silver Formula cars race side by side.',
})
