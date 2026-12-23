import { defineConfig } from 'vite'
import { createSimulation } from './src/sim/index.ts'
import { coop } from './src/net/vite.ts'
import { delivery } from './src/build/delivery.ts'

export default defineConfig({
  // Cache Three separately from the hangar and the changing procedural models.
  build: {
    rolldownOptions: {
      input: ['index.html', 'models.html'],
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'environments',
              includeDependenciesRecursively: false,
              test: /[\\/]render[\\/](arena|terrain|objects)([\\/]|\.ts$)/,
            },
            { name: 'three-core', test: /[\\/]three[\\/]build[\\/]three\.core\.js$/ },
            { name: 'three-webgl', test: /[\\/]three[\\/]build[\\/]three\.module\.js$/ },
          ],
        },
      },
    },
  },
  plugins: [coop({ createSimulation, loadTimeoutMs: 30_000 }), delivery()],
})
