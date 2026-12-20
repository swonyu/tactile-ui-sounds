import assert from 'node:assert/strict'
import test from 'node:test'
import { createTactile } from '../src/trigger.mjs'

function stub(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original)
    else delete globalThis[key]
  })
}

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const ok = { ok: true, arrayBuffer: async () => new ArrayBuffer(16) }

function browser(t) {
  const f = {
    urls: [], voices: [], gains: [], opens: 0, closes: 0, resumes: 0, decodes: 0,
    request: async () => ok,
    decode: async bytes => ({ bytes }),
    resume: async ctx => { ctx.state = 'running' }
  }
  class AudioContext {
    state = 'suspended'
    destination = {}
    constructor() { f.opens++ }
    resume() { f.resumes++; return f.resume(this) }
    decodeAudioData(bytes) { f.decodes++; return f.decode(bytes) }
    async close() { f.closes++; this.state = 'closed' }
    createGain() {
      const gain = { gain: {}, connect(to) { this.to = to }, disconnect() { this.to = null } }
      f.gains.push(gain)
      return gain
    }
    createBufferSource() {
      const voice = {
        connect(to) { this.to = to },
        disconnect() { this.to = null },
        start() {
          assert.equal(this.started, undefined)
          if (f.startError) throw f.startError
          this.started = true
        }
      }
      f.voices.push(voice)
      return voice
    }
  }
  stub(t, 'AudioContext', AudioContext)
  stub(t, 'webkitAudioContext', undefined)
  stub(t, 'fetch', async (url, options) => {
    f.urls.push(String(url))
    return f.request(url, options)
  })
  return f
}

test('creation and unused disposal have no network or audio side effects', async t => {
  const f = browser(t)
  const player = createTactile()
  await player.dispose()
  await player.dispose()
  await assert.rejects(player.play('Paper', 'open'), /disposed/)
  await assert.rejects(player.preload(), /disposed/)
  assert.deepEqual([f.opens, f.closes, f.urls.length], [0, 0, 0])
})

test('the default preload targets exactly the twelve bundled WAVs and stays silent', async t => {
  const f = browser(t)
  const player = createTactile()
  await player.preload('Paper')
  assert.equal(f.urls.length, 4)
  await player.preload()
  await player.preload()
  const expected = ['Paper', 'Ceramic', 'Relay'].flatMap(m =>
    ['press', 'open', 'confirm', 'error'].map(a =>
      new URL(`../audio/WAV/${m}/${a}_01.wav`, import.meta.url).href))
  assert.deepEqual(f.urls, expected)
  assert.deepEqual([f.opens, f.resumes, f.decodes, f.voices.length], [1, 0, 12, 0])
  await player.play('Ceramic', 'confirm')
  assert.deepEqual([f.urls.length, f.decodes, f.voices.length], [12, 12, 1])
  assert.equal(f.gains[0].gain.value, 0.8)
  await player.dispose()
})

test('a URL base can omit its final slash and request only Ogg', async t => {
  const f = browser(t)
  const base = new URL('https://game.example/assets/effects')
  const player = createTactile({ base, volume: 0, format: 'ogg' })
  await player.play('Relay', 'error')
  assert.deepEqual(f.urls, ['https://game.example/assets/effects/OGG/Relay/error_01.ogg'])
  assert.equal(base.href, 'https://game.example/assets/effects')
  assert.equal(f.gains[0].gain.value, 0)
  await player.dispose()
})

test('the first play resumes in the event handler and repeated hits share one decode', async t => {
  const f = browser(t)
  const gate = deferred()
  f.request = () => gate.promise
  const player = createTactile({ base: './sfx', volume: 0.5 })
  const first = player.play('Paper', 'press')
  assert.equal(f.resumes, 1)
  const second = player.play('Paper', 'press')
  gate.resolve(ok)
  await Promise.all([first, second])
  const path = new URL('../src/sfx/WAV/Paper/press_01.wav', import.meta.url)
  assert.deepEqual(f.urls, [path.href])
  assert.deepEqual([f.opens, f.decodes, f.gains.length, f.voices.length], [1, 1, 1, 2])
  const [a, b] = f.voices
  assert.notEqual(a, b)
  assert.equal(a.buffer, b.buffer)
  assert.ok(a.started && b.started)
  assert.equal(a.to.gain.value, 0.5)
  a.onended()
  assert.equal(a.to, null)
  assert.equal(b.to, f.gains[0])
  await Promise.all([player.dispose(), player.dispose()])
  assert.equal(f.gains[0].to, null)
  assert.equal(f.closes, 1)
})

test('bad settings and invalid clip names issue no requests', async t => {
  const f = browser(t)
  for (const volume of [-0.001, 1.01, NaN, Infinity, '1', null]) {
    assert.throws(() => createTactile({ volume }), RangeError)
  }
  assert.throws(() => createTactile({ format: 'mp3' }), RangeError)
  const player = createTactile()
  await assert.rejects(player.play('../Paper', 'press'), RangeError)
  await assert.rejects(player.play('Paper', '../press'), RangeError)
  await assert.rejects(player.play('Paper', 'hover'), RangeError)
  await assert.rejects(player.preload(null), RangeError)
  assert.deepEqual([f.opens, f.urls.length], [0, 0])
})

