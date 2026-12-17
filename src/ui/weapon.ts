const silhouettes = [
  'M1 9H13L18 6H21V9H25V6H38V8H32V10H47L50 12H61V11H64V16H61V15H50L48 17H35L37 25H30L28 17H24L21 23H16L18 16H13L4 20H1ZM38 12V14H46V12Z',
  'M1 16L13 11H17L21 8H59V7H62V12H41V14H55V17H42V19H28V17H20L16 23H11L13 17L4 21H1ZM23 10V12H32V10Z',
  'M0 10H15L20 7H25V5H35V9H29V10H44V12H60V10H64V16H60V15H44V17H32L30 21H25V16H20L18 23H12L14 17H8L0 19ZM35 12V14H41V12Z',
  'M3 10H11L16 6H38L44 9H49V7H55V10H60V18H55V21H49V18H42L38 21H29L26 18H21L18 24H11L13 18H3ZM25 9L22 12V15L25 18H30L33 15V12L30 9ZM38 11V16H41V11Z',
]
export function weaponIcon(index: number) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 64 28')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', 'weapon')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('fill', 'currentColor')
  path.setAttribute('fill-rule', 'evenodd')
  path.setAttribute('d', silhouettes[index] ?? '')
  svg.append(path)
  return svg
}
