// Reproducible camera and crash coverage against a local dev server. The
// test intercepts the entry and scene modules inside Playwright only.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { firstFrames, frameStats, replay } from '../support/frame-timing.mjs'
const base = process.env.URL || 'http://localhost:5173'
const root = process.env.OUT || 'test-results/views'
const keys = process.argv.slice(2)
const modes = process.env.MODES === '1'
const variants = modes
  ? [
      { label: 'quality', url: base },
      { label: 'performance', url: base },
    ]
  : [{ label: 'after', url: base }]
if (process.env.BEFORE_URL) {
  assert.ok(!modes, 'Compare modes on one build, separately from equal-quality revisions')
  assert.notEqual(new URL(process.env.BEFORE_URL).origin, new URL(base).origin)
  variants.unshift({ label: 'before', url: process.env.BEFORE_URL })
}
const layouts = process.env.MATRIX
  ? [
      { width: 1280, height: 720, dpr: 1, touch: false },
      { width: 844, height: 390, dpr: 2, touch: true },
    ]
  : [
      {
        width: +process.env.W || 1152,
        height: +process.env.H || 648,
        dpr: +process.env.DPR || 1,
        touch: !!process.env.TOUCH,
      },
    ]
const frames = Number(process.env.FRAMES || 120)
const warmup = Number(process.env.WARMUP || 30)
const repeats = Number(process.env.REPEATS || 1)
const gpuTimer = process.env.GPU_TIMER === '1'
for (const n of [frames, warmup, repeats]) assert.ok(Number.isInteger(n) && n > 0)
const summary = []
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: [
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ],
})
try {
  for (const layout of layouts) {
    const device = layout.touch ? 'phone-emulation' : 'desktop'
    const destination = (label, run = 1) => {
      const out =
        variants.length > 1 || layouts.length > 1 || repeats > 1 ? `${root}/${device}/${run}-${label}` : root
      fs.mkdirSync(out, { recursive: true })
      return out
    }
    const sessions = []
    for (const { label, url } of variants) {
      console.log(device, label)
      const view = await renderViews(url, destination(label), layout, label === 'performance')
      sessions.push({ label, ...view })
    }
    if (keys.includes('performance')) {
      for (const kind of ['solo', 'grid']) {
        const totals = {}
        let expected
        for (let run = 1; run <= repeats; run++) {
          // Keep both scenes loaded, but only draw one at a time. Alternate
          // order on each pair so the two builds see similar device load.
          for (const { page, label, loadMs } of run % 2 ? sessions : sessions.toReversed()) {
            const out = destination(label, run)
            await page.bringToFront()
            const { samples, metadata } = await page.evaluate(replay, { kind, frames, warmup, gpuTimer })
            assert.equal(samples.length, frames)
            assert.equal(metadata.cars, kind === 'solo' ? 1 : 8)
            checkLayout(metadata, layout, layout.dpr, layout.touch, label === 'performance')
            assert.ok(samples.every((s) => s.intervalMs > 0 && s.calls > 1 && s.triangles > 0))
            if (process.env.NO_HDR) assert.equal(metadata.hdr, false)
            // Mode comparisons change only resolution. Each buffer size is
            // asserted independently above. Revision comparisons stay exact.
            const { buffer, mainBuffer, scale, ...fixed } = metadata
            const conditions = modes ? fixed : metadata
            expected ??= conditions
            assert.deepEqual(conditions, expected, 'Cannot compare different rendering conditions')
            const stats = frameStats(samples)
            const result = {
              device,
              run,
              label,
              kind,
              browser: browser.version(),
              warmup,
              loadMs,
              metadata,
              stats,
            }
            summary.push(result)
            ;(totals[label] ??= []).push(...samples)
            console.log(device, kind, run, label, stats)
            fs.writeFileSync(root + '/summary.json', JSON.stringify(summary, null, 2))
            fs.writeFileSync(out + '/' + kind + '.json', JSON.stringify({ ...result, samples }))
            await page.screenshot({ path: out + '/moving-' + kind + '.png' })
          }
        }
        console.log(device, kind, expected)
        for (const [label, samples] of Object.entries(totals)) {
          const stats = frameStats(samples)
          console.log(device, kind, label, 'combined', stats)
          fs.writeFileSync(`${root}/${device}-${kind}-${label}.json`, JSON.stringify(stats, null, 2))
        }
      }
    }
    for (const { page, errors } of sessions) {
      assert.deepEqual(errors, [])
      await page.close()
    }
  }
} finally {
  await browser.close()
}

