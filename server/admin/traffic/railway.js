// A minimal client for the three Railway public API queries the traffic panel
// reads. Errors carry a fixed code and message. Upstream text, headers and the
// token never reach an error, a log line or a response.

export const RAILWAY_API = 'https://backboard.railway.com/graphql/v2'

export const messages = {
  unauthorized: 'Railway refused the token. It may be deleted, mistyped, or made for another project.',
  'wrong-environment': 'The token belongs to a different environment than this service.',
  'rate-limited': 'Railway is rate-limiting requests. The panel will try again later.',
  budget: 'The panel paused reading logs to stay well under Railway’s rate limit.',
  timeout: 'Railway took too long to answer.',
  unavailable: 'Railway’s API could not be reached.',
  'bad-response': 'Railway answered in an unexpected format.',
  misconfigured: 'The Railway service ids are missing. They are set automatically on Railway.',
}

export class TrafficError extends Error {
  constructor(code, { retryAfter } = {}) {
    super(messages[code] ?? messages['bad-response'])
    this.name = 'TrafficError'
    this.code = Object.hasOwn(messages, code) ? code : 'bad-response'
    if (retryAfter) this.retryAfter = retryAfter
  }
}

const DEPLOYMENTS = `query TrafficDeployments($input: DeploymentListInput!, $first: Int, $after: String) {
  deployments(input: $input, first: $first, after: $after) {
    edges { node { id status createdAt statusUpdatedAt } }
    pageInfo { hasNextPage endCursor }
  }
}`
const HTTP_LOGS = `query TrafficHttpLogs($deploymentId: String!, $beforeDate: String, $anchorDate: String, $beforeLimit: Int!) {
  httpLogs(deploymentId: $deploymentId, beforeDate: $beforeDate, anchorDate: $anchorDate, beforeLimit: $beforeLimit) {
    requestId timestamp method path httpStatus totalDuration srcIp clientUa edgeRegion
  }
}`
const PROJECT_TOKEN = 'query TrafficProjectToken { projectToken { projectId environmentId } }'
const auth =
  /not authori[sz]ed|unauthori[sz]ed|unauthenticated|forbidden|invalid.*token|token.*(invalid|expired|revoked)|authenticat/i

async function readCapped(response, limit) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel().catch(() => {})
      throw new TrafficError('bad-response')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * @param {{ token: string,
 *   ids: { projectId?: string, environmentId?: string, serviceId?: string },
 *   fetch?: typeof fetch, projectOnly?: boolean, timeout?: number, maxBytes?: number }} options
 */
export function createClient({
  token,
  ids,
  fetch = globalThis.fetch,
  timeout = 10000,
  projectOnly = false,
  maxBytes = 32 * 1024 * 1024,
}) {
  // 'project' sends Project-Access-Token; 'bearer' sends Authorization: Bearer.
  let mode = null
  const scope = { ...ids }

  async function post(headers, query, variables) {
    let response
    try {
      response = await fetch(RAILWAY_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(timeout),
        redirect: 'error',
      })
    } catch (error) {
      throw new TrafficError(
        error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'unavailable',
      )
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'))
      response.body?.cancel().catch(() => {})
      throw new TrafficError('rate-limited', {
        retryAfter: Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : 300,
      })
    }
    if (response.status === 401 || response.status === 403) {
      response.body?.cancel().catch(() => {})
      throw new TrafficError('unauthorized')
    }
    if (response.status >= 500) {
      response.body?.cancel().catch(() => {})
      throw new TrafficError('unavailable')
    }
    let body
    try {
      body = JSON.parse(await readCapped(response, maxBytes))
    } catch (error) {
      if (error instanceof TrafficError) throw error
      throw new TrafficError(
        error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'bad-response',
      )
    }
    // GraphQL reports denials as 200 with an `errors` array.
    if (Array.isArray(body?.errors) && body.errors.length) {
      const denied = body.errors.some((e) => auth.test(String(e?.message ?? '')))
      throw new TrafficError(denied ? 'unauthorized' : 'bad-response')
    }
    if (!response.ok || !body?.data) throw new TrafficError('bad-response')
    return body.data
  }

  const headers = () =>
    mode === 'project' ? { 'Project-Access-Token': token } : { Authorization: `Bearer ${token}` }

  const listInput = () => ({
    projectId: scope.projectId,
    environmentId: scope.environmentId,
    serviceId: scope.serviceId,
  })

  /**
   * Find out which kind of token this is: a project token answers
   * `projectToken`; otherwise try it as an account or workspace token.
   * Network errors stop here instead of falling through.
   */
  async function connect() {
    if (mode) return mode
    if (!scope.serviceId) throw new TrafficError('misconfigured')
    try {
      const data = await post({ 'Project-Access-Token': token }, PROJECT_TOKEN, {})
      const found = data.projectToken
      if (!found?.environmentId || !found?.projectId) throw new TrafficError('bad-response')
      if (
        (scope.environmentId && found.environmentId !== scope.environmentId) ||
        (scope.projectId && found.projectId !== scope.projectId)
      )
        throw new TrafficError('wrong-environment')
      scope.projectId ??= found.projectId
      scope.environmentId ??= found.environmentId
      return (mode = 'project')
    } catch (error) {
      if (projectOnly || !['unauthorized', 'bad-response'].includes(error.code)) throw error
    }
    if (!scope.projectId || !scope.environmentId) throw new TrafficError('misconfigured')
    try {
      await post({ Authorization: `Bearer ${token}` }, DEPLOYMENTS, { input: listInput(), first: 1 })
    } catch (error) {
      throw ['unauthorized', 'bad-response'].includes(error.code) ? new TrafficError('unauthorized') : error
    }
    return (mode = 'bearer')
  }

  return {
    get mode() {
      return mode
    },
    connect,
    // Forget the detected kind, so a replaced token is detected again.
    reset() {
      mode = null
    },
    /** One page of deployments for this service, newest first. */
    async deployments({ first = 50, after } = {}) {
      const data = await post(headers(), DEPLOYMENTS, { input: listInput(), first, after })
      const connection = data.deployments
      const info = connection?.pageInfo
      if (
        !Array.isArray(connection?.edges) ||
        typeof info?.hasNextPage !== 'boolean' ||
        (info.hasNextPage && (!info.endCursor || info.endCursor === after))
      )
        throw new TrafficError('bad-response')
      const nodes = connection.edges.map((edge) => edge?.node)
      if (nodes.some((n) => !n?.id || !n.status || !Number.isFinite(Date.parse(n.createdAt))))
        throw new TrafficError('bad-response')
      return { nodes, next: info.hasNextPage ? info.endCursor : null }
    },
    /** Up to `beforeLimit` requests at or before `anchorDate`, back to `beforeDate`. */
    async httpLogs(deploymentId, { beforeDate, anchorDate, beforeLimit }) {
      const data = await post(headers(), HTTP_LOGS, { deploymentId, beforeDate, anchorDate, beforeLimit })
      if (!Array.isArray(data.httpLogs) || data.httpLogs.length > beforeLimit + 1)
        throw new TrafficError('bad-response')
      return data.httpLogs
    },
  }
}
