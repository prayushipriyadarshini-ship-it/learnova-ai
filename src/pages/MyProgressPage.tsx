import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  Clock,
  Loader2,
  RefreshCw,
  Target,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { GlassButton } from '../components/GlassButton';
import { ScrollReveal } from '../components/ScrollReveal';
import { EmptyState, ErrorNotice, LoadingBlock } from '../components/StateViews';
import { useMotion } from '../context/MotionContext';
import { api } from '../lib/api';
import type {
  ModuleProgressEntry,
  PlacementProgressSummary,
  ProgressPriority,
  ProgressResponse,
} from '../shared/types';

function barTone(accuracy: number): { bar: string; text: string } {
  if (accuracy < 50) {
    return { bar: 'bg-[#e8366f]', text: 'text-[#c9265b]' };
  }
  if (accuracy <= 75) {
    return { bar: 'bg-[#ff6a2b]', text: 'text-[#d94d14]' };
  }
  return { bar: 'bg-[#00a878]', text: 'text-[#00855f]' };
}

function priorityBadgeStyle(priority: ProgressPriority): {
  classes: string;
  label: string;
} {
  if (priority === 'high') {
    return {
      classes: 'text-[#e8366f]',
      label: 'High',
    };
  }
  if (priority === 'medium') {
    return {
      classes: 'text-[#2b3cff]',
      label: 'Medium',
    };
  }
  return {
    classes: 'text-[#545773]',
    label: 'Low',
  };
}

