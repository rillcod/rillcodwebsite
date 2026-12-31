import { describe, expect, it } from 'vitest';
import { addIdea, boardFor, chooseIdea, classNews, joinedIn, likeIdea, notForBoard, removeSaid, replyTo, sendReport, setClosed, teamNews } from './ideas';
import { hasBegun } from './team-work';
import { readProgress, type TeamProgress } from './teams';

const at = '2026-12-31T10:00:00.000Z';
const mates = [{ id: 'aaa', name: 'Testa Learner' }, { id: 'bbb', name: 'Demo Pupil' }, { id: 'ccc', name: 'Sample Child' }];
const start = readProgress({ kind: 'project', done: [] });
const ok = (change: { progress?: TeamProgress; problem?: string }) => { expect(change.problem).toBeUndefined(); return readProgress(JSON.parse(JSON.stringify(change.progress))); };
const two = () => ok(addIdea(ok(addIdea(start, 'idea', 'aaa', 'A price list for the shop', { id: '1', at })), 'idea', 'bbb', 'A list of who owes money', { id: '2', at }));

describe('a team sharing ideas', () => {
  it('hides the ideas of others until this child gives one', () => {
    expect(boardFor(two(), mates, 'ccc')).toMatchObject({ shared: 2, of: 3, ideas: null });
    expect(boardFor(two(), mates, 'aaa').ideas?.map((one) => one.name)).toEqual(['Testa L.', 'Demo P.']);
  });
  it('lets a child like and reply only after giving an idea', () => {
    expect(likeIdea(two(), 'idea', '1', 'ccc').problem).toMatch(/your own idea first/);
    expect(likeIdea(two(), 'idea', '1', 'aaa').problem).toMatch(/your own idea/);
    const liked = ok(likeIdea(two(), 'idea', '1', 'bbb'));
    expect(liked.board?.ideas.idea[0].likes).toEqual(['bbb']);
    expect(ok(likeIdea(liked, 'idea', '1', 'bbb')).board?.ideas.idea[0].likes).toEqual([]);
    expect(ok(replyTo(liked, 'idea', '1', 'bbb', 'What if we also add the total?', { id: '3', at })).board?.ideas.idea[0].replies).toHaveLength(1);
  });
  it('writes the chosen idea in the answer only when it is empty', () => {
    expect(ok(chooseIdea(two(), 'idea', '1', 'bbb')).work?.idea.does).toBe('A price list for the shop');
    const written = { ...two(), work: { idea: { does: 'Ours' } } };
    expect(ok(chooseIdea(written, 'idea', '1', 'bbb')).work?.idea.does).toBe('Ours');
  });
  it('keeps private details, links and unkind words off the page', () => {
    for (const words of ['call 0803 123 4567 now', 'see www.example.com', 'follow me please', 'you are stup1d', 'my mail is a@b.co', 'hi']) expect(notForBoard(words), words).toBeTruthy();
    for (const words of ['Show each price and add up what a customer buys', 'A class timetable for JSS 1', 'Help the assistant count 40 bags at 5pm', 'Make a Facebook page look for the shop']) expect(notForBoard(words), words).toBeNull();
  });
  it('stops when the teacher closes it or the step has moved on', () => {
    expect(addIdea(setClosed(two(), true), 'idea', 'ccc', 'One more idea', { id: '4', at }).problem).toMatch(/closed/);
    expect(addIdea({ ...two(), done: ['idea'] }, 'idea', 'ccc', 'One more idea', { id: '4', at }).problem).toMatch(/moved on/);
  });
  it('takes away what the teacher removes, and the choice with it', () => {
    const gone = readProgress(removeSaid(ok(chooseIdea(two(), 'idea', '1', 'bbb')), '1'));
    expect(gone.board?.ideas.idea.map((one) => one.id)).toEqual(['2']);
    expect(gone.board?.chosen).toEqual({});
  });
  it('counts as begun, so a team that shared ideas is never mixed again', () => { expect(hasBegun(two())).toBe(true); expect(hasBegun(start)).toBe(false); });
});

describe('telling others', () => {
  it('keeps the report with its step', () => {
    const told = ok(sendReport(two(), 'idea', 'aaa', 'We need the real prices', at));
    expect(told.report).toMatchObject({ step: 'idea', hard: 'We need the real prices' });
    expect(boardFor(told, mates, 'aaa').report?.name).toBe('Testa L.');
  });
  it('knows who has not joined, but never says it to the group', () => {
    const now = ok(chooseIdea(two(), 'idea', '1', 'bbb'));
    expect(joinedIn(now, mates).missing.map((one) => one.id)).toEqual(['ccc']);
    const words = teamNews('Team Lions', now, mates) + classNews('Basic 5', [{ name: 'Team Lions', progress: now, members: mates }]);
    expect(words).toContain('A price list for the shop');
    expect(words).not.toMatch(/Sample|Learner|http/);
  });
});
