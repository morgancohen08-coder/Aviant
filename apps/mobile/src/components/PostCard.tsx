/**
 * One flight post: the pilot, up to 4 photos (swipe), the flight's numbers and
 * its route sketch (when the pilot left the map on), and the caption.
 * Under it: like (changes at once), comments (opens the post's comment
 * section) and share (into an Aviant chat or another app). The ••• menu
 * reports or blocks (App Store guideline 1.2), or edits and deletes your own.
 */
import { compactNumber, emblemOrDefault, titleLabel } from '@airspace/core';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Modal, Platform, Pressable, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import { setBlocked } from '../lib/blocks';
import { useStill } from '../lib/motion';
import { aloft, ago, deletePost, likePost, photoUrls, reportPost, type Post } from '../lib/posts';
import { colors, radius, space, type } from '../theme';
import Emblem from './Emblem';
import FlightSketch from './FlightSketch';
import PostShare from './PostShare';
import { Button, ErrorText, Field, Icon } from './ui';
import { t, tMaybe } from '../lib/i18n';

export default function PostCard({ post, onChanged, openable = true, onComment }: { post: Post; onChanged?: () => void; openable?: boolean; onComment?: () => void }) {
  const [width, setWidth] = useState(0);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [menu, setMenu] = useState(false);
  const [sharing, setSharing] = useState(false);
  // Likes change at once; the server catches up, and a refusal puts them back.
  const [like, setLike] = useState({ on: !!post.liked, n: post.likes ?? 0 });
  useEffect(() => { setLike({ on: !!post.liked, n: post.likes ?? 0 }); }, [post.id, post.liked, post.likes]);
  const still = useStill();
  const pop = useRef(new Animated.Value(1)).current;
  const toggleLike = () => {
    const was = like;
    const on = !was.on;
    setLike({ on, n: Math.max(0, was.n + (on ? 1 : -1)) });
    if (on && !still) Animated.sequence([
      Animated.timing(pop, { toValue: 1.3, duration: 110, useNativeDriver: Platform.OS !== 'web' }),
      Animated.spring(pop, { toValue: 1, friction: 4, useNativeDriver: Platform.OS !== 'web' }),
    ]).start();
    likePost(post.id, on).catch(() => setLike(was));
  };
  const emblem = emblemOrDefault(post.emblem, post.seed);
  const title = tMaybe(titleLabel(post.title_id));
  useEffect(() => {
    if (post.photos.length) photoUrls(post.photos.map((p) => p.path)).then(setUrls).catch(() => {});
  }, [post.id]);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  // Photos share one frame, shaped by the first (between 4:5 portrait and 1.91:1 landscape, as Instagram does).
  const first = post.photos[0];
  const ratio = first?.w && first?.h ? Math.min(1.91, Math.max(0.8, first.w / first.h)) : 1;
  const f = post.flight;
  const nm = f.airborne_km ? Math.round(f.airborne_km / 1.852) : null;
  const open = () => { if (openable) router.push(`/post/${post.id}`); };
  const profile = () => router.push(`/pilot/${post.seed}`);

  return (
    <View testID="post" onLayout={onLayout} style={{ backgroundColor: colors.card, borderRadius: radius.card, marginHorizontal: space.lg, marginTop: space.lg, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('{name}\'s profile', { name: post.display_name })} onPress={profile} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flex: 1 }}>
          <Emblem emblem={emblem} name={post.display_name} size={40} />
          <View style={{ flex: 1 }}>
            <Text testID="post-author" numberOfLines={1} style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{post.display_name}</Text>
            <Text numberOfLines={1} style={[type.small, { color: colors.muted }]}>{[title, ago(post.published_at)].filter(Boolean).join(' · ')}</Text>
          </View>
        </Pressable>
        <Pressable testID="post-menu" accessibilityRole="button" accessibilityLabel={t('Post options')} hitSlop={12} onPress={() => setMenu(true)} style={{ padding: 10 }}>
          <Icon name="ellipsis-horizontal" color={colors.muted} />
        </Pressable>
      </View>
      {post.hidden ? (
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', marginHorizontal: space.md, marginBottom: space.sm, padding: space.md, borderRadius: 12, backgroundColor: colors.raised }}>
          <Icon name="eye-off-outline" size={18} color={colors.warn} />
          <Text style={{ color: colors.text, flex: 1 }}>{t('Hidden from others while we review a report.')}</Text>
        </View>
      ) : null}

      {post.photos.length && width ? (
        <View>
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={32}
            onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}>
            {post.photos.map((p, i) => (
              <Pressable key={p.path} onPress={open} accessibilityRole="imagebutton" accessibilityLabel={`Photo ${i + 1} of ${post.photos.length}`}>
                <View style={{ width, height: width / ratio, backgroundColor: colors.raised }}>
                  {urls[p.path] ? <Image testID="post-photo" source={{ uri: urls[p.path] }} style={{ width, height: width / ratio }} resizeMode="cover" /> : null}
                </View>
              </Pressable>
            ))}
          </ScrollView>
          {post.photos.length > 1 ? (
            <View style={{ position: 'absolute', bottom: 10, alignSelf: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 99, backgroundColor: 'rgba(0,0,0,0.35)' }}>
              {post.photos.map((p, i) => <View key={p.path} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: i === page ? '#FFFFFF' : 'rgba(255,255,255,0.5)' }} />)}
            </View>
          ) : null}
        </View>
      ) : null}

      <Pressable onPress={open} accessibilityRole={openable ? 'button' : undefined} accessibilityLabel={openable ? t('Open post') : undefined}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }}>
        {post.show_map && post.cells?.length ? (
          <View style={{ borderRadius: 14, backgroundColor: colors.raised, overflow: 'hidden' }}>
            <FlightSketch cells={post.cells} route={post.route ?? []} width={112} height={112} />
          </View>
        ) : null}
        <View style={{ flex: 1, gap: 4 }}>
          {post.show_map && f.airports?.length ? <Text testID="post-route" numberOfLines={1} style={{ fontWeight: '800', fontSize: 15, color: colors.accent }}>{f.airports.join(' → ')}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: 4 }}>
            {nm !== null ? <Num value={`${nm} NM`} label={t('distance')} /> : null}
            {f.airborne_sec ? <Num value={aloft(f.airborne_sec)} label={t('aloft')} /> : null}
            {f.hexes !== null ? <Num value={String(f.hexes)} label={t('hexes')} /> : null}
          </View>
          {f.day ? <Text style={[type.small, { color: colors.muted }]}>Flown {f.day}</Text> : null}
        </View>
      </Pressable>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingHorizontal: space.md, paddingBottom: space.sm }}>
        <Pressable testID="post-like" accessibilityRole="button" accessibilityLabel={like.on ? t('Unlike') : t('Like')} accessibilityState={{ selected: like.on }}
          onPress={toggleLike} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, minHeight: 44 }}>
          <Animated.View style={{ transform: [{ scale: pop }] }}>
            <Ionicons name={like.on ? 'heart' : 'heart-outline'} size={26} color={like.on ? colors.rival : colors.text} />
          </Animated.View>
          {like.n ? <Text testID="post-likes" style={[type.number, { fontWeight: '700', color: colors.text }]}>{compactNumber(like.n)}</Text> : null}
        </Pressable>
        <Pressable testID="post-comment" accessibilityRole="button" accessibilityLabel={post.comments ? `${post.comments} comments` : t('Comment')}
          onPress={() => (onComment ? onComment() : router.push(`/post/${post.id}?comment=1`))} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, minHeight: 44 }}>
          <Ionicons name="chatbubble-outline" size={24} color={colors.text} />
          {post.comments ? <Text testID="post-comments" style={[type.number, { fontWeight: '700', color: colors.text }]}>{compactNumber(post.comments)}</Text> : null}
        </Pressable>
        <Pressable testID="post-share-button" accessibilityRole="button" accessibilityLabel={t('Share post')} onPress={() => setSharing(true)}
          style={{ paddingVertical: 8, minHeight: 44, justifyContent: 'center' }}>
          <Ionicons name="paper-plane-outline" size={24} color={colors.text} />
        </Pressable>
      </View>

      {post.caption ? <Text testID="post-caption" style={{ paddingHorizontal: space.md, paddingBottom: space.md, fontSize: 15, lineHeight: 21, color: colors.text }}>{post.caption}</Text> : null}
      {menu ? <PostMenu post={post} onClose={() => setMenu(false)} onChanged={onChanged} /> : null}
      {sharing ? <PostShare post={post} onClose={() => setSharing(false)} /> : null}
    </View>
  );
}

