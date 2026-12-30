import { motion } from 'framer-motion';
import {
  BarChart3,
  BookOpen,
  Compass,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Sparkles,
  Trophy,
  UserCircle2,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { SoundToggle } from './SoundToggle';
import { useMotion } from '../context/MotionContext';
import { playOptionClick } from '../lib/sound';
import type { UserProfile } from '../shared/types';

export type PageId =
  | 'dashboard'
  | 'subjects'
  | 'learnahead'
  | 'doubt'
  | 'progress'
  | 'skills'
  | 'leaderboard'
  | 'profile';

interface NavItem {
  id: PageId;
  label: string;
  icon: ReactNode;
  hoverTint?: string;
}

const COLLEGE_ITEMS: NavItem[] = [
  {
    id: 'learnahead',
    label: 'Learn Ahead',
    icon: <Compass className="h-[16px] w-[16px]" />,
    hoverTint: 'hover:text-[#00a878]',
  },
];

const STUDY_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Overview', icon: <LayoutDashboard className="h-[16px] w-[16px]" /> },
  { id: 'subjects', label: 'My Subjects', icon: <BookOpen className="h-[16px] w-[16px]" /> },
  { id: 'doubt', label: 'Doubt Solver', icon: <MessageSquareText className="h-[16px] w-[16px]" /> },
  {
    id: 'progress',
    label: 'My progress',
    icon: <BarChart3 className="h-[16px] w-[16px]" />,
    hoverTint: 'hover:text-[#00a878]',
  },
  {
    id: 'skills',
    label: 'Skill Up',
    icon: <Sparkles className="h-[16px] w-[16px]" />,
    hoverTint: 'hover:text-[#e8366f]',
  },
  { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy className="h-[16px] w-[16px]" /> },
];

export function Sidebar({
  activePage,
  onNavigate,
  user,
  onSignOut,
}: {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  user: UserProfile;
  onSignOut: () => void;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { reducedMotion } = useMotion();
  const isCollege = user.learnerType === 'college';

  const handleSelect = (page: PageId) => {
    playOptionClick();
    onNavigate(page);
    setMobileOpen(false);
  };

  const renderNavItem = (item: NavItem) => {
    const isActive = activePage === item.id;
    const iconColor = !isActive
      ? item.id === 'skills'
        ? 'text-[#e8366f]'
        : item.id === 'progress' || item.id === 'learnahead'
        ? 'text-[#00a878]'
        : ''
      : '';

    return (
      <button
        key={item.id}
        type="button"
        aria-current={isActive ? 'page' : undefined}
        onClick={() => handleSelect(item.id)}
        className={`relative flex min-h-[40px] w-full items-center gap-3 rounded-full px-4 text-sm font-medium transition-colors whitespace-nowrap ${
          isActive
            ? 'text-white'
            : `text-[#545773] ${item.hoverTint ?? 'hover:text-[#0e1030]'}`
        }`}
      >
        {isActive && (
          <motion.span
            layoutId="sidebar-studio-active"
            transition={{
              duration: reducedMotion ? 0.6 : 0.42,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="absolute inset-0 rounded-full bg-[#2b3cff]"
          />
        )}
        <span className={`relative z-10 ${iconColor}`}>{item.icon}</span>
        <span className="relative z-10">{item.label}</span>
      </button>
    );
  };

  const navContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto px-5 py-6">
      <div>
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="mb-7 flex w-full items-center justify-between px-2 text-left"
        >
          <span className="font-display text-[1.35rem] font-semibold tracking-tight text-[#0e1030] whitespace-nowrap">
            Learnova <span className="text-[#2b3cff]">AI</span>
          </span>
        </button>

        {isCollege && (
          <div className="mb-5">
            <p className="mb-1.5 px-4 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#545773]/80">
              College
            </p>
            <nav aria-label="College spaces" className="flex flex-col gap-0.5">
              {COLLEGE_ITEMS.map(renderNavItem)}
            </nav>
          </div>
        )}

        <div>
          {isCollege && (
            <p className="mb-1.5 px-4 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#545773]/80">
              Study Studio
            </p>
          )}
          <nav aria-label="Primary navigation" className="flex flex-col gap-0.5">
            {STUDY_ITEMS.map(renderNavItem)}
          </nav>
        </div>
      </div>

      {/* Account footer */}
      <div className="mt-6 space-y-3 border-t border-[#0e1030]/10 pt-4">
        <div className="flex items-center justify-between gap-2 px-1">
          <button
            type="button"
            onClick={() => handleSelect('profile')}
            className="min-w-0 flex-1 text-left group"
          >
            <p className="truncate font-display text-sm font-semibold text-[#0e1030] group-hover:text-[#2b3cff]">
              {user.displayName}
            </p>
            <p className="mt-0.5 text-xs text-[#545773] tabular-nums">
              <span className="font-medium text-[#00a878]">{user.points.toLocaleString()}</span>{' '}
              pts · {isCollege ? 'College' : 'Other'}
            </p>
          </button>
          <SoundToggle compact />
        </div>

        <div className="flex flex-col gap-1">
          {renderNavItem({
            id: 'profile',
            label: 'Profile',
            icon: <UserCircle2 className="h-[16px] w-[16px]" />,
          })}
          <button
            type="button"
            onClick={onSignOut}
            className="flex min-h-[36px] w-full items-center gap-3 rounded-full px-4 text-xs font-medium text-[#545773] transition-colors hover:text-[#e8366f]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile / narrow top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#0e1030]/10 bg-[#f6f7fb]/92 px-5 py-3 backdrop-blur-sm lg:hidden">
        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="font-display text-lg font-semibold tracking-tight text-[#0e1030] whitespace-nowrap"
        >
          Learnova <span className="text-[#2b3cff]">AI</span>
        </button>
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium text-[#545773] tabular-nums whitespace-nowrap">
            {user.points.toLocaleString()} pts
          </span>
          <SoundToggle compact />
          <button
            type="button"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMobileOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#0e1030]/20 text-[#0e1030] hover:border-[#2b3cff]"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-[#0e1030]/25"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="glass-sidebar relative h-full w-72 max-w-[85vw]">
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
              className="absolute right-4 top-5 flex h-8 w-8 items-center justify-center rounded-full text-[#0e1030] hover:bg-[#0e1030]/6"
            >
              <X className="h-4 w-4" />
            </button>
            {navContent}
          </aside>
        </div>
      )}

      {/* Desktop sticky sidebar */}
      <aside className="glass-sidebar sticky top-0 hidden h-screen w-[252px] shrink-0 lg:block">
        {navContent}
      </aside>
    </>
  );
}
