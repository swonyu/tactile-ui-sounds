const materials = ['Paper', 'Ceramic', 'Relay']
const actions = ['press', 'open', 'confirm', 'error']

/** Create one player per game. Call play from a user gesture to unlock audio. */
export function createTactile({ base = '../audio/', volume = 0.8, format = 'wav' } = {}) {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
    throw new RangeError('Volume must be a number from 0 to 1')
  }
  if (format !== 'wav' && format !== 'ogg') throw new RangeError('Use wav or ogg')
  const root = new URL(base, import.meta.url)
  if (!root.pathname.endsWith('/')) root.pathname += '/'

  const clips = new Map()
  let context, output, requests, closing
  let disposed = false

  function check() {
    if (disposed) throw new Error('Tactile player is disposed')
  }

  function audio() {
    check()
    if (context) return context
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext
    if (typeof Audio !== 'function' || typeof fetch !== 'function' || typeof AbortController !== 'function') {
      throw new Error('Tactile needs Web Audio, fetch and AbortController')
    }
    requests = new AbortController()
    context = new Audio()
    return context
  }

  // Never play a stale UI event after a later gesture unlocks audio or a
  // slow download completes. Keep successful late decodes for the next hit.
  async function wait(work, timeoutMessage, ms = 1200) {
    const { signal } = requests
    let timer, cancel
    const interrupted = new Promise((resolve, reject) => {
      cancel = () => reject(new Error('Tactile player is disposed'))
      signal.addEventListener('abort', cancel, { once: true })
      timer = setTimeout(() => reject(new Error(timeoutMessage)), ms)
    })
    try {
      return await Promise.race([work, interrupted])
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
    }
  }

  async function read(ctx, path, signal) {
    const response = await fetch(new URL(path, root), { signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const bytes = await response.arrayBuffer()
    if (signal.aborted) throw signal.reason
    return ctx.decodeAudioData(bytes)
  }

  // One deadline per shared load, independent of individual play attempts.
  // Only the winning promise owns the cache entry, even if an old decode
  // finishes after a timeout and a retry.
  function load(ctx, material, action) {
    const path = `${format.toUpperCase()}/${material}/${action}_01.${format}`
    if (!clips.has(path)) {
      const request = new AbortController()
      const work = read(ctx, path, request.signal)
      const pending = wait(work, 'Clip load timed out', 8000).catch(cause => {
        if (clips.get(path) === pending) clips.delete(path)
        request.abort()
        check()
        throw new Error(`Cannot load ${path}: ${cause.message}`, { cause })
      })
      clips.set(path, pending)
    }
    return clips.get(path)
  }

  /** Decode all twelve clips or just the four for one material. */
  async function preload(material) {
    check()
    const selected = material === undefined ? materials : [material]
    if (!selected.every(m => materials.includes(m))) throw new RangeError('Unknown material')
    const ctx = audio()
    await Promise.all(selected.flatMap(m => actions.map(a => load(ctx, m, a))))
    check()
  }

  /** Resolve once playback starts. Each trigger gets an independent voice. */
  async function play(material, action) {
    check()
    if (!materials.includes(material) || !actions.includes(action)) {
      throw new RangeError('Unknown material or action')
    }
    const ctx = audio()
    // Resume within the gesture, before yielding to a fetch or decode.
    const blocked = 'Start audio from a user gesture'
    if (ctx.state !== 'running') await wait(ctx.resume(), blocked)
    check()
    if (ctx.state !== 'running') throw new Error(blocked)
    const buffer = await wait(load(ctx, material, action), 'Clip took too long to start')
    check()
    if (ctx.state !== 'running') throw new Error(blocked)
    if (!output) {
      const gain = ctx.createGain()
      gain.gain.value = volume
      gain.connect(ctx.destination)
      output = gain
    }
    const voice = ctx.createBufferSource()
    voice.buffer = buffer
    voice.connect(output)
    voice.onended = () => voice.disconnect()
    try {
      voice.start()
    } catch (error) {
      voice.disconnect()
      throw error
    }
  }

  /** Stop the player and cancel outstanding requests. Safe to call twice. */
  async function dispose() {
    if (!disposed) {
      disposed = true
      requests?.abort()
      clips.clear()
      output?.disconnect()
      closing = context?.close()
      output = context = requests = undefined
    }
    await closing
  }

  return { preload, play, dispose }
}
