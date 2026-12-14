/**
 * The project's web address from anything that names the project: the session
 * pooler link (user postgres.<ref>), a direct link (db.<ref>.supabase.co), the
 * Project URL itself, or a dashboard link (supabase.com/dashboard/project/<ref>).
 */
export function projectUrl(text: string): string | null {
  const ref = text.match(/postgres\.([a-z0-9]{20})[:@]/)?.[1]
    ?? text.match(/(?:^|[/@.])(?:db\.)?([a-z0-9]{20})\.supabase\.(?:co|com)\b/)?.[1]
    ?? text.match(/\/project\/([a-z0-9]{20})\b/)?.[1];
  return ref ? `https://${ref}.supabase.co` : null;
}
