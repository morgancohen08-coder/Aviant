/**
 * Feed: posts by you and the pilots you follow, newest first, filtered to
 * Recent, Near me (routes within 50 NM of your home airport) or Mine. Pull to
 * refresh, more load at the bottom. Who sees what is decided on the server.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import PostCard from '../../components/PostCard';
import { Button, Card, Column, ErrorText, Icon, Loading, P, Segmented } from '../../components/ui';
import { loadPosts, type FeedScope, type Post } from '../../lib/posts';
import { followRequests } from '../../lib/social';
import { colors, space } from '../../theme';

export default function Feed() {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [end, setEnd] = useState(false);
  const [requests, setRequests] = useState(0);
  const [scope, setScope] = useState<FeedScope>('all');
  const loadingMore = useRef(false);
  // Which filter the list on screen belongs to: after a switch the old posts are
  // not shown under the new filter, and an answer for a filter no longer chosen is dropped.
  const [shown, setShown] = useState<FeedScope | null>(null);
  const wanted = useRef(scope);
  wanted.current = scope;
  const reload = useCallback(async () => {
    try {
      const p = await loadPosts({ scope });
      if (wanted.current !== scope) return;
      setPosts(p); setShown(scope); setEnd(p.length < 20); setError('');
    } catch (e) { if (wanted.current === scope) { setError((e as Error).message); setPosts((x) => x ?? []); setShown(scope); } }
  }, [scope]);
  useFocusEffect(useCallback(() => { reload(); followRequests().then((r) => setRequests(r.length)).catch(() => {}); }, [reload]));
  const more = async () => {
    if (end || loadingMore.current || !posts?.length || shown !== scope) return;
    loadingMore.current = true;
    try {
      const p = await loadPosts({ scope, before: posts[posts.length - 1]!.published_at });
      if (wanted.current === scope) {
        setPosts((x) => [...(x ?? []), ...p.filter((n) => !x?.some((o) => o.id === n.id))]);
        if (p.length < 20) setEnd(true);
      }
    } catch { /* tried again on the next scroll */ }
    loadingMore.current = false;
  };
  if (!posts) return <Loading />;
  return (
    <FlatList
      testID="feed"
      data={shown === scope ? posts : []}
      keyExtractor={(p) => p.id}
      contentContainerStyle={{ paddingBottom: space.xl }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={async () => { setRefreshing(true); await reload(); setRefreshing(false); }} />}
      onEndReached={more}
      onEndReachedThreshold={0.6}
      ListHeaderComponent={
        <Column>
          <View style={{ marginHorizontal: space.lg, marginTop: space.sm }}>
            <Segmented testID="feed-filter" value={scope} onChange={setScope} options={[
              { value: 'all', label: 'Recent' }, { value: 'near', label: 'Near me' }, { value: 'mine', label: 'Mine' },
            ]} />
          </View>
          {requests ? (
            <Pressable testID="feed-requests" accessibilityRole="button" accessibilityLabel={`${requests} follow ${requests === 1 ? 'request' : 'requests'}`} onPress={() => router.push('/followers')}>
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md }}>
                <Icon name="person-add" color={colors.accent} />
                <Text style={{ flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' }}>{requests} follow {requests === 1 ? 'request' : 'requests'}</Text>
                <Icon name="chevron-forward" color={colors.muted} />
              </Card>
            </Pressable>
          ) : null}
          {error ? <View style={{ marginHorizontal: space.lg }}><ErrorText>{error}</ErrorText></View> : null}
        </Column>
      }
      ListEmptyComponent={shown !== scope ? <Loading /> : (
        <Column><Card testID="feed-empty">
          <P muted>{scope === 'near' ? 'No posts near your home airport yet.' : 'No posts yet.'}</P>
          <Button testID="feed-new-post" icon="images-outline" title="Post a flight" onPress={() => router.push('/post/new')} />
          <Button icon="people-outline" kind="plain" title="Find pilots" onPress={() => router.push('/pilots')} />
        </Card></Column>
      )}
      renderItem={({ item }) => <Column><PostCard post={item} onChanged={reload} /></Column>}
    />
  );
}
