import { officeHours, officeNow } from './office';

// Brand configuration based on Rillcod Technologies logo colors
export const brandColors = {
  // Primary colors from logo
  primary: {
    blue: '#2563eb', // Blue-600
    purple: '#9333ea', // Purple-600
    gradient: 'from-blue-600 to-purple-600',
    gradientHover: 'from-blue-700 to-purple-700'
  },

  // Secondary colors
  secondary: {
    orange: '#FF914D', // Original theme color
    green: '#10b981', // Success/CTA color
    red: '#ef4444' // Error/alert color
  },

  // Text colors
  text: {
    primary: '#111827', // Gray-900
    secondary: '#6b7280', // Gray-500
    light: '#f9fafb', // Gray-50
    white: '#ffffff'
  },

  // Background colors
  background: {
    primary: '#ffffff',
    secondary: '#f3f4f6', // Gray-100
    dark: '#111827', // Gray-900
    gradient: 'from-blue-50 via-indigo-50 to-purple-50'
  }
};

// Brand assets
// logo.png  — color icon mark (primary, no wordmark) — use everywhere by default
// logoA.png — monochrome icon mark — use on dark/inverted backgrounds
// logoB.png — full logo with "RILLCOD TECHNOLOGIES" wordmark — use where name can't appear as text
export const brandAssets = {
  logo: '/images/logo.png',
  logoMono: '/images/logoA.png',
  logoFull: '/images/logoB.png',
  logoSvg: '/images/logo.svg',
  logoCloudinary: 'https://res.cloudinary.com/dpigtwit0/image/upload/v1747032682/PhotoRoom-20250512_074926_zgudyt.png',
  favicon: '/favicon.png',
  ogImage: '/images/logoB.png',
};

/**
 * Canonical public contact identity — use this for email From, print letterheads,
 * footers, and customer-facing copy. SendPulse SMTP is verified for `email` only.
 */
export const brandContact = {
  /**
   * The trading name, used on letterheads, print documents and marketing. This
   * is what schools and parents recognise.
   */
  legalName: 'RILLCOD TECHNOLOGIES',
  displayName: 'Rillcod Technologies',
  /**
   * The entity actually registered at CAC, and the one that holds the bank
   * account fees are paid into.
   *
   * A contract must name the party that can be held to it. Naming the trading
   * name alone leaves a school's accountant paying "Rillcod Ltd" against an
   * agreement signed with "Rillcod Technologies" — the kind of mismatch that is
   * invisible until it is being argued about. Use `contractingParty` on
   * anything legally binding; use `displayName` everywhere else.
   */
  registeredName: 'RILLCOD LTD',
  rcNumber: 'RC 1781500',
  /** How the company is named as a party to an agreement. */
  contractingParty: 'RILLCOD LTD (trading as Rillcod Technologies)',
  /**
   * Who signs on behalf of the company, and the signature itself.
   *
   * The same name, role and image already sign every certificate and report
   * card, so an agreement signed by anyone else — or by nobody — would be the
   * odd one out. The MoU countersigns itself at issue with these, so a school
   * receives an agreement already signed by us and has only to add its own name,
   * rather than being asked to commit first into two blank lines.
   *
   * Overridable by environment for whoever actually holds the authority.
   */
  signatory: process.env.MOU_SIGNATORY_NAME?.trim() || 'Mr Osahon',
  signatoryRole:
    process.env.MOU_SIGNATORY_ROLE?.trim() || 'Director, Rillcod Technologies',
  signatureImage: '/images/signature.png' as string,
  tagline: 'STEM, Coding & AI Education Partner',
  taglineLong: 'Inspiring Young Minds Through Technology',
  email: 'support@rillcod.com',
  phone: '+234 811 660 0091',
  phoneShort: '0811 660 0091',
  /** Full postal address for letterheads, email footers, and the site footer. The office writes it in Settings. */
  get address(): string { return `${officeNow().office_street}, ${officeNow().office_city}`; },
  /** The same address in two lines, for a card with a title and a small line. */
  get addressStreet(): string { return officeNow().office_street; },
  get addressCity(): string { return officeNow().office_city; },
  /** The same street and the town only, for a tight line. */
  get addressShort(): string { return `${officeNow().office_street}, ${officeNow().office_city.split(',')[0]}`; },
  /** Opening hours, said the same everywhere. Search engines read `opens` and `closes`. */
  get hours(): string { return officeHours(); },
  get opens(): string { return officeNow().office_opens; },
  get closes(): string { return officeNow().office_closes; },
  web: 'www.rillcod.com',
  siteUrl: 'https://www.rillcod.com',
  whatsapp: 'https://wa.me/2348116600091',
  /**
   * One-sentence authored claim about the company's operational track record,
   * for use in proposals and letterheads.
   *
   * Must be factually defensible from the date of the next proposal issued.
   * Updated here rather than searched-and-replaced across template files.
   */
  companyClaim: 'We deliver it as a school\'s own technology department — our facilitators, our curriculum and our platform, running on your site and inside your timetable. We hold the work to one test: a learner should see what is possible, learn the process, and leave with progress they can show anywhere in the world.',
  /**
   * Geographic reach phrase used in proposals, e.g. "schools across Edo State".
   * Updated here when expansion moves into new states.
   */
  operatingRegion: 'Edo State',
  /**
   * Primary bank account for fee collection, shown on invoices, report card
   * payment notices, and email payment-instruction blocks.
   *
   * Change here when the account changes — not in four separate files.
   */
  bankAccount: {
    bankName: 'Providus Bank',
    accountNumber: '7901178957',
    accountName: 'Rillcod Ltd',
  },
} as const;

