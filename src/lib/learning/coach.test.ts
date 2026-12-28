import { beforeEach, describe, expect, it, vi } from 'vitest';

const safe = vi.fn(), write = vi.fn();
vi.mock('@/lib/ai/cloudflare-ai', () => ({ cloudflareIsSafe: (...a: unknown[]) => safe(...a), cloudflareGenerateText: (...a: unknown[]) => write(...a) }));
import { coachQuestion, tidyQuestion } from './coach';

const base = { goal: 'Choose the idea', ask: 'What did they say?', example: 'Customers keep asking the price of everything.', tried: 'She forgets who has paid' };
beforeEach(() => { safe.mockReset().mockResolvedValue(true); write.mockReset().mockResolvedValue({ text: 'What does she do when she forgets?', model: 'm' }); });

describe('help that makes a learner think', () => {
  it('asks one question about what they wrote', async () => {
    expect(await coachQuestion(base)).toBe('What does she do when she forgets?');
    expect(tidyQuestion('**Question:** How often does it happen? You could make a list.', '')).toBe('How often does it happen?');
  });
  it('waits until they have tried', async () => {
    expect(await coachQuestion({ ...base, tried: 'idk' })).toBeNull();
    expect(write).not.toHaveBeenCalled();
  });
  it('never gives an answer away', () => {
    expect(tidyQuestion('Build a list of prices.', '')).toBeNull();
    expect(tidyQuestion('Do customers keep asking the price of everything?', base.example)).toBeNull();
    expect(tidyQuestion('Can you look at https://x.com for it?', '')).toBeNull();
  });
  it('says nothing when the check fails or cannot run, or when a number is written', async () => {
    safe.mockResolvedValue(null);
    expect(await coachQuestion(base)).toBeNull();
    safe.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await coachQuestion(base)).toBeNull();
    expect(await coachQuestion({ ...base, tried: 'Call her on 08031234567' })).toBeNull();
  });
});
