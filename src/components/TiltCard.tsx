import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
} from 'framer-motion';
import { useId, useMemo, useRef, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { useMotion } from '../context/MotionContext';

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 1000;
}

export function TiltCard({
  children,
  className = '',
  style,
  maxTilt = 3.2,
  glowColor = 'rgba(201, 191, 255, 0.24)',
  as = 'div',
  plain = false,
  noFloat = false,
  floatDuration,
  floatDelay,
  floatAlt,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  maxTilt?: number;
  glowColor?: string;
  as?: 'div' | 'section' | 'article';
  plain?: boolean;
  noFloat?: boolean;
  /** Optional explicit float duration (seconds) so sibling cards clearly drift out of sync */
  floatDuration?: number;
  /** Optional explicit float phase delay (negative seconds) */
  floatDelay?: number;
  floatAlt?: boolean;
  onClick?: () => void;
}) {
  const { reducedMotion, calmMode } = useMotion();
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  // Gentle independent floating phase per card (uses CSS `translate` so `transform` handles 3D tilt cleanly)
  const { floatClass, floatStyle } = useMemo(() => {
    const seed = hashSeed(id);
    const dur = floatDuration ?? 5.2 + (seed % 26) / 10; // 5.2s .. 7.8s
    const delay = floatDelay ?? -((seed * 13) % 65) / 10;
    return {
      floatClass: (floatAlt ?? seed % 2 === 1) ? 'studio-float-alt' : 'studio-float',
      floatStyle: {
        '--float-dur': `${dur.toFixed(1)}s`,
        '--float-delay': `${delay.toFixed(1)}s`,
      } as CSSProperties,
    };
  }, [id, floatDuration, floatDelay, floatAlt]);

  const rawRotateX = useMotionValue(0);
  const rawRotateY = useMotionValue(0);
  const rawGlowX = useMotionValue(50);
  const rawGlowY = useMotionValue(50);
  const rawGlowOpacity = useMotionValue(0);

  // Critically damped smooth studio spring (no overshoot or wobble)
  const springCfg = { stiffness: 160, damping: 28, mass: 0.9 };
  const rotateX = useSpring(rawRotateX, springCfg);
  const rotateY = useSpring(rawRotateY, springCfg);
  const glowX = useSpring(rawGlowX, springCfg);
  const glowY = useSpring(rawGlowY, springCfg);
  const glowOpacity = useSpring(rawGlowOpacity, { stiffness: 140, damping: 26 });

  const lightingBg = useMotionTemplate`radial-gradient(420px circle at ${glowX}% ${glowY}%, ${glowColor}, transparent 68%)`;

  const shouldFloat = !noFloat && !calmMode;

  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(1, rect.width);
    const py = (e.clientY - rect.top) / Math.max(1, rect.height);
    const tiltFactor = reducedMotion ? 0.35 : 1;
    rawRotateX.set((0.5 - py) * maxTilt * 2 * tiltFactor);
    rawRotateY.set((px - 0.5) * maxTilt * 2 * tiltFactor);
    rawGlowX.set(px * 100);
    rawGlowY.set(py * 100);
    rawGlowOpacity.set(1);
  };

  const handleLeave = () => {
    rawRotateX.set(0);
    rawRotateY.set(0);
    rawGlowOpacity.set(0);
  };

  const MotionTag =
    as === 'section' ? motion.section : as === 'article' ? motion.article : motion.div;

  return (
    <MotionTag
      ref={ref}
      onClick={onClick}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{
        ...(shouldFloat ? floatStyle : undefined),
        ...style,
        rotateX,
        rotateY,
        transformPerspective: 1200,
        transformStyle: 'preserve-3d',
      }}
      className={`${plain ? '' : 'glass-panel'} ${
        shouldFloat ? floatClass : ''
      } relative overflow-hidden ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      <motion.div
        aria-hidden="true"
        style={{
          background: lightingBg,
          opacity: glowOpacity,
        }}
        className="pointer-events-none absolute inset-0 z-0 rounded-[inherit]"
      />
      <div className="relative z-10 h-full">{children}</div>
    </MotionTag>
  );
}
