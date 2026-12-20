import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const materials = ['Paper', 'Ceramic', 'Relay']
const cues = ['press', 'open', 'confirm', 'error']
const schema = 'https://ui.shadcn.com/schema/'
const homepage = 'https://swonyu.github.io/tactile-ui-sounds/'

export async function buildRegistry() {
  const template = await readFile(path.join(root, 'registry/sounds.ts.template'), 'utf8')
  const usage = (await readFile(path.join(root, 'USAGE.txt'), 'utf8')).trimEnd()
  if (usage.includes('*/')) throw new Error('Usage notice cannot be embedded in a comment')
  const notice = usage.split('\n').map(line => line ? ' * ' + line : ' *').join('\n')
  const items = []
  const outputs = new Map()
  for (const material of materials) {
    const name = 'tactile-' + material.toLowerCase()
    const entries = []
    for (const cue of cues) {
      const wav = await readFile(path.join(root, 'audio/WAV', material, cue + '_01.wav'))
      entries.push('  ' + cue + ': "' + wav.toString('base64') + '",')
    }
    const content = template.replaceAll('__MATERIAL__', material).replace('__USAGE__', () => notice).replace('__AUDIO__', entries.join('\n'))
    const file = { path: 'lib/' + name + '.ts', type: 'registry:lib', target: '@lib/' + name + '.ts' }
    const item = {
      name,
      type: 'registry:lib',
      title: 'Tactile ' + material,
      description: 'Four ' + material.toLowerCase() + ' interface sounds with a local Web Audio player.',
      files: [file],
    }
    items.push(item)
    const payload = { $schema: schema + 'registry-item.json', ...item, files: [{ ...file, content }] }
    outputs.set(name + '.json', JSON.stringify(payload, null, 2) + '\n')
  }
  const index = { $schema: schema + 'registry.json', name: 'tactile-ui-sounds', homepage, items }
  outputs.set('registry.json', JSON.stringify(index, null, 2) + '\n')
  return outputs
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check')
  const outputs = await buildRegistry()
  const out = path.join(root, 'docs/r')
  if (!check) await mkdir(out, { recursive: true })
  for (const [name, content] of outputs) {
    const dest = path.join(out, name)
    if (check) {
      if (await readFile(dest, 'utf8') !== content) throw new Error('Registry output differs: ' + name)
    } else {
      await writeFile(dest, content)
    }
  }
  console.log(check ? 'Registry outputs match' : 'Registry outputs written')
}
