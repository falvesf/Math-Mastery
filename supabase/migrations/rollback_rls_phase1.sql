-- ============================================================
-- ROLLBACK DE EMERGÊNCIA DA FASE 1 DE RLS
-- Use somente se precisar desativar imediatamente a Fase 1.
-- ============================================================

DO $$
DECLARE
  rec record;
  r record;
BEGIN
  FOR rec IN (
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND rowsecurity = true
  ) LOOP
    EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', rec.tablename);
    FOR r IN (
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = rec.tablename
    ) LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, rec.tablename);
    END LOOP;
  END LOOP;
END $$;
