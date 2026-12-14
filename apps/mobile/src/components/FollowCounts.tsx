/** Followers and following as two big numbers, and (on someone else's profile) the mutual followers. */
import { Pressable, Text, View } from 'react-native';
import { colors, space } from '../theme';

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
    <View style={{ alignItems: 'center', marginTop: space.md, gap: 6 }}>
      {onPress ? <Pressable accessibilityRole="button" accessibilityLabel="Followers and requests" onPress={onPress}>{row}</Pressable> : row}
      {mutuals !== undefined ? (
        <Text testID="mutuals" style={{ fontSize: 13, color: colors.muted, textAlign: 'center' }}>{mutualText(mutuals, mutualNames ?? [])}</Text>
      ) : null}
    </View>
  );
}

/** "Followed by Ann, Bob and 3 others you follow", or the count alone when names are hidden. */
export function mutualText(n: number, names: string[]): string {
  if (!n) return 'No mutual followers';
  if (!names.length) return `${n} mutual ${n === 1 ? 'follower' : 'followers'}`;
  const rest = n - names.length;
  const named = names.length === 2 && rest === 0 ? `${names[0]} and ${names[1]}` : names.join(', ');
  return rest > 0 ? `Followed by ${named} and ${rest} ${rest === 1 ? 'other' : 'others'} you follow` : `Followed by ${named}`;
}
