-- ============================================================
-- FASE 1: RLS SEGURO SEM RECURSÃO + BLOQUEIO DE ACESSO ANÔNIMO
-- Execute manualmente no Supabase SQL Editor.
--
-- O que esta Fase 1 faz (Risco Zero):
--  1) Cria funções auxiliares SECURITY DEFINER (sem recursão em `users`).
--  2) Remove quaisquer políticas antigas/quebradas antes de ativar o RLS.
--  3) Bloqueia 100% o acesso anônimo (`anon`) em todas as tabelas listadas.
--  4) Aplica controle estrito de escrita por dono (`auth.uid()`) ou staff
--     (`superadmin`/`admin`/`teacher`/`coordinator`) onde o front-end já
--     opera por dono/staff, mantendo compatibilidade com Bazar, Rankings,
--     Impersonação e `system_collections` (já protegidos pelos triggers
--     de integridade `trg_user_items_guard_*` e `trg_student_banks_guard`).
-- ============================================================

-- 1. Funções auxiliares sem recursão (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.rls_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.users WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.rls_is_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.rls_user_role() = 'superadmin', false);
$$;

CREATE OR REPLACE FUNCTION public.rls_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.rls_user_role() IN ('superadmin', 'admin'), false);
$$;

CREATE OR REPLACE FUNCTION public.rls_is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.rls_user_role() IN ('superadmin', 'admin', 'teacher', 'coordinator'), false);
$$;

-- 2. Limpar políticas antigas que estavam inativas (evita reativar regras quebradas)
DO $$
DECLARE
  t text;
  r record;
  target_tables text[] := ARRAY[
    'users',
    'user_items',
    'store_items',
    'quests',
    'quest_attempts',
    'xp_logs',
    'question_bank',
    'models_3d',
    'user_themes',
    'user_friends',
    'chat_conversations',
    'chat_messages',
    'pre_authorized_students',
    'system_collections'
  ];
BEGIN
  FOREACH t IN ARRAY target_tables LOOP
    FOR r IN (
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t
    ) LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, t);
    END LOOP;
  END LOOP;
END $$;

-- ============================================================
-- 3. Ativar RLS e criar políticas seguras (somente `authenticated`)
-- ============================================================

