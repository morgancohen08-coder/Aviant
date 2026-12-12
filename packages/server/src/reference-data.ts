import type { Airport, RegistryAircraft } from '@airspace/core';
import type pg from 'pg';

const BATCH = 2000;

/** Insert or update airports (OurAirports rows). */
export async function importAirports(db: pg.Pool | pg.PoolClient, airports: Airport[]): Promise<number> {
  for (let i = 0; i < airports.length; i += BATCH) {
    const b = airports.slice(i, i + BATCH);
    await db.query(
      `insert into public.airports (ident, name, type, country, region, municipality, elevation_ft, lat, lon)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::int[], $8::float8[], $9::float8[])
       on conflict (ident) do update set name = excluded.name, type = excluded.type, country = excluded.country,
         region = excluded.region, municipality = excluded.municipality, elevation_ft = excluded.elevation_ft,
         lat = excluded.lat, lon = excluded.lon, updated_at = now()`,
      [b.map((a) => a.ident), b.map((a) => a.name), b.map((a) => a.type), b.map((a) => a.country), b.map((a) => a.region),
        b.map((a) => a.municipality), b.map((a) => (a.elevationFt == null || !Number.isFinite(a.elevationFt) ? null : Math.round(a.elevationFt))),
        b.map((a) => a.lat), b.map((a) => a.lon)],
    );
  }
  return airports.length;
}

/** Insert or update register rows (make, model, engine, speed and class only). */
export async function importRegistry(db: pg.Pool | pg.PoolClient, rows: RegistryAircraft[]): Promise<number> {
  for (let i = 0; i < rows.length; i += BATCH) {
    const b = rows.slice(i, i + BATCH);
    await db.query(
      `insert into public.registry_aircraft (registration, country, make, model, engine_type, engines, cruise_ktas, class, source)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::int[], $7::int[], $8::text[], $9::text[])
       on conflict (registration) do update set country = excluded.country, make = excluded.make, model = excluded.model,
         engine_type = excluded.engine_type, engines = excluded.engines, cruise_ktas = excluded.cruise_ktas,
         class = excluded.class, source = excluded.source, updated_at = now()`,
      [b.map((r) => r.registration), b.map((r) => r.country), b.map((r) => r.make), b.map((r) => r.model), b.map((r) => r.engineType),
        b.map((r) => r.engines), b.map((r) => r.cruiseKtas), b.map((r) => r.aircraftClass), b.map((r) => r.source)],
    );
  }
  return rows.length;
}
