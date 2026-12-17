/**
 * A calm filter: one pill that shows the current choice ("This month ▾") and
 * opens a sheet listing every option, one roomy row each. Used on Leaders so
 * only three choices are on screen at once instead of rows of chips.
 */
import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, space, type } from '../theme';
import { Icon, type IconName } from './ui';
import { t } from '../lib/i18n';

export interface FilterOption<T extends string> { value: T; label: string; icon?: IconName }

export default function FilterPicker<T extends string>({ title, value, options, onChange, testID, big }: {
  /** What the choice is about, read before the value by screen readers and shown on the sheet. */
  title: string;
  value: T;
  options: FilterOption<T>[];
  onChange: (v: T) => void;
  testID: string;
  /** The main choice: larger text, full width. */
  big?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const current = options.find((o) => o.value === value) ?? options[0]!;
  return (
    <>
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${title}: ${current.label}`} accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: big ? 'stretch' : 'flex-start',
          paddingVertical: big ? 14 : 10, paddingHorizontal: big ? space.lg : space.md, borderRadius: radius.pill,
          backgroundColor: big ? colors.accentSoft : colors.raised, borderWidth: 1, borderColor: big ? colors.accent : colors.line,
          opacity: pressed ? 0.8 : 1,
        })}>
        {current.icon ? <Icon name={current.icon} size={big ? 20 : 16} color={colors.accent} /> : null}
        <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: big ? 18 : 15, fontWeight: big ? '800' : '700', color: big ? colors.accent : colors.text }}>{current.label}</Text>
        <View style={big ? { marginLeft: 'auto' } : null}><Icon name="chevron-down" size={big ? 18 : 15} color={big ? colors.accent : colors.muted} /></View>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable accessibilityLabel={t('Close')} onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(5,8,20,0.55)', justifyContent: 'flex-end', alignItems: 'center' }}>
          <Pressable testID={`${testID}-sheet`} onPress={() => {}} style={{
            width: '100%', maxWidth: 520, backgroundColor: colors.card, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card,
            paddingTop: space.lg, paddingHorizontal: space.lg, paddingBottom: space.lg + insets.bottom,
          }}>
            <Text style={[type.h, { color: colors.text, marginBottom: space.sm }]}>{title}</Text>
            {options.map((o) => {
              const on = o.value === value;
              return (
                <Pressable key={o.value} accessibilityRole="button" accessibilityLabel={o.label} accessibilityState={{ selected: on }}
                  onPress={() => { onChange(o.value); setOpen(false); }}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, paddingHorizontal: space.md, borderRadius: 14,
                    backgroundColor: on ? colors.accentSoft : pressed ? colors.raised : 'transparent' })}>
                  {o.icon ? <Icon name={o.icon} size={20} color={on ? colors.accent : colors.muted} /> : null}
                  <Text style={{ flex: 1, fontSize: 16, fontWeight: on ? '800' : '500', color: on ? colors.accent : colors.text }}>{o.label}</Text>
                  {on ? <Icon name="checkmark" size={20} color={colors.accent} /> : null}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
