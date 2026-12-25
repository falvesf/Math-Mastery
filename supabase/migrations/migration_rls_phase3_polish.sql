-- ============================================================
-- FASE 3 (POLIMENTO): SEARCH_PATH + REVOKE ANON EM RPCs + POLÍTICAS DUPLICADAS
-- Execute manualmente no Supabase SQL Editor.
-- ============================================================

-- 1. Fixar `search_path = public` nas funções e triggers apontados pelo Advisor
DO $$
DECLARE
  fn record;
  target_names text[] := ARRAY[
    'get_user_tenant',
    'auto_assign_tenant_id',
    'forge_cost_for_level',
    'guard_student_banks_write',
    'apply_quest_reward',
    'collect_combat_coin',
    'award_spectate_coins',
    'guard_user_items_update',
    'guard_user_items_delete',
    '_bank_tier_for_total',
    '_bank_total_patrimony'
  ];
BEGIN
  FOR fn IN (
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY(target_names)
  ) LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public', fn.sig);
  END LOOP;
END $$;

-- 2. Revogar `PUBLIC` e `anon` das funções SECURITY DEFINER (mantendo `authenticated`)
--    Exceção: `verify_local_login` precisa ser acessível antes do login (`anon` + `authenticated`).
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN (
    SELECT p.proname, p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
      AND p.proname NOT IN ('handle_new_user')
  ) LOOP
    IF fn.proname = 'verify_local_login' THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn.sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', fn.sig);
    ELSE
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', fn.sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn.sig);
    END IF;
  END LOOP;
END $$;

-- 3. Remover políticas duplicadas em `roles`, `role_permissions` e `user_roles`
--    (somente se já houver outra política ativa na tabela)
DO $$
DECLARE
  t text;
  other_count int;
  pol_name text;
BEGIN
  FOREACH t IN ARRAY ARRAY['roles', 'role_permissions', 'user_roles'] LOOP
    pol_name := t || '_auth_all';
    SELECT COUNT(*) INTO other_count
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = t AND policyname <> pol_name;

    IF other_count > 0 THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol_name, t);
    END IF;
  END LOOP;
END $$;
