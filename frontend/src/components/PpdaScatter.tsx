import { useMemo, useState } from 'react'
import type { TeamStyleItem } from '../types/analytics'

interface PpdaScatterProps {
  teams: TeamStyleItem[]
  selectedTeam?: string
  onSelectTeam?: (teamName: string) => void
}

export function PpdaScatter({ teams, selectedTeam = '', onSelectTeam }: PpdaScatterProps) {
  const [hovered, setHovered] = useState<TeamStyleItem | null>(null)

  const bounds = useMemo(() => {
    if (!teams.length) {
      return { minP: 7, maxP: 17, minF: 30, maxF: 68, medP: 12, medF: 50 }
    }
    const ppdas = teams.map((t) => t.ppda).sort((a, b) => a - b)
    const tilts = teams.map((t) => t.field_tilt_pct).sort((a, b) => a - b)
    const mid = Math.floor(teams.length / 2)
    return {
      minP: Math.floor(Math.min(...ppdas) - 0.8),
      maxP: Math.ceil(Math.max(...ppdas) + 0.8),
      minF: Math.floor(Math.min(...tilts) - 3),
      maxF: Math.ceil(Math.max(...tilts) + 3),
      medP: ppdas[mid],
      medF: tilts[mid],
    }
  }, [teams])

  const W = 540
  const H = 340
  const pad = { top: 24, right: 26, bottom: 42, left: 48 }
  const innerW = W - pad.left - pad.right
  const innerH = H - pad.top - pad.bottom

  const xPos = (ppda: number) =>
    pad.left + ((bounds.maxP - ppda) / Math.max(0.1, bounds.maxP - bounds.minP)) * innerW
  const yPos = (tilt: number) =>
    pad.top + ((bounds.maxF - tilt) / Math.max(0.1, bounds.maxF - bounds.minF)) * innerH

  const medX = xPos(bounds.medP)
  const medY = yPos(bounds.medF)

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Team Style Quadrant: Pressing (PPDA) vs Field Tilt</h3>
          <div className="card-subtitle">
            Top-right = aggressive counter-press + final-third territorial control.
          </div>
        </div>
        <span className="pill concept">11 ISL Clubs</span>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{
          width: '100%',
          height: 'auto',
          background: '#f8fbff',
          borderRadius: 10,
          border: '1px solid #bfdbfe',
        }}
      >
        <rect
          x={medX}
          y={pad.top}
          width={Math.max(0, pad.left + innerW - medX)}
          height={Math.max(0, medY - pad.top)}
          fill="#0284c7"
          fillOpacity={0.08}
        />

        {[0.25, 0.5, 0.75].map((frac) => (
          <g key={frac}>
            <line
              x1={pad.left}
              y1={pad.top + frac * innerH}
              x2={pad.left + innerW}
              y2={pad.top + frac * innerH}
              stroke="#dbeafe"
              strokeWidth={1}
            />
            <line
              x1={pad.left + frac * innerW}
              y1={pad.top}
              x2={pad.left + frac * innerW}
              y2={pad.top + innerH}
              stroke="#dbeafe"
              strokeWidth={1}
            />
          </g>
        ))}

        <rect x={pad.left} y={pad.top} width={innerW} height={innerH} fill="none" stroke="#93c5fd" strokeWidth={1.2} />

        <line x1={medX} y1={pad.top} x2={medX} y2={pad.top + innerH} stroke="#64748b" strokeDasharray="4 4" />
        <line x1={pad.left} y1={medY} x2={pad.left + innerW} y2={medY} stroke="#64748b" strokeDasharray="4 4" />

        <text x={pad.left + innerW - 6} y={pad.top + 14} textAnchor="end" fontSize={10} fill="#0369a1" fontWeight={700}>
          High Press + High Tilt
        </text>
        <text x={pad.left + 6} y={pad.top + innerH - 8} textAnchor="start" fontSize={10} fill="#64748b">
          Low Block + Counter
        </text>

        {teams.map((t) => {
          const cx = xPos(t.ppda)
          const cy = yPos(t.field_tilt_pct)
          const active = hovered?.team_name === t.team_name
          const isSelected = selectedTeam === t.team_name
          const label = t.team_name === 'Hyderabad (SC Delhi)' ? 'Hyderabad' : t.team_name
          const alignRight = cx > W - 95
          return (
            <g
              key={t.team_name}
              onMouseEnter={() => setHovered(t)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelectTeam?.(isSelected ? '' : t.team_name)}
              style={{ cursor: 'pointer' }}
            >
              {isSelected && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={11.5}
                  fill="#0284c7"
                  fillOpacity={0.18}
                  stroke="#0369a1"
                  strokeWidth={1.6}
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={isSelected || active ? 8 : 6}
                fill={isSelected ? '#0369a1' : active ? '#0369a1' : '#0284c7'}
                stroke="#ffffff"
                strokeWidth={1.8}
              />
              <text
                x={alignRight ? cx - 9 : cx + 9}
                y={cy + 3.5}
                textAnchor={alignRight ? 'end' : 'start'}
                fontSize={10.5}
                fontWeight={isSelected || active ? 700 : 600}
                fill={isSelected || active ? '#0369a1' : '#0f172a'}
              >
                {label}
              </text>
            </g>
          )
        })}

        <text x={pad.left + innerW / 2} y={H - 12} textAnchor="middle" fontSize={11} fill="#475569">
          PPDA (Inverted &rarr; Right = Stronger High Press) [{bounds.maxP} to {bounds.minP}]
        </text>
        <text
          x={15}
          y={pad.top + innerH / 2}
          textAnchor="middle"
          fontSize={11}
          fill="#475569"
          transform={`rotate(-90 15 ${pad.top + innerH / 2})`}
        >
          Field Tilt % ({bounds.minF}% to {bounds.maxF}%)
        </text>
      </svg>

      <div className="tooltip-box">
        {hovered ? (
          <span>
            <strong>{hovered.team_name}</strong> &bull; PPDA {hovered.ppda.toFixed(2)} &bull; Field Tilt{' '}
            {hovered.field_tilt_pct.toFixed(1)}% &bull; {hovered.wins}W-{hovered.draws}D-{hovered.losses}L ({hovered.points}{' '}
            pts) &bull; xG {hovered.xg_for.toFixed(1)} / xGA {hovered.xg_against.toFixed(1)} &bull; Total xT{' '}
            {hovered.total_xt.toFixed(1)}
          </span>
        ) : (
          <span style={{ color: 'var(--muted)' }}>
            Hover any dot for pressing &amp; xG stats. Click any club dot to inspect its tactical breakdown &amp; filter players.
          </span>
        )}
      </div>
    </div>
  )
}
