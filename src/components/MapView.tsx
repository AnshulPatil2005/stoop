import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

// MapLibre works out its worker's address from its own URL, which bundling
// changes. Hand it the bundled file instead.
maplibregl.setWorkerUrl(workerUrl)
import 'maplibre-gl/dist/maplibre-gl.css'

// A plain street map (OpenFreeMap tiles: free, no key). Pins are small DOM
// markers with a text label, so status is readable without relying on colour.

export type Pin = {
  id: string
  lat: number
  lon: number
  label: string
  tone?: 'urgent' | 'done' | 'plain' | 'you'
  title?: string
}

type Props = {
  center: { lat: number; lon: number }
  pins: Pin[]
  height?: number
  zoom?: number
  onPick?: (lat: number, lon: number) => void
  picked?: { lat: number; lon: number } | null
  onPinClick?: (id: string) => void
  label?: string
}

const STYLE = 'https://tiles.openfreemap.org/styles/positron'

export default function MapView({ center, pins, height = 320, zoom = 16, onPick, picked, onPinClick, label }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const markers = useRef<maplibregl.Marker[]>([])
  const pickMarker = useRef<maplibregl.Marker | null>(null)
  const pickRef = useRef(onPick)
  useEffect(() => {
    pickRef.current = onPick
  }, [onPick])

  useEffect(() => {
    if (!box.current) return
    const m = new maplibregl.Map({
      container: box.current,
      style: STYLE,
      center: [center.lon, center.lat],
      zoom,
      attributionControl: { compact: true },
      cooperativeGestures: true,
    })
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.on('click', (e: maplibregl.MapMouseEvent) => pickRef.current?.(e.lngLat.lat, e.lngLat.lng))
    map.current = m
    return () => {
      m.remove()
      map.current = null
    }
    // The map is created once; center changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m) return
    for (const mk of markers.current) mk.remove()
    markers.current = pins.map((p) => {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = `pin pin-${p.tone ?? 'plain'}`
      el.textContent = p.label
      el.title = p.title ?? p.label
      if (onPinClick) el.addEventListener('click', (ev) => {
        ev.stopPropagation()
        onPinClick(p.id)
      })
      else el.tabIndex = -1
      return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lon, p.lat]).addTo(m)
    })
    if (pins.length > 1) {
      const b = new maplibregl.LngLatBounds()
      for (const p of pins) b.extend([p.lon, p.lat])
      m.fitBounds(b, { padding: 60, maxZoom: 17, duration: 0 })
    } else if (pins.length === 1) {
      m.jumpTo({ center: [pins[0].lon, pins[0].lat], zoom: 17 })
    }
  }, [pins, onPinClick])

  useEffect(() => {
    const m = map.current
    if (!m) return
    pickMarker.current?.remove()
    pickMarker.current = null
    if (picked) {
      const el = document.createElement('div')
      el.className = 'pin pin-you'
      el.textContent = 'Here'
      pickMarker.current = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([picked.lon, picked.lat])
        .addTo(m)
    }
  }, [picked])

  useEffect(() => {
    if (pins.length === 0 && !picked) map.current?.jumpTo({ center: [center.lon, center.lat] })
  }, [center.lat, center.lon, pins.length, picked])

  return (
    <div
      ref={box}
      className={`map${onPick ? ' map-pick' : ''}`}
      style={{ height }}
      role="region"
      aria-label={label ?? 'Map'}
    />
  )
}
