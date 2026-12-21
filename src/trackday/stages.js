import * as T from 'three'
import { addRoad } from '../venue/road.js'
import { addVenue } from '../venue/venue.js'
import { park } from '../venue/park.js'
import { raceDay } from '../venue/event.js'
import { daylightDirection } from '../scene/daylight.js'
import { createRacingLine } from '../scene/racing-line.js'
import { effects } from '../scene/effects.js'
import { simulationFor } from '../sim/sim.js'

// Called on the templates and static scenery after all seats detach.
export function release(root, resources = new Set()) {
  root.traverse((part) => {
    if (part.geometry) resources.add(part.geometry)
    if (part.isInstancedMesh) resources.add(part)
    if (part.shadow) resources.add(part.shadow)
    for (const mat of [part.material].flat()) {
      if (!mat || resources.has(mat)) continue
      resources.add(mat)
      for (const value of Object.values(mat)) if (value?.isTexture) resources.add(value)
    }
  })
  for (const resource of resources) {
    resource.dispose()
    resource.image?.close?.()
  }
}

function keyLight(scene, power, size, range) {
  const light = new T.DirectionalLight(0xfff1de, power)
  light.castShadow = true
  light.shadow.mapSize.setScalar(size)
  Object.assign(light.shadow.camera, {
    left: -range,
    right: range,
    bottom: -range,
    top: range,
    near: 0.1,
    far: range * 5,
  })
  light.shadow.camera.updateProjectionMatrix()
  light.shadow.normalBias = 0.012
  light.shadow.bias = -0.00015
  scene.add(light, light.target)
  return light
}

export function workshop(renderer, mobile, loader) {
  const scene = new T.Scene()
  scene.name = 'Track Day garage'
  scene.background = new T.Color(0x171e25)
  scene.add(new T.HemisphereLight(0xe4efff, 0x7d8290, 1.15))
  keyLight(scene, 2.45, mobile ? 1024 : 2048, 4).position.set(-3.8, 5.5, -2)
  const rim = new T.DirectionalLight(0xc8e1ff, 1.65)
  rim.position.set(4.5, 3.6, 2)
  scene.add(rim)
  const floor = new T.Mesh(new T.PlaneGeometry(26, 26), new T.MeshStandardMaterial({ color: 0x646e79 }))
  floor.receiveShadow = true
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)

  const display = new T.Group()
  scene.add(display)
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 96
  const label = new T.CanvasTexture(canvas)
  label.colorSpace = T.SRGBColorSpace
  const notice = new T.Sprite(new T.SpriteMaterial({ map: label, toneMapped: false }))
  notice.scale.set(2.56, 0.48, 1)
  notice.position.y = 0.8
  display.add(notice)
  let message
  function status(text) {
    if (message === text) return
    message = text
    notice.visible = Boolean(text)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#0a111ce8'
    ctx.fillRect(0, 0, 512, 96)
    ctx.fillStyle = 'white'
    ctx.font = 'bold 38px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(text, 256, 61)
    label.needsUpdate = true
  }

  let disposed = false,
    reflection
  loader
    .loadAsync('/models/garage-bay.glb')
    .then(({ scene: bay }) => {
      if (disposed) return release(bay)
      bay.traverse((part) => {
        if (part.isMesh) part.receiveShadow = true
      })
      floor.visible = false
      scene.add(bay)

      // Capture only the workshop, once, regardless of how late it arrived.
      display.visible = false
      reflection = new T.WebGLCubeRenderTarget(mobile ? 64 : 128, {
        type: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
      })
      const probe = new T.CubeCamera(0.1, 80, reflection)
      probe.position.y = 0.95
      renderer.shadowMap.enabled = false
      try {
        probe.update(renderer, scene)
        scene.environment = reflection.texture
        scene.environmentIntensity = 0.75
      } finally {
        display.visible = true
        renderer.shadowMap.enabled = true
        renderer.setRenderTarget(null)
      }
    })
    .catch((error) => {
      if (!disposed) console.warn('Workshop unavailable', error)
    })

  return {
    scene,
    display,
    status,
    dispose() {
      disposed = true
      reflection?.dispose()
      release(scene)
    },
  }
}

// Wrap the venue's sky strip into a small seamless environment. Keep the
// horizon at eye level and use the same light for the bodywork and sky.
function panorama(image, mobile) {
  const canvas = document.createElement('canvas')
  const h = mobile ? 512 : 1024
  canvas.width = 2 * h
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.scale(h, h)
  ctx.fillStyle = '#514f48'
  ctx.fillRect(0, 0, 2, 1)
  ctx.drawImage(image, 0, 0.224, 1, 0.29)
  ctx.translate(2, 0)
  ctx.scale(-1, 1)
  ctx.drawImage(image, 0, 0.224, 1, 0.29)
  const zenith = ctx.createLinearGradient(0, 0.224, 0, 0.32)
  zenith.addColorStop(0, '#3c75ae')
  zenith.addColorStop(1, '#3c75ae00')
  ctx.fillStyle = zenith
  ctx.fillRect(0, 0, 2, 0.32)
  const map = new T.CanvasTexture(canvas, T.EquirectangularReflectionMapping)
  map.colorSpace = T.SRGBColorSpace
  return map
}

