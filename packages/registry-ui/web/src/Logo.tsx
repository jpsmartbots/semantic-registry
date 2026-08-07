/**
 * Original brand mark for the Semantic Registry: a small knowledge graph
 * (three connected nodes) on a rounded tile — "meaning as a governed graph".
 * Not derived from any third-party logo.
 */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="Semantic Registry">
      <defs>
        <linearGradient id="sr-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="31" height="31" rx="8.5" fill="url(#sr-g)" />
      <g stroke="#ffffff" strokeWidth="1.7" strokeLinecap="round">
        <line x1="11" y1="10.5" x2="21.5" y2="14" />
        <line x1="11" y1="10.5" x2="13.5" y2="22" />
        <line x1="21.5" y1="14" x2="13.5" y2="22" />
      </g>
      <g fill="#ffffff">
        <circle cx="11" cy="10.5" r="3.3" />
        <circle cx="21.5" cy="14" r="2.7" />
        <circle cx="13.5" cy="22" r="2.7" />
      </g>
      <circle cx="21.5" cy="14" r="1.1" fill="#8b5cf6" />
      <circle cx="13.5" cy="22" r="1.1" fill="#6366f1" />
    </svg>
  );
}