async function renderViews(base, out, { width, height, dpr, touch }, performanceMode) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: 'no-preference',
  })
  if (process.env.NO_HDR) {
    // Exercise the normal direct WebGL path on an HDR-capable adapter.
    await page.addInitScript(() => {
      const get = WebGL2RenderingContext.prototype.getExtension
      WebGL2RenderingContext.prototype.getExtension = function (name) {
        return name === 'EXT_color_buffer_float' ? null : get.call(this, name)
      }
    })
  }
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.log(m.text().slice(-1000))
    }
  })
  // Expose static meshes inside this intercepted test page only. The
  // production module never returns the scene or the WebGL renderer.
  await page.route('**/src/scene/scene.js*', async (r) => {
    const response = await r.fetch()
    const source = (await response.text()).replace(
      /return\s*\{\s*draw,?\s*}/,
      'return {draw,scene,renderer,player,camera}',
    )
    await r.fulfill({ response, body: source })
  })
  await page.route('**/src/main.js*', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `
    import {makeScene} from '/src/scene/scene.js'
    import {makeCar,gearInfo} from '/src/sim/sim.js'
    import {sample,LENGTH} from '/src/circuit/track.js'
    import {strike} from '/src/sim/damage.js'
    import {grid,entry} from '/src/race/roster.js'
    import {race} from '/src/race/race.js'
    import {hud,telemetry} from '/src/ui/interface.js'
    import '/src/ui/style.css'
    document.querySelector('#cover').remove()
    document.querySelector('#app').innerHTML = ''
    const canvas=document.getElementById('world')
    const start=performance.now()
    const scene=await makeScene(canvas)
    const loadMs=performance.now()-start
    // Deterministic debris and smoke, without resetting UUID generation between views.
    let seed=853
    Math.random=()=>((seed=Math.imul(seed,48271)>>>0)/4294967296)
    const state=race(grid([entry('p')],true),1)
    let now=0
    const performanceMode=${performanceMode}
    window.testWorld={performanceMode,scene,sample,LENGTH,grid,entry,race,hud,telemetry,gearInfo,loadMs}
    window.frame=async ({s,d,look,seat,fov,pillar,angle,driver,kind,hits,speed,steps,menu,elapsed,hdg})=>{
      // The wheel paints text into a canvas. Load its face before a static
      // capture so one build cannot bake in the temporary fallback font.
      const faces=await document.fonts.load('bold 48px "Barlow Condensed"')
      if(!faces.length) throw Error('Missing instrument font')
      document.querySelector('#app').innerHTML=''
      const car=state.cars[0]
      Object.assign(car,makeCar(0),{driver,s,d,v:speed,gear:gearInfo(speed).gear,slip:0,hdg,steer:0,start:'away'})
      if(kind==='pits'){
        car.inPits=true
        car.pitTotal=7.65
        car.pitService=elapsed==null ? 0 : Math.max(0,7.65-elapsed)
        car.pitServed=elapsed>=7.65
        if(car.pitService) car.damage[0]=car.damage[1]=1
      }
      if(kind==='grid'){
        state.cars.forEach((c,i)=>Object.assign(c,makeCar(i)))
      }
      if(kind==='bend')Object.assign(car,{steer:0.075,ax:-13,ay:18,brake:0.75,brakeHeat:0.75})
      if(kind==='gravel')Object.assign(car,{d:-35,surface:'gravel',rough:1,hdg:-.56})
      if(kind==='lock')Object.assign(car,{brake:1,ax:-20,skid:1,lockup:1,wheelSlip:[-1,-1,0,0]})
      const cars=kind==='grid'?state.cars:[car]
      if(kind==='teammate') {
        car.inPits=true
        const rival={...makeCar(1),i:1,driver:1,s:36,d:25.5,inPits:true,pitTotal:2.65,pitService:1.42}
        cars.push(rival)
      }
      scene.draw({driver,performanceMode,car:menu?null:car,cars,look:0,seat,fov,pillar,dt:0,time:now,angleOffset:angle})
      for(let i=0;i<steps;i++) {
        const dt=1/60
        if (i===1 && hits) for (const hit of hits) strike(car,...hit)
        if(kind==='drive'||kind==='lock'||kind==='bend')car.s+=car.v*dt
        scene.draw({driver,performanceMode,car:menu?null:car,cars,look,seat,fov,pillar,dt,time:now,lights:kind==='grid'?5:0,angleOffset:angle})
        now+=dt
      }
      return canvas.toDataURL('image/jpeg',0.945).split(',')[1]
    }
  `,
    }),
  )
  await page.goto(base)
  await page.waitForFunction(() => window.frame !== undefined)
  const views = {
    menu: { menu: true },
    side: { menu: true, angle: -0.78 },
    rear: { menu: true, angle: -1.62 },
    silver: { menu: true, driver: 2 },
    grid: { kind: 'grid' },
    cockpit: {},
    glance: { kind: 'grid', look: 1, steps: 20 },
    glanceLeft: { kind: 'grid', look: -1, steps: 20 },
    raised: { seat: 0.023, fov: 7 },
    pillar: { pillar: 1, kind: 'grid' },
    faded: { pillar: 0, kind: 'grid' },
    hidden: { pillar: -1, kind: 'grid' },
    low: { seat: -0.023, fov: -7 },
    turn1: { s: 269 },
    turn2: { s: 445 },
    fast: { s: 640 },
    crest: { s: 1224 },
    esses: { s: 1590 },
    sweeping: { s: 2147 },
    hairpin: { s: 2840 },
    rise: { s: 3130 },
    downhill: { s: 3370 },
    exit: { s: 3913 },
    straight: { s: 4470 },
    hibiscus: { s: 4678 },
    final: { s: 4878 },
    pit: { s: -307 },
    pitIn: { s: -553, d: 8, hdg: 0.135 },
    lane: { s: -479, d: 17, hdg: 0.054 },
    gate: { s: -453, d: 18.7 },
    garage: { s: -312, d: 18.7, kind: 'pits' },
    stop: { s: 22, d: 21, hdg: 0.21, kind: 'pits' },
    jack: { s: 36, d: 25.5, kind: 'pits', elapsed: 0.43 },
    transfer: { s: 36, d: 25.5, kind: 'pits', elapsed: 1.05 },
    nut: { s: 36, d: 25.5, kind: 'pits', elapsed: 1.82 },
    wing: { s: 36, d: 25.5, kind: 'pits', elapsed: 4 },
    jackside: { s: 36, d: 25.5, kind: 'pits', elapsed: 1.08, look: 1, steps: 17 },
    teammate: { s: 21, d: 18.7, kind: 'teammate', look: 0.26, steps: 14 },
    release: { s: 36, d: 25.5, kind: 'pits', elapsed: 7.74 },
    pitOut: { s: 132, d: 18.7, kind: 'pits' },
    merge: { s: 185, d: 15.1, hdg: -0.13 },
    newT1: { s: 210, d: 1.5 },
    gravel: { s: 339, speed: 26, kind: 'gravel', steps: 18 },
    damage: { hits: [[11, 1, 1]], steps: 16 },
    rearHit: { hits: [[13, -1, -1]], steps: 13 },
    spin: { s: 2530, hits: [[21, 1, 1]], speed: 11, steps: 8 },
    flat: { s: 55, hits: [[9, -1, 0]], steps: 35 },
    lock: { s: 90, speed: 33, kind: 'lock', steps: 15 },
    drive: { s: 200, speed: 61, kind: 'drive', steps: 16 },
    bend: { s: 2025, speed: 27, kind: 'bend', steps: 12 },
    apex: { s: 339, speed: 22, kind: 'bend', steps: 12 },
  }
  const loadMs = await page.evaluate(() => window.testWorld.loadMs)
  console.log('Scene setup (ms)', loadMs)
  for (const key of keys.length ? keys : Object.keys(views)) {
    if (key === 'startup') {
      assert.equal(keys[0], key, 'Measure startup before warming the scene')
      const result = await page.evaluate(firstFrames)
      console.log('First draws', result)
      fs.writeFileSync(out + '/startup.json', JSON.stringify(result))
      continue
    }
    if (key === 'clearance') {
      const report = await page.evaluate(checkStaticScene)
      console.log(JSON.stringify(report))
      assert.equal(report.clashes.length, 0)
      continue
    }
    if (key === 'performance') continue
    if (key === 'switches') {
      let counts
      for (let i = 0; i < 8; i++) {
        const active = i % 2 ? performanceMode : !performanceMode
        const { metadata } = await page.evaluate(replay, {
          kind: 'grid',
          frames: 3,
          warmup: 4,
          performanceMode: active,
          checkSwitch: true,
        })
        checkLayout(metadata, { width, height }, dpr, touch, active)
        const memory = await page.evaluate(() => {
          const { renderer } = window.testWorld.scene
          return {
            ...renderer.info.memory,
            programs: renderer.info.programs.length,
            error: renderer.getContext().getError(),
          }
        })
        assert.equal(memory.error, 0)
        counts ??= memory
        assert.deepEqual(memory, counts, 'Resources grew after a resolution change')
      }
      console.log('Resolution switches', counts)
      continue
    }
    if (key === 'rotation') {
      let textures
      for (let i = 0; i < 4; i++) {
        const viewport = i % 2 ? { width: height, height: width } : { width, height }
        await page.setViewportSize(viewport)
        const { metadata } = await page.evaluate(replay, { kind: 'grid', frames: 3, warmup: 4 })
        checkLayout(metadata, viewport, dpr, touch, performanceMode)
        const count = await page.evaluate(() => window.testWorld.scene.renderer.info.memory.textures)
        if (i) assert.equal(count, textures, 'Texture count changed on rotation')
        textures = count
        if (i < 2) await page.screenshot({ path: out + '/rotation-' + i + '.png' })
      }
      console.log('Rotation textures', textures)
      await page.setViewportSize({ width, height })
      continue
    }
    const [s, look, driver, angle, d] = key.split(',').map(Number)
    const params = {
      s: 0,
      d: 0,
      hdg: 0,
      look: 0,
      driver: 0,
      angle: 0,
      kind: 'static',
      speed: 0,
      steps: 3,
      ...(views[key] || {
        s,
        d: d || 0,
        look: look || 0,
        driver: driver || 0,
        angle: angle || 0,
        menu: s === -1,
      }),
    }
    const body = await page.evaluate((params) => window.frame(params), params)
    fs.writeFileSync(out + '/' + key + '.jpg', Buffer.from(body, 'base64'))
    console.log(key)
  }
  return { page, errors, loadMs }
}

