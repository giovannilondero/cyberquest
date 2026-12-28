/** Encodings with precompressed files the client accepts, best first. */
export function accepted(header: string | string[] | undefined): ('br' | 'gzip')[] {
  const q = new Map<string, number>()
  for (const part of String(header ?? '').split(',')) {
    const [name = '', ...params] = part.trim().toLowerCase().split(';')
    const weight = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
    q.set(name.trim(), weight ? Number(weight.slice(2)) || 0 : 1)
  }
  const wildcard = q.get('*')
  const quality = (name: string) => q.get(name) ?? wildcard ?? 0
  return (['br', 'gzip'] as const).filter((name) => quality(name) > 0).sort((a, b) => quality(b) - quality(a))
}
