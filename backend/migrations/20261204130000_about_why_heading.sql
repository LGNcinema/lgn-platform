-- About > Life > Numbers (Karson, 2026-12): the heading "Why “Life > Numbers”?"
-- reads "Why Life > Numbers?", without the quotation marks. In the working
-- copy and in the published snapshot, so the change is live without a
-- republish. Only that exact heading is touched; an edited one is left as is.

UPDATE about_sections
SET heading = 'Why Life > Numbers?'
WHERE heading = 'Why “Life > Numbers”?';

-- The snapshot is JSON: the quotes appear as characters, or (if an older
-- publish escaped them) as “ / ”.
UPDATE about_published
SET content = replace(
        replace(content, '"Why “Life > Numbers”?"', '"Why Life > Numbers?"'),
        '"Why “Life > Numbers”?"', '"Why Life > Numbers?"')
WHERE content LIKE '%Why “Life > Numbers”?%' OR content LIKE '%Why “Life > Numbers”?%';
