/** The bell: opens Notifications, with a count while something is unread. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { useBellCount } from '../lib/notifications';
import { colors } from '../theme';
import { t } from '../lib/i18n';

export default function NotificationBell({ testID = 'open-notifications' }: { testID?: string }) {
  const n = useBellCount();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={n ? `Notifications, ${n} new` : t('Notifications')} hitSlop={10}
      onPress={() => router.push('/notifications')} style={{ paddingHorizontal: 10, paddingVertical: 10 }}>
      <Ionicons name={n ? 'notifications' : 'notifications-outline'} size={24} color={colors.accent} />
      {n ? (
        <View testID="bell-count" style={{ position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.rival, borderWidth: 1.5, borderColor: colors.card, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{n > 99 ? '99+' : n}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
