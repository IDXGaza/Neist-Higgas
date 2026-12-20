import React from 'react';
import { normalizeSkinId } from '../game/constants';
import { SkinId } from '../types/game';

interface CharacterFaceIconProps {
  skinId: SkinId | string;
  size?: number;
  className?: string;
}

export const CharacterFaceIcon: React.FC<CharacterFaceIconProps> = ({
  skinId,
  size = 64,
  className = '',
}) => {
  const id = normalizeSkinId(skinId);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
    >
      {id === 'char_1' && (
        // Noodle guy: yellow spiky hair, tiny sunglasses, wide smug grin
        <g stroke="#111118" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
          <circle cx="32" cy="36" r="19" fill="#f5c29b" />
          <polygon
            points="12,28 16,10 24,19 32,6 40,18 49,10 52,28 42,24 32,26 22,24"
            fill="#fde047"
          />
          <rect x="17" y="29" width="13" height="7" rx="2" fill="#111118" />
          <rect x="34" y="29" width="13" height="7" rx="2" fill="#111118" />
          <line x1="30" y1="32" x2="34" y2="32" />
          <path d="M21 43 Q32 51 44 41" fill="none" strokeWidth="3.8" />
        </g>
      )}

      {id === 'char_2' && (
        // Ninja: black mask, huge wide eyes, crooked headband
        <g stroke="#111118" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
          <circle cx="32" cy="34" r="21" fill="#1e293b" />
          <polygon points="10,20 55,14 53,24 11,29" fill="#ef4444" />
          <path d="M53,19 L61,13 M53,22 L60,26" stroke="#ef4444" strokeWidth="4" />
          <ellipse cx="24" cy="37" rx="7.5" ry="9" fill="#ffffff" />
          <ellipse cx="40" cy="37" rx="7.5" ry="9" fill="#ffffff" />
          <circle cx="25" cy="38" r="2.6" fill="#111118" stroke="none" />
          <circle cx="39" cy="38" r="2.6" fill="#111118" stroke="none" />
        </g>
      )}

      {id === 'char_3' && (
        // Tin-can knight: grey bucket helmet, crooked painted eyes
        <g stroke="#111118" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
          <path d="M15 16 L49 16 L52 54 L12 54 Z" fill="#94a3b8" />
          <rect x="12" y="12" width="40" height="8" rx="3" fill="#cbd5e1" />
          <rect x="19" y="27" width="26" height="9" rx="2" fill="#111118" />
          <circle cx="26" cy="31" r="3.4" fill="#facc15" stroke="none" />
          <circle cx="39" cy="33" r="2.5" fill="#facc15" stroke="none" />
        </g>
      )}

      {id === 'char_4' && (
        // Pickle: green oval, bulging eyes, small open mouth
        <g stroke="#111118" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
          <ellipse cx="32" cy="33" rx="17" ry="25" fill="#22c55e" />
          <circle cx="24" cy="24" r="7.5" fill="#ffffff" />
          <circle cx="40" cy="24" r="7.5" fill="#ffffff" />
          <circle cx="25" cy="24" r="2.8" fill="#111118" stroke="none" />
          <circle cx="39" cy="24" r="2.8" fill="#111118" stroke="none" />
          <ellipse cx="32" cy="42" rx="5.5" ry="6.5" fill="#ef4444" />
        </g>
      )}

      {id === 'char_5' && (
        // Scientist: orange wild hair, mismatched goggles, one big tooth
        <g stroke="#111118" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
          <polygon
            points="9,26 14,10 24,17 32,6 41,17 51,10 55,26 48,32 16,32"
            fill="#f97316"
          />
          <circle cx="32" cy="38" r="17" fill="#f5c29b" />
          <circle cx="23" cy="33" r="8.5" fill="#38bdf8" />
          <circle cx="41" cy="34" r="6" fill="#fde047" />
          <circle cx="23" cy="33" r="2.5" fill="#111118" stroke="none" />
          <circle cx="41" cy="34" r="2" fill="#111118" stroke="none" />
          <path d="M22 47 L42 47" fill="none" />
          <rect x="29" y="47" width="6" height="6" fill="#ffffff" />
        </g>
      )}

      {id === 'char_6' && (
        // Duck bodybuilder: white head, orange beak, small tutu-pink bow
        <g stroke="#111118" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
          <circle cx="32" cy="36" r="19" fill="#ffffff" />
          <polygon points="32,14 21,9 24,20" fill="#ec4899" />
          <polygon points="32,14 43,9 40,20" fill="#ec4899" />
          <circle cx="32" cy="15" r="3.5" fill="#ec4899" />
          <circle cx="24" cy="31" r="3.2" fill="#111118" stroke="none" />
          <circle cx="40" cy="31" r="3.2" fill="#111118" stroke="none" />
          <ellipse cx="32" cy="43" rx="13" ry="7.5" fill="#f97316" />
        </g>
      )}

      {id === 'char_7' && (
        // Alien: green head, crossed eyes, tongue out
        <g stroke="#111118" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
          <circle cx="32" cy="35" r="19" fill="#84cc16" />
          <line x1="32" y1="16" x2="32" y2="8" />
          <circle cx="32" cy="7" r="4" fill="#fde047" />
          <circle cx="23" cy="31" r="7" fill="#ffffff" />
          <circle cx="41" cy="31" r="7" fill="#ffffff" />
          <circle cx="26" cy="31" r="2.6" fill="#111118" stroke="none" />
          <circle cx="38" cy="31" r="2.6" fill="#111118" stroke="none" />
          <path d="M23 43 L41 43" fill="none" />
          <path d="M29 43 L29 53 A4 4 0 0 0 37 53 L37 43 Z" fill="#f43f5e" />
        </g>
      )}

      {id === 'char_8' && (
        // Cone wizard: orange traffic cone hat, tired eyes
        <g stroke="#111118" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round">
          <circle cx="32" cy="41" r="16" fill="#f5c29b" />
          <polygon points="15,31 32,5 49,31" fill="#f97316" />
          <rect x="11" y="27" width="42" height="6" rx="2.5" fill="#f97316" />
          <rect x="23" y="18" width="18" height="4.5" fill="#ffffff" stroke="none" />
          <circle cx="25" cy="40" r="4.5" fill="#ffffff" />
          <circle cx="39" cy="40" r="4.5" fill="#ffffff" />
          <line x1="20" y1="38" x2="30" y2="38" />
          <line x1="34" y1="38" x2="44" y2="38" />
          <path d="M27 50 L37 50" fill="none" />
        </g>
      )}
    </svg>
  );
};
