/** The Messages button on the Feed: a quiet dot while something is unread (checked on open and every minute; never a notification). */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { markDelivered, unreadMessages } from '../lib/chat';
import { colors } from '../theme';

export default function MessagesButton() {
  const [unread, setUnread] = useState(0);
  useFocusEffect(useCallback(() => {
    // Checking also tells senders their messages reached this phone ("Delivered").
    const check = () => { markDelivered(); unreadMessages().then(setUnread).catch(() => {}); };
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, []));
  return (
    <Pressable testID="open-messages" accessibilityRole="button" accessibilityLabel={unread ? `Messages, ${unread} unread` : 'Messages'} hitSlop={12}
      onPress={() => router.push('/messages')} style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
      <Ionicons name="chatbubbles-outline" size={25} color={colors.accent} />
      {unread ? <View testID="messages-dot" style={{ position: 'absolute', top: 8, right: 12, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.rival, borderWidth: 1.5, borderColor: colors.card }} /> : null}
    </Pressable>
  );
}
