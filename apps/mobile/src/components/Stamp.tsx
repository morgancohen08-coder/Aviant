/** A passport-style airport stamp: double ring, ident, name and the date it was collected. */
import { EMBLEM_COLORS } from '@airspace/core';
import { Text, View } from 'react-native';
import { colors, scheme } from '../theme';

/** In dark mode the darkest ink colours are lifted so a stamp never disappears into the card. */
function readable(hex: string) {
  if (scheme !== 'dark') return hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const lum = (0.2126 * r! + 0.7152 * g! + 0.0722 * b!) / 255; // only the navy and the deep blue fall below 0.2
  if (lum >= 0.2) return hex;
  const t = 0.5;
  return `#${[r!, g!, b!].map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

export const stampTint = (ident: string) => EMBLEM_COLORS[[...ident].reduce((a, c) => a + c.charCodeAt(0), 0) % EMBLEM_COLORS.length]!;
export const stampTilt = (ident: string) => (([...ident].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 9) - 4);

export default function Stamp({ ident, name, date, size, testID, tilt = true }: { ident: string; name?: string | null; date?: string; size?: number; testID?: string; tilt?: boolean }) {
  const c = readable(stampTint(ident));
  const s = size ?? 0;
  const k = s ? s / 160 : 1; // scale text with the stamp when a size is given
  return (
    <View style={{
      ...(s ? { width: s, height: s } : { aspectRatio: 1 }),
      borderRadius: 999, borderWidth: Math.max(3, 4 * k), borderColor: c, alignItems: 'center', justifyContent: 'center', padding: 14 * k,
      transform: [{ rotate: `${tilt ? stampTilt(ident) : 0}deg` }], backgroundColor: colors.card,
    }}>
      <View style={{ position: 'absolute', top: 6 * k, left: 6 * k, right: 6 * k, bottom: 6 * k, borderRadius: 999, borderWidth: 1.5, borderColor: c, borderStyle: 'dashed' }} />
      <Text testID={testID} style={{ fontSize: 26 * k, fontWeight: '900', color: c, letterSpacing: 1 }}>{ident}</Text>
      {name ? <Text numberOfLines={2} style={{ fontSize: 12 * k, fontWeight: '700', color: colors.text, textAlign: 'center', marginTop: 2 }}>{name}</Text> : null}
      {date ? <Text style={{ fontSize: 11 * k, fontWeight: '700', color: c, marginTop: 4 * k }}>{date}</Text> : null}
    </View>
  );
}
