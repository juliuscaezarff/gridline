import * as T from 'three'
import { defaultCircuit } from '../circuits/registry.js'
import { simulationFor } from '../sim/sim.js'
import { createGuidance } from '../sim/guidance.js'

const reach = 96

// Repeat the first few sections beyond the line. One contiguous draw then
// works on every lap, including the negative stations before a standing start.
function ribbon(sections, span, step, locate, racingLine, lineUse) {
  const positions = []
  const uv = []
  const indices = []
  for (let i = 0; i <= sections + span; i++) {
    const s = i * step
    const path = racingLine(s) * lineUse
    for (const side of [-1, 1]) {
      // The start/finish paint sits 20 mm above the tarmac.
      const p = locate(s, path + side * 0.84, 0.028)
      positions.push(p.x, p.y, p.z)
      uv.push(side, s)
    }
    if (i) {
      const k = 2 * i
      indices.push(k - 2, k - 1, k + 1, k - 2, k + 1, k)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  const demand = new T.BufferAttribute(new Float32Array(uv.length / 2), 1)
  geometry.setAttribute('demand', demand.setUsage(T.DynamicDrawUsage))
  return geometry
}

export function createRacingLine(scene, camera, circuit = defaultCircuit) {
  const { LENGTH, locate, wrap } = circuit.track
  const { racingLine } = circuit.line
  const { lineUse } = simulationFor(circuit)
  const { assistDemand, conditionFactor, lineDemand, pitRoute } = createGuidance(circuit)
  const sections = Math.ceil(LENGTH / 2)
  const step = LENGTH / sections
  const span = Math.ceil(reach / step) + 1
  const geometry = ribbon(sections, span, step, locate, racingLine, lineUse)
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      station: { value: 0 },
      frequency: { value: Math.round(LENGTH / 4.4) / LENGTH },
    },
    vertexShader: `
      attribute float demand;
      uniform float station, frequency;
      varying vec4 marker;
      void main(){
        marker=vec4(uv.x,uv.y*frequency,uv.y-station,demand);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec4 marker;
      void main(){
        float x=abs(marker.x);
        float lift=smoothstep(.12,.82,marker.w);
        float brake=smoothstep(1.12,1.85,marker.w);
        vec3 ink=mix(vec3(.004,.88,.18),vec3(1.35,.48,.006),lift);
        ink=mix(ink,vec3(1.42,.008,.003),brake);

        // One forward chevron, two separated wings, then three flatter
        // brake bars. The breaks run lengthwise so they read at a low angle.
        float side=max(.015,fwidth(marker.x)*.6);
        float split=1.-smoothstep(.16-side,.16+side,x);
        float slots=1.-smoothstep(.065-side,.065+side,abs(x-.34));
        float gap=mix(lift*split,slots,brake);
        float phase=marker.y+mix(.34,.11,brake)*x;
        float pixel=fwidth(phase);
        float edge=clamp(pixel*.52,.015,.24);
        float y=fract(phase)-.5;
        float body=1.-smoothstep(.27-edge,.27+edge,abs(y));
        float tip=smoothstep(.15-edge,.15+edge,y);
        // Blend to average coverage before the pattern becomes subpixel.
        float distant=smoothstep(.25,.75,pixel);
        float paint=mix(body*(.58+.3*tip),.4,distant);
        paint*=1.-.9*gap;
        paint*=1.-smoothstep(.92-side,.92+side,x);
        float fade=smoothstep(3.6,6.7,marker.z)*(1.-smoothstep(32.,${reach}.0,marker.z));
        gl_FragColor=vec4(ink,paint*fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Racing line'
  mesh.visible = false
  mesh.renderOrder = -1 // Under transparent glass, halo, spray and smoke.
  mesh.layers.set(1)
  camera.layers.enable(1) // Neither the rear camera nor the reflection probes see the guide.
  scene.add(mesh)

  const demand = geometry.attributes.demand
  // Only a session with an explicit local driving assist supplies its pace.
  // A difficulty setting or the presence of AI alone says nothing about it.
  return function update(car, enabled, assistPace = null) {
    const assisted = assistPace !== null
    mesh.visible = !!(
      enabled &&
      car?.start === 'away' &&
      !car.finish &&
      !car.wrecked &&
      !car.repair &&
      !(assisted && car.pitEntry) &&
      !pitRoute(car)
    )
    if (!mesh.visible) return
    const s = wrap(car.s)
    const first = Math.floor(s / step)
    material.uniforms.station.value = s
    geometry.setDrawRange(first * 6, span * 6)
    const condition = assistPace ?? conditionFactor(car)
    const preview = assisted ? assistDemand : lineDemand
    const braking = assisted && car.autoBrake
    for (let i = first; i <= first + span; i++) {
      const marker = geometry.attributes.uv.getY(2 * i)
      // A live brake request wins over the clear-road preview. Leave the
      // next 16 m red and taper back to the ordinary plan over another 10 m.
      const floor = braking ? Math.min(2, (26 - (marker - s)) / 5) : 0
      const value = Math.max(floor, preview(marker, car.v, condition, car.damage))
      demand.array[2 * i] = demand.array[2 * i + 1] = value
    }
    demand.clearUpdateRanges()
    demand.addUpdateRange(2 * first, 2 * (span + 1))
    demand.needsUpdate = true
  }
}
