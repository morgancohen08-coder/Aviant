import { gameConfig } from '@airspace/core';
import type { AdsbProvider } from '@airspace/core';
import { adsbFromEnv } from './fr24.ts';
import pg from 'pg';
import { claimJob, completeJob, failJob, type Job } from './jobs.ts';
import { daysBetween, recomputeSeason, rescoreDays, scoreFlightCompetitive, seasonClosed, publishAdsbRule } from './competitive.ts';
import { processFlight, retryAdsb, seasonClock, type ProcessDeps } from './process-flight.ts';
import { FILE_BUCKETS, supabaseStorage, TRACKS_BUCKET } from './storage.ts';
import { syncRegions } from './regions.ts';
import { publishWebPushKey, pushSendersFromEnv, sendPush, vapidFromEnv } from './push.ts';

/** Replay the ranked and club maps for the months a day range touches (open months only). */
async function recomputeDays(deps: ProcessDeps, days: string[]) {
  const clock = seasonClock(deps);
  for (const season of new Set(days.map((d) => d.slice(0, 7)))) {
    if (clock === null || !seasonClosed(season, clock)) await recomputeSeason(deps.db, season);
  }
}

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
      const days = daysBetween(from, to + gameConfig.scoring.taperWindowHours * 3_600_000);
      await rescoreDays(deps.db, job.payload.owner!, days, seasonClock(deps));
      await recomputeDays(deps, days);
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
        const days = daysBetween(from, to + gameConfig.scoring.taperWindowHours * 3_600_000);
        await rescoreDays(deps.db, owner, days, seasonClock(deps));
        await recomputeDays(deps, days);
      }
      return 'crew updated';
    }
    case 'hold_cleared': {
      // A reviewer cleared a held flight: score it now.
      const f = (await deps.db.query('select status from public.flights where id = $1', [job.payload.flight_id])).rows[0];
      if (f?.status !== 'scored') return 'skipped';
      await scoreFlightCompetitive(deps.db, job.payload.flight_id!, seasonClock(deps));
      return 'scored after review';
    }
    case 'push':
      // A message or follow request for a pilot who turned on notifications.
      return sendPush(deps.db, deps.push ?? {}, job.payload.notification_id!, job.payload.at!);
    case 'recompute_season':
      await recomputeDays(deps, [`${job.payload.season}-01`]);
      return 'recomputed';
    case 'delete_file':
      // Tracks by default; post and message photos name their bucket.
      await deps.storage.remove([job.payload.path!], (FILE_BUCKETS as readonly string[]).includes(job.payload.bucket ?? '') ? job.payload.bucket : TRACKS_BUCKET);
      return 'file deleted';
    case 'delete_account': {
      const userId = job.payload.user_id!;
      await deps.storage.remove(await deps.storage.list(userId));
      // Cascades to profile, aircraft, flights, cells, checks.
      await deps.storage.deleteUser(userId);
      // Their holdings are gone: replay this month and last.
      const now = deps.now?.() ?? Date.now();
      await recomputeDays(deps, [new Date(now).toISOString().slice(0, 10), new Date(now - 31 * 86_400_000).toISOString().slice(0, 10)]);
      return 'account deleted';
    }
  }
}

/**
 * Long-running worker. Env: DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, optional FR24_API_TOKEN,
 * optional VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY (+ VAPID_SUBJECT) for web push.
 */
export async function main(adsb?: AdsbProvider) {
  const need = (k: string) => process.env[k] ?? (() => { throw new Error(`Missing env ${k}`); })();
  const db = new pg.Pool({ connectionString: need('DATABASE_URL') });
  const push = pushSendersFromEnv();
  const deps: ProcessDeps = { db, storage: supabaseStorage(need('SUPABASE_URL'), need('SUPABASE_SERVICE_ROLE_KEY')), adsb, push };
  await syncRegions(db);
  await publishWebPushKey(db, vapidFromEnv());
  await publishAdsbRule(db, !!adsb);
  console.log(`Worker started${adsb ? ` with ADS-B provider ${adsb.name}` : ' (no ADS-B provider configured)'}; push: ${Object.keys(push).join(', ') || 'off'}`);
  for (;;) {
    const r = await runOnce(deps);
    if (r) console.log(`${r.job.kind} #${r.job.id}: ${r.outcome}`);
    else await new Promise((res) => setTimeout(res, 2000));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(adsbFromEnv()).catch((e) => { console.error(e); process.exit(1); });
}
