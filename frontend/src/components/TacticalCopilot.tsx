import { Check, ChevronDown, ChevronRight, Copy, Database, Download, RotateCcw, Send, Sparkles } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { apiClient } from '../api/client'
import type { ChatContext, ChatHistoryTurn, ChatResponse } from '../types/analytics'
import { rowsToCsv } from '../utils/pitch'
import { CopilotMiniPitch } from './CopilotMiniPitch'

interface CopilotEntry {
  id: string
  role: 'user' | 'assistant'
  text: string
  response?: ChatResponse
}

const STARTER_PROMPTS = [
  'Top 5 players by xT per 90 with at least 600 mins',
  'Compare Bengaluru vs Goa on PPDA, Field Tilt, and goals',
  'Who scored the most goals in the second half?',
  'How does Expected Threat (xT) differ from xG?',
]

function renderInlineMarkdown(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="inline-code">
          {part.slice(1, -1)}
        </code>
      )
    }
    return <Fragment key={i}>{part}</Fragment>
  })
}

function renderFallbackText(text: string) {
  return text.split('\n').map((line, li) => (
    <div key={li} style={{ marginBottom: line.trim() ? 4 : 6 }}>
      {renderInlineMarkdown(line)}
    </div>
  ))
}

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return '—'
  if (typeof val === 'number') {
    return Number.isInteger(val) ? String(val) : val.toFixed(3).replace(/\.?0+$/, '')
  }
  return String(val)
}

function SqlAccordion({ sql, rowCount, truncated }: { sql: string; rowCount: number; truncated: boolean }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    navigator.clipboard.writeText(sql)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="sql-details">
      <button type="button" className="sql-summary-btn" onClick={() => setOpen((prev) => !prev)}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          View SQL ({rowCount} row{rowCount === 1 ? '' : 's'}
          {truncated ? ', capped' : ''})
        </span>
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation()
            handleCopy()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.stopPropagation()
              handleCopy()
            }
          }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--accent)' }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </span>
      </button>
      {open && <pre className="sql-code">{sql}</pre>}
    </div>
  )
}

const INITIAL_WELCOME: CopilotEntry = {
  id: 'welcome',
  role: 'assistant',
  text: 'Ask anything about **ISL 2021/22** (`115` matches, `344,647` events) or football analytics concepts. Data questions run read-only SQL via **Vertex AI Gemini**.',
}

interface TacticalCopilotProps {
  context?: ChatContext
}

