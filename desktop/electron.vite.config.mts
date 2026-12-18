import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

const shared = { alias: { '@shared': resolve(import.meta.dirname, 'src/shared') } }

export default defineConfig({
  main: { resolve: shared },
  preload: {},
  renderer: { resolve: shared, plugins: [react()] },
})
