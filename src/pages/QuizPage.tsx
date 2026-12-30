import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Copy, Loader2, XCircle } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { GlassButton } from '../components/GlassButton';
import { EmptyState, ErrorNotice, MaterialSelector } from '../components/StateViews';
import { useMotion } from '../context/MotionContext';
import { api } from '../lib/api';
import {
  playCorrect,
  playNextQuestion,
  playOptionClick,
  playQuizFinish,
  playWrong,
} from '../lib/sound';
import type {
  GradedQuestionResult,
  MaterialSummary,
  PracticeMode,
  QuizDifficulty,
  QuizForTaking,
  QuizSubmissionResult,
  QuizSummary,
} from '../shared/types';

const PRACTICE_MODES: Array<{ value: PracticeMode; label: string; hint: string }> = [
  { value: 'concept', label: 'Concepts', hint: 'Core theory & understanding' },
  { value: 'numerical', label: 'Numericals', hint: 'Calculations & formulas' },
  { value: 'coding', label: 'Coding', hint: 'Logic, syntax & output' },
  { value: 'case', label: 'Case questions', hint: 'Applied real-world scenarios' },
];

export function QuizPage({
  materials,
  initialMaterialId,
  autoStartMaterialId,
  onClearAutoStart,
  initialChallengeCode,
  onClearInitialCode,
  initialPracticeMode,
  onClearInitialPracticeMode,
  isMedical = false,
  onGoToUpload,
  onQuizCompleted,
}: {
  materials: MaterialSummary[];
  initialMaterialId: string;
  autoStartMaterialId: string | null;
  onClearAutoStart: () => void;
  initialChallengeCode: string | null;
  onClearInitialCode: () => void;
  initialPracticeMode?: PracticeMode | null;
  onClearInitialPracticeMode?: () => void;
  isMedical?: boolean;
  onGoToUpload: () => void;
  onQuizCompleted: () => Promise<void>;
}) {
  const { reducedMotion } = useMotion();
  const [selectedMaterialId, setSelectedMaterialId] = useState(
    initialMaterialId || materials[0]?.id || ''
  );
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('medium');
  const [practiceMode, setPracticeMode] = useState<PracticeMode>(initialPracticeMode || 'concept');
  const [questionCount, setQuestionCount] = useState(5);
  const [joinCode, setJoinCode] = useState('');

  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [activeQuiz, setActiveQuiz] = useState<QuizForTaking | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isFirstAttempt, setIsFirstAttempt] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [maxStreak, setMaxStreak] = useState(0);
  const [currentResult, setCurrentResult] = useState<GradedQuestionResult | null>(null);
  const [checkingAnswer, setCheckingAnswer] = useState(false);
  const [finalSummary, setFinalSummary] = useState<QuizSubmissionResult | null>(null);
  const [showResultsScreen, setShowResultsScreen] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [loadingCode, setLoadingCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const autoStartedRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialMaterialId) {
      setSelectedMaterialId(initialMaterialId);
    } else if (!selectedMaterialId && materials[0]?.id) {
      setSelectedMaterialId(materials[0].id);
    }
  }, [initialMaterialId, materials, selectedMaterialId]);

  useEffect(() => {
    if (initialPracticeMode) {
      setPracticeMode(initialPracticeMode);
      onClearInitialPracticeMode?.();
    }
  }, [initialPracticeMode, onClearInitialPracticeMode]);

  const loadQuizzes = async () => {
    try {
      const res = await api.listQuizzes();
      setQuizzes(res.quizzes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your saved quizzes.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void loadQuizzes();
  }, []);

  const beginQuizSession = async (quiz: QuizForTaking) => {
    const start = await api.startQuizSession(quiz.code);
    setActiveQuiz(quiz);
    setSessionId(start.sessionId);
    setIsFirstAttempt(start.isFirstAttempt);
    setCurrentIndex(0);
    setScore(0);
    setStreak(0);
    setMaxStreak(0);
    setCurrentResult(null);
    setFinalSummary(null);
    setShowResultsScreen(false);
  };

  const generateForMaterial = async (
    materialId: string,
    diff: QuizDifficulty,
    count: number,
    mode: PracticeMode = practiceMode
  ) => {
    if (!materialId) {
      setError('Please upload or select a study material first.');
      return;
    }
    setError(null);
    setGenerating(true);
    try {
      const res = await api.generateQuiz(materialId, diff, count, mode);
      playOptionClick();
      await beginQuizSession(res.quiz);
      await loadQuizzes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate quiz.');
    } finally {
      setGenerating(false);
    }
  };

  useEffect(() => {
    if (autoStartMaterialId && autoStartedRef.current !== autoStartMaterialId) {
      autoStartedRef.current = autoStartMaterialId;
      setSelectedMaterialId(autoStartMaterialId);
      onClearAutoStart();
      void generateForMaterial(autoStartMaterialId, difficulty, questionCount);
    }
  }, [autoStartMaterialId]);

  const openByCode = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      setError('Enter a challenge code to join a quiz.');
      return;
    }
    setError(null);
    setLoadingCode(true);
    try {
      const res = await api.getQuizByCode(code);
      await beginQuizSession(res.quiz);
      setJoinCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not find that quiz code.');
    } finally {
      setLoadingCode(false);
    }
  };

  useEffect(() => {
    if (initialChallengeCode) {
      void openByCode(initialChallengeCode);
      onClearInitialCode();
    }
  }, [initialChallengeCode]);

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    await generateForMaterial(selectedMaterialId, difficulty, questionCount, practiceMode);
  };

  const handlePickOption = async (selectedIndex: number) => {
    if (!activeQuiz || !sessionId || currentResult || checkingAnswer) return;
    setError(null);
    setCheckingAnswer(true);
    playOptionClick();
    try {
      const checked = await api.checkQuizAnswer(
        activeQuiz.code,
        sessionId,
        currentIndex,
        selectedIndex
      );
      setCurrentResult(checked.questionResult);
      setScore(checked.score);
      setStreak(checked.streak);
      setMaxStreak(checked.maxStreak);

      if (checked.questionResult.isCorrect) {
        playCorrect();
      } else {
        playWrong();
      }

      if (checked.completed && checked.finalSummary) {
        setFinalSummary(checked.finalSummary);
        await loadQuizzes();
        await onQuizCompleted();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check your answer. Please try again.');
    } finally {
      setCheckingAnswer(false);
    }
  };

  const handleNext = () => {
    if (!activeQuiz || !currentResult) return;
    if (currentIndex + 1 >= activeQuiz.questions.length) {
      playQuizFinish();
      setShowResultsScreen(true);
      return;
    }
    playNextQuestion();
    setCurrentResult(null);
    setCurrentIndex((prev) => prev + 1);
  };

  const exitQuiz = () => {
    setActiveQuiz(null);
    setSessionId(null);
    setCurrentResult(null);
    setFinalSummary(null);
    setShowResultsScreen(false);
    setError(null);
    autoStartedRef.current = null;
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      setError('Could not copy code to clipboard. Please copy it manually.');
    }
  };

  // --- Final results screen ---
  if (activeQuiz && showResultsScreen && finalSummary) {
    return (
      <div className="space-y-10">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#0e1030]/12 pb-6">
          <button
            type="button"
            onClick={exitQuiz}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#545773] hover:text-[#0e1030]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to quizzes</span>
          </button>

          <button
            type="button"
            onClick={() => void copyCode(finalSummary.quizCode)}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#545773] hover:text-[#0e1030]"
          >
            <span>Challenge code</span>
            <span className="font-mono text-sm font-semibold tracking-wider text-[#2b3cff]">
              {finalSummary.quizCode}
            </span>
            {copiedCode === finalSummary.quizCode ? (
              <Check className="h-3.5 w-3.5 text-[#2b3cff]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <section className="rounded-2xl bg-[#2b3cff] p-8 text-white sm:p-10">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#ffd2be] mb-2">
                {activeQuiz.isWeekly ? 'Weekly branch challenge · AI practice' : 'AI practice quiz · Not previous-year questions'}
              </p>
              <h1 className="font-display text-3xl font-semibold text-white sm:text-4xl">
                {finalSummary.quizTitle}
              </h1>
              <p className="mt-2 text-sm text-white/80">
                {finalSummary.isFirstAttempt
                  ? `First attempt complete. Earned ${finalSummary.pointsAwarded} points (${finalSummary.score} correct × 10 pts).`
                  : 'Practice retake complete. Points count on the first attempt only.'}
              </p>
              {(isMedical || activeQuiz.isMedical) && (
                <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#ffd2be]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Medical &amp; Health study aid: always verify with your textbook.</span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 sm:gap-8">
              <div>
                <p className="text-xs text-white/70">Score</p>
                <p className="mt-1 font-display text-3xl font-semibold text-white tabular-nums">
                  {finalSummary.score}/{finalSummary.total}
                </p>
              </div>
              <div>
                <p className="text-xs text-white/70">Accuracy</p>
                <p className="mt-1 font-display text-3xl font-semibold text-white tabular-nums">
                  {finalSummary.accuracy}%
                </p>
              </div>
              <div>
                <p className="text-xs text-white/70">Best streak</p>
                <p className="mt-1 font-display text-3xl font-semibold text-[#c9bfff] tabular-nums">
                  {finalSummary.maxStreak ?? maxStreak}
                </p>
              </div>
              <div>
                <p className="text-xs text-white/70">Points</p>
                <p className="mt-1 font-display text-3xl font-semibold text-white tabular-nums">
                  +{finalSummary.pointsAwarded}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <GlassButton
              variant="lilac"
              size="md"
              onClick={() => void beginQuizSession(activeQuiz)}
            >
              Retake quiz
            </GlassButton>
            <GlassButton
              variant="dark"
              size="md"
              onClick={exitQuiz}
            >
              Create another quiz
            </GlassButton>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="font-display text-2xl font-semibold text-[#0e1030]">Question review</h2>
          <div className="divide-y divide-[#0e1030]/10 border-t border-[#0e1030]/10">
            {finalSummary.results.map((q, idx) => (
              <article key={q.id} className="py-7">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <p className="text-xs text-[#545773] tabular-nums">
                      Question {idx + 1} · {q.topic}
                    </p>
                    <h3 className="font-display text-lg font-semibold leading-snug text-[#0e1030]">
                      {q.question}
                    </h3>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold ${
                      q.isCorrect ? 'text-[#2b3cff]' : 'text-[#ff6a2b]'
                    }`}
                  >
                    {q.isCorrect ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Correct</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="h-4 w-4" />
                        <span>Wrong</span>
                      </>
                    )}
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {q.options.map((opt, optIdx) => {
                    const isCorrectOpt = optIdx === q.correctIndex;
                    const isUserWrong = optIdx === q.selectedIndex && !q.isCorrect;
                    return (
                      <div
                        key={optIdx}
                        className={`rounded-xl border px-4 py-3 text-sm ${
                          isCorrectOpt
                            ? 'border-[#2b3cff] bg-[#2b3cff]/6 font-medium text-[#0e1030]'
                            : isUserWrong
                            ? 'border-[#ff6a2b] bg-[#ff6a2b]/8 text-[#0e1030]'
                            : 'border-[#0e1030]/10 bg-white text-[#545773]'
                        }`}
                      >
                        <span className="mr-2 font-semibold text-[#0e1030]">
                          {String.fromCharCode(65 + optIdx)}.
                        </span>
                        <span>{opt}</span>
                        {isCorrectOpt && (
                          <span className="ml-2 text-xs font-semibold text-[#2b3cff]">
                            (Correct)
                          </span>
                        )}
                        {isUserWrong && (
                          <span className="ml-2 text-xs font-semibold text-[#ff6a2b]">
                            (Your choice)
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                <p className="mt-4 text-sm leading-relaxed text-[#545773]">
                  <span className="font-semibold text-[#0e1030]">Explanation: </span>
                  {q.explanation}
                </p>
              </article>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // --- Active One-Question-at-a-Time view ---
  if (activeQuiz && sessionId) {
    const question = activeQuiz.questions[currentIndex];
    const total = activeQuiz.questions.length;
    const isLast = currentIndex + 1 === total;
    const progressPct = ((currentIndex + (currentResult ? 1 : 0)) / total) * 100;

    return (
      <div className="mx-auto max-w-4xl space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#0e1030]/12 pb-5">
          <button
            type="button"
            onClick={exitQuiz}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#545773] hover:text-[#0e1030]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Exit quiz</span>
          </button>

          <button
            type="button"
            onClick={() => void copyCode(activeQuiz.code)}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#545773] hover:text-[#0e1030]"
          >
            <span>Share code</span>
            <span className="font-mono text-sm font-semibold tracking-wider text-[#2b3cff]">
              {activeQuiz.code}
            </span>
            {copiedCode === activeQuiz.code ? (
              <Check className="h-3.5 w-3.5 text-[#2b3cff]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Clean progress & live score bar */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div>
              <p className="font-display text-lg font-semibold text-[#0e1030] tabular-nums">
                Question {currentIndex + 1} of {total}
              </p>
              <p className="mt-0.5 text-xs text-[#545773]">
                {activeQuiz.title} ·{' '}
                {activeQuiz.isWeekly ? 'Weekly challenge' : 'AI practice'} ·{' '}
                {activeQuiz.practiceMode ? `${activeQuiz.practiceMode} · ` : ''}
                {isFirstAttempt ? '10 pts per right answer' : 'Practice retake (no points)'}
              </p>
            </div>

            <div className="flex items-center gap-8 text-sm tabular-nums">
              <div>
                <span className="text-xs text-[#545773]">Score </span>
                <span className="font-display text-lg font-semibold text-[#0e1030]">
                  {score}/{currentIndex + (currentResult ? 1 : 0)}
                </span>
              </div>
              <div>
                <span className="text-xs text-[#545773]">Streak </span>
                <span className="font-display text-lg font-semibold text-[#ff6a2b]">{streak}</span>
              </div>
            </div>
          </div>

          <div
            role="progressbar"
            aria-valuenow={currentIndex + (currentResult ? 1 : 0)}
            aria-valuemin={0}
            aria-valuemax={total}
            className="h-[4px] w-full overflow-hidden rounded-full bg-[#0e1030]/10"
          >
            <div
              className="liquid-bar-fill h-full rounded-full bg-[#2b3cff]"
              style={{ width: `${Math.max(4, progressPct)}%` }}
            />
          </div>
        </section>

        {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}

        {/* Clean focused steady question surface */}
        <AnimatePresence mode="wait">
          <motion.article
            key={`${sessionId}-${currentIndex}`}
            initial={{ opacity: 0, x: reducedMotion ? 10 : 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: reducedMotion ? -8 : -20 }}
            transition={{
              duration: reducedMotion ? 0.65 : 0.45,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="glass-panel rounded-2xl p-8 sm:p-10"
          >
            <p className="text-xs font-medium text-[#2b3cff]">{question.topic}</p>
            <h2 className="mt-3 font-display text-2xl font-semibold leading-snug text-[#0e1030] sm:text-[1.75rem]">
              {question.question}
            </h2>

            <div
              className="mt-8 grid grid-cols-1 gap-3.5 sm:grid-cols-2"
              role="radiogroup"
              aria-label={`Question ${currentIndex + 1}`}
            >
              {question.options.map((opt, optIdx) => {
                const locked = Boolean(currentResult);
                const isSelected = currentResult?.selectedIndex === optIdx;
                const isCorrectOpt = currentResult?.correctIndex === optIdx;
                const isWrongSelected = isSelected && currentResult && !currentResult.isCorrect;

                let cls =
                  'border-[#0e1030]/14 bg-[#f6f7fb] text-[#0e1030] hover:border-[#2b3cff] hover:bg-[#2b3cff]/[0.04]';
                if (locked) {
                  if (isCorrectOpt) {
                    cls = 'border-[#00a878] bg-[#00a878] text-white';
                  } else if (isWrongSelected) {
                    cls = 'border-[#e8366f] bg-[#e8366f] text-white';
                  } else {
                    cls = 'border-[#0e1030]/8 bg-[#f6f7fb] text-[#545773]/60';
                  }
                }

                return (
                  <button
                    key={optIdx}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={locked || checkingAnswer}
                    onClick={() => void handlePickOption(optIdx)}
                    className={`flex min-h-[72px] w-full items-center gap-3.5 rounded-xl border px-5 py-4 text-left text-sm font-medium leading-snug transition-colors duration-200 sm:text-[15px] disabled:cursor-default ${cls}`}
                  >
                    <span className="shrink-0 font-display text-xs font-semibold opacity-75">
                      {String.fromCharCode(65 + optIdx)}.
                    </span>
                    <span className="flex-1">{opt}</span>
                    {locked && isCorrectOpt && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-white" />
                    )}
                    {locked && isWrongSelected && (
                      <XCircle className="h-4 w-4 shrink-0 text-white" />
                    )}
                  </button>
                );
              })}
            </div>

            {checkingAnswer && (
              <div className="mt-6 flex items-center gap-2 text-sm text-[#545773]">
                <Loader2 className="h-4 w-4 animate-spin text-[#2b3cff]" />
                <span>Checking answer...</span>
              </div>
            )}

            {currentResult && (
              <div
                className={`mt-6 border-t pt-5 ${
                  currentResult.isCorrect ? 'border-[#00a878]/30' : 'border-[#e8366f]/35'
                }`}
              >
                <p
                  className={`font-display text-base font-semibold ${
                    currentResult.isCorrect ? 'text-[#00855f]' : 'text-[#c9265b]'
                  }`}
                >
                  {currentResult.isCorrect
                    ? 'Correct. Answer locked.'
                    : `Incorrect. The right answer is ${String.fromCharCode(
                        65 + currentResult.correctIndex
                      )}.`}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#545773]">
                  {currentResult.explanation}
                </p>
                {(isMedical || activeQuiz.isMedical) && (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#b33c09]">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Always verify with your textbook.</span>
                  </p>
                )}
              </div>
            )}

            <div className="mt-8 flex items-center justify-end">
              <GlassButton
                variant={currentResult ? 'cobalt' : 'outline'}
                size="lg"
                disabled={!currentResult}
                onClick={handleNext}
              >
                <span>{isLast ? 'View results' : 'Next question'}</span>
                <ArrowRight className="h-4 w-4" />
              </GlassButton>
            </div>
          </motion.article>
        </AnimatePresence>
      </div>
    );
  }

  // --- Generating overlay ---
  if (generating && !activeQuiz) {
    return (
      <div className="space-y-8">
        <DarkLiquidHero
          compact
          eyebrow="AI practice · Not previous-year questions"
          titleSans="Quiz"
          titleScript="studio"
          subtitle="Building questions from the selected material..."
        />
        <div className="glass-panel flex flex-col items-center justify-center gap-3 rounded-2xl px-6 py-20 text-center">
          <Loader2 className="h-7 w-7 animate-spin text-[#2b3cff]" />
          <p className="font-display text-lg font-semibold text-[#0e1030]">Generating AI practice quiz</p>
          <p className="text-sm text-[#545773]">
            Creating multiple-choice questions and a shareable challenge code.
          </p>
        </div>
      </div>
    );
  }

  // --- Setup & History view ---
  return (
    <div className="space-y-8">
      <DarkLiquidHero
        compact
        eyebrow="AI practice · Server-graded"
        titleSans="Quiz"
        titleScript="studio"
        subtitle="One question at a time with instant server grading, streaks, and explanations. Always labelled AI practice — never previous-year questions."
      />

      {isMedical && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-[#ff6a2b]/35 bg-[#ff6a2b]/8 px-4 py-3 text-sm text-[#6b2608]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff6a2b]" />
          <span>
            Medical &amp; Health mode: every answer and explanation reminds you to <strong>verify with your textbook</strong>.
          </span>
        </div>
      )}

      {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="glass-panel rounded-2xl p-7 sm:p-9 xl:col-span-7">
          <h2 className="font-display text-xl font-semibold text-[#0e1030]">Create a new quiz</h2>

          {materials.length === 0 ? (
            <div className="mt-6">
              <EmptyState
                title="Upload notes first"
                description="Add a PDF, text file, image, or pasted notes to generate multiple-choice quizzes."
                action={
                  <GlassButton variant="cobalt" size="md" onClick={onGoToUpload}>
                    Go to Upload
                  </GlassButton>
                }
              />
            </div>
          ) : (
            <form onSubmit={handleGenerate} className="mt-6 space-y-6">
              <MaterialSelector
                materials={materials}
                selectedId={selectedMaterialId}
                onChange={setSelectedMaterialId}
                disabled={generating}
              />

              <div>
                <span className="mb-2 block text-xs font-medium text-[#545773]">
                  Practice style (AI practice)
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {PRACTICE_MODES.map((pm) => (
                    <button
                      key={pm.value}
                      type="button"
                      disabled={generating}
                      onClick={() => {
                        playOptionClick();
                        setPracticeMode(pm.value);
                      }}
                      className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${
                        practiceMode === pm.value
                          ? 'border-[#2b3cff] bg-[#2b3cff] text-white'
                          : 'border-[#0e1030]/12 bg-[#f6f7fb] text-[#0e1030] hover:border-[#2b3cff]'
                      }`}
                    >
                      <p className="text-xs font-semibold">{pm.label}</p>
                      <p
                        className={`mt-0.5 text-[10px] leading-tight ${
                          practiceMode === pm.value ? 'text-white/80' : 'text-[#545773]'
                        }`}
                      >
                        {pm.hint}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <div>
                  <span className="mb-2 block text-xs font-medium text-[#545773]">Difficulty</span>
                  <div className="flex rounded-full border border-[#0e1030]/14 bg-[#f6f7fb] p-1">
                    {(['easy', 'medium', 'hard'] as QuizDifficulty[]).map((level) => (
                      <button
                        key={level}
                        type="button"
                        disabled={generating}
                        onClick={() => {
                          playOptionClick();
                          setDifficulty(level);
                        }}
                        className={`flex-1 rounded-full py-2 text-xs font-semibold capitalize transition-colors ${
                          difficulty === level
                            ? 'bg-[#0e1030] text-white'
                            : 'text-[#545773] hover:text-[#0e1030]'
                        }`}
                      >
                        {level}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="question-count"
                    className="mb-2 flex items-center justify-between text-xs font-medium text-[#545773]"
                  >
                    <span>Questions</span>
                    <span className="font-semibold text-[#2b3cff] tabular-nums">
                      {questionCount}
                    </span>
                  </label>
                  <input
                    id="question-count"
                    type="range"
                    min={3}
                    max={15}
                    step={1}
                    value={questionCount}
                    disabled={generating}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className="mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[#0e1030]/14 accent-[#2b3cff]"
                  />
                  <div className="mt-1.5 flex justify-between text-[11px] text-[#545773] tabular-nums">
                    <span>3</span>
                    <span>9</span>
                    <span>15</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#0e1030]/10 pt-5">
                <p className="text-xs text-[#545773]">
                  10 points per correct answer on first attempt
                </p>
                <GlassButton type="submit" variant="cobalt" size="lg" disabled={generating}>
                  <span>Generate quiz</span>
                </GlassButton>
              </div>
            </form>
          )}
        </section>

        <section className="flex flex-col justify-between rounded-2xl bg-[#0e1030] p-7 text-white sm:p-9 xl:col-span-5">
          <div>
            <h2 className="font-display text-xl font-semibold text-white">Join a challenge</h2>
            <p className="mt-2 text-sm leading-relaxed text-white/75">
              Enter a 6-character code from a classmate to take their exact quiz and compete on the
              leaderboard.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void openByCode(joinCode);
              }}
              className="mt-6 space-y-4"
            >
              <div>
                <label
                  htmlFor="challenge-code-input"
                  className="mb-1.5 block text-xs font-medium text-white/75"
                >
                  Challenge code
                </label>
                <input
                  id="challenge-code-input"
                  type="text"
                  maxLength={10}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="LRN4K9"
                  className="h-12 w-full rounded-xl border border-white/20 bg-white/10 px-4 font-mono text-base font-medium tracking-[0.18em] text-white uppercase placeholder:text-white/40 focus:border-[#c9bfff] focus:outline-none"
                />
              </div>
              <GlassButton
                type="submit"
                variant="lilac"
                size="md"
                className="w-full"
                disabled={loadingCode}
              >
                {loadingCode ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Finding quiz...</span>
                  </>
                ) : (
                  <span>Load challenge quiz</span>
                )}
              </GlassButton>
            </form>
          </div>
          <p className="mt-8 border-t border-white/12 pt-4 text-xs text-white/60">
            Every quiz you create automatically gets a shareable code.
          </p>
        </section>
      </div>

      {/* Saved quizzes table */}
      <section className="border-t border-[#0e1030]/12 pt-10">
        <h2 className="mb-6 font-display text-2xl font-semibold text-[#0e1030]">
          Generated quizzes
        </h2>
        {loadingList ? (
          <div className="flex items-center gap-2 py-6 text-sm text-[#545773]">
            <Loader2 className="h-4 w-4 animate-spin text-[#2b3cff]" />
            <span>Loading quizzes...</span>
          </div>
        ) : quizzes.length === 0 ? (
          <p className="py-4 text-sm text-[#545773]">
            Quizzes you generate will appear here along with their challenge codes.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#0e1030]/14 text-xs font-medium text-[#545773]">
                  <th className="pb-3 font-medium">Title</th>
                  <th className="pb-3 font-medium">Difficulty</th>
                  <th className="pb-3 font-medium">Code</th>
                  <th className="pb-3 text-right font-medium">First score</th>
                  <th className="pb-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0e1030]/10">
                {quizzes.map((q) => (
                  <tr key={q.id} className="hover:bg-[#0e1030]/[0.02]">
                    <td className="py-4 pr-4">
                      <p className="font-semibold text-[#0e1030]">{q.title}</p>
                      <p className="text-xs text-[#545773]">{q.materialTitle}</p>
                    </td>
                    <td className="py-4 pr-4 capitalize text-[#545773] tabular-nums">
                      {q.difficulty} · {q.questionCount} Qs
                    </td>
                    <td className="py-4 pr-4">
                      <button
                        type="button"
                        onClick={() => void copyCode(q.code)}
                        className="inline-flex items-center gap-1.5 font-mono text-sm font-medium tracking-wider text-[#2b3cff] hover:text-[#0e1030]"
                      >
                        <span>{q.code}</span>
                        {copiedCode === q.code ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 opacity-60" />
                        )}
                      </button>
                    </td>
                    <td className="py-4 pr-4 text-right font-medium text-[#0e1030] tabular-nums">
                      {q.myFirstScore !== null ? `${q.myFirstScore}/${q.questionCount}` : '—'}
                    </td>
                    <td className="py-4 text-right">
                      <GlassButton variant="outline" size="sm" onClick={() => void openByCode(q.code)}>
                        {q.attemptedByMe ? 'Retake' : 'Take quiz'}
                      </GlassButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
