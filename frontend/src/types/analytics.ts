export interface TeamStyleItem {
  team_name: string
  matches_played: number
  wins: number
  draws: number
  losses: number
  points: number
  goals_for: number
  goals_against: number
  xg_for: number
  xg_against: number
  ppda: number
  field_tilt_pct: number
  total_xt: number
  pass_xt: number
  carry_xt: number
}

export interface XTGridCell {
  row_idx: number
  col_idx: number
  x_min: number
  x_max: number
  y_min: number
  y_max: number
  xt_value: number
  shoot_prob: number
  move_prob: number
  goal_prob: number
  move_count: number
  shot_count: number
  goal_count: number
}

export interface PlayerXTItem {
  player_id: number
  player_name: string
  team_name: string
  minutes_played: number
  matches_played: number
  goals: number
  assists: number
  shots: number
  xg: number
  total_xt: number
  pass_xt: number
  carry_xt: number
  xt_per_90: number
  pass_xt_per_90: number
  carry_xt_per_90: number
}

export interface ModelBenchmarkItem {
  model_name: string
  roc_auc: number
  brier_score: number
  log_loss: number
  test_shots: number
  test_goals: number
}

export interface CalibrationBinItem {
  model_name: string
  bin_idx: number
  predicted_xg: number
  observed_goal_rate: number
}

export interface OverviewResponse {
  teams: TeamStyleItem[]
  xt_grid: XTGridCell[]
  top_players: PlayerXTItem[]
  xg_benchmarks: ModelBenchmarkItem[]
  calibration_bins: CalibrationBinItem[]
}

export interface MatchSummary {
  match_id: number
  match_date: string
  kick_off: string
  competition_stage: string
  match_week: number
  home_team: string
  away_team: string
  home_score: number
  away_score: number
  stadium: string
  home_manager: string
  away_manager: string
}

export interface MatchTeamStatsItem {
  team_name: string
  opponent_team: string
  is_home: number
  goals_for: number
  goals_against: number
  shots: number
  xg: number
  passes_attempted: number
  passes_completed: number
  pass_accuracy_pct: number
  ppda: number
  field_tilt_pct: number
  xt_created: number
  network_centrality_pct: number
}

export interface NetworkNode {
  team_name: string
  player_name: string
  avg_x: number
  avg_y: number
  pass_count: number
}

export interface NetworkEdge {
  team_name: string
  player_1: string
  player_2: string
  pass_count: number
}

export interface DefensiveHull {
  team_name: string
  player_name: string
  action_count: number
  polygon: number[][]
}

export interface ShotItem {
  shot_id: string
  minute: number
  second: number
  period: number
  team_name: string
  player_name: string
  x: number
  y: number
  sub_type: string
  body_part: string
  outcome: string
  is_goal: number
  statsbomb_xg: number
  logistic_xg: number
}

export interface PlayerDetailStats extends PlayerXTItem {
  logistic_xg: number
  xg_per_90: number
  passes_attempted: number
  passes_completed: number
  pass_accuracy_pct: number
  carries: number
  tackles: number
  interceptions: number
  recoveries: number
  shot_assists: number
  goal_assists: number
  primary_position: string
}

export interface PitchActionItem {
  event_id: string
  match_id: number
  minute: number
  type_name: string
  play_pattern_name: string
  x: number
  y: number
  end_x: number
  end_y: number
  xt_value: number
  pass_shot_assist: number
  pass_goal_assist: number
}

export interface PlayerProfileResponse {
  player: PlayerDetailStats
  percentiles: Record<string, number>
  shots: ShotItem[]
  top_actions: PitchActionItem[]
}

export interface PlayPatternBreakdown {
  play_pattern_name: string
  events_count: number
  shots: number
  goals: number
  xt_created: number
}

export interface ZoneHeatCell {
  col_idx: number
  row_idx: number
  x_min: number
  x_max: number
  y_min: number
  y_max: number
  action_count: number
}

export interface ClubProfileResponse {
  team: TeamStyleItem
  play_patterns: PlayPatternBreakdown[]
  counterpress_zones: ZoneHeatCell[]
  top_players: PlayerXTItem[]
}

export interface MatchTacticsResponse {
  match: MatchSummary
  team_stats: MatchTeamStatsItem[]
  network_nodes: NetworkNode[]
  network_edges: NetworkEdge[]
  defensive_hulls: DefensiveHull[]
  shots: ShotItem[]
}

export interface ChatContext {
  tab?: string
  selected_match_id?: number
  team_filter?: string
  selected_player_name?: string
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatResponse {
  mode: 'sql_data' | 'conceptual' | 'error'
  answer: string
  headline?: string | null
  bullets?: string[]
  takeaway?: string | null
  sql: string | null
  columns: string[]
  rows: Record<string, unknown>[]
  row_count: number
  truncated: boolean
  followups: string[]
}
