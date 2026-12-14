/**
 * One post: the flight on the real map (when the pilot left the map on),
 * then the photos, numbers and caption.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import HexMap from '../../components/HexMap';
import PostCard from '../../components/PostCard';
import { Card, Column, Icon, Loading, P, Screen, TopBar } from '../../components/ui';
import { hexGeoJSON, routeBounds } from '../../lib/hexes';
import { loadPosts, type Post } from '../../lib/posts';
import { colors, space } from '../../theme';

export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [post, setPost] = useState<Post | null | undefined>(undefined);
  const load = useCallback(() => { loadPosts({ post: id }).then(([p]) => setPost(p ?? null)).catch(() => setPost(null)); }, [id]);
  useEffect(() => { load(); }, [load]);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/feed'));
  const hexes = useMemo(() => hexGeoJSON(post?.cells ?? []), [post]);
  const overlay = useMemo(() => ({ route: post?.route ?? [], head: null, airports: [], fitTo: routeBounds(post?.route ?? []) }), [post]);
  if (post === undefined) return <Screen><TopBar title="Post" onBack={back} /><Loading /></Screen>;
  if (post === null) return <Screen><TopBar title="Post" onBack={back} /><Card><Icon name="lock-closed" color={colors.muted} /><P muted>This post isn't available.</P></Card></Screen>;
  return (
    <Screen>
      <TopBar title={post.display_name} onBack={back} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xl }}>
        <Column>
          {post.show_map && post.cells?.length ? (
            <View testID="post-map" style={{ height: 320, marginHorizontal: space.lg, marginTop: space.lg, borderRadius: 22, overflow: 'hidden', borderWidth: 1, borderColor: colors.line }}>
              <HexMap hexes={hexes} overlay={overlay} />
            </View>
          ) : null}
          <PostCard post={post} openable={false} onChanged={() => (post.is_mine ? back() : load())} />
        </Column>
      </ScrollView>
    </Screen>
  );
}
