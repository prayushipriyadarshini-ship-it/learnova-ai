import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from 'react';

export interface PointerState {
  /** Normalized 0..1 coordinates (origin bottom-left for GLSL) */
  x: number;
  y: number;
  /** Subtle radial ripple origin & timestamp */
  rippleX: number;
  rippleY: number;
  rippleTime: number;
}

interface MotionContextValue {
  /** True when the OS requests reduced motion (still animates, just slower & smaller) */
  reducedMotion: boolean;
  /** True on focused study pages where questions & notes stay steady */
  calmMode: boolean;
  setCalmMode: (calm: boolean) => void;
  showHeroBlobs: boolean;
  setShowHeroBlobs: (show: boolean) => void;
  /** True only when the browser tab is hidden (pauses animations to save battery) */
  tabHidden: boolean;
  pointerRef: MutableRefObject<PointerState>;
  triggerRipple: (clientX?: number, clientY?: number) => void;
}

const MotionContext = createContext<MotionContextValue | null>(null);

export function MotionProvider({ children }: { children: ReactNode }) {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const [calmMode, setCalmMode] = useState(false);
  const [showHeroBlobs, setShowHeroBlobs] = useState(true);
  const [tabHidden, setTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );

  const pointerRef = useRef<PointerState>({
    x: 0.5,
    y: 0.5,
    rippleX: 0.5,
    rippleY: 0.5,
    rippleTime: -10,
  });

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.tabHidden = tabHidden ? 'true' : 'false';
  }, [tabHidden]);

  useEffect(() => {
    try {
      window.localStorage.removeItem('learnova_animations');
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = reducedMotion ? 'true' : 'false';
  }, [reducedMotion]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const p = pointerRef.current;
      p.x = Math.min(1, Math.max(0, e.clientX / w));
      p.y = Math.min(1, Math.max(0, 1 - e.clientY / h));
    };

    const onPointerDown = (e: PointerEvent) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const p = pointerRef.current;
      p.rippleX = Math.min(1, Math.max(0, e.clientX / w));
      p.rippleY = Math.min(1, Math.max(0, 1 - e.clientY / h));
      p.rippleTime = performance.now() * 0.001;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  const triggerRipple = useCallback((clientX?: number, clientY?: number) => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const p = pointerRef.current;
    p.rippleX = clientX !== undefined ? Math.min(1, Math.max(0, clientX / w)) : 0.5;
    p.rippleY = clientY !== undefined ? Math.min(1, Math.max(0, 1 - clientY / h)) : 0.5;
    p.rippleTime = performance.now() * 0.001;
  }, []);

  const value = useMemo<MotionContextValue>(
    () => ({
      reducedMotion,
      calmMode,
      setCalmMode,
      showHeroBlobs,
      setShowHeroBlobs,
      tabHidden,
      pointerRef,
      triggerRipple,
    }),
    [reducedMotion, calmMode, showHeroBlobs, tabHidden, triggerRipple]
  );

  return <MotionContext.Provider value={value}>{children}</MotionContext.Provider>;
}

export function useMotion() {
  const ctx = useContext(MotionContext);
  if (!ctx) {
    throw new Error('useMotion must be used inside MotionProvider');
  }
  return ctx;
}