test('missing browser APIs fail with a direct message', async t => {
  const f = browser(t)
  const player = createTactile()
  const audio = globalThis.AudioContext
  globalThis.AudioContext = undefined
  await assert.rejects(player.play('Relay', 'open'), /Web Audio/)
  globalThis.AudioContext = audio
  globalThis.fetch = undefined
  await assert.rejects(player.preload(), /fetch/)
  assert.equal(f.opens, 0)
})

test('failures evict only the bad promise and leave the other clips usable', async t => {
  const f = browser(t)
  const player = createTactile()
  await player.play('Paper', 'press')
  f.request = async () => ({ ok: false, status: 404 })
  await assert.rejects(player.play('Paper', 'error'), /Paper\/error_01.wav.*404/)
  f.request = async () => { throw new Error('offline') }
  await assert.rejects(player.play('Paper', 'error'), /offline/)
  f.request = async () => ok
  f.decode = async () => { throw new Error('bad audio') }
  await assert.rejects(player.play('Paper', 'error'), /bad audio/)
  f.decode = async () => ({})
  await player.play('Paper', 'error')
  await player.play('Paper', 'press')
  assert.deepEqual([f.urls.length, f.decodes, f.voices.length], [5, 3, 3])
  await player.dispose()
})

test('resume and playback errors are reported without leaving a connected voice', async t => {
  const f = browser(t)
  const player = createTactile()
  f.resume = async () => { throw new Error('gesture required') }
  await assert.rejects(player.play('Paper', 'open'), /gesture required/)
  assert.equal(f.urls.length, 0)
  f.resume = async ctx => { ctx.state = 'running' }
  f.startError = new Error('cannot start')
  await assert.rejects(player.play('Paper', 'open'), /cannot start/)
  assert.equal(f.voices[0].to, null)
  f.startError = undefined
  await player.play('Paper', 'open')
  assert.equal(f.voices[1].started, true)
  await player.dispose()
})

test('dispose aborts all pending fetches and prevents playback', async t => {
  const f = browser(t)
  const player = createTactile()
  let aborted = 0
  f.request = (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => { aborted++; reject(signal.reason) }, { once: true })
  })
  const preloading = assert.rejects(player.preload('Ceramic'), /disposed/)
  await player.dispose()
  await preloading
  assert.deepEqual([aborted, f.decodes, f.voices.length, f.closes], [4, 0, 0, 1])
})

test('a decode finishing after disposal cannot start a voice', async t => {
  const f = browser(t)
  const started = deferred()
  const finish = deferred()
  f.decode = () => { started.resolve(); return finish.promise }
  const player = createTactile()
  const playing = assert.rejects(player.play('Relay', 'press'), /disposed/)
  await started.promise
  await player.dispose()
  finish.resolve({})
  await playing
  assert.equal(f.voices.length, 0)
})

function manualClock(t) {
  const timers = new Set()
  stub(t, 'setTimeout', (fn, ms) => {
    assert.ok(ms > 0 && ms < 3000)
    timers.add(fn)
    return fn
  })
  stub(t, 'clearTimeout', fn => timers.delete(fn))
  return () => {
    assert.equal(timers.size, 1)
    for (const fn of timers) fn()
  }
}

test('a blocked gesture expires and never starts on the next unlock', async t => {
  const f = browser(t)
  const expire = manualClock(t)
  const blocked = deferred()
  f.resume = () => blocked.promise
  const player = createTactile()
  const stale = assert.rejects(player.play('Paper', 'error'), /user gesture/)
  expire()
  await stale
  f.resume = async ctx => { ctx.state = 'running'; blocked.resolve() }
  await player.play('Paper', 'confirm')
  assert.equal(f.voices.length, 1)
  assert.equal(f.urls.length, 1)
  assert.match(f.urls[0], /confirm_01.wav$/)
  await player.dispose()
})

test('disposing a blocked player rejects play without waiting for resume', async t => {
  const f = browser(t)
  f.resume = () => new Promise(() => {})
  const player = createTactile()
  const attempt = assert.rejects(player.play('Paper', 'open'), /disposed/)
  await player.dispose()
  await attempt
  assert.deepEqual([f.urls.length, f.voices.length, f.closes], [0, 0, 1])
})

test('a slow load cannot sound late but its buffer remains useful for another trigger', async t => {
  const f = browser(t)
  const expire = manualClock(t)
  const started = deferred()
  const finish = deferred()
  f.decode = () => { started.resolve(); return finish.promise }
  const player = createTactile()
  const old = assert.rejects(player.play('Relay', 'press'), /too long/)
  await started.promise
  expire()
  await old
  finish.resolve({})
  await player.play('Relay', 'press')
  assert.deepEqual([f.urls.length, f.decodes, f.voices.length], [1, 1, 1])
  await player.dispose()
})
