// Display one snapshot behind the server. Keep the playhead moving between
// uneven arrivals, but never invent future motion or interpolate across a reset.
export function snapshots(dt) {
  const queue = []
  let frame = 0

  function push(state) {
    const last = queue.at(-1)
    if (last && last.frame >= state.frame && !state.done) return
    if (!last || state.done || state.frame - frame > 0.25 / dt) {
      queue.length = 0
      frame = state.frame
    }
    queue.push(state)
  }

  function sample(elapsed) {
    const latest = queue.at(-1)
    // Gently catch up if several packets arrived together.
    const extra = Math.max(0, (latest.frame - frame) * dt - 0.05)
    frame = Math.min(latest.frame, frame + (elapsed / dt) * (1 + extra * 2))
    while (queue.length > 1 && queue[1].frame <= frame) queue.shift()
    const [a, b] = queue
    if (!b) return a
    const t = (frame - a.frame) / (b.frame - a.frame)
    const cars = b.cars.map((end) => {
      const start = a.cars.find((car) => car.id === end.id)
      if (
        !start ||
        end.ghost > start.ghost ||
        !!end.repair !== !!start.repair ||
        Math.abs(end.s - start.s) > 15 ||
        Math.abs(end.d - start.d) > 5
      )
        return end
      const pose = { ...end }
      for (const key of ['s', 'd', 'v', 'steer', 'throttle', 'brake', 'rpm']) {
        pose[key] = start[key] + t * (end[key] - start[key])
      }
      const angle = end.hdg - start.hdg
      pose.hdg = start.hdg + t * Math.atan2(Math.sin(angle), Math.cos(angle))
      return pose
    })
    return { ...b, cars }
  }
  return { push, sample }
}
