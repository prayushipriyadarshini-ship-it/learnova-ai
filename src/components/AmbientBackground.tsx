import { useMotion } from '../context/MotionContext';

/**
 * Clean off-white studio backdrop with clearly visible, slow-moving soft patches
 * of lilac, tangerine, and emerald light behind every page. Pauses only on hidden tab.
 */
export function AmbientBackground() {
  const { calmMode } = useMotion();

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#f6f7fb]"
    >
      {/* Large soft drifting lilac light patch */}
      <div
        className={`ambient-orb ambient-orb-lilac -left-[8vw] -top-[10vh] h-[54vw] w-[54vw] max-h-[760px] max-w-[760px] ${
          calmMode ? 'opacity-70' : ''
        }`}
        style={{
          background:
            'radial-gradient(circle, rgba(201, 191, 255, 0.72) 0%, rgba(201, 191, 255, 0.34) 45%, transparent 72%)',
        }}
      />

      {/* Large soft drifting tangerine light patch */}
      <div
        className={`ambient-orb ambient-orb-tangerine -right-[8vw] top-[6vh] h-[48vw] w-[48vw] max-h-[680px] max-w-[680px] ${
          calmMode ? 'opacity-65' : ''
        }`}
        style={{
          background:
            'radial-gradient(circle, rgba(255, 106, 43, 0.34) 0%, rgba(255, 106, 43, 0.14) 48%, transparent 74%)',
        }}
      />

      {/* Large soft drifting emerald light patch */}
      <div
        className={`ambient-orb ambient-orb-emerald -bottom-[14vh] left-[16vw] h-[50vw] w-[50vw] max-h-[700px] max-w-[700px] ${
          calmMode ? 'opacity-65' : ''
        }`}
        style={{
          background:
            'radial-gradient(circle, rgba(0, 168, 120, 0.34) 0%, rgba(0, 168, 120, 0.13) 48%, transparent 74%)',
        }}
      />

      {/* Subtle cobalt anchor wash */}
      <div
        className={`ambient-orb ambient-orb-cobalt -bottom-[12vh] -right-[6vw] h-[42vw] w-[42vw] max-h-[580px] max-w-[580px] ${
          calmMode ? 'opacity-55' : ''
        }`}
        style={{
          background:
            'radial-gradient(circle, rgba(43, 60, 255, 0.24) 0%, rgba(43, 60, 255, 0.08) 48%, transparent 74%)',
        }}
      />

      {/* Crisp hairline architectural grid sitting cleanly above the light patches */}
      <div className="studio-grid-bg absolute inset-0" />

      {/* Subtle moving edge light accent on study pages while content stays steady */}
      {calmMode && (
        <div
          className="study-edge-glow absolute inset-x-0 top-0 h-[3px]"
          style={{
            background:
              'linear-gradient(90deg, rgba(43,60,255,0) 0%, #2b3cff 24%, #00a878 50%, #e8366f 76%, rgba(255,106,43,0) 100%)',
          }}
        />
      )}
    </div>
  );
}
