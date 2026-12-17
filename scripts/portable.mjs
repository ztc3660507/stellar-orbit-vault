import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// A separate file:// preview. The Netlify build keeps its cacheable chunks.
const dir = process.argv[2] ?? 'web/dist'
const result = await build({
  root: 'web',
  configFile: false,
  plugins: [react()],
  build: {
    target: 'es2022',
    write: false,
    assetsInlineLimit: 2000000,
    cssCodeSplit: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
const files = (Array.isArray(result) ? result : [result]).flatMap((bundle) => bundle.output)
const js = files.filter((file) => file.type === 'chunk')
if (js.length !== 1) throw new Error('Expected a single JS bundle')
const css = files
  .filter((file) => file.fileName.endsWith('.css'))
  .map((f) => f.source)
  .join('\n')
const logo = 'data:image/svg+xml;base64,' + readFileSync('web/public/orbit.svg').toString('base64')
const html = readFileSync('web/index.html', 'utf8')
  .replace(
    '<script type="module" src="/src/main.tsx"></script>',
    () => '<script type="module">' + js[0].code.replaceAll('</script', '<\\/script') + '</script>',
  )
  .replace('</head>', () => '<style>' + css + '</style></head>')
  .replaceAll('./orbit.svg', logo)
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'OrbitVault.html'), html)
