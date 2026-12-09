import { useMemo, useState } from 'react'
import { Flame, X } from 'lucide-react'
import type { ClubProfileResponse, ZoneHeatCell } from '../types/analytics'
import { heatColor } from '../utils/pitch'
import { PitchSvg } from './PitchSvg'

interface ClubProfileCardProps {
  profile: ClubProfileResponse | null
  loading: boolean
  error: string | null
  onClear: () => void
  onSelectPlayer: (playerId: number, teamName: string) => void
}

export function ClubProfileCard({
  profile,
  loading,
  error,
  onClear,
  onSelectPlayer,
}: ClubProfileCardProps) {
  const [hoveredCell, setHoveredCell] = useState<ZoneHeatCell | null>(null)

  const maxZone = useMemo(
    () => Math.max(1, ...(profile?.counterpress_zones.map((z) => z.action_count) ?? [1])),
    [profile],
  )
  const maxPatternXt = useMemo(
    () => Math.max(0.1, ...(profile?.play_patterns.map((p) => p.xt_created) ?? [1])),
    [profile],
  )

  if (!loading && !error && !profile) return null

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">
            <Flame size={16} color="#0284c7" />
            {profile ? `${profile.team.team_name} — Club Tactical Profile & Counterpress Zones` : 'Loading Club Profile...'}
          </h3>
          {profile && (
            <div className="card-subtitle">
              {profile.team.wins}W-{profile.team.draws}D-{profile.team.losses}L ({profile.team.points} pts) &bull; Goals{' '}
              {profile.team.goals_for}:{profile.team.goals_against} &bull; xG {profile.team.xg_for.toFixed(1)}:
              {profile.team.xg_against.toFixed(1)} &bull; PPDA {profile.team.ppda.toFixed(2)} &bull; Field Tilt{' '}
              {profile.team.field_tilt_pct.toFixed(1)}%
            </div>
          )}
        </div>

        <button type="button" className="tab-btn" onClick={onClear} style={{ padding: '5px 10px', fontSize: 12 }}>
          <X size={13} /> All 11 Clubs
        </button>
      </div>

      {loading && <div className="loading-banner">Loading play-pattern threat breakdown and pressing zones...</div>}
      {error && <div className="card-subtitle" style={{ color: 'var(--rose)' }}>{error}</div>}

      {profile && (
        <div className="two-col-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <strong style={{ fontSize: 13 }}>xT Created &amp; Goals by Play Pattern</strong>
            <div className="data-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Play Pattern</th>
                    <th>Events</th>
                    <th>Shots</th>
                    <th>Goals</th>
                    <th>xT Created</th>
                  </tr>
                </thead>
                <tbody>
                  {profile.play_patterns.slice(0, 8).map((pp) => (
                    <tr key={pp.play_pattern_name}>
                      <td style={{ fontWeight: 600 }}>{pp.play_pattern_name}</td>
                      <td>{pp.events_count.toLocaleString()}</td>
                      <td>{pp.shots}</td>
                      <td>{pp.goals}</td>
                      <td style={{ minWidth: 115 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <div className="pct-track" style={{ flex: 1 }}>
                            <div
                              className="pct-fill"
                              style={{
                                width: `${Math.min(100, (pp.xt_created / maxPatternXt) * 100)}%`,
                                background: '#0284c7',
                              }}
                            />
                          </div>
                          <span>{pp.xt_created.toFixed(2)}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {profile.top_players.length > 0 && (
              <div className="chip-row">
                <span className="card-subtitle" style={{ alignSelf: 'center', fontWeight: 600 }}>
                  Key Creators:
                </span>
                {profile.top_players.slice(0, 4).map((pl) => (
                  <button
                    key={pl.player_id}
                    type="button"
                    className="chip-btn"
                    onClick={() => onSelectPlayer(pl.player_id, profile.team.team_name)}
                  >
                    {pl.player_name} ({pl.xt_per_90.toFixed(2)} xT/90)
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Counterpress Density (Attacking Left &rarr; Right)</strong>
            <PitchSvg bgColor="#f8fbff" lineColor="#1d4ed8">
              {profile.counterpress_zones.map((cell) => {
                const ratio = cell.action_count / maxZone
                const isHover = hoveredCell?.col_idx === cell.col_idx && hoveredCell?.row_idx === cell.row_idx
                return (
                  <g
                    key={`${cell.row_idx}-${cell.col_idx}`}
                    onMouseEnter={() => setHoveredCell(cell)}
                    onMouseLeave={() => setHoveredCell(null)}
                    style={{ cursor: 'crosshair' }}
                  >
                    <rect
                      x={cell.x_min}
                      y={cell.y_min}
                      width={cell.x_max - cell.x_min}
                      height={cell.y_max - cell.y_min}
                      fill={heatColor(ratio)}
                      fillOpacity={0.85}
                      stroke={isHover ? '#0f172a' : '#dbeafe'}
                      strokeWidth={isHover ? 0.6 : 0.25}
                    />
                    {cell.action_count >= 12 && (
                      <text
                        x={(cell.x_min + cell.x_max) / 2}
                        y={(cell.y_min + cell.y_max) / 2 + 0.85}
                        textAnchor="middle"
                        fontSize={2.2}
                        fontWeight={600}
                        fill={ratio > 0.48 ? '#ffffff' : '#1e3a8a'}
                        pointerEvents="none"
                      >
                        {cell.action_count}
                      </text>
                    )}
                  </g>
                )
              })}
            </PitchSvg>
            <div className="tooltip-box">
              {hoveredCell ? (
                <span>
                  Zone ({hoveredCell.col_idx + 1}, {hoveredCell.row_idx + 1}):{' '}
                  <strong>{hoveredCell.action_count} counterpress actions</strong>
                </span>
              ) : (
                <span style={{ color: 'var(--muted)' }}>
                  Darker zones indicate where {profile.team.team_name} immediately counter-pressed after losing possession.
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
