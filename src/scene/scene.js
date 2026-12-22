import * as T from 'three'
import { defaultCircuit } from '../circuits/registry.js'
import { createCar } from '../car/car.js'
import { daylight, daylightDirection } from './daylight.js'
import { positionInspection } from './showroom.js'
import { createGarageStage } from './garage-stage.js'
import { optics, orderScenery, viewSize } from './optics.js'
import { mirrors } from './mirrors.js'
import { createRacingLine } from './racing-line.js'
import { effects } from './effects.js'
import { drivers } from '../race/roster.js'
const V = T.Vector3
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
const mobile = matchMedia('(pointer:coarse)').matches
// Give input and progress UI a chance to paint between geometry batches.
const yieldToMenu = () => globalThis.scheduler?.yield?.() ?? new Promise((done) => setTimeout(done, 0))

export async function makeScene(canvas, circuit = defaultCircuit) {
  const { locate, sample, wrap, LENGTH } = circuit.track
  const { teamOf, boxDistance, occupied } = circuit.pitlane
  const { addRoad, park, raceDay, addVenue, pitVisuals, createPitCrew, pitMotion } =
    await circuit.loadScenery()
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.99
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(38, 1, 0.05, 1400)
  const load = new T.TextureLoader()
  // Three renders an unloaded cutout as transparent. Slow or missing
  // scenery can fill in later without holding the driver at the menu.
  const scenery = new T.TextureLoader().setPriority('low')
  const textures = circuit.textures
  const crowd = scenery.load(textures.crowd)
  const staff = scenery.load(textures.staff)
  const trees = scenery.load(textures.trees)
  const [sky, road, norm, grit, grass, gravel, clouds] = await Promise.all([
    load.loadAsync(textures.sky),
    load.loadAsync(textures.asphalt),
    load.loadAsync(textures.normal),
    load.loadAsync(textures.grit),
    load.loadAsync(textures.grass),
    load.loadAsync(textures.gravel),
    load.loadAsync(textures.clouds),
  ])
  for (const tex of [grass, crowd, gravel]) {
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = 8
    tex.wrapS = tex.wrapT = T.RepeatWrapping
  }
  for (const tex of [staff, trees, clouds]) {
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = 4
  }
  clouds.wrapS = T.MirroredRepeatWrapping
  sky.mapping = T.EquirectangularReflectionMapping
  sky.colorSpace = road.colorSpace = grit.colorSpace = T.SRGBColorSpace
  // The skydome follows the main camera and each reflection probe.
  const skyShell = new T.Mesh(
    new T.SphereGeometry(1070, 64, 32),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: { skyMap: { value: clouds }, sunDirection: { value: daylightDirection } },
      vertexShader: `
        varying vec3 vPosition;
        void main(){
          vPosition=position;
          vec4 clip=projectionMatrix*modelViewMatrix*vec4(position,1.);
          gl_Position=clip.xyww;
        }`,
      fragmentShader: `
        varying vec3 vPosition;
        uniform sampler2D skyMap;
        uniform vec3 sunDirection;
        void main(){
          vec3 n=normalize(vPosition);
          float y=asin(clamp(n.y,-1.,1.));
          float u=atan(-n.z,n.x)/3.14159265+.81;
          vec3 clear=texture2D(skyMap,vec2(u,.044+1.15*y)).rgb;
          vec3 rgb=mix(clear,vec3(.054,.169,.374),smoothstep(.68,1.42,y));
          rgb=mix(rgb,vec3(.53,.66,.78),.16*(1.-smoothstep(.08,.34,y)));
          float sd=max(0.,dot(n,sunDirection));
          float sun=pow(sd,34.)*.54 + pow(sd,185.)*1.18 + pow(sd,2500.)*7.;
          gl_FragColor=vec4(rgb*1.26+sun*vec3(1.,.91,.79),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  scene.add(skyShell)
  scene.environment = sky
  scene.environmentRotation.y = 2.2
  scene.environmentIntensity = 0.86
  scene.fog = new T.FogExp2(0xadbfcf, 0.00194)
  addRoad(scene, road, norm, grit, grass, gravel)
  await yieldToMenu()
  const venue = addVenue(scene, crowd, staff, drivers)
  const updatePit = pitVisuals(scene, grit)
  await yieldToMenu()
  park(scene, grass, trees, mobile)
  raceDay(scene, grit, crowd, staff)
  await yieldToMenu()
  orderScenery(scene, skyShell)
  const daylightMap = daylight(renderer, scene, skyShell, mobile, circuit)
  const lens = optics(renderer, mobile)
  const garage = createGarageStage(renderer, mobile)
  const player = createCar(drivers[0].color, drivers[0].num, true, circuit)
  scene.add(player)
  await yieldToMenu()
  const crews = []
  // Reuse the same crew pools between online visits and rematches.
  function animateStops(driver, cars, dt, reflection) {
    let count = 0
    // Match the HUD and simulation. A delayed teammate position must not
    // displace a local stop the server has already started.
    const boxTaken = driver?.inPits && !driver.pitService && !driver.pitApproach && occupied(driver, cars)
    const serve = (c) => {
      if (!crews[count]) crews[count] = createPitCrew(scene)
      crews[count++](c, dt, reflection)
    }
    if (driver?.inPits) {
      for (const c of cars) {
        if (
          c === driver ||
          c.finish ||
          !(c.pitService || c.pitApproach || (c.pitServed && boxDistance(c) > -9))
        )
          continue
        if (Math.abs(wrap(c.s - driver.s + LENGTH / 2) - LENGTH / 2) > 86) continue
        if (!boxTaken && teamOf(c) === teamOf(driver)) continue
        serve(c)
      }
      if (!boxTaken) serve(driver)
    }
    for (let i = count; i < crews.length; i++) crews[i](null, dt, reflection)
    updatePit(driver, boxTaken)
  }
  const rearView = mirrors(renderer, scene, player, mobile)
  const updateLine = createRacingLine(scene, camera, circuit)
  const others = []
  const fx = effects(scene, mobile, circuit)
  let lastCar = null
  let selected = 0,
    inCar = false,
    lastPillar = 0,
    lastS = 0,
    glance = 0,
    headYaw = 0,
    brakePitch = 0,
    bodyRoll = 0
  const resize = viewSize(renderer, mobile)
  const target = new V(),
    offset = new V()
  function move(model, c, dt) {
    const p = locate(c.s, c.d),
      angle = p.angle + c.hdg
    const pitch = Math.atan((sample(c.s + 1.5).y - sample(c.s - 1.5).y) / 3)
    model.rotation.set(pitch, -angle, 0, 'YXZ')
    const stop = pitMotion(c)
    model.position.set(p.x, p.y + 0.006 + stop.lift, p.z)
    // The server commits the work at release. Show each component as it
    // is fitted, without modifying a physics or network snapshot.
    if (stop.freshWheels) {
      c = { ...c, damage: c.damage.slice(), tyreWear: [0, 0, 0, 0], wear: 0 }
      c.damage.fill(0, 3, 7)
      if (stop.wing) c.damage.fill(0, 0, 2)
    }
    model.userData.update(c, dt, stop)
    return { angle, pitch }
  }
  function livery(model, index) {
    if (model.userData.driver === index) return
    const d = drivers[index]
    model.userData.setLivery(d.color, d.num)
    model.userData.driver = index
  }
  // Race from the driver's eye point throughout the session. An impact
  // never forces a different camera, even when service is required.
  function draw({
    driver,
    car,
    cars,
    dt,
    time,
    lights = 0,
    angleOffset = 0,
    inspection = null,
    compactMenu = false,
    look = 0,
    virtualMirror = null,
    seat = 0,
    pillar = 0,
    fov = 0,
    performanceMode = false,
    showLine = true,
    assistPace = null,
  }) {
    const W = canvas.clientWidth,
      H = canvas.clientHeight
    if (!W || !H) return
    const menu = !car
    garage.prepare(menu && Boolean(inspection))
    const newCar = car !== lastCar
    if (newCar) {
      fx.clear()
      lastCar = car
    }
    const resized = resize(W, H, devicePixelRatio, !menu && performanceMode)
    const changed = newCar || resized || (!menu && Math.abs(lastS - car.s) > 14)
    lastS = car?.s || 0
    if (changed) {
      camera.clearViewOffset()
      camera.aspect = W / H
    }
    if (driver !== selected) {
      livery(player, driver)
      selected = driver
    }
    if (inCar !== !menu || lastPillar !== pillar) {
      inCar = !menu
      lastPillar = pillar
      player.userData.setCockpit(inCar, pillar)
    }
    const reflection = daylightMap(car, menu)
    player.userData.environment(reflection)
    venue.setLights(lights)
    animateStops(car, cars, dt, reflection)
    for (const item of others) if (item) item.visible = false
    if (!menu) {
      for (const other of cars) {
        if (
          other.i === car.i ||
          other.finish ||
          Math.abs(wrap(other.s - car.s + LENGTH / 2) - LENGTH / 2) > 310
        )
          continue
        const n = other.i
        if (!others[n]) {
          const { color, num } = drivers[other.driver]
          const model = createCar(color, num, false, circuit)
          model.userData.driver = other.driver
          others[n] = model
          scene.add(model)
        }
        const rival = others[n]
        rival.visible = true
        rival.userData.environment(reflection)
        livery(rival, other.driver)
        move(rival, other, dt)
        fx.vehicle(rival, other, dt, drivers[other.driver].color)
      }
    }

    if (menu) {
      const portrait = W / H < 0.96
      const pose = { s: -100, d: -1, v: 0, hdg: 0, steer: 0, brake: 0 }
      move(player, pose, dt)
      if (inspection) positionInspection(camera, target, player, inspection, W, H)
      else {
        const a = -0.85 + Math.sin(time * 0.16) * 0.067 + angleOffset
        const distance = 6.5
        camera.position
          .set(Math.sin(a) * distance, 1.09 + 0.09 * Math.sin(time * 0.25), -Math.cos(a) * distance)
          .applyQuaternion(player.quaternion)
          .add(player.position)
        target
          .set(0, 0.45, -0.24 * Math.cos(a))
          .applyQuaternion(player.quaternion)
          .add(player.position)
        camera.fov =
          (2 *
            Math.atan((portrait ? 3.2 : 4.16 + 0.45 * Math.pow(Math.sin(a), 6)) / distance / camera.aspect) *
            180) /
          Math.PI
        camera.setViewOffset(
          W,
          H,
          portrait ? 0 : -W * 0.158,
          portrait ? H * (compactMenu ? 0.218 : 0.136) : -H * 0.025,
          W,
          H,
        )
      }
      camera.near = 0.1
    } else {
      move(player, car, dt)
      fx.vehicle(player, car, dt, drivers[driver].color)
      if (changed) headYaw = brakePitch = bodyRoll = glance = 0
      const motion = reducedMotion ? 0 : 1
      const vertical = Math.max(car.kerb || 0, car.rough || 0) * Math.sin(car.s * 7) * 0.015
      const hit = (car.impact || 0) * Math.sin(time * 49) * 0.036
      const feedback = motion * (vertical + hit)
      // Inertial head movement, with a small natural glance toward the
      // exit as yaw builds. None of these quantities affect the steering.
      headYaw += ((car.yaw || 0) * 0.073 * motion - headYaw) * (1 - Math.exp(-7 * dt))
      brakePitch +=
        (T.MathUtils.clamp(-(car.ax || 0) * 0.00112, -0.018, 0.046) * motion - brakePitch) *
        (1 - Math.exp(-11 * dt))
      bodyRoll += ((car.ay || 0) * motion * 0.00079 - bodyRoll) * (1 - Math.exp(-10 * dt))
      if (dt === 0) glance = 0
      else glance += (T.MathUtils.clamp(look, -1, 1) * 1.095 - glance) * (1 - Math.exp(-15 * dt))
      const gaze = headYaw + glance
      camera.near = 0.018
      camera.fov = T.MathUtils.clamp(72 + fov + Math.max(0, 1.39 - camera.aspect) * 18, 60, 100)
      camera.position
        .copy(player.position)
        .add(
          offset
            .set(
              -bodyRoll * 1.17 + 0.052 * Math.sin(gaze),
              0.824 + feedback + seat,
              0.118 - brakePitch * 0.26,
            )
            .applyQuaternion(player.quaternion),
        )
      target
        .copy(camera.position)
        .add(
          offset
            .set(14 * Math.sin(gaze), -1.114 - brakePitch * 12, -14 * Math.cos(gaze))
            .applyQuaternion(player.quaternion),
        )
    }
    camera.lookAt(target)
    if (!menu) camera.rotateZ(bodyRoll)
    camera.updateProjectionMatrix()
    if (!menu) fx.update(camera, dt)
    skyShell.position.copy(camera.position)
    updateLine(car, showLine, assistPace)
    rearView.update(!menu, dt, changed)
    if (menu && inspection && garage.render(player, camera, inspection, W, H, lens, dt, reflection)) return
    lens.render(scene, camera, car, dt, changed)
    if (!menu && virtualMirror) rearView.display(virtualMirror, H)
  }
  function dispose() {
    player.userData.cancelModelLoads()
    garage.dispose()
    rearView.dispose()
    lens.dispose?.()
    daylightMap.dispose()
    const resources = new Set()
    scene.traverse((object) => {
      if (object.geometry) resources.add(object.geometry)
      if (object.isInstancedMesh) resources.add(object)
      if (object.shadow) resources.add(object.shadow)
      for (const material of [object.material].flat()) {
        if (!material) continue
        resources.add(material)
        for (const value of Object.values(material)) if (value?.isTexture) resources.add(value)
      }
    })
    for (const texture of [sky, road, norm, grit, grass, gravel, clouds, crowd, staff, trees])
      resources.add(texture)
    for (const resource of resources) resource.dispose()
    renderer.resetState()
    renderer.dispose()
  }
  return { draw, dispose }
}
