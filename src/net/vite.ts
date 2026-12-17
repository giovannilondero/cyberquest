// Vite plugin: hosts online co-op on `/coop` of the dev and preview servers,
// on the same port as the game. Vite's own HMR socket is left untouched.
import type { Plugin, PreviewServer, ViteDevServer } from 'vite'
import { createCoop } from './coop.ts'
import type { CoopOptions } from './coop.ts'

export function coop(options: CoopOptions): Plugin {
  const attach = (server: ViteDevServer | PreviewServer) => {
    const { httpServer } = server
    // Middleware mode has no server of its own: whoever owns it must call createCoop.
    if (!httpServer) return
    const hub = createCoop(options)
    httpServer.on('upgrade', (request, socket, head) => void hub.handleUpgrade(request, socket, head))
    httpServer.once('close', () => void hub.close())
    // Vite destroys every open socket on close: say goodbye to the players first.
    const close = server.close.bind(server)
    server.close = async () => {
      await hub.close()
      await close()
    }
  }
  return { name: 'cyberquest:coop', configureServer: attach, configurePreviewServer: attach }
}
