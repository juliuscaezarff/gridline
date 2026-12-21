// Quarter hours let a new device recover its own calendar after the source
// expires. Only additive counts cross timezones. Never sum distinct addresses
// or percentiles, and never write these observations to game counters.
import { addCounts, dayOf, nextDay, QUARTER, recentDays, startOf } from './aggregate.js'

const floor = (t) => Math.floor(t / QUARTER) * QUARTER
export const counts = [
  'requests',
  'visits',
  'clientErrors',
  'appClientErrors',
  'serverErrors',
  'probes',
  'earlier',
  'pages',
  'sessions',
]
const empty = () => Object.fromEntries(counts.map((key) => [key, 0]))

// A successful empty response alone cannot establish that the service was
// present. Require traffic evidence and a contiguous deployment interval.
export function coverage(rows, deployments) {
  let first = Infinity
  for (const row of rows.values()) first = Math.min(row.t, first)
  const spans = []
  for (const { start, stop, observed } of [...deployments.values()].sort((a, b) => a.start - b.start)) {
    // A failed build can overlap a gap without ever having served a request.
    if (!observed || !Number.isFinite(stop)) continue
    const last = spans.at(-1)
    if (last && last.stop >= start) last.stop = Math.max(last.stop, stop)
    else spans.push({ start, stop })
  }
  return (from, to) => from >= first && spans.some((s) => s.start <= from && s.stop >= to)
}

export function buckets({ rows, completeFrom, completeTo, covered }, { since, trends }, settle) {
  const slots = new Map()
  let first = Infinity
  for (const row of rows.values()) {
    const slot = floor(row.t)
    first = Math.min(first, slot)
    if (!slots.has(slot)) slots.set(slot, empty())
    const b = slots.get(slot)
    addCounts(b, row)
    if (!since || !row.report) continue
    // Both SQLite boundaries are ISO milliseconds. Compare before grouping,
    // including when the two starts fall in the very same quarter hour.
    if (row.t < since) {
      if (row.report === '/api/played') b.earlier++
    } else if (row.t < trends) {
      if (row.report === '/api/played') b.pages++
      else b.sessions++
    }
  }
  // An interval can have complete traffic while either cutoff was unavailable.
  // Restoring a note later cannot retroactively establish report coverage.
  const split = { raceKnown: Number(Boolean(since)), trendsKnown: Number(Boolean(trends)) }
  const out = []
  for (let slot = first; slot <= completeTo; slot += QUARTER) {
    const end = slot + QUARTER
    const full = slot >= completeFrom && end + settle <= completeTo && covered(slot, end)
    if (full || slots.has(slot))
      out.push({ slot, full: Number(full), ...split, ...(slots.get(slot) ?? empty()) })
  }
  return out
}

function group(slots, day) {
  const days = new Map()
  for (const row of slots) {
    const key = day(row.slot)
    if (!days.has(key)) days.set(key, { day: key, full: 0, ...empty() })
    const d = days.get(key)
    d.full += row.full
    for (const k of counts) d[k] += row[k]
  }
  for (const d of days.values())
    d.partial = d.full * QUARTER !== startOf(nextDay(d.day), day) - startOf(d.day, day)
  return days
}

// Legacy daily rows can predate any log evidence. Keep positive observations,
// but require verified coverage for a zero or a whole-day claim.
export function historyFor(store, zone, now, length) {
  const day = dayOf(zone)
  const keys = recentDays(length, now, day)
  const daily = group(store.slots?.(startOf(keys[0], day), now) ?? [], day)
  const saved = new Map(store.load(zone, keys[0], keys.at(-1)).map((d) => [d.day, d]))
  // Node/ICU versions canonicalise the two India names differently.
  if (zone === 'Asia/Kolkata' || zone === 'Asia/Calcutta') {
    const alias = zone === 'Asia/Kolkata' ? 'Asia/Calcutta' : 'Asia/Kolkata'
    for (const d of store.load(alias, keys[0], keys.at(-1))) {
      if ((saved.get(d.day)?.requests ?? 0) < d.requests) saved.set(d.day, d)
    }
  }
  const history = []
  for (const key of keys) {
    const d = daily.get(key)
    const old = saved.get(key)
    if (old?.requests && (!d || old.requests > d.requests || old.visits > d.visits)) {
      history.push({ ...old, partial: true })
    } else if (d && (d.requests || !d.partial)) {
      const { full, earlier, pages, sessions, ...traffic } = d
      const match = old?.requests === d.requests && old.visits === d.visits
      history.push({
        ...traffic,
        visitors: match ? old.visitors : null,
        p50: match ? old.p50 : null,
        p95: match ? old.p95 : null,
      })
    }
  }
  return history
}

// The activity card remains anchored to the original cutoffs even after
// those dates leave the rolling traffic chart.
export function activityFor(store, zone) {
  const { since, trends } = store.boundaries()
  if (!since) return null
  const day = dayOf(zone)
  // Seven rolling days can touch eight dates, plus a margin for a clock change.
  const keys = recentDays(9, since - 1, day)
  const slots = store.slots(startOf(keys[0], day), trends ?? since)
  const days = group(slots, day)
  const verified = new Map(slots.filter((s) => s.full).map((s) => [s.slot, s]))
  function covered(from, to, metric) {
    for (let slot = floor(from); slot < to; slot += QUARTER) if (!verified.get(slot)?.[metric]) return false
    return true
  }
  const first = keys.findIndex((key) => days.get(key)?.earlier)
  const earlier =
    first < 0
      ? []
      : keys.slice(first).map((key, i) => {
          const d = days.get(key)
          const end = startOf(nextDay(key), day)
          const scanned = covered(startOf(key, day), Math.min(end, since), 'raceKnown')
          const partial = i === 0 || !scanned || end > since
          return { day: key, reports: d?.earlier || (scanned ? 0 : null), partial }
        })
  const gap = []
  if (trends) {
    for (const d of days.values()) {
      if (startOf(d.day, day) >= trends || startOf(nextDay(d.day), day) <= since) continue
      const from = Math.max(startOf(d.day, day), since)
      const to = Math.min(startOf(nextDay(d.day), day), trends)
      const partial = !covered(from, to, 'trendsKnown')
      if (!partial || d.pages || d.sessions)
        gap.push({
          day: d.day,
          pages: d.pages || (partial ? null : 0),
          sessions: d.sessions || (partial ? null : 0),
          partial,
        })
    }
  }
  return { since, trends, earlier, gap }
}
