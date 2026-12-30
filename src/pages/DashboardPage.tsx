import { motion, useScroll, useTransform } from 'framer-motion';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Compass,
  Copy,
  Sparkles,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { GlassButton } from '../components/GlassButton';
import type { PageId } from '../components/Sidebar';
import { ScrollReveal } from '../components/ScrollReveal';
import { EmptyState, formatRelativeDate } from '../components/StateViews';
import { TiltCard } from '../components/TiltCard';
import { useMotion } from '../context/MotionContext';
import { HeroRibbonStage } from '../three/HeroRibbonStage';
import type { DashboardData } from '../shared/types';

const HERO_SPARKLES = [
  { top: '14%', left: '10%', size: 4, delay: '0s', dur: '3.6s' },
  { top: '24%', left: '88%', size: 5, delay: '1.1s', dur: '4.2s' },
  { top: '68%', left: '18%', size: 3, delay: '0.6s', dur: '3.9s' },
  { top: '46%', left: '74%', size: 3.5, delay: '1.8s', dur: '4.5s' },
  { top: '80%', left: '92%', size: 4, delay: '0.3s', dur: '3.4s' },
  { top: '18%', left: '52%', size: 3, delay: '2.2s', dur: '4.1s' },
];

function accuracyTone(accuracy: number) {
  if (accuracy < 50) {
    return { bar: 'bg-[#e8366f]', label: 'Needs focus', text: 'text-[#c9265b]' };
  }
  if (accuracy <= 75) {
    return { bar: 'bg-[#ff6a2b]', label: 'Improving', text: 'text-[#d94d14]' };
  }
  return { bar: 'bg-[#00a878]', label: 'Strong', text: 'text-[#00855f]' };
}

