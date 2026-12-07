import type { ReactNode } from 'react'

interface PitchSvgProps {
  children?: ReactNode
  className?: string
  bgColor?: string
  lineColor?: string
}

/**
 * Standard StatsBomb 120x80 yard pitch rendered in responsive SVG.
 * Coordinates map directly 1:1 with StatsBomb event (x, y).
 */
export function PitchSvg({
  children,
  className,
  bgColor = '#eff6ff',
  lineColor = '#60a5fa',
}: PitchSvgProps) {
  return (
    <svg
      viewBox="-3 -3 126 86"
      className={className}
      style={{
        width: '100%',
        height: 'auto',
        display: 'block',
        borderRadius: 10,
        background: bgColor,
        border: '1px solid #bfdbfe',
      }}
    >
      {/* Background */}
      <rect x={-3} y={-3} width={126} height={86} fill={bgColor} />

      {children}

      {/* Pitch outer boundary & markings */}
      <g fill="none" stroke={lineColor} strokeWidth={0.48} strokeOpacity={0.85} pointerEvents="none">
        <rect x={0} y={0} width={120} height={80} />
        <line x1={60} y1={0} x2={60} y2={80} />
        <circle cx={60} cy={40} r={10} />
        <circle cx={60} cy={40} r={0.5} fill={lineColor} />

        {/* Left penalty box & 6-yard box */}
        <rect x={0} y={18} width={18} height={44} />
        <rect x={0} y={30} width={6} height={20} />
        <circle cx={12} cy={40} r={0.45} fill={lineColor} />
        <path d="M 18 32 A 10 10 0 0 1 18 48" />
        <rect x={-1.6} y={36} width={1.6} height={8} strokeWidth={0.5} />

        {/* Right penalty box & 6-yard box */}
        <rect x={102} y={18} width={18} height={44} />
        <rect x={114} y={30} width={6} height={20} />
        <circle cx={108} cy={40} r={0.45} fill={lineColor} />
        <path d="M 102 32 A 10 10 0 0 0 102 48" />
        <rect x={120} y={36} width={1.6} height={8} strokeWidth={0.5} />
      </g>
    </svg>
  )
}
