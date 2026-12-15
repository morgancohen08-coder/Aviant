import type pg from 'pg';

export type JobKind = 'process_flight' | 'verify_adsb' | 'delete_file' | 'delete_account' | 'rescore_days' | 'crew_changed' | 'recompute_season' | 'hold_cleared' | 'push';

export interface Job {
  id: number;
  kind: JobKind;
  payload: Record<string, string>;
  attempts: number;
}

export const MAX_ATTEMPTS = 5;

/** Claim the oldest runnable job. Safe with several workers (SKIP LOCKED). */
export async function claimJob(db: pg.Pool): Promise<Job | null> {
  const { rows } = await db.query<Job>(`
    update public.jobs set status = 'running', attempts = attempts + 1, updated_at = now()
    where id = (
      select id from public.jobs
      where status = 'pending' and run_after <= now()
      order by run_after, id
      for update skip locked
      limit 1
    )
    returning id, kind, payload, attempts`);
  return rows[0] ?? null;
}

export async function completeJob(db: pg.Pool, id: number): Promise<void> {
  await db.query(`update public.jobs set status = 'done', updated_at = now() where id = $1`, [id]);
}

/** Retry with backoff (30 s, 2 min, 8 min, ...) until MAX_ATTEMPTS, then mark failed. */
export async function failJob(db: pg.Pool, job: Job, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  const final = job.attempts >= MAX_ATTEMPTS;
  await db.query(
    `update public.jobs set status = $2, last_error = $3, updated_at = now(),
       run_after = now() + make_interval(secs => $4)
     where id = $1`,
    [job.id, final ? 'failed' : 'pending', message.slice(0, 2000), 30 * 4 ** (job.attempts - 1)],
  );
}
