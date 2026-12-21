import * as T from 'three'
import { TURNS, sample } from '../circuits/sepang/track.js'
import { racingLine } from '../circuits/sepang/line.js'

const fields = `
  float hash(vec2 p){
    p=fract(p*vec2(125.31,322.72));
    p+=dot(p,p+23.842);
    return fract(p.x*p.y);
  }
  float field(vec2 uv){
    vec2 cell=floor(uv);
    vec2 t=fract(uv);
    t=t*t*(3.-2.*t);
    return mix(mix(hash(cell),hash(cell+vec2(1.,0.)),t.x),mix(hash(cell+vec2(0.,1.)),hash(cell+1.),t.x),t.y);
  }
  float lineAt(float x,float halfWidth){
    float edge=clamp(fwidth(x),.002,.5);
    return 1.-smoothstep(halfWidth-edge,halfWidth+edge,abs(x));
  }
`

// Per-vertex samples control rubber buildup over the full circuit.
export function roadSurface(scene, batch, asphalt, normal, grit) {
  for (const tex of [asphalt, normal, grit]) {
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.anisotropy = 8
  }
  asphalt.repeat.setScalar(0.121)
  normal.repeat.setScalar(0.41)
  const mat = new T.MeshStandardMaterial({
    map: asphalt,
    normalMap: normal,
    normalScale: new T.Vector2(0.78, 0.78),
    roughness: 0.79,
    side: T.DoubleSide,
    vertexColors: true,
  })
  const ground = batch.build(scene, mat, false)
  const data = []
  for (let i = 1; i < batch.uv.length; i += 2) {
    const s = batch.uv[i]
    let brake = 0
    for (const t of TURNS)
      brake = Math.max(
        brake,
        (1 - T.MathUtils.smoothstep(Math.abs(t.s - s - 9), 4, 69)) * Math.min(1, 28 / t.r),
      )
    data.push(racingLine(s), brake, sample(s).width)
  }
  ground.geometry.setAttribute('rubber', new T.Float32BufferAttribute(data, 3))
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.grit = { value: grit }
    shader.vertexShader =
      'attribute vec3 rubber; varying vec4 vRoad; varying float roadWidth;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vRoad=vec4(uv,rubber.xy); roadWidth=rubber.z;',
      )
    shader.fragmentShader =
      'uniform sampler2D grit; varying vec4 vRoad; varying float roadWidth;\n' +
      fields +
      shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      float x=vRoad.x,s=vRoad.y;
      float edge=abs(x);
      vec2 street=vRoad.xy;
      float broad=field(street*vec2(.51,.086));
      vec3 stone=texture2D(grit,street*.298+vec2(.1*broad,0.)).rgb;
      vec3 chalk=texture2D(grit,mat2(.79,.61,-.61,.79)*street*.125).rgb;
      diffuseColor.rgb=mix(diffuseColor.rgb,stone,.68)+.19*(chalk-.075);
      diffuseColor.rgb*=vec3(.88,.93,.997)*(.73+.36*broad);
      // Paving runs with narrow joins and occasional resurfaced areas.
      float lane=(x+.6+.035*field(street*vec2(2.,.28)))/3.48;
      float seam=abs(fract(lane+.5)-.5);
      float paving=hash(vec2(floor(lane+.5),floor((s+floor(lane+.5)*21.)/87.)));
      float weld=lineAt(seam,.005);
      diffuseColor.rgb*=(.92+.14*paving)*(1.-.26*weld);
      float repair=field(vec2(x*1.4,s*.28));
      float crack=lineAt(x-2.93-.18*repair-.21*broad-.036*field(street*7.),.011);
      diffuseColor.rgb*=1.-.51*crack*smoothstep(.46,.59,broad);
      // Rubber is most concentrated in the two wheel tracks and braking zones.
      float lateral=x-vRoad.z;
      float variation=field(vec2(lateral*3.,s*.36));
      float streak=field(vec2(lateral*33.,s*.23));
      float tyre=abs(abs(lateral+.052*variation)-.82);
      float line=(1.-smoothstep(.12,1.09,tyre))*(.58+.42*streak);
      float skid=(1.-smoothstep(.12,.22,abs(abs(lateral+.24+.08*broad)-.84)))*vRoad.w;
      float used=(1.-smoothstep(.62,2.75,abs(lateral)))*.13+line*(.165+vRoad.w*.145)+skid*.16;
      diffuseColor.rgb*=1.-used;
      float outside=smoothstep(.51,.96,edge/roadWidth);
      float marbles=smoothstep(.83,.991,field(vec2(x*67.,s*36.)))*outside;
      diffuseColor.rgb*=1.-.74*marbles*(1.-smoothstep(12.,32.,length(vViewPosition)));
      diffuseColor.rgb*=1.-.18*smoothstep(.91,1.,edge/roadWidth);
      diffuseColor.rgb=max(diffuseColor.rgb,vec3(.009));
    `,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      roughnessFactor=clamp(.82-.34*used-.2*weld+.075*broad-(stone.r-.07)*.63,.45,.97);
    `,
    )
  }
}

// Age paint and concrete in world space, so adjacent kerb segments share
// aggregate at the same scale as the road underneath.
export function weathered(grit, strength = 1, metal = false) {
  const mat = new T.MeshStandardMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    roughness: metal ? 0.51 : 0.8,
    metalness: metal ? 0.37 : 0.05,
  })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.grit = { value: grit }
    shader.uniforms.strength = { value: strength }
    shader.vertexShader =
      'varying vec3 surfacePoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n surfacePoint=position;',
      )
    shader.fragmentShader =
      'varying vec3 surfacePoint; uniform sampler2D grit; uniform float strength;\n' +
      fields +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec2 p=surfacePoint.xz+vec2(.38,1.)*surfacePoint.y;
      float stone=texture2D(grit,p*.26).r;
      float weather=field(p*vec2(.68,1.54));
      float dirt=clamp(1.-abs(stone-.08)*6.,.24,1.)*(.58+.42*weather);
      diffuseColor.rgb*=mix(1.,dirt,strength);
    `,
      )
  }
  return mat
}

// Use world-space texture coordinates in the run-off and carry the mowing
// bands and gravel rake marks continuously around adjacent segments.
export function verge(map, grass = false) {
  const mat = new T.MeshLambertMaterial({ map, side: T.DoubleSide, vertexColors: true })
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 terrainPoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nterrainPoint=position;',
      )
    shader.fragmentShader =
      'varying vec3 terrainPoint;\n' +
      fields +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
      vec2 p=terrainPoint.xz;
      float tone=field(p*.027)*.63+field(p*.114)*.23+field(p*.68)*.14;
      float scale=${grass ? '0.18' : '0.29'};
      vec3 ground=texture2D(map,p*scale).rgb;
      vec3 layer=texture2D(map,mat2(.73,-.68,.68,.73)*p*scale*.46).rgb;
      vec3 base=mix(ground,layer,.24);
      float bands=fract((p.x*.87-p.y*.38)*.068);
      float mow=smoothstep(.02,.042,bands)*(1.-smoothstep(.49,.515,bands));
      ${
        grass
          ? `
        diffuseColor.rgb*=base*vec3(.76,1.23,.53)*(.61+.72*tone)*(.945+mow*.091);
      `
          : `
        float rake=sin(p.x*22.+p.y*40.+tone*8.);
        diffuseColor.rgb*=base*vec3(1.86,1.52,1.14)*(.75+.5*tone)*(.98+rake*.12);
      `
      }
    `,
      )
  }
  mat.customProgramCacheKey = () => (grass ? 'grass' : 'gravel')
  return mat
}
