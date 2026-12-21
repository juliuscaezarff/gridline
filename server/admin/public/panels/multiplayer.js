// Each stack counts a single unit (rooms, races, joins or connection events).
const groups = {
  Rooms: [
    ['Rooms created', [['created', 'Created', 'online']]],
    [
      'Race starts',
      [
        ['started', 'First race', 'online'],
        ['rematch', 'Rematch', 'players'],
      ],
    ],
    [
      'Lobby outcomes',
      [
        ['started', 'Started', 'practice'],
        ['abandoned', 'Abandoned', 'solo'],
      ],
    ],
    [
      'Time to first start',
      [
        ['wait.under1', '<1 min', 'practice'],
        ['wait.1-5', '1–5 min', 'online'],
        ['wait.5-15', '5–15 min', 'players'],
        ['wait.15plus', '15+ min', 'solo'],
      ],
    ],
  ],
  Joins: [
    [
      'Successful joins',
      [
        ['join.invite', 'Invite link', 'online'],
        ['join.code', 'Typed code', 'practice'],
        ['join.unknown', 'Unknown', 'players'],
      ],
    ],
    [
      'Failed joins',
      [
        ['fail.missing', 'Not found', 'solo'],
        ['fail.full', 'Full', 'players'],
        ['fail.started', 'Already started', 'online'],
        ['fail.other', 'Other', 'practice'],
      ],
    ],
  ],
  Grid: [
    [
      'Humans per race',
      [
        ['humans.1', '1 human', 'players'],
        ['humans.2', '2 humans', 'online'],
        ['humans.3-4', '3–4 humans', 'practice'],
        ['humans.5plus', '5+ humans', 'solo'],
      ],
    ],
    [
      'AI field at start',
      [
        ['ai', 'With AI', 'online'],
        ['human-only', 'Humans only', 'practice'],
      ],
    ],
  ],
  Reliability: [
    [
      'Connection events',
      [
        ['drop', 'Drops', 'solo'],
        ['resume', 'Resumes', 'practice'],
        ['expired', 'Expired seats', 'players'],
      ],
    ],
    ['Races finished', [['finished', 'Finished', 'practice']]],
  ],
}

export function render(body, data, kit, state) {
  if (!data?.series || !data.totals) {
    body.append(kit.note('Multiplayer stats are unavailable. Check the data volume and database.'))
    return
  }
  const { h, fmt, timeZone } = kit
  const { series, totals, now, since } = data
  const first = kit.dayKey(since, timeZone)
  const partialFirstDay = kit.dayKey(since - 1, timeZone) === first
  const today = kit.dayKey(now, timeZone)
  const daily = Object.fromEntries(
    Object.entries(series).map(([metric, rows]) => [metric, kit.byDay(metric, rows, timeZone)]),
  )
  const all = (key) => totals['multi.' + key] ?? 0
  const day = (key, date) => daily['multi.' + key]?.[date] ?? 0
  const joins = all('join.invite') + all('join.code') + all('join.unknown')
  const attempts = joins + all('fail.missing') + all('fail.full') + all('fail.started') + all('fail.other')
  const races = all('started') + all('rematch')
  const percent = (n, total) => (total ? Math.round((1000 * n) / total) / 10 : null)
  const tiles = kit.tiles([
    {
      id: 'rooms-today',
      label: 'Rooms today',
      value: day('created', today),
      detail: fmt(all('created')) + ' created all time',
    },
    {
      id: 'online-today',
      label: 'Multiplayer races today',
      value: day('started', today) + day('rematch', today),
      detail: fmt(races) + ' starts all time',
    },
    {
      id: 'join-rate',
      label: 'Join success rate',
      value: percent(joins, attempts),
      detail: `${fmt(joins)} of ${fmt(attempts)} attempts all time`,
    },
    {
      id: 'finish-rate',
      label: 'Finish rate',
      value: percent(all('finished'), races),
      detail: `${fmt(all('finished'))} of ${fmt(races)} races all time`,
    },
  ])
  for (const value of tiles.querySelectorAll('[data-stat$="-rate"] .value')) {
    if (value.dataset.value) value.append('%')
  }

  state.range ??= 7
  state.group ??= 'Rooms'
  const grid = h('div', { class: 'chart-grid' })
  function draw() {
    const keys = kit.lastDays(state.range, now, timeZone)
    grid.replaceChildren(
      ...groups[state.group].map(([title, fields]) => {
        const series = fields.map(([key, label, tone]) => ({ key, label, tone }))
        const days = keys.map((key) => ({
          key,
          tracked: key >= first,
          partial: key === first && partialFirstDay,
          values: Object.fromEntries(series.map((s) => [s.key, day(s.key, key)])),
        }))
        const counts = series.map(({ key, label, tone }) =>
          h(
            'tr',
            { 'data-metric': key },
            h(
              'th',
              { scope: 'row' },
              h('span', { class: 'swatch tone-' + tone, 'aria-hidden': 'true' }),
              label,
            ),
            h('td', { text: fmt(days.reduce((n, d) => n + (d.tracked ? d.values[key] : 0), 0)) }),
            h('td', { text: fmt(all(key)) }),
          ),
        )
        return h(
          'article',
          { class: 'chart-card' },
          h(
            'header',
            null,
            h('h3', { text: title }),
            series.length > 1 &&
              h(
                'p',
                { class: 'chart-sum' },
                h('b', { text: fmt(series.reduce((n, s) => n + all(s.key), 0)) }),
                ' all time',
              ),
          ),
          h(
            'table',
            { class: 'multi-counts', 'aria-label': title },
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                h('th', { scope: 'col', text: 'Category' }),
                h('th', { scope: 'col', text: state.range + ' days' }),
                h('th', { scope: 'col', text: 'All time' }),
              ),
            ),
            h('tbody', null, counts),
          ),
          kit.columns({ label: `${title} per day, last ${state.range} days`, series, days }),
        )
      }),
    )
  }
  draw()
  body.append(
    tiles,
    kit.note(
      `Tracking since ${kit.localTime(since)}. All-time totals start then. Earlier days are untracked.` +
        (partialFirstDay ? ' The first day is partial.' : ''),
    ),
    h(
      'div',
      { class: 'multi-controls' },
      kit.choice({
        label: 'Multiplayer breakdown',
        value: state.group,
        options: Object.keys(groups).map((label) => ({ label, value: label })),
        onChange(value) {
          state.group = value
          draw()
        },
      }),
      kit.choice({
        label: 'Multiplayer days shown',
        value: state.range,
        options: [
          { value: 7, label: '7 days' },
          { value: 30, label: '30 days' },
        ],
        onChange(value) {
          state.range = value
          draw()
        },
      }),
    ),
    grid,
  )
}
