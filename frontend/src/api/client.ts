import type {
  ChatContext,
  ChatHistoryTurn,
  ChatResponse,
  ClubProfileResponse,
  MatchSummary,
  MatchTacticsResponse,
  OverviewResponse,
  PlayerProfileResponse,
  PlayerXTItem,
} from '../types/analytics'

const API_BASE = (
  window.__ENV__?.API_BASE_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  ''
).replace(/\/$/, '')

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`API ${res.status}: ${text || res.statusText}`)
  }
  return res.json() as Promise<T>
}

export const apiClient = {
  getOverview: () => requestJson<OverviewResponse>('/api/overview'),

  getPlayersXt: (params: {
    minMinutes?: number
    team?: string
    sortBy?: string
    limit?: number
  }) => {
    const qs = new URLSearchParams()
    if (params.minMinutes !== undefined) qs.set('min_minutes', String(params.minMinutes))
    if (params.team) qs.set('team', params.team)
    if (params.sortBy) qs.set('sort_by', params.sortBy)
    if (params.limit) qs.set('limit', String(params.limit))
    return requestJson<PlayerXTItem[]>(`/api/players/xt?${qs.toString()}`)
  },

  getPlayerProfile: (playerId: number, teamName?: string) => {
    const qs = teamName ? `?team=${encodeURIComponent(teamName)}` : ''
    return requestJson<PlayerProfileResponse>(`/api/players/${playerId}/profile${qs}`)
  },

  getClubProfile: (teamName: string) =>
    requestJson<ClubProfileResponse>(`/api/teams/${encodeURIComponent(teamName)}/profile`),

  listMatches: (team?: string) => {
    const qs = team ? `?team=${encodeURIComponent(team)}` : ''
    return requestJson<MatchSummary[]>(`/api/matches${qs}`)
  },

  getMatchTactics: (matchId: number) =>
    requestJson<MatchTacticsResponse>(`/api/matches/${matchId}/tactics`),

  askCopilot: (question: string, history: ChatHistoryTurn[], context?: ChatContext) =>
    requestJson<ChatResponse>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ question, history, context }),
    }),
}
