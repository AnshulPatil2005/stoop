// Distances on the ground, for "the nearest place to cool off". Straight-line
// (haversine), which is what a block-sized list needs; the directions link
// does the real routing.

export type Point = { lat: number; lon: number }

const EARTH_M = 6371008.8
const rad = (d: number) => (d * Math.PI) / 180

export function distanceM(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function nearest<T extends Point>(from: Point, places: readonly T[]): { place: T; meters: number } | null {
  let best: { place: T; meters: number } | null = null
  for (const place of places) {
    const meters = distanceM(from, place)
    if (!best || meters < best.meters) best = { place, meters }
  }
  return best
}

// Feet and miles for a block that reads Fahrenheit, metres and kilometres otherwise.
export function formatDistance(meters: number, units: 'C' | 'F'): string {
  if (units === 'F') {
    const feet = meters * 3.28084
    if (feet < 1000) return `${Math.max(50, Math.round(feet / 50) * 50)} ft`
    return `${(meters / 1609.344).toFixed(1)} mi`
  }
  if (meters < 1000) return `${Math.max(50, Math.round(meters / 50) * 50)} m`
  return `${(meters / 1000).toFixed(1)} km`
}

// An unhurried walk, about 4 km/h, since the person walking is the one who is
// too hot. Past half an hour it's a drive, not a walk.
export function walkMinutes(meters: number): number | null {
  const minutes = Math.max(1, Math.round(meters / 67))
  return minutes > 30 ? null : minutes
}

export function directionsUrl(to: Point, mode: 'walking' | 'driving' = 'walking'): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lon}&travelmode=${mode}`
}
