/**
 * Login replay (Morgan): the first time My map opens in a visit, the ranked
 * map starts as it was when you last looked, then the other pilots' aircraft
 * fly what they flew since and the hexes change hands as they pass. About 5 to 13
 * seconds, skippable, and never shown under Reduce motion.
 *
 * The server (map_replay) decides what may be shown; core's planMapReplay and
 * mapReplayFrame work out each moment. Watching or skipping it moves your
 * "last looked" mark forward (mark_map_seen), so each change plays once.
 */
import { cellsToGeoJSON, emblemOrDefault, mapReplayFrame, planMapReplay, type MapReplayInput, type MapReplayPlan } from '@airspace/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import { AircraftAvatar, avatarKind } from '../components/Aircraft';
import { colors } from '../theme';
import { textToH3, type HexFeatures, type MapMarker, type MapOverlay } from './hexes';
import { getSettings } from './settings';
import { supabase } from './supabase';
import { currentSeason } from './time';

type ReplayData = MapReplayInput & { season: string; until: string };
const FRAME_MS = 50;
/** Once per visit: a new visit is a fresh start of the app (or a reload on the web). */
let checked = false;

interface Running {
  plan: MapReplayPlan;
  until: string;
  /** The ranked map now, for the hexes the replay doesn't touch. */
  rest: HexFeatures['features'];
  pilots: Map<number, { name: string; kind: ReturnType<typeof avatarKind>; color: string }>;
  fitTo: [number, number, number, number];
}

const boundsOf = (plan: MapReplayPlan): [number, number, number, number] => {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const l of plan.legs) for (const [lon, lat] of l.path) { w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat); }
  const pad = 0.04;
  return [w - pad, s - pad, e + pad, n + pad];
};

export function useLoginReplay(enabled: boolean) {
  const [run, setRun] = useState<Running | null>(null);
  const [t, setT] = useState(0);
  const stopped = useRef(false);

  const finish = useCallback((until: string) => {
    stopped.current = true;
    setRun(null);
    supabase.rpc('mark_map_seen', { p_until: until }).then(() => {});
  }, []);

  useEffect(() => {
    if (!enabled || checked) return;
    checked = true;
    (async () => {
      const { data, error } = await supabase.rpc('map_replay', { p_season: currentSeason() });
      if (error || !data) return;
      const r = data as ReplayData;
      const plan = planMapReplay(r);
      const still = getSettings().reduceMotion || (await AccessibilityInfo.isReduceMotionEnabled().catch(() => false));
      if (!plan.legs.length || still) { finish(r.until); return; }
      const { data: now } = await supabase.rpc('competitive_map', { p_season: r.season }).select('cell::text, is_me');
      const rows = (now ?? []) as unknown as { cell: string; is_me: boolean }[];
      const rest = rows.filter((x) => !plan.touched.has(textToH3(x.cell)))
        .map((x) => cellsToGeoJSON([textToH3(x.cell)], { kind: x.is_me ? 'mine' : 'rival' }).features[0]!);
      const pilots = new Map(r.pilots.map((p) => {
        const e = emblemOrDefault(p.emblem, p.seed);
        return [p.k, { name: p.name, kind: avatarKind(e), color: e.color }] as const;
      }));
      stopped.current = false;
      setT(0);
      setRun({ plan, until: r.until, rest, pilots, fitTo: boundsOf(plan) });
    })();
  }, [enabled, finish]);

  // The clock.
  useEffect(() => {
    if (!run) return;
    let start: number | null = null, last = 0, raf = 0;
    const tick = (now: number) => {
      if (stopped.current) return;
      start ??= now;
      const el = now - start;
      if (now - last >= FRAME_MS || el >= run.plan.totalMs) { last = now; setT(el); }
      if (el >= run.plan.totalMs) { finish(run.until); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run, finish]);

  const frame = useMemo(() => (run ? mapReplayFrame(run.plan, t) : null), [run, t]);
  const view = useMemo(() => {
    if (!run || !frame) return null;
    const hexes: HexFeatures = {
      type: 'FeatureCollection',
      features: [...run.rest, ...frame.cells.map((c) => cellsToGeoJSON([c.cell], { kind: c.fresh ? 'taken' : c.mine ? 'mine' : 'rival' }).features[0]!)],
    };
    const overlay: MapOverlay = { route: frame.trails.filter((l) => l.length > 1), fitTo: run.fitTo };
    const markers: MapMarker[] = frame.planes.map((p) => {
      const who = run.pilots.get(p.pilot);
      return {
        id: `leg-${p.leg}`,
        lngLat: p.at,
        node: (
          <View style={{ alignItems: 'center' }} accessibilityLabel={who?.name}>
            <AircraftAvatar kind={who?.kind ?? 'plane'} color={who?.color ?? colors.rival} size={40} heading={p.heading} />
            {who ? (
              <Text numberOfLines={1} style={{ marginTop: -4, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, overflow: 'hidden', backgroundColor: colors.card, color: colors.text, fontSize: 11, fontWeight: '800' }}>{who.name}</Text>
            ) : null}
          </View>
        ),
      };
    });
    return { hexes, overlay, markers, fitTo: run.fitTo };
  }, [run, frame]);

  return { replay: view, skip: () => { if (run) finish(run.until); } };
}
