import { ArrowRight, Check, Copy, Loader2, Trophy, Zap } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { GlassButton } from '../components/GlassButton';
import { ScrollReveal } from '../components/ScrollReveal';
import { EmptyState, ErrorNotice, LoadingBlock } from '../components/StateViews';
import { api } from '../lib/api';
import { playOptionClick } from '../lib/sound';
import type { LeaderboardEntry, LeaderboardResponse, UserProfile } from '../shared/types';

type LeaderboardTab = 'global' | 'branch' | 'skills' | 'weekly';

function PodiumStep({
  place,
  player,
}: {
  place: 1 | 2 | 3;
  player: LeaderboardEntry | null;
}) {
  const styles =
    place === 1
      ? {
          height: 'h-44',
          bg: 'bg-[#2b3cff] text-white',
          sub: 'text-white/75',
        }
      : place === 2
      ? {
          height: 'h-32',
          bg: 'bg-[#00a878] text-white',
          sub: 'text-white/85',
        }
      : {
          height: 'h-24',
          bg: 'bg-[#e8366f] text-white',
          sub: 'text-white/85',
        };

  return (
    <div className="flex flex-1 flex-col items-center justify-end">
      <div className="mb-3 text-center">
        <p className="max-w-[140px] truncate font-display text-sm font-semibold text-[#0e1030] sm:text-base">
          {player ? player.displayName : 'Open spot'}
        </p>
        <p className="mt-0.5 text-xs text-[#545773] tabular-nums">
          {player ? `${player.points.toLocaleString()} pts` : 'Take a quiz'}
        </p>
      </div>
      <div
        className={`flex ${styles.height} w-full max-w-[190px] flex-col items-center justify-between rounded-t-xl p-5 ${styles.bg}`}
      >
        <span className="font-display text-2xl font-semibold tabular-nums">0{place}</span>
        {player && (
          <span className={`text-[11px] font-medium tabular-nums ${styles.sub}`}>
            {player.quizzesCompleted > 0 ? `${player.averageAccuracy}% accuracy` : 'Ranked'}
          </span>
        )}
      </div>
    </div>
  );
}

