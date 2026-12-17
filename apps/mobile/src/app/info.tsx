import { ScrollView, Text, View } from 'react-native';
import Sheet from '../components/Sheet';
import { Card, Column, Icon } from '../components/ui';
import { INFO_SECTIONS } from '../lib/infoText';
import { colors, space, type } from '../theme';
import { t } from '../lib/i18n';

/** How the game works and how it keeps flying safe; opened from the map's menu. */
export default function Info() {
  return (
    <Sheet title={t('Info')} testID="info-sheet">
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          {INFO_SECTIONS.map((s) => (
            <Card key={s.title} testID="info-section">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
                <Icon name={s.icon} color={colors.accent} />
                <Text accessibilityRole="header" style={[type.h, { flex: 1, color: colors.text, fontWeight: '800' }]}>{t(s.title)}</Text>
              </View>
              {s.paragraphs?.map((p) => <Text key={p} style={[type.body, { color: colors.text, marginTop: space.xs }]}>{t(p)}</Text>)}
              {s.bullets?.map((b) => (
                <View key={b} style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
                  <Text style={[type.body, { color: colors.accent, fontWeight: '900' }]}>•</Text>
                  <Text style={[type.body, { flex: 1, color: colors.text }]}>{t(b)}</Text>
                </View>
              ))}
            </Card>
          ))}
        </Column>
      </ScrollView>
    </Sheet>
  );
}
