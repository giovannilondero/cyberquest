// Deterministic fingerprint of a simulation view, compared between the server
// and every peer to detect a desynchronized lockstep game.
//
// Numbers are hashed by their exact float64 bits, so two views match only if
// every position, hit point and bullet is bit-for-bit identical. The two values
// with several representations are normalized: -0 counts as 0, and every NaN
// counts as the same NaN. Object keys are visited in sorted order and keys
// holding `undefined` (or functions) are skipped, like JSON does.

const scratch = new DataView(new ArrayBuffer(8))

/** Type markers, so that e.g. `[1]` and `1` or `"a"` and `["a"]` hash differently. */
const Tag = { Number: 1, String: 2, False: 3, True: 4, Array: 5, Object: 6, Null: 7 } as const

/** Murmur3-style 32-bit hash of a plain value tree (numbers, strings, booleans, arrays, objects). */
export function checksum(value: unknown): number {
  let hash = 0x9747_b28c

  function word(input: number): void {
    let k = Math.imul(input, 0xcc9e_2d51)
    k = (k << 15) | (k >>> 17)
    k = Math.imul(k, 0x1b87_3593)
    hash ^= k
    hash = (hash << 13) | (hash >>> 19)
    hash = (Math.imul(hash, 5) + 0xe654_6b64) | 0
  }

  function visit(item: unknown): void {
    switch (typeof item) {
      case 'number':
        word(Tag.Number)
        scratch.setFloat64(0, item === 0 ? 0 : Number.isNaN(item) ? Number.NaN : item, true)
        word(scratch.getUint32(0, true))
        word(scratch.getUint32(4, true))
        return
      case 'string':
        word(Tag.String)
        word(item.length)
        for (let i = 0; i < item.length; i++) word(item.charCodeAt(i))
        return
      case 'boolean':
        word(item ? Tag.True : Tag.False)
        return
      case 'object':
        if (item === null) return word(Tag.Null)
        if (Array.isArray(item)) {
          word(Tag.Array)
          word(item.length)
          for (const each of item) visit(each)
          return
        }
        word(Tag.Object)
        for (const key of Object.keys(item).sort()) {
          const field = (item as Record<string, unknown>)[key]
          if (field === undefined || typeof field === 'function') continue
          visit(key)
          visit(field)
        }
        return
      default:
        // undefined, functions, symbols and bigints never appear in a view.
        return word(Tag.Null)
    }
  }

  visit(value)
  // Final avalanche (fmix32), as an unsigned 32-bit integer.
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85eb_ca6b)
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2_ae35)
  hash ^= hash >>> 16
  return hash >>> 0
}
