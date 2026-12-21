// Synthesize the source buffers once in memory. A looping pressure trace
// contains many different combustion events, so a held throttle still has
// texture. All mixing and resampling during driving happens in Web Audio.
export function sourceBank(ctx, { impactsOnly = false } = {}) {
  const rate = ctx.sampleRate
  let seed = 1230440
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1
  const tau = Math.PI * 2
  function make(frames, sample, target = 0.235) {
    const buffer = ctx.createBuffer(1, frames, rate)
    const data = buffer.getChannelData(0)
    let energy = 0,
      peak = 0
    for (let i = 0; i < frames; i++) {
      const x = sample(i / rate, i)
      data[i] = x
      energy += x * x
      peak = Math.max(peak, Math.abs(x))
    }
    const level = Math.min(0.985 / peak, target / Math.sqrt(energy / frames))
    for (let i = 0; i < frames; i++) data[i] *= level
    return buffer
  }

  // A two-revolution cycle has six exhaust pulses. Let the timing, energy
  // and decay vary by cylinder and from cycle to cycle. The two banks see
  // different intake runner lengths and have a softer, later return wave.
  const cycle = Math.round(rate * 0.012)
  function combustion(inlet) {
    const frames = 64 * cycle
    const pipe = new Float32Array(frames)
    const trim = inlet ? [1, 0.19, 0.93, 0.27, 1.12, 0.19] : [1, 0.63, 0.93, 0.52, 1.13, 0.46]
    const timing = [0, 0.131, -0.032, 0.14, -0.022, 0.18]
    for (let i = 0; i < 64 * 6; i++) {
      const cylinder = i % 6
      const phase = ((i + timing[cylinder] + 0.061 * noise() + (inlet ? 0.44 : 0)) * cycle) / 6
      const power = trim[cylinder] * (1 + 0.33 * noise())
      const width = rate * (inlet ? 0.0011 : 0.00066) * (1 + 0.19 * noise())
      let previous = 0
      for (let j = 0; j < width * 6; j++) {
        const frame = Math.ceil(phase) + j
        const t = (frame - phase) / width
        const pressure = 9 * t * Math.exp(-4 * t) - 0.86 * t * Math.exp(-1.22 * t)
        const turbulence = (noise() + previous) * 0.5
        previous = turbulence
        const valve = Math.sin(t * 12.17) * Math.exp(-2.23 * t)
        const hiss = turbulence * t * Math.exp(-1.35 * t)
        pipe[(frame + frames) % frames] += power * (pressure + 0.26 * valve + (inlet ? 0.85 : 1.64) * hiss)
      }
    }
    // A few short reflected paths add the hollow collector note. Wrap the
    // taps at both ends so the splice is sample-continuous at every pitch.
    const tap = (ms) => frames - Math.round(ms * 0.001 * rate)
    const a = tap(inlet ? 0.92 : 0.53),
      b = tap(inlet ? 1.87 : 1.28),
      c = tap(inlet ? 3.4 : 2.74)
    return make(
      frames,
      (_, i) =>
        pipe[i] -
        0.38 * pipe[(i + a) % frames] +
        0.29 * pipe[(i + b) % frames] -
        0.18 * pipe[(i + c) % frames],
    )
  }
  // Lower orders radiated through the block and transmission mounts.
  // Two unequal banks couple successive combustion strokes differently.
  // The slower return pulse is deliberately asymmetric and a little irregular.
  function mechanical() {
    const frames = 64 * cycle
    const trace = new Float32Array(frames)
    for (let i = 0; i < 64 * 6; i++) {
      const phase = ((i + 0.06 * noise()) * cycle) / 6
      const energy = [1, 0.13, 0.77, 0.18, 1.09, 0.23][i % 6] * (1 + 0.33 * noise())
      const width = rate * (0.0045 + 0.001 * noise())
      for (let j = 0; j < width * 2.8; j++) {
        const frame = Math.ceil(phase) + j
        const t = (frame - phase) / width
        const crank = Math.sin(tau * t * 0.88)
        const knock = Math.sin(tau * t * 2.72)
        trace[(frame + frames) % frames] += energy * Math.exp(-2.73 * t) * (crank + 0.21 * knock)
      }
    }
    let dc = 0
    for (const x of trace) dc += x / frames
    return make(frames, (_, i) => trace[i] - dc)
  }
  function hit(length, hz, endHz, decay, rattle) {
    let smooth = 0
    return make(Math.floor(rate * length), (t) => {
      const age = t / length
      const env = (1 - Math.exp(-t * 2750)) * Math.exp(-age * decay) * (1 - age)
      const ring = Math.sin(tau * t * (hz + 0.5 * (endHz - hz) * age))
      const grit = noise()
      smooth += 0.19 * (grit - smooth)
      return (
        env * (ring + 0.39 * Math.sin(tau * t * hz * 2.27) + rattle * (smooth + grit * Math.exp(-t * 108)))
      )
    })
  }
  function crack(length, sharp) {
    let dark = 0,
      filtered = 0
    const taps = sharp
      ? [0, 0.007, 0.023, 0.063, 0.089, 0.162, 0.205]
      : [0, 0.019, 0.063, 0.088, 0.14, 0.176, 0.183, 0.257, 0.283]
    return make(Math.ceil(rate * length), (t) => {
      let env = 0
      for (let i = 0; i < taps.length; i++) {
        const d = t - taps[i]
        if (d >= 0) env += (Math.exp(-d * (sharp ? 133 : 76)) * (1 - Math.exp(-d * 4800))) / (1 + 0.33 * i)
      }
      const x = noise()
      filtered += 0.46 * (x - filtered)
      dark += 0.12 * (filtered - dark)
      const body = sharp ? 0.42 * filtered + 0.26 * x + 0.33 * dark : dark + 0.15 * filtered
      return (
        env * (body + 0.083 * Math.sin(tau * t * (sharp ? 2860 : 712)) + 0.047 * Math.sin(tau * t * 1320))
      )
    })
  }
  // Eight different contacts per loop. Playback speed controls how often
  // the tyre or suspension strikes without creating nodes every frame.
  const stride = Math.round(rate / 18)
  function roll(flat) {
    let low = 0
    return make(stride * 8, (t, i) => {
      const age = (i % stride) / stride
      const weight = 0.8 + 0.16 * Math.sin(4.2 * Math.floor(i / stride))
      const env = (1 - Math.exp(-age * 62)) * Math.exp(-age * (flat ? 8 : 4.7)) * (1 - age)
      low += 0.094 * (noise() - low)
      return (
        weight *
        env *
        (Math.sin(tau * age * (flat ? 4.7 : 3.45)) + low * 2.24 + (flat ? 0.35 : 0.05) * noise())
      )
    })
  }
  // Individual pebbles strike the floor at irregular intervals, in
  // addition to the continuous tyre noise over the loose surface.
  function gravel() {
    const frames = rate * 2
    const taps = new Float32Array(frames)
    for (let i = 0; i < 225; i++) {
      const offset = Math.floor((1 + noise()) * 0.5 * frames)
      const strength = (0.5 + 0.5 * noise()) ** 2
      const hz = 1780 + noise() * 1170
      for (let j = 0; j < rate * 0.014; j++) {
        const t = j / rate
        const envelope = strength * Math.exp(-t * 472)
        taps[(offset + j) % frames] += envelope * (Math.sin(tau * hz * t) + 0.63 * noise())
      }
    }
    return make(frames, (_, i) => taps[i])
  }
  // The wrench hammers under load, then spins up as the centre nut
  // comes free. Fitting a fresh wheel reverses the order of those sounds.
  function wrench(fitting) {
    const seconds = fitting ? 0.257 : 0.218
    const impacts = fitting ? [0.114, 0.139, 0.166, 0.186, 0.209] : [0.006, 0.031, 0.054, 0.071]
    let rotor = 0,
      low = 0
    return make(Math.ceil(rate * seconds), (t) => {
      const age = t / seconds
      const spin = fitting
        ? (1 - Math.exp(-t * 93)) / (1 + Math.exp((t - 0.115) * 55))
        : 1 / (1 + Math.exp((0.08 - t) * 52))
      const envelope = (1 - Math.exp(-t * 620)) * (1 - Math.exp((age - 1) * 13))
      const jet = noise()
      low += 0.48 * (jet - low)
      rotor += (tau * (243 + 372 * spin + 9 * low)) / rate
      const air = 0.29 * low + 0.43 * jet
      const motor = 0.46 * Math.sin(rotor) + 0.37 * Math.sin(2 * rotor) + 0.17 * Math.sin(4 * rotor)
      let hammer = 0
      for (const at of impacts) {
        const d = t - at
        if (d >= 0 && d < 0.036) {
          const socket = Math.sin(tau * d * 1090) + 0.47 * Math.sin(tau * d * 2493)
          hammer += Math.exp(-d * 188) * (socket + 2.5 * low + 0.76 * jet)
        }
      }
      return envelope * (air + (0.18 + 0.58 * spin) * motor + 1.55 * hammer)
    })
  }
  function impacts() {
    return {
      impact: hit(0.52, 94, 34, 4.3, 1.82),
      snap: crack(0.32, true),
      debris: crack(0.43, false),
    }
  }
  if (impactsOnly) return { ...impacts(), flat: roll(true), contactsPerSecond: rate / stride }
  return {
    exhaust: combustion(false),
    inlet: combustion(true),
    block: mechanical(),
    rpm: (120 * rate) / cycle,
    noise: make(rate * 3, noise, 0.55),
    clunk: hit(0.115, 163, 65, 5, 1.76),
    pop: hit(0.143, 189, 69, 5, 3.15),
    ...impacts(),
    kerb: roll(false),
    flat: roll(true),
    contactsPerSecond: rate / stride,
    stones: gravel(),
    jack: hit(0.24, 118, 46, 5.3, 1.83),
    remove: wrench(false),
    tighten: wrench(true),
    clear: make(Math.ceil(rate * 0.094), (t) => {
      const envelope = Math.min(1, t * 180, (0.094 - t) * 27)
      return envelope * Math.sin(tau * 1385 * t)
    }),
  }
}
