// Group half-hour UTC slots into the viewer's calendar days. Pure functions,
// shared by the browser panels and the unit tests.
const formats = new Map()

function parts(ms, timeZone) {
  let format = formats.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hourCycle: 'h23',
    })
    formats.set(timeZone, format)
  }
  return Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, p.value]))
}

// `YYYY-MM-DD` for the calendar day that contains `ms` in `timeZone`.
export function dayKey(ms, timeZone) {
  const { year, month, day } = parts(ms, timeZone)
  return `${year}-${month}-${day}`
}

// The last `count` calendar days in `timeZone`, oldest first, ending today.
export function lastDays(count, now, timeZone) {
  const [y, m, d] = dayKey(now, timeZone).split('-').map(Number)
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(y, m - 1, d - (count - 1 - i))).toISOString().slice(0, 10),
  )
}

export const isPeak = (metric) => metric.startsWith('peak.')

// In a quarter-hour zone the rollout slot can straddle local midnight.
// Only this one slot has a known lower bound inside it. Older observations
// can predate an optional tracking note and must keep their own dates.
export const observedStart = (start, since) => (start < since && since < start + 30 * 60000 ? since : start)

// { day: total } for one metric's [[slotStartMs, total], ...] rows. A slot
// belongs to the day of its earliest possible event. Counts add up; `peak.` metrics keep
// the highest slot.
export function byDay(metric, rows, timeZone, since) {
  const days = {}
  const peak = isPeak(metric)
  for (const [start, total] of rows ?? []) {
    const key = dayKey(observedStart(start, since), timeZone)
    days[key] = peak ? Math.max(days[key] ?? 0, total) : (days[key] ?? 0) + total
  }
  return days
}

// A calendar boundary, including the first day of a range, isn't necessarily
// 24 hours after the last. Compare adjacent instants to recognise local midnight.
export function coverage(count, now, since, zone) {
  const known = Number.isFinite(since) && since <= now
  const first = known ? dayKey(since, zone) : null
  const keys = lastDays(count, now, zone)
  return keys.map((key) => {
    const tracked = known && key >= first
    const from = key === first && dayKey(since - 1, zone) === key ? since : null
    const to = tracked && key === keys.at(-1) ? now : null
    return { key, tracked, from, to, partial: from != null || to != null }
  })
}
