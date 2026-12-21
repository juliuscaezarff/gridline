// How people play: share rows per category for one mode (solo, online or
// practice) and one range, from the half-hour mix counts.
const MODES = [
  { value: 'solo', label: 'Solo' },
  { value: 'online', label: 'Multiplayer' },
  { value: 'practice', label: 'Practice' },
]
const RANGES = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 0, label: 'All time' },
]
const TITLES = {
  difficulty: 'Difficulty',
  laps: 'Laps',
  qualifying: 'Qualifying',
  gearbox: 'Gearbox',
  input: 'Controls',
  device: 'Device',
}
const LABELS = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  hard: 'Hard',
  1: '1 lap',
  3: '3 laps',
  5: '5 laps',
  on: 'One flying lap',
  off: 'Off',
  manual: 'Manual',
  automatic: 'Automatic',
  keyboard: 'Keyboard',
  controller: 'Controller',
  touch: 'Touch',
  mobile: 'Mobile',
  tablet: 'Tablet',
  desktop: 'Desktop',
  unknown: 'Unknown',
  other: 'Other',
}
const EXTRA = ['unknown', 'other']
const UNITS = { race: 'Races', driver: 'Drivers', session: 'Sessions' }

const plural = (kit, n, word) => `${kit.fmt(n)} ${word}${n === 1 ? '' : 's'}`
function percent(n, total) {
  if (!total) return '—'
  const share = (n / total) * 100
  return n && share < 1 ? '<1%' : `${Math.round(share)}%`
}

