import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

function injectSwBuildId(): Plugin {
  return {
    name: 'injectSwBuildId',
    apply: 'build',
    closeBundle() {
      const id = Date.now().toString(36)
      const file = resolve(process.cwd(), 'dist/sw.js')
      if (existsSync(file)) {
        writeFileSync(file, readFileSync(file, 'utf8').replace('__BUILD_ID__', id))
      }
    },
  }
}

export default defineConfig({
  base: process.env.PAGES_BASE ?? '/',
  plugins: [react(), injectSwBuildId()],
  build: { outDir: 'dist', assetsDir: 'assets' },
})
