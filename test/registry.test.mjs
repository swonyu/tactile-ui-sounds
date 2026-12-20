import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { buildRegistry } from '../registry/build.mjs'

const root = new URL('../', import.meta.url)
const materials = ['Paper', 'Ceramic', 'Relay']
const cues = ['press', 'open', 'confirm', 'error']
const read = (file, encoding) => readFile(new URL(file, root), encoding)
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
  else delete globalThis.window
})

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

async function installed(material) {
  const item = JSON.parse(await read('docs/r/tactile-' + material.toLowerCase() + '.json', 'utf8'))
  const js = stripTypeScriptTypes(item.files[0].content)
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
}

function audioMock(behavior = {}) {
  const contexts = []
  class Context {
    constructor() {
      this.state = behavior.state ?? 'running'
      this.destination = {}
      this.decoded = []
      this.sources = []
      this.gains = []
      this.resumes = 0
      this.closes = 0
      contexts.push(this)
    }
    resume() {
      this.resumes++
      if (behavior.resume) return behavior.resume(this)
      this.state = 'running'
      return Promise.resolve()
    }
    decodeAudioData(bytes) {
      this.decoded.push(Buffer.from(bytes))
      if (behavior.decode) return behavior.decode(this, bytes)
      return Promise.resolve({ bytes })
    }
    createBufferSource() {
      const source = {
        onended: null, started: 0, stopped: 0, disconnected: 0,
        connect() {},
        disconnect() { this.disconnected++ },
        start() {
          if (behavior.startFailure) throw new Error('start failed')
          this.started++
        },
        stop() { this.stopped++ },
      }
      this.sources.push(source)
      return source
    }
    createGain() {
      const gain = { gain: { value: 1 }, connect() {}, disconnect() { this.disconnected = true } }
      this.gains.push(gain)
      return gain
    }
    close() {
      this.closes++
      if (behavior.close) return behavior.close(this)
      this.state = 'closed'
      return Promise.resolve()
    }
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { AudioContext: Context } })
  return contexts
}

