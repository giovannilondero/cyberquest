import { execFileSync } from 'node:child_process'
import os from 'node:os'
import { repo } from './build.ts'

const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()

/** Paths whose history defines "the game code" a result measures. */
const gamePaths = ['src', 'index.html', 'models.html', 'public', 'vite.config.ts', 'pnpm-lock.yaml']

/** Where and on what a result was measured. */
export function environment() {
  const status = git('status', '--porcelain')
  return {
    commit: git('rev-parse', 'HEAD'),
    shortCommit: git('rev-parse', '--short', 'HEAD'),
    branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
    dirty: status.length > 0,
    /** Last commit that changed the game itself (not the bench or the docs). */
    gameCommit: git('log', '-1', '--format=%H', '--', ...gamePaths),
    gameDirty: git('status', '--porcelain', '--', ...gamePaths).length > 0,
    cpu: os.cpus()[0]?.model.trim() ?? 'unknown',
    cores: os.availableParallelism(),
    memoryGB: Math.round(os.totalmem() / 2 ** 30),
    os: `${os.type()} ${os.release()}`,
    node: process.version,
    date: new Date().toISOString(),
    /** 1-minute load average when the measurement started: other work on the machine adds noise. */
    loadAverageStart: Number(os.loadavg()[0]!.toFixed(2)),
  }
}

/** The environment record of the `--against` reference, measured in the same session. */
export function refEnvironment(head: ReturnType<typeof environment>, sha: string) {
  return {
    ...head,
    commit: sha,
    shortCommit: sha.slice(0, 7),
    branch: '(reference)',
    dirty: false,
    gameCommit: git('log', '-1', '--format=%H', sha, '--', ...gamePaths),
    gameDirty: false,
  }
}
