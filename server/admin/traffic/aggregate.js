import { PROBES } from './classify.js'

// Counts, rates and response times from reduced log rows, grouped into the
// viewer's calendar days. Everything returned is a count, a share or a
// duration. Visitor hashes are counted here and never returned.

export const TOP_PATHS = 12
export const QUARTER = 15 * 60000

/** Nearest-rank percentile of an ascending array, or null when it is empty. */
export function percentile(sorted, p) {
  if (!sorted.length) return null
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)))
  return sorted[rank - 1]
}

// Every timezone offset in use is a whole number of quarter hours, so one
// lookup per quarter hour gives the exact calendar day of any time in it.
export function dayOf(timeZone) {
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const cache = new Map()
  return (t) => {
    const quarter = Math.floor(t / QUARTER)
    let key = cache.get(quarter)
    if (key === undefined) {
      const parts = Object.fromEntries(format.formatToParts(quarter * QUARTER).map((p) => [p.type, p.value]))
      key = `${parts.year}-${parts.month}-${parts.day}`
      cache.set(quarter, key)
    }
    return key
  }
}

/** The first millisecond of calendar day `key` in the zone `day` was made for. */
export function startOf(key, day) {
  const [y, m, d] = key.split('-').map(Number)
  const noon = Math.floor(Date.UTC(y, m - 1, d, 12) / QUARTER)
  // Local midnight falls within 14 hours of UTC noon, so search the 28 hours before it.
  let lo = noon - 4 * 28
  let hi = noon
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (day(mid * QUARTER) < key) lo = mid + 1
    else hi = mid
  }
  return lo * QUARTER
}

/** `count` calendar day keys ending with the day that holds `now`, oldest first. */
export function recentDays(count, now, day) {
  const [y, m, d] = day(now).split('-').map(Number)
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(y, m - 1, d - (count - 1 - i))).toISOString().slice(0, 10),
  )
}

function emptyTotals() {
  return {
    requests: 0,
    visits: 0,
    visitors: new Set(),
    clientErrors: 0,
    appClientErrors: 0,
    serverErrors: 0,
    probes: 0,
    botPageLoads: 0,
    durations: [],
    regions: new Map(),
    paths: new Map(),
  }
}

// These are the only traffic counts that can be added across saved slots.
export function addCounts(totals, row) {
  totals.requests++
  if (row.visit) totals.visits++
  if (row.status >= 500) totals.serverErrors++
  else if (row.status >= 400) {
    totals.clientErrors++
    if (row.route !== PROBES) totals.appClientErrors++
  }
  if (row.route === PROBES) totals.probes++
}

function add(totals, row) {
  addCounts(totals, row)
  if (row.visit && row.visitor) totals.visitors.add(row.visitor)
  if (row.bot) totals.botPageLoads++
  if (row.ms !== null) totals.durations.push(row.ms)
  const region = totals.regions.get(row.region) ?? { region: row.region, requests: 0, visits: 0 }
  region.requests++
  if (row.visit) region.visits++
  totals.regions.set(row.region, region)
  totals.paths.set(row.route, (totals.paths.get(row.route) ?? 0) + 1)
}

// Counts only: the visitor set becomes its size, durations become percentiles.
function finish(totals) {
  const sorted = totals.durations.sort((a, b) => a - b)
  const out = {
    requests: totals.requests,
    visits: totals.visits,
    visitors: totals.visitors.size,
    clientErrors: totals.clientErrors,
    appClientErrors: totals.appClientErrors,
    serverErrors: totals.serverErrors,
    probes: totals.probes,
    botPageLoads: totals.botPageLoads,
    timed: sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
  }
  out.regions = [...totals.regions.values()].sort(
    (a, b) => b.requests - a.requests || a.region.localeCompare(b.region),
  )
  const known = [...totals.paths]
    .filter(([route]) => route !== PROBES)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  out.paths = known.slice(0, TOP_PATHS).map(([route, requests]) => ({ route, requests }))
  out.otherRoutes = known.slice(TOP_PATHS).reduce((sum, [, requests]) => sum + requests, 0)
  return out
}

/**
 * Today, the last seven calendar days (today included) and each of those days
 * in `timeZone`. Every request from `completeFrom` to `completeTo` was read.
 * A day is `complete` when it lies inside that span with `settle` ms to spare
 * for late log rows, so it can be saved for good.
 */
export function summarize(
  rows,
  { timeZone, now, completeFrom, completeTo = now, settle = 10 * 60000, covered = () => true },
) {
  const day = dayOf(timeZone)
  const keys = recentDays(7, now, day)
  const today = keys.at(-1)
  const first = keys[0]
  const week = emptyTotals()
  const daily = new Map(keys.map((key) => [key, emptyTotals()]))
  for (const row of rows) {
    if (row.t > now) continue
    const key = day(row.t)
    if (key < first || key > today) continue
    add(week, row)
    add(daily.get(key), row)
  }
  const days = keys.map((key, i) => {
    const start = startOf(key, day)
    const end = i + 1 < keys.length ? startOf(keys[i + 1], day) : startOf(nextDay(key), day)
    const available = covered(start, Math.min(end, completeTo))
    return {
      day: key,
      ...finish(daily.get(key)),
      // Some requests in this day were not read (older than the logs, or
      // still loading).
      partial: !available || start < completeFrom || (key === today ? start > completeTo : end > completeTo),
      // A completed scan can still describe a partial first service day.
      complete: start >= completeFrom && end + settle <= Math.min(now, completeTo),
    }
  })
  return {
    zone: timeZone,
    today: days.at(-1),
    week: finish(week),
    days,
  }
}

export function nextDay(key) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}
