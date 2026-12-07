import type { CalibrationBinItem, ModelBenchmarkItem } from '../types/analytics'

interface XgBenchmarkCardProps {
  benchmarks: ModelBenchmarkItem[]
  calibrationBins: CalibrationBinItem[]
}

export function XgBenchmarkCard({ benchmarks, calibrationBins }: XgBenchmarkCardProps) {
  const ourBins = calibrationBins.filter((b) => b.model_name === 'Our Logistic xG')
  const sbBins = calibrationBins.filter((b) => b.model_name === 'StatsBomb xG Benchmark')

  const W = 420
  const H = 250
  const pad = { top: 18, right: 20, bottom: 38, left: 46 }
  const innerW = W - pad.left - pad.right
  const innerH = H - pad.top - pad.bottom
  const maxAxis = 0.46

  const px = (v: number) => pad.left + (Math.min(v, maxAxis) / maxAxis) * innerW
  const py = (v: number) => pad.top + (1 - Math.min(v, maxAxis) / maxAxis) * innerH

  const polylinePts = (bins: CalibrationBinItem[]) =>
    bins.map((b) => `${px(b.predicted_xg).toFixed(1)},${py(b.observed_goal_rate).toFixed(1)}`).join(' ')

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Calibrated xG Model Benchmark</h3>
          <div className="card-subtitle">
            Match-grouped 75/25 holdout ({benchmarks[0]?.test_shots ?? 0} shots, {benchmarks[0]?.test_goals ?? 0} goals) using shooting angle + distance.
          </div>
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
        {[0.1, 0.2, 0.3, 0.4].map((tick) => (
          <g key={tick}>
            <line x1={pad.left} y1={py(tick)} x2={pad.left + innerW} y2={py(tick)} stroke="#dbeafe" />
            <line x1={px(tick)} y1={pad.top} x2={px(tick)} y2={pad.top + innerH} stroke="#dbeafe" />
            <text x={pad.left - 6} y={py(tick) + 3} textAnchor="end" fontSize={9.5} fill="#475569">
              {(tick * 100).toFixed(0)}%
            </text>
            <text x={px(tick)} y={pad.top + innerH + 13} textAnchor="middle" fontSize={9.5} fill="#475569">
              {(tick * 100).toFixed(0)}%
            </text>
          </g>
        ))}

        <rect x={pad.left} y={pad.top} width={innerW} height={innerH} fill="none" stroke="#93c5fd" />
        <line x1={px(0)} y1={py(0)} x2={px(maxAxis)} y2={py(maxAxis)} stroke="#64748b" strokeDasharray="4 4" />

        {sbBins.length > 0 && (
          <>
            <polyline fill="none" stroke="#d97706" strokeWidth={2} strokeDasharray="5 3" points={polylinePts(sbBins)} />
            {sbBins.map((b) => (
              <rect
                key={`sb-${b.bin_idx}`}
                x={px(b.predicted_xg) - 3}
                y={py(b.observed_goal_rate) - 3}
                width={6}
                height={6}
                fill="#d97706"
              />
            ))}
          </>
        )}

        {ourBins.length > 0 && (
          <>
            <polyline fill="none" stroke="#0284c7" strokeWidth={2.5} points={polylinePts(ourBins)} />
            {ourBins.map((b) => (
              <circle key={`our-${b.bin_idx}`} cx={px(b.predicted_xg)} cy={py(b.observed_goal_rate)} r={3.8} fill="#0284c7" />
            ))}
          </>
        )}

        <circle cx={pad.left + 12} cy={pad.top + 14} r={3.5} fill="#0284c7" />
        <text x={pad.left + 20} y={pad.top + 17.5} fontSize={10} fill="#0f172a" fontWeight={600}>
          Our Logistic xG
        </text>
        <rect x={pad.left + 9} y={pad.top + 26} width={6} height={6} fill="#d97706" />
        <text x={pad.left + 20} y={pad.top + 32} fontSize={10} fill="#0f172a" fontWeight={600}>
          StatsBomb xG
        </text>

        <text x={pad.left + innerW / 2} y={H - 6} textAnchor="middle" fontSize={10} fill="#475569">
          Predicted xG Probability
        </text>
      </svg>

      <div className="data-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th>ROC-AUC</th>
              <th>Brier Score</th>
              <th>Log-Loss</th>
            </tr>
          </thead>
          <tbody>
            {benchmarks.map((b) => (
              <tr key={b.model_name}>
                <td style={{ fontWeight: 600 }}>{b.model_name}</td>
                <td>{b.roc_auc.toFixed(4)}</td>
                <td>{b.brier_score.toFixed(4)}</td>
                <td>{b.log_loss.toFixed(4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
