import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import { RUNWAY_DATA } from '../lib/runwayData';
import { runwayLayers } from '../lib/runways';

/** Native: the cartoon runway diagrams (see lib/runways.ts), one source, six line layers and the runway numbers. */
export default function RunwayLayer() {
  return (
    <GeoJSONSource id="runways" data={RUNWAY_DATA}>
      {runwayLayers().map((l) => (
        <Layer key={l.id} id={l.id} type={l.type as never} minzoom={l.minzoom} filter={l.filter as never} layout={l.layout as never} paint={l.paint as never} />
      ))}
    </GeoJSONSource>
  );
}
