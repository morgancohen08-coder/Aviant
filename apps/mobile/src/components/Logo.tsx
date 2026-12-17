/** Aviant's mark: a blue inverted V that reads as an "A", with one claimed hex. Follows light and dark. */
import { Defs, LinearGradient, Polygon, Polyline, Stop, Svg } from 'react-native-svg';
import { scheme } from '../theme';
import { t } from '../lib/i18n';

const hex = (cx: number, cy: number, r: number) => Array.from({ length: 6 }, (_, i) => {
  const a = (Math.PI / 180) * (60 * i - 90);
  return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
}).join(' ');

export default function Logo({ size = 56, tone }: { size?: number; tone?: 'light' | 'dark' | 'white' }) {
  const t = tone ?? scheme;
  const [top, bottom, cell] = t === 'white' ? ['#FFFFFF', '#E6EDFF', 'rgba(255,255,255,0.55)']
    : t === 'dark' ? ['#7FA6FF', '#3D6FFF', '#2E4A99'] : ['#0F46E0', '#4F86FF', '#9DBBFF'];
  return (
    <Svg width={size} height={size} viewBox="180 200 664 664" accessibilityLabel="Aviant">
      <Defs>
        <LinearGradient id="logo-v" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={top} /><Stop offset="1" stopColor={bottom} />
        </LinearGradient>
      </Defs>
      <Polygon points={hex(512, 655, 88)} fill={cell} />
      <Polyline points="250,800 512,262 774,800" fill="none" stroke="url(#logo-v)" strokeWidth={148} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
