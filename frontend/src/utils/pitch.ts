export function heatColor(ratio: number): string {
  const t = Math.max(0, Math.min(1, ratio))
  if (t < 0.35) {
    const k = t / 0.35
    const r = Math.round(248 - k * 42)
    const g = Math.round(251 - k * 19)
    const b = Math.round(255 - k * 1)
    return `rgb(${r}, ${g}, ${b})`
  }
  if (t < 0.7) {
    const k = (t - 0.35) / 0.35
    const r = Math.round(206 - k * 204)
    const g = Math.round(232 - k * 100)
    const b = Math.round(254 - k * 55)
    return `rgb(${r}, ${g}, ${b})`
  }
  const k = (t - 0.7) / 0.3
  const r = Math.round(2 + k * 28)
  const g = Math.round(132 - k * 74)
  const b = Math.round(199 - k * 61)
  return `rgb(${r}, ${g}, ${b})`
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function rowsToCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const header = columns.map(escapeCsvCell).join(',')
  const body = rows.map((row) => columns.map((col) => escapeCsvCell(row[col])).join(','))
  return [header, ...body].join('\r\n')
}
