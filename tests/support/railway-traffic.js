// Synthetic values in the shape returned by Railway's deployments and httpLogs.
// Keep the clock and rows under the test's control. Never record client data.
export const ids = { projectId: 'project', environmentId: 'prod', serviceId: 'game' }
export const environment = {
  RAILWAY_PROJECT_ID: ids.projectId,
  RAILWAY_ENVIRONMENT_ID: ids.environmentId,
  RAILWAY_SERVICE_ID: ids.serviceId,
}
export const token = 'sentinel-traffic-only'
export const browser = 'Mozilla/5.0 AppleWebKit/555 TestBrowser/42'
export const west = 'us-west2-test'
export const east = 'asia-southeast1-test'
export const address = (n) => ['192', '0', '2', n].join('.')
export const date = (t) => new Date(t).toISOString()
export function deployment(id, start, stop) {
  return {
    id,
    status: stop ? 'REMOVED' : 'SUCCESS',
    createdAt: date(start),
    statusUpdatedAt: stop ? date(stop) : null,
  }
}

export function row(id, t, fields = {}) {
  return {
    requestId: 'synthetic-' + id,
    timestamp: date(t).replace('Z', '123456Z'),
    method: 'GET',
    path: '/',
    httpStatus: 200,
    totalDuration: id * 10,
    srcIp: address(1),
    clientUa: browser,
    edgeRegion: east,
    ...fields,
  }
}

// Ten requests today, two yesterday, one outside the calendar week.
// Durations for /race are intentionally huge and must stay out of the ranks.
export function sample(midnight) {
  const today = (id, fields) => row(id, midnight + id, fields)
  return [
    row(13, midnight - 6 * 86400000 - 1),
    row(11, midnight - 2, { edgeRegion: west, srcIp: address(3) }),
    row(12, midnight - 1, { edgeRegion: west }),
    today(1, { path: '/?room=private-query' }),
    today(2, { path: '/index.html', httpStatus: 304 }),
    today(3, { path: '/how-to-play.html', edgeRegion: west, srcIp: address(2) }),
    today(4, { clientUa: browser + ' SearchBot' }),
    today(5, { path: '/health' }),
    today(6, { path: '/mark.svg' }),
    today(7, { path: '/unknown-private-path', httpStatus: 404 }),
    today(8, { path: '/api/played', method: 'POST', httpStatus: 400, edgeRegion: west }),
    today(9, { httpStatus: 502 }),
    today(10, { path: '/race', httpStatus: 0, totalDuration: 900000 }),
  ]
}

export function assertPrivate(assert, output) {
  const text = String(output)
  for (const secret of [
    token,
    browser,
    'TestBrowser',
    'SearchBot',
    'private-query',
    'unknown-private-path',
    ...[1, 2, 3].map(address),
    'srcIp',
    'clientUa',
    'requestId',
    'synthetic-',
  ])
    assert.ok(!text.includes(secret), 'traffic output contains a private field or value')
}

// Compare fractional seconds at full precision, like Railway. Date.parse
// alone would treat every request in one millisecond as simultaneous.
function nanos(timestamp) {
  const fraction = /\.(\d+)/.exec(timestamp)?.[1] ?? ''
  return BigInt(Date.parse(timestamp)) * 1000000n + BigInt(fraction.padEnd(9, '0').slice(3, 9))
}

// Railway returns the newest matching page in ascending order. Include the
// boundary on purpose to exercise overlap between consecutive pages.
export function dataFor(query, variables, deployments, logs) {
  if (query.includes('TrafficProjectToken'))
    return { projectToken: { projectId: ids.projectId, environmentId: ids.environmentId } }
  if (query.includes('TrafficDeployments')) {
    const from = Number(variables.after || 0)
    const page = deployments.slice(from, from + variables.first)
    const end = from + page.length
    return {
      deployments: {
        edges: page.map((node) => ({ node })),
        pageInfo: { hasNextPage: end < deployments.length, endCursor: String(end) },
      },
    }
  }
  if (!query.includes('TrafficHttpLogs')) throw Error('Unexpected GraphQL query')
  const { deploymentId, beforeDate, anchorDate, beforeLimit } = variables
  const ordered = logs[deploymentId].filter(
    ({ timestamp }) => nanos(timestamp) >= nanos(beforeDate) && nanos(timestamp) <= nanos(anchorDate),
  )
  return { httpLogs: ordered.slice(-beforeLimit) }
}
