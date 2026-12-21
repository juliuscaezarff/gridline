import * as T from 'three'

export function orderScenery(scene, skyShell) {
  // Fill depth with the cars before shading the road behind the cockpit.
  // The sky sits at the far plane and only shades uncovered samples.
  // Keep the existing back-to-front order for the glass, fences and effects.
  for (const mesh of scene.children) {
    if (mesh.isMesh && !mesh.material.transparent) mesh.renderOrder = mesh === skyShell ? 2 : 1
  }
}

// Camera cuts invalidate the shutter and the mirrors, but only actual layout
// or pixel-density changes should reallocate the browser's drawing buffer.
export function viewSize(renderer, mobile) {
  let width, height, ratio
  return (w, h, dpr, performanceMode = false) => {
    const area = w * h
    const full = Math.min(dpr, Math.sqrt((mobile ? 1.25e6 : 2.6e6) / area), mobile ? 2 : 1.8)
    // Only the 3D canvas changes. Keep the DOM instruments at screen resolution.
    const scale = performanceMode ? Math.min(full * 0.75, Math.sqrt((1280 * 720) / area)) : full
    if (w === width && h === height && scale === ratio) return false
    renderer.setDrawingBufferSize(w, h, scale)
    width = w
    height = h
    ratio = scale
    return true
  }
}

