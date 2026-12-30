import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { isSoundMuted, playOptionClick, subscribeSoundMute, toggleSoundMuted } from '../lib/sound';

interface SoundToggleProps {
  compact?: boolean;
  dark?: boolean;
}

export const SoundToggle: React.FC<SoundToggleProps> = ({ compact = false, dark = false }) => {
  const [muted, setMuted] = useState<boolean>(() => isSoundMuted());

  useEffect(() => {
    return subscribeSoundMute(setMuted);
  }, []);

  const handleToggle = () => {
    const next = toggleSoundMuted();
    if (!next) {
      playOptionClick();
    }
  };

  const baseClass = dark
    ? 'border-white/18 bg-white/8 text-white/90 hover:bg-white/16 hover:border-white/30'
    : 'border-[#0e1030]/14 bg-white/80 text-[#0e1030]/80 hover:border-[#2b3cff]/40 hover:text-[#2b3cff]';

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={muted ? 'Unmute study sound effects' : 'Mute study sound effects'}
      title={muted ? 'Sound effects off — click to unmute' : 'Sound effects on — click to mute'}
      className={`inline-flex items-center justify-center gap-2 rounded-full border transition-all cursor-pointer ${
        compact ? 'w-9 h-9' : 'px-3 py-1.5 text-xs font-semibold'
      } ${baseClass}`}
    >
      {muted ? <VolumeX className="w-4 h-4 text-[#e8366f]" /> : <Volume2 className="w-4 h-4" />}
      {!compact && <span>{muted ? 'Muted' : 'Sound on'}</span>}
    </button>
  );
};
