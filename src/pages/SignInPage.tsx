import React from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowRight, BookOpen, Brain, GraduationCap, Loader2, ShieldCheck, Trophy } from 'lucide-react';
import { SoundToggle } from '../components/SoundToggle';
import { useAuth } from '../context/AuthContext';
import { useMotion } from '../context/MotionContext';
import { playOptionClick } from '../lib/sound';
import { HeroRibbonStage } from '../three/HeroRibbonStage';

const SPARKLES = [
  { top: '12%', left: '8%', size: 4, delay: '0s', dur: '3.6s' },
  { top: '22%', left: '92%', size: 5, delay: '1.2s', dur: '4.4s' },
  { top: '48%', left: '5%', size: 3, delay: '0.7s', dur: '3.8s' },
  { top: '70%', left: '16%', size: 4, delay: '1.9s', dur: '4.1s' },
  { top: '64%', left: '86%', size: 4, delay: '0.4s', dur: '3.7s' },
  { top: '86%', left: '48%', size: 3, delay: '2.1s', dur: '4.5s' },
  { top: '16%', left: '44%', size: 3, delay: '1.4s', dur: '3.9s' },
];

export const SignInPage: React.FC = () => {
  const { signInWithGoogle, signingIn, authError, clearAuthError } = useAuth();
  const { pointerRef, reducedMotion, tabHidden } = useMotion();

  const handleGoogle = async () => {
    playOptionClick();
    clearAuthError();
    await signInWithGoogle();
  };

  return (
    <div className="dark-liquid-hero relative min-h-screen w-full overflow-x-hidden text-white flex flex-col">
      {/* Flowing violet, rose, and peach liquid waves */}
      <div className="liquid-wave liquid-wave-violet" aria-hidden="true" />
      <div className="liquid-wave liquid-wave-rose" aria-hidden="true" />
      <div className="liquid-wave liquid-wave-peach" aria-hidden="true" />
      <div className="dark-hero-grain" aria-hidden="true" />

      {/* Sparkles */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {SPARKLES.map((s, idx) => (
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

      {/* Top Navigation */}
      <header className="relative z-10 w-full max-w-7xl mx-auto px-6 sm:px-10 pt-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-full bg-white text-[#080712] flex items-center justify-center font-display font-bold text-sm shadow-lg">
            L
          </div>
          <span className="font-display font-semibold tracking-tight text-white text-lg">
            Learnova AI
          </span>
        </div>
        <SoundToggle dark />
      </header>

      {/* Hero Centerpiece */}
      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-6 sm:px-10 py-8 flex flex-col items-center justify-center">
        <div className="w-full -mt-4 -mb-6 sm:-mb-10">
          <HeroRibbonStage
            pointerRef={pointerRef}
            reducedMotion={reducedMotion}
            tabHidden={tabHidden}
            dark
            heightClass="h-[220px] sm:h-[290px] lg:h-[330px]"
          />
        </div>

        <motion.div
          initial={{ opacity: 0, y: reducedMotion ? 8 : 22 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
          className="text-center max-w-3xl mx-auto mb-8"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#ffb088] mb-3">
            Built for laptops · Responsive everywhere
          </p>
          <h2 className="font-display text-3xl sm:text-5xl font-semibold tracking-[-0.03em] leading-[1.08] text-white">
            Turn every lecture into{' '}
            <span className="font-script font-normal text-[#ffd2be] text-[1.28em] leading-none">
              quiet mastery
            </span>
          </h2>
          <p className="mt-3 text-sm sm:text-base text-white/75 max-w-xl mx-auto leading-relaxed">
            Upload your syllabus, PDFs, or notes for quizzes, 3D flashcards, step-by-step doubt solving, mind maps, exam plans, skill tracks, and live leaderboards.
          </p>
        </motion.div>

        {/* Frosted Textured Glass Sign-In Card */}
        <motion.div
          initial={{ opacity: 0, y: reducedMotion ? 8 : 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.75, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          className="dark-glass-card w-full max-w-md rounded-[28px] p-7 sm:p-8"
        >
          <div className="mb-5">
            <h3 className="font-display text-xl font-semibold text-white">
              Step inside your study studio
            </h3>
            <p className="mt-1 text-sm text-white/70">
              Sign in securely with Google. Every learner keeps only their own notes, progress, and rank.
            </p>
          </div>

          {authError && (
            <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-[#e8366f]/45 bg-[#e8366f]/15 px-3.5 py-3 text-xs text-white/95">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#ff8aa9]" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogle}
            disabled={signingIn}
            className="w-full h-12 rounded-full bg-white text-[#0e1030] hover:bg-[#ffd2be] transition-colors font-semibold text-sm flex items-center justify-center gap-3 shadow-lg cursor-pointer disabled:opacity-60"
          >
            {signingIn ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Connecting to Google...</span>
              </>
            ) : (
              <>
                <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Continue with Google</span>
                <ArrowRight className="w-4 h-4 ml-0.5" />
              </>
            )}
          </button>

          <div className="mt-5 flex items-center gap-2 text-[11px] text-white/60 justify-center">
            <ShieldCheck className="w-3.5 h-3.5 text-[#8fe3d6]" />
            <span>Verified server-side · Nicknames only on leaderboards</span>
          </div>
        </motion.div>

        {/* Grounded capability strip */}
        <div className="mt-10 grid grid-cols-2 sm:grid-cols-4 gap-3 w-full max-w-4xl">
          {[
            { icon: GraduationCap, title: 'College Spaces', desc: 'My Course, Skills & Learn Ahead' },
            { icon: BookOpen, title: 'Upload Anything', desc: 'PDF, TXT, images or notes' },
            { icon: Brain, title: 'AI Practice', desc: 'Quizzes, flashcards & mind maps' },
            { icon: Trophy, title: 'Fair Rankings', desc: '10 pts first try, nicknames only' },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="dark-glass-card rounded-2xl p-4 flex flex-col gap-1.5"
              >
                <Icon className="w-4 h-4 text-[#ffd2be]" />
                <p className="font-display font-medium text-sm text-white">{item.title}</p>
                <p className="text-xs text-white/65 leading-snug">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
};
