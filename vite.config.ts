import {defineConfig} from 'vite'
import {createSimulation} from './src/sim/index.ts'
import {coop} from './src/net/vite.ts'

export default defineConfig({
  plugins: [coop({createSimulation,warmupMs:3000})],
})