function StandingsTable({
  players,
  emptyText,
  pointLabel = 'Points',
}: {
  players: LeaderboardEntry[];
  emptyText: string;
  pointLabel?: string;
}) {
  if (players.length === 0) {
    return <p className="py-4 text-sm text-[#545773]">{emptyText}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[460px] text-left text-sm">
        <thead>
          <tr className="border-b border-[#0e1030]/14 text-xs font-medium text-[#545773]">
            <th className="pb-3 font-medium">Rank</th>
            <th className="pb-3 font-medium">Player</th>
            <th className="pb-3 text-right font-medium">Attempts</th>
            <th className="pb-3 text-right font-medium">Accuracy</th>
            <th className="pb-3 text-right font-medium">{pointLabel}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#0e1030]/10">
          {players.map((player) => (
            <tr
              key={player.userId}
              className={
                player.isCurrentUser ? 'bg-[#c9bfff]/25' : 'hover:bg-[#0e1030]/[0.02]'
              }
            >
              <td className="py-4 pr-4 font-display text-sm font-semibold text-[#2b3cff] tabular-nums">
                #{player.rank}
              </td>
              <td className="py-4 pr-4">
                <span className="font-semibold text-[#0e1030]">{player.displayName}</span>
                {player.isCurrentUser && (
                  <span className="ml-2 text-xs font-medium text-[#2b3cff]">(You)</span>
                )}
                {player.branch && (
                  <span className="mt-0.5 block text-[11px] text-[#545773]">
                    {player.branch}
                    {player.semester ? ` · ${player.semester}` : ''}
                  </span>
                )}
              </td>
              <td className="py-4 pr-4 text-right text-[#545773] tabular-nums">
                {player.quizzesCompleted}
              </td>
              <td className="py-4 pr-4 text-right font-medium text-[#00855f] tabular-nums">
                {player.quizzesCompleted > 0 ? `${player.averageAccuracy}%` : '—'}
              </td>
              <td className="py-4 text-right font-display text-base font-semibold text-[#0e1030] tabular-nums">
                {player.points.toLocaleString()}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LeaderboardPage({
  user,
  onLaunchChallenge,
}: {
  user: UserProfile;
  onLaunchChallenge: (code: string) => void;
}) {
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [tab, setTab] = useState<LeaderboardTab>('global');
  const [creatingWeekly, setCreatingWeekly] = useState(false);

  const loadLeaderboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getLeaderboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load leaderboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard]);

  const handleJoin = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim().toUpperCase();
    if (!cleaned) {
      setError('Enter a challenge code to start.');
      return;
    }
    playOptionClick();
    onLaunchChallenge(cleaned);
  };

  const handleLaunchWeekly = async () => {
    setError(null);
    setCreatingWeekly(true);
    playOptionClick();
    try {
      const res = await api.ensureWeeklyChallenge();
      if (res.code) {
        onLaunchChallenge(res.code);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the weekly challenge.');
    } finally {
      setCreatingWeekly(false);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const isCollege = user.learnerType === 'college';
  const activePlayers: LeaderboardEntry[] =
    tab === 'branch'
      ? data?.branchPlayers ?? []
      : tab === 'skills'
      ? data?.skillPlayers ?? []
      : tab === 'weekly'
      ? data?.weeklyChallenge?.topPlayers ?? []
      : data?.topPlayers ?? [];

  const activeRank =
    tab === 'branch'
      ? data?.currentUserBranchRank ?? null
      : tab === 'skills'
      ? data?.currentUserSkillRank ?? null
      : tab === 'weekly'
      ? data?.weeklyChallenge?.topPlayers.find((p) => p.isCurrentUser) ?? null
      : data?.currentUserRank ?? null;

  const first = activePlayers[0] ?? null;
  const second = activePlayers[1] ?? null;
  const third = activePlayers[2] ?? null;

  const tabs: Array<{ id: LeaderboardTab; label: string }> = isCollege
    ? [
        { id: 'global', label: 'Global' },
        { id: 'branch', label: 'Branch' },
        { id: 'skills', label: 'Skills' },
        { id: 'weekly', label: 'Weekly challenge' },
      ]
    : [{ id: 'global', label: 'Global' }];

  return (
    <div className="space-y-8">
      <DarkLiquidHero
        compact
        eyebrow="Nicknames only · Never email"
        titleSans="Leader"
        titleScript="board"
        subtitle="10 points per right answer on your first attempt only, graded strictly on the server. Compete globally or with your branch."
        rightSlot={
          <form onSubmit={handleJoin} className="flex w-full gap-2 sm:w-auto">
            <input
              type="text"
              aria-label="Enter challenge code"
              maxLength={10}
              value={codeInput}
              onChange={(e) => {
                setCodeInput(e.target.value.toUpperCase());
                if (error) setError(null);
              }}
              placeholder="Code e.g. LRN4K9"
              className="h-10 w-full min-w-[148px] rounded-full border border-white/22 bg-white/12 px-4 font-mono text-xs tracking-widest text-white uppercase placeholder:text-white/55 focus:border-[#ffd2be] focus:outline-none sm:w-40"
            />
            <button
              type="submit"
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#0e1030] transition-colors hover:bg-[#ffd2be]"
            >
              <span>Play</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </form>
        }
      />

      {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}

      {isCollege && (
        <div className="flex flex-wrap gap-2">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                playOptionClick();
                setTab(item.id);
              }}
              className={`h-10 rounded-full px-5 text-xs font-semibold transition-colors ${
                tab === item.id
                  ? 'bg-[#2b3cff] text-white'
                  : 'border border-[#0e1030]/12 bg-white text-[#545773] hover:border-[#2b3cff] hover:text-[#0e1030]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <LoadingBlock message="Loading leaderboard..." />
      ) : !data ? (
        <EmptyState
          icon={<Trophy className="h-5 w-5" />}
          title="Unable to load standings"
          description="Please refresh the page to try again."
        />
      ) : (
        <>
          {tab === 'weekly' && isCollege && (
            <section className="flex flex-col justify-between gap-5 rounded-2xl bg-[#0e1030] p-7 text-white sm:flex-row sm:items-center">
              <div className="space-y-1.5">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#ffd2be]">
                  <Zap className="h-3.5 w-3.5" />
                  <span>
                    {data.weeklyChallenge?.weekKey || 'This week'} · AI practice
                  </span>
                </p>
                <h2 className="font-display text-2xl font-semibold">
                  {user.branch || 'General'} · {user.semester || 'Current Semester'} Challenge
                </h2>
                <p className="text-sm text-white/75">
                  {data.weeklyChallenge?.code
                    ? `Challenge code ${data.weeklyChallenge.code} · ${data.weeklyChallenge.questionCount} questions. ${
                        data.weeklyChallenge.attemptedByMe
                          ? `Your first score: ${data.weeklyChallenge.myFirstScore}/${data.weeklyChallenge.questionCount}.`
                          : 'First attempt counts toward weekly standings.'
                      }`
                    : 'Generate this week’s branch & semester challenge quiz to kick off the standings.'}
                </p>
              </div>
              <GlassButton
                variant="lilac"
                size="md"
                disabled={creatingWeekly}
                onClick={handleLaunchWeekly}
                className="shrink-0"
              >
                {creatingWeekly ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Preparing...</span>
                  </>
                ) : (
                  <span>
                    {data.weeklyChallenge?.attemptedByMe
                      ? 'Retake challenge'
                      : data.weeklyChallenge?.code
                      ? 'Take weekly challenge'
                      : 'Start weekly challenge'}
                  </span>
                )}
              </GlassButton>
            </section>
          )}

          <ScrollReveal>
            <section className="glass-panel rounded-2xl px-6 pt-8 sm:px-10">
              <div className="mb-8 flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="font-display text-xl font-semibold text-[#0e1030]">
                  {tab === 'branch'
                    ? `${user.branch || 'Branch'} top three`
                    : tab === 'skills'
                    ? 'Skill track leaders'
                    : tab === 'weekly'
                    ? 'Weekly podium'
                    : 'Top three'}
                </h2>
                {activeRank ? (
                  <span className="text-xs font-medium text-[#00855f] tabular-nums">
                    Your rank: #{activeRank.rank} ({activeRank.points.toLocaleString()} pts)
                  </span>
                ) : (
                  <span className="text-xs text-[#545773]">
                    {tab === 'skills'
                      ? 'Take a skill level test to get ranked'
                      : tab === 'weekly'
                      ? 'Take this week’s challenge to get ranked'
                      : 'Take a quiz to get ranked'}
                  </span>
                )}
              </div>

              {activePlayers.length === 0 ? (
                <div className="border-t border-[#0e1030]/10 py-14 text-center">
                  <p className="font-display text-lg font-semibold text-[#0e1030]">No rankings yet</p>
                  <p className="mt-1.5 text-sm text-[#545773]">
                    {tab === 'skills'
                      ? 'Complete a level test in Explore Skills to claim the first spot.'
                      : tab === 'weekly'
                      ? 'Complete this week’s branch & semester challenge to claim the first spot.'
                      : 'Complete a quiz to claim the first position.'}
                  </p>
                </div>
              ) : (
                <div className="mx-auto flex max-w-2xl items-end justify-center gap-4 border-b border-[#0e1030]/12 sm:gap-8">
                  <PodiumStep place={2} player={second} />
                  <PodiumStep place={1} player={first} />
                  <PodiumStep place={3} player={third} />
                </div>
              )}
            </section>
          </ScrollReveal>

          <ScrollReveal delay={0.08} className="grid grid-cols-1 gap-8 xl:grid-cols-12">
            <section className="xl:col-span-7">
              <h2 className="mb-5 font-display text-xl font-semibold text-[#0e1030]">
                {tab === 'branch'
                  ? 'Branch standings'
                  : tab === 'skills'
                  ? 'Skill standings'
                  : tab === 'weekly'
                  ? 'Weekly standings'
                  : 'Top 10 players'}
              </h2>
              <StandingsTable
                players={activePlayers}
                pointLabel={tab === 'skills' ? 'Skill pts' : 'Points'}
                emptyText={
                  tab === 'skills'
                    ? 'No skill rankings yet. Take a diagnostic test in Explore Skills.'
                    : tab === 'weekly'
                    ? 'No weekly challenge attempts yet.'
                    : 'No rankings yet.'
                }
              />
            </section>

            <section className="xl:col-span-5">
              <h2 className="mb-5 font-display text-xl font-semibold text-[#0e1030]">
                Recent challenges
              </h2>
              {data.recentChallenges.length === 0 ? (
                <p className="text-sm leading-relaxed text-[#545773]">
                  No quiz challenges exist yet. Generate a quiz from your materials to create the
                  first shareable challenge code.
                </p>
              ) : (
                <div className="divide-y divide-[#0e1030]/10 border-t border-[#0e1030]/10">
                  {data.recentChallenges.map((ch) => (
                    <div
                      key={ch.code}
                      className="flex items-center justify-between gap-4 py-4"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#0e1030]">{ch.title}</p>
                        <p className="mt-0.5 truncate text-xs text-[#545773] capitalize tabular-nums">
                          By {ch.creatorName} · {ch.difficulty} · {ch.questionCount} Qs
                          {ch.isWeekly ? ' · Weekly' : ''}
                        </p>
                        <button
                          type="button"
                          onClick={() => void copyCode(ch.code)}
                          className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs font-medium tracking-wider text-[#2b3cff] hover:text-[#0e1030]"
                        >
                          <span>{ch.code}</span>
                          {copiedCode === ch.code ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3 opacity-60" />
                          )}
                        </button>
                      </div>

                      <GlassButton
                        variant={ch.attemptedByMe ? 'outline' : 'cobalt'}
                        size="sm"
                        onClick={() => {
                          playOptionClick();
                          onLaunchChallenge(ch.code);
                        }}
                      >
                        {ch.attemptedByMe ? 'Retake' : 'Join'}
                      </GlassButton>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </ScrollReveal>
        </>
      )}
    </div>
  );
}
