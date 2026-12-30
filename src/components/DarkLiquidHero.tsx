import React from 'react';

interface DarkLiquidHeroProps {
  eyebrow?: string;
  titleSans: string;
  titleScript?: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  children?: React.ReactNode;
  compact?: boolean;
  className?: string;
}

const SPARKLES = [
  { top: '18%', left: '12%', size: 4, delay: '0s', dur: '3.6s' },
  { top: '28%', left: '84%', size: 5, delay: '1.1s', dur: '4.2s' },
  { top: '62%', left: '24%', size: 3, delay: '0.6s', dur: '3.9s' },
  { top: '42%', left: '72%', size: 3.5, delay: '1.8s', dur: '4.5s' },
  { top: '76%', left: '90%', size: 4, delay: '0.3s', dur: '3.4s' },
  { top: '16%', left: '54%', size: 3, delay: '2.2s', dur: '4.1s' },
];

export const DarkLiquidHero: React.FC<DarkLiquidHeroProps> = ({
  eyebrow,
  titleSans,
  titleScript,
  subtitle,
  rightSlot,
  children,
  compact = false,
  className = '',
}) => {
  return (
    <section
      className={`dark-liquid-hero relative overflow-hidden rounded-[28px] border border-white/10 text-white ${
        compact ? 'px-6 py-6 sm:px-8 sm:py-7' : 'px-6 py-8 sm:px-10 sm:py-10'
      } ${className}`}
    >
      {/* Flowing violet, rose, and peach liquid waves */}
      <div className="liquid-wave liquid-wave-violet" aria-hidden="true" />
      <div className="liquid-wave liquid-wave-rose" aria-hidden="true" />
      <div className="liquid-wave liquid-wave-peach" aria-hidden="true" />

      {/* Subtle architectural noise/sheen */}
      <div className="dark-hero-grain" aria-hidden="true" />

      {/* Delicate floating sparkles */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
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

      <div className="relative z-10 flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            {eyebrow && (
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#ffb088] mb-2">
                {eyebrow}
              </p>
            )}
            <h1
              className={`font-display font-semibold tracking-[-0.03em] text-white leading-[1.06] ${
                compact ? 'text-2xl sm:text-3xl' : 'text-3xl sm:text-5xl'
              }`}
            >
              <span>{titleSans}</span>
              {titleScript && (
                <>
                  {' '}
                  <span className="font-script font-normal text-[#ffd2be] tracking-normal text-[1.22em] leading-none inline-block">
                    {titleScript}
                  </span>
                </>
              )}
            </h1>
            {subtitle && (
              <p className="mt-2.5 text-sm sm:text-base text-white/76 max-w-2xl leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
          {rightSlot && <div className="shrink-0">{rightSlot}</div>}
        </div>
        {children}
      </div>
    </section>
  );
};
