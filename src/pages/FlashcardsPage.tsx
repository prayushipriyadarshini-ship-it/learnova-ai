import {
  Check,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Layers,
  Loader2,
  RefreshCw,
  RotateCw,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { GlassButton } from '../components/GlassButton';
import { EmptyState, ErrorNotice, LoadingBlock, MaterialSelector } from '../components/StateViews';
import { useMotion } from '../context/MotionContext';
import { api } from '../lib/api';
import { playFlashcardFlip, playOptionClick } from '../lib/sound';
import type { FlashcardItem, FlashcardStatus, MaterialSummary } from '../shared/types';

export function FlashcardsPage({
  materials,
  initialMaterialId,
  autoGenerateMaterialId,
  onClearAutoGenerate,
  onGoToUpload,
  onStatsChanged,
}: {
  materials: MaterialSummary[];
  initialMaterialId: string;
  autoGenerateMaterialId: string | null;
  onClearAutoGenerate: () => void;
  onGoToUpload: () => void;
  onStatsChanged: () => Promise<void>;
}) {
  const { reducedMotion } = useMotion();
  const [selectedMaterialId, setSelectedMaterialId] = useState(
    initialMaterialId || materials[0]?.id || ''
  );
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [flippedIds, setFlippedIds] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState<'all' | FlashcardStatus>('all');
  const [viewMode, setViewMode] = useState<'stack' | 'grid'>('stack');
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoGenRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialMaterialId) {
      setSelectedMaterialId(initialMaterialId);
    } else if (!selectedMaterialId && materials[0]?.id) {
      setSelectedMaterialId(materials[0].id);
    }
  }, [initialMaterialId, materials, selectedMaterialId]);

  const runGenerate = async (materialId: string) => {
    const cleanId = materialId.trim();
    if (!cleanId) {
      setError('Please select a study material first.');
      return;
    }
    setGenerating(true);
    setError(null);
    setFlippedIds({});
    setFilter('all');
    setActiveIndex(0);
    try {
      const res = await api.generateFlashcards(cleanId);
      setCards(res.cards);
      await onStatsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate flashcards.');
    } finally {
      setGenerating(false);
    }
  };

  useEffect(() => {
    if (autoGenerateMaterialId && autoGenRef.current !== autoGenerateMaterialId) {
      autoGenRef.current = autoGenerateMaterialId;
      setSelectedMaterialId(autoGenerateMaterialId);
      onClearAutoGenerate();
      void runGenerate(autoGenerateMaterialId);
    }
  }, [autoGenerateMaterialId]);

  useEffect(() => {
    if (!selectedMaterialId || autoGenRef.current === selectedMaterialId) {
      if (!selectedMaterialId) setCards([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setFlippedIds({});
    setActiveIndex(0);
    api
      .getFlashcards(selectedMaterialId)
      .then((res) => {
        if (!cancelled) setCards(res.cards);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load flashcards.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMaterialId]);

  const handleGenerate = async () => {
    await runGenerate(selectedMaterialId);
  };

  const handleStatus = async (cardId: string, status: FlashcardStatus) => {
    if (!selectedMaterialId) return;
    playOptionClick();
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, status } : c)));
    try {
      await api.updateFlashcardStatus(selectedMaterialId, cardId, status);
      await onStatsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save card status.');
    }
  };

  const toggleFlip = (cardId: string) => {
    playFlashcardFlip();
    setFlippedIds((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  };

  const gotItCount = cards.filter((c) => c.status === 'got_it').length;
  const reviseCount = cards.filter((c) => c.status === 'revise').length;
  const visibleCards = filter === 'all' ? cards : cards.filter((c) => c.status === filter);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (visibleCards.length === 0) return 0;
      return Math.min(prev, visibleCards.length - 1);
    });
  }, [visibleCards.length, filter]);

  const activeCard = visibleCards[activeIndex] ?? null;

  const goPrev = () => {
    if (visibleCards.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + visibleCards.length) % visibleCards.length);
  };

  const goNext = () => {
    if (visibleCards.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % visibleCards.length);
  };

  return (
    <div className="space-y-8">
      <DarkLiquidHero
        compact
        eyebrow="Active recall · 3D deck"
        titleSans="Flash"
        titleScript="cards"
        subtitle="Step through a focused 3D deck of 10 active-recall cards generated from your notes. Select any card to flip it."
      />

      {materials.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-5 w-5" />}
          title="No study materials yet"
          description="Upload your lecture notes first so we can generate a 10-card deck."
          action={
            <GlassButton variant="cobalt" size="md" onClick={onGoToUpload}>
              Go to Upload
            </GlassButton>
          }
        />
      ) : (
        <>
          <section className="glass-panel flex flex-col gap-4 rounded-2xl p-6 sm:flex-row sm:items-end sm:justify-between">
            <div className="w-full sm:max-w-md">
              <MaterialSelector
                materials={materials}
                selectedId={selectedMaterialId}
                onChange={(id) => {
                  autoGenRef.current = null;
                  setSelectedMaterialId(id);
                }}
                disabled={generating}
              />
            </div>
            <GlassButton
              variant="cobalt"
              size="md"
              disabled={generating || !selectedMaterialId}
              onClick={handleGenerate}
            >
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Generating...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-4 w-4" />
                  <span>{cards.length > 0 ? 'Regenerate 10 cards' : 'Generate 10 cards'}</span>
                </>
              )}
            </GlassButton>
          </section>

          {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}

          {generating && cards.length === 0 ? (
            <LoadingBlock message="Generating 10 flashcards from your notes..." />
          ) : loading ? (
            <LoadingBlock message="Loading flashcard deck..." />
          ) : cards.length === 0 ? (
            <EmptyState
              icon={<Layers className="h-5 w-5" />}
              title="Ready to build flashcards"
              description="Generate 10 focused active-recall cards from the selected material."
              action={
                <GlassButton variant="cobalt" size="md" disabled={generating} onClick={handleGenerate}>
                  Generate 10 cards
                </GlassButton>
              }
            />
          ) : (
            <>
              <div className="flex flex-col gap-4 border-b border-[#0e1030]/10 pb-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex rounded-full border border-[#0e1030]/14 bg-white p-1">
                    {(
                      [
                        ['all', `All (${cards.length})`],
                        ['got_it', `Got it (${gotItCount})`],
                        ['revise', `Revise (${reviseCount})`],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setFilter(value)}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                          filter === value
                            ? 'bg-[#0e1030] text-white'
                            : 'text-[#545773] hover:text-[#0e1030]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex rounded-full border border-[#0e1030]/14 bg-white p-1">
                    <button
                      type="button"
                      onClick={() => setViewMode('stack')}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                        viewMode === 'stack'
                          ? 'bg-[#2b3cff] text-white'
                          : 'text-[#545773] hover:text-[#0e1030]'
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      <span>Stack</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                        viewMode === 'grid'
                          ? 'bg-[#2b3cff] text-white'
                          : 'text-[#545773] hover:text-[#0e1030]'
                      }`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      <span>Grid</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs font-medium text-[#545773] tabular-nums">
                  <div className="h-[4px] w-36 overflow-hidden rounded-full bg-[#0e1030]/10">
                    <div
                      className="liquid-bar-fill h-full rounded-full bg-[#00a878]"
                      style={{ width: `${(gotItCount / Math.max(1, cards.length)) * 100}%` }}
                    />
                  </div>
                  <span>{Math.round((gotItCount / Math.max(1, cards.length)) * 100)}% mastered</span>
                </div>
              </div>

              {visibleCards.length === 0 ? (
                <div className="glass-panel rounded-2xl px-6 py-12 text-center text-sm text-[#545773]">
                  No flashcards match this filter yet.
                </div>
              ) : viewMode === 'stack' && activeCard ? (
                <div className="flex flex-col items-center gap-8 py-4">
                  <div
                    className="relative flex h-[320px] w-full max-w-[660px] items-center justify-center sm:h-[340px]"
                    style={{ perspective: '1400px' }}
                  >
                    {visibleCards.map((card, idx) => {
                      const count = visibleCards.length;
                      let offset = idx - activeIndex;
                      if (offset > count / 2) offset -= count;
                      if (offset < -count / 2) offset += count;
                      if (Math.abs(offset) > 2) return null;

                      const isActive = offset === 0;
                      const isFlipped = Boolean(flippedIds[card.id]);
                      const absOff = Math.abs(offset);

                      const translateX = offset * 88;
                      const translateZ = -absOff * 95;
                      const rotateY = isActive ? 0 : offset * -12;
                      const scale = isActive ? 1 : absOff === 1 ? 0.91 : 0.82;
                      const opacity = isActive ? 1 : absOff === 1 ? 0.65 : 0.32;

                      return (
                        <div
                          key={card.id}
                          style={{
                            position: 'absolute',
                            width: 'min(440px, 86vw)',
                            height: '286px',
                            transform: `translate3d(${translateX}px, 0px, ${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                            zIndex: 20 - absOff * 5,
                            opacity,
                            transition: reducedMotion
                              ? 'transform 0.85s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.65s ease'
                              : 'transform 0.6s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.45s ease',
                            transformStyle: 'preserve-3d',
                          }}
                        >
                          <div className="flip-scene h-full w-full">
                            <button
                              type="button"
                              aria-label={
                                isActive
                                  ? `Active flashcard ${idx + 1}: ${
                                      isFlipped ? 'Showing answer, click to show question' : 'Showing question, click to flip'
                                    }`
                                  : `Bring flashcard ${idx + 1} to front`
                              }
                              onClick={() => {
                                if (isActive) toggleFlip(card.id);
                                else setActiveIndex(idx);
                              }}
                              className={`flip-card h-full w-full text-left ${
                                isActive && isFlipped ? 'is-flipped' : ''
                              }`}
                            >
                              {/* Front face */}
                              <div className="flip-face flex flex-col justify-between rounded-2xl border border-[#0e1030]/14 bg-white p-8">
                                <div className="flex items-center justify-between gap-2 text-xs text-[#545773]">
                                  <span className="truncate font-medium text-[#2b3cff]">
                                    {card.topic}
                                  </span>
                                  <span className="shrink-0 tabular-nums">
                                    {idx + 1} / {count}
                                  </span>
                                </div>
                                <p className="font-display text-xl font-semibold leading-snug text-[#0e1030]">
                                  {card.front}
                                </p>
                                <div className="flex items-center justify-between text-xs text-[#545773]">
                                  <span>
                                    {card.status === 'got_it'
                                      ? 'Marked: Got it'
                                      : card.status === 'revise'
                                      ? 'Marked: Revise again'
                                      : 'Click to reveal answer'}
                                  </span>
                                  <RotateCw className="h-3.5 w-3.5" />
                                </div>
                              </div>

                              {/* Back face — bold cobalt surface */}
                              <div className="flip-face flip-face-back flex flex-col justify-between rounded-2xl bg-[#2b3cff] p-8 text-white">
                                <div className="flex items-center justify-between gap-2 text-xs text-white/75">
                                  <span>Answer</span>
                                  <span className="tabular-nums">
                                    {idx + 1} / {count}
                                  </span>
                                </div>
                                <p className="text-base leading-relaxed text-white">
                                  {card.back}
                                </p>
                                <div className="flex items-center justify-between text-xs text-white/70">
                                  <span>Click to flip back</span>
                                  <RotateCw className="h-3.5 w-3.5" />
                                </div>
                              </div>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex w-full max-w-[440px] flex-col items-center gap-4">
                    <div className="flex w-full items-center justify-between gap-4">
                      <GlassButton variant="outline" size="sm" onClick={goPrev} disabled={visibleCards.length <= 1}>
                        <ChevronLeft className="h-4 w-4" />
                        <span>Previous</span>
                      </GlassButton>
                      <button
                        type="button"
                        onClick={() => toggleFlip(activeCard.id)}
                        className="text-xs font-semibold text-[#2b3cff] hover:underline underline-offset-4"
                      >
                        {flippedIds[activeCard.id] ? 'Show question' : 'Flip card'}
                      </button>
                      <GlassButton variant="outline" size="sm" onClick={goNext} disabled={visibleCards.length <= 1}>
                        <span>Next</span>
                        <ChevronRight className="h-4 w-4" />
                      </GlassButton>
                    </div>

                    <div className="grid w-full grid-cols-2 gap-3">
                      <GlassButton
                        variant={activeCard.status === 'got_it' ? 'emerald' : 'outline'}
                        size="md"
                        steady
                        onClick={() => {
                          void handleStatus(activeCard.id, 'got_it');
                          if (visibleCards.length > 1) goNext();
                        }}
                      >
                        <Check className="h-4 w-4" />
                        <span>Got it</span>
                      </GlassButton>
                      <GlassButton
                        variant={activeCard.status === 'revise' ? 'raspberry' : 'outline'}
                        size="md"
                        steady
                        onClick={() => {
                          void handleStatus(activeCard.id, 'revise');
                          if (visibleCards.length > 1) goNext();
                        }}
                      >
                        <span>Revise again</span>
                      </GlassButton>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {visibleCards.map((card, idx) => {
                    const isFlipped = Boolean(flippedIds[card.id]);
                    return (
                      <div key={card.id} className="flex flex-col gap-3">
                        <div className="flip-scene h-[240px] w-full">
                          <button
                            type="button"
                            aria-label={`Flashcard ${idx + 1}: ${
                              isFlipped ? 'Showing answer, click to show question' : 'Showing question, click to flip'
                            }`}
                            onClick={() => toggleFlip(card.id)}
                            className={`flip-card h-full w-full text-left ${
                              isFlipped ? 'is-flipped' : ''
                            }`}
                          >
                            <div className="flip-face flex flex-col justify-between rounded-2xl border border-[#0e1030]/12 bg-white p-6">
                              <div className="flex items-center justify-between gap-2 text-xs text-[#545773]">
                                <span className="truncate font-medium text-[#2b3cff]">
                                  {card.topic}
                                </span>
                                <span className="shrink-0 tabular-nums">#{idx + 1}</span>
                              </div>
                              <p className="font-display text-base font-semibold leading-snug text-[#0e1030]">
                                {card.front}
                              </p>
                              <div className="flex items-center justify-between text-xs text-[#545773]">
                                <span>
                                  {card.status === 'got_it'
                                    ? 'Marked: Got it'
                                    : card.status === 'revise'
                                    ? 'Marked: Revise again'
                                    : 'Click to reveal'}
                                </span>
                                <RotateCw className="h-3.5 w-3.5" />
                              </div>
                            </div>

                            <div className="flip-face flip-face-back flex flex-col justify-between rounded-2xl bg-[#2b3cff] p-6 text-white">
                              <div className="flex items-center justify-between gap-2 text-xs text-white/75">
                                <span>Answer</span>
                                <span className="tabular-nums">#{idx + 1}</span>
                              </div>
                              <p className="text-sm leading-relaxed text-white sm:text-[15px]">
                                {card.back}
                              </p>
                              <div className="flex items-center justify-between text-xs text-white/70">
                                <span>Click to flip back</span>
                                <RotateCw className="h-3.5 w-3.5" />
                              </div>
                            </div>
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <GlassButton
                            variant={card.status === 'got_it' ? 'emerald' : 'outline'}
                            size="sm"
                            steady
                            onClick={() => void handleStatus(card.id, 'got_it')}
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Got it</span>
                          </GlassButton>
                          <GlassButton
                            variant={card.status === 'revise' ? 'raspberry' : 'outline'}
                            size="sm"
                            steady
                            onClick={() => void handleStatus(card.id, 'revise')}
                          >
                            <span>Revise again</span>
                          </GlassButton>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
