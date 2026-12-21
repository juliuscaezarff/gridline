import * as T from 'three'
import { ARM, TYRE, flat } from '../sim/damage.js'
import { defaultCircuit } from '../circuits/registry.js'
import { simulationFor } from '../sim/sim.js'

const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const random = (min, max) => min + Math.random() * (max - min)
const tau = Math.PI * 2
const corners = [
  [-0.83, -1.78],
  [0.83, -1.78],
  [-0.804, 1.82],
  [0.804, 1.82],
]

// Visual-only fragments. Race damage comes from the simulator, never from
// particles. Pools keep a long race and an eight-car pileup bounded.
export function effects(scene, mobile, circuit = defaultCircuit) {
  const { sample } = circuit.track
  const { wheelSurface } = simulationFor(circuit)
  const sparks = [],
    fragments = [],
    wings = [],
    clouds = []
  let records = new WeakMap()
  const q = new T.Quaternion(),
    pivot = new T.Object3D(),
    axis = vec(),
    tmp = vec()
  const scale = mobile ? 0.55 : 1
  const maxSparks = Math.floor(360 * scale),
    maxChips = Math.floor(112 * scale),
    maxSmoke = Math.floor(112 * scale)
  const shards = new T.InstancedMesh(
    new T.TetrahedronGeometry(1),
    new T.MeshStandardMaterial({ roughness: 0.45, metalness: 0.28 }),
    maxChips,
  )
  shards.count = 0
  shards.instanceMatrix.setUsage(T.DynamicDrawUsage)
  shards.frustumCulled = false
  const lines = new T.BufferGeometry()
  const dyn = (n, step = 3) =>
    new T.BufferAttribute(new Float32Array(n * step), step).setUsage(T.DynamicDrawUsage)
  lines.setAttribute('position', dyn(maxSparks * 2))
  lines.setAttribute('color', dyn(maxSparks * 2))
  const glow = new T.LineSegments(
    lines,
    new T.LineBasicMaterial({
      vertexColors: true,
      depthWrite: false,
      transparent: true,
      blending: T.AdditiveBlending,
      toneMapped: false,
    }),
  )
  glow.frustumCulled = false
  glow.renderOrder = 6
  const smokeGeo = new T.PlaneGeometry(1, 1)
  const opacity = new T.InstancedBufferAttribute(new Float32Array(maxSmoke), 1).setUsage(T.DynamicDrawUsage)
  smokeGeo.setAttribute('smoke', opacity)
  const soil = new T.InstancedBufferAttribute(new Float32Array(maxSmoke), 1).setUsage(T.DynamicDrawUsage)
  smokeGeo.setAttribute('soil', soil)
  const smoke = new T.InstancedMesh(
    smokeGeo,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
      attribute float smoke,soil;
      varying vec2 pos;
      varying float density,dust;
      void main(){
        density=smoke; dust=soil;
        pos=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec2 pos;
      varying float density,dust;
      float hash(vec2 p){return fract(sin(dot(p,vec2(12.73,76.93)))*2746.5);}
      float noise(vec2 p){
        vec2 i=floor(p),u=fract(p);
        u=u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),u.x),u.y);
      }
      void main(){
        float d=dot(pos,pos);
        if(d>1.)discard;
        float grain=noise(4.*pos)*.38+noise(10.*pos)*.27+noise(17.*pos)*.13+.21;
        vec3 tint=dust>.75?vec3(.61,.443,.271):dust>.25?vec3(.324,.304,.159):vec3(.71,.738,.76);
        gl_FragColor=vec4(tint,density*grain*(1.-smoothstep(.04,.9,d)));
        #include <colorspace_fragment>
      }`,
    }),
    maxSmoke,
  )
  smoke.instanceMatrix.setUsage(T.DynamicDrawUsage)
  smoke.frustumCulled = false
  smoke.renderOrder = 5
  smoke.count = 0
  scene.add(shards, glow, smoke)
  const trackCount = mobile ? 440 : 1024,
    tracks = new T.BufferGeometry(),
    idx = []
  const trackPosition = dyn(trackCount * 4),
    uv = dyn(trackCount * 4, 2)
  for (let k = 0; k < trackCount; k++) {
    const n = k * 4
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3)
    uv.setXY(n, 0, 0)
    uv.setXY(n + 1, 1, 0)
    uv.setXY(n + 2, 1, 1)
    uv.setXY(n + 3, 0, 1)
  }
  tracks.setAttribute('position', trackPosition)
  tracks.setAttribute('uv', uv)
  tracks.setIndex(idx)
  const skid = new T.Mesh(
    tracks,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: T.DoubleSide,
      vertexShader: `varying vec2 coord;
      void main(){
        coord=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `varying vec2 coord;
      void main(){
        float a=smoothstep(0.,.13, min(coord.x,1.-coord.x));
        gl_FragColor=vec4(.023,.024,.028,a*(.52+.068*sin(coord.x*97.)+.09*sin(coord.x*43.)));
      }`,
    }),
  )
  skid.frustumCulled = false
  scene.add(skid)
  let cursor = 0,
    filled = 0
  function ribbon(last, point, width) {
    tmp.subVectors(point, last)
    const length = tmp.length()
    if (length < 0.16) return false
    if (length > 4.6) return true
    axis.set(-tmp.z, 0, tmp.x).normalize().multiplyScalar(width)
    const offset = cursor * 4
    for (let i = 0; i < 4; i++) {
      const p = i > 1 ? point : last,
        s = i === 1 || i === 2 ? 1 : -1
      trackPosition.setXYZ(offset + i, p.x + s * axis.x, p.y, p.z + s * axis.z)
    }
    cursor = (cursor + 1) % trackCount
    filled = Math.min(filled + 1, trackCount)
    trackPosition.needsUpdate = true
    return true
  }
  function burst(p, base, energy, color) {
    const n = Math.ceil(energy * 46 * scale)
    for (let j = 0; j < n && sparks.length < maxSparks; j++) {
      const v = base
        .clone()
        .multiplyScalar(random(0.1, 0.6))
        .add(vec(random(-10, 10), random(0.8, 5.3), random(-10, 10)))
      sparks.push({ p: p.clone(), v, life: random(0.11, 0.48), ground: p.y - 0.17 })
    }
    if (energy < 0.35) return
    for (let j = 0; j < n * 0.44 && fragments.length < maxChips; j++) {
      const v = base
        .clone()
        .multiplyScalar(random(0.17, 0.78))
        .add(vec(random(-4.2, 4.2), random(0.8, 6.9), random(-4.4, 4.4)))
      fragments.push({
        p: p.clone(),
        v,
        life: random(2.1, 5.6),
        ground: p.y - 0.18,
        r: random(-12, 12),
        size: random(0.03, 0.13),
        color: j % 4 === 1 ? color : 0x1b1d21,
      })
    }
  }
  function detach(part, i, c, base) {
    if (wings.length >= 16) scene.remove(wings.shift().mesh)
    const piece = part.clone()
    piece.visible = true
    const centre = vec(i === 0 ? -0.52 : i === 1 ? 0.52 : 0, i === 2 ? 0.45 : 0, i === 2 ? 0.25 : 0)
    const mesh = new T.Group()
    mesh.quaternion.copy(part.getWorldQuaternion(q))
    mesh.position.copy(part.localToWorld(centre.clone()))
    const floor = sample(c.s).y
    mesh.position.y = Math.max(mesh.position.y, floor + 0.22)
    piece.rotation.set(0, 0, 0)
    piece.position.copy(centre).negate()
    mesh.add(piece)
    scene.add(mesh)
    const v = base.clone().multiplyScalar(i === 2 ? 0.58 : 0.22)
    const side = i === 0 ? -1 : i === 1 ? 1 : c.hitSide || 1
    v.add(vec(side * random(1.7, 4.8), random(2.5, 4.3), random(-3, 3)).applyQuaternion(q))
    wings.push({
      mesh,
      p: mesh.position,
      v,
      r: vec(random(4, 8), random(-4.5, 4.5), side * 5),
      life: 6.5,
      s: c.s,
    })
  }
  function haze(p, base, amount, dust = 0) {
    if (clouds.length >= maxSmoke) return
    clouds.push({
      p: p.clone(),
      v: base
        .clone()
        .multiplyScalar(0.12)
        .add(vec(random(-1.6, 1.6), random(0.36, 1.26), random(-1.2, 1.2))),
      age: 0,
      dust,
      amount,
      life: random(0.68, 1.58),
      angle: random(0, tau),
    })
  }
  function spray(p, base, ground, speed) {
    const gravel = ground === 'gravel'
    const speedRatio = Math.min(1, speed / 47)
    p.y += 0.11
    haze(p, base, (gravel ? 0.62 : 0.21) * speedRatio, gravel ? 1 : 0.5)
    // Keep enough of the fragment pool available for a subsequent impact.
    if (fragments.length > maxChips * 0.65) return
    for (let j = 0; j < (gravel ? 2 : 1); j++) {
      const v = base.clone().multiplyScalar(random(0.08, 0.42))
      v.add(vec(random(-3, 3), random(0.42, 5.2) * speedRatio, random(-3, 3)))
      fragments.push({
        p: p.clone(),
        v,
        life: random(0.39, 0.94),
        ground: p.y - 0.1,
        r: random(-13, 13),
        size: random(0.014, 0.054),
        color: gravel ? (j ? 0x897351 : 0x52493a) : 0x4a5f29,
        soil: true,
      })
    }
  }
  function vehicle(model, c, dt, color, hubs = corners) {
    const old = records.get(model)
    const fresh = !old || old.id !== c.id || old.hits > c.hits || Math.abs(c.s - old.s) > 13
    const rec = fresh ? { id: c.id, hits: c.hits, damage: c.damage, v: c.v, spots: [], timer: 0 } : old
    const damage = c.damage
    if (!damage) return
    const contact = c.hits !== rec.hits && !c.repair
    model.updateMatrixWorld()
    const base = vec(0, 0, -Math.max(c.v, rec.v)).applyQuaternion(model.quaternion)
    if (contact && c.impact > 0.05) {
      const p = model.localToWorld(vec(c.hitSide * 0.91, 0.22, -c.hitEnd * 2.22))
      burst(p, base, c.impact, color)
      for (let k = 0; k < c.impact * 9 * scale; k++) haze(p, base, 0.22)
    }
    const parts = model.userData.parts
    if (parts) {
      for (let i = 0; i < 3; i++) if (rec.damage[i] < 1 && damage[i] >= 1) detach(parts[i], i, c, base)
    }
    rec.timer += dt
    const emit = rec.timer > 1 / (mobile ? 19 : 34)
    if (emit) rec.timer = 0
    for (let i = 0; i < 4; i++) {
      const [x, z] = hubs[i]
      const broken = damage[ARM + i] >= 1,
        flatTyre = damage[TYRE + i] >= flat
      const scrub = c.skid > Math.max(c.lockup, c.spin) ? c.skid * 0.58 : 0
      const level = Math.max(Math.abs(c.wheelSlip[i]), scrub, flatTyre ? 0.55 : 0)
      if (c.rough > 0 && c.v > 3 && !c.repair && !c.ghost) {
        const ground = wheelSurface(c, i)
        if (ground === 'grass' || ground === 'gravel') {
          rec.spots[i] = null
          if (emit) spray(model.localToWorld(vec(x, 0.02, z)), base, ground, c.v)
          continue
        }
      }
      if (c.v < 1 || level < 0.32 || c.repair || c.ghost) {
        rec.spots[i] = null
        continue
      }
      const p = model.localToWorld(vec(x, 0.019, z))
      if (!rec.spots[i] || ribbon(rec.spots[i], p, i < 2 ? 0.137 : 0.163)) rec.spots[i] = p
      if (!emit) continue
      p.y += 0.12
      haze(p, base, Math.min(0.4, level * level * Math.min(0.55, c.v / 60)))
      if (broken || (flatTyre && Math.random() < 0.18)) burst(p, base, 0.12, color)
    }
    if (emit && c.kerb > 0.53 && c.v > 28)
      burst(model.localToWorld(vec(Math.sign(c.d) * 0.72, 0.19, 1.33)), base, c.kerb * 0.17, color)
    Object.assign(rec, { damage, hits: c.hits, s: c.s, v: c.v })
    records.set(model, rec)
  }
  function debris(a, dt, bounce, ground) {
    a.life -= dt
    a.v.y -= 9.81 * dt
    a.p.addScaledVector(a.v, dt)
    a.v.multiplyScalar(Math.exp(-0.41 * dt))
    if (a.p.y <= ground) {
      a.p.y = ground
      if (a.v.y >= 0) return false
      a.v.y = -a.v.y * bounce
      a.v.multiplyScalar(Math.exp(-dt * 12))
      return true
    }
    return false
  }
  const color = new T.Color()
  function update(camera, elapsed) {
    const dt = Math.min(0.075, elapsed)
    tracks.setDrawRange(0, filled * 6)
    for (let i = wings.length - 1; i >= 0; i--) {
      const a = wings[i]
      const track = sample(a.s)
      a.s += (a.v.x * Math.sin(track.angle) - a.v.z * Math.cos(track.angle)) * dt
      if (debris(a, dt, 0.32, track.y + 0.079)) a.r.multiplyScalar(0.46)
      a.mesh
        .rotateX(a.r.x * dt)
        .rotateY(a.r.y * dt)
        .rotateZ(a.r.z * dt)
      a.mesh.scale.setScalar(Math.min(1, Math.max(0, a.life) * 2))
      if (a.life <= 0) {
        scene.remove(a.mesh)
        wings.splice(i, 1)
      }
    }
    let n = 0
    for (let i = sparks.length - 1; i >= 0; i--) {
      const a = sparks[i]
      debris(a, dt, 0.35, a.ground)
      if (a.life <= 0) {
        sparks.splice(i, 1)
        continue
      }
      const light = Math.min(1, a.life * 7)
      const { p, v } = a
      lines.attributes.position.setXYZ(n, p.x, p.y, p.z)
      lines.attributes.color.setXYZ(n++, 1.6 * light, 0.91 * light, 0.46 * light)
      lines.attributes.position.setXYZ(n, p.x - v.x * 0.032, p.y - v.y * 0.032, p.z - v.z * 0.032)
      lines.attributes.color.setXYZ(n++, 0.55 * light, 0.08 * light, 0.002)
    }
    lines.setDrawRange(0, n)
    if (n) lines.attributes.position.needsUpdate = lines.attributes.color.needsUpdate = true
    shards.count = 0
    for (let i = fragments.length - 1; i >= 0; i--) {
      const a = fragments[i]
      if (debris(a, dt, 0.29, a.ground)) a.r *= 0.52
      if (a.life <= 0) {
        fragments.splice(i, 1)
        continue
      }
      pivot.position.copy(a.p)
      pivot.rotation.set(a.life * a.r, i * 2.51, a.r * a.life)
      const k = a.size * Math.min(1, a.life * 1.25)
      pivot.scale.set(k, (a.soil ? 0.61 : 0.09) * k, 0.52 * k)
      pivot.updateMatrix()
      shards.setMatrixAt(shards.count, pivot.matrix)
      shards.setColorAt(shards.count++, color.set(a.color))
    }
    if (shards.count) shards.instanceMatrix.needsUpdate = shards.instanceColor.needsUpdate = true
    smoke.count = 0
    for (let i = clouds.length - 1; i >= 0; i--) {
      const a = clouds[i]
      a.age += dt
      const progress = a.age / a.life
      if (progress > 1) {
        clouds.splice(i, 1)
        continue
      }
      a.p.addScaledVector(a.v, dt)
      a.v.multiplyScalar(Math.exp(-1.45 * dt))
      pivot.position.copy(a.p)
      pivot.quaternion.copy(camera.quaternion)
      pivot.rotateZ(a.angle + a.age)
      pivot.scale.setScalar((a.dust ? 0.66 : 0.36) + progress * (a.dust ? 3.48 : 2.69))
      pivot.updateMatrix()
      smoke.setMatrixAt(smoke.count, pivot.matrix)
      soil.setX(smoke.count, a.dust)
      opacity.setX(smoke.count++, a.amount * (1 - progress) ** 1.6)
    }
    if (smoke.count) smoke.instanceMatrix.needsUpdate = opacity.needsUpdate = soil.needsUpdate = true
    smoke.visible = !!smoke.count
    shards.visible = !!shards.count
    glow.visible = n > 0
    skid.visible = !!filled
  }
  function clear() {
    for (const a of wings) scene.remove(a.mesh)
    records = new WeakMap()
    cursor = filled = sparks.length = fragments.length = wings.length = clouds.length = 0
    smoke.visible = shards.visible = glow.visible = skid.visible = false
  }
  clear()
  return { vehicle, update, clear }
}
