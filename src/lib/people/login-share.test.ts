import { describe, expect, it } from 'vitest';
import { loginText, whatsappShare } from './login-share';

describe('sharing a login', () => {
  it('gives the learner and the parent their own part', () => {
    const text = loginText({ name: 'Ada Obi', email: 'ada@x.test', password: 'one', parentEmail: 'p@x.test', parentPassword: 'two' }, 'https://www.rillcod.com');
    expect(text).toContain('Learner\nEmail: ada@x.test\nPassword: one');
    expect(text).toContain('Parent\nEmail: p@x.test\nPassword: two');
    expect(text).toContain('https://www.rillcod.com/login');
  });
  it('never writes an empty password line', () => {
    expect(loginText({ name: 'Mr Ade', email: 'a@x.test' }, 'https://x.test')).not.toContain('Password');
  });
  it('keeps line breaks in the WhatsApp link', () => {
    expect(whatsappShare('a\nb')).toBe('https://wa.me/?text=a%0Ab');
    expect(whatsappShare('a', '0803 123 4567')).toBe('https://wa.me/2348031234567?text=a');
    expect(whatsappShare('a', '12')).toBe('https://wa.me/?text=a');
  });
});