export function render(body, data, kit, state) {
  const { now, since, totals, series, modes, values, race } = data
  if (!series && !totals) {
    body.append(kit.note('Gameplay mix is unavailable.'))
    return
  }
  state.mode ??= 'solo'
  state.range ??= 30
  const { h } = kit
  const zone = kit.timeZone
  const start = since ? Date.parse(since) : NaN
  const known = Number.isFinite(start) && start <= now
  const daily = {}
  const earlier = new Set()
  for (const [metric, rows] of Object.entries(series ?? {})) {
    daily[metric] = kit.byDay(metric, rows, zone, known ? start : null)
    // The optional tracking note may have been saved after the first starts.
    // Keep those counts without claiming coverage for the intervening dates.
    if (known) {
      for (const [slot, n] of rows) {
        if (kit.observedStart(slot, start) >= start) break
        if (n) earlier.add(metric.split('.')[1] + ':' + kit.dayKey(slot, zone))
      }
    }
  }
  const view = h('div', { class: 'mix-view' })
  // Show the local cutoff once with its offset at that instant (including DST).
  const offset = new Intl.DateTimeFormat('en', { timeZoneName: 'longOffset' })
  const sinceText = known
    ? `Tracked since ${kit.dayFull(kit.dayKey(start, zone))} ${kit.time(start)} ${offset
        .formatToParts(start)
        .find((p) => p.type === 'timeZoneName')
        .value.replace('GMT', 'UTC')}`
    : 'Tracking start unknown'

  const name = (mode, dimension, value) => `mix.${mode}.${dimension}.${value}`
  function count(metric, days) {
    if (!days) return totals?.[metric] ?? 0
    return days.reduce((sum, day) => sum + (daily[metric]?.[day] ?? 0), 0)
  }
  // Listed values always show; unknown and other only when they hold counts.
  function shown(mode, dimension, days) {
    return [...values[dimension], ...EXTRA.filter((v) => count(name(mode, dimension, v), days) > 0)]
  }
  const total = (mode, dimension, days) =>
    [...values[dimension], ...EXTRA].reduce((sum, v) => sum + count(name(mode, dimension, v), days), 0)
  function unit(mode, dimension) {
    if (mode === 'practice') return 'session'
    return mode === 'online' && !race.includes(dimension) ? 'driver' : 'race'
  }

  function share(mode, dimension, value, days, all) {
    const n = count(name(mode, dimension, value), days)
    const bar = h('span', {
      class: `share-bar tone-${EXTRA.includes(value) ? 'none' : mode}${n ? '' : ' empty'}`,
    })
    bar.style.width = all ? `${(n / all) * 100}%` : '0'
    return h(
      'li',
      {
        class: 'share',
        'data-metric': name(mode, dimension, value),
        'data-count': n,
      },
      h('span', { class: 'share-label', text: LABELS[value] ?? value }),
      h(
        'span',
        { class: 'share-value' },
        h('b', { text: kit.fmt(n) }),
        ' ',
        h('span', { class: 'share-pct', text: percent(n, all) }),
      ),
      h('span', { class: 'share-track', 'aria-hidden': 'true' }, bar),
    )
  }

  // Each tracked day's shares, newest first. All time shows the last 30 days.
  function perDay(mode, dimension, list, dates, label) {
    if (!series) return null
    const keys = dates.filter((day) => day.tracked || total(mode, dimension, [day.key]))
    if (!keys.length) return null
    const rows = keys.reverse().map((day) => {
      const one = [day.key]
      const all = total(mode, dimension, one)
      return h(
        'tr',
        { 'data-day': day.key },
        h(
          'th',
          { scope: 'row' },
          kit.dayFull(day.key),
          !day.tracked || earlier.has(mode + ':' + day.key)
            ? h('small', { text: 'Coverage unknown' })
            : day.partial && h('small', { text: kit.dayStatus(day) }),
        ),
        list.map((v) => h('td', { text: percent(count(name(mode, dimension, v), one), all) })),
        h('td', { text: kit.fmt(all) }),
      )
    })
    return h(
      'details',
      { class: 'table-view mix-days' },
      h('summary', { text: state.range ? 'By day' : 'By day · up to 30 days' }),
      h(
        'div',
        { class: 'mix-scroll', tabindex: 0, role: 'region', 'aria-label': TITLES[dimension] + ' by day' },
        h(
          'table',
          null,
          h('caption', {
            class: 'visually-hidden',
            text: `${TITLES[dimension]} share per day, ${label}`,
          }),
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', { scope: 'col', text: 'Day' }),
              list.map((v) => h('th', { scope: 'col', text: LABELS[v] ?? v })),
              h('th', { scope: 'col', text: UNITS[unit(mode, dimension)] }),
            ),
          ),
          h('tbody', null, rows),
        ),
      ),
    )
  }

  function draw() {
    const mode = state.mode
    const dates = kit.coverage(state.range || 30, now, start, zone)
    const days = state.range ? dates.map((d) => d.key) : null
    const hasEarlier = dates.some((d) => earlier.has(mode + ':' + d.key))
    const entireRange = days && known && dates[0].key > kit.dayKey(start, zone)
    const period = entireRange ? kit.period(dates) : sinceText
    if (days ? !series : !totals) {
      view.replaceChildren(kit.note('Counts for this range are unavailable. Try refreshing the panel.'))
      return
    }
    const dimensions = modes[mode]
    const races = total(mode, 'difficulty', days)
    const drivers = total(mode, 'gearbox', days)
    const label = MODES.find((m) => m.value === mode).label
    const counted =
      mode === 'practice'
        ? plural(kit, races, 'session')
        : mode === 'online'
          ? `${plural(kit, races, 'race')} · ${plural(kit, drivers, 'driver')}`
          : plural(kit, races, 'race')
    const summary = h(
      'p',
      { class: 'mix-summary', 'data-mode': mode, 'data-starts': races },
      h('b', { text: `${label} · ${!known && !races ? 'No data' : counted}` }),
      entireRange && h('span', { text: period }),
      h('span', { 'data-since': since ?? '', title: known ? kit.utcTime(start) : null, text: sinceText }),
      hasEarlier && h('span', { text: 'Earlier coverage unknown' }),
    )
    if (!races) {
      view.replaceChildren(
        summary,
        kit.note(
          !known
            ? 'Coverage is unavailable for this range.'
            : mode === 'practice'
              ? 'No practice sessions recorded in this period.'
              : `No ${label.toLowerCase()} races recorded in this period.`,
        ),
      )
      return
    }
    const cards = dimensions.map((dimension) => {
      const all = total(mode, dimension, days)
      const list = shown(mode, dimension, days)
      return h(
        'article',
        { class: 'mix-card', 'data-dimension': dimension },
        h(
          'header',
          null,
          h('h3', { text: TITLES[dimension] }),
          h(
            'p',
            { class: 'chart-sum' },
            h('b', { text: kit.fmt(all) }),
            ` ${unit(mode, dimension)}${all === 1 ? '' : 's'}`,
          ),
        ),
        h(
          'ol',
          { class: 'shares', 'aria-label': `${TITLES[dimension]}, ${label.toLowerCase()}, ${period}` },
          list.map((value) => share(mode, dimension, value, days, all)),
        ),
        perDay(mode, dimension, list, dates, label),
      )
    })
    view.replaceChildren(summary, h('div', { class: 'mix-grid' }, cards))
  }

  draw()
  body.append(
    h(
      'div',
      { class: 'mix-controls' },
      kit.choice({
        label: 'Mode',
        value: state.mode,
        options: MODES,
        onChange(value) {
          state.mode = value
          draw()
        },
      }),
      kit.choice({
        label: 'Range',
        value: state.range,
        options: RANGES,
        onChange(value) {
          state.range = value
          draw()
        },
      }),
    ),
    view,
    h(
      'details',
      { class: 'definitions' },
      h('summary', { text: 'How starts are counted' }),
      kit.note(
        'Multiplayer races count once. Gearbox, controls and device count each human driver at the start. Unknown means a missing value. Other means an unrecognized value.',
      ),
    ),
  )
}
