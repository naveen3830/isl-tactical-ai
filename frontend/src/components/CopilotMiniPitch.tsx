import { useMemo, useState } from 'react'
import { PitchSvg } from './PitchSvg'

interface CopilotMiniPitchProps {
  columns: string[]
  rows: Record<string, unknown>[]
}

interface ParsedPoint {
  idx: number
  x: number
  y: number
  endX?: number
  endY?: number
  isGoal: boolean
  xg?: number
  label: string
}

function toNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

export function CopilotMiniPitch({ columns, rows }: CopilotMiniPitchProps) {
  const [hovered, setHovered] = useState<ParsedPoint | null>(null)

  const parsed = useMemo(() => {
    const colSet = new Set(columns.map((c) => c.toLowerCase()))
    if (!colSet.has('x') || !colSet.has('y')) return { points: [] as ParsedPoint[], hasVectors: false }

    let hasVectors = false
    const points: ParsedPoint[] = []

    rows.forEach((row, idx) => {
      const x = toNum(row.x)
      const y = toNum(row.y)
      if (x === null || y === null || x < -2 || x > 122 || y < -2 || y > 82) return

      const ex = toNum(row.end_x)
      const ey = toNum(row.end_y)
      const hasEnd = ex !== null && ey !== null && ex >= -2 && ex <= 122 && ey >= -2 && ey <= 82
      if (hasEnd) hasVectors = true

      const isGoal = row.is_goal === 1 || row.is_goal === true || String(row.outcome || '').toLowerCase() === 'goal'
      const xg = toNum(row.statsbomb_xg) ?? toNum(row.logistic_xg) ?? toNum(row.xg) ?? undefined
      const player = row.player_name ? String(row.player_name) : row.team_name ? String(row.team_name) : `Event #${idx + 1}`
      const minute = row.minute !== undefined && row.minute !== null ? `${row.minute}'` : ''
      const detail = xg !== undefined ? `xG ${xg.toFixed(2)}` : row.xt_value !== undefined ? `xT ${Number(row.xt_value).toFixed(3)}` : ''
      const label = [player, minute, detail].filter(Boolean).join(' • ')

      points.push({
        idx,
        x,
        y,
        endX: hasEnd ? ex! : undefined,
        endY: hasEnd ? ey! : undefined,
        isGoal,
        xg,
        label,
      })
    })

    return { points, hasVectors }
  }, [columns, rows])

  if (parsed.points.length === 0) return null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-strong)' }}>
        Auto-Generated Pitch Map ({parsed.points.length} spatial point{parsed.points.length === 1 ? '' : 's'})
      </div>
      <PitchSvg bgColor="#f4f9ff" lineColor="#60a5fa">
        <defs>
          <marker id="copilot-arrow" markerWidth="4" markerHeight="4" refX="3" refY="2" orient="auto">
            <path d="M0,0 L4,2 L0,4 Z" fill="#0284c7" />
          </marker>
        </defs>
        {parsed.points.map((pt) => (
          <g
            key={pt.idx}
            onMouseEnter={() => setHovered(pt)}
            onMouseLeave={() => setHovered(null)}
            style={{ cursor: 'pointer' }}
          >
            {pt.endX !== undefined && pt.endY !== undefined && (
              <line
                x1={pt.x}
                y1={pt.y}
                x2={pt.endX}
                y2={pt.endY}
                stroke="#0284c7"
                strokeWidth={0.65}
                strokeOpacity={0.78}
                markerEnd="url(#copilot-arrow)"
              />
            )}
            <circle
              cx={pt.x}
              cy={pt.y}
              r={pt.xg !== undefined ? Math.max(1.3, Math.sqrt(pt.xg) * 4.5) : 1.7}
              fill={
                pt.isGoal
                  ? '#059669'
                  : parsed.hasVectors
                    ? '#0369a1'
                    : pt.xg !== undefined
                      ? '#e11d48'
                      : '#0284c7'
              }
              fillOpacity={0.85}
              stroke="#ffffff"
              strokeWidth={0.35}
            />
          </g>
        ))}
      </PitchSvg>
      {hovered && (
        <div className="tooltip-box" style={{ fontSize: 11.5, padding: '5px 8px' }}>
          {hovered.label}
        </div>
      )}
    </div>
  )
}
