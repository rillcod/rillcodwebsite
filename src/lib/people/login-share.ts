export type SharedLogin = { name: string; email: string; password?: string | null; parentEmail?: string | null; parentPassword?: string | null; code?: string | null };

/** The words a login goes out in, whether it is copied or sent by WhatsApp. */
export function loginText(login: SharedLogin, site: string): string {
  const part = (title: string, email: string, password?: string | null) => [`${title}`, `Email: ${email}`, password ? `Password: ${password}` : null].filter(Boolean).join('\n');
  return [
    `Rillcod Technologies login for ${login.name}`,
    login.email ? part(login.parentEmail ? 'Learner' : 'Login', login.email, login.password) : null,
    login.parentEmail ? part('Parent', login.parentEmail, login.parentPassword) : null,
    login.code ? `Card code: ${login.code}` : null,
    `Log in at ${site}/login`,
  ].filter(Boolean).join('\n\n');
}

/** Opens on the person's own number when there is a full one, or lets the sender choose. */
export function whatsappShare(text: string, phone?: string | null): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  const to = digits.length < 10 ? '' : digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
