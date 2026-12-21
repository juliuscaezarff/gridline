// New players, races, finishes and practice per local day, from half-hour slots.
const charts = [
  {
    id: 'races',
    title: 'Race starts',
    series: [
      { key: 'races.solo', label: 'Solo', tone: 'solo' },
      { key: 'races.online', label: 'Multiplayer', tone: 'online' },
    ],
  },
  {
    id: 'players',
    title: 'New players',
    series: [{ key: 'players', label: 'New players', tone: 'players' }],
  },
  {
    id: 'finishes',
    title: 'Finishes',
    series: [
      { key: 'races.solo-finish', label: 'Solo', tone: 'solo' },
      { key: 'races.online-finish', label: 'Multiplayer', tone: 'online' },
    ],
  },
  {
    id: 'practice',
    title: 'Practice sessions',
    series: [{ key: 'races.practice', label: 'Practice', tone: 'practice' }],
  },
]

export function render(body, { now, since, series }, kit, state) {
  const { h, timeZone } = kit
  if (!series || !Number.isFinite(since) || since > now) {
    body.append(kit.note('Daily trends are unavailable.'))
    return
  }
  state.range ??= 14
  const daily = Object.fromEntries(
    Object.entries(series).map(([metric, rows]) => [metric, kit.byDay(metric, rows, timeZone, since)]),
  )
  const period = h('p', { class: 'period', 'aria-live': 'polite' })
  const grid = h('div', { class: 'chart-grid' })
  const gap = h('li', null, h('span', { class: 'gap-key' }), 'Not tracked')
  function draw() {
    const dates = kit.coverage(state.range, now, since, timeZone)
    const recorded = kit.period(dates)
    period.replaceChildren('Recorded ', h('b', { text: recorded }))
    gap.hidden = dates[0].tracked
    grid.replaceChildren(
      ...charts.map((chart) => {
        let sum = 0
        const days = dates.map((day) => {
          const values = {}
          for (const { key } of chart.series) {
            values[key] = day.tracked ? (daily[key]?.[day.key] ?? 0) : 0
            sum += values[key]
          }
          return { ...day, values }
        })
        return h(
          'article',
          { class: 'chart-card', 'data-chart': chart.id },
          h(
            'header',
            null,
            h('h3', { text: chart.title }),
            h('p', { class: 'chart-sum' }, h('b', { text: kit.fmt(sum) }), ' recorded'),
          ),
          kit.columns({
            label: `${chart.title} per day, recorded ${recorded}`,
            series: chart.series,
            days,
          }),
        )
      }),
    )
  }
  draw()
  body.append(
    h(
      'div',
      { class: 'range-row' },
      kit.choice({
        label: 'Days shown',
        value: state.range,
        options: [
          { value: 14, label: '14 days' },
          { value: 30, label: '30 days' },
        ],
        onChange(value) {
          state.range = value
          draw()
        },
      }),
      period,
    ),
    h(
      'ul',
      { class: 'day-key', 'aria-label': 'Day coverage' },
      gap,
      h('li', null, h('span', { class: 'partial-key' }), 'Partial day'),
      h('li', null, h('span', { class: 'zero-key' }), 'Zero'),
    ),
    grid,
  )
}
