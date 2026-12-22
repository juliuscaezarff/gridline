import * as THREE from 'three'

// W11 model by pawel7557, used with the author's permission. Load it only
// when the player enters the cockpit; the procedural wheel is the fallback.
export async function loadSteeringWheel() {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const { scene } = await new GLTFLoader().loadAsync('/models/f1_steering_wheel_w11.glb')
  const oriented = new THREE.Group()
  oriented.rotation.x = Math.PI / 2
  oriented.add(scene)
  oriented.updateMatrixWorld(true)
  const bounds = new THREE.Box3().setFromObject(oriented)
  const size = bounds.getSize(new THREE.Vector3())
  const center = bounds.getCenter(new THREE.Vector3())
  if (!Number.isFinite(size.x) || size.x <= 0) throw new Error('Invalid steering wheel geometry')
  oriented.position.sub(center)
  const wheel = new THREE.Group()
  wheel.name = 'W11 steering wheel'
  wheel.scale.setScalar(0.35 / size.x)
  wheel.add(oriented)
  const mount = new THREE.Group()
  mount.name = 'Imported steering wheel'
  mount.rotation.x = -0.245
  mount.position.y = 0.008
  mount.add(wheel)
  return mount
}

export function disposeSteeringWheel(wheel) {
  const resources = new Set()
  wheel.traverse((part) => {
    if (part.geometry) resources.add(part.geometry)
    for (const material of [part.material].flat()) {
      if (!material) continue
      resources.add(material)
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value)
    }
  })
  for (const resource of resources) resource.dispose()
}
