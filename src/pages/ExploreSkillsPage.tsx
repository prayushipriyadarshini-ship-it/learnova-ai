import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  ListVideo,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Tv,
  XCircle,
  Zap,
} from 'lucide-react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { api } from '../lib/api';
import { playCorrect, playOptionClick, playQuizFinish, playWrong } from '../lib/sound';
import { SKILL_CATEGORIES, SKILL_TRACKS, SKILL_WATCH_LINKS } from '../shared/catalog';
import {
  APPROVED_CERT_PROVIDERS,
  type ApprovedCertProvider,
  type CertPricingTier,
  type PlacementAnswerCheck,
  type PlacementLevel,
  type PlacementPracticeResult,
  type PlacementQuizSession,
  type SkillCertification,
  type SkillLevel,
  type SkillTrackStatus,
  type UserProfile,
} from '../shared/types';

interface ExploreSkillsPageProps {
  user: UserProfile;
  onPointsChanged?: () => void;
}

type SkillTab = 'practise' | 'watch' | 'certify';

const CATEGORY_ACCENT_STYLES: Record<
  'cobalt' | 'emerald' | 'raspberry' | 'tangerine',
  { bar: string; tabActive: string; label: string }
> = {
  cobalt: {
    bar: 'bg-[#2b3cff]',
    tabActive: 'bg-[#2b3cff] text-white border-[#2b3cff]',
    label: 'text-[#2b3cff]',
  },
  emerald: {
    bar: 'bg-[#00a878]',
    tabActive: 'bg-[#00a878] text-white border-[#00a878]',
    label: 'text-[#007a57]',
  },
  raspberry: {
    bar: 'bg-[#e8366f]',
    tabActive: 'bg-[#e8366f] text-white border-[#e8366f]',
    label: 'text-[#c9265b]',
  },
  tangerine: {
    bar: 'bg-[#ff6a2b]',
    tabActive: 'bg-[#ff6a2b] text-white border-[#ff6a2b]',
    label: 'text-[#d94d14]',
  },
};

const PLACEMENT_LEVEL_META: Record<
  PlacementLevel,
  {
    label: string;
    seconds: number;
    description: string;
    badge: string;
    activeBtn: string;
  }
> = {
  easy: {
    label: 'Easy',
    seconds: 45,
    description: 'Basics and direct concepts.',
    badge: 'bg-[#00a878]/12 text-[#007a57]',
    activeBtn: 'bg-[#00a878] text-white hover:bg-[#00946a]',
  },
  medium: {
    label: 'Medium',
    seconds: 60,
    description: 'Application, code output, and debugging.',
    badge: 'bg-[#2b3cff]/12 text-[#2b3cff]',
    activeBtn: 'bg-[#2b3cff] text-white hover:bg-[#2333f0]',
  },
  hard: {
    label: 'Hard',
    seconds: 90,
    description: 'Multi-step problem solving and tricky interview questions.',
    badge: 'bg-[#e8366f]/12 text-[#c9265b]',
    activeBtn: 'bg-[#e8366f] text-white hover:bg-[#d62c63]',
  },
};

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
}

