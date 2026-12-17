-- Test-data wipe before the beta (Morgan, 17 Dec 2026): flights and everything scored from them,
-- posts with their likes and comments, and chats. Accounts, profiles, follows, clubs, blocks,
-- emblems and settings stay. Deleting rows queues delete_file jobs (track files, post and
-- message photos) through the existing triggers; they're held for a week before the worker runs them.
\set ON_ERROR_STOP on

-- Backup first, inside the database: a private schema (no API access) with a copy of every table
-- touched below. Restore by inserting back from it; drop the schema once the beta is settled.
create schema wipe_backup_20261217;
revoke all on schema wipe_backup_20261217 from public, anon, authenticated;
create table wipe_backup_20261217.flights as select * from public.flights;
create table wipe_backup_20261217.flight_cells as select * from public.flight_cells;
create table wipe_backup_20261217.flight_tracks as select * from public.flight_tracks;
create table wipe_backup_20261217.flight_visits as select * from public.flight_visits;
create table wipe_backup_20261217.adsb_checks as select * from public.adsb_checks;
create table wipe_backup_20261217.flight_crew as select * from public.flight_crew;
create table wipe_backup_20261217.crew_invites as select * from public.crew_invites;
create table wipe_backup_20261217.flight_takeovers as select * from public.flight_takeovers;
create table wipe_backup_20261217.personal_cells as select * from public.personal_cells;
create table wipe_backup_20261217.personal_airports as select * from public.personal_airports;
create table wipe_backup_20261217.ranked_changes as select * from public.ranked_changes;
create table wipe_backup_20261217.club_cells as select * from public.club_cells;
create table wipe_backup_20261217.daily_points as select * from public.daily_points;
create table wipe_backup_20261217.daily_distance as select * from public.daily_distance;
create table wipe_backup_20261217.posts as select * from public.posts;
create table wipe_backup_20261217.post_likes as select * from public.post_likes;
create table wipe_backup_20261217.post_comments as select * from public.post_comments;
create table wipe_backup_20261217.conversations as select * from public.conversations;
create table wipe_backup_20261217.conversation_members as select * from public.conversation_members;
create table wipe_backup_20261217.messages as select * from public.messages;
create table wipe_backup_20261217.message_reactions as select * from public.message_reactions;
create table wipe_backup_20261217.notifications as select * from public.notifications;
create table wipe_backup_20261217.reports as select * from public.reports;
create table wipe_backup_20261217.jobs as select * from public.jobs;

-- Posts (likes and comments cascade; photo files queued by posts_delete_photos).
delete from public.reports where reason in ('post', 'message', 'comment');
delete from public.posts;

-- Chats (members, reactions and message notifications cascade; photo files queued).
delete from public.messages;
delete from public.conversations;

-- Flights (cells, tracks, visits, ADS-B checks, crew, takeovers, daily points cascade; track files queued).
delete from public.flights;

-- Maps and scores built from flights.
delete from public.personal_cells;
delete from public.personal_airports;
delete from public.ranked_changes;
delete from public.club_cells;
delete from public.daily_points;
delete from public.daily_distance;

-- Nothing left to score or rescore; keep the file deletions.
delete from public.jobs where kind <> 'delete_file' and status in ('pending', 'running', 'failed');

-- Stored files (tracks, photos) are removed by the worker a week from now, so they can still be restored until then.
update public.jobs set run_after = now() + interval '7 days' where kind = 'delete_file' and status = 'pending';
select count(*) as tables_backed_up from information_schema.tables where table_schema = 'wipe_backup_20261217';
