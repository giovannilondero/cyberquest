import * as Alchemy from 'alchemy'
import * as Cloudflare from '@alchemy.run/cloudflare'
import * as Effect from 'effect/Effect'

export default Alchemy.Stack(
  'Cyberquest',
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const site = yield* Cloudflare.Website.StaticSite('Cyberquest', {
      command: 'pnpm build',
      outdir: 'dist',
      main: './cloudflare/worker.ts',
      compatibility: { date: '2026-10-01' },
      assets: { runWorkerFirst: ['/coop'] },
      env: { ROOMS: Cloudflare.DurableObject('ROOMS', { className: 'Rooms' }) },
      domain: 'cyberquest.giovannilondero.com',
      observability: { enabled: true },
    })
    return { url: site.url }
  }),
)
