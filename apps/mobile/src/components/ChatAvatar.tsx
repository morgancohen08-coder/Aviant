/** A chat's picture: the pilot's emblem, or for a group two members' emblems overlapping (or a group badge). */
import Ionicons from '@expo/vector-icons/Ionicons';
import { emblemOrDefault } from '@airspace/core';
import { View } from 'react-native';
import { colors } from '../theme';
import Emblem from './Emblem';

export interface AvatarPilot { seed: string; name: string; emblem: unknown }

export default function ChatAvatar({ pilot, group, size = 44 }: { pilot?: AvatarPilot | null; group?: AvatarPilot[] | true; size?: number }) {
  if (group) {
    const two = Array.isArray(group) ? group.slice(0, 2) : [];
    if (two.length === 2) {
      const s = Math.round(size * 0.68);
      return (
        <View style={{ width: size, height: size }}>
          <View style={{ position: 'absolute', top: 0, left: 0 }}><Emblem emblem={emblemOrDefault(two[0]!.emblem, two[0]!.seed)} name={two[0]!.name} size={s} /></View>
          <View style={{ position: 'absolute', bottom: 0, right: 0, borderRadius: s, borderWidth: 2, borderColor: colors.card, backgroundColor: colors.card }}>
            <Emblem emblem={emblemOrDefault(two[1]!.emblem, two[1]!.seed)} name={two[1]!.name} size={s - 4} />
          </View>
        </View>
      );
    }
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="people" size={size * 0.5} color={colors.accent} />
      </View>
    );
  }
  if (!pilot) return <View style={{ width: size, height: size }} />;
  return <Emblem emblem={emblemOrDefault(pilot.emblem, pilot.seed)} name={pilot.name} size={size} />;
}
