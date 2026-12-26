'use client';

import { useEffect, useState } from 'react';
import { monthOf, type TechStory } from '@/lib/lessons/tech-now';
import { Remember } from './LessonParts';

export function StorySource({ story }: { story: TechStory }) {
  return <p className="mt-2 text-sm text-muted-foreground"><a href={story.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-foreground underline underline-offset-2">{story.title}</a><br />{story.source}, {monthOf(story.date)}</p>;
}

/** The newest true story for this topic. It keeps an older lesson current. Nothing shows when none fits. */
export function HappeningNow({ topic }: { topic: string }) {
  const [story, setStory] = useState<TechStory | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/tech-now?topic=${encodeURIComponent(topic)}`).then((reply) => (reply.ok ? reply.json() : null)).then((reply) => { if (live) setStory(reply?.data ?? null); }).catch(() => undefined);
    return () => { live = false; };
  }, [topic]);
  if (!story) return null;
  return <Remember kind="now"><p className="text-[15px] leading-relaxed text-foreground">{story.about || 'Read what is new, then tell the class how it uses what you learned here.'}</p><StorySource story={story} /></Remember>;
}
