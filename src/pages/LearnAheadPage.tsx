import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Loader2,
  Unlock,
  XCircle,
} from 'lucide-react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { api } from '../lib/api';
import { getLaterSemesters } from '../shared/catalog';
import { playOptionClick, playQuizFinish } from '../lib/sound';
import type { GradedQuestionResult, LearnAheadPlan, UserProfile } from '../shared/types';

interface LearnAheadPageProps {
  user: UserProfile;
}

export const LearnAheadPage: React.FC<LearnAheadPageProps> = ({ user }) => {
  const options = useMemo(
    () => getLaterSemesters(user.course, user.semester),
    [user.course, user.semester]
  );

  const [selectedSem, setSelectedSem] = useState(options[0] || 'Year 2 / Semester 3');
  const [loading, setLoading] = useState(false);
  const [plan, setPlan] = useState<(LearnAheadPlan & { readinessQuizCode: string }) | null>(null);
  const [answers, setAnswers] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [readinessResult, setReadinessResult] = useState<{
    score: number;
    total: number;
    label: string;
    results: GradedQuestionResult[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleLoadSemester = async (sem: string) => {
    setSelectedSem(sem);
    setLoading(true);
    setError(null);
    setReadinessResult(null);
    try {
      const res = await api.getLearnAheadPlan(sem);
      setPlan(res.plan);
      setAnswers(new Array(res.plan.readinessQuiz.length).fill(-1));
      playOptionClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load semester preview.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitReadiness = async () => {
    if (!plan || answers.some((a) => a === -1)) {
      setError('Please answer all readiness questions first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.submitReadinessQuiz(plan.readinessQuizCode, plan.targetSemester, answers);
      setReadinessResult(res.readiness);
      playQuizFinish();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to grade readiness check.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-6xl mx-auto flex flex-col gap-6">
      <DarkLiquidHero
        compact
        eyebrow="Never blocked · Preview ahead"
        titleSans="Learn"
        titleScript="Ahead"
        subtitle="Open any later semester to see what to learn first, explore upcoming topics, and try an optional readiness quiz."
      />

      {user.isMedical && (
        <div className="rounded-2xl border border-[#ff6a2b]/35 bg-[#ff6a2b]/8 px-4 py-3 text-sm text-[#6b2608] flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#ff6a2b]" />
          <span>Medical &amp; Health learners: always <strong>verify with your textbook</strong> when previewing later semesters.</span>
        </div>
      )}

      {/* Semester Selector */}
      <section className="rounded-[24px] border border-[#0e1030]/10 bg-white/90 p-5 sm:p-6 shadow-sm">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display text-lg font-semibold text-[#0e1030]">
            Choose any later semester
          </h2>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00a878]">
            <Unlock className="w-3.5 h-3.5" /> Open access — never locked
          </span>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {options.map((sem) => {
            const active = selectedSem === sem;
            return (
              <button
                key={sem}
                type="button"
                onClick={() => handleLoadSemester(sem)}
                disabled={loading}
                className={`rounded-full px-4 h-10 text-xs font-semibold transition-all cursor-pointer border ${
                  active
                    ? 'bg-[#2b3cff] text-white border-[#2b3cff]'
                    : 'bg-[#f6f7fb] text-[#0e1030] border-[#0e1030]/12 hover:border-[#2b3cff]'
                }`}
              >
                {sem}
              </button>
            );
          })}
        </div>
        {!plan && !loading && (
          <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl bg-[#f6f7fb] px-4 py-4">
            <div className="flex items-center gap-2.5 text-sm text-[#545773]">
              <Compass className="w-4 h-4 text-[#2b3cff]" />
              <span>Pick any semester above to generate its prerequisite map and readiness quiz.</span>
            </div>
            <button
              type="button"
              onClick={() => handleLoadSemester(selectedSem)}
              className="btn-studio btn-studio-primary h-9 px-4 text-xs"
            >
              Open {selectedSem} <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </section>

      {error && (
        <div className="rounded-2xl border border-[#e8366f]/30 bg-[#e8366f]/10 px-4 py-3 text-sm text-[#8a1339]">
          {error}
        </div>
      )}

      {loading && (
        <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#545773]">
          <Loader2 className="w-4 h-4 animate-spin" /> Mapping prerequisites for {selectedSem}...
        </div>
      )}

      {plan && !loading && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Prerequisites & Core Topics */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            <div className="rounded-[24px] border border-[#0e1030]/10 bg-white/92 p-6 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#2b3cff]">
                {plan.targetSemester}
              </p>
              <p className="mt-2 text-sm text-[#0e1030] leading-relaxed">{plan.overview}</p>
              {plan.starterTip && (
                <p className="mt-3 rounded-xl bg-[#00a878]/8 border border-[#00a878]/20 px-3.5 py-2.5 text-xs text-[#00694b]">
                  <strong>Starter tip:</strong> {plan.starterTip}
                </p>
              )}
            </div>

            <div className="rounded-[24px] border border-[#0e1030]/10 bg-white/92 p-6 shadow-sm">
              <h3 className="font-display text-xl font-semibold text-[#0e1030] mb-3">
                What to learn first
              </h3>
              <div className="space-y-3">
                {plan.prerequisites.map((pre, i) => (
                  <div
                    key={i}
                    className="rounded-2xl border border-[#0e1030]/8 bg-[#f6f7fb]/80 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-sm text-[#0e1030]">{pre.topic}</p>
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md ${
                          pre.priority === 'essential'
                            ? 'bg-[#ff6a2b]/14 text-[#b33c09]'
                            : 'bg-[#2b3cff]/10 text-[#2b3cff]'
                        }`}
                      >
                        {pre.priority}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#545773]">{pre.reason}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-[24px] border border-[#0e1030]/10 bg-white/92 p-6 shadow-sm">
              <h3 className="font-display text-lg font-semibold text-[#0e1030] mb-3">
                Topics you will meet
              </h3>
              <div className="flex flex-wrap gap-2">
                {plan.coreTopics.map((topic, i) => (
                  <span
                    key={i}
                    className="rounded-lg bg-[#f6f7fb] border border-[#0e1030]/10 px-3 py-1.5 text-xs font-medium text-[#0e1030]"
                  >
                    {topic}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Readiness Quiz */}
          <div className="lg:col-span-7 rounded-[24px] border border-[#0e1030]/10 bg-white/92 p-6 shadow-sm h-fit">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#0e1030]/10">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#2b3cff]">
                  Optional · AI practice
                </p>
                <h3 className="font-display text-xl font-semibold text-[#0e1030]">
                  Readiness quiz
                </h3>
              </div>
              {plan.readinessResult && !readinessResult && (
                <span className="text-xs font-semibold text-[#007a57] bg-[#00a878]/10 px-2.5 py-1 rounded-md">
                  Last: {plan.readinessResult.score}/{plan.readinessResult.total}
                </span>
              )}
            </div>

            {readinessResult ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-2xl bg-[#2b3cff]/8 border border-[#2b3cff]/20 p-4">
                  <p className="font-display text-xl font-semibold text-[#0e1030]">
                    {readinessResult.score} / {readinessResult.total} — {readinessResult.label}
                  </p>
                  <p className="text-xs text-[#545773] mt-1">
                    You can always keep exploring {plan.targetSemester} regardless of score.
                  </p>
                </div>
                {readinessResult.results.map((r, i) => (
                  <div
                    key={r.id}
                    className={`rounded-2xl border p-4 ${
                      r.isCorrect ? 'border-[#00a878]/30 bg-[#00a878]/5' : 'border-[#e8366f]/30 bg-[#e8366f]/5'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {r.isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 text-[#00a878] shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#e8366f] shrink-0 mt-0.5" />
                      )}
                      <div className="text-sm">
                        <p className="font-semibold text-[#0e1030]">
                          Q{i + 1}. {r.question}
                        </p>
                        <p className="text-xs text-[#545773] mt-1">
                          Answer: <strong>{r.options[r.correctIndex]}</strong> — {r.explanation}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => handleLoadSemester(plan.targetSemester)}
                  className="btn-studio btn-studio-outline h-10 px-5 text-xs"
                >
                  Try a fresh readiness quiz
                </button>
              </div>
            ) : (
              <div className="mt-5 space-y-5">
                {plan.readinessQuiz.map((q, qi) => (
                  <div key={q.id} className="rounded-2xl bg-[#f6f7fb]/70 border border-[#0e1030]/8 p-4">
                    <p className="font-medium text-sm text-[#0e1030] mb-3">
                      {qi + 1}. {q.question}
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {q.options.map((opt, oi) => {
                        const selected = answers[qi] === oi;
                        return (
                          <button
                            key={oi}
                            type="button"
                            onClick={() => {
                              playOptionClick();
                              setAnswers((prev) => {
                                const copy = [...prev];
                                copy[qi] = oi;
                                return copy;
                              });
                            }}
                            className={`text-left rounded-xl border px-3.5 py-2.5 text-sm transition-all cursor-pointer ${
                              selected
                                ? 'bg-[#2b3cff] text-white border-[#2b3cff] font-medium'
                                : 'bg-white border-[#0e1030]/12 text-[#0e1030] hover:border-[#2b3cff]/50'
                            }`}
                          >
                            <span className="font-semibold mr-2">{String.fromCharCode(65 + oi)}.</span>
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={handleSubmitReadiness}
                  disabled={submitting || answers.some((a) => a === -1)}
                  className="btn-studio btn-studio-primary h-11 px-6 text-sm"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>{submitting ? 'Checking readiness...' : 'Check my readiness'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
