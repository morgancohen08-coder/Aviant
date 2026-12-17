/** The in-game coin: an original gold disc with the hex crossbar from the logo. */
import { Text, View } from 'react-native';
import { Circle, Defs, LinearGradient, Path, Stop, Svg } from 'react-native-svg';
import { colors } from '../theme';
import { locale, t } from '../lib/i18n';

export default function Coin({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityLabel={t('coins')}>
      <Defs>
        <LinearGradient id="coin" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFE27A" />
          <Stop offset="0.55" stopColor="#F2B705" />
          <Stop offset="1" stopColor="#B07F00" />
        </LinearGradient>
      </Defs>
      <Circle cx={12} cy={12} r={11} fill="url(#coin)" stroke="#9A6C00" strokeWidth={1} />
      <Circle cx={12} cy={12} r={8} fill="none" stroke="#FFF3B0" strokeWidth={0.9} opacity={0.8} />
      <Path d="M7.4 16.4 L12 6.6 L16.6 16.4" fill="none" stroke="#7A5400" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M9.6 12.6 H14.4" stroke="#7A5400" strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

/** A coin amount: the coin and the number. */
export function Coins({ amount, size = 16, testID, color }: { amount: number; size?: number; testID?: string; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Coin size={size} />
      <Text testID={testID} style={{ fontWeight: '800', fontSize: size * 0.95, color: color ?? colors.text, fontVariant: ['tabular-nums'] }}>{amount.toLocaleString(locale())}</Text>
    </View>
  );
}
