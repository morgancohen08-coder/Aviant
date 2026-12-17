-- Test-data wipe before the beta (Morgan, 17 Dec 2026): flights and everything scored from them,
-- posts with their likes and comments, and chats. Accounts, profiles, follows, clubs, blocks,
-- emblems and settings stay. Deleting rows queues delete_file jobs (track files, post and
-- message photos) through the existing triggers, so the worker removes the stored files.
\set ON_ERROR_STOP on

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
