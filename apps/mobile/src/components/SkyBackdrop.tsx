/** The theme-coloured sky backdrop with a faint hex grid: sign-in, welcome and hero areas. */
import { View } from 'react-native';
import { Defs, LinearGradient, Polygon, Rect, Stop, Svg } from 'react-native-svg';
import { heroGradient } from '../theme';

export default function SkyBackdrop() {
  const hexes = [];
  for (let row = 0; row < 12; row++) for (let col = 0; col < 8; col++) {
    const cx = col * 70 + (row % 2 ? 35 : 0), cy = row * 61, r = 34;
    const pts = Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + (k * Math.PI) / 3; return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
    hexes.push(<Polygon key={`${row}-${col}`} points={pts} fill="none" stroke="#FFFFFF" strokeOpacity={0.09} strokeWidth={1.5} />);
  }
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      <Svg width="100%" height="100%" viewBox="0 0 520 700" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id="bg" x1="0" y1="0" x2="0.3" y2="1">
            {heroGradient().map((c, i, all) => <Stop key={c} offset={i / (all.length - 1)} stopColor={c} />)}
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={520} height={700} fill="url(#bg)" />
        {hexes}
      </Svg>
    </View>
  );
}
