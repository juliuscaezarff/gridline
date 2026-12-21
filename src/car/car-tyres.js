import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { TAU, surface } from './car-geometry.js'
import { tyreAccent } from './car-livery.js'
import { rubberMap } from './car-tyre-art.js'

const { sin, cos } = Math
let sharedMap

// Each entry holds a surface type, albedo multiplier, roughness and metalness.
// One shared vertex stream keeps the open spokes, rotor, bead and tread in
// the same instanced draw for both the driver's car and all opponents.
const rubber = [0, 1, 0.64, 0.04]
const rotor = [1, 1.08, 0.52, 0.31]
const forged = [2, 1, 0.319, 0.52]
const band = [3, 1, 0.29, 0.45]
const lock = [4, 1, 0.265, 0.69]
const machined = [5, 0.45, 0.28, 0.74]
const casting = [5, 0.036, 0.46, 0.49]
const cavity = [5, 0.006, 0.48, 0.19]
const cut = [5, 0.123, 0.316, 0.65]

export function wheelGeometry(detail) {
  const sections = []
  const samples = detail ? 56 : 24
  const radial = ([x, r], a) => [x, r * sin(a), r * cos(a)]
  const decal = ([x, r], a) => [0.25 - Math.sign(x) * r * 0.686 * cos(a), 0.75 + r * 0.686 * sin(a)]
  function add(g, finish) {
    const data = new Float32Array(g.attributes.position.count * 4)
    for (let i = 0; i < data.length; i += 4) data.set(finish, i)
    g.setAttribute('wheelFinish', new T.BufferAttribute(data, 4))
    sections.push(g)
  }
  // Give each surface its own UV seam but average normals across the
  // duplicated edge so there is no rotating line of specular highlights.
  function lathe(points, finish, count = samples, tread = false, teeth = false) {
    const g = surface(
      points.length - 1,
      count,
      (_, b, i, j) => {
        const [x, r] = points[i]
        return radial([x, teeth && j % 2 ? r * 0.86 : r], b * TAU)
      },
      (_, b, i) => {
        if (tread) return [0.75 + points[i][0] * 1.485, b]
        return finish === rubber || finish === rotor ? decal(points[i], b * TAU) : [0.005 + 0.49 * b, 0.43]
      },
    )
    const normals = g.attributes.normal
    for (let row = 0; row < points.length; row++) {
      const first = row * (count + 1),
        last = first + count
      const n = new T.Vector3().fromBufferAttribute(normals, first)
      n.add(new T.Vector3().fromBufferAttribute(normals, last)).normalize()
      normals.setXYZ(first, n.x, n.y, n.z)
      normals.setXYZ(last, n.x, n.y, n.z)
    }
    add(g, finish)
    return g.attributes.wheelFinish
  }
  const tread = [
    [-0.156, 0.327],
    [-0.146, 0.347],
    [-0.128, 0.357],
    [-0.09, 0.36],
    [0.09, 0.36],
    [0.128, 0.357],
    [0.146, 0.347],
    [0.156, 0.327],
  ]
  lathe(detail ? tread : tread.filter((_, i) => i !== 1 && i !== 6), rubber, samples, true)
  for (const side of [-1, 1]) {
    const flank =
      detail && side > 0
        ? [
            [0.156, 0.327],
            [0.16, 0.315],
            [0.164, 0.292],
            [0.164, 0.267],
            [0.16, 0.25],
            [0.154, 0.241],
            [0.153, 0.234],
            [0.157, 0.23],
          ]
        : [
            [0.156, 0.327],
            [0.164, 0.282],
            [0.16, 0.249],
            [0.157, 0.23],
          ]
    lathe(
      flank.map(([x, r]) => [x * side, r]),
      rubber,
      samples,
    )
  }
  // Keep the barrel closed on both meshes. The pit crew also handles the
  // cheaper version off the car, with the entire inboard surface visible.
  const middle = detail ? 40 : 20
  lathe(
    [
      [-0.157, 0.23],
      [-0.154, 0.217],
      [0.142, 0.208],
    ],
    cavity,
    middle,
  )
  const flange = lathe(
    detail
      ? [
          [0.157, 0.23],
          [0.159, 0.226],
          [0.158, 0.221],
          [0.148, 0.218],
          [0.141, 0.214],
          [0.142, 0.208],
        ]
      : [
          [0.157, 0.23],
          [0.142, 0.208],
        ],
    forged,
  )
  if (detail) {
    // A single bright cut along the lip, sharing its rolled surface.
    for (let i = samples + 1; i < 2 * (samples + 1); i++) flange.setXYZW(i, ...machined)
    lathe(
      [
        [-0.154, 0.229],
        [-0.154, 0.22],
      ],
      cut,
      36,
    )
  }
  lathe(
    detail
      ? [
          [0.142, 0.208],
          [0.15, 0.204],
          [0.15, 0.183],
          [0.146, 0.179],
        ]
      : [
          [0.142, 0.208],
          [0.147, 0.18],
        ],
    band,
    detail ? 72 : 36,
  )
  lathe(
    detail
      ? [
          [0.146, 0.179],
          [0.134, 0.178],
          [0.039, 0.186],
        ]
      : [
          [0.147, 0.18],
          [0.039, 0.186],
        ],
    casting,
    middle,
  )
  lathe(
    [
      [0.039, 0.186],
      [0.041, detail ? 0.09 : 0.056],
    ],
    rotor,
    middle,
  )
  if (detail)
    lathe(
      [
        [0.041, 0.09],
        [0.061, 0.055],
      ],
      casting,
      middle,
    )
  // Ten forged, concave spokes. Sections follow the offset from the
  // drive flange to the bead. Rolled edges catch light through a turn.
  const radii = detail
    ? [
        [0.053, 0.014, 0.102],
        [0.079, 0.014, 0.096],
        [0.108, 0.0125, 0.105],
        [0.153, 0.011, 0.125],
        [0.181, 0.018, 0.141],
        [0.189, 0.023, 0.142],
      ]
    : [
        [0.053, 0.014, 0.097],
        [0.131, 0.012, 0.117],
        [0.187, 0.018, 0.14],
      ]
  const profile = detail
    ? [
        [-1, -0.036],
        [-1, -0.008],
        [-0.84, -0.001],
        [-0.61, 0],
        [0, -0.002],
        [0.61, 0],
        [0.84, -0.001],
        [1, -0.008],
        [1, -0.036],
      ]
    : [
        [-1, -0.033],
        [-1, -0.001],
        [1, -0.001],
        [1, -0.033],
      ]
  for (let k = 0; k < 10; k++) {
    const angle = (TAU * (k + 0.5)) / 10
    const spoke = surface(
      radii.length - 1,
      profile.length - 1,
      (_, v, i, j) => {
        const [r, w, x] = radii[i]
        const [f, depth] = profile[j]
        const a = angle + (f * w) / r + (0.063 * (r - 0.052)) / 0.128
        return radial([x + depth, r], a)
      },
      () => [0.25, 0.43],
    )
    add(spoke, forged)
    if (detail) {
      // The milling pass on each bevel leaves a lighter machined edge,
      // keeping the section legible on the very dark powder-coat finishes.
      const finish = spoke.attributes.wheelFinish
      const shades = [0.27, 0.74, 2.56, 1.27, 0.71, 1.27, 2.56, 0.74, 0.27]
      for (let i = 0; i < finish.count; i++) finish.setY(i, shades[i % profile.length])
    }
  }
  // Captive centre lock, splined socket and hollow spindle.
  const hub = detail ? 32 : 16
  lathe(
    detail
      ? [
          [0.055, 0.065],
          [0.096, 0.064],
          [0.103, 0.061],
          [0.102, 0.053],
          [0.094, 0.047],
          [0.087, 0.045],
        ]
      : [
          [0.055, 0.065],
          [0.102, 0.061],
          [0.09, 0.041],
        ],
    forged,
    hub,
  )
  if (detail) {
    lathe(
      [
        [0.103, 0.06],
        [0.105, 0.055],
      ],
      cut,
      hub,
    )
    lathe(
      [
        [0.087, 0.047],
        [0.093, 0.042],
        [0.096, 0.043],
      ],
      cavity,
      hub,
    )
    lathe(
      [
        [0.095, 0.043],
        [0.105, 0.043],
        [0.108, 0.038],
      ],
      machined,
      hub,
    )
  }
  lathe(
    [
      [0.094, 0.04],
      [0.13, 0.04],
      [0.138, 0.034],
      [0.138, 0.022],
    ],
    lock,
    detail ? 24 : 6,
    false,
    detail,
  )
  lathe(
    [
      [0.138, 0.023],
      [0.124, 0.02],
      [0.123, 0],
    ],
    cavity,
    12,
  )
  if (detail)
    lathe(
      [
        [0.126, 0.011],
        [0.139, 0.01],
        [0.14, 0.006],
      ],
      cut,
      12,
    )
  return mergeGeometries(sections)
}

