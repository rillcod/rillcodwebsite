/** One learner, as a small standing figure. An empty outline means nothing is recorded yet. */
export function Figure({ colour, outline = '#64748B', turn, small = false }: { colour: string | null; outline?: string; /** Place in line, for standing up one after another. */ turn?: number; small?: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 16 22" className={`${small ? 'h-5' : 'h-6'} w-auto shrink-0 ${turn == null ? '' : 'motion-safe:animate-[stand-up_420ms_ease-out_backwards]'}`} style={turn == null ? undefined : { animationDelay: `${Math.min(turn * 9, 900)}ms` }}
      fill={colour ?? 'transparent'} stroke={colour ? 'none' : outline} strokeWidth={colour ? 0 : 1.3}>
      <circle cx="8" cy="5" r="4" /><path d="M1.5 21v-4.5a6.5 6.5 0 0 1 13 0V21z" />
    </svg>
  );
}
