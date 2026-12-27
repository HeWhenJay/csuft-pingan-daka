export function getDistance(
  latFromStudent: number,
  lngFromStudent: number,
  targetLat: number,
  targetLng: number,
): number {
  const a = (latFromStudent * Math.PI) / 180
  const i = (targetLat * Math.PI) / 180
  const g = a - i
  const o = (lngFromStudent * Math.PI) / 180 - (targetLng * Math.PI) / 180
  const l =
    2 *
    Math.asin(
      Math.sqrt(
        Math.pow(Math.sin(g / 2), 2) +
          Math.cos(a) * Math.cos(i) * Math.pow(Math.sin(o / 2), 2),
      ),
    )
  return Math.round(1e4 * l * 6378.137) / 10
}
