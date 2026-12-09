import { useState } from 'react'
import { Target, UserCheck } from 'lucide-react'
import type { PitchActionItem, PlayerProfileResponse, PlayerXTItem, ShotItem } from '../types/analytics'
import { PitchSvg } from './PitchSvg'

interface PlayerScoutCardProps {
  roster: PlayerXTItem[]
  selectedPlayerKey: string
  onSelectPlayerKey: (key: string) => void
  profile: PlayerProfileResponse | null
  loading: boolean
  error: string | null
}

const PERCENTILE_LABELS: Array<{ key: string; label: string }> = [
  { key: 'xt_per_90', label: 'Total xT / 90' },
  { key: 'pass_xt_per_90', label: 'Pass xT / 90' },
  { key: 'carry_xt_per_90', label: 'Carry xT / 90' },
  { key: 'xg_per_90', label: 'Expected Goals (xG / 90)' },
  { key: 'pass_accuracy', label: 'Pass Accuracy %' },
  { key: 'defensive_per_90', label: 'Tackles + Int + Rec / 90' },
]

export function playerKey(playerId: number, teamName: string): string {
  return `${playerId}::${teamName}`
}

export function PlayerScoutCard({
  roster,
  selectedPlayerKey,
  onSelectPlayerKey,
  profile,
  loading,
  error,
}: PlayerScoutCardProps) {
  const [showShots, setShowShots] = useState(true)
  const [showPasses, setShowPasses] = useState(true)
  const [showCarries, setShowCarries] = useState(true)
  const [hoveredShot, setHoveredShot] = useState<ShotItem | null>(null)
  const [hoveredAction, setHoveredAction] = useState<PitchActionItem | null>(null)

  const p = profile?.player

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">
              <UserCheck size={17} color="#0284c7" /> Player Scouting Profile & Event Vector Map
            </h3>
            <div className="card-subtitle">
              League percentiles (players &ge; 300 mins) + top xT passes, progressive carries, and shot quality.
            </div>
          </div>

          <select
            value={selectedPlayerKey}
            onChange={(e) => onSelectPlayerKey(e.target.value)}
            style={{ minWidth: 280, maxWidth: '100%' }}
          >
            {roster.map((item) => (
              <option key={playerKey(item.player_id, item.team_name)} value={playerKey(item.player_id, item.team_name)}>
                {item.player_name} ({item.team_name}) &bull; {item.xt_per_90.toFixed(3)} xT/90
              </option>
            ))}
          </select>
        </div>

        {loading && <div className="loading-banner">Loading player event vectors and percentile profile...</div>}
        {error && <div className="card-subtitle" style={{ color: 'var(--rose)' }}>{error}</div>}

        {p && (
          <>
            <section className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">Player &amp; Role</div>
                <div className="kpi-value" style={{ fontSize: 18 }}>{p.player_name}</div>
                <div className="kpi-sub">
                  {p.team_name} &bull; {p.primary_position} ({Math.round(p.minutes_played)} mins)
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Finisher Output (Goals / xG)</div>
                <div className="kpi-value">
                  {p.goals} / {p.xg.toFixed(2)}
                </div>
                <div className="kpi-sub">
                  {p.shots} shots &bull; Logistic xG {p.logistic_xg.toFixed(2)}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Threat Creation (Pass / Carry)</div>
                <div className="kpi-value">{p.xt_per_90.toFixed(3)} / 90</div>
                <div className="kpi-sub">
                  Pass {p.pass_xt_per_90.toFixed(3)} &bull; Carry {p.carry_xt_per_90.toFixed(3)}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Chance Creation &amp; Pressing</div>
                <div className="kpi-value">
                  {p.assists} A / {p.shot_assists} KP
                </div>
                <div className="kpi-sub">
                  {p.tackles} tkl &bull; {p.interceptions} int &bull; {p.recoveries} rec
                </div>
              </div>
            </section>

            <div className="two-col-grid">
              <div className="card" style={{ padding: 14 }}>
                <div className="card-title" style={{ fontSize: 14 }}>
                  <Target size={15} color="#0284c7" /> ISL Percentile Ranks (Cohort &ge; 300 mins)
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {PERCENTILE_LABELS.map(({ key, label }) => {
                    const pct = profile.percentiles[key] ?? 0
                    return (
                      <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                          <span style={{ fontWeight: 600 }}>{label}</span>
                          <strong style={{ color: pct >= 80 ? 'var(--emerald)' : 'var(--accent-strong)' }}>
                            {pct.toFixed(0)}th
                          </strong>
                        </div>
                        <div className="pct-track">
                          <div
                            className="pct-fill"
                            style={{
                              width: `${Math.min(100, Math.max(2, pct))}%`,
                              background: pct >= 80 ? '#059669' : '#0284c7',
                            }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
                <div className="card-subtitle" style={{ marginTop: 4 }}>
                  Passing: {p.passes_completed}/{p.passes_attempted} completed ({p.pass_accuracy_pct.toFixed(1)}%) &bull;{' '}
                  {p.carries} total carries across {p.matches_played} matches.
                </div>
              </div>

              <div className="card" style={{ padding: 14 }}>
                <div className="card-header">
                  <div className="card-title" style={{ fontSize: 14 }}>
                    Shot Map &amp; Top Progressive Vectors (Attacking Left &rarr; Right)
                  </div>
                </div>

                <div className="controls-row">
                  <label className="pill" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={showShots} onChange={(e) => setShowShots(e.target.checked)} />
                    Shots ({profile.shots.length})
                  </label>
                  <label className="pill" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={showPasses} onChange={(e) => setShowPasses(e.target.checked)} />
                    Top Passes
                  </label>
                  <label className="pill" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={showCarries} onChange={(e) => setShowCarries(e.target.checked)} />
                    Top Carries
                  </label>
                </div>

                <PitchSvg bgColor="#f4f9ff" lineColor="#60a5fa">
                  <defs>
                    <marker id="scout-arrow-pass" markerWidth="4" markerHeight="4" refX="3" refY="2" orient="auto">
                      <path d="M0,0 L4,2 L0,4 Z" fill="#0284c7" />
                    </marker>
                    <marker id="scout-arrow-carry" markerWidth="4" markerHeight="4" refX="3" refY="2" orient="auto">
                      <path d="M0,0 L4,2 L0,4 Z" fill="#d97706" />
                    </marker>
                  </defs>

                  {profile.top_actions.map((a) => {
                    const isPass = a.type_name === 'Pass'
                    if (isPass && !showPasses) return null
                    if (!isPass && !showCarries) return null
                    const stroke = a.pass_goal_assist ? '#059669' : isPass ? '#0284c7' : '#d97706'
                    return (
                      <line
                        key={a.event_id}
                        x1={a.x}
                        y1={a.y}
                        x2={a.end_x}
                        y2={a.end_y}
                        stroke={stroke}
                        strokeWidth={a.pass_goal_assist || a.pass_shot_assist ? 0.75 : 0.45}
                        strokeOpacity={0.75}
                        strokeDasharray={isPass ? undefined : '1.4 0.9'}
                        markerEnd={isPass ? 'url(#scout-arrow-pass)' : 'url(#scout-arrow-carry)'}
                        style={{ cursor: 'pointer' }}
                        onMouseEnter={() => {
                          setHoveredShot(null)
                          setHoveredAction(a)
                        }}
                        onMouseLeave={() => setHoveredAction(null)}
                      />
                    )
                  })}

                  {showShots &&
                    profile.shots.map((s) => (
                      <circle
                        key={s.shot_id}
                        cx={s.x}
                        cy={s.y}
                        r={Math.max(1.2, Math.sqrt(s.statsbomb_xg) * 4.5)}
                        fill={s.is_goal ? '#059669' : '#e11d48'}
                        fillOpacity={s.is_goal ? 0.92 : 0.65}
                        stroke="#ffffff"
                        strokeWidth={0.4}
                        style={{ cursor: 'pointer' }}
                        onMouseEnter={() => {
                          setHoveredAction(null)
                          setHoveredShot(s)
                        }}
                        onMouseLeave={() => setHoveredShot(null)}
                      />
                    ))}
                </PitchSvg>

                <div className="tooltip-box">
                  {hoveredShot ? (
                    <span>
                      <strong>Shot ({hoveredShot.minute}&apos;)</strong> &bull; {hoveredShot.outcome} ({hoveredShot.body_part})
                      &bull; StatsBomb xG <strong>{hoveredShot.statsbomb_xg.toFixed(3)}</strong>
                    </span>
                  ) : hoveredAction ? (
                    <span>
                      <strong>
                        {hoveredAction.type_name} ({hoveredAction.minute}&apos;)
                      </strong>{' '}
                      &bull; {hoveredAction.play_pattern_name} &bull; xT{' '}
                      <strong>{hoveredAction.xt_value.toFixed(4)}</strong>
                      {hoveredAction.pass_goal_assist ? ' • Goal Assist' : hoveredAction.pass_shot_assist ? ' • Shot Assist' : ''}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--muted)' }}>
                      Blue = Passes, Amber dashed = Carries, Green/Red dots = Goals/Shots. Hover any vector or shot.
                    </span>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
