-- 003 (Postgres): wie komt er? De vrijwilliger vult bij het accepteren in hoe de
-- aanvrager hem of haar herkent. De gegevens horen bij één aanvraag en
-- verdwijnen met die aanvraag (annuleren of leegmaken); er komt geen
-- profiel van de vrijwilliger bij.

ALTER TABLE help_requests ADD COLUMN volunteer_name TEXT;
ALTER TABLE help_requests ADD COLUMN volunteer_gender TEXT
  CHECK (volunteer_gender IS NULL
         OR volunteer_gender IN ('woman', 'man', 'non_binary', 'not_shared'));
ALTER TABLE help_requests ADD COLUMN volunteer_age INTEGER
  CHECK (volunteer_age IS NULL OR volunteer_age BETWEEN 18 AND 99);
ALTER TABLE help_requests ADD COLUMN volunteer_clothing TEXT;