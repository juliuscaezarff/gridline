// What is happening right now. Rooms and sockets come from server memory,
// players on the site from the game tabs' presence beats, and today's races
// and peaks from half-hour slots grouped into this device's day.

export function render(body, d, kit) {
  const { h, fmt } = kit
  const zone = kit.timeZone
  const today = kit.dayKey(d.now, zone)
  const [day] = kit.coverage(1, d.now, d.since, zone)
  const tracked = d.series != null && day.tracked
  const daily = (metric) =>
    tracked ? (kit.byDay(metric, d.series[metric], zone, d.since)[today] ?? 0) : null
  // The start of today's busiest half hour for a `peak.` metric.
  const busiest = (metric) => {
    let best = null
    for (const [start, value] of d.series?.[metric] ?? []) {
      const from = kit.observedStart(start, d.since)
      if (kit.dayKey(from, zone) === today && (!best || value > best[1]))
        best = [from, value, start + 1800000]
    }
    return best
  }
  // A number the tests and screen readers can find by name.
  const count = (id, value, label) =>
    h(
      'span',
      { class: 'count', 'data-count': id, 'data-value': value },
      h('b', { text: fmt(value) }),
      ` ${label}`,
    )
  const parts = (...items) => h('span', { class: 'parts' }, items)

  const open = d.rooms.lobby + d.rooms.racing + d.rooms.results
  const racesToday = tracked ? daily('races.solo') + daily('races.online') : null
  const recent = d.recent.solo + d.recent.online
  // The current count is part of today even before the next sample stores it.
  const peakNow = tracked ? Math.max(daily('peak.connections'), d.connected) : null
  const sitePeak = tracked ? Math.max(daily('peak.site'), d.site.total) : null
  const busy = busiest('peak.connections')
  const young = d.now - d.started < d.recentMinutes * 60000

  const recentPeriod = young
    ? `since restart at ${kit.time(d.started)}`
    : `in the last ${d.recentMinutes} min`
  const dayPeriod = !tracked
    ? 'Daily counts unavailable'
    : day.from != null
      ? 'From ' + kit.time(day.from)
      : kit.dayFull(today)
  body.append(
    h(
      'p',
      { class: 'live-status' },
      h('span', { class: 'live-dot', 'aria-hidden': 'true' }),
      'Refreshes every 10 seconds while visible',
    ),
    kit.tiles([
      {
        id: 'site',
        label: 'Active tabs',
        value: d.site.total,
        detail: [
          parts(count('site-solo', d.site.solo, 'solo'), count('site-online', d.site.online, 'multiplayer')),
          `Estimate · last ${d.window} seconds`,
        ],
      },
      {
        id: 'racing',
        label: 'Live races',
        value: d.rooms.racing,
        detail: [
          parts(count('drivers', d.drivers, d.drivers === 1 ? 'human driver' : 'human drivers')),
          d.held > 0 && parts(count('held', d.held, d.held === 1 ? 'seat held' : 'seats held')),
          'Multiplayer races and qualifying',
        ].filter(Boolean),
      },
      {
        id: 'connected',
        label: 'Connections',
        value: d.connected,
        detail: parts(
          count('people-lobby', d.people.lobby, 'in lobbies'),
          count('people-racing', d.people.racing, 'in races'),
          count('people-results', d.people.results, 'in results'),
        ),
      },
      {
        id: 'rooms',
        label: 'Open rooms',
        value: open,
        detail: parts(
          count('lobby', d.rooms.lobby, 'waiting'),
          count('rooms-racing', d.rooms.racing, 'racing'),
          count('results', d.rooms.results, 'in results'),
        ),
      },
    ]),
    h(
      'div',
      { class: 'live-day' },
      h('h3', null, 'Today', h('small', { text: dayPeriod })),
      kit.tiles([
        {
          id: 'started',
          label: 'Race starts',
          value: racesToday,
          detail: [
            parts(
              count('recent', recent, recentPeriod),
              h('span', { text: `(${fmt(d.recent.solo)} solo, ${fmt(d.recent.online)} multiplayer)` }),
            ),
          ],
        },
        {
          id: 'peak',
          label: 'Peak connections',
          value: peakNow,
          detail: tracked
            ? [
                parts(count('site-peak', sitePeak, sitePeak === 1 ? 'peak active tab' : 'peak active tabs')),
                busy &&
                  busy[1] >= peakNow &&
                  peakNow > 0 &&
                  `Peak interval · ${kit.time(busy[0])}–${kit.time(busy[2])}`,
              ].filter(Boolean)
            : 'Unavailable',
        },
      ]),
    ),
    h(
      'details',
      { class: 'definitions' },
      h('summary', { text: 'How live counts work' }),
      kit.note(
        'Active tabs include visible races and practice. Connections include players joining a room. Held seats allow drivers to reconnect. Race starts exclude practice.',
      ),
    ),
  )
}
