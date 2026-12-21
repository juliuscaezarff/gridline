// The CLI and these tiles use the same counters. Only recorded starts enter the race total.
export function render(body, { players, races, dailySince }, kit) {
  const { h, fmt, localTime, utcTime } = kit
  if (players == null && races == null) {
    body.append(kit.note('Counting is off. The server has no data volume, or the database is unavailable.'))
    return
  }
  const items = [{ id: 'players', label: 'Players', value: players, detail: 'All tracked browser profiles' }]
  function tiles() {
    const list = kit.tiles(items)
    // Leave room for locale-specific grouping separators as the counters grow.
    if (items.some(({ value }) => value >= 10000)) list.classList.add('wide')
    return list
  }
  if (!races) {
    body.append(tiles(), kit.note('Race counts are unavailable.'))
    return
  }

  const split = (solo, online) =>
    h(
      'span',
      { class: 'split' },
      h('span', null, h('b', null, fmt(solo)), ' solo'),
      h('span', null, h('b', null, fmt(online)), ' multiplayer'),
    )
  items.push(
    { id: 'races', label: 'Races', value: races.total, detail: split(races.solo, races.online) },
    {
      id: 'finishes',
      label: 'Finished',
      value: races.soloFinish + races.onlineFinish,
      detail: split(races.soloFinish, races.onlineFinish),
    },
    { id: 'practice', label: 'Practice sessions', value: races.practice, detail: 'Includes pit drills' },
  )
  const since = Date.parse(races.since)
  const date = localTime(since)
  body.append(
    tiles(),
    h(
      'p',
      { class: 'coverage', 'data-since': races.since },
      h(
        'span',
        null,
        'Race starts, finishes and practice since ',
        h('time', { datetime: races.since, title: utcTime(since) }, date),
      ),
      dailySince != null && h('span', null, 'Daily trends since ', h('b', null, localTime(dailySince))),
    ),
  )
}
