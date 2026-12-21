// Intervals are callback entry to callback entry, including the wait after
// the last draw. The submission time can include driver back pressure.
export function frameStats(samples) {
  const times = (field) => {
    const sorted = samples.map((s) => s[field]).sort((a, b) => a - b)
    const n = sorted.length
    const median = (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2
    return { median, p95: sorted[Math.ceil(n * 0.95) - 1] }
  }
  const mean = (field) => samples.reduce((sum, s) => sum + s[field], 0) / samples.length
  return {
    frames: samples.length,
    fps: 1000 / mean('intervalMs'),
    intervalMs: times('intervalMs'),
    over20ms: samples.filter((s) => s.intervalMs > 20).length,
    over30HzBudget: samples.filter((s) => s.intervalMs > 1000 / 30).length,
    submitMs: times('submitMs'),
    gpuMs: samples.every((s) => Number.isFinite(s.gpuMs) && s.gpuMs > 0) ? times('gpuMs') : null,
    meanCalls: mean('calls'),
    meanTriangles: mean('triangles'),
  }
}

// Separate cold scene setup from the first menu and first eight-car draw.
// Observe completion on the next animation callback after the fence signals.
// These waits run outside the continuous driving measurement.
export async function firstFrames() {
  const { scene, race, grid, entry, loadMs, performanceMode } = window.testWorld
  const gl = scene.renderer.getContext()
  const canvas = scene.renderer.domElement
  let writes = 0
  const observer = new MutationObserver((changes) => (writes += changes.length))
  observer.observe(canvas, { attributeFilter: ['width', 'height'] })
  async function draw(args) {
    writes = 0
    const start = performance.now()
    scene.draw({ driver: 0, dt: 0, time: 0, performanceMode, ...args })
    const submitMs = performance.now() - start
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    let status
    do {
      await new Promise(requestAnimationFrame)
      status = gl.clientWaitSync(fence, 0, 0)
      if (status === gl.WAIT_FAILED || performance.now() - start > 30000) throw Error('Startup fence failed')
    } while (status === gl.TIMEOUT_EXPIRED)
    gl.deleteSync(fence)
    return { submitMs, observedMs: performance.now() - start, canvasWrites: writes }
  }
  const menu = await draw({ car: null })
  const line = grid([entry('p')], true)
  line.splice(3, 0, line.shift())
  const { cars } = race(line, 1)
  const firstGrid = await draw({ car: cars[3], cars, lights: 5 })
  observer.disconnect()
  return { loadMs, menu, firstGrid }
}

// Runs inside the intercepted page. Advance by one fixed simulation step per
// draw on both revisions, independent of the browser's actual refresh rate.
export async function replay({
  kind,
  frames,
  warmup,
  gpuTimer = false,
  checkSwitch = false,
  performanceMode = window.testWorld.performanceMode,
}) {
  const { scene, race, grid, entry, gearInfo, hud, telemetry } = window.testWorld
  const { renderer, draw, camera } = scene
  const { info } = renderer
  const gl = renderer.getContext()
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const name = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
  // Timer queries can change driver scheduling. Keep the normal pacing run
  // free of queries, and collect driver timings in a separate diagnostic run.
  const timer = gpuTimer && gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const queries = []
  const samples = []
  const solo = kind === 'solo'
  const line = grid([entry('p')], !solo)
  if (!solo) line.splice(3, 0, line.shift())
  const state = race(line, solo ? Infinity : 1)
  const car = state.cars.find((c) => c.id === 'p')
  for (const c of state.cars) {
    Object.assign(c, { v: 49, gear: gearInfo(49).gear, start: 'away', throttle: 0.8, lap: 1 })
  }
  car.d = 2.65
  document.querySelector('#app').innerHTML = hud(true)
  const wide = innerWidth / innerHeight < 1.35
  document.querySelector('#hud').classList.toggle('reflect', wide)
  const virtualMirror = wide ? document.querySelector('#mirror').getBoundingClientRect() : null
  if (wide && !virtualMirror.width) throw Error('Missing wide mirror')
  function step(i, mode = performanceMode) {
    state.tick = 360 + i
    for (const c of state.cars) c.s = -58 + (49 * i) / 60 + 7 * (car.i - c.i)
    if (i % 2 === 0 || i === -warmup) telemetry(state, car, solo, false)
    draw({
      driver: car.driver,
      car,
      performanceMode: mode,
      cars: state.cars,
      dt: 1 / 60,
      time: state.tick / 60,
      virtualMirror,
    })
  }

  // Inspect the actual main pass once. The last pass alone can be a single
  // fullscreen triangle or the wide mirror and would miss most of the work.
  // Prime the opposite resolution on this very car at the same position.
  // One step later the ordinary mirror refresh is not due yet. Getting the
  // rear target below requires the cut itself to trigger a fresh rear view.
  if (checkSwitch) step(-warmup, !performanceMode)
  const render = renderer.render
  let mainTarget, samplesPerPixel, rearBuffer, shutter
  renderer.render = function (world, view) {
    if (view === camera) {
      mainTarget = renderer.getRenderTarget()
      samplesPerPixel = gl.getParameter(gl.SAMPLES)
    }
    if (view !== camera && view.isPerspectiveCamera) {
      const rear = renderer.getRenderTarget()
      rearBuffer = [rear.width, rear.height]
    }
    if (world.material?.uniforms?.shutter) shutter = world.material.uniforms.shutter.value
    return render.call(this, world, view)
  }
  step(-warmup)
  renderer.render = render
  if (mainTarget === undefined) throw Error('Missing main camera')
  if (checkSwitch && mainTarget && shutter !== 0) throw Error('Stale shutter on resolution change')
  await document.fonts.ready
  const next = () => new Promise(requestAnimationFrame)
  for (let i = 1 - warmup; i < 0; i++) {
    await next()
    step(i)
  }
  const buffer = [gl.drawingBufferWidth, gl.drawingBufferHeight]
  const metadata = {
    renderer: name,
    device: /swiftshader|llvmpipe|softpipe|software|lavapipe|warp|basic render driver/i.test(name)
      ? 'software'
      : debug
        ? 'reported adapter'
        : 'unknown',
    version: gl.getParameter(gl.VERSION),
    viewport: [innerWidth, innerHeight],
    coarse: matchMedia('(pointer:coarse)').matches,
    dpr: devicePixelRatio,
    buffer,
    mainBuffer: mainTarget ? [mainTarget.width, mainTarget.height] : buffer,
    scale: renderer.getPixelRatio(),
    hdr: !!mainTarget,
    requestedSamples: mainTarget?.samples ?? null,
    samplesPerPixel,
    shadowSize: renderer.shadowMap.enabled
      ? scene.scene.children.find((light) => light.castShadow && light.shadow)?.shadow.mapSize.toArray()
      : null,
    rearBuffer,
    wideMirror: wide,
    hud: document.querySelector('#hud').checkVisibility() && !!document.querySelector('#speed').textContent,
    cars: scene.scene.children.filter((m) => m.visible && m.name.startsWith('Formula ')).length,
    timer: !!timer,
  }
  const autoReset = info.autoReset
  info.autoReset = false
  if (timer) gl.getParameter(timer.GPU_DISJOINT_EXT)
  await next()
  let start = performance.now()
  for (let i = 0; i < frames; i++) {
    if (document.hidden) throw Error('Benchmark page was backgrounded')
    info.reset()
    if (timer) {
      const query = gl.createQuery()
      queries.push(query)
      gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
    }
    step(i)
    if (timer) gl.endQuery(timer.TIME_ELAPSED_EXT)
    const submitMs = performance.now() - start
    const { calls, triangles } = info.render
    await next()
    const end = performance.now()
    samples.push({ intervalMs: end - start, submitMs, calls, triangles })
    start = end
  }
  info.autoReset = autoReset
  // Never wait on or read the GPU inside the timed loop. Discard the whole
  // batch if the clock changed or a query is still pending after the grace period.
  if (timer) {
    const ready = () => gl.getQueryParameter(queries.at(-1), gl.QUERY_RESULT_AVAILABLE)
    for (let i = 0; i < 12 && !ready(); i++) await next()
    if (ready() && !gl.getParameter(timer.GPU_DISJOINT_EXT)) {
      queries.forEach((q, i) => (samples[i].gpuMs = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6))
    }
    for (const query of queries) gl.deleteQuery(query)
  }
  if (gl.isContextLost()) throw Error('WebGL context lost')
  return { metadata, samples }
}
