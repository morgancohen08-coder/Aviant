import { gameConfig } from '@airspace/core';
import type { AdsbProvider } from '@airspace/core';
import pg from 'pg';
import { claimJob, completeJob, failJob, type Job } from './jobs.ts';
import { daysBetween, rescoreDays } from './competitive.ts';
import { processFlight, retryAdsb, seasonClock, type ProcessDeps } from './process-flight.ts';
import { supabaseStorage } from './storage.ts';
import { syncRegions } from './regions.ts';

/** Run one job if there is one. Returns what happened, for tests and logs. */
export async function runOnce(deps: ProcessDeps): Promise<{ job: Job; outcome: string } | null> {
  const job = await claimJob(deps.db);
  if (!job) return null;
  try {
    const outcome = await handle(deps, job);
    await completeJob(deps.db, job.id);
    return { job, outcome };
  } catch (e) {
    await failJob(deps.db, job, e);
    if (job.kind === 'process_flight') {
      await deps.db.query(`update public.flights set status = 'error' where id = $1 and status = 'processing'`, [job.payload.flight_id]);
    }
    return { job, outcome: `error: ${e instanceof Error ? e.message : e}` };
  }
}

/** Drain the queue (tests and one-off runs). */
export async function runUntilEmpty(deps: ProcessDeps, max = 1000) {
  const results = [];
  for (let i = 0; i < max; i++) {
    const r = await runOnce(deps);
    if (!r) break;
    results.push(r);
  }
  return results;
}

async function handle(deps: ProcessDeps, job: Job): Promise<string> {
  switch (job.kind) {
    case 'process_flight':
      return processFlight(deps, job.payload.flight_id!);
    case 'verify_adsb':
      return retryAdsb(deps, job.payload.flight_id!);
    case 'rescore_days': {
      const from = Date.parse(job.payload.from!), to = Date.parse(job.payload.to ?? job.payload.from!);
      // Flights in the following taper window may have been affected too.
      await rescoreDays(deps.db, job.payload.owner!, daysBetween(from, to + gameConfig.scoring.taperWindowHours * 3_600_000), seasonClock(deps));
      return 'rescored';
    }
    case 'crew_changed': {
      // A crew member joined or left a flight (or it was deleted): rebuild their map and stamps, rescore their days.
      const owner = job.payload.owner!;
      const onFlight = (await deps.db.query('select 1 from public.flight_crew where flight_id = $1 and member = $2', [job.payload.flight_id, owner])).rowCount;
      if (onFlight) await deps.db.query('select public.add_crew_flight_to_map($1, $2)', [job.payload.flight_id, owner]);
      else await deps.db.query('select public.rebuild_personal_cells($1), public.rebuild_personal_airports($1)', [owner]);
      if (job.payload.from) {
        const from = Date.parse(job.payload.from), to = Date.parse(job.payload.to ?? job.payload.from);
        await rescoreDays(deps.db, owner, daysBetween(from, to + gameConfig.scoring.taperWindowHours * 3_600_000), seasonClock(deps));
      }
      return 'crew updated';
    }
    case 'delete_file':
      await deps.storage.remove([job.payload.path!]);
      return 'file deleted';
    case 'delete_account': {
      const userId = job.payload.user_id!;
      await deps.storage.remove(await deps.storage.list(userId));
      // Cascades to profile, aircraft, flights, cells, checks.
      await deps.storage.deleteUser(userId);
      return 'account deleted';
    }
  }
}

/** Long-running worker. Env: DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. */
export async function main(adsb?: AdsbProvider) {
  const need = (k: string) => process.env[k] ?? (() => { throw new Error(`Missing env ${k}`); })();
  const db = new pg.Pool({ connectionString: need('DATABASE_URL') });
  const deps: ProcessDeps = { db, storage: supabaseStorage(need('SUPABASE_URL'), need('SUPABASE_SERVICE_ROLE_KEY')), adsb };
  await syncRegions(db);
  console.log(`Worker started${adsb ? ` with ADS-B provider ${adsb.name}` : ' (no ADS-B provider configured)'}`);
  for (;;) {
    const r = await runOnce(deps);
    if (r) console.log(`${r.job.kind} #${r.job.id}: ${r.outcome}`);
    else await new Promise((res) => setTimeout(res, 2000));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
