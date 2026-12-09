import { useMemo, useState } from 'react'
import type { MatchSummary, MatchTacticsResponse, ShotItem } from '../types/analytics'
import { MatchXgRace } from './MatchXgRace'
import { PitchSvg } from './PitchSvg'

interface MatchTacticsPitchProps {
  matches: MatchSummary[]
  teamsList: string[]
  selectedMatchId: number
  onSelectMatch: (matchId: number) => void
  tactics: MatchTacticsResponse | null
  loading: boolean
}

const HULL_COLORS = ['#e11d48', '#059669', '#0284c7', '#d97706']

export function MatchTacticsPitch({
  matches,
  teamsList,
  selectedMatchId,
  onSelectMatch,
  tactics,
  loading,
}: MatchTacticsPitchProps) {
  const [clubFilter, setClubFilter] = useState('')
  const [showNetwork, setShowNetwork] = useState(true)
  const [showHulls, setShowHulls] = useState(true)
  const [showShots, setShowShots] = useState(true)
  const [minPasses, setMinPasses] = useState(4)
  const [hoveredShot, setHoveredShot] = useState<ShotItem | null>(null)

  const filteredMatches = useMemo(() => {
    if (!clubFilter) return matches
    return matches.filter((m) => m.home_team === clubFilter || m.away_team === clubFilter)
  }, [matches, clubFilter])

  const handleClubFilterChange = (nextClub: string) => {
    setClubFilter(nextClub)
    if (!nextClub) return
    const nextList = matches.filter((m) => m.home_team === nextClub || m.away_team === nextClub)
    if (nextList.length > 0 && !nextList.some((m) => m.match_id === selectedMatchId)) {
      onSelectMatch(nextList[0].match_id)
    }
  }

  const teams = tactics?.team_stats ?? []

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Match Tactical Explorer (Passing Networks + Convex Hulls + xG)</h3>
          <div className="card-subtitle">
            Inspect starter networks, 80%-core defensive territories, and shot quality across any of the {matches.length} ISL matches.
          </div>
        </div>
      </div>

      <div className="controls-row" style={{ justifyContent: 'space-between' }}>
        <div className="controls-row">
          <select value={clubFilter} onChange={(e) => handleClubFilterChange(e.target.value)}>
            <option value="">All 11 Clubs ({matches.length} matches)</option>
            {teamsList.map((club) => (
              <option key={club} value={club}>
                {club}
              </option>
            ))}
          </select>

          <select
            value={selectedMatchId}
            onChange={(e) => onSelectMatch(Number(e.target.value))}
            style={{ minWidth: 300, maxWidth: '100%' }}
          >
            {filteredMatches.map((m) => (
              <option key={m.match_id} value={m.match_id}>
                {m.match_date} | {m.competition_stage}: {m.home_team} {m.home_score}-{m.away_score} {m.away_team}
              </option>
            ))}
          </select>
        </div>

        <div className="controls-row">
          <label className="pill" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={showNetwork} onChange={(e) => setShowNetwork(e.target.checked)} />
            Passing Network
          </label>
          <label className="pill" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={showHulls} onChange={(e) => setShowHulls(e.target.checked)} />
            Defensive Hulls
          </label>
          <label className="pill" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={showShots} onChange={(e) => setShowShots(e.target.checked)} />
            Shots (xG)
          </label>
          <label className="pill">
            Min Links: {minPasses}
            <input
              type="range"
              min={2}
              max={6}
              value={minPasses}
              onChange={(e) => setMinPasses(Number(e.target.value))}
              style={{ width: 64, marginLeft: 6 }}
            />
          </label>
        </div>
      </div>

      {loading && <div className="card-subtitle">Loading match tactical geometry...</div>}

      {tactics && (
        <>
          <div className="data-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Team</th>
                  <th>Goals</th>
                  <th>Shots</th>
                  <th>xG</th>
                  <th>Passes (Acc%)</th>
                  <th>PPDA</th>
                  <th>Field Tilt</th>
                  <th>xT Created</th>
                  <th>Centrality</th>
                </tr>
              </thead>
              <tbody>
                {teams.map((ts) => (
                  <tr key={ts.team_name}>
                    <td style={{ fontWeight: 700 }}>{ts.team_name}</td>
                    <td>{ts.goals_for}</td>
                    <td>{ts.shots}</td>
                    <td>{ts.xg.toFixed(2)}</td>
                    <td>
                      {ts.passes_completed}/{ts.passes_attempted} ({ts.pass_accuracy_pct.toFixed(1)}%)
                    </td>
                    <td>{ts.ppda.toFixed(2)}</td>
                    <td>{ts.field_tilt_pct.toFixed(1)}%</td>
                    <td>{ts.xt_created.toFixed(2)}</td>
                    <td>{ts.network_centrality_pct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="two-col-grid">
            {teams.map((ts) => {
              const nodes = tactics.network_nodes.filter((n) => n.team_name === ts.team_name)
              const edges = tactics.network_edges.filter(
                (ed) => ed.team_name === ts.team_name && ed.pass_count >= minPasses,
              )
              const hulls = tactics.defensive_hulls.filter((h) => h.team_name === ts.team_name)
              const teamShots = tactics.shots.filter((s) => s.team_name === ts.team_name)
              const locMap = new Map(nodes.map((n) => [n.player_name, n]))

              return (
                <div key={ts.team_name} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>{ts.team_name}</strong>
                    <span className="card-subtitle">
                      Centrality {ts.network_centrality_pct.toFixed(1)}% &bull; Attacking Left &rarr; Right
                    </span>
                  </div>

                  <PitchSvg bgColor="#f4f9ff" lineColor="#60a5fa">
                    {showHulls &&
                      hulls.map((hull, idx) => {
                        const pts = hull.polygon.map(([x, y]) => `${x},${y}`).join(' ')
                        const color = HULL_COLORS[idx % HULL_COLORS.length]
                        return (
                          <polygon
                            key={hull.player_name}
                            points={pts}
                            fill={color}
                            fillOpacity={0.14}
                            stroke={color}
                            strokeWidth={0.58}
                          />
                        )
                      })}

                    {showNetwork &&
                      edges.map((ed) => {
                        const a = locMap.get(ed.player_1)
                        const b = locMap.get(ed.player_2)
                        if (!a || !b) return null
                        return (
                          <line
                            key={`${ed.player_1}-${ed.player_2}`}
                            x1={a.avg_x}
                            y1={a.avg_y}
                            x2={b.avg_x}
                            y2={b.avg_y}
                            stroke="#0284c7"
                            strokeWidth={Math.min(2.1, 0.14 * ed.pass_count)}
                            strokeOpacity={0.55}
                          />
                        )
                      })}

                    {showNetwork &&
                      nodes.map((nd) => {
                        const lastName = nd.player_name.split(' ').slice(-1)[0]
                        const radius = Math.min(3.5, Math.max(1.3, 1.0 + nd.pass_count * 0.045))
                        return (
                          <g key={nd.player_name}>
                            <circle
                              cx={nd.avg_x}
                              cy={nd.avg_y}
                              r={radius}
                              fill="#0369a1"
                              stroke="#ffffff"
                              strokeWidth={0.45}
                            />
                            <text
                              x={nd.avg_x}
                              y={nd.avg_y + 0.75}
                              textAnchor="middle"
                              fontSize={2.2}
                              fontWeight={700}
                              fill="#0f172a"
                              stroke="#ffffff"
                              strokeWidth={0.65}
                              paintOrder="stroke"
                            >
                              {lastName}
                            </text>
                          </g>
                        )
                      })}

                    {showShots &&
                      teamShots.map((s) => (
                        <circle
                          key={s.shot_id}
                          cx={s.x}
                          cy={s.y}
                          r={Math.max(1.2, Math.sqrt(s.statsbomb_xg) * 4.5)}
                          fill={s.is_goal ? '#059669' : '#e11d48'}
                          fillOpacity={s.is_goal ? 0.92 : 0.68}
                          stroke="#ffffff"
                          strokeWidth={s.is_goal ? 0.5 : 0.35}
                          style={{ cursor: 'pointer' }}
                          onMouseEnter={() => setHoveredShot(s)}
                          onMouseLeave={() => setHoveredShot(null)}
                        />
                      ))}
                  </PitchSvg>

                  {showHulls && hulls.length > 0 && (
                    <div className="chip-row">
                      {hulls.map((h, idx) => (
                        <span
                          key={h.player_name}
                          className="pill"
                          style={{
                            borderColor: HULL_COLORS[idx % HULL_COLORS.length],
                            color: HULL_COLORS[idx % HULL_COLORS.length],
                            background: '#ffffff',
                          }}
                        >
                          {h.player_name.split(' ').slice(-1)[0]} ({h.action_count} def)
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div className="tooltip-box">
            {hoveredShot ? (
              <span>
                <strong>{hoveredShot.player_name}</strong> ({hoveredShot.team_name}, {hoveredShot.minute}&apos;) &bull;{' '}
                {hoveredShot.outcome} ({hoveredShot.sub_type}, {hoveredShot.body_part}) &bull; StatsBomb xG{' '}
                <strong>{hoveredShot.statsbomb_xg.toFixed(3)}</strong> | Logistic xG{' '}
                <strong>{hoveredShot.logistic_xg.toFixed(3)}</strong>
              </span>
            ) : (
              <span style={{ color: 'var(--muted)' }}>
                Green circles = goals, red circles = non-goal shots (radius scaled by xG). Hover any shot to inspect details.
              </span>
            )}
          </div>

          <MatchXgRace teamStats={teams} shots={tactics.shots} />
        </>
      )}
    </div>
  )
}
