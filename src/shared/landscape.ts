// A self-contained vector panorama. Both renderers use the same Beijing clock
// as their digital readout. There is no weather, location or network dependency.
const palettes = {
  dawn: ['#514a91', '#f09489', '#ffe6ac', '#ab7897', '#765888', '#3d3c70', '#232a50', '#161836'],
  day: ['#2469bd', '#66bded', '#e1f6ee', '#89bdd7', '#5795bd', '#30679a', '#194775', '#0c2c50'],
  dusk: ['#373372', '#ba7097', '#ffcb8b', '#b16a89', '#7a5184', '#423d78', '#262956', '#101634'],
  night: ['#0d1741', '#254c98', '#68c7db', '#447dc1', '#2b5396', '#1e3777', '#15265a', '#091531'],
}
type Period = keyof typeof palettes

function periodAt(hour: number): Period {
  if (hour < 5 || hour >= 19) return 'night'
  if (hour < 8) return 'dawn'
  return hour < 17 ? 'day' : 'dusk'
}

function panorama(period: Period, mobile: boolean) {
  const width = mobile ? 420 : 1024
  const [zenith, sky, light, far, middle, near, forest, shade] = palettes[period]
  const night = period === 'night'
  // Identical terrain at every hour, including when a route is remounted.
  let seed = 781
  function random() {
    seed = seed * 16807 % 2147483647
    return seed / 2147483647
  }
  const x = (ratio: number) => Math.round(width * ratio)
  const shapes: string[] = []
  const trees: string[] = []
  const pine = (cx: number, y: number, h: number) =>
    `<use href="#pine" x="${cx}" y="${y - h}" width="${Math.round(h * .46)}" height="${h}"/>`

  // Interpolate hand-placed peaks, then break the contours with fine rock and treeline detail.
  function ridge(color: string, points: number[][], fir = 0) {
    let d = 'M0 265'
    trees.length = 0
    for (let i = 1; i < points.length; i++) {
      const [from, a] = points[i - 1]
      const [to, b] = points[i]
      const span = x(to) - x(from)
      for (let j = 0; j < span; j += 3) {
        const cx = x(from) + j
        const y = Math.round(a + (b - a) * j / span + Math.sin(cx / 8) * 1.6 + random() * 3)
        d += `L${cx} ${y}`
        if (fir && random() > .32) trees.push(pine(cx - 3, y + 4, Math.round(fir * (.35 + random()))))
      }
    }
    d += `L${width} ${points[points.length - 1][1]}V265Z`
    shapes.push(`<g fill="${color}"><path d="${d}"/>${trees.join('')}</g>`)
  }

  ridge(far, [[0,80],[.33,96],[.42,132],[.47,105],[.51,116],[.566,71],[.58,83],[.6,80],[.67,132],[.73,160],[.84,136],[.92,88],[1,128]])
  ridge(middle, [[0,106],[.41,145],[.48,120],[.56,152],[.63,112],[.73,171],[.81,153],[.86,126],[.88,133],[.965,76],[1,81]])
  ridge(near, [[0,160],[.16,112],[.32,142],[.44,149],[.52,127],[.55,143],[.59,148],[.73,187],[.82,169],[.89,151],[1,95]])
  // The water reflects the sky in the gap between the two wooded slopes.
  shapes.push(`<path d="M0 185H${width}V260H0Z" fill="url(#lake)"/>`)
  for (let i = 0; i < 52; i++) {
    const cx = x(.74 + (random() - .5) * .23)
    const y = 185 + Math.floor(random() * 62)
    shapes.push(`<path d="M${cx} ${y}h${Math.floor(4 + random()*22)}" stroke="${light}" opacity=".42"/>`)
  }
  ridge(forest, [[0,138],[.18,122],[.42,160],[.5,177],[.56,180],[.65,197],[.77,232],[.87,204],[.94,166],[1,146]], 12)
  ridge(shade, [[0,116],[.18,152],[.32,182],[.45,200],[.54,203],[.68,240],[.755,249],[.835,217],[.93,195],[1,184]], 15)

  // A small, lit lookout on the lake shore. Pine silhouettes frame both edges.
  const cabin = x(.884)
  shapes.push(`<g transform="translate(${cabin} 190)" fill="${shade}">
    <path d="M-20 31V0L-9 -12H12L22 0V30ZM-26 1L-11 -15H14L28 1Z"/>
    <path d="M-25 0L-10 -15L5 0M-10 -15H14L28 0" fill="none" stroke="${light}" stroke-width="1.4"/>
    <path d="M-15 6h4v7h-4zm7 0h4v7h-4zM6 5h5v8H6zm7 0h5v8h-5z" fill="#ffe8a6"/>
    <circle cy="9" r="34" fill="url(#lamp)" opacity="${night ? 1 : .45}"/>
  </g>`)
  for (const [at, height, base] of [[.34,52,201],[.41,41,209],[.46,36,215],[.51,29,224],[.81,31,241],[.93,52,215],[.955,88,198],[.98,123,215]]) {
    shapes.push(`<g fill="${shade}">${pine(x(at) - Math.round(height * .23),base,height)}</g>`)
  }

  let skyDetails = ''
  if (period !== 'day') {
    for (let i = 0; i < (night ? 105 : 44); i++) {
      skyDetails += `<circle cx="${x(random())}" cy="${Math.round(random()*130)}" r="${i % 8 ? .7 : 1.4}" fill="#fff" opacity="${i % 3 ? .45 : .84}"/>`
    }
  }
  if (!night) {
    skyDetails += `<g stroke="#2a2954" fill="none" stroke-linecap="round" stroke-width="1.5" transform="translate(${x(.51)} 54)">
      <path d="M-10 -4Q-3 -4 0 1Q3 -5 9 -5M15 -11Q19 -11 21 -8Q23 -12 28 -12M18 6Q22 6 24 9Q26 6 31 5"/>
    </g>`
  }
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 260" preserveAspectRatio="none">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stop-color="${zenith}"/><stop offset=".38" stop-color="${sky}"/><stop offset=".65" stop-color="${light}"/>
      </linearGradient>
      <radialGradient id="haze" cx="74%" cy="50%" r="39%">
        <stop stop-color="${light}"/><stop offset="1" stop-color="${light}" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="lamp"><stop stop-color="#ffc16e" stop-opacity=".48"/><stop offset="1" stop-color="#ff9111" stop-opacity="0"/></radialGradient>
      <linearGradient id="lake" x2="0" y2="1"><stop stop-color="${light}"/><stop offset=".95" stop-color="${middle}"/></linearGradient>
      <symbol id="pine" viewBox="0 0 46 100"><path d="M23 0L14 29L19 27L8 49L14 47L4 66L11 64L0 85L18 81L20 100H26L27 82L46 85L35 65L42 67L32 47L38 49L26 26L31 28Z"/></symbol>
    </defs>
    <path d="M0 0H${width}V260H0Z" fill="url(#sky)"/>
    <path d="M0 0H${width}V260H0Z" fill="url(#haze)"/>
    ${skyDetails}${shapes.join('')}
  </svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(xml)}")`
}

const cache = new Map<string, string>()
export function landscape(hour: number, variant: 'mobile' | 'desktop') {
  const period = periodAt(hour)
  const key = variant + period
  if (!cache.has(key)) cache.set(key, panorama(period, variant === 'mobile'))
  return { period, backgroundImage: cache.get(key)! }
}
