import { build } from 'esbuild'

await build({
  entryPoints: { main: 'desktop/main/index.ts', preload: 'desktop/preload/index.ts' },
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
})
