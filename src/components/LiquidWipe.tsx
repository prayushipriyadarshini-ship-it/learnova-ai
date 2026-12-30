import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { useMotion } from '../context/MotionContext';

/** Subtle slow cobalt-emerald-lilac-raspberry sheen sweep on page changes */
export function LiquidWipe({ pageKey }: { pageKey: string }) {
  const { reducedMotion } = useMotion();
  const [wipeId, setWipeId] = useState(0);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (!mounted) {
      setMounted(true);
      return;
    }
    setWipeId((id) => id + 1);
  }, [pageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (wipeId === 0) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
      <AnimatePresence>
        <motion.div
          key={wipeId}
          initial={{ x: '-110%', opacity: reducedMotion ? 0.08 : 0.14 }}
          animate={{ x: '110%', opacity: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.9 : 0.72, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-y-0 w-[52vw] min-w-[320px]"
          style={{
            background:
              'linear-gradient(90deg, rgba(43,60,255,0) 0%, rgba(43,60,255,0.58) 38%, rgba(0,168,120,0.34) 62%, rgba(232,54,111,0.28) 80%, rgba(201,191,255,0) 100%)',
          }}
        />
      </AnimatePresence>
    </div>
  );
}
