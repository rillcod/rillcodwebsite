'use client';

import { useState } from 'react';
import { sendTeams, type ClassTeamsData } from '@/components/teams/ClassTeams';
import { hasBegun } from '@/lib/teams/team-work';
import { PICKS_EACH, turnFor } from '@/lib/teams/teams';

const NAME = 'min-h-12 touch-manipulation rounded-xl border px-4 text-sm font-semibold disabled:opacity-50';
const MAIN = 'min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground disabled:opacity-50';
const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary disabled:opacity-50';

const Name = ({ one, on = false }: { one: { name: string; grade: string | null }; on?: boolean }) => <>{on ? '✓ ' : ''}{one.name}{one.grade && <span className={`block text-xs font-normal ${on ? '' : 'text-muted-foreground'}`}>{one.grade}</span>}</>;

/** Leaders have been chosen and still have turns to take. Read from the teams, so a refresh carries on. */
export function isChoosing({ teams, waiting }: ClassTeamsData): boolean {
  const picks = teams.reduce((sum, team) => sum + team.members.length - 1, 0);
  return waiting > 0 && teams.length > 1 && teams.every((team) => team.progress.leader && !hasBegun(team.progress)) && picks < teams.length * PICKS_EACH;
}

/** One phone goes round the class: tap the leaders, then each leader taps a name in turn. */
export function PickTeams({ room, data, reload, onClose }: { room: string; data: ClassTeamsData; reload: () => Promise<void>; onClose: () => void }) {
  const [leaders, setLeaders] = useState<string[]>([]);
  const [last, setLast] = useState<{ team: string; learner: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const choosing = isChoosing(data);
  const act = async (job: () => Promise<unknown>) => {
    setBusy(true); setProblem('');
    try { await job(); await reload(); return true; } catch (error) { setProblem(error instanceof Error && error.message ? error.message : 'Check your internet and try again.'); return false; } finally { setBusy(false); }
  };
  const joined = data.teams.reduce((sum, item) => sum + item.members.length, 0);
  const finish = () => sendTeams('POST', { class: room, size: Math.ceil((joined + data.waiting) / data.teams.length) });

  if (!choosing) {
    const wanted = Math.max(2, Math.ceil(data.people.length / 5));
    return (
      <section aria-label="Choose the leaders" className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <h3 className="text-lg font-bold">Tap the leaders</h3>
        <p className="text-sm text-muted-foreground">About {wanted} leaders gives teams of five. {data.teams.length > 0 && 'The teams made now will be replaced.'}</p>
        <div className="flex flex-wrap gap-2">
          {data.people.map((one) => { const on = leaders.includes(one.id); return <button key={one.id} type="button" aria-pressed={on} disabled={busy} onClick={() => setLeaders((old) => (on ? old.filter((id) => id !== one.id) : [...old, one.id]))} className={`${NAME} ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}><Name one={one} on={on} /></button>; })}
        </div>
        {problem && <p role="alert" className="text-sm font-semibold">{problem}</p>}
        <div className="flex flex-wrap gap-x-5">
          <button type="button" disabled={busy || leaders.length < 2} onClick={() => void act(() => sendTeams('POST', { class: room, leaders }))} className={MAIN}>{busy ? 'Working…' : leaders.length < 2 ? 'Tap at least two' : `Start with ${leaders.length} leaders`}</button>
          <button type="button" disabled={busy} onClick={onClose} className={LINK}>Cancel</button>
        </div>
      </section>
    );
  }

  const made = data.teams.reduce((sum, team) => sum + team.members.length - 1, 0);
  const team = data.teams[turnFor(made, data.teams.length)];
  const leader = team.members.find((one) => one.id === team.progress.leader)?.name.split(' ')[0] ?? team.name;
  const free = data.people.filter((one) => one.waiting);
  const pick = async (one: { id: string; name: string }) => {
    const left = free.filter((item) => item.id !== one.id).length;
    const isLast = made + 1 >= data.teams.length * PICKS_EACH || !left;
    const saved = await act(async () => {
      await sendTeams('PATCH', { team: team.id, learner: one.id, action: 'add' });
      // Nobody is chosen last: after two turns each, the system shares out everyone else.
      if (isLast && left > 0) await finish();
    });
    if (saved) { setLast({ team: team.id, learner: one.id, name: one.name }); if (isLast) onClose(); }
  };
  return (
    <section aria-label="Leaders choose" className="space-y-3 rounded-2xl border-2 border-primary bg-card p-4">
      <div aria-live="polite"><h3 className="text-2xl font-bold">{leader}, choose one person</h3><p className="text-sm text-muted-foreground">{team.name}. Each leader chooses {PICKS_EACH}. The system then shares out everyone else. Only this class is shown.</p></div>
      <div className="flex flex-wrap gap-2">{free.map((one) => <button key={one.id} type="button" disabled={busy} onClick={() => void pick(one)} className={`${NAME} border-border`}><Name one={one} /></button>)}</div>
      {problem && <p role="alert" className="text-sm font-semibold">{problem}</p>}
      <div className="flex flex-wrap gap-x-5">
        {last && <button type="button" disabled={busy} onClick={() => void act(() => sendTeams('PATCH', { team: last.team, learner: last.learner, action: 'remove' })).then((done) => { if (done) setLast(null); })} className={LINK}>Undo {last.name.split(' ')[0]}</button>}
        <button type="button" disabled={busy} onClick={() => void act(finish).then((done) => { if (done) onClose(); })} className={LINK}>Let the system finish</button>
      </div>
    </section>
  );
}
