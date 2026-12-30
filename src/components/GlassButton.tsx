import { motion, useMotionValue, useSpring } from 'framer-motion';
import {
  useCallback,
  useId,
  useMemo,
  useRef,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useMotion } from '../context/MotionContext';

export type GlassButtonVariant =
  | 'primary'
  | 'aqua'
  | 'pink'
  | 'yellow'
  | 'violet'
  | 'glass'
  | 'danger'
  | 'cobalt'
  | 'dark'
  | 'tangerine'
  | 'lilac'
  | 'emerald'
  | 'raspberry'
  | 'outline';
export type GlassButtonSize = 'sm' | 'md' | 'lg';

interface GlassButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: GlassButtonVariant;
  size?: GlassButtonSize;
  /** Disable gentle idle floating if button sits beside reading text */
  steady?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<GlassButtonVariant, string> = {
  primary: 'btn-studio-primary',
  cobalt: 'btn-studio-primary',
  aqua: 'btn-studio-dark',
  dark: 'btn-studio-dark',
  pink: 'btn-studio-accent',
  tangerine: 'btn-studio-accent',
  yellow: 'btn-studio-lilac',
  lilac: 'btn-studio-lilac',
  violet: 'btn-studio-primary',
  emerald: 'btn-studio-emerald',
  raspberry: 'btn-studio-raspberry',
  glass: 'btn-studio-outline',
  outline: 'btn-studio-outline',
  danger: 'btn-studio-danger',
};

const SIZE_CLASSES: Record<GlassButtonSize, string> = {
  sm: 'px-4 py-2 text-xs min-h-[36px]',
  md: 'px-5 py-2.5 text-sm min-h-[42px]',
  lg: 'px-7 py-3.5 text-sm min-h-[48px]',
};

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 1000;
}

/**
 * Solid, sharp, pill-shaped studio button with gentle varied floating
 * and smooth magnetic hover (zero bounce).
 */
export function GlassButton({
  variant = 'primary',
  size = 'md',
  steady = false,
  className = '',
  style,
  children,
  onClick,
  onMouseMove,
  onMouseLeave,
  type = 'button',
  disabled,
  ...props
}: GlassButtonProps) {
  const { reducedMotion } = useMotion();
  const ref = useRef<HTMLButtonElement>(null);
  const id = useId();

  // Unique gentle float timing per button instance so buttons breathe out of phase
  const floatVars = useMemo(() => {
    const seed = hashSeed(id);
    const dur = 5.8 + (seed % 32) / 10; // 5.8s .. 9.0s
    const delay = -((seed * 17) % 70) / 10; // negative phase offset so motion is active immediately
    return {
      '--btn-float-dur': `${dur.toFixed(1)}s`,
      '--btn-float-delay': `${delay.toFixed(1)}s`,
    } as CSSProperties;
  }, [id]);

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  // Critically damped spring — smooth magnetic pull with zero bounce
  const springX = useSpring(rawX, { stiffness: 190, damping: 28, mass: 0.6 });
  const springY = useSpring(rawY, { stiffness: 190, damping: 28, mass: 0.6 });

  const handleMove = useCallback(
    (e: MouseEvent<HTMLButtonElement>) => {
      if (!disabled && ref.current) {
        const rect = ref.current.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const pull = reducedMotion ? 0.45 : 1;
        rawX.set(Math.max(-7 * pull, Math.min(7 * pull, (e.clientX - cx) * 0.16 * pull)));
        rawY.set(Math.max(-5 * pull, Math.min(5 * pull, (e.clientY - cy) * 0.2 * pull)));
      }
      onMouseMove?.(e);
    },
    [disabled, onMouseMove, rawX, rawY, reducedMotion]
  );

  const handleLeave = useCallback(
    (e: MouseEvent<HTMLButtonElement>) => {
      rawX.set(0);
      rawY.set(0);
      onMouseLeave?.(e);
    },
    [onMouseLeave, rawX, rawY]
  );

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={disabled}
      onClick={onClick}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{
        ...floatVars,
        ...style,
        x: springX,
        y: springY,
      }}
      className={`btn-studio ${!steady && !disabled ? 'btn-float' : ''} ${
        VARIANT_CLASSES[variant]
      } ${SIZE_CLASSES[size]} ${className}`}
      {...(props as object)}
    >
      <span className="inline-flex items-center justify-center gap-2 whitespace-nowrap">
        {children}
      </span>
    </motion.button>
  );
}
