/** Native: the runways ship inside the app (there is no web server to fetch from), packed small (see packRunways). */
import data from '../../public/runways.json';
export const loadRunwayRows = async (): Promise<string> => (data as { rows: string }).rows;
