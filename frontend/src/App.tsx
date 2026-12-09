import { BarChart3, Crosshair, MessageSquare, RefreshCw, Shield, Trophy, UserSearch } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { apiClient } from './api/client'
import { ClubProfileCard } from './components/ClubProfileCard'
import { MatchTacticsPitch } from './components/MatchTacticsPitch'
import { PlayerScoutCard, playerKey } from './components/PlayerScoutCard'
import { PpdaScatter } from './components/PpdaScatter'
import { TacticalCopilot } from './components/TacticalCopilot'
import { XgBenchmarkCard } from './components/XgBenchmarkCard'
import { XtGridPitch } from './components/XtGridPitch'
import type {
  ClubProfileResponse,
  MatchSummary,
  MatchTacticsResponse,
  OverviewResponse,
  PlayerProfileResponse,
  PlayerXTItem,
} from './types/analytics'

const ISL_FINAL_MATCH_ID = 3827767

function parsePlayerKey(key: string): { playerId: number; teamName?: string } | null {
  if (!key) return null
  const idx = key.indexOf('::')
  if (idx === -1) return null
  const playerId = Number(key.slice(0, idx))
  const teamName = key.slice(idx + 2) || undefined
  return Number.isFinite(playerId) ? { playerId, teamName } : null
}

