/** The Messages button on the Feed: a quiet dot while something is unread (checked with the bell; never a notification). */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useUnreadMessages } from '../lib/notifications';
import { colors } from '../theme';
import { t } from '../lib/i18n';

export default function MessagesButton() {
  const unread = useUnreadMessages();
  return (
    <Pressable testID="open-messages" accessibilityRole="button" accessibilityLabel={unread ? `Messages, ${unread} unread` : t('Messages')} hitSlop={12}
      onPress={() => router.push('/messages')} style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
      <Ionicons name="chatbubbles-outline" size={25} color={colors.accent} />
      {unread ? <View testID="messages-dot" style={{ position: 'absolute', top: 8, right: 12, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.rival, borderWidth: 1.5, borderColor: colors.card }} /> : null}
    </Pressable>
  );
}
