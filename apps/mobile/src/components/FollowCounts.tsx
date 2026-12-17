/** Followers and following as two big numbers, and (on someone else's profile) the mutual followers. */
import { Pressable, Text, View } from 'react-native';
import { colors, space } from '../theme';
import { t, tn } from '../lib/i18n';

export default function FollowCounts({ followers, following, mutuals, mutualNames, onPress }: {
  followers: number; following: number; mutuals?: number; mutualNames?: string[]; onPress?: () => void;
}) {
  const num = (n: number, one: string, many: string, testID: string) => (
    <View testID={testID} accessible accessibilityLabel={`${n} ${n === 1 ? one : many}`} style={{ alignItems: 'center', minWidth: 84 }}>
      <Text style={{ fontSize: 20, fontWeight: '900', color: colors.text }}>{n}</Text>
      <Text style={{ fontSize: 13, color: colors.muted }}>{n === 1 ? one : many}</Text>
    </View>
  );
  const row = (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.xl }}>
      {num(followers, 'follower', 'followers', 'count-followers')}
      {num(following, 'following', 'following', 'count-following')}
    </View>
  );
  return (
    <View style={{ alignItems: 'center', marginTop: space.lg, gap: 6 }}>
      {onPress ? <Pressable accessibilityRole="button" accessibilityLabel={t('Followers and requests')} onPress={onPress}>{row}</Pressable> : row}
      {mutuals !== undefined ? (
        <Text testID="mutuals" style={{ fontSize: 13, color: colors.muted, textAlign: 'center' }}>{mutualText(mutuals, mutualNames ?? [])}</Text>
      ) : null}
    </View>
  );
}

/** "Followed by Ann, Bob and 3 others you follow", or the count alone when names are hidden. */
export function mutualText(n: number, names: string[]): string {
  if (!n) return t('No mutual followers');
  if (!names.length) return tn(n, '{n} mutual follower', '{n} mutual followers');
  const rest = n - names.length;
  const named = names.length === 2 && rest === 0 ? t('{a} and {b}', { a: names[0], b: names[1] }) : names.join(', ');
  return rest > 0 ? tn(rest, 'Followed by {names} and {n} other you follow', 'Followed by {names} and {n} others you follow', { names: named }) : t('Followed by {names}', { names: named });
}
