import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const MINUTE = 60000
export const limits = {
  // Failed logins from one address, and from every address together, per window.
  perAddress: 5,
  everyone: 100,
  window: 15 * MINUTE,
  // Addresses remembered at once. The oldest are forgotten first.
  addresses: 10000,
}
export const lifetime = 7 * 24 * 60 * MINUTE
const token = /^v1\.(\d{1,12})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/

// Railway's edge terminates TLS and proxies every request, so the socket
// address is the proxy's. Elsewhere, forwarded headers come from the client
// and must not choose its rate-limit bucket.
export function clientAddress(req, trustProxy = Boolean(process.env.RAILWAY_ENVIRONMENT_ID)) {
  if (trustProxy) {
    const real = req.headers['x-real-ip']
    if (typeof real === 'string' && real.trim()) return real.trim()
    const forwarded = req.headers['x-forwarded-for']?.split(',').at(-1)?.trim()
    if (forwarded) return forwarded
  }
  return req.socket.remoteAddress ?? 'unknown'
}

function limiter(now) {
  const failures = new Map()
  let everyone = { count: 0, reset: 0 }
  const wait = (reset) => Math.max(1, Math.ceil((reset - now()) / 1000))
  function prune() {
    const t = now()
    for (const [address, entry] of failures) if (entry.reset <= t) failures.delete(address)
    for (const address of failures.keys()) {
      if (failures.size <= limits.addresses) break
      failures.delete(address)
    }
  }
  return {
    // Seconds until another attempt is allowed, or 0. Checked before the password.
    blocked(address) {
      const t = now()
      if (everyone.reset > t && everyone.count >= limits.everyone) return wait(everyone.reset)
      const entry = failures.get(address)
      if (entry && entry.reset > t && entry.count >= limits.perAddress) return wait(entry.reset)
      return 0
    },
    fail(address) {
      const t = now()
      if (everyone.reset <= t) everyone = { count: 0, reset: t + limits.window }
      everyone.count++
      let entry = failures.get(address)
      if (!entry || entry.reset <= t) {
        failures.delete(address)
        entry = { count: 0, reset: t + limits.window }
        failures.set(address, entry)
      }
      entry.count++
      if (failures.size > limits.addresses) prune()
    },
    clear(address) {
      failures.delete(address)
    },
    get size() {
      return failures.size
    },
  }
}

// Sessions are stateless signed cookies: `v1.<expiry seconds>.<random id>.<mac>`.
// The key comes from the password, so a new password ends every session, and
// scrypt keeps a leaked cookie from becoming a cheap offline password test.
export function createAuth(password, { now = Date.now } = {}) {
  const key = new Promise((resolve, reject) =>
    scrypt(password, 'redline-gp-admin-session-v1', 32, { N: 16384, r: 8, p: 1 }, (error, derived) =>
      error ? reject(error) : resolve(derived),
    ),
  )
  key.catch(() => {})
  // Fixed-length digests let the comparison take the same time for any guess.
  const digest = (value) => createHmac('sha256', 'redline-gp-admin-login').update(value).digest()
  const expected = digest(password)
  const revoked = new Map()
  const sign = async (body) =>
    createHmac('sha256', await key)
      .update(body)
      .digest()

  async function check(value) {
    const match = typeof value === 'string' && token.exec(value)
    if (!match) return null
    const [, expiry, id, mac] = match
    const given = Buffer.from(mac, 'base64url')
    const wanted = await sign(`v1.${expiry}.${id}`)
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null
    const expires = Number(expiry) * 1000
    if (expires <= now() || revoked.has(id)) return null
    return { id, expires }
  }

  return {
    ready: key.then(() => true),
    limiter: limiter(now),
    matches(given) {
      return typeof given === 'string' && timingSafeEqual(digest(given), expected)
    },
    async issue() {
      const expires = Math.floor((now() + lifetime) / 1000)
      const body = `v1.${expires}.${randomBytes(16).toString('base64url')}`
      return { value: `${body}.${(await sign(body)).toString('base64url')}`, maxAge: lifetime / 1000 }
    },
    check,
    // Logout: this cookie stops working even if a copy is replayed, until a restart.
    async revoke(value) {
      const session = await check(value)
      if (!session) return
      const t = now()
      for (const [id, expires] of revoked) if (expires <= t) revoked.delete(id)
      revoked.set(session.id, session.expires)
    },
  }
}