test('generated index and items are deterministic and contain only the original WAVs', async () => {
  const first = await buildRegistry()
  assert.deepEqual([...first], [...await buildRegistry()])
  assert.equal(first.size, 4)
  for (const [name, expected] of first) assert.equal(await read('docs/r/' + name, 'utf8'), expected)
  const index = JSON.parse(first.get('registry.json'))
  assert.equal(index.name, 'tactile-ui-sounds')
  assert.equal(index.homepage, 'https://swonyu.github.io/tactile-ui-sounds/')
  assert.deepEqual(index.items.map(item => item.name), materials.map(m => 'tactile-' + m.toLowerCase()))
  const usage = (await read('USAGE.txt', 'utf8')).trimEnd()
  for (const material of materials) {
    const name = 'tactile-' + material.toLowerCase()
    const item = JSON.parse(first.get(name + '.json'))
    assert.equal(item.$schema, 'https://ui.shadcn.com/schema/registry-item.json')
    assert.equal(item.type, 'registry:lib')
    assert.equal(item.files.length, 1)
    const file = item.files[0]
    assert.equal(file.type, 'registry:lib')
    assert.equal(file.target, '@lib/' + name + '.ts')
    assert.equal(file.path, 'lib/' + name + '.ts')
    const { content, ...metadata } = file
    assert.deepEqual(index.items.find(i => i.name === name).files, [metadata])
    assert.ok(content.includes(usage.split('\n').map(line => line ? ' * ' + line : ' *').join('\n')))
    assert.ok(content.includes('https://github.com/swonyu/tactile-ui-sounds/blob/main/USAGE.txt'))
    assert.doesNotMatch(content, /\b(?:fetch|XMLHttpRequest|localStorage|sendBeacon)\s*[.(]/)
    assert.doesNotMatch(content, /(?:\/Users\/|https?:\/\/[^\s]*gumroad)/)
    for (const cue of cues) {
      const match = content.match(new RegExp('^  ' + cue + ': "([A-Za-z0-9+/=]+)",$', 'm'))
      assert.ok(match, material + ' ' + cue)
      const wav = Buffer.from(match[1], 'base64')
      assert.deepEqual(wav, await read('audio/WAV/' + material + '/' + cue + '_01.wav'))
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
      assert.equal(wav.toString('ascii', 8, 12), 'WAVE')
      assert.equal(wav.readUInt16LE(20), 1)
      assert.equal(wav.readUInt16LE(22), 1)
      assert.equal(wav.readUInt32LE(24), 48000)
      assert.equal(wav.readUInt16LE(34), 24)
    }
  }
})

test('all modules import without a browser and validate volume', async () => {
  delete globalThis.window
  for (const material of materials) {
    const mod = await installed(material)
    const create = mod['create' + material + 'Sounds']
    assert.equal(typeof create, 'function')
    for (const volume of [-0.01, 1.01, NaN, Infinity, '0.5', null]) {
      assert.throws(() => create({ volume }), RangeError)
    }
    for (const volume of [0, 1, undefined]) {
      const player = create({ volume })
      assert.equal(await player.play('press'), false)
      assert.equal(await player.dispose(), true)
      assert.equal(await player.play('press'), false)
    }
  }
})

test('each material lazily decodes once per cue and overlaps playback', async () => {
  const contexts = audioMock()
  for (const material of materials) {
    const mod = await installed(material)
    const count = contexts.length
    const player = mod['create' + material + 'Sounds']({ volume: 0.35 })
    assert.equal(contexts.length, count)
    assert.equal(await player.play('__proto__'), false)
    assert.equal(await player.play({ toString() { throw new Error('invalid') } }), false)
    assert.equal(contexts.length, count)
    assert.deepEqual(await Promise.all(cues.map(cue => player.play(cue))), [true, true, true, true])
    const ctx = contexts.at(-1)
    assert.equal(ctx.decoded.length, 4)
    for (let i = 0; i < cues.length; i++) {
      assert.deepEqual(ctx.decoded[i], await read('audio/WAV/' + material + '/' + cues[i] + '_01.wav'))
    }
    assert.equal(await player.play('press'), true)
    assert.equal(ctx.decoded.length, 4)
    assert.equal(ctx.sources.length, 5)
    assert.ok(ctx.sources.every(source => source.started === 1))
    assert.ok(ctx.gains.every(gain => gain.gain.value === 0.35))
    ctx.sources[0].onended()
    assert.equal(ctx.sources[0].disconnected, 1)
    await player.dispose()
    await player.dispose()
    assert.equal(ctx.closes, 1)
    assert.ok(ctx.sources.slice(1).every(source => source.stopped === 1))
    assert.equal(await player.play('press'), false)
  }
})

test('blocked resume and failed decode can be retried after a new gesture', async () => {
  let resumeAttempts = 0
  let decodeAttempts = 0
  const contexts = audioMock({
    state: 'suspended',
    resume(ctx) {
      if (++resumeAttempts === 1) return Promise.reject(new Error('blocked'))
      ctx.state = 'running'
      return Promise.resolve()
    },
    decode(ctx) {
      if (++decodeAttempts === 1) return Promise.reject(new Error('bad decode'))
      return Promise.resolve({})
    },
  })
  const { createPaperSounds } = await installed('Paper')
  const player = createPaperSounds()
  assert.equal(await player.play('confirm'), false)
  assert.equal(await player.play('confirm'), true)
  assert.equal(contexts[0].sources.length, 1)
  assert.equal(decodeAttempts, 2)
  await player.dispose()
})

test('late resume cannot play after timeout and a later gesture can retry', async () => {
  const pending = deferred()
  let attempts = 0
  const contexts = audioMock({
    state: 'suspended',
    resume(ctx) {
      if (++attempts === 1) return pending.promise
      ctx.state = 'running'
      return Promise.resolve()
    },
  })
  const { createRelaySounds } = await installed('Relay')
  const player = createRelaySounds()
  assert.equal(await player.play('open'), false)
  pending.resolve()
  await Promise.resolve()
  assert.equal(contexts[0].sources.length, 0)
  assert.equal(await player.play('open'), true)
  assert.equal(contexts[0].sources.length, 1)
  assert.equal(contexts[0].resumes, 2)
  await player.dispose()
})

test('disposal during decode prevents playback and voices are bounded', async () => {
  const pending = deferred()
  const behavior = { decode: () => pending.promise }
  const contexts = audioMock(behavior)
  const { createCeramicSounds } = await installed('Ceramic')
  const first = createCeramicSounds()
  const play = first.play('error')
  await Promise.resolve()
  await first.dispose()
  pending.resolve({})
  assert.equal(await play, false)
  assert.equal(contexts[0].sources.length, 0)
  delete behavior.decode
  const second = createCeramicSounds()
  for (let i = 0; i < 20; i++) assert.equal(await second.play('press'), true)
  const ctx = contexts[1]
  assert.equal(ctx.sources.slice(0, 4).filter(s => s.stopped === 1).length, 4)
  await second.dispose()
  assert.ok(ctx.sources.every(s => s.stopped === 1))
})

test('a start failure cleans up and permits another attempt', async () => {
  const behavior = { startFailure: true }
  const contexts = audioMock(behavior)
  const { createPaperSounds } = await installed('Paper')
  const player = createPaperSounds()
  assert.equal(await player.play('press'), false)
  assert.equal(contexts[0].sources[0].disconnected, 1)
  behavior.startFailure = false
  assert.equal(await player.play('press'), true)
  assert.equal(contexts[0].decoded.length, 1)
  await player.dispose()
})

test('a stalled decode is dropped and can be retried without late playback', async () => {
  const pending = deferred()
  let attempts = 0
  const contexts = audioMock({
    decode() {
      return ++attempts === 1 ? pending.promise : Promise.resolve({})
    },
  })
  const { createPaperSounds } = await installed('Paper')
  const player = createPaperSounds()
  assert.equal(await player.play('open'), false)
  assert.equal(await player.play('open'), true)
  pending.resolve({})
  await Promise.resolve()
  assert.equal(attempts, 2)
  assert.equal(contexts[0].sources.length, 1)
  await player.dispose()
})

test('missing audio support returns false and a closed context is replaced', async () => {
  const { createRelaySounds } = await installed('Relay')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
  const player = createRelaySounds()
  assert.equal(await player.play('press'), false)
  const contexts = audioMock()
  assert.equal(await player.play('press'), true)
  contexts[0].state = 'closed'
  assert.equal(await player.play('press'), true)
  assert.equal(contexts.length, 2)
  assert.equal(contexts[1].decoded.length, 1)
  await player.dispose()
})

test('dispose stops playback immediately and retries a rejected close', async () => {
  let attempts = 0
  const contexts = audioMock({
    close(ctx) {
      if (++attempts === 1) return Promise.reject(new Error('close failed'))
      ctx.state = 'closed'
      return Promise.resolve()
    },
  })
  const { createPaperSounds } = await installed('Paper')
  const player = createPaperSounds()
  assert.equal(await player.play('press'), true)
  const first = player.dispose()
  assert.equal(contexts[0].sources[0].stopped, 1)
  assert.equal(player.dispose(), first)
  assert.equal(await player.play('press'), false)
  assert.equal(await first, false)
  assert.equal(contexts[0].state, 'running')
  assert.equal(await player.dispose(), true)
  assert.equal(await player.dispose(), true)
  assert.equal(contexts[0].closes, 2)
})

test('a timed out close is not duplicated and a later rejection permits retry', async () => {
  const pending = deferred()
  let attempts = 0
  const contexts = audioMock({
    close(ctx) {
      if (++attempts === 1) return pending.promise
      ctx.state = 'closed'
      return Promise.resolve()
    },
  })
  const { createCeramicSounds } = await installed('Ceramic')
  const player = createCeramicSounds()
  assert.equal(await player.play('open'), true)
  assert.equal(await player.dispose(), false)
  for (let i = 0; i < 10; i++) assert.equal(await player.dispose(), false)
  assert.equal(contexts[0].closes, 1)
  pending.reject(new Error('late rejection'))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(await player.dispose(), true)
  assert.equal(await player.dispose(), true)
  assert.equal(contexts[0].closes, 2)
})

test('a late close is recognized without closing the context again', async () => {
  const pending = deferred()
  const contexts = audioMock({ close: () => pending.promise })
  const { createRelaySounds } = await installed('Relay')
  const player = createRelaySounds()
  assert.equal(await player.play('error'), true)
  assert.equal(await player.dispose(), false)
  contexts[0].state = 'closed'
  pending.resolve()
  assert.equal(await player.dispose(), true)
  assert.equal(contexts[0].closes, 1)
})

test('a pending close can become observable before its promise settles', async () => {
  const pending = deferred()
  const contexts = audioMock({ close: () => pending.promise })
  const { createPaperSounds } = await installed('Paper')
  const player = createPaperSounds()
  assert.equal(await player.play('press'), true)
  assert.equal(await player.dispose(), false)
  contexts[0].state = 'closed'
  assert.equal(await player.dispose(), true)
  pending.resolve()
  assert.equal(contexts[0].closes, 1)
})

test('a synchronous close error or an open context after close can be retried', async () => {
  let attempts = 0
  const contexts = audioMock({
    close(ctx) {
      if (++attempts === 1) throw new Error('close failed')
      if (attempts === 2) return Promise.resolve()
      ctx.state = 'closed'
      return Promise.resolve()
    },
  })
  const { createPaperSounds } = await installed('Paper')
  const player = createPaperSounds()
  assert.equal(await player.play('confirm'), true)
  assert.equal(await player.dispose(), false)
  assert.equal(await player.dispose(), false)
  assert.equal(await player.dispose(), true)
  assert.equal(contexts[0].closes, 3)
})
