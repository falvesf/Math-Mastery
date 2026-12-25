-- ============================================================
-- FASE 2 & 3: OTIMIZAÇÃO DE PERFORMANCE (InitPlan) + ISOLAMENTO POR ESCOLA (TENANT)
-- Execute manualmente no Supabase SQL Editor.
--
-- O que este script faz:
--  1) Elimina os avisos `Auth RLS Initialization Plan` substituindo
--     `auth.uid()` por `(select auth.uid())` em todas as políticas
--     (inclusive `local_accounts` e `pvp_matches`).
--  2) Adiciona isolamento por escola (`tenant_id`) na leitura de
--     `quests`, `store_items`, `quest_attempts`, `xp_logs` e
--     `pre_authorized_students`, respeitando `superadmin` e `tenant_users`.
-- ============================================================

-- 1. Helper de acesso ao tenant sem recursão (SECURITY DEFINER)
DROP FUNCTION IF EXISTS public.rls_can_access_tenant(uuid);
CREATE OR REPLACE FUNCTION public.rls_can_access_tenant(p_tenant_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_tenant_id IS NULL
    OR btrim(p_tenant_id) = ''
    OR public.rls_is_superadmin()
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = (select auth.uid())
        AND (u.tenant_id::text = p_tenant_id OR u.selected_tenant_id::text = p_tenant_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.user_id = (select auth.uid())
        AND tu.tenant_id::text = p_tenant_id
    );
$$;

-- 2. USERS (otimizado com `(select auth.uid())`)
DROP POLICY IF EXISTS "users_auth_insert" ON public.users;
CREATE POLICY "users_auth_insert" ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "users_auth_update" ON public.users;
CREATE POLICY "users_auth_update" ON public.users
  FOR UPDATE TO authenticated
  USING (id = (select auth.uid()) OR public.rls_is_staff())
  WITH CHECK (id = (select auth.uid()) OR public.rls_is_staff());

-- 3. USER_ITEMS (otimizado com `(select auth.uid())`)
DROP POLICY IF EXISTS "user_items_auth_insert" ON public.user_items;
CREATE POLICY "user_items_auth_insert" ON public.user_items
  FOR INSERT TO authenticated
  WITH CHECK (student_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "user_items_owner_or_staff_delete" ON public.user_items;
CREATE POLICY "user_items_owner_or_staff_delete" ON public.user_items
  FOR DELETE TO authenticated
  USING (student_id = (select auth.uid()) OR public.rls_is_staff());

-- 4. STORE_ITEMS (isolamento por escola + itens globais)
DROP POLICY IF EXISTS "store_items_auth_select" ON public.store_items;
CREATE POLICY "store_items_auth_select" ON public.store_items
  FOR SELECT TO authenticated
  USING (is_global = true OR public.rls_can_access_tenant(tenant_id::text));

-- 5. QUESTS (isolamento por escola)
DROP POLICY IF EXISTS "quests_auth_select" ON public.quests;
CREATE POLICY "quests_auth_select" ON public.quests
  FOR SELECT TO authenticated
  USING (public.rls_can_access_tenant(tenant_id::text));

-- 6. QUEST_ATTEMPTS (isolamento por escola + `(select auth.uid())`)
DROP POLICY IF EXISTS "quest_attempts_auth_select" ON public.quest_attempts;
CREATE POLICY "quest_attempts_auth_select" ON public.quest_attempts
  FOR SELECT TO authenticated
  USING (student_id = (select auth.uid()) OR public.rls_can_access_tenant(tenant_id::text));

DROP POLICY IF EXISTS "quest_attempts_owner_insert" ON public.quest_attempts;
CREATE POLICY "quest_attempts_owner_insert" ON public.quest_attempts
  FOR INSERT TO authenticated
  WITH CHECK (student_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "quest_attempts_owner_update" ON public.quest_attempts;
CREATE POLICY "quest_attempts_owner_update" ON public.quest_attempts
  FOR UPDATE TO authenticated
  USING (student_id = (select auth.uid()) OR public.rls_is_staff())
  WITH CHECK (student_id = (select auth.uid()) OR public.rls_is_staff());

-- 7. XP_LOGS (isolamento por escola + `(select auth.uid())`)
DROP POLICY IF EXISTS "xp_logs_auth_select" ON public.xp_logs;
CREATE POLICY "xp_logs_auth_select" ON public.xp_logs
  FOR SELECT TO authenticated
  USING (student_id = (select auth.uid()) OR public.rls_can_access_tenant(tenant_id::text));

DROP POLICY IF EXISTS "xp_logs_auth_insert" ON public.xp_logs;
CREATE POLICY "xp_logs_auth_insert" ON public.xp_logs
  FOR INSERT TO authenticated
  WITH CHECK (student_id = (select auth.uid()) OR public.rls_is_staff());

-- 8. PRE_AUTHORIZED_STUDENTS (isolamento por escola)
DROP POLICY IF EXISTS "pre_auth_auth_select" ON public.pre_authorized_students;
CREATE POLICY "pre_auth_auth_select" ON public.pre_authorized_students
  FOR SELECT TO authenticated
  USING (public.rls_can_access_tenant(tenant_id::text));

-- 9. USER_THEMES (otimizado com `(select auth.uid())`)
DROP POLICY IF EXISTS "user_themes_select" ON public.user_themes;
CREATE POLICY "user_themes_select" ON public.user_themes
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR is_global = true OR public.rls_is_staff());

DROP POLICY IF EXISTS "user_themes_insert" ON public.user_themes;
CREATE POLICY "user_themes_insert" ON public.user_themes
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "user_themes_update" ON public.user_themes;
CREATE POLICY "user_themes_update" ON public.user_themes
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) OR public.rls_is_staff())
  WITH CHECK (user_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "user_themes_delete" ON public.user_themes;
CREATE POLICY "user_themes_delete" ON public.user_themes
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) OR public.rls_is_staff());

