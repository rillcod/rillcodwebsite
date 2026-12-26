import { describe, expect, it } from 'vitest';
import { codeIn, markAnswers, privateWords, promptFor, questionsFor, sameCode, unsafeCode } from './build-with-ai';

const PAGE = `<!DOCTYPE html>
<html><head><style>
body {
  background: #eee;
}
</style></head><body>
<h1>Quiz</h1>
<button id="next">Next</button>
<script>
let score = 0;
// if (score) this is only a note
function check(answer) {
  if (answer === 'Ikeja') {
    score++;
  }
}
document.getElementById('next').addEventListener('click', check);
</script></body></html>`;

describe('building with AI', () => {
  it('asks about lines that are really there, with one right answer', () => {
    const questions = questionsFor(PAGE, 'html', 'a');
    expect(questions).toHaveLength(3);
    for (const [i, item] of questions.entries()) {
      expect(PAGE).toContain(item.line);
      expect(new Set(item.options).size).toBe(3);
      const right = item.options.map((_, option) => markAnswers(PAGE, 'html', 'a', questions.map((__, at) => (at === i ? option : -1)))[i]);
      expect(right.filter(Boolean)).toHaveLength(1);
    }
    expect(questions.some((item) => item.line.startsWith('//'))).toBe(false);
    // It does two things at once, so it would be unfair to ask.
    expect(questions.some((item) => item.line.includes('getElementById'))).toBe(false);
  });
  it('asks the same questions again when the answers come back', () => {
    expect(questionsFor(PAGE, 'html', 'x')).toEqual(questionsFor(PAGE, 'html', 'x'));
    expect(questionsFor('score = 0\nfor turn in range(3):\n  score += 1\nprint(score)', 'python', 'x')).toHaveLength(3);
    expect(questionsFor('robot.penDown()\nrobot.forward(50)\nrobot.turnLeft(90)', 'robotics', 'x')).toHaveLength(3);
    expect(markAnswers(PAGE, 'html', 'x', [])).toEqual([false, false, false]);
  });
  it('keeps private things out of the request', () => {
    for (const text of ['call 08031234567', 'call +234 803 123 4567', 'me@school.com', 'my password is rice']) expect(privateWords(text), text).toBeTruthy();
    for (const text of ['a quiz with 10 questions', 'price is 2500000 naira', 'a page that checks if a password is strong']) expect(privateWords(text), text).toBeNull();
  });
  it('refuses code that sends things away', () => {
    for (const bad of ['<script src="https://x.com/a.js"></script>', 'fetch("/a")', '<form action="/x">', '<input type="password">', '<img src="//x.com/a.png">']) expect(unsafeCode(bad, 'html'), bad).toBe(true);
    expect(unsafeCode(PAGE, 'html')).toBe(false);
    const picture = '<img src="https://www.rillcod.com/api/lab/pictures/a.webp">';
    expect(unsafeCode(picture, 'html')).toBe(true);
    expect(unsafeCode(picture, 'html', `<p>${picture}</p>`)).toBe(false);
    for (const bad of ['import os', 'import random, js', 'from pyodide.http import open_url', 'eval("1")']) expect(unsafeCode(bad, 'python'), bad).toBe(true);
    expect(unsafeCode('import random\nfrom math import pi\nprint(pi)', 'python')).toBe(false);
  });
  it('takes only finished code', () => {
    expect(codeIn(`Sure!<code_start>\n\`\`\`html\n${PAGE}\n\`\`\`\n<code_end>`, 'html')).toBe(PAGE);
    expect(codeIn('<code_start><html><body>cut<code_end>', 'html')).toBe('');
    expect(codeIn('print(1)', 'python')).toBe('');
  });
  it('knows when nothing was changed by hand', () => {
    expect(sameCode('a = 1\n', ' a=1')).toBe(true);
    expect(sameCode('a = 1', 'a = 2')).toBe(false);
    expect(promptFor('python', 'add a score', 'print(1)').user).toContain('print(1)');
  });
});
