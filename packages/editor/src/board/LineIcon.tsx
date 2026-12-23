/** A link's line drawn small: plain, dotted or thick. */
export function LineIcon({ line, size = 18 }: { line: 'plain' | 'dotted' | 'thick'; size?: number }) {
  return (
    <svg className="nw-line-icon" width={size + 4} height={size} viewBox="0 0 22 18" aria-hidden>
      <line x1="2" y1="9" x2="20" y2="9" strokeWidth={line === 'thick' ? 4 : 1.75} strokeDasharray={line === 'dotted' ? '2.5 3' : undefined} />
    </svg>
  )
}