function Num({ value, label }: { value: string; label: string }) {
  return (
    <View>
      <Text style={[type.number, { fontSize: 17, fontWeight: '800', color: colors.text }]}>{value}</Text>
      <Text style={[type.small, { color: colors.muted }]}>{label}</Text>
    </View>
  );
}

function PostMenu({ post, onClose, onChanged }: { post: Post; onClose: () => void; onChanged?: () => void }) {
  const [note, setNote] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const run = async (fn: () => Promise<string | null>, ok: string, changed = false) => {
    setBusy(true); setError('');
    const e = await fn();
    setBusy(false);
    if (e) setError(e); else { setDone(ok); if (changed) onChanged?.(); }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel={t('Close')} onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(5,8,20,0.55)', justifyContent: 'flex-end', alignItems: 'center' }}>
        <Pressable testID="post-actions" onPress={() => {}} style={{ width: '100%', maxWidth: 520, backgroundColor: colors.card, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, padding: 20, gap: 10 }}>
          {done ? (
            <>
              <Text testID="post-actions-done" style={{ color: colors.text, fontSize: 15 }}>{done}</Text>
              <Button title={t('Done')} onPress={onClose} />
            </>
          ) : post.is_mine ? (
            <>
              <Button testID="edit-post" icon="create-outline" kind="plain" title={t('Edit caption')} onPress={() => { onClose(); router.push(`/post/new?edit=${post.id}`); }} />
              {confirm
                ? <Button testID="confirm-delete-post" icon="trash" kind="danger" title={t('Delete for good')} onPress={() => run(() => deletePost(post.id), t('Post deleted.'), true)} disabled={busy} />
                : <Button testID="delete-post" icon="trash-outline" kind="danger" title={t('Delete post')} onPress={() => setConfirm(true)} />}
              <Button title={t('Cancel')} kind="plain" onPress={onClose} />
              <ErrorText>{error}</ErrorText>
            </>
          ) : (
            <>
              <Button icon="person-circle-outline" title={t('View profile')} onPress={() => { onClose(); router.push(`/pilot/${post.seed}`); }} />
              <Field label={t('Anything we should know? (optional)')} value={note} onChangeText={setNote} maxLength={500} />
              <Button testID="report-post" icon="flag-outline" kind="plain" title={t('Report post')} onPress={() => run(() => reportPost(post.id, note), t("Thanks. We'll look at it. The pilot isn't told who reported them."))} disabled={busy} />
              <Button testID="block-from-post" icon="eye-off-outline" kind="plain" title={`Block ${post.display_name}`} onPress={() => run(() => setBlocked(post.seed, true), `${post.display_name} is blocked: you won't see each other's posts. Undo it in Profile › Blocked pilots.`, true)} disabled={busy} />
              <Button title={t('Cancel')} kind="plain" onPress={onClose} />
              <ErrorText>{error}</ErrorText>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
