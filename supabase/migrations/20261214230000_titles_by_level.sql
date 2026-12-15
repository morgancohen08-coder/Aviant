-- Titles come with explorer levels (Morgan): a new one every 5 levels.
-- Level n needs 10·(n-1)² distinct hexes, so each title is a hexes threshold.
-- Mirrors TITLES in packages/core/src/rewards.ts (a test keeps them in step).
-- A title already worn stays on until the pilot changes it.
update public.rewards r set milestone = v.milestone, stat = v.stat, threshold = v.threshold
from (values
  ('aviator', 'level-5', 'hexes', 160),
  ('navigator', 'level-10', 'hexes', 810),
  ('pathfinder', 'level-15', 'hexes', 1960),
  ('trusted-crew', 'level-20', 'hexes', 3610),
  ('globetrotter', 'level-25', 'hexes', 5760),
  ('first-officer', 'level-30', 'hexes', 8410),
  ('cartographer', 'level-35', 'hexes', 11560),
  ('map-maker', 'level-40', 'hexes', 15210),
  ('captain', 'level-45', 'hexes', 19360),
  ('old-hand', 'level-50', 'hexes', 24010),
  ('ambassador', 'level-55', 'hexes', 29160),
  ('senior-captain', 'level-60', 'hexes', 34810)
) as v(id, milestone, stat, threshold)
where r.id = v.id and r.kind = 'title';
