import { joinNames } from '@/lib/attendance/behind';
import { chosenIdea, joinedIn } from '@/lib/teams/ideas';
import { TEAM_KINDS, type TeamProgress } from '@/lib/teams/teams';

const LINK = 'min-h-11 text-sm font-semibold text-primary disabled:opacity-60';
type Props = { progress: TeamProgress; members: Array<{ id: string; name: string }>; busy: boolean; onRemove: (id: string) => void; onClose: (closed: boolean) => void };

/** What a team thought and reported, for its teacher: who joined, what they chose, what is hard. */
export function TeamIdeas({ progress, members, busy, onRemove, onClose }: Props) {
  const { board, report } = progress;
  const steps = TEAM_KINDS[progress.kind].steps;
  const all = steps.flatMap(([key, label]) => (board?.ideas[key]?.length ? [{ key, label, ideas: board.ideas[key] }] : []));
  const { joined, missing } = joinedIn(progress, members);
  const chosen = chosenIdea(progress);
  const name = (id: string) => members.find((one) => one.id === id)?.name ?? 'A learner who left the team';
  if (!all.length && !report && !board?.closed) return null;
  return (
    <div className="space-y-2 rounded-xl border border-border p-3 text-[15px]">
      {report && (
        <div className="space-y-1">
          <p className="font-semibold">Report from {name(report.by)}, {new Date(report.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
          <p className="text-sm text-muted-foreground">Step: {steps.find(([key]) => key === report.step)?.[1]}</p>
          {report.hard && <p className="break-words"><b>Hard for them:</b> {report.hard}</p>}
        </div>
      )}
      {chosen && <p className="break-words"><b>They chose:</b> {chosen.words}</p>}
      {joined.length > 0 && <p className="text-sm">{missing.length ? `${joined.length} of ${members.length} have joined in on this step. Not yet: ${joinNames(missing.map((one) => one.name ?? 'Learner'))}.` : 'Everyone has joined in on this step.'}</p>}
      {all.length > 0 && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Read their ideas ({all.reduce((sum, one) => sum + one.ideas.length, 0)})</summary>
          {all.map((one) => (
            <div key={one.key} className="space-y-2 pb-2">
              <p className="text-sm font-semibold text-muted-foreground">{one.label}</p>
              <ul className="space-y-2">{one.ideas.map((idea) => (
                <li key={idea.id} className="space-y-1 border-t border-border pt-2">
                  {[idea, ...idea.replies].map((said, i) => <div key={said.id} className={`flex items-start justify-between gap-3 ${i ? 'pl-4' : ''}`}><p className="min-w-0 break-words"><b>{name(said.by)}:</b> {said.words}</p><button type="button" disabled={busy} aria-label={`Remove what ${name(said.by)} wrote`} onClick={() => onRemove(said.id)} className={`${LINK} shrink-0`}>Remove</button></div>)}
                </li>
              ))}</ul>
            </div>
          ))}
          <p className="text-sm text-muted-foreground">Each child taps a name and uses no password, so a name can be wrong.</p>
        </details>
      )}
      <button type="button" disabled={busy} onClick={() => onClose(!board?.closed)} className={LINK}>{board?.closed ? 'Open the ideas again' : 'Close the ideas'}</button>
    </div>
  );
}
