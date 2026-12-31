// @refresh reset
'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import {
  XMarkIcon,
  ArrowRightOnRectangleIcon,
  MagnifyingGlassIcon,
  ChevronDownIcon,
  CogIcon,
  UserIcon,
  ClockIcon,
} from '@/lib/icons';
import ThemeToggle from '@/components/ThemeToggle';
import ViewAsSwitcher from '@/components/layout/ViewAsSwitcher';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import MobileBottomSheet from '@/components/mobile/MobileBottomSheet';

interface MobileNavSheetProps {
  isOpen: boolean;
  onClose: () => void;
  navEntries: Array<{ name: string; href: string; icon: any } | { divider: true; label: string }>;
}

type NavItem = { name: string; href: string; icon: any };
type NavGroup = {
  title: string;
  items: NavItem[];
};

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrator',
  teacher: 'Teacher',
  school: 'School',
  student: 'Student',
  parent: 'Parent',
};

const RECENT_STORAGE_KEY = 'rillcod_mobile_nav_recent_v1';

function isNavActive(pathname: string, href: string) {
  const targetPath = href.split('?')[0].replace(/\/$/, '') || '/';
  const currentPath = pathname.replace(/\/$/, '') || '/';
  if (targetPath === '/dashboard') return currentPath === targetPath;
  return currentPath === targetPath || currentPath.startsWith(`${targetPath}/`);
}

function buildGroups(navEntries: MobileNavSheetProps['navEntries']): NavGroup[] {
  const groups: NavGroup[] = [];
  let current: NavGroup = { title: 'Menu', items: [] };

  navEntries.forEach((entry) => {
    if ('divider' in entry) {
      if (current.items.length > 0) groups.push(current);
      current = { title: entry.label, items: [] };
    } else {
      current.items.push(entry);
    }
  });

  if (current.items.length > 0) groups.push(current);
  return groups;
}

/** Expand ALL groups by default so nothing is ever hidden when opening the mobile menu. */
function defaultExpanded(groups: NavGroup[]): Record<string, boolean> {
  const next: Record<string, boolean> = {};
  groups.forEach((group) => {
    next[group.title] = true;
  });
  return next;
}