// Forging, outer band, centre lock and the band's row in the common atlas.
// A uniform swap repaints the wheels in the garage without rebuilding meshes.
const finishes = {
  '#ed171b': ['#575859', '#282b2d', '#be9e6f'],
  '#92a6af': ['#555c5c', '#898c8d', '#c4c066'],
  '#ff8000': ['#4c5054', '#ffffff', '#e3cb54', 0.27],
  '#182962': ['#51545a', '#3355a9', '#b59c68'],
  '#006f62': ['#343b3f', '#224642', '#688b70'],
  '#1154dc': ['#333c55', '#ffffff', '#bf7774', 0.082],
  '#129bda': ['#363d4c', '#474f64', '#a7a5a4'],
  '#f4f6ff': ['#edf1f2', '#f7f8fb', '#b92c30'],
  '#a29f9a': ['#35373b', '#23252a', '#ba604e'],
  '#e4e4e4': ['#535455', '#302f33', '#b7a17c'],
  '#393b44': ['#373a45', '#eceef2', '#9298ab'],
}

export function wheelMaterial(detail, color) {
  sharedMap ??= rubberMap()
  sharedMap.wrapT = T.RepeatWrapping
  const mat = new T.MeshStandardMaterial({
    map: sharedMap,
    side: T.DoubleSide,
    roughness: 0.66,
    envMapIntensity: 0.74,
  })
  const corners = () => ({ value: new T.Vector4(0, 0, 0, 0) })
  const paint = () => ({ value: new T.Color() })
  const state = {
    wear: corners(),
    heat: { value: 0 },
    failure: corners(),
    motion: corners(),
    mark: corners(),
    burn: corners(),
    accent: paint(),
    spoke: paint(),
    rim: paint(),
    nut: paint(),
    row: { value: 0.43 },
  }
  mat.userData.state = state
  mat.userData.setLivery = (next) => {
    const [spoke, rim, nut, row = 0.43] = finishes[next] || finishes['#ed171b']
    state.accent.value.set(tyreAccent(next))
    state.spoke.value.set(spoke)
    state.rim.value.set(rim)
    state.nut.value.set(nut)
    state.row.value = row
  }
  mat.userData.setLivery(color)
  mat.customProgramCacheKey = () => (detail ? 'driver-wheel' : 'field-wheel')
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      hubPaint: state.spoke,
      lipPaint: state.rim,
      nutPaint: state.nut,
      lipRow: state.row,
      treadWear: state.wear,
      pressureLoss: state.failure,
      brakeEnergy: state.heat,
      rollBlur: state.motion,
      flatSpot: state.mark,
      abrasion: state.burn,
      shoulderInk: state.accent,
    })
    const common = 'varying vec4 wheelColour; varying vec2 wheelSpec;\n'
    shader.vertexShader =
      common +
      `
      attribute vec4 wheelFinish;
      uniform vec3 hubPaint,lipPaint,nutPaint;
      uniform float lipRow;
    ` +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        `
      #include <uv_vertex>
      vec3 enamel=vec3(1.);
      float finish=wheelFinish.x;
      if(finish==2.)enamel=hubPaint;
      if(finish==3.){
        enamel=lipPaint;
        vMapUv.y=lipRow;
      }
      if(finish==4.)enamel=nutPaint;
      wheelColour=vec4(min(vec3(1.),enamel*wheelFinish.y),wheelFinish.z);
      wheelSpec=wheelFinish.wx;
    `,
      )
    shader.fragmentShader =
      common +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        diffuseColor.rgb*=wheelColour.rgb;
      `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        roughnessFactor=wheelColour.a${detail ? '-.1*tread+wear*.22+scrub*.13' : ''};
      `,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `
        #include <metalnessmap_fragment>
        metalnessFactor=wheelSpec.x;
      `,
        )
    // A grazing reflection on a subpixel spoke can overflow the mobile
    // half-float HDR mip chain. Keep specular peaks above diffuse white
    // without letting one pixel light the entire corner.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'outgoingLight=clamp(outgoingLight,vec3(0.),vec3(12.));\n#include <opaque_fragment>',
    )
    // Reserve pressure, heat, flat spots and motion filtering for the driver.
    // Pit attendants may carry eight wheels, so the four-corner uniforms
    // must only be indexed in the player's four-instance program.
    if (!detail) return

    shader.vertexShader =
      'uniform vec4 treadWear, pressureLoss, rollBlur, flatSpot, abrasion; varying vec3 tireSurface, tyreExposure;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float radius=length(position.yz);
        tireSurface=vec3(radius,position.x,treadWear[gl_InstanceID]);
        tyreExposure=vec3(rollBlur[gl_InstanceID],flatSpot[gl_InstanceID],abrasion[gl_InstanceID]);
        // Creases advance with the rotating tyre. Restrict the collapse to
        // rubber outside the wheel bead so the rim stays circular.
        float leak=pressureLoss[gl_InstanceID];
        if(leak>0. && radius>.238){
          float angle=atan(position.y,position.z);
          float fold=.5+.32*sin(9.*angle)+.18*cos(17.*angle+.7);
          float slack=smoothstep(.238,.316,radius)*leak;
          transformed.yz*=1.-slack*(.018+.056*fold);
          transformed.x+=sign(position.x)*slack*(.004+.011*fold)*smoothstep(.09,.15,abs(position.x));
        }
        // The contact strip flattens against the ground. A puncture lowers
        // the axle and deforms the bottom without crushing the entire rim.
        vec3 up=vec3(instanceMatrix[0].y,instanceMatrix[1].y,instanceMatrix[2].y);
        float ground=instanceMatrix[3].y+dot(up,transformed);
        float patchDepth=max(0.,.004-ground);
        transformed+=up*patchDepth/dot(up,up);
        transformed.x+=sign(position.x)*min(.027,patchDepth*.47)*smoothstep(.06,.15,abs(position.x));
      `,
      )
    shader.fragmentShader =
      'varying vec3 tireSurface, tyreExposure; uniform float brakeEnergy; uniform vec3 shoulderInk;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
          // Filter along the true rolling direction. It is longitudinal on
          // the tread and tangential on the sidewall and zero on a locked wheel.
          vec2 offset=vMapUv-vec2(.25,.75);
          vec2 tangent=vMapUv.x>.5?vec2(0.,1.):6.283185*vec2(-offset.y,offset.x);
          vec2 sweep=tangent*tyreExposure.x*.066*(1.-step(1.5,wheelSpec.y));
          diffuseColor*=textureGrad(map,vMapUv,dFdx(vMapUv)+sweep,dFdy(vMapUv));
        `,
        )
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        float tyreRadius=tireSurface.x;
        float tread=smoothstep(.319,.36,tyreRadius);
        float wear=tireSurface.z*tread;
        float wearBand=sin(tireSurface.y*241.)*.07+sin(tireSurface.y*671.)*.09;
        diffuseColor.rgb*=1.+wear*(.44+wearBand*2.);
        // A narrow, interrupted identification stripe leaves most of the
        // slick bare. Worn edges and mould witness marks turn with the wheel.
        float lateral=abs(tireSurface.y);
        float feather=max(.0006,.55*fwidth(lateral));
        float phase=vMapUv.y*6.283185;
        float stripe=1.-smoothstep(.002,.0045+feather,abs(lateral-.127));
        float shoulder=1.-smoothstep(.001,.0018+feather,abs(lateral-.137));
        float gaps=smoothstep(-.82,-.52,sin(phase*4.+.74*sin(3.*phase)));
        float ink=mix(gaps,.64,tyreExposure.x);
        float coat=(.29+.12*ink)*stripe*ink+.061*shoulder;
        coat*=smoothstep(.331,.349,tyreRadius)*(1.-.84*wear);
        diffuseColor.rgb=mix(diffuseColor.rgb,shoulderInk,coat);
        float spot=abs(fract(vMapUv.y-tyreExposure.y+.5)-.5);
        float flatBand=1.-smoothstep(.009,.037,spot+.013*sin(103.*lateral));
        float scrub=tread*flatBand*tyreExposure.z*(1.-.89*tyreExposure.x);
        diffuseColor.rgb+=scrub*(.082+.035*sin(lateral*318.));
        float rotor=1.-step(.35,abs(wheelSpec.y-1.));
        float disc=rotor*smoothstep(.107,.163,tyreRadius)*smoothstep(.48,.93,brakeEnergy);
        float vent=smoothstep(.004,.033,diffuseColor.r);
        totalEmissiveRadiance+=vec3(.94,.066,.012)*disc*(.13+.87*vent);
      `,
        )
  }
  return mat
}
