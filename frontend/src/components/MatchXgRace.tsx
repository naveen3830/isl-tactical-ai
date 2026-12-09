import { useMemo, useState } from 'react'
import type { MatchTeamStatsItem, ShotItem } from '../types/analytics'

interface MatchXgRaceProps {
  teamStats: MatchTeamStatsItem[]
  shots: ShotItem[]
}

interface RacePoint {
  t: number
  xg: number
  shot?: ShotItem
}

const TEAM_COLORS = ['#0284c7', '#e11d48']

function buildStepSeries(teamShots: ShotItem[], maxMinute: number): {
  markers: RacePoint[]
  totalXg: number
} {
  const sorted = [...teamShots].sort((a, b) => a.period - b.period || a.minute - b.minute || a.second - b.second)
  const markers: RacePoint[] = []
  let cumXg = 0
  let lastT = 0

  for (const s of sorted) {
    const rawT = s.minute + s.second / 60
    const t = Math.max(lastT, Math.min(maxMinute, rawT))
    cumXg += s.statsbomb_xg
    markers.push({ t, xg: cumXg, shot: s })
    lastT = t
  }

  return { markers, totalXg: cumXg }
}

export function MatchXgRace({ teamStats, shots }: MatchXgRaceProps) {
  const [hovered, setHovered] = useState<RacePoint | null>(null)

  const maxMinute = useMemo(() => {
    const maxShot = shots.reduce((acc, s) => Math.max(acc, s.minute + 1), 90)
    return Math.max(92, maxShot)
  }, [shots])

  const maxXg = useMemo(() => {
    const sums = teamStats.map((ts) =>
      shots.filter((s) => s.team_name === ts.team_name).reduce((acc, s) => acc + s.statsbomb_xg, 0),
    )
    return Math.max(1.2, Math.ceil((Math.max(0, ...sums) + 0.25) * 4) / 4)
  }, [teamStats, shots])

  const W = 760
  const H = 220
  const pad = { top: 20, right: 24, bottom: 34, left: 46 }
  const innerW = W - pad.left - pad.right
  const innerH = H - pad.top - pad.bottom

  const tx = (t: number) => pad.left + (Math.min(maxMinute, Math.max(0, t)) / maxMinute) * innerW
  const ty = (xg: number) => pad.top + (1 - Math.min(maxXg, Math.max(0, xg)) / maxXg) * innerH

  const series = useMemo(() => {
    return teamStats.slice(0, 2).map((ts, idx) => {
      const teamShots = shots.filter((s) => s.team_name === ts.team_name)
      const { markers, totalXg } = buildStepSeries(teamShots, maxMinute)
      const stepCoords: string[] = [`${tx(0).toFixed(1)},${ty(0).toFixed(1)}`]
      let curXg = 0
      let prevT = 0

      for (const m of markers) {
        stepCoords.push(`${tx(m.t).toFixed(1)},${ty(curXg).toFixed(1)}`)
        curXg = m.xg
        stepCoords.push(`${tx(m.t).toFixed(1)},${ty(curXg).toFixed(1)}`)
        prevT = m.t
      }
      if (prevT <= maxMinute) {
        stepCoords.push(`${tx(maxMinute).toFixed(1)},${ty(curXg).toFixed(1)}`)
      }

      return {
        team: ts.team_name,
        goals: ts.goals_for,
        color: TEAM_COLORS[idx % TEAM_COLORS.length],
        polyline: stepCoords.join(' '),
        markers,
        totalXg,
      }
    })
  }, [teamStats, shots, maxMinute, maxXg])

  const yTicks = [0.25, 0.5, 0.75, 1.0].map((f) => Number((maxXg * f).toFixed(2)))
  const xTicks = [0, 15, 30, 45, 60, 75, 90]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong>Cumulative xG Match Momentum (Step Timeline)</strong>
        <div className="controls-row">
          {series.map((s) => (
            <span
              key={s.team}
              className="pill"
              style={{ borderColor: s.color, color: s.color, background: '#ffffff' }}
            >
              {s.team}: {s.totalXg.toFixed(2)} xG ({s.goals} G)
            </span>
          ))}
        </div>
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
        {yTicks.map((val) => (
          <g key={val}>
            <line x1={pad.left} y1={ty(val)} x2={pad.left + innerW} y2={ty(val)} stroke="#dbeafe" />
            <text x={pad.left - 7} y={ty(val) + 3.5} textAnchor="end" fontSize={10} fill="#475569">
              {val.toFixed(2)}
            </text>
          </g>
        ))}

        {xTicks.map((min) => (
          <g key={min}>
            <line
              x1={tx(min)}
              y1={pad.top}
              x2={tx(min)}
              y2={pad.top + innerH}
              stroke={min === 45 ? '#94a3b8' : '#e0f2fe'}
              strokeDasharray={min === 45 ? '4 3' : undefined}
            />
            <text x={tx(min)} y={pad.top + innerH + 14} textAnchor="middle" fontSize={10} fill="#475569">
              {min}&apos;
            </text>
          </g>
        ))}

        <rect x={pad.left} y={pad.top} width={innerW} height={innerH} fill="none" stroke="#93c5fd" />

        {series.map((s) => (
          <g key={s.team}>
            <polyline fill="none" stroke={s.color} strokeWidth={2.3} points={s.polyline} />
            {s.markers.map((m) => {
              const sh = m.shot!
              const isGoal = sh.is_goal === 1
              return (
                <g
                  key={sh.shot_id}
                  onMouseEnter={() => setHovered(m)}
                  onMouseLeave={() => setHovered(null)}
                  style={{ cursor: 'pointer' }}
                >
                  <circle
                    cx={tx(m.t)}
                    cy={ty(m.xg)}
                    r={isGoal ? 5.2 : 3.2}
                    fill={isGoal ? s.color : '#ffffff'}
                    stroke={s.color}
                    strokeWidth={isGoal ? 2 : 1.6}
                  />
                  {isGoal && (
                    <text
                      x={tx(m.t)}
                      y={Math.max(pad.top + 10, ty(m.xg) - 8)}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={700}
                      fill={s.color}
                    >
                      {sh.player_name.split(' ').slice(-1)[0]} {sh.minute}&apos;
                    </text>
                  )}
                </g>
              )
            })}
          </g>
        ))}
      </svg>

      <div className="tooltip-box">
        {hovered?.shot ? (
          <span>
            <strong>{hovered.shot.player_name}</strong> ({hovered.shot.team_name}, {hovered.shot.minute}&apos;) &bull;{' '}
            {hovered.shot.outcome} &bull; Shot xG <strong>{hovered.shot.statsbomb_xg.toFixed(3)}</strong> &bull; Team
            Cum. xG <strong>{hovered.xg.toFixed(2)}</strong>
          </span>
        ) : (
          <span style={{ color: 'var(--muted)' }}>
            Filled dots = goals, open dots = non-goal shots. Dashed vertical line marks half-time (45&apos;). Hover any dot for details.
          </span>
        )}
      </div>
    </div>
  )
}
