/** The looks a card can have. The colours of each are below. */
export const CARD_LOOKS = [
  { id: 'classic', name: 'Blue and green' },
  { id: 'minimal', name: 'Plain white' },
  { id: 'playful', name: 'Rainbow' },
  { id: 'modern', name: 'Rillcod red' },
  { id: 'neon', name: 'Neon on black' },
  { id: 'professional', name: 'Dark slate' },
] as const;

export interface FlashcardTemplateStyle {
  front: string;
  back: string;
  text: string;
  glow?: string;
}

export const CARD_TEMPLATE_STYLES: Record<string, FlashcardTemplateStyle> = {
  classic: {
    front: 'bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-950 dark:to-blue-900 border-2 border-blue-200 dark:border-primary',
    back: 'bg-gradient-to-br from-emerald-50 to-emerald-100 dark:from-emerald-950 dark:to-emerald-900 border-2 border-emerald-200 dark:border-emerald-700',
    text: 'text-gray-800 dark:text-gray-100',
  },
  modern: {
    front: 'bg-gradient-to-br from-primary to-primary',
    back: 'bg-gradient-to-br from-primary to-rose-500',
    text: 'text-white',
    glow: 'shadow-primary/30',
  },
  neon: {
    front: 'bg-black border-2 border-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.4)]',
    back: 'bg-black border-2 border-pink-400 shadow-[0_0_20px_rgba(244,114,182,0.4)]',
    text: 'text-cyan-300',
    glow: 'shadow-cyan-400/40',
  },
  minimal: {
    front: 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700',
    back: 'bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700',
    text: 'text-zinc-900 dark:text-zinc-100',
  },
  playful: {
    front: 'bg-gradient-to-br from-yellow-300 via-pink-300 to-purple-400',
    back: 'bg-gradient-to-br from-green-300 via-cyan-300 to-primary',
    text: 'text-gray-800 font-bold',
    glow: 'shadow-pink-400/30',
  },
  professional: {
    front: 'bg-gradient-to-br from-slate-800 to-slate-900',
    back: 'bg-gradient-to-br from-slate-700 to-slate-800',
    text: 'text-white',
    glow: 'shadow-slate-900/50',
  },
};

export function getTemplateStyle(template?: string) {
  return CARD_TEMPLATE_STYLES[template ?? 'classic'] ?? CARD_TEMPLATE_STYLES.classic;
}
