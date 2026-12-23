# Benchmark suite

`pnpm bench` builds the current checkout for production, serves it with the real
server and measures three scenarios in a real browser. The method, the baseline and
how to read the numbers are in [docs/prestazioni.md](../docs/prestazioni.md) (Italian).

```sh
pnpm bench                      # full suite, ~6 min plus any lock wait → .local/bench/<short-sha>.json
pnpm bench --quick              # smoke run, ~1 min (fewer cases and repetitions)
pnpm bench --only=play --label=after
pnpm bench:compare bench/baseline.json .local/bench/after.json [--headline] [--changed]
```

Options: `--label=<name>`, `--only=load,entry,play,software` (`software` is opt-in),
`--quick`, `--out=<path>`, `--reps=<n>`, `--against=<git ref>`, `--no-build` (reuse
`.local/bench/{dist,lab}` while working on the bench itself). `CQ_BROWSER` sets the
browser executable (default `/usr/bin/brave`).

## Proving a change: `--against`

Timings between two separate runs differ by 5–25% on this shared machine (other
agents' builds, tests and browsers load the CPU and the GPU), so a 10% CPU change
cannot be shown by comparing two plain runs. Counts (draw calls, triangles, shader
links, HUD mutations, bytes, requests) are exact and comparable across runs.

`pnpm bench --against=main --only=play` extracts `main` into `.local/bench/against/<sha>`
(with this checkout's `bench/` and `node_modules`), builds both, and runs every case on
both builds back to back, alternating the order (A B, B A, …). It writes `<label>.json`,
`<label>.base.json` and `<label>.compare.md`, and prints the headline table. Use
`--reps=5` when the change is small: with three repetitions, the ranges of two identical
builds still fail to overlap about one time in ten, so `compare` also requires a 5%
median change before it marks a timing.

Runs from different checkouts queue on `/tmp/cyberquest-bench.lock` (`CQ_BENCH_LOCK`):
the build happens before the lock, the measurement while holding it. Everything is
written under `.local/bench/`; `dist/` and fixed ports are never used.

## Layout

| Path                        | Role                                                                   |
| --------------------------- | ---------------------------------------------------------------------- |
| `run.ts`                    | CLI: build, lock, serve, environment record, run scenarios, write JSON |
| `compare.ts`                | Markdown before/after table of two results                             |
| `scenarios/index.ts`        | Scenario registry                                                      |
| `scenarios/load.ts`         | Cold start on a throttled network and CPU, repeat visit, build sizes   |
| `scenarios/entry.ts`        | Mission-entry freeze in the real app ("Avvia missione" → first frames) |
| `scenarios/play.ts`         | Deterministic gameplay windows in the lab                              |
| `scenarios/software.ts`     | `play`'s m1 boss window on SwiftShader (opt-in)                        |
| `lab/index.html`, `main.ts` | Lab page: the game's DOM skeleton plus `startSession` in co-op mode    |
| `lab/frames.ts`             | rAF dispatcher, virtual clock, GPU timer, WebGL counters               |
| `lib/*.ts`                  | Build, server, browser, lock, statistics, environment                  |

The lab is a separate Vite build (`configFile: false`, input `bench/lab/index.html`) into
`.local/bench/lab`. It is not an input of `vite.config.ts`, so `pnpm build` never ships it.

## Result format

```jsonc
{
  "version": 1,
  "label": "…",
  "env": { "commit", "gameCommit", "dirty", "gpu", "browser", "cpu", "date", "loadAverageStart", … },
  "options": { "quick", "only" },
  "scenarios": {
    "<name>": {
      "metrics": { "<case>/<metric>": { "median", "min", "max", "n" } },
      "headline": ["<case>/<metric>", …],
      "info": { … }                          // settings and notes, not compared
    }
  }
}
```

Every metric is "lower is better". `n` is the number of repetitions with a value; `null`
means unavailable (for example no GPU timer extension). `gameCommit` is the last commit
that touched the game (`src`, `public`, `index.html`, `vite.config.ts`, the lockfile).

## The lab

`window.__lab` exposes `prepare(spec)` (start the session, wait for the first frame,
fast-forward without drawing), `warmup()`, `measure()` and `frames`, the dispatcher from
`lab/frames.ts`. All rAF callbacks of a browser frame run inside one native callback:

1. `plan` hook (untimed): the autopilot from `test/expedition-bot.ts` computes the commands;
2. `tick` hook (timed): `session.advance(commands, [])`, exactly as the network layer does;
3. the game's own callbacks (the session's render) with the frame timestamp;
4. GPU timer query end, counters, then `gl.finish()` (untimed) so frames do not queue up.

Frames are not tied to vsync (`--disable-frame-rate-limit --disable-gpu-vsync`), so the
frame interval is the real cost of a frame and a window takes seconds, not minutes.

## Adding a scenario

1. Create `scenarios/<name>.ts` exporting a `Scenario` (`types.ts`): `run(context)` returns
   `{ metrics, headline, info }`. Use `aggregate()` from `lib/stats.ts` over per-repetition
   samples (`Record<string, number | null>`), `launch()`/`open()` from `lib/browser.ts` for a
   guarded page, `playOnce()`/`summarize()` from `scenarios/play.ts` for lab windows.
2. Add it to the array in `scenarios/index.ts` (`default: false` keeps it out of a plain run).

### Render pacing (planned)

A pacing scenario (render interpolation at 120/144/240 Hz) can drive the lab with a
virtual clock: `frames.clock(1000 / 144)` hands the game timestamps that advance exactly
1/144 s per frame, whatever the real frame rate, and `frames.drive({ tick })` decides in
each frame whether a simulation tick happens (for example when the virtual time crosses
the next 1/60 s boundary) instead of one tick per frame. `frames.observe(record)` receives
the per-frame record (JS time, interval, draw calls, …). `PlaySpec.virtualInterval` already
sets the clock for `warmup()`/`measure()`; a pacing lab call only needs its own tick rule.
