# Cyberquest audio source

All of Cyberquest's music and sound effects are synthesized from code here. No
samples or recordings are used. Rendering is deterministic: the same code
produces the same files.

```sh
export PATH=$HOME/.local/share/pnpm/bin:$PATH
node audio-source/build.ts          # everything, about 1 minute
node audio-source/build.ts sfx      # only the effects sprite (+ src/audio/sprites.ts)
node audio-source/build.ts battle   # only one loop (menu | battle | boss | music)
STEMS=/some/dir node audio-source/build.ts boss   # also write each bus as a WAV
pnpm exec tsc -p audio-source       # type check the renderer
```

The build needs `ffmpeg` with libopus and libmp3lame. It writes:

- `public/audio/music-{menu,battle,boss}.{webm,mp3}`: seamless loops at 48 kHz stereo,
  Opus about 60 kb/s with an MP3 fallback. Howler picks the first one the browser plays.
- `public/audio/sfx.{webm,mp3}`: one sprite holding every take of every effect.
- `src/audio/sprites.ts`: the sprite map, generated, so never edit it by hand.
- `audio-source/out/`: intermediate WAVs (git ignored).

## Files

| File             | What                                                                                                                                                                                                                                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dsp.ts`         | Primitives: band-limited oscillators, a TPT state variable filter, biquads, saturation, an 8-line FDN reverb, a ping-pong delay, a compressor, a lookahead limiter, and a WAV writer with dither                                                                                                                                  |
| `instruments.ts` | Kick, snare, clap, hats, toms, modal metal strikes, crash, reese bass, supersaw pad, pluck, lead, braam, formant choir, riser, sub boom                                                                                                                                                                                           |
| `session.ts`     | Loop renderer. Every event is written twice, one loop apart, and only the second pass is kept, so reverb tails, delays and dynamics are already settled at the seam. Continuous sources (drone, rain) use loop-periodic noise and LFOs with a whole number of cycles. Also handles kick sidechain, buses and sends, and mastering |
| `music.ts`       | The three loops, all in D minor so crossfades stay in key                                                                                                                                                                                                                                                                         |
| `sfx.ts`         | Effect recipes and the `bank` table: takes per sound and target loudness                                                                                                                                                                                                                                                          |
| `build.ts`       | Renders, normalizes, encodes and writes the sprite map                                                                                                                                                                                                                                                                            |

## Music

- **menu, "Ashfall"** (84 BPM, 16 bars, 45.7 s): rain over a drone and a wide pad
  (i–VI–iv–V, i–III–bII–V). Distant anvil strikes, then a slow industrial beat
  with a reese bass, then a dotted-delay arp and a mournful lead.
- **battle, "Overclock"** (140 BPM, 32 bars, 54.9 s): a distorted four-on-the-floor
  kick, a galloping sidechained bass, saw stabs and a lead riff. Bars 17–24 are a
  broken-beat breakdown with a wobbling reese and a choir, followed by a riser
  into a climax with the riff in octaves.
- **boss, "Leviathan"** (150 BPM, 24 bars, 38.4 s): phrygian with a tritone. A
  wobbling reese, braams every four bars, a formant choir, an alarm arpeggio,
  and a half-time opening that builds into double kicks.

## Effects

Each sound is several layers: transient, body, character and room. Frequent
sounds have 2–4 takes, and the runtime adds random pitch spread on top. Every
take is normalized to its family's loudness and limited to -0.8 dBFS.

`rifle shotgun rail plasma hostile hit confirm hurt warn kill blast graze dash
hack revive wave bossWave hover click start won lost draft`

## Changing a sound

Edit its recipe in `sfx.ts` (or its row in `bank`) and run
`node audio-source/build.ts sfx`. The runtime reads takes and offsets from the
generated `sprites.ts`, so no other change is needed. Voice caps, gaps, gains
and priorities live in `src/audio/plan.ts`.
