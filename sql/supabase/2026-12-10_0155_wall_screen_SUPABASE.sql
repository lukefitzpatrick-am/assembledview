-- 0155 wall_screen (wall screen discovery D1 to D6), marker key 0135_wall_screen
-- (authored as 0135; applied 10 Dec 2026). Supabase SQL Editor.
-- 1. Run BEFORE and check each value. 2. Run the DO block. 3. Run AFTER.

-- ===================== 1. BEFORE (read only) =====================
SELECT count(*) AS marker_rows FROM public.migration_markers WHERE key = '0135_wall_screen'; -- expect 0
SELECT to_regclass('public.screen_snapshots') AS snapshots, to_regclass('public.screen_links') AS links; -- expect both null

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0135_wall_screen') THEN
    RAISE EXCEPTION 'marker 0135_wall_screen already exists - nothing done';
  END IF;

  CREATE TABLE public.screen_snapshots (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    built_at     timestamptz NOT NULL DEFAULT now(),
    payload      jsonb NOT NULL,
    duration_ms  integer,
    CONSTRAINT screen_snapshots_payload_check CHECK (jsonb_typeof(payload) = 'object')
  );
  CREATE INDEX screen_snapshots_built_at_idx ON public.screen_snapshots (built_at DESC);

  CREATE TABLE public.screen_links (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    label         text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    created_by    text NOT NULL,
    expires_at    timestamptz,
    revoked_at    timestamptz,
    revoked_by    text,
    last_seen_at  timestamptz,
    CONSTRAINT screen_links_label_check CHECK (char_length(btrim(label)) BETWEEN 1 AND 80),
    CONSTRAINT screen_links_revoked_pair_check CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
  );

  COMMENT ON TABLE public.screen_snapshots IS 'Wall screen: aggregate snapshot per build, no dollar amounts (0135).';
  COMMENT ON TABLE public.screen_links IS 'Wall screen: signed, revocable device links; token not stored (0135).';

  ALTER TABLE public.screen_snapshots ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.screen_links     ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0135_wall_screen', 'Wall screen phase 1: screen_snapshots, screen_links. Empty, RLS on, no ava grant.');
  RAISE NOTICE '0135 applied: screen_snapshots and screen_links created, RLS on, marker written.';
END
$$;

-- ===================== 3. AFTER (read only) =====================
SELECT key, applied_at FROM public.migration_markers WHERE key = '0135_wall_screen'; -- expect 1 row
SELECT relname, relrowsecurity FROM pg_class
 WHERE relname IN ('screen_snapshots', 'screen_links') ORDER BY relname; -- expect both true
SELECT count(*) FROM public.screen_snapshots; -- expect 0
SELECT count(*) FROM public.screen_links;     -- expect 0

-- ===================== Rollback (only if you must undo) =====================
-- BEGIN;
-- DROP TABLE public.screen_links;
-- DROP TABLE public.screen_snapshots;
-- DELETE FROM public.migration_markers WHERE key = '0135_wall_screen';
-- COMMIT;