// A hit behind the driver or below the bonnet can be completely hidden.
// Tint just the struck edge, including when camera shake is disabled.
function impactCue(scene) {
  const strike = new T.Vector3()
  const edge = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: { strike: { value: strike } },
      depthWrite: false,
      depthTest: false,
      transparent: true,
      vertexShader: `
        varying vec2 p;
        void main(){
          p=position.xy;
          gl_Position=vec4(p,0.,1.);
        }`,
      fragmentShader: `
        varying vec2 p;
        uniform vec3 strike;
        void main(){
          float rim=smoothstep(.72,1.05,max(abs(p.x),abs(p.y)));
          float side=clamp(.24+.44*dot(p,strike.xy),0.,.74);
          gl_FragColor=vec4(1.,.115,.015,rim*side*strike.z);
          #include <colorspace_fragment>
        }`,
    }),
  )
  edge.frustumCulled = false
  edge.renderOrder = 7
  scene.add(edge)
  return (car, strength) => {
    edge.visible = strength > 0
    if (edge.visible) strike.set(car.hitSide, car.hitEnd, strength)
  }
}

export function sepang(mobile, camera, circuit) {
  const { assistPace, condition } = simulationFor(circuit)
  const scene = new T.Scene()
  scene.name = 'Sepang'
  const line = createRacingLine(scene, camera, circuit)
  const fx = effects(scene, mobile, circuit)
  const cue = impactCue(scene)
  scene.background = new T.Color(0xb7d4ef)
  scene.fog = new T.FogExp2(0xadbfcf, 0.00194)
  scene.add(new T.HemisphereLight(0xdbecff, 0xb8a895, 1.21))
  const sun = keyLight(scene, 4.16, mobile ? 1024 : 2048, 23)
  const beam = new T.SpotLight(0xfff4df, 0, 27, 0.48, 0.75)
  scene.add(beam, beam.target)
  const textures = new Set()
  const images = new T.ImageLoader()
  let disposed = false,
    venue

  // Keep the circuit usable while the images stream in. Grit is sampled
  // inside the road shader, so retain it explicitly for disposal as well.
  function surface(path, colour, repeat = false) {
    const pixel = document.createElement('canvas')
    pixel.width = pixel.height = 1
    const ctx = pixel.getContext('2d')
    ctx.fillStyle = colour
    ctx.fillRect(0, 0, 1, 1)
    const map = new T.Texture(pixel)
    map.needsUpdate = true
    if (path !== 'normal.jpg') map.colorSpace = T.SRGBColorSpace
    if (repeat) map.wrapS = map.wrapT = T.RepeatWrapping
    map.anisotropy = mobile ? 2 : 4
    textures.add(map)
    images.load('/' + path, (image) => {
      if (disposed) return
      map.dispose() // WebGL texture storage is immutable once uploaded.
      map.image = image
      map.needsUpdate = true
    })
    return map
  }
  const asphalt = surface('asphalt.jpg', '#585858')
  const normal = surface('normal.jpg', '#8080ff')
  const grit = surface('tarmac.webp', '#555555')
  const grass = surface('grass.webp', '#769446', true)
  const gravel = surface('gravel.webp', '#958673', true)
  const crowd = surface('crowd.webp', 'transparent', true)
  const staff = surface('track-crew.webp', 'transparent')
  const trees = surface('trees.webp', 'transparent')
  images.load('/selangor.jpg', (image) => {
    if (disposed) return
    const sky = panorama(image, mobile)
    textures.add(sky)
    scene.environment = scene.background = sky
    scene.environmentRotation.y = scene.backgroundRotation.y = 2.2
    scene.environmentIntensity = 0.86
  })

  // Prioritise the road. Yield between the remaining geometry batches so a
  // driver can enter the race before every grandstand and palm is ready.
  addRoad(scene, asphalt, normal, grit, grass, gravel)
  const batches = [
    () => {
      venue = addVenue(scene, crowd, staff)
    },
    () => park(scene, grass, trees, mobile),
    () => raceDay(scene, grit, crowd, staff),
  ]
  function build() {
    batches.shift()()
    if (batches.length) timer = setTimeout(build, 0)
  }
  let timer = setTimeout(build, 0)

  function update(root, car, state, showLine, dt, hit) {
    // Follow the driver with a single local shadow map, including the sun
    // direction used by the rest of the venue.
    sun.target.position.copy(root.position)
    sun.position.copy(root.position).addScaledVector(daylightDirection, 55)
    beam.intensity = car.headlights ? 70 : 0
    beam.position.set(0, 0.71, -2.25).applyQuaternion(root.quaternion).add(root.position)
    beam.target.position.set(0, 0, -11).applyQuaternion(root.quaternion).add(root.position)
    venue?.setLights(state.tick < 0 ? 5 : 0)
    fx.update(camera, dt)
    cue(car, hit)
    const enabled = showLine && state.difficulty !== 'hard' && !state.done && state.tick >= 0 && !car.dnf
    const assisted = state.difficulty === 'beginner' && !car.bot && !car.wrecked
    line(car, enabled, assisted ? assistPace * condition(car) : null)
  }
  return {
    scene,
    fx,
    clear() {
      fx.clear()
      line(null, false)
      cue(null, 0)
    },
    update,
    dispose() {
      disposed = true
      clearTimeout(timer)
      release(scene, textures)
    },
  }
}
