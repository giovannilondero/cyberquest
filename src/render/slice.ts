// Cooperative time slicing for long construction work (world, terrain, shaders).
//
// A job is a generator: every bare `yield` marks a point where it may pause, and
// `yield promise` waits for asynchronous work (a Worker, the GPU compiling a
// shader). `finish` runs a job to completion synchronously, for callers and
// tests that need the result immediately; such jobs must not yield promises.

export type Job<T = void> = Generator<void | PromiseLike<unknown>, T, undefined>

export type Priority = 'background' | 'user-visible' | 'user-blocking'

export interface Pace {
  /** Milliseconds of work per slice before giving the event loop a turn. */
  readonly budget: number
  readonly priority: Priority
}

export class Cancelled extends Error {
  constructor() {
    super('cancelled')
  }
}

export function finish<T>(job: Job<T>): T {
  for (;;) {
    const step = job.next()
    if (step.done) return step.value
    if (step.value) throw new Error('A synchronous job cannot wait for asynchronous work')
  }
}

interface PostTaskScheduler {
  postTask(callback: () => void, options: { priority: Priority }): Promise<void>
}

/** Yields to the event loop (input, rendering) with the given priority. */
export function pause(priority: Priority): Promise<void> {
  const scheduler = (globalThis as { scheduler?: PostTaskScheduler }).scheduler
  if (scheduler?.postTask) return scheduler.postTask(() => {}, { priority })
  return new Promise((resolve) => {
    if (priority === 'background' && typeof requestIdleCallback === 'function')
      requestIdleCallback(() => resolve(), { timeout: 200 })
    else setTimeout(resolve, 0)
  })
}

/**
 * Runs `job` in slices of at most `pace().budget` milliseconds (a single step can
 * overrun it). `pace` is read before every slice, so the caller can raise the
 * priority while the job runs. Throws `Cancelled` once `cancelled()` is true.
 */
export async function run<T>(job: Job<T>, pace: () => Pace, cancelled: () => boolean): Promise<T> {
  let waiting: PromiseLike<unknown> | undefined
  for (;;) {
    if (waiting) {
      await waiting
      waiting = undefined
    } else await pause(pace().priority)
    if (cancelled()) {
      job.return(undefined as T)
      throw new Cancelled()
    }
    const end = performance.now() + pace().budget
    for (;;) {
      const step = job.next()
      if (step.done) return step.value
      if (step.value) {
        waiting = step.value
        break
      }
      if (performance.now() >= end) break
    }
  }
}
