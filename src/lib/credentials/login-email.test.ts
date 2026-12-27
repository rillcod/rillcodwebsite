import { describe, expect, it, vi } from 'vitest';

vi.mock('@/services/notifications.service', () => ({ notificationsService: {} }));
vi.mock('@/lib/whatsapp/send', () => ({ sendWhatsApp: vi.fn() }));
import { buildLoginEmail } from './deliver-portal-credentials';
import { inviteWords } from '@/lib/parents/parent-setup';

const invite = (name: string) => {
  const words = inviteWords({ name, children: ['Ada Obi', 'Chidi Obi'], invites: 0, formAt: '2026-10-01' });
  return { words, html: buildLoginEmail({ intro: words.bodyIntro, title: words.title, school: false, loginUrl: 'https://www.rillcod.com/login?type=parent', logins: [{ label: 'Parent / Guardian Portal Login', accent: '#10b981', email: 'mrs.obi@example.com', password: 'Sample-1234' }] }) };
};

describe('login emails', () => {
  it('says the names of the children and where to sign in', () => {
    const { words, html } = invite('Mrs Obi');
    expect(words.emailSubject).toBe('Ada and Chidi’s page at Rillcod is ready for you');
    expect(html).toContain('Dear Mrs Obi, thank you for filling the form for Ada and Chidi.');
    expect(html).toContain('Sample-1234');
  });
  it('never lets a name typed on a form become a link', () => {
    expect(invite('<a href="http://bad.test">win</a>').html).not.toContain('<a href="http://bad.test"');
  });
});
