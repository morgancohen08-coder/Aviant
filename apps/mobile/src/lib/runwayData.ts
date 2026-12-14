/** Native: the runways ship inside the app (there is no web server to fetch from). */
import data from '../../public/runways.json';
export const RUNWAY_DATA = data as unknown as GeoJSON.FeatureCollection;
