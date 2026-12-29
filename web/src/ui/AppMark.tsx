/** Factory's mark: the frame of OpenTodo's family around the roofs of a factory. */
export function AppMark({ className = 'size-6' }: { className?: string }) {
  return (
    <svg viewBox="230 230 1472 1472" className={`shrink-0 ${className}`} aria-hidden="true" focusable="false">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M645 362h763a162 162 0 0 1 162 162v762" stroke="var(--brand-green-deep)" strokeWidth="161" />
        <path d="M362 645v763a162 162 0 0 0 162 162h762" stroke="currentColor" strokeWidth="161" />
        <path d="M660 1240V880l250 170V880l250 170V760" stroke="var(--brand-green)" strokeWidth="140" />
      </g>
    </svg>
  )
}
