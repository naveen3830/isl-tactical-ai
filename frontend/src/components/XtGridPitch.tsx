import { useMemo, useState } from 'react'
import type { XTGridCell } from '../types/analytics'
import { PitchSvg } from './PitchSvg'

interface XtGridPitchProps {
  cells: XTGridCell[]
}

function heatColor(ratio: number): string {
  const t = Math.max(0, Math.min(1, ratio))
  if (t < 0.35) {
    // Ice white -> pale sky blue
    const k = t / 0.35
    const r = Math.round(248 - k * 42)
    const g = Math.round(251 - k * 19)
    const b = Math.round(255 - k * 1)
    return `rgb(${r}, ${g}, ${b})`
  }
  if (t < 0.7) {
    // Pale sky -> vivid sky blue (#0284c7)
    const k = (t - 0.35) / 0.35
    const r = Math.round(206 - k * 204)
    const g = Math.round(232 - k * 100)
    const b = Math.round(254 - k * 55)
    return `rgb(${r}, ${g}, ${b})`
  }
  // Vivid sky -> royal cobalt (#1e3a8a)
  const k = (t - 0.7) / 0.3
  const r = Math.round(2 + k * 28)
  const g = Math.round(132 - k * 74)
  const b = Math.round(199 - k * 61)
  return `rgb(${r}, ${g}, ${b})`
}

export function XtGridPitch({ cells }: XtGridPitchProps) {
  const [hovered, setHovered] = useState<XTGridCell | null>(null)
  const maxXt = useMemo(
    () => Math.max(0.001, ...cells.map((c) => c.xt_value)),
    [cells],
  )

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Expected Threat (xT) Markov Grid (12 x 8)</h3>
          <div className="card-subtitle">
            Bellman threat surface across 344,647 ISL events. Hover any zone to inspect shot vs carry/pass transition odds.
          </div>
        </div>
        <span className="pill concept">Attacking Left &rarr; Right</span>
      </div>

      <PitchSvg bgColor="#f8fbff" lineColor="#1d4ed8">
        {cells.map((cell) => {
          const ratio = cell.xt_value / maxXt
          const fill = heatColor(ratio)
          const isDeep = ratio > 0.48
          const isHover = hovered?.row_idx === cell.row_idx && hovered?.col_idx === cell.col_idx
          return (
            <g
              key={`${cell.row_idx}-${cell.col_idx}`}
              onMouseEnter={() => setHovered(cell)}
              onMouseLeave={() => setHovered(null)}
              style={{ cursor: 'crosshair' }}
            >
              <rect
                x={cell.x_min}
                y={cell.y_min}
                width={cell.x_max - cell.x_min}
                height={cell.y_max - cell.y_min}
                fill={fill}
                stroke={isHover ? '#0f172a' : '#dbeafe'}
                strokeWidth={isHover ? 0.65 : 0.25}
              />
              <text
                x={(cell.x_min + cell.x_max) / 2}
                y={(cell.y_min + cell.y_max) / 2 + 0.85}
                textAnchor="middle"
                fontSize={2.3}
                fontWeight={isDeep ? 700 : 500}
                fill={isDeep ? '#ffffff' : '#1e3a8a'}
                pointerEvents="none"
              >
                {cell.xt_value.toFixed(3)}
              </text>
            </g>
          )
        })}
      </PitchSvg>

      <div className="tooltip-box">
        {hovered ? (
          <span>
            Zone ({hovered.col_idx + 1}, {hovered.row_idx + 1}) &bull;{' '}
            <strong>xT = {hovered.xt_value.toFixed(4)}</strong> &bull; Shoot{' '}
            {(hovered.shoot_prob * 100).toFixed(1)}% &bull; Goal/Shot{' '}
            {(hovered.goal_prob * 100).toFixed(1)}% &bull; Moves {hovered.move_count.toLocaleString()} &bull; Shots{' '}
            {hovered.shot_count} ({hovered.goal_count} goals)
          </span>
        ) : (
          <span style={{ color: 'var(--muted)' }}>
            Peak central six-yard zone reaches xT = {maxXt.toFixed(4)}. Positive pass/carry progression equals V(end) - V(start).
          </span>
        )}
      </div>
    </div>
  )
}