// One linear HDR scene and its depth buffer. The final pass uses that depth
// for contact shading, lens focus and the shutter's camera-space motion.
// The HUD remains a separate, sharp layer on every display.
export function optics(renderer, mobile) {
  const gl = renderer.getContext()
  if (!renderer.extensions.has('EXT_color_buffer_float') || gl.getParameter(gl.MAX_SAMPLES) < 2) {
    return { render: (scene, camera) => renderer.render(scene, camera) }
  }
  const target = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    samples: mobile ? 2 : 4,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  const uniforms = {
    colour: { value: target.texture },
    depthBuffer: { value: target.depthTexture },
    pixel: { value: new T.Vector2() },
    inverseProjection: { value: new T.Matrix4() },
    previous: { value: new T.Matrix4() },
    menu: { value: false },
    shutter: { value: 0 },
    focus: { value: 6.5 },
    fixedDepth: { value: 10 },
    exposure: { value: 1 },
  }
  const shader = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    defines: mobile ? { HANDHELD: 1 } : {},
    vertexShader: `
      varying vec2 coord;
      void main(){coord=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      varying vec2 coord;
      uniform sampler2D colour,depthBuffer;
      uniform vec2 pixel;
      uniform mat4 inverseProjection,previous;
      uniform bool menu;
      uniform float shutter,focus,fixedDepth,exposure;
      vec3 pointAt(vec2 uv){
        float d=texture2D(depthBuffer,uv).r;
        vec4 p=inverseProjection*vec4(uv*2.-1.,d*2.-1.,1.);
        return p.xyz/p.w;
      }
      float noise(vec2 p){
        return fract(52.982*mod(dot(p,vec2(.06711056,.00583715)),1.));
      }
      float contact(vec3 p,vec3 normal,float rnd) {
        float radius=min(3.,.16+.048*(-p.z));
        vec2 span=vec2(pixel.x/pixel.y,1.)*min(.11,.58*radius/max(-p.z,.1));
        float occlusion=0.;
        float theta=rnd*6.283;
        vec2 delta=vec2(cos(theta),sin(theta));
        #ifdef HANDHELD
          const int taps=5;
        #else
          const int taps=10;
        #endif
        for(int i=0;i<taps;i++){
          float k=(float(i)+.75)/float(taps);
          // Depth is nearest sampled. Reconstruct at that pixel centre
          // to avoid inventing diagonal shadows on low resolution panels.
          vec2 at=(floor((coord+delta*span*k*k)/pixel)+.5)*pixel;
          vec3 v=pointAt(at)-p;
          float dist=length(v);
          float angle=dot(normal,v)/max(.001,dist)-.115;
          occlusion+=max(0.,angle)*max(0.,1.-dist/radius);
          delta=mat2(-.7374,.6755,-.6755,-.7374)*delta;
        }
        return clamp(1.-occlusion*(2.18/float(taps)),.49,1.);
      }
      vec3 bokeh(vec3 source,float depth,float rnd) {
        float size=smoothstep(focus+1.05,focus+14.,depth)*clamp(1./pixel.y/1080.,.5,2.)*8.;
        if(size<.8)return source;
        vec3 sum=source;
        float weights=1.;
        float angle=rnd*6.283;
        vec2 delta=vec2(cos(angle),sin(angle));
        float mip=max(0.,log2(size)-1.6);
        for(int i=0;i<10;i++){
          vec2 uv=coord+pixel*delta*size*sqrt((float(i)+.5)*.1);
          float weight=smoothstep(focus+.45,focus+1.4,-pointAt(uv).z);
          sum+=textureLod(colour,uv,mip).rgb*weight;
          weights+=weight;
          delta=mat2(-.7374,.6755,-.6755,-.7374)*delta;
        }
        return sum/weights;
      }
      vec3 motion(vec3 source,vec3 p,float rnd) {
        vec4 prior=previous*vec4(p,1.);
        vec2 velocity=(.5+.5*prior.xy/max(.001,prior.w)-coord)*shutter;
        // The wheel, halo and mirrors move with the driver.
        float strength=smoothstep(fixedDepth*.85,fixedDepth,-p.z);
        velocity*=min(strength,.042/max(.0001,length(velocity)));
        if(dot(velocity,velocity)<pixel.x*pixel.x)return source;
        vec3 sum=source;
        for(int i=0;i<6;i++){
          vec2 uv=coord+velocity*((float(i)+rnd)/6.-.5);
          sum+=textureLod(colour,uv,0.).rgb;
        }
        return sum/7.;
      }
      void main(){
        vec3 p=pointAt(coord);
        vec3 normal=normalize(cross(dFdx(p),dFdy(p)));
        float noiseValue=noise(gl_FragCoord.xy);
        vec3 hdr=textureLod(colour,coord,0.).rgb;
        if(menu)hdr=bokeh(hdr,-p.z,noiseValue);
        else if(shutter>0.)hdr=motion(hdr,p,noiseValue);
        if(-p.z<68. && (!menu || -p.z<10.))hdr*=contact(p,normal,noiseValue);
        vec3 broad=textureLod(colour,coord,4.75).rgb;
        vec3 tight=textureLod(colour,coord,2.5).rgb;
        hdr+=max(tight-.93,vec3(0.))*.078+max(broad-.69,vec3(0.))*.069;
        hdr*=exposure;
        vec2 off=coord-.5;
        hdr*=1.-(menu?.64:.39)*dot(off,off);
        gl_FragColor=vec4(max(hdr,vec3(0.)),1.);
        #include <tonemapping_fragment>
        vec3 film=gl_FragColor.rgb;
        float luma=dot(film,vec3(.2126,.7152,.0722));
        film=mix(vec3(luma),film,.93);
        film+=vec3(.003,.0045,.006)*(1.-smoothstep(.0,.36,luma));
        gl_FragColor.rgb=film;
        #include <colorspace_fragment>
        gl_FragColor.rgb+=(noiseValue-.5)*.009;
      }`,
  })
  const screen = new T.Mesh(
    new T.BufferGeometry().setAttribute(
      'position',
      new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    ),
    shader,
  )
  screen.frustumCulled = false
  const lens = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const previous = new T.Matrix4(),
    size = new T.Vector2()
  let initial = true
  function render(scene, camera, car, dt, cut) {
    renderer.getDrawingBufferSize(size)
    if (size.x !== target.width || size.y !== target.height) {
      target.setSize(size.x, size.y)
      uniforms.pixel.value.set(1 / size.x, 1 / size.y)
      initial = true
    }
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    uniforms.menu.value = !car
    uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse)
    uniforms.previous.value.multiplyMatrices(previous, camera.matrixWorld)
    uniforms.shutter.value =
      initial || cut || !car || dt <= 0
        ? 0
        : Math.min(0.76, 0.008 / dt) * T.MathUtils.smoothstep(car.v, 13, 52)
    uniforms.fixedDepth.value = 2.85
    previous.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    renderer.render(screen, lens)
    initial = false
  }
  return {
    render,
    dispose() {
      target.dispose()
      shader.dispose()
      screen.traverse((object) => object.geometry?.dispose())
    },
  }
}
