import * as T from 'three'
import { positionInspection } from './showroom.js'

// The inspection bay is a presentation scene, never part of the circuit.
// Loading it on demand keeps its meshes and reflections out of race startup.
export function createGarageStage(renderer, mobile) {
  let bay = null,
    loading = false,
    wasActive = false,
    disposed = false
  const position = new T.Vector3(),
    rotation = new T.Quaternion(),
    target = new T.Vector3()

  async function load() {
    loading = true
    let candidate
    try {
      const [{ GLTFLoader }, { RectAreaLightUniformsLib }] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/lights/RectAreaLightUniformsLib.js'),
      ])
      const asset = await new GLTFLoader().loadAsync('/models/garage-bay.glb')
      if (disposed) {
        asset.scene.traverse((object) => {
          object.geometry?.dispose()
          for (const material of [object.material].flat()) material?.dispose()
        })
        return
      }
      RectAreaLightUniformsLib.init()
      candidate = new T.Scene()
      candidate.name = 'Garage inspection bay'
      candidate.background = new T.Color(0x171e25)
      candidate.add(asset.scene)
      asset.scene.traverse((object) => {
        if (!object.isMesh) return
        object.receiveShadow = true
        // Only the car needs a live shadow. Static workshop geometry lives
        // outside its viewing space and does not need another shadow pass.
        object.castShadow = false
      })
      candidate.add(new T.HemisphereLight(0xe7f0ff, 0x606575, 0.8))
      function softbox(colour, intensity, width, height, x, y, z) {
        const lamp = new T.RectAreaLight(colour, intensity, width, height)
        lamp.position.set(x, y, z)
        lamp.lookAt(0, 0.4, 0)
        candidate.add(lamp)
      }
      softbox(0xf6f5f0, 6.8, 5.5, 3, -3.8, 4.8, -2)
      softbox(0xe4ecff, 4.8, 3, 5.5, 4.5, 3.6, 1)
      softbox(0xffffff, 5.5, 4, 1.2, 0, 4.3, 5)
      const key = new T.DirectionalLight(0xf6f4ee, 1.5)
      key.position.set(-3.8, 5.5, -2)
      key.castShadow = true
      key.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
      Object.assign(key.shadow.camera, { left: -4, right: 4, top: 5, bottom: -5, near: 0.2, far: 18 })
      key.shadow.bias = -0.00015
      key.shadow.normalBias = 0.012
      candidate.add(key, key.target)

      // Capture the actual Blender walls and light panels once, before the
      // car enters. The same cube-map type as the circuit avoids shader churn.
      const reflection = new T.WebGLCubeRenderTarget(mobile ? 64 : 128, {
        type: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
      })
      const probe = new T.CubeCamera(0.15, 80, reflection)
      probe.position.set(0, 0.8, 0)
      const shadows = renderer.shadowMap.enabled
      const renderTarget = renderer.getRenderTarget()
      const cubeFace = renderer.getActiveCubeFace()
      const mipLevel = renderer.getActiveMipmapLevel()
      try {
        renderer.shadowMap.enabled = false
        probe.update(renderer, candidate)
      } catch (error) {
        reflection.dispose()
        throw error
      } finally {
        renderer.shadowMap.enabled = shadows
        renderer.setRenderTarget(renderTarget, cubeFace, mipLevel)
      }
      candidate.environment = reflection.texture
      candidate.environmentIntensity = 0.7
      bay = { scene: candidate, reflection }
    } catch (error) {
      candidate?.traverse((object) => {
        object.geometry?.dispose()
        const materials = Array.isArray(object.material) ? object.material : [object.material]
        for (const material of materials) material?.dispose()
        object.shadow?.dispose()
      })
      console.warn('Garage bay unavailable; retaining circuit inspection.', error)
    } finally {
      loading = false
    }
  }

  return {
    dispose() {
      disposed = true
      if (!bay) return
      bay.reflection.dispose()
      bay.scene.traverse((object) => {
        object.geometry?.dispose()
        for (const material of [object.material].flat()) material?.dispose()
        object.shadow?.dispose()
      })
      bay = null
    },
    prepare(active) {
      // A fresh visit retries a failed request. A failed asset never traps the
      // driver behind a loading screen or creates a per-frame request loop.
      if (active && !wasActive && !bay && !loading) void load()
      wasActive = active
    },
    render(player, camera, view, width, height, lens, dt, trackReflection) {
      if (!bay) return false
      const parent = player.parent
      const childIndex = parent.children.indexOf(player)
      const renderTarget = renderer.getRenderTarget()
      position.copy(player.position)
      rotation.copy(player.quaternion)
      try {
        bay.scene.add(player)
        player.position.set(0, 0.006, 0)
        player.quaternion.identity()
        player.userData.environment(bay.reflection.texture)
        positionInspection(camera, target, player, view, width, height)
        camera.lookAt(target)
        camera.updateProjectionMatrix()
        lens.render(bay.scene, camera, null, dt, true)
      } finally {
        parent.add(player)
        // The circuit's traversal order is part of scenery verification.
        // Reparenting must not move the player behind later-created rivals.
        if (childIndex !== parent.children.length - 1)
          parent.children.splice(childIndex, 0, parent.children.pop())
        player.position.copy(position)
        player.quaternion.copy(rotation)
        player.userData.environment(trackReflection)
        player.updateMatrixWorld(true)
        renderer.setRenderTarget(renderTarget)
      }
      return true
    },
  }
}
