/** One pilot in a list: emblem and name (opens their profile), with actions on the right. */
import { emblemOrDefault } from '@airspace/core';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { colors, space } from '../theme';
import Emblem from './Emblem';

export default function PilotRowView({ seed, name, emblem, sub, children, testID }: { seed: string; name: string; emblem: unknown; sub?: string; children?: ReactNode; testID?: string }) {
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${name}'s profile`} onPress={() => router.push(`/pilot/${seed}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flex: 1 }}>
        <Emblem emblem={emblemOrDefault(emblem, seed)} name={name} size={38} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>{name}</Text>
          {sub ? <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13 }}>{sub}</Text> : null}
        </View>
      </Pressable>
      {children}
    </View>
  );
}

/** A small pill button for list rows. */
export function Pill({ title, onPress, primary, testID, disabled }: { title: string; onPress: () => void; primary?: boolean; testID?: string; disabled?: boolean }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={title} onPress={onPress} disabled={disabled}
      style={({ pressed }) => ({ paddingHorizontal: 14, paddingVertical: 10, minHeight: 40, justifyContent: 'center', borderRadius: 999,
        backgroundColor: primary ? colors.accent : 'transparent', borderWidth: primary ? 0 : 1.5, borderColor: colors.line, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 })}>
      <Text style={{ color: primary ? colors.accentText : colors.accent, fontWeight: '700', fontSize: 14 }}>{title}</Text>
    </Pressable>
  );
}
