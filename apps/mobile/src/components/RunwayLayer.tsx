import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import type { Runway } from '@airspace/core';
import { useEffect, useRef, useState } from 'react';
import { allRunways, runwayKeeper, runwayLayers } from '../lib/runways';

/**
 * Native: the cartoon runway diagrams (see lib/runways.ts), one source, six
 * line layers and the runway numbers, with only the runways near the view.
 */
export default function RunwayLayer({ view, zoom }: { view: [number, number, number, number] | null; zoom: number }) {
  const [runways, setRunways] = useState<Runway[] | null>(null);
  const keeper = useRef(runwayKeeper()).current;
  const [data, setData] = useState<object>({ type: 'FeatureCollection', features: [] });
  useEffect(() => { allRunways().then(setRunways); }, []);
  useEffect(() => {
    if (!runways) return;
    const d = keeper(runways, view, zoom);
    if (d) setData(d);
  }, [runways, view?.join(), zoom]);
  return (
    <GeoJSONSource id="runways" data={data as GeoJSON.FeatureCollection}>
      {runwayLayers().map((l) => (
        <Layer key={l.id} id={l.id} type={l.type as never} minzoom={l.minzoom} filter={l.filter as never} layout={l.layout as never} paint={l.paint as never} />
      ))}
    </GeoJSONSource>
  );
}
