import * as THREE from 'three'
import { ARM, FLOOR } from '../sim/damage.js'

// A shared linear mask. Red removes the colour coat and green exposes pale
// primer at the edge of a cut. Generate it only once, independently of the
// random sequence used by the simulation.
let scratches
function abrasionMask() {
  const el = document.createElement('canvas')
  el.width = el.height = 512
  const c = el.getContext('2d')
  let seed = 1371
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  c.fillStyle = 'black'
  c.fillRect(0, 0, 512, 512)
  c.lineCap = 'round'
  c.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 36; i++) {
    const x = random() * 512,
      y = random() * 512
    const slope = (random() - 0.5) * 0.15
    for (let j = 0; j < 11; j++) {
      const a = x + random() * 92 - 46,
        b = y + random() * 42 - 21
      const length = 5 + random() ** 2 * 183
      const tone = Math.floor(103 + random() * 151)
      c.lineWidth = 0.65 + random() ** 3 * 4
      c.strokeStyle = 'rgb(' + tone + ',' + (random() > 0.8 ? tone : 0) + ',0)'
      for (const offset of [-512, 0, 512]) {
        c.beginPath()
        c.moveTo(a + offset, b)
        c.quadraticCurveTo(
          a + length * 0.5 + offset,
          b + slope * length * 0.44 + random() * 2,
          a + length + offset,
          b + slope * length,
        )
        c.stroke()
      }
    }
  }
  const texture = new THREE.CanvasTexture(el)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 4
  return texture
}

// Local-space paint coordinates keep scuffs on their individual panels when
// the suspension or a damaged flap moves. The cars in the distance skip this.
export function impactFinish(paint, shadow) {
  scratches ??= abrasionMask()
  const abrasion = { value: new THREE.Vector4() }
  const wings = { value: new THREE.Vector2() }
  const shifted = { value: new THREE.Vector4() }
  paint.onBeforeCompile = (shader) => {
    shader.uniforms.scuffLevel = abrasion
    shader.uniforms.flapDamage = wings
    shader.uniforms.scuffMap = { value: scratches }
    shader.vertexShader =
      'varying vec3 panelPoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n panelPoint = position;',
      )
    shader.fragmentShader =
      'varying vec3 panelPoint; uniform sampler2D scuffMap; uniform vec4 scuffLevel; uniform vec2 flapDamage;\n' +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `
        #include <roughnessmap_fragment>
        if(dot(scuffLevel,vec4(1.))>0.){
          vec3 p=panelPoint;
          float flank=p.x<0.?scuffLevel.x:scuffLevel.y;
          float nose=1.-smoothstep(-2.73,-2.16,p.z);
          float tail=smoothstep(1.85,2.55,p.z);
          float lip=smoothstep(.61,.91,abs(p.x));
          float side=flank*lip*(1.-smoothstep(.43,.61,p.y));
          float front=mix(flapDamage.x,flapDamage.y,smoothstep(-.046,.046,p.x));
          float level=max(side,max(front*nose,scuffLevel.w*tail));
          vec2 at=vec2(p.z*1.21+p.x*.74,p.y*2.25+p.z*.14+p.x*.036);
          vec2 lines=texture2D(scuffMap,at).rg;
          float scratch=smoothstep(.04,.92,lines.x*level*1.46);
          vec3 cut=mix(vec3(.012,.014,.018),vec3(.48,.45,.39),.68*lines.y);
          diffuseColor.rgb=mix(diffuseColor.rgb,cut,scratch*.93);
          roughnessFactor=mix(roughnessFactor,.74,scratch);
        }
      `,
      )
  }
  // Wheel contact shadows follow the displaced axle on suspension failure.
  // Move only their corner of the existing shadow plane, keeping a single draw.
  shadow.material.onBeforeCompile = (shader) => {
    shader.uniforms.brokenCorners = shifted
    shader.fragmentShader =
      'uniform vec4 brokenCorners;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        vec2 road=(vMapUv-vec2(.5))*vec2(2.925714,-6.4);
        vec2 axle=road.y<0.?brokenCorners.xy:brokenCorners.zw;
        float moved=road.x<0.?axle.x:axle.y;
        float corner=smoothstep(.31,.68,abs(road.x))*smoothstep(.92,1.48,abs(road.y));
        vec2 delta=vec2(sign(road.x)*.072,-.46)/vec2(2.925714,6.4);
        diffuseColor*=texture2D(map,vMapUv-moved*corner*delta);
      `,
      )
  }
  return (damage) => {
    for (let i = 0; i < 4; i++) {
      const bend = damage[ARM + i]
      shifted.value.setComponent(i, bend >= 1 ? 1 : 0.26 * bend)
    }
    const side = (i) => Math.max(damage[i] * 0.33, damage[ARM + i], damage[ARM + i + 2], damage[FLOOR] * 0.56)
    wings.value.set(damage[0], damage[1])
    abrasion.value.set(side(0), side(1), Math.max(damage[0], damage[1]), damage[2])
  }
}
