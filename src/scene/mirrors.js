import * as T from 'three'

// The glass on the two mirror pods shares one wide rear camera. Each side
// sees its own lane and a little of the centre, with a horizontal reversal.
export function mirrors(renderer, scene, player, mobile) {
  const camera = new T.PerspectiveCamera(23, 4.65, 0.12, 1250)
  const target = new T.WebGLRenderTarget(mobile ? 512 : 768, mobile ? 110 : 165, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
  })
  const material = new T.MeshBasicMaterial({ map: target.texture, color: 0xe8f4ff })
  const mirrors = []
  for (const side of [-1, 1]) {
    const geometry = new T.PlaneGeometry(0.213, 0.057, 14, 6)
    const { position, uv } = geometry.attributes
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i)
      // Slightly convex glass, tapered and rounded at each end.
      const trim = 1 - 0.17 * Math.pow(2 * uv.getY(i) - 1, 6)
      position.setXYZ(i, x * trim, y * (1 - 0.24 * Math.pow(2 * uv.getX(i) - 1, 8)), 0.003 * (1 - x * x * 87))
      uv.setX(i, (side === 1 ? 0.61 : 1) - uv.getX(i) * 0.61)
    }
    const mesh = new T.Mesh(geometry, material)
    mesh.position.set(side * 0.532, 0.702, -0.451)
    mesh.rotation.y = -side * 0.32
    mesh.visible = false
    player.getObjectByName('Suspended chassis').add(mesh)
    mirrors.push(mesh)
  }
  let since = Infinity
  function update(active, dt, cut) {
    for (const glass of mirrors) glass.visible = active
    if (!active) {
      since = Infinity
      return
    }
    since += dt
    if (!cut && since < 1 / (mobile ? 15 : 26)) return
    since = 0
    camera.position.set(0, 0.835, 0.32).applyQuaternion(player.quaternion).add(player.position)
    camera.quaternion.copy(player.quaternion)
    camera.rotateY(Math.PI)
    camera.rotateX(-0.045)
    const shadows = renderer.shadowMap.autoUpdate
    const original = renderer.getRenderTarget()
    renderer.shadowMap.autoUpdate = false
    player.visible = false
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(original)
    player.visible = true
    renderer.shadowMap.autoUpdate = shadows
  }

  // The optional cabin mirror shares the pod texture. Drawing the small
  // rectangle after the lens pass keeps the reflection sharp without
  // copying frames from the GPU to a second canvas.
  const screen = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.MeshBasicMaterial({ map: target.texture, depthTest: false, depthWrite: false, color: 0xeef5ff }),
  )
  const uv = screen.geometry.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i))
  const lens = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  screen.frustumCulled = false
  const vp = new T.Vector4()
  function display(rect, height) {
    if (!rect.width || !rect.height) return
    const clear = renderer.autoClear
    renderer.autoClear = false
    renderer.getViewport(vp)
    renderer.setViewport(rect.left, height - rect.bottom, rect.width, rect.height)
    renderer.render(screen, lens)
    renderer.setViewport(vp)
    renderer.autoClear = clear
  }
  return {
    update,
    display,
    dispose() {
      target.dispose()
      material.dispose()
    },
  }
}