function checkLayout(metadata, { width, height }, dpr, touch, performanceMode) {
  const full = Math.min(dpr, Math.sqrt((touch ? 1.25e6 : 2.6e6) / (width * height)), touch ? 2 : 1.8)
  const scale = performanceMode ? Math.min(full * 0.75, Math.sqrt(921600 / (width * height))) : full
  assert.equal(metadata.scale, scale)
  assert.equal(metadata.coarse, touch)
  assert.equal(metadata.dpr, dpr)
  assert.deepEqual(metadata.viewport, [width, height])
  assert.deepEqual(metadata.buffer, [Math.floor(width * scale), Math.floor(height * scale)])
  assert.deepEqual(metadata.mainBuffer, metadata.buffer)
  assert.equal(metadata.hud, true)
  assert.deepEqual(metadata.shadowSize, touch ? [1024, 1024] : [2048, 2048])
  assert.deepEqual(metadata.rearBuffer, touch ? [512, 110] : [768, 165])
  assert.equal(metadata.wideMirror, width / height < 1.35)
}

// Put half-metre stations in 16 m bins. Inspect the *rendered* meshes
// against the drivable corridor, including scenery from distant stations.
function checkStaticScene() {
  const { scene: world, sample, LENGTH } = window.testWorld
  const { scene, player } = world
  const bins = new Map()
  const key = (x, z) => Math.floor(x / 16) * 1000 + Math.floor(z / 16)
  for (let s = 0; s < LENGTH; s += 0.5) {
    const p = sample(s)
    const k = key(p.x, p.z)
    if (!bins.has(k)) bins.set(k, [])
    bins.get(k).push({ ...p, s })
  }
  let meshes = 0,
    vertices = 0
  const clashes = []
  for (const [index, object] of scene.children.entries()) {
    if (object === player) break
    if (!object.isMesh || object.material.isShaderMaterial) continue
    const pos = object.geometry.attributes.position
    meshes++
    vertices += pos.count
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i)
      if (!Number.isFinite(x + y + z)) throw Error('Nonfinite scenery mesh ' + index)
      if (y < -10 || y > 16) continue
      let clash = false
      // Check the actual fast and service lanes plus both merges. Wide
      // buildings and decoration are allowed above the driver's clearance.
      if (y > 0.14 && y < 2.28 && x > 16.15 && x < 27.54 && z >= -150 && z <= 441) {
        clashes.push({ index, name: object.name || object.material.type, x, y, z, why: 'pit lane' })
        break
      }
      for (let j = -1; j <= 1 && !clash; j++) {
        const center = key(x, z) + 1000 * j
        for (let k = -1; k <= 1 && !clash; k++) {
          const stations = bins.get(center + k)
          if (!stations) continue
          for (const p of stations) {
            const h = y - p.y
            if (h < 0.135 || h > 3.85) continue
            const d2 = (x - p.x) ** 2 + (z - p.z) ** 2
            if (d2 > (p.width + 0.05) ** 2) continue
            if (Math.abs((x - p.x) * Math.sin(p.angle) - (z - p.z) * Math.cos(p.angle)) > 0.32) continue
            clashes.push({
              index,
              name: object.name || object.material.type,
              s: p.s,
              x: +x.toFixed(2),
              y: +y.toFixed(2),
              z: +z.toFixed(2),
              h: +h.toFixed(2),
              d: +Math.sqrt(d2).toFixed(2),
            })
            clash = true
            break
          }
        }
      }
      if (clash) break
    }
  }
  if (meshes < 30 || vertices < 2e5) throw Error('No circuit meshes available to inspect')
  return { meshes, vertices, clashes }
}