export function App() {
  const [tab, setTab] = useState<'season' | 'match' | 'scout'>('season')
  const [chatOpen, setChatOpen] = useState(true)

  const [overview, setOverview] = useState<OverviewResponse | null>(null)
  const [overviewLoading, setOverviewLoading] = useState(true)
  const [players, setPlayers] = useState<PlayerXTItem[]>([])
  const [scoutRoster, setScoutRoster] = useState<PlayerXTItem[]>([])
  const [teamFilter, setTeamFilter] = useState('')
  const [sortBy, setSortBy] = useState('xt_per_90')
  const [minMinutes, setMinMinutes] = useState(600)

  const [clubProfile, setClubProfile] = useState<ClubProfileResponse | null>(null)
  const [clubLoading, setClubLoading] = useState(false)
  const [clubError, setClubError] = useState<string | null>(null)

  const [selectedPlayerKey, setSelectedPlayerKey] = useState('')
  const [playerProfile, setPlayerProfile] = useState<PlayerProfileResponse | null>(null)
  const [playerLoading, setPlayerLoading] = useState(false)
  const [playerError, setPlayerError] = useState<string | null>(null)

  const [matches, setMatches] = useState<MatchSummary[]>([])
  const [selectedMatchId, setSelectedMatchId] = useState<number>(ISL_FINAL_MATCH_ID)
  const [matchTactics, setMatchTactics] = useState<MatchTacticsResponse | null>(null)
  const [matchLoading, setMatchLoading] = useState(false)

  const [error, setError] = useState<string | null>(null)
  const [secondaryError, setSecondaryError] = useState<string | null>(null)

  const loadOverview = useCallback(() => {
    setOverviewLoading(true)
    setError(null)
    Promise.all([
      apiClient.getOverview(),
      apiClient.listMatches(),
      apiClient.getPlayersXt({ minMinutes: 180, sortBy: 'xt_per_90', limit: 300 }),
    ])
      .then(([ov, mList, fullRoster]) => {
        setOverview(ov)
        setPlayers(ov.top_players)
        setScoutRoster(fullRoster.length ? fullRoster : ov.top_players)
        setMatches(mList)
        if (mList.length && !mList.some((m) => m.match_id === ISL_FINAL_MATCH_ID)) {
          setSelectedMatchId(mList[0].match_id)
        }
        if (ov.top_players.length) {
          setSelectedPlayerKey((prev) =>
            prev || playerKey(ov.top_players[0].player_id, ov.top_players[0].team_name),
          )
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load ISL analytics data'))
      .finally(() => setOverviewLoading(false))
  }, [])

  useEffect(() => {
    loadOverview()
  }, [loadOverview])

  useEffect(() => {
    apiClient
      .getPlayersXt({
        minMinutes,
        team: teamFilter || undefined,
        sortBy,
        limit: 25,
      })
      .then((rows) => {
        setPlayers(rows)
        setSecondaryError(null)
      })
      .catch((err) =>
        setSecondaryError(err instanceof Error ? `Player table refresh failed: ${err.message}` : 'Player fetch failed'),
      )
  }, [teamFilter, sortBy, minMinutes])

  useEffect(() => {
    if (!teamFilter) {
      setClubProfile(null)
      setClubError(null)
      return
    }
    setClubLoading(true)
    setClubError(null)
    apiClient
      .getClubProfile(teamFilter)
      .then(setClubProfile)
      .catch((err) => setClubError(err instanceof Error ? err.message : 'Failed to load club profile'))
      .finally(() => setClubLoading(false))
  }, [teamFilter])

  useEffect(() => {
    if (!selectedMatchId) return
    setMatchLoading(true)
    apiClient
      .getMatchTactics(selectedMatchId)
      .then((res) => {
        setMatchTactics(res)
        setSecondaryError(null)
      })
      .catch((err) =>
        setSecondaryError(err instanceof Error ? `Match tactics load failed: ${err.message}` : 'Match fetch failed'),
      )
      .finally(() => setMatchLoading(false))
  }, [selectedMatchId])

  useEffect(() => {
    const parsed = parsePlayerKey(selectedPlayerKey)
    if (!parsed) return
    setPlayerLoading(true)
    setPlayerError(null)
    apiClient
      .getPlayerProfile(parsed.playerId, parsed.teamName)
      .then(setPlayerProfile)
      .catch((err) => setPlayerError(err instanceof Error ? err.message : 'Failed to load player scouting profile'))
      .finally(() => setPlayerLoading(false))
  }, [selectedPlayerKey])

  const openPlayerScout = (playerId: number, teamName: string) => {
    setSelectedPlayerKey(playerKey(playerId, teamName))
    setTab('scout')
  }

  const peakXt = overview ? Math.max(...overview.xt_grid.map((c) => c.xt_value)) : 0
  const bestPress = overview?.teams[0]
  const ourXg = overview?.xg_benchmarks.find((b) => b.model_name === 'Our Logistic xG')
  const sbXg = overview?.xg_benchmarks.find((b) => b.model_name === 'StatsBomb xG Benchmark')
  const teamsList = overview?.teams.map((t) => t.team_name) ?? []

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <Trophy size={20} color="#0284c7" />
          <strong style={{ fontSize: 16 }}>PitchIQ</strong>
          <span className="brand-badge">ISL 2021/22 &bull; 115 Matches</span>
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
            className={`tab-btn ${tab === 'scout' ? 'active' : ''}`}
            onClick={() => setTab('scout')}
          >
            <UserSearch size={15} /> Player Scout
          </button>
          <button
            type="button"
            className={`tab-btn ${chatOpen ? 'active' : ''}`}
            onClick={() => setChatOpen((prev) => !prev)}
          >
            <MessageSquare size={15} /> {chatOpen ? 'Hide AI Copilot' : 'Open AI Copilot'}
          </button>
        </nav>
      </header>

      <div className={`workspace ${chatOpen ? '' : 'chat-collapsed'}`}>
        <main className="dashboard-main">
          {overviewLoading && !overview && (
            <div className="loading-banner">
              Waking up PitchIQ analytics API &amp; loading 344,647 ISL events (first Cloud Run request takes ~3–5s)...
            </div>
          )}

          {error && (
            <div
              className="card"
              style={{
                borderColor: 'var(--rose)',
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <strong>Connection Error:</strong> {error}. The backend service may be starting up or unavailable.
              </div>
              <button type="button" className="tab-btn" onClick={loadOverview}>
                <RefreshCw size={14} /> Retry
              </button>
            </div>
          )}

          {secondaryError && (
            <div className="card-subtitle" style={{ color: 'var(--rose)', fontWeight: 600 }}>
              {secondaryError}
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
                <PpdaScatter
                  teams={overview.teams}
                  selectedTeam={teamFilter}
                  onSelectTeam={(club) => setTeamFilter(club)}
                />
              </section>

              {teamFilter && (
                <ClubProfileCard
                  profile={clubProfile}
                  loading={clubLoading}
                  error={clubError}
                  onClear={() => setTeamFilter('')}
                  onSelectPlayer={openPlayerScout}
                />
              )}

              <section className="two-col-grid">
                <div className="card">
                  <div className="card-header">
                    <div>
                      <h3 className="card-title">
                        <Shield size={16} color="#0284c7" /> Ball Progression &amp; Output Leaderboard
                      </h3>
                      <div className="card-subtitle">
                        Click any player row to inspect their shot map, passing vectors, and percentile profile.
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
                          <tr
                            key={`${p.player_id}-${p.team_name}`}
                            className="clickable-row"
                            onClick={() => openPlayerScout(p.player_id, p.team_name)}
                            title={`Open ${p.player_name} scouting profile`}
                          >
                            <td>{idx + 1}</td>
                            <td style={{ fontWeight: 600, color: 'var(--accent-strong)' }}>{p.player_name}</td>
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
              teamsList={teamsList}
              selectedMatchId={selectedMatchId}
              onSelectMatch={setSelectedMatchId}
              tactics={matchTactics}
              loading={matchLoading}
            />
          )}

          {tab === 'scout' && (
            <PlayerScoutCard
              roster={scoutRoster}
              selectedPlayerKey={selectedPlayerKey}
              onSelectPlayerKey={setSelectedPlayerKey}
              profile={playerProfile}
              loading={playerLoading}
              error={playerError}
            />
          )}
        </main>

        {chatOpen && (
          <TacticalCopilot
            context={{
              tab,
              selected_match_id: tab === 'match' ? selectedMatchId : undefined,
              team_filter: teamFilter || undefined,
              selected_player_name: tab === 'scout' ? playerProfile?.player.player_name : undefined,
            }}
          />
        )}
      </div>
    </div>
  )
}

export default App