-- USERS
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "users_auth_select" ON public.users
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "users_auth_insert" ON public.users
  FOR INSERT TO authenticated WITH CHECK (id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "users_auth_update" ON public.users
  FOR UPDATE TO authenticated USING (id = auth.uid() OR public.rls_is_staff())
  WITH CHECK (id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "users_staff_delete" ON public.users
  FOR DELETE TO authenticated USING (public.rls_is_admin());

-- USER_ITEMS (Bazar usa transferência entre alunos no cliente; integridade protegida pelos triggers)
ALTER TABLE public.user_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user_items_auth_select" ON public.user_items
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "user_items_auth_insert" ON public.user_items
  FOR INSERT TO authenticated WITH CHECK (student_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "user_items_auth_update" ON public.user_items
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "user_items_owner_or_staff_delete" ON public.user_items
  FOR DELETE TO authenticated USING (student_id = auth.uid() OR public.rls_is_staff());

-- STORE_ITEMS
ALTER TABLE public.store_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "store_items_auth_select" ON public.store_items
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "store_items_staff_insert" ON public.store_items
  FOR INSERT TO authenticated WITH CHECK (public.rls_is_staff());
CREATE POLICY "store_items_staff_update" ON public.store_items
  FOR UPDATE TO authenticated USING (public.rls_is_staff()) WITH CHECK (public.rls_is_staff());
CREATE POLICY "store_items_staff_delete" ON public.store_items
  FOR DELETE TO authenticated USING (public.rls_is_staff());

-- QUESTS
ALTER TABLE public.quests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "quests_auth_select" ON public.quests
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "quests_staff_insert" ON public.quests
  FOR INSERT TO authenticated WITH CHECK (public.rls_is_staff());
CREATE POLICY "quests_staff_update" ON public.quests
  FOR UPDATE TO authenticated USING (public.rls_is_staff()) WITH CHECK (public.rls_is_staff());
CREATE POLICY "quests_staff_delete" ON public.quests
  FOR DELETE TO authenticated USING (public.rls_is_staff());

-- QUEST_ATTEMPTS
ALTER TABLE public.quest_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "quest_attempts_auth_select" ON public.quest_attempts
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "quest_attempts_owner_insert" ON public.quest_attempts
  FOR INSERT TO authenticated WITH CHECK (student_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "quest_attempts_owner_update" ON public.quest_attempts
  FOR UPDATE TO authenticated USING (student_id = auth.uid() OR public.rls_is_staff())
  WITH CHECK (student_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "quest_attempts_staff_delete" ON public.quest_attempts
  FOR DELETE TO authenticated USING (public.rls_is_staff());

-- XP_LOGS
ALTER TABLE public.xp_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "xp_logs_auth_select" ON public.xp_logs
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "xp_logs_auth_insert" ON public.xp_logs
  FOR INSERT TO authenticated WITH CHECK (student_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "xp_logs_staff_update" ON public.xp_logs
  FOR UPDATE TO authenticated USING (public.rls_is_staff()) WITH CHECK (public.rls_is_staff());
CREATE POLICY "xp_logs_staff_delete" ON public.xp_logs
  FOR DELETE TO authenticated USING (public.rls_is_staff());

-- QUESTION_BANK
ALTER TABLE public.question_bank ENABLE ROW LEVEL SECURITY;
CREATE POLICY "question_bank_auth_select" ON public.question_bank
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "question_bank_staff_insert" ON public.question_bank
  FOR INSERT TO authenticated WITH CHECK (public.rls_is_staff());
CREATE POLICY "question_bank_staff_update" ON public.question_bank
  FOR UPDATE TO authenticated USING (public.rls_is_staff()) WITH CHECK (public.rls_is_staff());
CREATE POLICY "question_bank_staff_delete" ON public.question_bank
  FOR DELETE TO authenticated USING (public.rls_is_staff());

-- MODELS_3D
ALTER TABLE public.models_3d ENABLE ROW LEVEL SECURITY;
CREATE POLICY "models_3d_auth_select" ON public.models_3d
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "models_3d_staff_insert" ON public.models_3d
  FOR INSERT TO authenticated WITH CHECK (public.rls_is_staff());
CREATE POLICY "models_3d_staff_update" ON public.models_3d
  FOR UPDATE TO authenticated USING (public.rls_is_staff()) WITH CHECK (public.rls_is_staff());
CREATE POLICY "models_3d_staff_delete" ON public.models_3d
  FOR DELETE TO authenticated USING (public.rls_is_staff());

-- USER_THEMES
ALTER TABLE public.user_themes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user_themes_select" ON public.user_themes
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR is_global = true OR public.rls_is_staff());
CREATE POLICY "user_themes_insert" ON public.user_themes
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "user_themes_update" ON public.user_themes
  FOR UPDATE TO authenticated USING (user_id = auth.uid() OR public.rls_is_staff())
  WITH CHECK (user_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "user_themes_delete" ON public.user_themes
  FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.rls_is_staff());

-- USER_FRIENDS
ALTER TABLE public.user_friends ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user_friends_select" ON public.user_friends
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR friend_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "user_friends_insert" ON public.user_friends
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() OR friend_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "user_friends_delete" ON public.user_friends
  FOR DELETE TO authenticated USING (user_id = auth.uid() OR friend_id = auth.uid() OR public.rls_is_staff());

-- CHAT_CONVERSATIONS
ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "chat_conversations_select" ON public.chat_conversations
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR peer_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "chat_conversations_insert" ON public.chat_conversations
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() OR peer_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "chat_conversations_update" ON public.chat_conversations
  FOR UPDATE TO authenticated USING (user_id = auth.uid() OR peer_id = auth.uid() OR public.rls_is_staff())
  WITH CHECK (user_id = auth.uid() OR peer_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "chat_conversations_delete" ON public.chat_conversations
  FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.rls_is_staff());

-- CHAT_MESSAGES
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "chat_messages_select" ON public.chat_messages
  FOR SELECT TO authenticated USING (sender_id = auth.uid() OR recipient_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "chat_messages_insert" ON public.chat_messages
  FOR INSERT TO authenticated WITH CHECK (sender_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "chat_messages_update" ON public.chat_messages
  FOR UPDATE TO authenticated USING (sender_id = auth.uid() OR recipient_id = auth.uid() OR public.rls_is_staff())
  WITH CHECK (sender_id = auth.uid() OR recipient_id = auth.uid() OR public.rls_is_staff());
CREATE POLICY "chat_messages_delete" ON public.chat_messages
  FOR DELETE TO authenticated USING (sender_id = auth.uid() OR public.rls_is_staff());

-- PRE_AUTHORIZED_STUDENTS
ALTER TABLE public.pre_authorized_students ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pre_auth_auth_select" ON public.pre_authorized_students
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "pre_auth_staff_insert" ON public.pre_authorized_students
  FOR INSERT TO authenticated WITH CHECK (public.rls_is_staff());
CREATE POLICY "pre_auth_auth_update" ON public.pre_authorized_students
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "pre_auth_staff_delete" ON public.pre_authorized_students
  FOR DELETE TO authenticated USING (public.rls_is_staff());

-- SYSTEM_COLLECTIONS (student_banks protegido pelo trigger trg_student_banks_guard)
ALTER TABLE public.system_collections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "system_collections_auth_select" ON public.system_collections
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "system_collections_auth_insert" ON public.system_collections
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "system_collections_auth_update" ON public.system_collections
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "system_collections_staff_delete" ON public.system_collections
  FOR DELETE TO authenticated USING (public.rls_is_staff());

-- ============================================================
-- 4. Cobertura automática para TODAS as demais tabelas em `public`
--    que ainda estejam com RLS desativado (bloqueia 100% acesso `anon`).
-- ============================================================
DO $$
DECLARE
  rec record;
  pol record;
BEGIN
  FOR rec IN (
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND rowsecurity = false
  ) LOOP
    -- Remove políticas antigas inativas se existirem
    FOR pol IN (
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = rec.tablename
    ) LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, rec.tablename);
    END LOOP;

    -- Ativa RLS e libera apenas para usuários autenticados (bloqueando `anon`)
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', rec.tablename);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
      rec.tablename || '_auth_all',
      rec.tablename
    );
  END LOOP;
END $$;

