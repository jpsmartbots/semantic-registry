/**
 * Original brand mark for the Context Registry: a small knowledge graph
 * (three connected nodes) on a rounded tile — "meaning as a governed graph".
 * Not derived from any third-party logo.
 */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="Context Registry">
      <rect x="0.5" y="0.5" width="31" height="31" rx="7" fill="#FF3621" />
      <g stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round">
        <line x1="10.5" y1="10.5" x2="21.5" y2="13.5" />
        <line x1="10.5" y1="10.5" x2="14" y2="22" />
        <line x1="21.5" y1="13.5" x2="14" y2="22" />
      </g>
      <g fill="#ffffff">
        <circle cx="10.5" cy="10.5" r="3.2" />
        <circle cx="21.5" cy="13.5" r="2.7" />
        <circle cx="14" cy="22" r="2.7" />
      </g>
    </svg>
  );
}
