// A stationary car in the garage. None of these controls are registered as
// driving inputs, and a race never calls the presentation camera.
const shots = {
  Car: [0, 0.46, -0.12, -0.93, 0.125, 0, 0, 1],
  Nose: [0, 0.27, -2.02, -0.55, 0.53, 2.91, 1.27, 0],
  Wheels: [-0.81, 0.36, -1.78, -1.19, 0.12, 1.54, 0.96, 0],
  Side: [-0.52, 0.52, 0.34, -1.52, 0.09, 3.25, 1.17, 0],
  Helmet: [0, 0.765, 0.059, -0.865, 0.789, 1.27, 0.74, 0],
  Rear: [0, 0.55, 2.08, -2.91, 0.164, 2.53, 1.25, 0],
}
export const angles = Object.keys(shots)
const bound = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const tau = 2 * Math.PI
export function inspectionControls(canvas, active, reducedMotion) {
  const fingers = new Map()
  let current = [...shots.Car],
    selection = 'Car',
    transition = null,
    zoom = 1
  const preview = () => {
    if (transition) {
      const elapsed = bound((performance.now() - transition.time) / 385, 0, 1)
      const t = elapsed * elapsed * (3 - 2 * elapsed)
      current = transition.from.map((v, i) => v + (transition.to[i] - v) * t)
      zoom = transition.zoom + (1 - transition.zoom) * t
      if (elapsed === 1) transition = null
    }
    return { pose: current, zoom }
  }
  const select = (name, instant = false) => {
    const next = [...shots[name]]
    if (name === 'Car' && innerWidth < innerHeight) {
      next[3] = -0.52
      next[4] = 0.29
    }
    selection = name
    if (instant || reducedMotion) {
      current = next
      transition = null
      zoom = 1
    } else {
      // Take the shortest route around the car when crossing the rear.
      next[3] += tau * Math.round((current[3] - next[3]) / tau)
      transition = { from: [...current], to: next, time: performance.now(), zoom }
    }
  }
  function changeZoom(amount) {
    transition = null
    zoom = bound(zoom * amount, 0.72, 3.25)
  }
  const rotate = (x, y) => {
    transition = null
    current[3] += x
    current[4] = bound(current[4] + y, 0.011, 1.565)
  }
  const gap = () => {
    const [a, b] = fingers.values()
    return Math.max(8, Math.hypot(a.x - b.x, a.y - b.y))
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!active() || fingers.size >= 2) return
    canvas.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  })
  canvas.addEventListener('pointermove', (e) => {
    const old = fingers.get(e.pointerId)
    if (!old || !active()) return
    const before = fingers.size === 2 ? gap() : 0
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (before) changeZoom(gap() / before)
    else rotate(((e.clientX - old.x) * 5) / innerWidth, ((e.clientY - old.y) * 2.6) / innerHeight)
  })
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(event, (e) => fingers.delete(e.pointerId))
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!active()) return
      e.preventDefault()
      changeZoom(Math.exp(-bound(e.deltaY * (e.deltaMode === 1 ? 14 : 1), -160, 160) * 0.002))
    },
    { passive: false },
  )
  function key(code) {
    switch (code) {
      case 'ArrowLeft':
        rotate(-0.115, 0)
        break
      case 'ArrowRight':
        rotate(0.115, 0)
        break
      case 'ArrowDown':
        rotate(0, -0.085)
        break
      case 'ArrowUp':
        rotate(0, 0.085)
        break
      case 'Equal':
      case 'NumpadAdd':
        changeZoom(1.16)
        break
      case 'Minus':
      case 'NumpadSubtract':
        changeZoom(1 / 1.16)
        break
      default:
        return false
    }
    return true
  }
  return {
    preview,
    select,
    rotate,
    changeZoom,
    key,
    get shot() {
      return selection
    },
    clear: () => fingers.clear(),
  }
}

// Approximate the silhouette at the wing tips, tyres, camera bar and diffuser.
// Measuring the projection keeps the car inside the clear area as the player
// orbits, even with a tall phone or ultrawide desktop.
const hull = [
  [1, 0, -2.74],
  [1, 0.27, -2.42],
  [1, 0.03, -1.89],
  [1, 0.74, -1.86],
  [1, 0.74, -1.62],
  [0.32, 0.72, -0.6],
  [0.25, 1.13, 0.31],
  [0.17, 1.12, 0.55],
  [0.99, 0.73, 1.76],
  [0.99, 0.64, 2.05],
  [0.99, 0, 1.94],
  [0.61, 0.96, 2.53],
  [0.6, 0.08, 2.52],
]
export function positionInspection(camera, target, player, view, width, height) {
  const [x, y, z, a, p, frameWidth, frameHeight, full] = view.pose
  const radius = 6.85,
    sa = Math.sin(a),
    ca = Math.cos(a),
    sp = Math.sin(p),
    cp = Math.cos(p)
  const aspect = width / height
  target.set(x, y, z).applyQuaternion(player.quaternion).add(player.position)
  camera.position
    .set(radius * sa * cp, radius * sp, -radius * ca * cp)
    .applyQuaternion(player.quaternion)
    .add(target)
  const clearHeight = height < 490 ? 0.61 : 0.684
  let field = Math.max(frameWidth / aspect, frameHeight / clearHeight),
    dx = 0,
    dy = 0
  if (full > 0) {
    let left = Infinity,
      right = -Infinity,
      low = Infinity,
      high = -Infinity
    for (const [rx, h, d] of hull)
      for (const sign of [-1, 1]) {
        const lateral = rx * sign - x,
          vertical = h - y,
          forward = d - z
        const along = sa * lateral - ca * forward
        const k = radius / (radius - cp * along - sp * vertical)
        const u = (-ca * lateral - sa * forward) * k,
          v = (vertical * cp - along * sp) * k
        left = Math.min(left, u)
        right = Math.max(right, u)
        low = Math.min(low, v)
        high = Math.max(high, v)
      }
    field += full * Math.max((right - left) / (0.9 * aspect), (high - low) / clearHeight)
    dx = full * (left + right) * 0.5
    dy = full * (low + high) * 0.5
  }
  // Smoothly blend the full-car fit with the framing of a close-up.
  field = field / view.zoom
  camera.fov = (Math.atan(field / (2 * radius)) * 360) / Math.PI
  camera.setViewOffset(width, height, (dx * height) / field, (-dy / field + 0.024) * height, width, height)
}
