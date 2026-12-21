// Monday 00:00 UTC. The epoch was a Thursday.
const DAY = 86400000
export function weekStart(now) {
  const day = Math.floor(now / DAY)
  return (day - ((day + 3) % 7)) * DAY
}
