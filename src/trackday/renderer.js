import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { defaultCircuit, getCircuit } from '../circuits/registry.js'
import { corners } from '../sim/damage.js'
import { viewSize } from '../scene/optics.js'
import { carById } from './roster.js'
import { vehicle, lensTexture, place, traffic } from './vehicle.js'
import { driverView, garageView } from './views.js'
import { release, workshop } from './stages.js'

const displayBounds = new T.Box3(new T.Vector3(-0.9, 0, -2), new T.Vector3(0.9, 1.55, 2))

export function createRenderer(canvas) {
  const mobile = matchMedia('(pointer: coarse)').matches
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  const camera = new T.PerspectiveCamera(42, 1, 0.1, 1400)
  const size = viewSize(renderer, mobile)
  const inspection = garageView(camera)
  const drive = driverView(camera)
  const glow = lensTexture()
  const loader = new GLTFLoader()
  const assets = new Map(),
    seats = new Map()
  const display = Symbol()
  let bay,
    track,
    warmup,
    trackCircuit,
    trackLoading,
    trackGeneration = 0,
    disposed = false
  let slow = 0,
    reduced = false
  let lastTick, lastDriver, lastGhost

  function prepareTrack(circuit) {
    if (trackCircuit !== circuit) {
      trackGeneration++
      clearTimeout(warmup)
      for (const [id, rig] of seats) {
        if (id !== display) {
          rig.dispose()
          seats.delete(id)
        }
      }
      track?.dispose()
      track = trackLoading = null
      trackCircuit = circuit
      lastDriver = undefined
    }
    if (!track && !trackLoading) {
      const generation = trackGeneration
      trackLoading = circuit
        .loadTrackdayStage()
        .then((create) => {
          if (disposed || generation !== trackGeneration) return
          track = create(mobile, camera, circuit)
        })
        .catch((error) => {
          if (!disposed && generation === trackGeneration) {
            trackLoading = null
            console.warn('Circuit unavailable', error)
          }
        })
    }
    return track
  }

  function resize(dt = 0) {
    if (disposed || !canvas.clientWidth || !canvas.clientHeight) return false
    if (mobile && dt > 0) {
      slow = T.MathUtils.clamp(slow + (dt > 0.036 ? 1 : dt < 0.023 ? -0.3 : 0), 0, 40)
      if (slow === 40 || slow === 0) reduced = slow === 40
    }
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    size(w, h, devicePixelRatio, reduced)
    camera.aspect = w / h
    return true
  }

  // Load each roster entry once. Only the next synchronous draw decides
  // which templates to attach, so late arrivals cannot change a selection.
  function template(carId, far) {
    const car = carById(carId)
    let asset = assets.get(carId)
    if (!asset) {
      asset = { color: car.color, retry: 0 }
      assets.set(carId, asset)
    }
    if (!far && !asset.model && performance.now() >= asset.retry) {
      asset.retry = Infinity
      loader
        .loadAsync(car.model)
        .then(({ scene }) => {
          if (disposed) return release(scene)
          asset.bounds = new T.Box3().setFromObject(scene, true)
          if (asset.bounds.isEmpty() || corners.some((corner) => !scene.getObjectByName('Wheel' + corner))) {
            release(scene)
            throw Error('Incomplete road car')
          }
          asset.model = scene
        })
        .catch((error) => {
          if (!disposed) console.warn('Road car unavailable', car.id, error)
          asset.retry = performance.now() + 30000
        })
    }
    return asset
  }

  function seat(id, asset, scene, far = false) {
    const source = far || !asset.model ? (asset.distant ??= traffic(asset.color)) : asset.model
    let rig = seats.get(id)
    if (rig?.source !== source) {
      rig?.dispose()
      rig = vehicle(source, glow, source === asset.distant)
      seats.set(id, rig)
      scene.add(rig.root)
    }
    rig.root.visible = true
    return rig
  }

  function removeUnused() {
    for (const [id, rig] of seats) {
      if (!rig.root.visible) {
        rig.dispose()
        seats.delete(id)
      }
    }
  }

  function garage(choice, dt) {
    if (!resize(dt)) return
    if (lastDriver !== undefined) {
      track.clear()
      lastDriver = undefined
    }
    const asset = template(choice.carId)
    bay ??= workshop(renderer, mobile, loader)
    for (const rig of seats.values()) rig.root.visible = false
    if (asset.model) seat(display, asset, bay.display).update(choice, false, 0)
    bay.status(asset.model ? '' : asset.retry === Infinity ? 'Loading car…' : 'Car model unavailable')
    removeUnused()
    inspection.position(asset.model ? asset.bounds : displayBounds)
    renderer.render(bay.scene, camera)
    if (!track && !warmup && asset.model) {
      warmup = setTimeout(() => {
        prepareTrack(defaultCircuit)
      }, 350)
    }
  }

  function render(state, you, view, dt, { showLine = true } = {}) {
    const circuit = getCircuit(state.circuitId ?? defaultCircuit.id)
    const { LENGTH, wrap } = circuit.track
    const player = state.cars.find((car) => car.id === you)
    if (!player || !resize(dt)) return
    if (!prepareTrack(circuit)) {
      // Start car downloads even when the circuit stage is still loading.
      for (const car of state.cars) template(car.carId, false)
      return
    }
    // Online snapshots replace every car object. Use the race clock and
    // the start of ghosting to distinguish rematches and completed repairs.
    const cut = lastDriver !== you || state.tick < lastTick || player.ghost > lastGhost
    if (cut) track.clear()
    lastDriver = you
    lastTick = state.tick
    lastGhost = player.ghost
    for (const rig of seats.values()) rig.root.visible = false
    for (const car of state.cars) {
      const local = car.id === you
      const gap = Math.abs(wrap(car.s - player.s + LENGTH / 2) - LENGTH / 2)
      if (!local && (car.dnf || gap > 320)) continue
      const far = gap > (mobile ? 65 : 105)
      const asset = template(car.carId, far)
      const rig = seat(car.id, asset, track.scene, far)
      const inside = local && view !== 'chase'
      rig.update(car, inside, dt)
      place(rig.root, car, circuit)
      if (!far) track.fx.vehicle(rig.root, car, dt, asset.color, rig.hubs)
    }
    const driver = seats.get(you)
    const hit = drive(driver, player, view, cut ? 0 : dt, reducedMotion.matches, circuit)
    track.update(driver.root, player, state, showLine, dt, hit)
    removeUnused()
    renderer.render(track.scene, camera)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    trackGeneration++
    clearTimeout(warmup)
    for (const rig of seats.values()) rig.dispose()
    seats.clear()
    glow.dispose()
    bay?.dispose()
    track?.dispose()
    bay = track = null
    for (const { model, distant } of assets.values()) {
      if (model) release(model)
      if (distant) release(distant)
    }
    assets.clear()
    renderer.dispose()
  }
  return { garage, orbit: inspection.orbit, zoom: inspection.zoom, render, resize, dispose }
}
