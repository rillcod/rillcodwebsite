import { expect, it } from 'vitest';
import { FACTS_TO_ASK, factsToAsk, PARENT_TEMPLATE_ARCHIVE, parentMessageLinks } from './parent-template-archive';

it('asks the sender for facts the system cannot know, never for a link', () => {
  expect(factsToAsk({ requiredVariables: ['parent_name', 'event_date', 'access_link'] })).toEqual(['event_date']);
  for (const name of Object.keys(parentMessageLinks('https://x.test'))) expect(FACTS_TO_ASK).not.toHaveProperty(name);
});

it('signs every parent message as Rillcod Technologies', () => {
  expect(JSON.stringify(PARENT_TEMPLATE_ARCHIVE)).not.toMatch(/rillcod academy/i);
});
