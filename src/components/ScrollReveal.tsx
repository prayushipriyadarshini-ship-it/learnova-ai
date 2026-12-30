import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { useMotion } from '../context/MotionContext';

/**
 * Sections slide in smoothly with unmistakable 3D perspective depth on scroll.
 * Under reduced motion, uses smaller, slower movements with no large tilt/zoom.
 */
export function ScrollReveal({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const { reducedMotion } = useMotion();

  return (
    <motion.div
      initial={{
        opacity: 0,
        y: reducedMotion ? 14 : 46,
        rotateX: reducedMotion ? 2 : 12,
        scale: reducedMotion ? 0.985 : 0.955,
      }}
      whileInView={{
        opacity: 1,
        y: 0,
        rotateX: 0,
        scale: 1,
      }}
      viewport={{ once: true, amount: 0.06 }}
      transition={{
        duration: reducedMotion ? 1.05 : 0.85,
        delay,
        ease: [0.22, 1, 0.36, 1],
      }}
      style={{
        transformPerspective: 1100,
        transformOrigin: 'center top',
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
