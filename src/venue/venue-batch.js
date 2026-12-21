import * as THREE from 'three'

const normals = [1, 0, 0]
const plus = (a, b) => a.map((v, n) => v + b[n])
const times = (a, k) => a.map((v) => v * k)
function cross(a, b, width) {
  const v = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  return times(v, width / Math.hypot(...v))
}

// Append static geometry by finish. Each batch becomes a single indexed draw.
export class Batch {
  xScale = 1
  xOffset = 0
  height = 1
  xyz = []
  rgb = []
  uv = []
  index = []

  vertex(x, y, z) {
    this.xyz.push(x * this.xScale + this.xOffset, y * this.height, z)
  }

  quad(a, b, c, d, paint, uv = [0, 0, 1, 1]) {
    const start = this.xyz.length / 3
    for (const [x, y, z] of [a, b, c, d]) this.vertex(x, y, z)
    const color = new THREE.Color(paint)
    for (let n = 0; n < 4; n++) this.rgb.push(color.r, color.g, color.b)
    const [u0, v0, u1, v1] = uv
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1)
    this.index.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }

  // A rectangular beam between arbitrary endpoints.
  beam(a, b, width, color, depth = width) {
    const v = plus(b, times(a, -1))
    const w = cross(v, Math.abs(v[0]) > 0.9 * Math.hypot(...v) ? [0, 0, 1] : normals, width / 2)
    const h = cross(v, w, depth / 2)
    const offsets = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([i, j]) => plus(times(w, i), times(h, j)))
    const p = offsets.map((o) => plus(a, o)),
      q = offsets.map((o) => plus(b, o))
    this.quad(...p.slice().reverse(), color)
    this.quad(...q, color)
    for (let i = 0; i < 4; i++) this.quad(p[i], p[(i + 1) % 4], q[(i + 1) % 4], q[i], color)
  }

  box(x, y, z, w, h, d, color) {
    this.beam([x, y, z - d / 2], [x, y, z + d / 2], h, color, w)
  }

  fit(xScale, xOffset, height) {
    this.xScale = xScale
    this.xOffset = xOffset
    this.height = height
  }

  build(scene, material, shadows = true) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    geometry.setIndex(this.index)
    geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = shadows
    mesh.receiveShadow = true
    scene.add(mesh)
    return mesh
  }
}