function CorrectWrongDonut({
  correct,
  wrong,
  total,
  reducedMotion,
}: {
  correct: number;
  wrong: number;
  total: number;
  reducedMotion: boolean;
}) {
  const radius = 50;
  const strokeWidth = 12;
  const circumference = 2 * Math.PI * radius;
  const correctRatio = total > 0 ? correct / total : 0;
  const correctLength = circumference * correctRatio;
  const wrongLength = circumference - correctLength;

  return (
    <div className="flex items-center gap-7">
      <div className="relative h-32 w-32 shrink-0">
        <svg
          viewBox="0 0 140 140"
          className="h-full w-full -rotate-90"
          role="img"
          aria-label={`Correct ${correct}, wrong ${wrong} out of ${total} answers`}
        >
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="rgba(14, 16, 48, 0.08)"
            strokeWidth={strokeWidth}
          />
          {total > 0 && wrong > 0 && (
            <motion.circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="#e8366f"
              strokeWidth={strokeWidth}
              strokeDashoffset={-correctLength}
              initial={{ strokeDasharray: `0 ${circumference}` }}
              animate={{ strokeDasharray: `${wrongLength} ${circumference}` }}
              transition={{
                duration: reducedMotion ? 1.2 : 0.9,
                delay: 0.16,
                ease: [0.22, 1, 0.36, 1],
              }}
            />
          )}
          {total > 0 && correct > 0 && (
            <motion.circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="#00a878"
              strokeWidth={strokeWidth}
              strokeDashoffset={0}
              initial={{ strokeDasharray: `0 ${circumference}` }}
              animate={{ strokeDasharray: `${correctLength} ${circumference}` }}
              transition={{
                duration: reducedMotion ? 1.15 : 0.85,
                ease: [0.22, 1, 0.36, 1],
              }}
            />
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-display text-2xl font-semibold text-[#0e1030] tabular-nums">
            {total > 0 ? `${Math.round((correct / total) * 100)}%` : '—'}
          </span>
          <span className="text-[11px] text-[#545773]">accuracy</span>
        </div>
      </div>

      <div className="flex-1 space-y-3 text-sm tabular-nums">
        <div className="flex items-center justify-between gap-4 border-b border-[#0e1030]/10 pb-2.5">
          <span className="flex items-center gap-2 text-[#545773]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#00a878]" />
            Correct
          </span>
          <span className="font-display text-base font-semibold text-[#0e1030]">{correct}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2 text-[#545773]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#e8366f]" />
            Wrong
          </span>
          <span className="font-display text-base font-semibold text-[#0e1030]">{wrong}</span>
        </div>
      </div>
    </div>
  );
}

export function MyProgressPage({
  onGoToSubjects,
}: {
  onGoToSubjects: () => void;
}) {
  const { reducedMotion } = useMotion();
  const [data, setData] = useState<ProgressResponse | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoRefreshedRef = useRef(false);

  // Module-wise study progress state
  const [moduleEntries, setModuleEntries] = useState<ModuleProgressEntry[]>([]);
  const [placementProgress, setPlacementProgress] = useState<PlacementProgressSummary>({
    entries: [],
    bySkillLevel: [],
  });

  const runRefresh = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const updated = await api.refreshProgress();
      setData(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your progress plan.');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getProgress()
      .then((res) => {
        if (cancelled) return;
        setData(res);
        if (res.needsRefresh && res.hasMaterials && !autoRefreshedRef.current) {
          autoRefreshedRef.current = true;
          void runRefresh();
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load your progress.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [runRefresh]);

  useEffect(() => {
    let cancelled = false;
    api
      .getModuleProgress()
      .then((res) => {
        if (!cancelled) setModuleEntries(res.entries || []);
      })
      .catch(() => {
        // non-blocking
      });
    api
      .getPlacementProgress()
      .then((res) => {
        if (!cancelled) {
          setPlacementProgress({
            entries: res.entries || [],
            bySkillLevel: res.bySkillLevel || [],
          });
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleRow = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const hasContent = Boolean(data && (data.topics.length > 0 || data.hasQuizData || data.hasMaterials));

  return (
    <div className="space-y-8">
      <DarkLiquidHero
        compact
        eyebrow="Accuracy & revision"
        titleSans="My"
        titleScript="progress"
        subtitle="Track weak and strong topics, unit study tool results, and prioritized revision steps across every subject in My Subjects."
        rightSlot={
          data && (data.hasMaterials || data.hasQuizData) ? (
            <button
              type="button"
              disabled={refreshing}
              onClick={runRefresh}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-white/22 bg-white/12 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
            >
              {refreshing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Updating...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Refresh priorities</span>
                </>
              )}
            </button>
          ) : undefined
        }
      />

      {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}

      {loading ? (
        <LoadingBlock message="Loading your progress..." />
      ) : !data || !hasContent ? (
        <EmptyState
          icon={<Target className="h-5 w-5" />}
          title="No progress recorded yet"
          description="Upload your study notes or take a quiz to see your weakest and strongest topics, accuracy breakdown, and prioritized revision steps here."
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <GlassButton variant="cobalt" size="md" onClick={onGoToSubjects}>
                Open My Subjects
              </GlassButton>
            </div>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="grid grid-cols-1 divide-y divide-[#0e1030]/10 rounded-2xl border border-[#0e1030]/12 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0 xl:col-span-7">
              <div className="flex flex-col justify-between p-6">
                <span className="text-xs font-medium text-[#545773]">Weakest topic</span>
                <p className="mt-3 font-display text-lg font-semibold leading-snug text-[#e8366f]">
                  {data.summary.weakestTopic ? data.summary.weakestTopic.topic : 'Not tested yet'}
                </p>
              </div>
              <div className="flex flex-col justify-between p-6">
                <span className="text-xs font-medium text-[#545773]">Strongest topic</span>
                <p className="mt-3 font-display text-lg font-semibold leading-snug text-[#00a878]">
                  {data.summary.strongestTopic ? data.summary.strongestTopic.topic : 'Not tested yet'}
                </p>
              </div>
              <div className="flex flex-col justify-between p-6">
                <span className="text-xs font-medium text-[#545773]">Questions attempted</span>
                <p className="mt-3 font-display text-3xl font-semibold text-[#0e1030] tabular-nums">
                  {data.summary.totalAttempted}
                </p>
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-6 xl:col-span-5">
              <p className="mb-3 text-xs font-medium text-[#545773]">Correct vs wrong</p>
              <CorrectWrongDonut
                correct={data.summary.totalCorrect}
                wrong={data.summary.totalWrong}
                total={data.summary.totalAttempted}
                reducedMotion={reducedMotion}
              />
            </div>
          </div>

          <ScrollReveal delay={0.08} className="space-y-4 border-t border-[#0e1030]/12 pt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-2xl font-semibold text-[#0e1030]">
                Topics to revise
              </h2>
              <div className="flex flex-wrap items-center gap-5 text-xs text-[#545773]">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#e8366f]" />
                  Below 50%
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#ff6a2b]" />
                  50–75%
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#00a878]" />
                  Above 75%
                </span>
              </div>
            </div>

            {data.topics.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-10 text-center">
                {refreshing ? (
                  <LoadingBlock message="Analyzing your uploaded materials..." />
                ) : (
                  <>
                    <p className="text-sm text-[#545773]">
                      No topics listed yet. Refresh priorities to extract topics from your uploaded
                      materials or take a quiz.
                    </p>
                    <GlassButton variant="cobalt" size="sm" onClick={runRefresh}>
                      Build topic list
                    </GlassButton>
                  </>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#0e1030]/10 border-t border-[#0e1030]/10">
                {data.topics.map((item) => {
                  const isOpen = expandedId === item.id;
                  const badge = priorityBadgeStyle(item.priority);
                  const tone = item.accuracy !== null ? barTone(item.accuracy) : null;

                  return (
                    <div key={item.id}>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => toggleRow(item.id)}
                        className="group grid w-full grid-cols-1 items-center gap-3 px-2 py-5 text-left transition-colors hover:bg-[#0e1030]/[0.02] md:grid-cols-12 md:gap-4"
                      >
                        <span className="min-w-0 truncate text-sm font-semibold text-[#0e1030] md:col-span-4 md:text-[15px]">
                          {item.topic}
                        </span>

                        <div className="md:col-span-4">
                          {item.accuracy === null || !tone ? (
                            <span className="text-xs text-[#545773]">Not tested yet</span>
                          ) : (
                            <div className="flex items-center gap-3">
                              <div className="h-[6px] flex-1 overflow-hidden rounded-full bg-[#0e1030]/10">
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{
                                    width: `${Math.max(4, Math.min(100, item.accuracy))}%`,
                                  }}
                                  transition={{
                                    duration: reducedMotion ? 1.1 : 0.8,
                                    ease: [0.22, 1, 0.36, 1],
                                  }}
                                  className={`liquid-bar-fill h-full rounded-full ${tone.bar}`}
                                  role="progressbar"
                                  aria-label={`${item.topic} accuracy`}
                                  aria-valuenow={item.accuracy}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                />
                              </div>
                              <span
                                className={`w-10 shrink-0 text-right text-xs font-semibold tabular-nums ${tone.text}`}
                              >
                                {item.accuracy}%
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center md:col-span-2 md:justify-end">
                          <span className={`text-xs font-semibold ${badge.classes}`}>
                            {badge.label} priority
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 md:col-span-2 md:justify-end">
                          <span className="inline-flex items-center gap-1.5 text-xs text-[#545773] tabular-nums whitespace-nowrap">
                            <Clock className="h-3.5 w-3.5" />
                            {item.suggestedTime}
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-[#545773] transition-transform duration-200 ${
                              isOpen ? 'rotate-180 text-[#0e1030]' : 'group-hover:text-[#0e1030]'
                            }`}
                          />
                        </div>
                      </button>

                      <AnimatePresence initial={false}>
                        {isOpen && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{
                              duration: reducedMotion ? 0.5 : 0.32,
                              ease: [0.22, 1, 0.36, 1],
                            }}
                            className="overflow-hidden"
                          >
                            <div className="px-2 pb-6 pt-1">
                              <div className="rounded-xl bg-[#eff1f8] px-6 py-5">
                                <ol className="space-y-2.5">
                                  {item.steps.slice(0, 3).map((step, idx) => (
                                    <li
                                      key={`${item.id}-step-${idx}`}
                                      className="flex items-start gap-3 text-sm leading-relaxed text-[#0e1030]"
                                    >
                                      <span className="font-display text-xs font-semibold text-[#2b3cff] tabular-nums">
                                        0{idx + 1}
                                      </span>
                                      <span>{step}</span>
                                    </li>
                                  ))}
                                </ol>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollReveal>
        </>
      )}

      {/* Unit Study Tools Progress Section (Subject → Unit → Subtopic) */}
      <ScrollReveal delay={0.1} className="space-y-4 border-t border-[#0e1030]/12 pt-8">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#00a878]">
            Unit Study Tools
          </p>
          <h2 className="mt-1 font-display text-2xl font-semibold text-[#0e1030]">
            Results by subject, unit &amp; subtopic
          </h2>
          <p className="mt-1 text-sm text-[#545773]">
            Every Quiz, Flashcard deck, and Mind map generated from a specific unit is saved here.
          </p>
        </div>

        {moduleEntries.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[#0e1030]/16 px-5 py-6 text-sm text-[#545773]">
            No unit study tool results yet. Open any unit inside My Subjects to generate a Quiz, Flashcards, or Mind map.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[#0e1030]/10 bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#0e1030]/10 text-xs font-medium text-[#545773]">
                  <th className="px-5 py-3 font-medium">Subject</th>
                  <th className="px-5 py-3 font-medium">Unit</th>
                  <th className="px-5 py-3 font-medium">Subtopic</th>
                  <th className="px-5 py-3 font-medium">Tool</th>
                  <th className="px-5 py-3 text-right font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0e1030]/8">
                {moduleEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#f6f7fb]/60">
                    <td className="px-5 py-3.5 font-semibold text-[#0e1030]">{entry.subjectName}</td>
                    <td className="px-5 py-3.5 text-[#0e1030]">{entry.moduleName}</td>
                    <td className="px-5 py-3.5 text-[#545773]">{entry.subtopic}</td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md ${
                          entry.toolType === 'quiz'
                            ? 'bg-[#2b3cff]/10 text-[#2b3cff]'
                            : entry.toolType === 'flashcards'
                            ? 'bg-[#e8366f]/10 text-[#c9265b]'
                            : 'bg-[#00a878]/12 text-[#007a57]'
                        }`}
                      >
                        {entry.toolType}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums text-[#0e1030] font-medium">
                      {entry.toolType === 'quiz' && entry.score !== null && entry.total !== null
                        ? `${entry.score}/${entry.total} (${entry.accuracy ?? 0}%)`
                        : entry.toolType === 'flashcards' && entry.total !== null
                        ? `${entry.masteryCount ?? 0}/${entry.total} mastered`
                        : 'Saved'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ScrollReveal>
      {/* Placement Practice Scores (Skill Up — by skill and level) */}
      <ScrollReveal delay={0.12} className="space-y-4 border-t border-[#0e1030]/12 pt-8">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#2b3cff]">
            Skill Up · AI-generated placement-style questions
          </p>
          <h2 className="mt-1 font-display text-2xl font-semibold text-[#0e1030]">
            Placement Practice scores
          </h2>
          <p className="mt-1 text-sm text-[#545773]">
            Best scores and attempts saved by skill and level (Easy, Medium, and Hard).
          </p>
        </div>

        {placementProgress.bySkillLevel.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[#0e1030]/16 px-5 py-6 text-sm text-[#545773]">
            No Placement Practice results yet. Open Skill Up and start an Easy, Medium, or Hard quiz to save scores here.
          </p>
        ) : (
          <div className="space-y-5">
            <div className="overflow-x-auto rounded-2xl border border-[#0e1030]/10 bg-white">
              <table className="w-full min-w-[600px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#0e1030]/10 text-xs font-medium text-[#545773]">
                    <th className="px-5 py-3 font-medium">Skill</th>
                    <th className="px-5 py-3 font-medium">Level</th>
                    <th className="px-5 py-3 text-right font-medium">Attempts</th>
                    <th className="px-5 py-3 text-right font-medium">Best score</th>
                    <th className="px-5 py-3 text-right font-medium">Best accuracy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0e1030]/8">
                  {placementProgress.bySkillLevel.map((row) => {
                    const tone = barTone(row.bestAccuracy);
                    const levelStyle =
                      row.level === 'easy'
                        ? 'bg-[#00a878]/12 text-[#007a57]'
                        : row.level === 'medium'
                        ? 'bg-[#2b3cff]/12 text-[#2b3cff]'
                        : 'bg-[#e8366f]/12 text-[#c9265b]';
                    return (
                      <tr key={`${row.skillId}-${row.level}`} className="hover:bg-[#f6f7fb]/60">
                        <td className="px-5 py-3.5 font-semibold text-[#0e1030]">{row.skillTitle}</td>
                        <td className="px-5 py-3.5">
                          <span className={`text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md ${levelStyle}`}>
                            {row.level}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right tabular-nums text-[#545773]">{row.attempts}</td>
                        <td className="px-5 py-3.5 text-right tabular-nums font-medium text-[#0e1030]">
                          {row.bestScore}/{row.total}
                        </td>
                        <td className={`px-5 py-3.5 text-right tabular-nums font-semibold ${tone.text}`}>
                          {row.bestAccuracy}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ScrollReveal>
    </div>
  );
}
