-- Row counts for every table in public, storage objects per bucket, and accounts. Counts only, no contents.
select table_name as "table",
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::bigint as rows
from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1;
select bucket_id as bucket, count(*) as files, pg_size_pretty(sum(coalesce((metadata->>'size')::bigint, 0))) as size from storage.objects group by 1 order by 1;
select count(*) as accounts from auth.users;
select status, kind, count(*) from public.jobs group by 1, 2 order by 1, 2;
