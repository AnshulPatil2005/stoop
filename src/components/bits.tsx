import { lazy, Suspense, useEffect, useState } from 'react'
import { STATUS_TEXT, isUrgent, type Status } from '../lib/board'
import { fetchOutlook, formatTemp, judgeDay, type Outlook as OutlookData, type Units } from '../lib/forecast'
import { shortDay } from '../lib/time'
import type { Pin } from './MapView'

const MapView = lazy(() => import('./MapView'))

// The map bundle is large; load it only on pages that show one.
export function LazyMap(props: React.ComponentProps<typeof MapView>) {
  return (
    <Suspense fallback={<div className="map" style={{ height: props.height ?? 320 }} aria-busy="true" />}>
      <MapView {...props} />
    </Suspense>
  )
}

export type { Pin }

export function StatusWord({ status }: { status: Status }) {
  const tone = isUrgent(status) || status === 'emergency' ? 'st-urgent' : status === 'ok' ? 'st-done' : 'st-wait'
  return <span className={`st ${tone}`}>{STATUS_TEXT[status]}</span>
}

export function ErrorLine({ message }: { message: string | null | undefined }) {
  if (!message) return null
  return (
    <p className="error" role="alert">
      {message}
    </p>
  )
}

type OutlookProps = {
  lat: number
  lon: number
  units: Units
  feelsLikeThresholdC: number
  nightThresholdC: number
}

// Today's verdict and the next few days, straight from Open-Meteo in the
// browser. The sentinel makes the same call on a schedule and is the one
// that actually opens rounds; this is what the block sees.
export function Outlook({ lat, lon, units, feelsLikeThresholdC, nightThresholdC }: OutlookProps) {
  const [data, setData] = useState<OutlookData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ctl = new AbortController()
    fetchOutlook(lat, lon, ctl.signal)
      .then(setData)
      .catch((e) => {
        if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : String(e))
      })
    return () => ctl.abort()
  }, [lat, lon])

  if (error) return <p className="muted">The forecast service didn't answer ({error}). Rounds still open on schedule.</p>
  if (!data) return <p className="muted">Loading the forecast…</p>

  const rule = { feelsLikeThresholdC, nightThresholdC }
  const verdict = judgeDay(data.today, rule, units)
  return (
    <div>
      <p>
        <strong>{verdict.open ? 'Heat round weather. ' : 'No round needed today. '}</strong>
        {verdict.reason}
      </p>
      <table className="outlook">
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Feels like (high)</th>
            <th scope="col">Night low</th>
          </tr>
        </thead>
        <tbody>
          {data.days.map((d) => (
            <tr key={d.date}>
              <td>{shortDay(d.date)}</td>
              <td className={d.feelsLikeMaxC != null && d.feelsLikeMaxC >= feelsLikeThresholdC ? 'over' : ''}>
                {d.feelsLikeMaxC == null ? '–' : formatTemp(d.feelsLikeMaxC, units)}
              </td>
              <td className={d.tempMinC != null && d.tempMinC >= nightThresholdC ? 'over' : ''}>
                {d.tempMinC == null ? '–' : formatTemp(d.tempMinC, units)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">
        A round opens when the feels-like high reaches {formatTemp(feelsLikeThresholdC, units)} or the night stays at{' '}
        {formatTemp(nightThresholdC, units)} or warmer. Figures in red are over the line.
      </p>
    </div>
  )
}