export default function MobileNavSheet({ isOpen, onClose, navEntries }: MobileNavSheetProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, signOut, signingOut } = useAuth();
  const reduceMotion = useReducedMotion();
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [recentHrefs, setRecentHrefs] = useState<string[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const groups = useMemo(() => buildGroups(navEntries), [navEntries]);

  const flatItems = useMemo(
    () => groups.flatMap((g) => g.items.map((item) => ({ ...item, groupTitle: g.title }))),
    [groups],
  );

  // Track last 4 visited pages for 1-tap "Jump Back In" pills
  useEffect(() => {
    if (typeof window === 'undefined' || !pathname) return;
    try {
      const saved = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) || '[]');
      const prev: string[] = Array.isArray(saved) ? saved : [];
      const match = flatItems.find((i) => isNavActive(pathname, i.href));
      if (match && match.href !== '/dashboard') {
        const next = [match.href, ...prev.filter((h) => h !== match.href)].slice(0, 4);
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
        setRecentHrefs(next);
      } else {
        setRecentHrefs(prev);
      }
    } catch {
      /* ignore storage errors */
    }
  }, [pathname, flatItems]);

  const recentItems = useMemo(() => {
    return recentHrefs
      .map((href) => flatItems.find((i) => i.href === href))
      .filter((x): x is NavItem & { groupTitle: string } => Boolean(x));
  }, [recentHrefs, flatItems]);

  const resetSheet = useCallback(() => {
    setSearch('');
    setSelectedCategory('All');
    setExpanded(defaultExpanded(groups));
  }, [groups]);

  useEffect(() => {
    if (isOpen) resetSheet();
  }, [isOpen, resetSheet]);

  useEffect(() => {
    if (!isOpen) {
      setKeyboardInset(0);
      return;
    }
    const viewport = window.visualViewport;
    if (!viewport) return;

    const sync = () => {
      const hidden = window.innerHeight - viewport.height - viewport.offsetTop;
      setKeyboardInset(hidden > 80 ? Math.round(hidden) : 0);
    };

    sync();
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
    };
  }, [isOpen]);

  const normalizedQuery = search.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;
  const filteredGroups = useMemo(() => {
    let result = groups;
    if (selectedCategory !== 'All' && !normalizedQuery) {
      result = result.filter((g) => g.title === selectedCategory);
    }
    if (normalizedQuery) {
      result = result
        .map((group) => {
          const groupHit = group.title.toLowerCase().includes(normalizedQuery);
          return {
            ...group,
            items: groupHit
              ? group.items
              : group.items.filter(
                  (item) =>
                    item.name.toLowerCase().includes(normalizedQuery) ||
                    item.href.toLowerCase().includes(normalizedQuery),
                ),
          };
        })
        .filter((group) => group.items.length > 0);
    }
    return result;
  }, [groups, selectedCategory, normalizedQuery]);

  const totalMatches = filteredGroups.reduce((sum, group) => sum + group.items.length, 0);
  const firstMatch = filteredGroups[0]?.items[0];
  const compactChrome = isSearching || keyboardInset > 0;
  const roleLabel = ROLE_LABELS[profile?.role ?? ''] ?? profile?.role ?? '';

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (!firstMatch) return;
    searchInputRef.current?.blur();
    onClose();
    router.push(firstMatch.href);
  };

  if (!profile) return null;

  return (
    <MobileBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      label="Navigation menu"
      dismissible={!keyboardInset}
    >
      <div
        className="flex min-h-0 flex-1 flex-col"
        style={
          keyboardInset
            ? {
                maxHeight: `calc(100dvh - ${keyboardInset}px - 1rem)`,
                marginBottom: keyboardInset,
              }
            : undefined
        }
      >
        {/* Compact Identity Header — maximizes room for menu items */}
        <div className="flex shrink-0 items-center gap-2.5 border-b border-border px-4 py-2.5 bg-card/80">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-indigo-600 text-xs font-black text-white shadow-sm"
            aria-hidden
          >
            {profile.full_name?.charAt(0) ?? 'U'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-black text-foreground leading-tight">
              {profile.full_name}
            </p>
            <p className="truncate text-[11px] font-semibold text-muted-foreground leading-tight">
              {roleLabel}
            </p>
          </div>
          <ThemeToggle />
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground active:scale-90 transition-transform"
            aria-label="Close menu"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        {/* Search + Category Filter Chips */}
        <form onSubmit={submitSearch} className="shrink-0 border-b border-border px-3.5 py-2.5 bg-muted/20">
          <div className="relative">
            <MagnifyingGlassIcon className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Search pages and sections"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Find a page"
              enterKeyHint="go"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              dir="auto"
              className="min-h-11 w-full rounded-xl border border-border bg-card pe-11 ps-9 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  searchInputRef.current?.focus();
                }}
                className="absolute end-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                aria-label="Clear search"
              >
                <XMarkIcon className="h-4 w-4" />
              </button>
            )}
          </div>

          {!isSearching && groups.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pt-2 pb-0.5 no-scrollbar">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setExpanded(defaultExpanded(groups));
                }}
                className={`min-h-10 shrink-0 rounded-full px-3.5 text-[13px] font-semibold whitespace-nowrap transition-all active:scale-95 ${
                  selectedCategory === 'All'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                All ({flatItems.length})
              </button>
              {groups.map((g) => (
                <button
                  key={g.title}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(g.title);
                    // Always force-expand the tapped category so items are immediately visible
                    setExpanded((cur) => ({ ...cur, [g.title]: true }));
                  }}
                  className={`min-h-10 shrink-0 rounded-full px-3.5 text-[13px] font-semibold whitespace-nowrap transition-all active:scale-95 ${
                    selectedCategory === g.title
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {g.title} ({g.items.length})
                </button>
              ))}
            </div>
          )}

          {isSearching && (
            <p className="mt-1.5 px-1 text-[11px] text-muted-foreground" aria-live="polite">
              {totalMatches === 0
                ? 'No pages match that search'
                : `${totalMatches} match${totalMatches === 1 ? '' : 'es'}`}
              {firstMatch ? ` · Enter opens ${firstMatch.name}` : ''}
            </p>
          )}
        </form>

        {/* Scrollable Menu Body — All Sections Visible + 2-Column Smart Grid */}
        <div className="custom-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pt-3 pb-6">
          <div className="space-y-4">
            {/* Role Simulator inside scroll area so it never steals fixed screen height */}
            {(profile.role === 'admin' || profile.role === 'teacher') && !compactChrome && (
              <div className="rounded-xl border border-border bg-muted/35 px-3 py-2">
                <ViewAsSwitcher />
              </div>
            )}

            {/* 1-Tap Recent Pages Strip */}
            {!isSearching && selectedCategory === 'All' && recentItems.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 px-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  <ClockIcon className="h-3 w-3" />
                  <span>Opened lately</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {recentItems.map((item) => {
                    const Icon = item.icon;
                    const active = isNavActive(pathname, item.href);
                    return (
                      <Link
                        key={`recent-${item.href}`}
                        href={item.href}
                        onClick={onClose}
                        className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-[13px] font-bold transition-colors active:scale-95 ${
                          active
                            ? 'border-primary/40 bg-primary/10 text-primary'
                            : 'border-border bg-card text-foreground hover:bg-muted'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate max-w-[140px]">{item.name}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            {filteredGroups.length === 0 ? (
              <div className="py-14 text-center">
                <MagnifyingGlassIcon className="mx-auto mb-2.5 h-8 w-8 text-muted-foreground/30" />
                <p className="text-sm font-bold text-foreground">No pages found</p>
                <p className="mt-1 text-xs text-muted-foreground">Try a different keyword or clear the filter</p>
              </div>
            ) : (
              filteredGroups.map((group) => {
                // Always open when searching, when filtered to a single category, or when expanded
                const sectionOpen =
                  isSearching || selectedCategory !== 'All' || expanded[group.title] !== false;
                const activeInSection = group.items.some((item) =>
                  isNavActive(pathname, item.href),
                );
                const canCollapse = !isSearching && selectedCategory === 'All' && group.items.length > 3;

                return (
                  <section key={group.title} aria-label={group.title}>
                    {canCollapse ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpanded((current) => ({
                            ...current,
                            [group.title]: current[group.title] === false,
                          }))
                        }
                        aria-expanded={sectionOpen}
                        className="mb-1 flex min-h-11 w-full items-center gap-2 px-1 text-start"
                      >
                        <span
                          className={`flex-1 truncate text-[11px] font-black uppercase tracking-wider ${
                            activeInSection ? 'text-primary' : 'text-muted-foreground'
                          }`}
                        >
                          {group.title}
                        </span>
                        <span className="tabular-nums text-[10px] font-bold text-muted-foreground">
                          {group.items.length}
                        </span>
                        <ChevronDownIcon
                          className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${
                            sectionOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    ) : (
                      <div className="mb-1.5 px-1 text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                        {group.title}
                      </div>
                    )}

                    <AnimatePresence initial={false}>
                      {sectionOpen && (
                        <motion.div
                          initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={reduceMotion ? undefined : { height: 0, opacity: 0 }}
                          transition={{ duration: reduceMotion ? 0 : 0.12 }}
                          className="overflow-hidden"
                        >
                          <ul className={`grid gap-1.5 ${group.items.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                            {group.items.map(({ name, href, icon: Icon }) => {
                              const active = isNavActive(pathname, href);
                              return (
                                <li key={`${group.title}-${name}-${href}`} className="min-w-0">
                                  <Link
                                    href={href}
                                    onClick={onClose}
                                    aria-current={active ? 'page' : undefined}
                                    className={`flex min-h-12 items-center gap-2.5 rounded-xl border px-2.5 py-2 active:scale-[0.98] transition-all ${
                                      active
                                        ? 'border-primary/35 bg-primary/10 text-primary shadow-sm'
                                        : 'border-border/70 bg-card text-foreground hover:bg-muted/70'
                                    }`}
                                  >
                                    <div
                                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                        active
                                          ? 'bg-primary text-primary-foreground'
                                          : 'bg-muted text-muted-foreground'
                                      }`}
                                      aria-hidden
                                    >
                                      <Icon className="h-4 w-4" />
                                    </div>
                                    <span className="line-clamp-2 text-[13px] font-bold leading-tight">
                                      {name}
                                    </span>
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </section>
                );
              })
            )}
          </div>
        </div>

        {/* Compact Footer */}
        {!compactChrome && (
          <div className="flex shrink-0 items-center gap-2 border-t border-border bg-card px-3.5 py-2.5">
            <Link
              href="/dashboard/settings"
              onClick={onClose}
              className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-muted px-3 text-sm font-bold text-foreground"
            >
              <UserIcon className="h-4 w-4" />
              Account
            </Link>
            {profile.role === 'admin' && (
              <Link
                href="/dashboard/platform-operations"
                onClick={onClose}
                className="flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-foreground"
                aria-label="Platform configuration"
                title="Platform configuration"
              >
                <CogIcon className="h-4 w-4" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => {
                if (
                  !window.confirm(
                    'Sign out of Rillcod Technologies? You will need to log in again.',
                  )
                ) {
                  return;
                }
                onClose();
                void signOut();
              }}
              disabled={signingOut}
              className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-destructive/10 px-3 text-sm font-bold text-destructive disabled:opacity-50"
            >
              <ArrowRightOnRectangleIcon className="h-4 w-4" />
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        )}
      </div>
    </MobileBottomSheet>
  );
}
