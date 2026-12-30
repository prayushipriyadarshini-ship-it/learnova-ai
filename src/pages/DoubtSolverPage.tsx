import { AlertTriangle, Loader2, MessageSquareText, Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { GlassButton } from '../components/GlassButton';
import { EmptyState, ErrorNotice, LoadingBlock, MaterialSelector } from '../components/StateViews';
import { api } from '../lib/api';
import type { DoubtMessage, MaterialSummary } from '../shared/types';

const STARTER_PROMPTS = [
  'Summarize the main idea in simple words.',
  'Explain the hardest concept here step by step.',
  'Give me a real-life analogy from these notes.',
  'What key definitions should I memorize for an exam?',
];

export function DoubtSolverPage({
  materials,
  initialMaterialId,
  isMedical = false,
  onGoToUpload,
}: {
  materials: MaterialSummary[];
  initialMaterialId: string;
  isMedical?: boolean;
  onGoToUpload: () => void;
}) {
  const [selectedMaterialId, setSelectedMaterialId] = useState(
    initialMaterialId || materials[0]?.id || ''
  );
  const [messages, setMessages] = useState<DoubtMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialMaterialId) {
      setSelectedMaterialId(initialMaterialId);
    } else if (!selectedMaterialId && materials[0]?.id) {
      setSelectedMaterialId(materials[0].id);
    }
  }, [initialMaterialId, materials, selectedMaterialId]);

  useEffect(() => {
    if (!selectedMaterialId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getDoubtHistory(selectedMaterialId)
      .then((res) => {
        if (!cancelled) setMessages(res.messages);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load chat history.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMaterialId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending]);

  const askQuestion = async (text: string) => {
    const trimmed = text.trim();
    if (!selectedMaterialId || trimmed.length < 3) {
      setError('Please enter a question with at least 3 characters.');
      return;
    }
    setError(null);
    setSending(true);
    setQuestion('');
    try {
      const res = await api.askDoubt(selectedMaterialId, trimmed);
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
    } catch (err) {
      setQuestion(trimmed);
      setError(err instanceof Error ? err.message : 'Could not answer your question.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askQuestion(question);
  };

  const handleClear = async () => {
    if (!selectedMaterialId) return;
    setError(null);
    try {
      await api.clearDoubtHistory(selectedMaterialId);
      setMessages([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear chat.');
    }
  };

  return (
    <div className="flex h-full flex-col gap-7">
      <DarkLiquidHero
        compact
        eyebrow="Grounded strictly in your material"
        titleSans="Doubt"
        titleScript="solver"
        subtitle="Ask any question about your notes and get a clear step-by-step explanation strictly from the selected material."
      />

      {isMedical && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-[#ff6a2b]/35 bg-[#ff6a2b]/8 px-4 py-3 text-sm text-[#6b2608]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff6a2b]" />
          <span>
            Medical &amp; Health study aid: every answer includes a reminder to <strong>verify with your textbook</strong>.
          </span>
        </div>
      )}

      {materials.length === 0 ? (
        <EmptyState
          icon={<MessageSquareText className="h-5 w-5" />}
          title="Upload study material to ask doubts"
          description="Select a saved lecture note, PDF, or image to ask step-by-step questions."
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
                onChange={setSelectedMaterialId}
                label="Answer from material"
                disabled={sending}
              />
            </div>
            {messages.length > 0 && (
              <GlassButton variant="outline" size="sm" onClick={handleClear} disabled={sending}>
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear chat</span>
              </GlassButton>
            )}
          </section>

          {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}

          <section className="glass-panel flex min-h-[460px] flex-col overflow-hidden rounded-2xl">
            <div className="flex-1 space-y-5 overflow-y-auto p-6 sm:p-8">
              {loading ? (
                <LoadingBlock message="Loading conversation..." />
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                  <h2 className="font-display text-xl font-semibold text-[#0e1030]">
                    Ask your first question
                  </h2>
                  <p className="mt-2 max-w-md text-sm text-[#545773]">
                    Choose a starting prompt or type anything from your notes below.
                  </p>
                  <div className="mt-7 grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={sending}
                        onClick={() => void askQuestion(prompt)}
                        className="rounded-xl border border-[#0e1030]/12 bg-[#f6f7fb] px-4 py-3.5 text-left text-sm font-medium text-[#0e1030] transition-colors hover:border-[#2b3cff] hover:bg-white"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) =>
                  msg.role === 'user' ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-2xl rounded-2xl rounded-br-sm bg-[#2b3cff] px-5 py-3.5 text-sm leading-relaxed text-white sm:text-[15px]">
                        {msg.content}
                      </div>
                    </div>
                  ) : (
                    <div key={msg.id} className="flex justify-start">
                      <div className="w-full max-w-3xl space-y-4 rounded-2xl rounded-bl-sm border border-[#0e1030]/10 bg-[#f6f7fb] px-6 py-5 text-sm text-[#0e1030]">
                        <p className="text-[15px] font-medium leading-relaxed text-[#0e1030]">
                          {msg.content}
                        </p>

                        {msg.steps && msg.steps.length > 0 && (
                          <ol className="space-y-3 border-t border-[#0e1030]/10 pt-4">
                            {msg.steps.map((step, sIdx) => (
                              <li key={sIdx} className="flex gap-3">
                                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0e1030] font-display text-xs font-semibold text-white tabular-nums">
                                  {sIdx + 1}
                                </span>
                                <div className="min-w-0">
                                  <p className="font-semibold text-[#0e1030]">{step.heading}</p>
                                  <p className="mt-0.5 leading-relaxed text-[#545773]">
                                    {step.explanation}
                                  </p>
                                </div>
                              </li>
                            ))}
                          </ol>
                        )}

                        {(msg.materialReference || msg.quickTip) && (
                          <div className="grid grid-cols-1 gap-4 border-t border-[#0e1030]/10 pt-4 text-xs sm:grid-cols-2">
                            {msg.materialReference && (
                              <div>
                                <p className="font-semibold text-[#2b3cff]">From your notes</p>
                                <p className="mt-1 leading-relaxed text-[#545773]">
                                  {msg.materialReference}
                                </p>
                              </div>
                            )}
                            {msg.quickTip && (
                              <div>
                                <p className="font-semibold text-[#00855f]">Quick tip</p>
                                <p className="mt-1 leading-relaxed text-[#545773]">
                                  {msg.quickTip}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                )
              )}

              {sending && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2.5 rounded-2xl border border-[#0e1030]/10 bg-[#f6f7fb] px-5 py-3 text-sm text-[#545773]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#2b3cff]" />
                    <span>Reading your notes...</span>
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-3 border-t border-[#0e1030]/10 bg-[#f6f7fb] p-4 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                value={question}
                maxLength={1500}
                disabled={sending}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a doubt about this material..."
                className="glass-input h-11 flex-1 rounded-full px-5 text-sm"
              />
              <GlassButton
                type="submit"
                variant="cobalt"
                size="md"
                disabled={sending || !question.trim()}
              >
                <Send className="h-4 w-4" />
                <span>Ask</span>
              </GlassButton>
            </form>
          </section>
        </>
      )}
    </div>
  );
}
