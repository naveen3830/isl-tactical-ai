import { BarChart3, Crosshair, MessageSquare, Shield, Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { apiClient } from './api/client'
import { MatchTacticsPitch } from './components/MatchTacticsPitch'
import { PpdaScatter } from './components/PpdaScatter'
import { TacticalCopilot } from './components/TacticalCopilot'
import { XgBenchmarkCard } from './components/XgBenchmarkCard'
import { XtGridPitch } from './components/XtGridPitch'
import type {
  MatchSummary,
  MatchTacticsResponse,
  OverviewResponse,
  PlayerXTItem,
} from './types/analytics'

const ISL_FINAL_MATCH_ID = 3827767

export function App() {
  const [tab, setTab] = useState<'season' | 'match'>('season')
  const [chatOpen, setChatOpen] = useState(true)

  const [overview, setOverview] = useState<OverviewResponse | null>(null)
  const [players, setPlayers] = useState<PlayerXTItem[]>([])
  const [teamFilter, setTeamFilter] = useState('')
  const [sortBy, setSortBy] = useState('xt_per_90')
  const [minMinutes, setMinMinutes] = useState(600)

  const [matches, setMatches] = useState<MatchSummary[]>([])
  const [selectedMatchId, setSelectedMatchId] = useState<number>(ISL_FINAL_MATCH_ID)
  const [matchTactics, setMatchTactics] = useState<MatchTacticsResponse | null>(null)
  const [matchLoading, setMatchLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([apiClient.getOverview(), apiClient.listMatches()])
      .then(([ov, mList]) => {
        setOverview(ov)
        setPlayers(ov.top_players)
        setMatches(mList)
        if (mList.length && !mList.some((m) => m.match_id === ISL_FINAL_MATCH_ID)) {
          setSelectedMatchId(mList[0].match_id)
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load ISL data'))
  }, [])

  useEffect(() => {
    apiClient
      .getPlayersXt({
        minMinutes,
        team: teamFilter || undefined,
        sortBy,
        limit: 20,
      })
      .then(setPlayers)
      .catch(() => {})
  }, [teamFilter, sortBy, minMinutes])

  useEffect(() => {
    if (!selectedMatchId) return
    setMatchLoading(true)
    apiClient
      .getMatchTactics(selectedMatchId)
      .then(setMatchTactics)
      .catch(() => {})
      .finally(() => setMatchLoading(false))
  }, [selectedMatchId])

  const peakXt = overview ? Math.max(...overview.xt_grid.map((c) => c.xt_value)) : 0
  const bestPress = overview?.teams[0]
  const ourXg = overview?.xg_benchmarks.find((b) => b.model_name === 'Our Logistic xG')
  const sbXg = overview?.xg_benchmarks.find((b) => b.model_name === 'StatsBomb xG Benchmark')

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <Trophy size={20} color="#0284c7" />
          <strong style={{ fontSize: 16 }}>ISL Tactical AI</strong>
          <span className="brand-badge">ISL 2021/22 &bull; StatsBomb Open Data</span>
        </div>

        <nav className="nav-tabs">
          <button
            type="button"
            className={`tab-btn ${tab === 'season' ? 'active' : ''}`}
            onClick={() => setTab('season')}
          >
            <BarChart3 size={15} /> Season Intelligence
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'match' ? 'active' : ''}`}
            onClick={() => setTab('match')}
          >
            <Crosshair size={15} /> Match Tactical Explorer
          </button>
          <button
            type="button"
            className={`tab-btn ${chatOpen ? 'active' : ''}`}
            onClick={() => setChatOpen((prev) => !prev)}
          >
            <MessageSquare size={15} /> {chatOpen ? 'Hide Copilot' : 'Open Copilot'}
          </button>
        </nav>
      </header>

      <div className={`workspace ${chatOpen ? '' : 'chat-collapsed'}`}>
        <main className="dashboard-main">
          {error && (
            <div className="card" style={{ borderColor: 'var(--rose)' }}>
              <strong>Connection Error:</strong> {error}. Make sure the FastAPI backend is running on port 8000.
            </div>
          )}

          {tab === 'season' && overview && (
            <>
              <section className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-label">Matches Analyzed</div>
                  <div className="kpi-value">{matches.length || 115}</div>
                  <div className="kpi-sub">344,647 regulation events</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Peak Six-Yard xT</div>
                  <div className="kpi-value">{peakXt.toFixed(3)}</div>
                  <div className="kpi-sub">12x8 Bellman Markov convergence</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Highest Press (Lowest PPDA)</div>
                  <div className="kpi-value">{bestPress?.team_name}</div>
                  <div className="kpi-sub">
                    PPDA {bestPress?.ppda.toFixed(2)} &bull; Field Tilt {bestPress?.field_tilt_pct.toFixed(1)}%
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Logistic xG Holdout AUC</div>
                  <div className="kpi-value">{ourXg ? ourXg.roc_auc.toFixed(4) : '—'}</div>
                  <div className="kpi-sub">
                    StatsBomb Benchmark: {sbXg ? sbXg.roc_auc.toFixed(4) : '—'}
                  </div>
                </div>
              </section>

              <section className="two-col-grid">
                <XtGridPitch cells={overview.xt_grid} />
                <PpdaScatter teams={overview.teams} />
              </section>

              <section className="two-col-grid">
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3 className="card-title">
                        <Shield size={16} color="#0284c7" /> Ball Progression & Output Leaderboard
                      </h3>
                      <div className="card-subtitle">
                        Decomposes Expected Threat per 90 into Pass xT vs Carry xT.
                      </div>
                    </div>
                  </div>

                  <div className="controls-row">
                    <select value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}>
                      <option value="">All 11 ISL Clubs</option>
                      {overview.teams.map((t) => (
                        <option key={t.team_name} value={t.team_name}>
                          {t.team_name}
                        </option>
                      ))}
                    </select>

                    <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                      <option value="xt_per_90">Sort: Total xT / 90</option>
                      <option value="pass_xt_per_90">Sort: Pass xT / 90</option>
                      <option value="carry_xt_per_90">Sort: Carry xT / 90</option>
                      <option value="goals">Sort: Goals</option>
                      <option value="xg">Sort: Total xG</option>
                    </select>

                    <select value={minMinutes} onChange={(e) => setMinMinutes(Number(e.target.value))}>
                      <option value={300}>Min 300 mins</option>
                      <option value={600}>Min 600 mins</option>
                      <option value={900}>Min 900 mins</option>
                    </select>
                  </div>

                  <div className="data-table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Player</th>
                          <th>Club</th>
                          <th>Mins</th>
                          <th>xT/90</th>
                          <th>Pass/90</th>
                          <th>Carry/90</th>
                          <th>G / xG</th>
                        </tr>
                      </thead>
                      <tbody>
                        {players.map((p, idx) => (
                          <tr key={`${p.player_id}-${p.team_name}`}>
                            <td>{idx + 1}</td>
                            <td style={{ fontWeight: 600 }}>{p.player_name}</td>
                            <td style={{ color: 'var(--muted)' }}>{p.team_name}</td>
                            <td>{Math.round(p.minutes_played)}</td>
                            <td style={{ color: 'var(--emerald)', fontWeight: 700 }}>{p.xt_per_90.toFixed(3)}</td>
                            <td>{p.pass_xt_per_90.toFixed(3)}</td>
                            <td>{p.carry_xt_per_90.toFixed(3)}</td>
                            <td>
                              {p.goals} / {p.xg.toFixed(1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <XgBenchmarkCard benchmarks={overview.xg_benchmarks} calibrationBins={overview.calibration_bins} />
              </section>
            </>
          )}

          {tab === 'match' && (
            <MatchTacticsPitch
              matches={matches}
              selectedMatchId={selectedMatchId}
              onSelectMatch={setSelectedMatchId}
              tactics={matchTactics}
              loading={matchLoading}
            />
          )}
        </main>

        {chatOpen && <TacticalCopilot />}
      </div>
    </div>
  )
}

export default App
