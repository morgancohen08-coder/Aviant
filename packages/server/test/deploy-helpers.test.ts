/** Helpers behind `npm run deploy:worker` that need no network. */
import { describe, expect, it } from 'vitest';
import { projectUrl } from '../../../scripts/lib/supabase-project.ts';

describe('projectUrl', () => {
  const ref = 'abcdefghijklmnopqrst';
  const want = `https://${ref}.supabase.co`;
  it('reads the project from the session pooler link', () => {
    expect(projectUrl(`postgresql://postgres.${ref}:p%40ss@aws-1-ca-central-1.pooler.supabase.com:5432/postgres`)).toBe(want);
  });
  it('reads it from a direct link, the Project URL, an API path or a dashboard link', () => {
    expect(projectUrl(`postgresql://postgres:pw@db.${ref}.supabase.co:5432/postgres`)).toBe(want);
    expect(projectUrl(`${want}/`)).toBe(want);
    expect(projectUrl(`${want}/rest/v1/`)).toBe(want);
    expect(projectUrl(`https://supabase.com/dashboard/project/${ref}/settings/api`)).toBe(want);
  });
  it('gives up on anything else', () => {
    expect(projectUrl('postgresql://postgres:postgres@127.0.0.1:54322/postgres')).toBeNull();
    expect(projectUrl('http://127.0.0.1:54321')).toBeNull();
  });
});
