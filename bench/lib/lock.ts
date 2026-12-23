import { spawn } from 'node:child_process'

/**
 * Machine-wide exclusive lock, so benchmark runs from different checkouts queue
 * instead of disturbing each other. A `flock` child holds the lock while its
 * stdin stays open: if this process dies the pipe closes and the lock is freed.
 */
export async function acquireLock(path = process.env.CQ_BENCH_LOCK ?? '/tmp/cyberquest-bench.lock') {
  const holder = spawn('flock', [path, 'sh', '-c', 'echo locked; exec cat >/dev/null'], {
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const started = Date.now()
  const waiting = setTimeout(() => console.log(`waiting for bench lock (${path})…`), 300)
  try {
    await new Promise<void>((resolve, reject) => {
      holder.stdout.once('data', () => resolve())
      holder.once('error', reject)
      holder.once('exit', (code) => reject(new Error(`flock exited with ${code} before locking ${path}`)))
    })
  } finally {
    clearTimeout(waiting)
  }
  const waitedMs = Date.now() - started
  if (waitedMs > 300) console.log(`bench lock acquired after ${(waitedMs / 1000).toFixed(1)} s`)
  return {
    waitedMs,
    release: () =>
      new Promise<void>((resolve) => {
        if (holder.exitCode !== null) return resolve()
        holder.once('exit', () => resolve())
        holder.stdin.end()
      }),
  }
}