export function TacticalCopilot({ context }: TacticalCopilotProps) {
  const [messages, setMessages] = useState<CopilotEntry[]>([INITIAL_WELCOME])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  const scopeBadge = context?.selected_player_name
    ? `Player: ${context.selected_player_name}`
    : context?.tab === 'match' && context.selected_match_id
      ? `Match #${context.selected_match_id}`
      : context?.team_filter
        ? `Club: ${context.team_filter}`
        : null

  const downloadCsv = (columns: string[], rows: Record<string, unknown>[], filenamePrefix: string) => {
    const csv = rowsToCsv(columns, rows)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${filenamePrefix}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const sendQuestion = async (rawQuestion: string) => {
    const q = rawQuestion.trim()
    if (!q || loading) return

    const userMsg: CopilotEntry = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: q,
    }
    const history: ChatHistoryTurn[] = messages
      .filter((m) => m.id !== 'welcome')
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.text }))

    setMessages((prev) => [...prev, userMsg])
    setInput('')
    setLoading(true)

    try {
      const res = await apiClient.askCopilot(q, history, context)
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.answer,
          response: res,
        },
      ])
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed'
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: `Backend error: ${msg}`,
          response: {
            mode: 'error',
            answer: msg,
            sql: null,
            columns: [],
            rows: [],
            row_count: 0,
            truncated: false,
            followups: [],
          },
        },
      ])
    } finally {
      setLoading(false)
    }
  }

  return (
    <aside className="copilot-panel">
      <div className="copilot-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={17} color="#0284c7" />
          <div>
            <div style={{ fontWeight: 700, fontSize: 14, color: '#0f172a' }}>AI Copilot</div>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>Vertex AI Gemini &bull; Context-Aware SQLite</div>
          </div>
        </div>
        <div className="controls-row" style={{ gap: 6 }}>
          {scopeBadge && <span className="pill concept">{scopeBadge}</span>}
          <span className="pill sql">
            <Database size={11} /> Grounded
          </span>
          {messages.length > 1 && (
            <button
              type="button"
              className="tab-btn"
              onClick={() => setMessages([INITIAL_WELCOME])}
              title="Clear conversation"
              style={{ padding: '4px 7px', fontSize: 11 }}
            >
              <RotateCcw size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="copilot-messages">
        {messages.length === 1 && (
          <div className="chip-row">
            {STARTER_PROMPTS.map((prompt) => (
              <button key={prompt} type="button" className="chip-btn" onClick={() => sendQuestion(prompt)}>
                {prompt}
              </button>
            ))}
          </div>
        )}

        {messages.map((m, idx) => {
          const isLast = idx === messages.length - 1
          const res = m.response
          const hasStructured = Boolean(res && (res.headline || (res.bullets && res.bullets.length > 0)))
          return (
            <div key={m.id} className={`msg-bubble ${m.role === 'user' ? 'msg-user' : 'msg-assistant'}`}>
              {res && (
                <div>
                  <span
                    className={`pill ${
                      res.mode === 'sql_data' ? 'sql' : res.mode === 'conceptual' ? 'concept' : 'err'
                    }`}
                  >
                    {res.mode === 'sql_data' ? 'SQL Data' : res.mode === 'conceptual' ? 'Concept' : 'Notice'}
                  </span>
                </div>
              )}

              {hasStructured && res ? (
                <>
                  {res.headline && <div className="ans-headline">{renderInlineMarkdown(res.headline)}</div>}
                  {res.bullets && res.bullets.length > 0 && (
                    <ul className="ans-bullets">
                      {res.bullets.map((b, bi) => (
                        <li key={bi}>{renderInlineMarkdown(b.replace(/^[-•]\s*/, ''))}</li>
                      ))}
                    </ul>
                  )}
                  {res.takeaway && (
                    <div className="ans-takeaway">
                      <strong>Tactical Takeaway:</strong> {renderInlineMarkdown(res.takeaway)}
                    </div>
                  )}
                </>
              ) : (
                <div>{renderFallbackText(m.text)}</div>
              )}

              {res && res.rows.length > 0 && res.columns.length > 0 && (
                <>
                  <CopilotMiniPitch columns={res.columns} rows={res.rows} />
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="chip-btn"
                      onClick={() => downloadCsv(res.columns, res.rows, `pitchiq-${m.id}`)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, padding: '3px 8px' }}
                    >
                      <Download size={11} /> Export CSV ({res.rows.length})
                    </button>
                  </div>
                  <div className="data-table-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          {res.columns.map((col) => (
                            <th key={col}>{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {res.rows.map((row, ri) => (
                          <tr key={ri}>
                            {res.columns.map((col) => (
                              <td key={col}>{formatCellValue(row[col])}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {res?.sql && <SqlAccordion sql={res.sql} rowCount={res.row_count} truncated={res.truncated} />}

              {isLast && res?.followups && res.followups.length > 0 && (
                <div className="chip-row">
                  {res.followups.map((f) => (
                    <button key={f} type="button" className="chip-btn" onClick={() => sendQuestion(f)}>
                      {f}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}

        {loading && (
          <div className="msg-bubble msg-assistant" style={{ color: 'var(--muted)' }}>
            Routing question & executing read-only SQL on ISL database...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <form
        className="copilot-form"
        onSubmit={(e) => {
          e.preventDefault()
          sendQuestion(input)
        }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask any ISL stat or tactical concept..."
          disabled={loading}
        />
        <button type="submit" className="send-btn" disabled={loading || !input.trim()}>
          <Send size={14} />
        </button>
      </form>
    </aside>
  )
}