/** Only allowed SMTP From / Reply-To address. */
export const SMTP_FROM_EMAIL = brandContact.email;
export const SMTP_FROM_NAME = `${brandContact.displayName} | STEM, Robotics & AI`;

/** Compact line for letterheads: web · email · phone */
export function brandContactLine(sep = ' · '): string {
  return [brandContact.web, brandContact.email, brandContact.phone].join(sep);
}

/** Full print footer line including address */
export function brandContactFooterLine(sep = ' · '): string {
  return [brandContact.displayName, brandContact.web, brandContact.email, brandContact.phone, brandContact.address].join(sep);
}

// Back-compat alias used across the app
export const contactInfo = {
  phone: brandContact.phone,
  email: brandContact.email,
  get address(): string { return brandContact.address; },
  whatsapp: brandContact.whatsapp,
};

// Company information
export const companyInfo = {
  name: brandContact.displayName,
  tagline: brandContact.taglineLong,
  description: 'Transform Nigeria\'s educational system with cutting-edge technology education. Learn coding, robotics, web development, and more through fun, hands-on projects.',
  founded: '2024',
  location: 'Benin City, Nigeria'
};

// SEO configuration
export const seoConfig = {
  siteUrl: brandContact.siteUrl,
  siteName: brandContact.displayName,
  defaultTitle: "Rillcod Technologies — Nigeria's Leading STEM & Coding Academy | Benin City, Edo State",
  defaultDescription:
    'Rillcod Technologies is Nigeria\'s premier STEM and coding academy for children. We offer hands-on coding, robotics, AI, and web development classes in partner schools across Benin City, Edo State, and Nigeria. Empowering kids from JSS1 to SS3 with future-ready tech skills.',
  keywords: [
    // Primary
    'coding academy Nigeria',
    'STEM education Nigeria',
    'coding for kids Nigeria',
    'robotics classes Nigeria',
    'programming school Nigeria',
    // Benin City
    'coding academy Benin City',
    'STEM education Benin City',
    'coding classes Benin City',
    'robotics Benin City',
    'computer programming Benin City',
    'tech education Benin City',
    // Edo State
    'coding academy Edo State',
    'STEM education Edo State',
    'technology school Edo State',
    // Specific cities
    'coding classes Ekpoma',
    'STEM education Ekpoma',
    'coding academy Uromi',
    'tech education Uromi',
    'coding classes Auchi',
    'STEM education Auchi',
    'programming school Auchi',
    // Africa / Global
    'best coding academy Africa',
    'STEM education Africa',
    'kids coding Africa',
    'robotics education Africa',
    // Program-specific
    'Python programming for kids',
    'Scratch programming Nigeria',
    'web development for children',
    'AI education Nigeria',
    'robotics for kids Nigeria',
    'ICT fundamentals Nigeria',
    // Brand
    'Rillcod Technologies',
    'RILLCOD',
  ],
  locale: 'en_NG',
  geo: {
    region: 'NG-ED', // Edo State, Nigeria
    placename: 'Benin City',
    position: '6.3350;5.6037', // lat;lng
    icbm: '6.3350, 5.6037',
  },
  serviceAreas: [
    { name: 'Benin City', state: 'Edo', country: 'Nigeria' },
    { name: 'Ekpoma', state: 'Edo', country: 'Nigeria' },
    { name: 'Uromi', state: 'Edo', country: 'Nigeria' },
    { name: 'Auchi', state: 'Edo', country: 'Nigeria' },
  ],
};