-- 10. USER_FRIENDS (otimizado com `(select auth.uid())`)
DROP POLICY IF EXISTS "user_friends_select" ON public.user_friends;
CREATE POLICY "user_friends_select" ON public.user_friends
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR friend_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "user_friends_insert" ON public.user_friends;
CREATE POLICY "user_friends_insert" ON public.user_friends
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) OR friend_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "user_friends_delete" ON public.user_friends;
CREATE POLICY "user_friends_delete" ON public.user_friends
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) OR friend_id = (select auth.uid()) OR public.rls_is_staff());

-- 11. CHAT_CONVERSATIONS (otimizado com `(select auth.uid())`)
DROP POLICY IF EXISTS "chat_conversations_select" ON public.chat_conversations;
CREATE POLICY "chat_conversations_select" ON public.chat_conversations
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR peer_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "chat_conversations_insert" ON public.chat_conversations;
CREATE POLICY "chat_conversations_insert" ON public.chat_conversations
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) OR peer_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "chat_conversations_update" ON public.chat_conversations;
CREATE POLICY "chat_conversations_update" ON public.chat_conversations
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()) OR peer_id = (select auth.uid()) OR public.rls_is_staff())
  WITH CHECK (user_id = (select auth.uid()) OR peer_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "chat_conversations_delete" ON public.chat_conversations;
CREATE POLICY "chat_conversations_delete" ON public.chat_conversations
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()) OR public.rls_is_staff());

-- 12. CHAT_MESSAGES (otimizado com `(select auth.uid())`)
DROP POLICY IF EXISTS "chat_messages_select" ON public.chat_messages;
CREATE POLICY "chat_messages_select" ON public.chat_messages
  FOR SELECT TO authenticated
  USING (sender_id = (select auth.uid()) OR recipient_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "chat_messages_insert" ON public.chat_messages;
CREATE POLICY "chat_messages_insert" ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (sender_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "chat_messages_update" ON public.chat_messages;
CREATE POLICY "chat_messages_update" ON public.chat_messages
  FOR UPDATE TO authenticated
  USING (sender_id = (select auth.uid()) OR recipient_id = (select auth.uid()) OR public.rls_is_staff())
  WITH CHECK (sender_id = (select auth.uid()) OR recipient_id = (select auth.uid()) OR public.rls_is_staff());

DROP POLICY IF EXISTS "chat_messages_delete" ON public.chat_messages;
CREATE POLICY "chat_messages_delete" ON public.chat_messages
  FOR DELETE TO authenticated
  USING (sender_id = (select auth.uid()) OR public.rls_is_staff());

-- 13. LOCAL_ACCOUNTS (otimizado com `(select auth.uid())`)
DROP POLICY IF EXISTS "local_accounts_select" ON public.local_accounts;
CREATE POLICY "local_accounts_select" ON public.local_accounts
  FOR SELECT TO authenticated
  USING (
    id = (select auth.uid()) OR EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.user_id = (select auth.uid()) AND tu.tenant_id = local_accounts.tenant_id
    )
  );

DROP POLICY IF EXISTS "local_accounts_update" ON public.local_accounts;
CREATE POLICY "local_accounts_update" ON public.local_accounts
  FOR UPDATE TO authenticated
  USING (
    id = (select auth.uid()) OR EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.user_id = (select auth.uid()) AND tu.tenant_id = local_accounts.tenant_id
    )
  );

-- 14. PVP_MATCHES (otimizado com `(select auth.uid())`)
DROP POLICY IF EXISTS "pvp_read_all" ON public.pvp_matches;
CREATE POLICY "pvp_read_all" ON public.pvp_matches
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "pvp_participants_write" ON public.pvp_matches;
CREATE POLICY "pvp_participants_write" ON public.pvp_matches
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = challenger_id OR (select auth.uid()) = opponent_id);

DROP POLICY IF EXISTS "pvp_participants_update" ON public.pvp_matches;
CREATE POLICY "pvp_participants_update" ON public.pvp_matches
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = challenger_id OR (select auth.uid()) = opponent_id)
  WITH CHECK ((select auth.uid()) = challenger_id OR (select auth.uid()) = opponent_id);

DROP POLICY IF EXISTS "pvp_participants_delete" ON public.pvp_matches;
CREATE POLICY "pvp_participants_delete" ON public.pvp_matches
  FOR DELETE TO authenticated
  USING ((select auth.uid()) = challenger_id OR (select auth.uid()) = opponent_id);
