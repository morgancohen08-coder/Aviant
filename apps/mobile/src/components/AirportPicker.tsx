/**
 * Home airport picker (Morgan): type a code or a name and pick from the list,
 * so every home airport is a real code in the same format. Bigger and nearer
 * airports come first (`search_airports` on the server). Free text is never
 * saved: until a row is picked, the value is null.
 */
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { colors, radius, space, type } from '../theme';
import { Icon } from './ui';
import { t } from '../lib/i18n';

export interface AirportChoice { ident: string; name: string; municipality: string; region: string }

const place = (a: AirportChoice) => [a.municipality, a.region.replace(/^[A-Z]{2}-/, '')].filter(Boolean).join(', ');

export default function AirportPicker({ label, value, onChange, testID = 'airport' }: {
  label: string;
  value: AirportChoice | null;
  onChange: (a: AirportChoice | null) => void;
  testID?: string;
}) {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<AirportChoice[]>([]);
  const asked = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (!q) { setRows([]); return; }
    const n = ++asked.current;
    const t = setTimeout(() => {
      supabase.rpc('search_airports', { p_query: q, p_limit: 8 }).then(({ data }) => {
        if (n === asked.current) setRows((data ?? []) as AirportChoice[]);
      });
    }, 150);
    return () => clearTimeout(t);
  }, [query]);

  return (
    <View style={{ marginTop: space.md, marginBottom: space.md }}>
      <Text style={[type.small, { color: colors.muted, marginBottom: space.sm, fontWeight: '600' }]}>{label}</Text>
      {value ? (
        <View testID={`${testID}-picked`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.button, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentSoft }}>
          <Icon name="airplane" color={colors.accent} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{value.ident}</Text>
            <Text numberOfLines={1} style={[type.small, { color: colors.muted }]}>{value.name}</Text>
          </View>
          <Pressable testID={`${testID}-clear`} accessibilityRole="button" accessibilityLabel={`Change ${label.toLowerCase()}`} onPress={() => { onChange(null); setQuery(''); }} style={{ padding: 10 }}>
            <Icon name="close-circle" color={colors.muted} />
          </Pressable>
        </View>
      ) : (
        <>
          <TextInput testID={`${testID}-input`} accessibilityLabel={label} value={query} onChangeText={setQuery}
            autoCapitalize="characters" autoCorrect={false} autoComplete="off" placeholder="CYBW" placeholderTextColor={colors.muted}
            style={{ fontSize: 16, color: colors.text, padding: space.md, borderRadius: radius.button, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.raised }} />
          {rows.length ? (
            <View testID={`${testID}-results`} style={{ marginTop: space.sm, borderRadius: radius.button, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, overflow: 'hidden' }}>
              {rows.map((a, i) => (
                <Pressable key={a.ident} testID={`${testID}-option-${a.ident}`} accessibilityRole="button" accessibilityLabel={`${a.ident}, ${a.name}`}
                  onPress={() => { onChange(a); setQuery(''); setRows([]); }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.md, borderTopWidth: i ? 1 : 0, borderColor: colors.line }}>
                  <Text style={{ width: 64, fontSize: 15, fontWeight: '800', color: colors.text }}>{a.ident}</Text>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ fontSize: 14, color: colors.text }}>{a.name}</Text>
                    {place(a) ? <Text numberOfLines={1} style={[type.small, { color: colors.muted }]}>{place(a)}</Text> : null}
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}
