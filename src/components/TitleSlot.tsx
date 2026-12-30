import { useMotion } from '../context/MotionContext';
import { HeroRibbonStage } from '../three/HeroRibbonStage';

/**
 * Hero centerpiece mounting the single R3F iridescent glass ribbon
 * weaving in front of and behind huge 3D "Learnova AI" Clash Display type.
 */
export function TitleSlot({
  variant,
  className = '',
}: {
  variant: 'signin' | 'dashboard';
  className?: string;
}) {
  const { reducedMotion, tabHidden, pointerRef } = useMotion();
  const heightClass =
    variant === 'signin'
      ? 'h-[260px] sm:h-[340px] lg:h-[400px]'
      : 'h-[210px] sm:h-[260px] lg:h-[300px]';

  return (
    <div className={`w-full ${className}`}>
      <HeroRibbonStage
        pointerRef={pointerRef}
        reducedMotion={reducedMotion}
        tabHidden={tabHidden}
        heightClass={heightClass}
      />
    </div>
  );
}
