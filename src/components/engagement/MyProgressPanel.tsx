'use client';

import { useCallback, useEffect, useState } from 'react';
import { BadgePill } from '@/components/badges/BadgeCard';

/** A learner's own progress: what they can do now, how far they have come, and what to reach next. */
type Milestone = { key: string; label: string; icon: string; stage: string; how: string };
type Skill = { name: string; level: 'introduced' | 'practising' | 'confident'; timesShown: number; bestScore: number | null };
type Engagement = {
  progress: { points: number; levelTitle: string; levelIcon: string; levelMeaning: string; nextLevelTitle: string | null; pointsToNextLevel: number; percentToNextLevel: number };
  nextStep: string;
  streak: { current: number; longest: number };
  activity: { classesAttended: number; lessonsCompleted: number; assignmentsSubmitted: number; quizzesPassed: number; portfolioProjects: number };
  skills: Skill[]; skillsSummary: string;
  milestones: { earned: Milestone[]; next: Milestone | null };
};
type Badge = { badge_key: string; badge_label: string; badge_icon: string };
const CARD = 'rounded-3xl border border-border bg-card p-5';
const SKILL: Record<Skill['level'], [string, string]> = {
  confident: ['You can do it', 'border-emerald-600/50 bg-emerald-500/10'], practising: ['Getting there', 'border-amber-500/50 bg-amber-500/10'], introduced: ['Just started', 'border-sky-500/50 bg-sky-500/10'],
};

export default function MyProgressPanel({ userId }: { userId?: string }) {
  const [data, setData] = useState<{ me: Engagement; badges: Badge[]; points: boolean } | null>(null);
  const [problem, setProblem] = useState(false);
  const load = useCallback(async () => {
    setProblem(false);
    try {
      const res = await fetch(`/api/user-points${userId ? `?user_id=${userId}` : ''}`);
      const json = await res.json();
      if (!res.ok || !json.engagement) throw new Error('progress');
      setData({ me: json.engagement, badges: json.badges ?? [], points: json.showPoints === true });
    } catch { setProblem(true); }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  if (problem) return <p role="status" className={CARD}>Your progress did not open. <button type="button" onClick={() => void load()} className="min-h-11 font-bold text-primary">Try again</button></p>;
  if (!data) return null;
  const { me, badges, points } = data;
  const { progress, milestones, activity } = me;
  const counts = ([['class I came to', activity.classesAttended], ['lesson finished', activity.lessonsCompleted], ['piece of work', activity.assignmentsSubmitted], ['quiz passed', activity.quizzesPassed], ['project', activity.portfolioProjects]] as const).filter(([, n]) => n > 0);
  const many: Record<string, string> = { 'class I came to': 'classes I came to', 'lesson finished': 'lessons finished', 'piece of work': 'pieces of work', 'quiz passed': 'quizzes passed', project: 'projects' };
  // Only what really happened is shown. With nothing yet, an empty score board would only look broken.
  const stars = milestones.earned.length > 0 || badges.length > 0;
  if (!points && !counts.length && !me.skills.length && !stars) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">How far I have come</h2>
      {points && (
        <div className={`${CARD} space-y-3`}>
          <div className="flex items-center gap-4"><span aria-hidden="true" className="text-5xl">{progress.levelIcon}</span><div><p className="text-2xl font-bold">{progress.levelTitle}</p><p className="text-muted-foreground">{progress.levelMeaning}. {progress.points} points</p></div></div>
          <div aria-hidden="true" className="h-4 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${progress.percentToNextLevel}%` }} /></div>
          <p className="text-lg font-semibold">{me.nextStep}</p>
        </div>
      )}
      {counts.length > 0 && <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">{counts.map(([label, n]) => <li key={label} className={CARD}><span className="block text-3xl font-bold tabular-nums">{n}</span>{n === 1 ? label : many[label]}</li>)}</ul>}
      {me.streak.current > 1 && <p className={`${CARD} text-lg font-bold`}><span aria-hidden="true">🔥 </span>{me.streak.current} learning days in a row{me.streak.longest > me.streak.current && <span className="font-normal text-muted-foreground">. Your best is {me.streak.longest}</span>}</p>}
      {me.skills.length > 0 && (
        <div className={`${CARD} space-y-3`}>
          <h3 className="text-lg font-bold">What I can do</h3>
          <p>{me.skillsSummary}</p>
          <ul className="flex flex-wrap gap-2">{me.skills.map((skill) => <li key={skill.name} className={`rounded-2xl border px-3 py-2 ${SKILL[skill.level][1]}`}><span className="font-semibold">{skill.name}</span><span className="block text-sm">{SKILL[skill.level][0]}</span></li>)}</ul>
        </div>
      )}
      {stars && (
        <div className={`${CARD} space-y-3`}>
          <h3 className="text-lg font-bold">My stars</h3>
          <ul className="flex flex-wrap gap-2">{milestones.earned.map((one) => <li key={one.key} className="rounded-2xl border border-emerald-600/50 bg-emerald-500/10 px-3 py-2 font-semibold"><span aria-hidden="true">{one.icon} </span>{one.label}</li>)}{badges.map((one) => <li key={one.badge_key}><BadgePill badgeKey={one.badge_key} badgeIcon={one.badge_icon} badgeLabel={one.badge_label} /></li>)}</ul>
          {milestones.next && <p className="flex items-center gap-3"><span aria-hidden="true" className="text-3xl grayscale">{milestones.next.icon}</span><span><strong>Next: {milestones.next.label}.</strong> {milestones.next.how}</span></p>}
        </div>
      )}
    </section>
  );
}