export const ExploreSkillsPage: React.FC<ExploreSkillsPageProps> = () => {
  const [tracks, setTracks] = useState<SkillTrackStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<SkillTab>('practise');

  // Practise: Placement Practice (10 questions, Easy / Medium / Hard, timed, one at a time)
  const [startingLevel, setStartingLevel] = useState<PlacementLevel | null>(null);
  const [session, setSession] = useState<PlacementQuizSession | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState(60);
  const [checkingAnswer, setCheckingAnswer] = useState(false);
  const [currentCheck, setCurrentCheck] = useState<PlacementAnswerCheck | null>(null);
  const [answeredChecks, setAnsweredChecks] = useState<PlacementAnswerCheck[]>([]);
  const [completing, setCompleting] = useState(false);
  const [finalResult, setFinalResult] = useState<PlacementPracticeResult | null>(null);
  const [finalAnswers, setFinalAnswers] = useState<PlacementAnswerCheck[]>([]);
  const quizStartMsRef = useRef<number>(0);
  const timedOutTriggeredRef = useRef<boolean>(false);

  // Watch uses fixed links from catalog (no YouTube API)

  // Certify: DB-maintained certifications state
  const [certs, setCerts] = useState<SkillCertification[]>([]);
  const [certsLoading, setCertsLoading] = useState(false);
  const [certsError, setCertsError] = useState<string | null>(null);
  const [showCertForm, setShowCertForm] = useState(false);
  const [certProvider, setCertProvider] = useState<ApprovedCertProvider>('Google');
  const [certTitle, setCertTitle] = useState('');
  const [certUrl, setCertUrl] = useState('');
  const [certLevel, setCertLevel] = useState<SkillLevel>('beginner');
  const [certPricingTier, setCertPricingTier] = useState<CertPricingTier>('free');
  const [certCostNote, setCertCostNote] = useState('');
  const [savingCert, setSavingCert] = useState(false);

  const activeTrack = tracks.find((t) => t.id === selectedTrackId) || null;
  const activeTrackDef = activeTrack
    ? SKILL_TRACKS.find((t) => t.id === activeTrack.id) || null
    : null;
  const langTrackId = activeTrackDef?.parentTrackId || (activeTrackDef?.dsaTrackId ? activeTrackDef.id : null);
  const dsaTrackId = activeTrackDef?.dsaTrackId || (activeTrackDef?.parentTrackId ? activeTrackDef.id : null);
  const isDsaMode = Boolean(activeTrackDef?.parentTrackId);
  const pairedLangTrack = langTrackId ? tracks.find((t) => t.id === langTrackId) || null : null;
  const pairedDsaTrack = dsaTrackId ? tracks.find((t) => t.id === dsaTrackId) || null : null;
  const activeCategory = activeTrack
    ? SKILL_CATEGORIES.find((c) => c.id === activeTrack.categoryId) || null
    : null;
  const activeCategoryTracks = activeCategory
    ? activeCategory.skillIds
        .map((id) => tracks.find((t) => t.id === id))
        .filter((t): t is SkillTrackStatus => Boolean(t))
    : [];
  const freeCerts = certs.filter((c) => c.pricingTier === 'free');
  const paidCerts = certs.filter((c) => c.pricingTier !== 'free');
  const activeWatchLinks = activeTrack
    ? SKILL_WATCH_LINKS.filter((link) => link.skillId === activeTrack.id)
    : [];

  const loadTracks = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listSkills();
      setTracks(res.tracks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load skill tracks.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTracks();
  }, []);

  const loadCertifications = async (skillId: string) => {
    setCertsLoading(true);
    setCertsError(null);
    try {
      const res = await api.getSkillCertifications(skillId);
      setCerts(res.certifications);
    } catch (err) {
      setCertsError(err instanceof Error ? err.message : 'Could not load certifications.');
    } finally {
      setCertsLoading(false);
    }
  };

  const resetPlacementState = () => {
    setStartingLevel(null);
    setSession(null);
    setCurrentIdx(0);
    setTimeLeft(60);
    setCheckingAnswer(false);
    setCurrentCheck(null);
    setAnsweredChecks([]);
    setCompleting(false);
    setFinalResult(null);
    setFinalAnswers([]);
    timedOutTriggeredRef.current = false;
  };

  const openSkill = (track: SkillTrackStatus, tab: SkillTab = 'practise') => {
    playOptionClick();
    setSelectedTrackId(track.id);
    setActiveTab(tab);
    setError(null);
    resetPlacementState();
    setCerts([]);
    setCertsError(null);
    setShowCertForm(false);
    if (tab === 'certify') void loadCertifications(track.id);
  };

  const switchTab = (tab: SkillTab) => {
    if (!activeTrack) return;
    playOptionClick();
    setActiveTab(tab);
    if (tab === 'certify' && !certsLoading) {
      void loadCertifications(activeTrack.id);
    }
  };

  const handleStartPlacement = async (level: PlacementLevel) => {
    if (!activeTrack) return;
    setStartingLevel(level);
    setError(null);
    setFinalResult(null);
    setFinalAnswers([]);
    setAnsweredChecks([]);
    setCurrentCheck(null);
    try {
      const res = await api.startPlacementPractice(activeTrack.id, level);
      setSession(res.session);
      setCurrentIdx(0);
      setTimeLeft(res.session.secondsPerQuestion);
      quizStartMsRef.current = Date.now();
      timedOutTriggeredRef.current = false;
      playOptionClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start Placement Practice.');
    } finally {
      setStartingLevel(null);
    }
  };

  const submitSingleAnswer = useCallback(
    async (selectedIndex: number, timedOut: boolean) => {
      if (!session || !activeTrack || currentCheck || checkingAnswer) return;
      setCheckingAnswer(true);
      setError(null);
      try {
        const res = await api.answerPlacementQuestion(activeTrack.id, {
          sessionId: session.sessionId,
          questionIndex: currentIdx,
          selectedIndex,
          timedOut,
        });
        setCurrentCheck(res.check);
        setAnsweredChecks((prev) => [...prev, res.check]);
        if (res.check.isCorrect) playCorrect();
        else playWrong();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not check your answer.');
      } finally {
        setCheckingAnswer(false);
      }
    },
    [session, activeTrack, currentCheck, checkingAnswer, currentIdx]
  );

  // Per-question countdown timer
  useEffect(() => {
    if (!session || currentCheck || finalResult || checkingAnswer) return;
    timedOutTriggeredRef.current = false;
    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          if (!timedOutTriggeredRef.current) {
            timedOutTriggeredRef.current = true;
            void submitSingleAnswer(-1, true);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session, currentIdx, currentCheck, finalResult, checkingAnswer, submitSingleAnswer]);

  const handleNextOrFinish = async () => {
    if (!session || !activeTrack) return;
    playOptionClick();
    if (currentIdx + 1 < session.questions.length) {
      setCurrentIdx((prev) => prev + 1);
      setCurrentCheck(null);
      setTimeLeft(session.secondsPerQuestion);
      timedOutTriggeredRef.current = false;
      return;
    }

    setCompleting(true);
    setError(null);
    try {
      const elapsedSeconds = Math.max(1, Math.round((Date.now() - quizStartMsRef.current) / 1000));
      const res = await api.completePlacementPractice(activeTrack.id, {
        sessionId: session.sessionId,
        timeSpentSeconds: elapsedSeconds,
      });
      setFinalResult(res.result);
      setFinalAnswers(res.answers);
      playQuizFinish();
      await loadTracks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your quiz result.');
    } finally {
      setCompleting(false);
    }
  };

  const handleAddCert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTrack) return;
    setSavingCert(true);
    setCertsError(null);
    try {
      const res = await api.addSkillCertification(activeTrack.id, {
        provider: certProvider,
        title: certTitle.trim(),
        officialUrl: certUrl.trim(),
        level: certLevel,
        pricingTier: certPricingTier,
        costNote: certCostNote.trim() || undefined,
      });
      setCerts((prev) => [res.certification, ...prev]);
      setCertTitle('');
      setCertUrl('');
      setCertPricingTier('free');
      setCertCostNote('');
      setShowCertForm(false);
      playOptionClick();
    } catch (err) {
      setCertsError(err instanceof Error ? err.message : 'Could not save certification.');
    } finally {
      setSavingCert(false);
    }
  };

  const handleDeleteCert = async (certId: string) => {
    setCertsError(null);
    try {
      await api.deleteSkillCertification(certId);
      setCerts((prev) => prev.filter((c) => c.id !== certId));
      playOptionClick();
    } catch (err) {
      setCertsError(err instanceof Error ? err.message : 'Could not remove certification.');
    }
  };

  return (
    <div className="w-full max-w-6xl mx-auto flex flex-col gap-6">
      <DarkLiquidHero
        compact
        eyebrow="Skill Up · Open to every learner"
        titleSans="Skill"
        titleScript="Up"
        subtitle="Five topic tracks with skill tabs. Practise with Placement Practice (Easy, Medium, Hard), watch curated YouTube playlists and search playlists, and explore free and paid official certifications."
      />

      {error && (
        <div className="rounded-2xl border border-[#e8366f]/30 bg-[#e8366f]/10 px-4 py-3 text-sm text-[#8a1339]">
          {error}
        </div>
      )}

      {/* Selected Skill Workspace with Practise / Watch / Certify */}
      {activeTrack ? (
        <section className="rounded-[26px] border border-[#0e1030]/10 bg-white/95 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#0e1030]/10 pb-5">
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  playOptionClick();
                  setSelectedTrackId(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#545773] hover:text-[#2b3cff] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to all topics
              </button>
              {activeCategory && (
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#545773]">
                  {activeCategory.title}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className="inline-block h-6 w-2 rounded-full"
                  style={{ backgroundColor: activeTrack.color }}
                />
                <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#0e1030]">
                  {activeTrack.title}
                </h2>
              </div>
              <p className="text-sm text-[#545773] max-w-2xl">{activeTrack.tagline}</p>
            </div>

            {/* 3 Tabs: Practise, Watch, Certify */}
            <div className="inline-flex rounded-full border border-[#0e1030]/12 bg-[#f6f7fb] p-1 gap-1">
              {(
                [
                  { id: 'practise', label: 'Practise', icon: Zap },
                  { id: 'watch', label: 'Watch', icon: Tv },
                  { id: 'certify', label: 'Certify', icon: Award },
                ] as Array<{ id: SkillTab; label: string; icon: React.FC<{ className?: string }> }>
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => switchTab(tab.id)}
                    className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#2b3cff] text-white'
                        : 'text-[#545773] hover:text-[#0e1030]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sibling skill tabs inside the same topic category */}
          {activeCategoryTracks.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 border-b border-[#0e1030]/8 pb-4">
              {activeCategoryTracks.map((sibling) => {
                const siblingDef = SKILL_TRACKS.find((t) => t.id === sibling.id);
                const siblingDsaTrack = siblingDef?.dsaTrackId
                  ? tracks.find((t) => t.id === siblingDef.dsaTrackId)
                  : null;
                const isCurrent =
                  sibling.id === activeTrack.id ||
                  (siblingDef?.dsaTrackId !== undefined && siblingDef.dsaTrackId === activeTrack.id);
                const langLevels = Object.keys(sibling.placementStats || {}).length;
                const dsaLevels = siblingDsaTrack
                  ? Object.keys(siblingDsaTrack.placementStats || {}).length
                  : 0;
                const totalLevelsDone = langLevels + dsaLevels;
                const maxLevels = siblingDef?.dsaTrackId ? 6 : 3;
                const targetTrack =
                  isDsaMode && siblingDsaTrack ? siblingDsaTrack : sibling;
                return (
                  <button
                    key={sibling.id}
                    type="button"
                    onClick={() => openSkill(targetTrack, activeTab)}
                    className={`h-8 px-3.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#0e1030] text-white border-[#0e1030]'
                        : 'bg-[#f6f7fb] text-[#545773] border-[#0e1030]/12 hover:text-[#0e1030] hover:border-[#2b3cff]/50'
                    }`}
                  >
                    {sibling.title}
                    {totalLevelsDone > 0 ? ` · ${totalLevelsDone}/${maxLevels}` : ''}
                  </button>
                );
              })}
            </div>
          )}

          {/* Language | DSA tabs for C, Python, and Java */}
          {pairedLangTrack && pairedDsaTrack && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0e1030]/8 pb-4">
              <div className="inline-flex rounded-full border border-[#0e1030]/12 bg-[#f6f7fb] p-1 gap-1">
                <button
                  type="button"
                  onClick={() => openSkill(pairedLangTrack, activeTab)}
                  className={`h-8 px-4 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    !isDsaMode
                      ? 'bg-[#0e1030] text-white'
                      : 'text-[#545773] hover:text-[#0e1030]'
                  }`}
                >
                  Language
                  {Object.keys(pairedLangTrack.placementStats || {}).length > 0
                    ? ` · ${Object.keys(pairedLangTrack.placementStats).length}/3`
                    : ''}
                </button>
                <button
                  type="button"
                  onClick={() => openSkill(pairedDsaTrack, activeTab)}
                  className={`h-8 px-4 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    isDsaMode
                      ? 'bg-[#e8366f] text-white'
                      : 'text-[#545773] hover:text-[#0e1030]'
                  }`}
                >
                  DSA
                  {Object.keys(pairedDsaTrack.placementStats || {}).length > 0
                    ? ` · ${Object.keys(pairedDsaTrack.placementStats).length}/3`
                    : ''}
                </button>
              </div>
              <p className="text-xs text-[#545773]">
                {isDsaMode
                  ? `Showing ${pairedLangTrack.title} DSA quizzes, playlists, and certifications`
                  : `Showing ${pairedLangTrack.title} Language quizzes, playlists, and certifications`}
              </p>
            </div>
          )}

          {/* ---------- TAB 1: PRACTISE (PLACEMENT PRACTICE — EASY / MEDIUM / HARD) ---------- */}
          {activeTab === 'practise' && (
            <div className="space-y-6">
              {/* Landing: Single Placement Practice option with 3 freely selectable levels */}
              {!session && !finalResult && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#2b3cff]">
                        AI-generated placement-style questions
                      </p>
                      <h3 className="mt-1 font-display text-2xl font-semibold text-[#0e1030]">
                        Placement Practice
                      </h3>
                      <p className="mt-1 text-sm text-[#545773] max-w-2xl">
                        10 timed questions per quiz in the style of company placement tests and technical interviews for {activeTrack.title}. Choose any level freely — previously answered questions are never repeated.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {(['easy', 'medium', 'hard'] as PlacementLevel[]).map((level) => {
                      const meta = PLACEMENT_LEVEL_META[level];
                      const stat = activeTrack.placementStats?.[level];
                      const isStartingThis = startingLevel === level;
                      return (
                        <div
                          key={level}
                          className="rounded-2xl border border-[#0e1030]/10 bg-[#f6f7fb]/80 p-5 flex flex-col justify-between gap-4"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-[11px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-md ${meta.badge}`}
                              >
                                {meta.label}
                              </span>
                              <span className="text-xs font-medium text-[#545773] inline-flex items-center gap-1 tabular-nums">
                                <Clock className="w-3.5 h-3.5" />
                                {meta.seconds}s / Q
                              </span>
                            </div>
                            <p className="text-sm text-[#0e1030] leading-relaxed">
                              {meta.description}
                            </p>
                            <p className="text-xs text-[#545773] tabular-nums">
                              {stat
                                ? `Best: ${stat.bestScore}/${stat.total} (${stat.accuracy}%) · ${stat.attempts} ${stat.attempts === 1 ? 'attempt' : 'attempts'}`
                                : 'Not attempted yet'}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={startingLevel !== null}
                            onClick={() => void handleStartPlacement(level)}
                            className={`h-10 px-4 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${meta.activeBtn}`}
                          >
                            {isStartingThis ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Generating 10 questions...</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5" />
                                <span>Start {meta.label}</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-xs text-[#545773]">
                    Note: Questions are AI-generated placement-style practice items, not actual past questions from any company.
                  </p>
                </div>
              )}

              {/* Active quiz: ONE question at a time with live countdown timer & instant explanation */}
              {session && !finalResult && (() => {
                const q = session.questions[currentIdx];
                const meta = PLACEMENT_LEVEL_META[session.level];
                const progressPct = Math.round(((currentIdx + (currentCheck ? 1 : 0)) / session.questions.length) * 100);
                const urgentTimer = !currentCheck && timeLeft <= 10;

                return (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#2b3cff]">
                          AI-generated placement-style questions
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-xl font-semibold text-[#0e1030]">
                            Placement Practice · {activeTrack.title}
                          </h3>
                          <span className={`text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md ${meta.badge}`}>
                            {meta.label}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <div
                          className={`h-9 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 tabular-nums border ${
                            urgentTimer
                              ? 'border-[#e8366f] bg-[#e8366f]/10 text-[#c9265b]'
                              : 'border-[#0e1030]/12 bg-[#f6f7fb] text-[#0e1030]'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>{currentCheck ? 'Answered' : `${timeLeft}s`}</span>
                        </div>
                        <button
                          type="button"
                          onClick={resetPlacementState}
                          className="btn-studio btn-studio-outline h-9 px-3.5 text-xs"
                        >
                          Exit
                        </button>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-[#545773] tabular-nums">
                        <span>
                          Question {currentIdx + 1} of {session.questions.length} · {q.topic}
                        </span>
                        <span>
                          {answeredChecks.filter((a) => a.isCorrect).length} correct so far
                        </span>
                      </div>
                      <div className="h-[6px] w-full overflow-hidden rounded-full bg-[#0e1030]/10">
                        <div
                          className="h-full rounded-full bg-[#2b3cff] transition-all duration-300"
                          style={{ width: `${Math.max(4, progressPct)}%` }}
                        />
                      </div>
                    </div>

                    {/* Current question card */}
                    <div className="rounded-2xl border border-[#0e1030]/10 bg-[#f6f7fb]/65 p-5 sm:p-6 space-y-4">
                      <p className="font-medium text-base text-[#0e1030] leading-relaxed">
                        {q.question}
                      </p>

                      {q.codeSnippet && (
                        <pre className="overflow-x-auto rounded-xl bg-[#0e1030] px-4 py-3.5 text-xs sm:text-sm leading-relaxed text-[#f6f7fb] font-mono">
                          <code>{q.codeSnippet}</code>
                        </pre>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {q.options.map((opt, oi) => {
                          let style =
                            'border-[#0e1030]/12 bg-white text-[#0e1030] hover:border-[#2b3cff] cursor-pointer';
                          if (currentCheck) {
                            if (oi === currentCheck.correctIndex) {
                              style = 'border-[#00a878] bg-[#00a878]/12 text-[#005a40] font-semibold cursor-default';
                            } else if (oi === currentCheck.selectedIndex && !currentCheck.isCorrect) {
                              style = 'border-[#e8366f] bg-[#e8366f]/12 text-[#8a1339] cursor-default';
                            } else {
                              style = 'border-[#0e1030]/10 bg-white/70 text-[#545773] cursor-default';
                            }
                          }
                          return (
                            <button
                              key={oi}
                              type="button"
                              disabled={Boolean(currentCheck) || checkingAnswer}
                              onClick={() => void submitSingleAnswer(oi, false)}
                              className={`text-left rounded-xl border px-4 py-3.5 text-sm transition-all flex items-start gap-2 ${style}`}
                            >
                              <span className="font-semibold shrink-0">
                                {String.fromCharCode(65 + oi)}.
                              </span>
                              <span className="flex-1">{opt}</span>
                              {currentCheck && oi === currentCheck.correctIndex && (
                                <CheckCircle2 className="w-4 h-4 text-[#00a878] shrink-0 mt-0.5" />
                              )}
                              {currentCheck && oi === currentCheck.selectedIndex && !currentCheck.isCorrect && (
                                <XCircle className="w-4 h-4 text-[#e8366f] shrink-0 mt-0.5" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {checkingAnswer && (
                        <div className="flex items-center gap-2 text-xs font-medium text-[#545773]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Checking answer...</span>
                        </div>
                      )}

                      {currentCheck && (
                        <div
                          className={`rounded-xl border p-4 space-y-2 ${
                            currentCheck.isCorrect
                              ? 'border-[#00a878]/35 bg-[#00a878]/8'
                              : 'border-[#e8366f]/35 bg-[#e8366f]/8'
                          }`}
                        >
                          <p
                            className={`text-sm font-semibold ${
                              currentCheck.isCorrect ? 'text-[#006b4c]' : 'text-[#8a1339]'
                            }`}
                          >
                            {currentCheck.isCorrect
                              ? 'Correct!'
                              : currentCheck.timedOut
                              ? "Time's up!"
                              : 'Not quite right.'}
                          </p>
                          <p className="text-xs sm:text-sm text-[#0e1030]">
                            Correct answer:{' '}
                            <strong>
                              {String.fromCharCode(65 + currentCheck.correctIndex)}.{' '}
                              {currentCheck.options[currentCheck.correctIndex]}
                            </strong>
                          </p>
                          <p className="text-xs sm:text-sm text-[#545773] leading-relaxed">
                            {currentCheck.explanation}
                          </p>
                        </div>
                      )}
                    </div>

                    {currentCheck && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={completing}
                          onClick={() => void handleNextOrFinish()}
                          className="btn-studio btn-studio-primary h-11 px-6 text-sm"
                        >
                          {completing ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Saving score...</span>
                            </>
                          ) : currentIdx + 1 < session.questions.length ? (
                            <>
                              <span>Next question</span>
                              <ArrowRight className="w-4 h-4" />
                            </>
                          ) : (
                            <>
                              <span>See results</span>
                              <CheckCircle2 className="w-4 h-4" />
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Final Results screen */}
              {finalResult && (
                <div className="space-y-5">
                  <div className="rounded-2xl border border-[#2b3cff]/25 bg-[#2b3cff]/6 p-6 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#2b3cff]">
                        Placement Practice complete · {PLACEMENT_LEVEL_META[finalResult.level].label} · Saved to My Progress
                      </p>
                      <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#0e1030] tabular-nums">
                        {finalResult.score}/{finalResult.total} ({finalResult.accuracy}%)
                      </h3>
                      <p className="text-xs text-[#545773] tabular-nums">
                        Time taken: {formatDuration(finalResult.timeSpentSeconds)} · AI-generated placement-style questions
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleStartPlacement(finalResult.level)}
                        disabled={startingLevel !== null}
                        className="btn-studio btn-studio-primary h-9 px-4 text-xs"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>New {PLACEMENT_LEVEL_META[finalResult.level].label} set</span>
                      </button>
                      <button
                        type="button"
                        onClick={resetPlacementState}
                        className="btn-studio btn-studio-dark h-9 px-4 text-xs"
                      >
                        Choose level
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {finalAnswers.map((r, i) => (
                      <div
                        key={r.id}
                        className={`rounded-2xl border p-4 space-y-2 text-sm ${
                          r.isCorrect
                            ? 'border-[#00a878]/30 bg-[#00a878]/5'
                            : 'border-[#e8366f]/30 bg-[#e8366f]/5'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          {r.isCorrect ? (
                            <CheckCircle2 className="w-4 h-4 text-[#00a878] shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-4 h-4 text-[#e8366f] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <p className="font-semibold text-[#0e1030]">
                              Q{i + 1}. {r.question}
                            </p>
                            {r.codeSnippet && (
                              <pre className="overflow-x-auto rounded-lg bg-[#0e1030] px-3 py-2 text-xs text-[#f6f7fb] font-mono">
                                <code>{r.codeSnippet}</code>
                              </pre>
                            )}
                            <p className="text-xs text-[#545773]">
                              {r.timedOut
                                ? 'Timed out.'
                                : r.selectedIndex >= 0
                                ? `Your answer: ${String.fromCharCode(65 + r.selectedIndex)}. ${r.options[r.selectedIndex]}. `
                                : ''}
                              Correct:{' '}
                              <strong className="text-[#0e1030]">
                                {String.fromCharCode(65 + r.correctIndex)}. {r.options[r.correctIndex]}
                              </strong>
                            </p>
                            <p className="text-xs text-[#545773]">{r.explanation}</p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---------- TAB 2: WATCH (FIXED LINKS ONLY — NO YOUTUBE API) ---------- */}
          {activeTab === 'watch' && (
            <div className="space-y-5">
              <div>
                <h3 className="font-display text-xl font-semibold text-[#0e1030]">
                  Curated playlists &amp; resources
                </h3>
                <p className="text-xs text-[#545773] mt-0.5">
                  Fixed YouTube links — playlists open directly, and search links are labelled Search playlists.
                </p>
              </div>

              {activeWatchLinks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#0e1030]/18 p-8 text-center">
                  <Tv className="w-6 h-6 text-[#2b3cff] mx-auto mb-1.5" />
                  <p className="font-display font-semibold text-sm text-[#0e1030]">Coming soon</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {activeWatchLinks.map((item) => {
                    const isSearch = item.kind === 'browse';
                    return (
                      <div
                        key={item.id}
                        className={`rounded-2xl border bg-white p-5 flex flex-col justify-between gap-4 ${
                          isSearch ? 'border-[#e8366f]/25' : 'border-[#2b3cff]/20'
                        }`}
                      >
                        <div className="space-y-2.5">
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-md inline-flex items-center gap-1 ${
                              isSearch
                                ? 'bg-[#e8366f]/10 text-[#c9265b]'
                                : 'bg-[#2b3cff]/10 text-[#2b3cff]'
                            }`}
                          >
                            {isSearch ? <Search className="w-3 h-3" /> : <ListVideo className="w-3 h-3" />}
                            {isSearch ? 'Search playlists' : 'Playlist'}
                          </span>
                          <h4 className="font-display text-base font-semibold text-[#0e1030]">
                            {item.title}
                          </h4>
                        </div>
                        <div className="pt-3 border-t border-[#0e1030]/8">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors text-white ${
                              isSearch
                                ? 'bg-[#e8366f] hover:bg-[#d62c63]'
                                : 'bg-[#2b3cff] hover:bg-[#2333f0]'
                            }`}
                          >
                            <span>{isSearch ? 'Search playlists' : 'Open playlist'}</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ---------- TAB 3: CERTIFY (DB-MAINTAINED OFFICIAL ORGS ONLY) ---------- */}
          {activeTab === 'certify' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#0e1030]">
                    Official certifications
                  </h3>
                  <p className="text-xs text-[#545773] mt-0.5">
                    Only from major organisations: {APPROVED_CERT_PROVIDERS.join(', ')}. Read directly from your database list.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playOptionClick();
                    setShowCertForm((v) => !v);
                  }}
                  className="btn-studio btn-studio-dark h-9 px-4 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{showCertForm ? 'Close form' : 'Add certification'}</span>
                </button>
              </div>

              {certsError && (
                <div className="rounded-2xl border border-[#e8366f]/30 bg-[#e8366f]/10 px-4 py-3 text-sm text-[#8a1339]">
                  {certsError}
                </div>
              )}

              {showCertForm && (
                <form
                  onSubmit={handleAddCert}
                  className="rounded-2xl border border-[#0e1030]/12 bg-[#f6f7fb]/80 p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5"
                >
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-[#545773]">Organisation</span>
                    <select
                      value={certProvider}
                      onChange={(e) => setCertProvider(e.target.value as ApprovedCertProvider)}
                      className="glass-input h-10 rounded-xl px-3 text-sm"
                    >
                      {APPROVED_CERT_PROVIDERS.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-[#545773]">Level</span>
                    <select
                      value={certLevel}
                      onChange={(e) => setCertLevel(e.target.value as SkillLevel)}
                      className="glass-input h-10 rounded-xl px-3 text-sm"
                    >
                      <option value="beginner">Beginner</option>
                      <option value="intermediate">Intermediate</option>
                      <option value="advanced">Advanced</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-[#545773]">Type</span>
                    <select
                      value={certPricingTier}
                      onChange={(e) => setCertPricingTier(e.target.value as CertPricingTier)}
                      className="glass-input h-10 rounded-xl px-3 text-sm"
                    >
                      <option value="free">Free</option>
                      <option value="paid">Paid</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="text-xs font-semibold text-[#545773]">Official certification title</span>
                    <input
                      type="text"
                      required
                      value={certTitle}
                      onChange={(e) => setCertTitle(e.target.value)}
                      placeholder="Enter the exact official course/certification title"
                      className="glass-input h-10 rounded-xl px-3.5 text-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="text-xs font-semibold text-[#545773]">Official HTTPS link</span>
                    <input
                      type="url"
                      required
                      value={certUrl}
                      onChange={(e) => setCertUrl(e.target.value)}
                      placeholder="https://..."
                      className="glass-input h-10 rounded-xl px-3.5 text-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="text-xs font-semibold text-[#545773]">Fee note (optional — leave blank if unknown)</span>
                    <input
                      type="text"
                      value={certCostNote}
                      onChange={(e) => setCertCostNote(e.target.value)}
                      placeholder="e.g. Free to audit (only enter verified info)"
                      className="glass-input h-10 rounded-xl px-3.5 text-sm"
                    />
                  </label>
                  <div className="sm:col-span-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={savingCert}
                      className="btn-studio btn-studio-primary h-10 px-5 text-xs"
                    >
                      {savingCert ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>Save to list</span>
                    </button>
                  </div>
                </form>
              )}

              {certsLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#545773]">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading certifications...
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Free certifications list */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-[#0e1030]/10 pb-2">
                      <h4 className="font-display text-lg font-semibold text-[#0e1030]">
                        Free certifications
                      </h4>
                      <span className="text-xs font-semibold text-[#007a57] tabular-nums">
                        {freeCerts.length} {freeCerts.length === 1 ? 'listing' : 'listings'}
                      </span>
                    </div>
                    {freeCerts.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-[#0e1030]/18 p-6 text-center">
                        <Award className="w-6 h-6 text-[#00a878] mx-auto mb-1.5" />
                        <p className="font-display font-semibold text-sm text-[#0e1030]">
                          Coming soon
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {freeCerts.map((c) => {
                          const isBrowse = c.linkType === 'browse';
                          return (
                            <div
                              key={c.id}
                              className="rounded-2xl border border-[#00a878]/25 bg-white p-5 flex flex-col justify-between gap-3"
                            >
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md bg-[#00a878]/12 text-[#007a57]">
                                      {c.provider}
                                    </span>
                                    {isBrowse && (
                                      <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md bg-[#e8366f]/10 text-[#c9265b]">
                                        Browse
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[11px] font-medium capitalize text-[#545773]">
                                    {c.level}
                                  </span>
                                </div>
                                <h5 className="mt-2 font-display text-base font-semibold text-[#0e1030]">
                                  {c.title}
                                </h5>
                                {c.costNote && (
                                  <p className="mt-1 text-xs text-[#545773]">{c.costNote}</p>
                                )}
                              </div>
                              <div className="flex items-center justify-between pt-2.5 border-t border-[#0e1030]/8">
                                <a
                                  href={c.officialUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="h-8 px-3.5 rounded-full bg-[#00a878] text-white hover:bg-[#00946a] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                >
                                  {isBrowse ? 'Browse' : 'Official site'} <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                                {!c.isCurated && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteCert(c.id)}
                                    className="p-1.5 rounded-full text-[#545773] hover:text-[#e8366f] hover:bg-[#e8366f]/10 cursor-pointer"
                                    aria-label={`Remove ${c.title}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Paid certifications list */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-[#0e1030]/10 pb-2">
                      <h4 className="font-display text-lg font-semibold text-[#0e1030]">
                        Paid certifications
                      </h4>
                      <span className="text-xs font-semibold text-[#2b3cff] tabular-nums">
                        {paidCerts.length} {paidCerts.length === 1 ? 'listing' : 'listings'}
                      </span>
                    </div>
                    {paidCerts.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-[#0e1030]/18 p-6 text-center">
                        <Award className="w-6 h-6 text-[#2b3cff] mx-auto mb-1.5" />
                        <p className="font-display font-semibold text-sm text-[#0e1030]">
                          Coming soon
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {paidCerts.map((c) => {
                          const isBrowse = c.linkType === 'browse';
                          return (
                            <div
                              key={c.id}
                              className="rounded-2xl border border-[#2b3cff]/20 bg-white p-5 flex flex-col justify-between gap-3"
                            >
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md bg-[#2b3cff]/10 text-[#2b3cff]">
                                      {c.provider}
                                    </span>
                                    {isBrowse && (
                                      <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md bg-[#e8366f]/10 text-[#c9265b]">
                                        Browse
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[11px] font-medium capitalize text-[#545773]">
                                    {c.level}
                                  </span>
                                </div>
                                <h5 className="mt-2 font-display text-base font-semibold text-[#0e1030]">
                                  {c.title}
                                </h5>
                                {c.costNote && (
                                  <p className="mt-1 text-xs text-[#545773]">{c.costNote}</p>
                                )}
                              </div>
                              <div className="flex items-center justify-between pt-2.5 border-t border-[#0e1030]/8">
                                <a
                                  href={c.officialUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="h-8 px-3.5 rounded-full bg-[#2b3cff] text-white hover:bg-[#2333f0] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                >
                                  {isBrowse ? 'Browse' : 'Official site'} <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                                {!c.isCurated && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteCert(c.id)}
                                    className="p-1.5 rounded-full text-[#545773] hover:text-[#e8366f] hover:bg-[#e8366f]/10 cursor-pointer"
                                    aria-label={`Remove ${c.title}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      ) : (
        /* ---------- FIVE TOPIC CARDS WITH SKILL TABS ---------- */
        loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#545773]">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading skill topics...
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {SKILL_CATEGORIES.map((category) => {
              const accent = CATEGORY_ACCENT_STYLES[category.accent];
              const categoryTracks = category.skillIds
                .map((id) => tracks.find((t) => t.id === id))
                .filter((t): t is SkillTrackStatus => Boolean(t));
              const practicedCount = categoryTracks.filter((t) => {
                const def = SKILL_TRACKS.find((d) => d.id === t.id);
                const dsaTrack = def?.dsaTrackId ? tracks.find((x) => x.id === def.dsaTrackId) : null;
                return (
                  Object.keys(t.placementStats || {}).length > 0 ||
                  (dsaTrack ? Object.keys(dsaTrack.placementStats || {}).length > 0 : false)
                );
              }).length;

              return (
                <div
                  key={category.id}
                  className="rounded-[24px] border border-[#0e1030]/10 bg-white/95 p-6 shadow-sm flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className={`w-3 h-9 rounded-full ${accent.bar}`} aria-hidden="true" />
                      <span className="text-[11px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-md bg-[#0e1030]/6 text-[#545773] tabular-nums">
                        {practicedCount}/{categoryTracks.length} practised
                      </span>
                    </div>
                    <h3 className="font-display text-xl font-semibold text-[#0e1030]">
                      {category.title}
                    </h3>
                    <p className="mt-1.5 text-sm text-[#545773] leading-relaxed">
                      {category.tagline}
                    </p>
                  </div>

                  <div className="space-y-2.5 pt-3 border-t border-[#0e1030]/8">
                    <p className={`text-[11px] font-semibold uppercase tracking-[0.14em] ${accent.label}`}>
                      Choose a skill
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {categoryTracks.map((track) => {
                        const def = SKILL_TRACKS.find((d) => d.id === track.id);
                        const dsaTrack = def?.dsaTrackId
                          ? tracks.find((x) => x.id === def.dsaTrackId)
                          : null;
                        const levelsDone =
                          Object.keys(track.placementStats || {}).length +
                          (dsaTrack ? Object.keys(dsaTrack.placementStats || {}).length : 0);
                        const maxLevels = def?.dsaTrackId ? 6 : 3;
                        return (
                          <button
                            key={track.id}
                            type="button"
                            onClick={() => openSkill(track, 'practise')}
                            className="h-9 px-3.5 rounded-full border border-[#0e1030]/14 bg-[#f6f7fb] text-[#0e1030] hover:border-[#2b3cff] hover:bg-[#2b3cff] hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <span>{track.title}</span>
                            {def?.dsaTrackId && (
                              <span className="text-[10px] font-medium opacity-70">
                                Lang · DSA
                              </span>
                            )}
                            {levelsDone > 0 && (
                              <span className="text-[10px] font-medium opacity-75 tabular-nums">
                                {levelsDone}/{maxLevels}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}
    </div>
  );
};
