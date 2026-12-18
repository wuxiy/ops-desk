import { defineConfig } from 'vite'

export default defineConfig({
  root: 'desktop/renderer',
  build: {
    outDir: '../../dist/ui',
    emptyOutDir: true,
    target: 'es2023',
    modulePreload: false,
    rollupOptions: {
      output: { entryFileNames: 'app.js', assetFileNames: 'app[extname]' }
    }
  }
})
