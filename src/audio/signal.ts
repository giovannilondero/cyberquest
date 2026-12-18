import { Howler } from 'howler'

// Inharmonic partials decay independently, like the end of a hollow steel pipe.
// Use Howler's unlocked context and master bus. No extra audio downloads.
export function signal(cue: 'knocks' | 'bell', volume: number) {
  const ctx = Howler.ctx
  if (!volume || !ctx || !Howler.masterGain || ctx.state !== 'running') return
  const bus = ctx.createGain()
  bus.gain.value = volume ** 2 * 0.38
  bus.connect(Howler.masterGain)
  const bell = cue === 'bell'
  const tones = bell ? [155, 310, 367, 465, 625, 845] : [238, 617, 936, 1429, 2438]
  for (const delay of bell ? [0.2] : [0.45, 0.68, 1.48]) {
    const at = ctx.currentTime + delay
    tones.forEach((hz, i) => {
      const oscillator = ctx.createOscillator()
      const envelope = ctx.createGain()
      oscillator.frequency.value = hz
      const length = (bell ? 4.5 : 0.64) / (1 + i * 0.28)
      envelope.gain.setValueAtTime(0, at)
      envelope.gain.linearRampToValueAtTime(0.65 / (1 + i * 0.6), at + 0.004)
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + length)
      oscillator.connect(envelope).connect(bus)
      oscillator.start(at)
      oscillator.stop(at + length)
    })
  }
  return () => bus.disconnect()
}