export function DashboardPage({
  dashboard,
  onNavigate,
  onOpenQuizCode,
}: {
  dashboard: DashboardData;
  onNavigate: (page: PageId) => void;
  onOpenQuizCode: (code: string) => void;
}) {
  const { pointerRef, reducedMotion, tabHidden } = useMotion();
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const { user, stats, recentMaterials, weakTopics, recentQuizzes } = dashboard;
  const isCollege = user.learnerType === 'college';

  const heroRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const pScale = reducedMotion ? 0.35 : 1;
  const ribbonParallax = useTransform(scrollYProgress, [0, 1], [0, 32 * pScale]);
  const copyParallax = useTransform(scrollYProgress, [0, 1], [0, -10 * pScale]);

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // clipboard blocked in some contexts
    }
  };

  return (
    <div className="space-y-11">
      {/* Near-black liquid wave Hero Band with iridescent glass ribbon & scroll parallax */}
      <section
        ref={heroRef}
        className="dark-liquid-hero relative overflow-hidden rounded-[30px] border border-white/10 px-6 pb-8 pt-4 text-white sm:px-10 sm:pb-10 sm:pt-6"
      >
        <div className="liquid-wave liquid-wave-violet" aria-hidden="true" />
        <div className="liquid-wave liquid-wave-rose" aria-hidden="true" />
        <div className="liquid-wave liquid-wave-peach" aria-hidden="true" />
        <div className="dark-hero-grain" aria-hidden="true" />

        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {HERO_SPARKLES.map((s, idx) => (
            <span
              key={idx}
              className="sparkle-dot"
              style={{
                top: s.top,
                left: s.left,
                width: `${s.size}px`,
                height: `${s.size}px`,
                animationDelay: s.delay,
                animationDuration: s.dur,
              }}
            />
          ))}
        </div>

        <motion.div style={{ y: ribbonParallax }} className="relative z-10">
          <HeroRibbonStage
            pointerRef={pointerRef}
            reducedMotion={reducedMotion}
            tabHidden={tabHidden}
            dark
            heightClass="h-[190px] sm:h-[245px] lg:h-[280px]"
          />
        </motion.div>

        <motion.div
          style={{ y: copyParallax }}
          className="relative z-10 mt-2 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between"
        >
          <div className="max-w-2xl">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#ffb088]">
              {isCollege && user.course
                ? `${user.course}${user.branch ? ` · ${user.branch}` : ''}${user.semester ? ` · ${user.semester}` : ''}`
                : 'Personal study studio'}
            </p>
            <h1
              className="font-display text-[clamp(2.1rem,3.8vw,3.3rem)] font-semibold leading-[1.06] text-white"
              style={{ textWrap: 'balance' }}
            >
              Welcome back,{' '}
              <span className="font-script text-[1.24em] font-normal tracking-normal text-[#ffd2be]">
                {user.displayName}
              </span>
            </h1>
            <p className="mt-2.5 text-sm text-white/75 sm:text-base">
              Everything in one structured workspace — from uploaded notes and AI practice quizzes to
              flashcards, mind maps, and revision priorities.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('doubt')}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-[#0e1030] transition-colors hover:bg-[#ffd2be]"
            >
              <span>Doubt Solver</span>
            </button>
            <GlassButton variant="cobalt" size="md" onClick={() => onNavigate('subjects')}>
              <span>My Subjects</span>
              <ArrowRight className="h-4 w-4" />
            </GlassButton>
          </div>
        </motion.div>
      </section>

      {/* College Spaces strip for college students */}
      {isCollege && (
        <ScrollReveal delay={0.03}>
          <section aria-label="College spaces" className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <button
              type="button"
              onClick={() => onNavigate('subjects')}
              className="group flex items-start gap-4 rounded-2xl border border-[#0e1030]/10 bg-white p-5 text-left transition-all hover:border-[#2b3cff]"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2b3cff]/10 text-[#2b3cff]">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <p className="font-display text-base font-semibold text-[#0e1030] group-hover:text-[#2b3cff]">
                  My Subjects
                </p>
                <p className="mt-0.5 text-xs text-[#545773]">
                  Subject syllabus, units, notes, question banks, previous papers &amp; study tools.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('skills')}
              className="group flex items-start gap-4 rounded-2xl border border-[#0e1030]/10 bg-white p-5 text-left transition-all hover:border-[#e8366f]"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e8366f]/10 text-[#e8366f]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <p className="font-display text-base font-semibold text-[#0e1030] group-hover:text-[#e8366f]">
                  Skill Up
                </p>
                <p className="mt-0.5 text-xs text-[#545773]">
                  Practise quizzes, YouTube lectures &amp; official certification paths.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('learnahead')}
              className="group flex items-start gap-4 rounded-2xl border border-[#0e1030]/10 bg-white p-5 text-left transition-all hover:border-[#00a878]"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#00a878]/10 text-[#00a878]">
                <Compass className="h-5 w-5" />
              </div>
              <div>
                <p className="font-display text-base font-semibold text-[#0e1030] group-hover:text-[#00a878]">
                  Learn Ahead
                </p>
                <p className="mt-0.5 text-xs text-[#545773]">
                  Preview any later semester with prerequisites &amp; readiness check.
                </p>
              </div>
            </button>
          </section>
        </ScrollReveal>
      )}

      {/* Architectural metrics row separated by thin dividing lines */}
      <ScrollReveal>
        <section
          aria-label="Study statistics"
          className="grid grid-cols-2 divide-y divide-[#0e1030]/10 border-b border-[#0e1030]/12 pb-10 md:grid-cols-4 md:divide-x md:divide-y-0"
        >
          <div className="py-3 pr-6 md:py-0">
            <p className="text-xs font-medium text-[#545773]">Saved materials</p>
            <p className="mt-2 font-display text-4xl font-semibold text-[#0e1030] tabular-nums">
              {stats.materialsCount}
            </p>
            <p className="mt-1 text-xs text-[#545773] tabular-nums">
              {stats.flashcardsMastered}/{stats.flashcardsTotal} cards mastered
            </p>
          </div>
          <div className="py-3 pl-0 md:py-0 md:px-7">
            <p className="text-xs font-medium text-[#545773]">Total points</p>
            <p className="mt-2 font-display text-4xl font-semibold text-[#2b3cff] tabular-nums">
              {stats.points.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-[#545773]">10 pts per first attempt</p>
          </div>
          <div className="py-3 pr-6 md:py-0 md:px-7">
            <p className="text-xs font-medium text-[#545773]">Quiz accuracy</p>
            <p
              className={`mt-2 font-display text-4xl font-semibold tabular-nums ${
                stats.quizzesCompleted > 0 ? 'text-[#00a878]' : 'text-[#0e1030]'
              }`}
            >
              {stats.quizzesCompleted > 0 ? `${stats.averageAccuracy}%` : '—'}
            </p>
            <p className="mt-1 text-xs text-[#545773] tabular-nums">
              {stats.quizzesCompleted} {stats.quizzesCompleted === 1 ? 'quiz' : 'quizzes'} completed
            </p>
          </div>
          <div className="py-3 pl-0 md:py-0 md:pl-7">
            <p className="text-xs font-medium text-[#545773]">Leaderboard rank</p>
            <p className="mt-2 font-display text-4xl font-semibold text-[#0e1030] tabular-nums">
              {stats.rank ? `#${stats.rank}` : '—'}
            </p>
            <p className="mt-1 text-xs text-[#545773]">
              {stats.rank ? 'Among ranked' : 'Take a quiz to rank'}
            </p>
          </div>
        </section>
      </ScrollReveal>

      {/* Bold studio workspace grid — Cobalt primary + solid Emerald & Raspberry cards, ~10px out-of-sync float */}
      <ScrollReveal delay={0.05}>
        <section aria-label="Workspace sections" className="grid grid-cols-1 gap-6 md:grid-cols-12">
          {/* My Subjects — Solid Vivid Cobalt lead block */}
          <TiltCard
            plain
            maxTilt={3}
            floatDuration={5.2}
            floatDelay={0}
            glowColor="rgba(201, 191, 255, 0.34)"
            onClick={() => onNavigate('subjects')}
            className="rounded-2xl bg-[#2b3cff] p-8 text-white shadow-[0_18px_40px_-24px_rgba(43,60,255,0.65)] transition-colors hover:bg-[#2333f0] md:col-span-7"
          >
            <div className="flex h-full min-h-[196px] flex-col justify-between gap-6">
              <div className="flex items-start justify-between gap-4">
                <span className="font-display text-xs font-medium text-white/75 tabular-nums">
                  01
                </span>
                <ArrowUpRight className="h-5 w-5 text-white/90" />
              </div>
              <div>
                <h2 className="font-display text-3xl font-semibold leading-tight text-white">
                  My Subjects
                </h2>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-white/85">
                  Upload a subject syllabus to build units automatically, add Notes and Question
                  banks, match previous papers, and launch quizzes, flashcards, and mind maps.
                </p>
              </div>
            </div>
          </TiltCard>

          {/* Doubt solver — Solid Near-black Navy block */}
          <TiltCard
            plain
            maxTilt={3}
            floatDuration={6.0}
            floatDelay={-1.9}
            floatAlt
            glowColor="rgba(0, 168, 120, 0.24)"
            onClick={() => onNavigate('doubt')}
            className="rounded-2xl bg-[#0e1030] p-8 text-white shadow-[0_18px_40px_-24px_rgba(14,16,48,0.55)] transition-colors hover:bg-[#161a4a] md:col-span-5"
          >
            <div className="flex h-full min-h-[196px] flex-col justify-between gap-6">
              <div className="flex items-start justify-between gap-4">
                <span className="font-display text-xs font-medium text-white/65 tabular-nums">
                  02
                </span>
                <ArrowUpRight className="h-5 w-5 text-[#00a878]" />
              </div>
              <div>
                <h2 className="font-display text-3xl font-semibold leading-tight text-white">
                  Doubt solver
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-white/78">
                  Step-by-step explanations grounded strictly in your uploaded notes.
                </p>
              </div>
            </div>
          </TiltCard>

          {/* Self Development — Solid Raspberry (#e8366f) card */}
          <TiltCard
            plain
            maxTilt={3}
            floatDuration={6.6}
            floatDelay={-3.4}
            glowColor="rgba(255, 255, 255, 0.3)"
            onClick={() => onNavigate('skills')}
            className="rounded-2xl bg-[#e8366f] p-7 text-white shadow-[0_18px_40px_-24px_rgba(232,54,111,0.65)] transition-colors hover:bg-[#d62c63] md:col-span-4"
          >
            <div className="flex h-full min-h-[172px] flex-col justify-between gap-6">
              <div className="flex items-start justify-between gap-4">
                <span className="font-display text-xs font-medium text-white/80 tabular-nums">
                  03
                </span>
                <ArrowUpRight className="h-5 w-5 text-white" />
              </div>
              <div>
                <h2 className="font-display text-2xl font-semibold text-white">Skill Up</h2>
                <p className="mt-1.5 text-sm text-white/88">
                  Skill level tests, top YouTube lectures, and official certifications.
                </p>
              </div>
            </div>
          </TiltCard>

          {/* My progress — Solid Emerald (#00a878) card */}
          <TiltCard
            plain
            maxTilt={3}
            floatDuration={5.5}
            floatDelay={-0.9}
            floatAlt
            glowColor="rgba(255, 255, 255, 0.28)"
            onClick={() => onNavigate('progress')}
            className="rounded-2xl bg-[#00a878] p-7 text-white shadow-[0_18px_40px_-24px_rgba(0,168,120,0.65)] transition-colors hover:bg-[#00946a] md:col-span-4"
          >
            <div className="flex h-full min-h-[172px] flex-col justify-between gap-6">
              <div className="flex items-start justify-between gap-4">
                <span className="font-display text-xs font-medium text-white/80 tabular-nums">
                  04
                </span>
                <ArrowUpRight className="h-5 w-5 text-white" />
              </div>
              <div>
                <h2 className="font-display text-2xl font-semibold text-white">My progress</h2>
                <p className="mt-1.5 text-sm text-white/88">
                  Accuracy by topic, unit results, and prioritized revision steps.
                </p>
              </div>
            </div>
          </TiltCard>

          {/* Leaderboard — Soft Lilac (#c9bfff) card */}
          <TiltCard
            plain
            maxTilt={3}
            floatDuration={7.1}
            floatDelay={-4.6}
            glowColor="rgba(255, 255, 255, 0.48)"
            onClick={() => onNavigate('leaderboard')}
            className="rounded-2xl bg-[#c9bfff] p-7 text-[#0e1030] shadow-[0_18px_40px_-24px_rgba(43,60,255,0.3)] transition-colors hover:bg-[#bfb3ff] md:col-span-4"
          >
            <div className="flex h-full min-h-[172px] flex-col justify-between gap-6">
              <div className="flex items-start justify-between gap-4">
                <span className="font-display text-xs font-medium text-[#0e1030]/70 tabular-nums">
                  05
                </span>
                <ArrowUpRight className="h-5 w-5 text-[#2b3cff]" />
              </div>
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#0e1030]">Leaderboard</h2>
                <p className="mt-1.5 text-sm text-[#0e1030]/78">
                  Quiz challenge codes and branch rankings with nicknames only.
                </p>
              </div>
            </div>
          </TiltCard>
        </section>
      </ScrollReveal>

      {/* Materials & Progress columns separated by clean hairlines */}
      <ScrollReveal delay={0.08} className="grid grid-cols-1 gap-10 border-t border-[#0e1030]/12 pt-10 xl:grid-cols-12">
        <section className="xl:col-span-7">
          <div className="mb-6 flex items-baseline justify-between gap-4 border-b border-[#0e1030]/10 pb-4">
            <h2 className="font-display text-2xl font-semibold text-[#0e1030]">Your materials</h2>
            <button
              type="button"
              onClick={() => onNavigate('subjects')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2b3cff] hover:underline underline-offset-4 whitespace-nowrap"
            >
              <span>Open My Subjects</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentMaterials.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="h-5 w-5" />}
              title="No materials yet"
              description="Open My Subjects to add a subject, upload its syllabus, and add Notes and Question bank files to each unit."
              action={
                <GlassButton variant="cobalt" size="md" onClick={() => onNavigate('subjects')}>
                  Open My Subjects
                </GlassButton>
              }
            />
          ) : (
            <div className="divide-y divide-[#0e1030]/10">
              {recentMaterials.map((mat) => (
                <div key={mat.id} className="py-5 first:pt-1 last:pb-0">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1 text-left">
                      <h3 className="truncate font-display text-base font-semibold text-[#0e1030]">
                        {mat.title}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#545773] tabular-nums">
                        <span className="uppercase">{mat.sourceType}</span>
                        <span aria-hidden="true">·</span>
                        <span>{mat.wordCount.toLocaleString()} words</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRelativeDate(mat.createdAt)}</span>
                      </div>
                    </div>

                    <GlassButton
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigate('subjects')}
                    >
                      Open in Unsorted
                    </GlassButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="xl:col-span-5">
          <div className="mb-6 flex items-baseline justify-between gap-4 border-b border-[#0e1030]/10 pb-4">
            <h2 className="font-display text-2xl font-semibold text-[#0e1030]">My progress</h2>
            <button
              type="button"
              onClick={() => onNavigate('progress')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2b3cff] hover:underline underline-offset-4 whitespace-nowrap"
            >
              <span>View all</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {weakTopics.length === 0 ? (
            <div className="glass-panel rounded-2xl p-7">
              <p className="font-display text-base font-semibold text-[#0e1030]">
                No topic results yet
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-[#545773]">
                Complete a quiz inside any unit in My Subjects to measure topic accuracy and build your revision plan.
              </p>
              <GlassButton
                variant="cobalt"
                size="sm"
                className="mt-5"
                onClick={() => onNavigate('subjects')}
              >
                Open My Subjects
              </GlassButton>
            </div>
          ) : (
            <div className="space-y-5">
              {weakTopics.map((item, idx) => {
                const tone = accuracyTone(item.accuracy);
                return (
                  <div key={item.topic} className="space-y-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-sm font-semibold text-[#0e1030]">
                        {item.topic}
                      </span>
                      <div className="flex shrink-0 items-center gap-2 text-xs font-medium tabular-nums">
                        <span className={tone.text}>{tone.label}</span>
                        <span aria-hidden="true" className="text-[#0e1030]/25">
                          ·
                        </span>
                        <span className="text-[#0e1030]">{item.accuracy}%</span>
                      </div>
                    </div>
                    <div className="h-[5px] w-full overflow-hidden rounded-full bg-[#0e1030]/10">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(4, item.accuracy)}%` }}
                        transition={{
                          duration: reducedMotion ? 1.1 : 0.85,
                          delay: idx * 0.08,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className={`liquid-bar-fill h-full rounded-full ${tone.bar}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </ScrollReveal>

      {/* Recent quiz codes table */}
      {recentQuizzes.length > 0 && (
        <ScrollReveal delay={0.1} className="border-t border-[#0e1030]/12 pt-10">
          <div className="mb-6 flex items-baseline justify-between gap-4">
            <h2 className="font-display text-2xl font-semibold text-[#0e1030]">
              Recent quiz codes
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('leaderboard')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2b3cff] hover:underline underline-offset-4 whitespace-nowrap"
            >
              <span>Leaderboard</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#0e1030]/14 text-xs font-medium text-[#545773]">
                  <th className="pb-3 font-medium">Quiz</th>
                  <th className="pb-3 font-medium">Difficulty</th>
                  <th className="pb-3 font-medium">Code</th>
                  <th className="pb-3 text-right font-medium">Best score</th>
                  <th className="pb-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0e1030]/10">
                {recentQuizzes.map((quiz) => (
                  <tr key={quiz.id} className="hover:bg-[#0e1030]/[0.025]">
                    <td className="py-4 pr-4">
                      <p className="font-semibold text-[#0e1030]">{quiz.title}</p>
                      <p className="text-xs text-[#545773]">{quiz.materialTitle}</p>
                    </td>
                    <td className="py-4 pr-4 capitalize text-[#545773]">
                      {quiz.difficulty} · {quiz.questionCount} Qs
                    </td>
                    <td className="py-4 pr-4">
                      <button
                        type="button"
                        onClick={() => void copyCode(quiz.code)}
                        className="inline-flex items-center gap-1.5 font-mono text-sm font-medium tracking-wider text-[#2b3cff] hover:text-[#0e1030]"
                      >
                        <span>{quiz.code}</span>
                        {copiedCode === quiz.code ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 opacity-60" />
                        )}
                      </button>
                    </td>
                    <td className="py-4 pr-4 text-right font-medium text-[#0e1030] tabular-nums">
                      {quiz.myFirstScore !== null
                        ? `${quiz.myFirstScore}/${quiz.questionCount}`
                        : 'Not attempted'}
                    </td>
                    <td className="py-4 text-right">
                      <GlassButton
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenQuizCode(quiz.code)}
                      >
                        {quiz.attemptedByMe ? 'Retake' : 'Open'}
                      </GlassButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ScrollReveal>
      )}
    </div>
  );
}
