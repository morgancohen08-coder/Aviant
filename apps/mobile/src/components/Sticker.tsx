/**
 * Chat stickers: original die-cut badges (white border, soft shadow, a
 * gradient face with a simple aviation icon and a word or two), drawn as SVG
 * so they stay sharp at any size. The list lives in core (`STICKERS`).
 */
import { stickerById, type StickerIcon } from '@airspace/core';
import { useId } from 'react';
import { Circle, Defs, Ellipse, G, LinearGradient, Path, Polygon, Rect, Stop, Svg, Text as SvgText } from 'react-native-svg';
import { gameName } from '../lib/gameText';
import { t } from '../lib/i18n';

const W = 120, H = 120;

function Glyph({ icon }: { icon: StickerIcon }) {
  const s = { stroke: '#FFFFFF', strokeWidth: 5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  switch (icon) {
    case 'climb': return (
      <G>
        <Path d="M22 62 L98 26" {...s} strokeDasharray="1 9" opacity={0.7} />
        <Path d="M62 30 L86 22 L90 30 L70 40 L74 54 L66 56 L60 44 L46 50 L44 58 L38 58 L38 46 L30 42 L34 38 L44 40 Z" fill="#FFFFFF" />
      </G>
    );
    case 'cloud': return (
      <G>
        <Circle cx={80} cy={30} r={12} fill="#FFE27A" />
        <Path d="M34 58 C22 58 22 42 34 42 C36 30 54 28 58 40 C70 36 76 50 68 58 Z" fill="#FFFFFF" />
      </G>
    );
    case 'runway': return (
      <G>
        <Polygon points="48,62 72,62 66,18 54,18" fill="#FFFFFF" opacity={0.95} />
        <Path d="M60 56 L60 50 M60 44 L60 38 M60 32 L60 27" stroke="#1E9460" strokeWidth={3} strokeLinecap="round" />
        <Path d="M30 30 C36 22 44 22 48 26" {...s} />
      </G>
    );
    case 'sun': return (
      <G>
        <Circle cx={60} cy={40} r={13} fill="#FFFFFF" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
          const r = (a * Math.PI) / 180;
          return <Path key={a} d={`M${60 + Math.cos(r) * 20} ${40 + Math.sin(r) * 20} L${60 + Math.cos(r) * 27} ${40 + Math.sin(r) * 27}`} {...s} />;
        })}
      </G>
    );
    case 'prop': return (
      <G>
        <Ellipse cx={60} cy={24} rx={7} ry={17} fill="#FFFFFF" />
        <Ellipse cx={60} cy={56} rx={7} ry={17} fill="#FFFFFF" />
        <Circle cx={60} cy={40} r={8} fill="#FFFFFF" stroke="#E0453A" strokeWidth={3} />
        <Path d="M34 28 C28 36 28 46 34 54 M86 28 C92 36 92 46 86 54" {...s} strokeWidth={3.5} opacity={0.75} />
      </G>
    );
    case 'hex': return (
      <G>
        <Polygon points="60,14 82,27 82,53 60,66 38,53 38,27" fill="#FFFFFF" />
        <Polygon points="60,26 71,33 71,47 60,54 49,47 49,33" fill="#4B3FD1" opacity={0.9} />
      </G>
    );
    case 'fuel': return (
      <G>
        <Rect x={40} y={20} width={28} height={42} rx={5} fill="#FFFFFF" />
        <Rect x={45} y={26} width={18} height={10} rx={2} fill="#D9701A" />
        <Path d="M68 28 L78 34 L78 54 C78 60 86 60 86 54 L86 36" {...s} strokeWidth={4} />
      </G>
    );
    case 'goaround': return (
      <G>
        <Path d="M30 60 L50 60 C70 60 74 30 86 24" {...s} strokeWidth={6} />
        <Path d="M76 20 L88 22 L86 34" {...s} strokeWidth={6} />
      </G>
    );
    case 'sparkle': return (
      <G>
        <Path d="M56 14 C58 32 62 36 80 40 C62 44 58 48 56 66 C54 48 50 44 32 40 C50 36 54 32 56 14 Z" fill="#FFFFFF" />
        <Path d="M84 18 C85 25 86 26 92 27 C86 28 85 29 84 36 C83 29 82 28 76 27 C82 26 83 25 84 18 Z" fill="#FFFFFF" opacity={0.85} />
      </G>
    );
    case 'pin': return (
      <G>
        <Path d="M60 66 C60 66 40 46 40 34 C40 22 49 14 60 14 C71 14 80 22 80 34 C80 46 60 66 60 66 Z" fill="#FFFFFF" />
        <Circle cx={60} cy={34} r={7} fill="#1B8F9E" />
      </G>
    );
    case 'check': return (
      <G>
        <Circle cx={60} cy={40} r={24} fill="#FFFFFF" />
        <Path d="M48 41 L57 50 L73 32" stroke="#2E9A2A" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </G>
    );
    case 'wind': return (
      <G>
        <Path d="M26 28 L76 28 C86 28 86 16 78 16" {...s} />
        <Path d="M26 42 L92 42" {...s} />
        <Path d="M26 56 L70 56 C80 56 80 68 72 68" {...s} />
      </G>
    );
  }
}

export default function Sticker({ id, size = 120 }: { id: string; size?: number }) {
  const def = stickerById(id);
  const gid = useId().replace(/[^a-zA-Z0-9]/g, '');
  if (!def) return null;
  const label = gameName(def.label);
  const fontSize = label.length > 14 ? 12 : label.length > 11 ? 14 : label.length > 8 ? 15.5 : 17;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${W} ${H}`} accessibilityLabel={t('{name} sticker', { name: label })}>
      <Defs>
        <LinearGradient id={`f${gid}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={def.from} />
          <Stop offset="1" stopColor={def.to} />
        </LinearGradient>
        <LinearGradient id={`g${gid}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.45} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <G rotation={def.tilt} origin="60, 60">
        {/* Shadow, white die-cut border, face, gloss. */}
        <Rect x={9} y={13} width={106} height={100} rx={26} fill="#0E1526" opacity={0.16} />
        <Rect x={6} y={8} width={108} height={102} rx={27} fill="#FFFFFF" />
        <Rect x={12} y={14} width={96} height={90} rx={22} fill={`url(#f${gid})`} />
        <Path d="M14 36 C14 22 22 16 34 16 L86 16 C98 16 106 22 106 34 C80 26 44 28 14 36 Z" fill={`url(#g${gid})`} />
        <G x={0} y={14}><Glyph icon={def.icon} /></G>
        <SvgText x={60} y={95} textAnchor="middle" fontSize={fontSize} fontWeight="900" fill="#FFFFFF" letterSpacing={0.2}>{label}</SvgText>
      </G>
    </Svg>
  );
}
