/**
 * One post: the flight on the real map (when the pilot left the map on),
 * then the photos, numbers and caption, then the comments. Opened with
 * ?comment=1 (the comment button in the feed) it goes straight to them.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View, type ScrollViewInstance } from 'react-native';
import Comments, { type CommentsHandle } from '../../components/Comments';
import HexMap from '../../components/HexMap';
import PostCard from '../../components/PostCard';
import { Card, Column, Icon, Loading, P, Screen, TopBar } from '../../components/ui';
import { hexGeoJSON, routeBounds } from '../../lib/hexes';
import { loadPosts, type Post } from '../../lib/posts';
import { colors, space } from '../../theme';
import { t } from '../../lib/i18n';

export default function PostScreen() {
  const { id, comment } = useLocalSearchParams<{ id: string; comment?: string }>();
  const [post, setPost] = useState<Post | null | undefined>(undefined);
  const scroll = useRef<ScrollViewInstance>(null);
  const comments = useRef<CommentsHandle>(null);
  const toComments = () => { scroll.current?.scrollToEnd({ animated: true }); setTimeout(() => comments.current?.focus(), 250); };
  useEffect(() => { if (post && comment) setTimeout(toComments, 400); }, [!!post, comment]);
  const load = useCallback(() => { loadPosts({ post: id }).then(([p]) => setPost(p ?? null)).catch(() => setPost(null)); }, [id]);
  useEffect(() => { load(); }, [load]);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feed'));
  const hexes = useMemo(() => hexGeoJSON(post?.cells ?? []), [post]);
  const overlay = useMemo(() => ({ route: post?.route ?? [], head: null, airports: [], fitTo: routeBounds(post?.route ?? []) }), [post]);
  if (post === undefined) return <Screen><TopBar title={t('Post')} onBack={back} /><Loading /></Screen>;
  if (post === null) return <Screen><TopBar title={t('Post')} onBack={back} /><Card><Icon name="lock-closed" color={colors.muted} /><P muted>{t("This post isn't available.")}</P></Card></Screen>;
  return (
    <Screen>
      <TopBar title={post.display_name} onBack={back} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          {post.show_map && post.cells?.length ? (
            <View testID="post-map" style={{ height: 320, marginHorizontal: space.lg, marginTop: space.lg, borderRadius: 22, overflow: 'hidden', borderWidth: 1, borderColor: colors.line }}>
              <HexMap hexes={hexes} overlay={overlay} />
            </View>
          ) : null}
          <PostCard post={post} openable={false} onComment={toComments} onChanged={() => (post.is_mine ? back() : load())} />
          <Comments ref={comments} postId={post.id} onCount={(n) => setPost((p) => (p && p.comments !== n ? { ...p, comments: n } : p))} />
        </Column>
      </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
