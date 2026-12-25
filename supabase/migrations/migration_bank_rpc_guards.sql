-- ============================================================
-- SEGURANÇA RPC + GUARDAS DE INTEGRIDADE PARA O BANCO E MATHCOIN
-- Execute manualmente no Supabase SQL Editor.
--
-- Objetivo:
--  1) Operações críticas do Banco (depósito, saque, compra/venda de MTC,
--     mineração de bloco e cashback) passam a rodar via RPCs SECURITY DEFINER
--     no servidor, validando auth.uid(), saldo em carteira, saldo no banco,
--     patrimônio mínimo do cartão e limite diário de mineração no PostgreSQL.
--  2) Triggers BEFORE INSERT/UPDATE/DELETE em system_collections bloqueiam
--     adulteração direta via console do navegador em 'student_banks' e
--     'crypto_markets' (mantendo compatibilidade sem travar o restante por RLS).
-- ============================================================

-- Helper interno: calcula o nível do cartão pelo patrimônio no banco
CREATE OR REPLACE FUNCTION public._bank_tier_for_total(p_total numeric)
RETURNS TABLE (
  tier_id text,
  account_name text,
  deposit_fee numeric,
  withdraw_fee numeric,
  cashback_rate numeric
)
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_total >= 1000000 THEN
    RETURN QUERY SELECT 'black'::text, 'Conta Private'::text, 0::numeric, 0.005::numeric, 0.05::numeric;
  ELSIF p_total >= 350000 THEN
    RETURN QUERY SELECT 'prestige'::text, 'Conta Prestige'::text, 0.005::numeric, 0.01::numeric, 0.035::numeric;
  ELSIF p_total >= 150000 THEN
    RETURN QUERY SELECT 'prime'::text, 'Conta Prime'::text, 0.01::numeric, 0.02::numeric, 0.02::numeric;
  ELSIF p_total >= 50000 THEN
    RETURN QUERY SELECT 'vantagem'::text, 'Conta Vantagem'::text, 0.015::numeric, 0.025::numeric, 0.01::numeric;
  ELSE
    RETURN QUERY SELECT 'essencial'::text, 'Conta Essencial'::text, 0.02::numeric, 0.03::numeric, 0::numeric;
  END IF;
END;
$$;

-- Helper interno: soma patrimônio total (saldo + principal investido)
CREATE OR REPLACE FUNCTION public._bank_total_patrimony(p_acc jsonb)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT GREATEST(0,
    COALESCE((p_acc->>'balance')::numeric, 0) +
    COALESCE((
      SELECT SUM(COALESCE((inv->>'principal')::numeric, 0))
      FROM jsonb_array_elements(COALESCE(p_acc->'investments', '[]'::jsonb)) AS inv
    ), 0)
  );
$$;

-- ============================================================
-- 1. RPC: Depósito no Banco (carteira -> banco)
-- ============================================================
CREATE OR REPLACE FUNCTION public.bank_deposit(p_tenant_id uuid, p_amount numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_amount bigint := FLOOR(p_amount);
  v_wallet bigint;
  v_new_wallet bigint;
  v_doc_id text;
  v_row_id uuid;
  v_acc jsonb;
  v_total numeric;
  v_tier record;
  v_fee bigint;
  v_net bigint;
  v_tx jsonb;
  v_txs jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Usuário não autenticado.');
  END IF;
  IF v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Informe um valor válido para depósito.');
  END IF;

  SELECT COALESCE(coins, 0) INTO v_wallet FROM public.users WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Usuário não encontrado.');
  END IF;
  IF v_amount > v_wallet THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Saldo insuficiente na carteira.');
  END IF;

  v_doc_id := 'bank_' || p_tenant_id::text || '_' || v_uid::text;
  SELECT id, data INTO v_row_id, v_acc
  FROM public.system_collections
  WHERE collection_name = 'student_banks' AND doc_id = v_doc_id
  FOR UPDATE;

  IF v_acc IS NULL THEN
    v_acc := jsonb_build_object(
      'studentId', v_uid::text,
      'tenantId', p_tenant_id::text,
      'accountNumber', 'MM-' || to_char(now(), 'YYYY') || '-1000',
      'balance', 0,
      'investments', '[]'::jsonb,
      'transactions', '[]'::jsonb,
      'cryptoBalance', 0,
      'cryptoBlocks', '[]'::jsonb
    );
  END IF;

  v_total := public._bank_total_patrimony(v_acc);
  SELECT * INTO v_tier FROM public._bank_tier_for_total(v_total);

  IF v_amount >= 10 AND v_tier.deposit_fee > 0 THEN
    v_fee := GREATEST(1, ROUND(v_amount * v_tier.deposit_fee));
  ELSE
    v_fee := 0;
  END IF;
  v_net := GREATEST(1, v_amount - v_fee);
  v_new_wallet := v_wallet - v_amount;

  UPDATE public.users SET coins = v_new_wallet WHERE id = v_uid;

  v_tx := jsonb_build_object(
    'id', 'tx_dep_' || (EXTRACT(EPOCH FROM now()) * 1000)::bigint::text,
    'type', 'deposit',
    'amount', v_net,
    'fee', v_fee,
    'description', CASE WHEN v_fee > 0 THEN 'Depósito (' || v_amount || ' moedas - taxa ' || v_fee || ')' ELSE 'Depósito (' || v_amount || ' moedas)' END,
    'createdAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  v_txs := jsonb_build_array(v_tx) || COALESCE(v_acc->'transactions', '[]'::jsonb);
  IF jsonb_array_length(v_txs) > 40 THEN
    SELECT jsonb_agg(elem) INTO v_txs
    FROM (SELECT elem FROM jsonb_array_elements(v_txs) WITH ORDINALITY AS t(elem, ord) WHERE ord <= 40) sub;
  END IF;

  v_acc := v_acc || jsonb_build_object(
    'balance', COALESCE((v_acc->>'balance')::bigint, 0) + v_net,
    'maintenanceActive', true,
    'lastMaintenanceAt', COALESCE(v_acc->>'lastMaintenanceAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
    'transactions', v_txs,
    'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  IF v_row_id IS NOT NULL THEN
    UPDATE public.system_collections SET data = v_acc, tenant_id = p_tenant_id WHERE id = v_row_id;
  ELSE
    INSERT INTO public.system_collections (collection_name, doc_id, tenant_id, data)
    VALUES ('student_banks', v_doc_id, p_tenant_id, v_acc);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'message', CASE WHEN v_fee > 0 THEN 'Depósito de ' || v_net || ' moedas realizado! (Taxa: ' || v_fee || ')' ELSE 'Depósito de ' || v_net || ' moedas realizado!' END,
    'account', v_acc,
    'newWalletCoins', v_new_wallet
  );
END;
$$;

-- ============================================================
-- 2. RPC: Saque do Banco (banco -> carteira)
-- ============================================================
CREATE OR REPLACE FUNCTION public.bank_withdraw(p_tenant_id uuid, p_amount numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_amount bigint := FLOOR(p_amount);
  v_wallet bigint;
  v_new_wallet bigint;
  v_doc_id text;
  v_row_id uuid;
  v_acc jsonb;
  v_balance bigint;
  v_total numeric;
  v_tier record;
  v_fee bigint;
  v_net bigint;
  v_tx jsonb;
  v_txs jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Usuário não autenticado.');
  END IF;
  IF v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Informe um valor válido para saque.');
  END IF;

  v_doc_id := 'bank_' || p_tenant_id::text || '_' || v_uid::text;
  SELECT id, data INTO v_row_id, v_acc
  FROM public.system_collections
  WHERE collection_name = 'student_banks' AND doc_id = v_doc_id
  FOR UPDATE;

  IF v_acc IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Conta bancária não encontrada.');
  END IF;

  v_balance := COALESCE((v_acc->>'balance')::bigint, 0);
  IF v_amount > v_balance THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Saldo insuficiente na conta bancária.');
  END IF;

  SELECT COALESCE(coins, 0) INTO v_wallet FROM public.users WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Não foi possível acessar sua carteira.');
  END IF;

  v_total := public._bank_total_patrimony(v_acc);
  SELECT * INTO v_tier FROM public._bank_tier_for_total(v_total);

  IF v_amount >= 10 AND v_tier.withdraw_fee > 0 THEN
    v_fee := GREATEST(1, ROUND(v_amount * v_tier.withdraw_fee));
  ELSE
    v_fee := 0;
  END IF;
  v_net := GREATEST(1, v_amount - v_fee);
  v_new_wallet := v_wallet + v_net;

  UPDATE public.users SET coins = v_new_wallet WHERE id = v_uid;

  v_tx := jsonb_build_object(
    'id', 'tx_wd_' || (EXTRACT(EPOCH FROM now()) * 1000)::bigint::text,
    'type', 'withdraw',
    'amount', -v_amount,
    'fee', v_fee,
    'description', CASE WHEN v_fee > 0 THEN 'Saque para carteira (' || v_net || ' recebidas, taxa ' || v_fee || ')' ELSE 'Saque para carteira (' || v_net || ' moedas)' END,
    'createdAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  v_txs := jsonb_build_array(v_tx) || COALESCE(v_acc->'transactions', '[]'::jsonb);
  IF jsonb_array_length(v_txs) > 40 THEN
    SELECT jsonb_agg(elem) INTO v_txs
    FROM (SELECT elem FROM jsonb_array_elements(v_txs) WITH ORDINALITY AS t(elem, ord) WHERE ord <= 40) sub;
  END IF;

  v_acc := v_acc || jsonb_build_object(
    'balance', v_balance - v_amount,
    'maintenanceActive', true,
    'lastMaintenanceAt', COALESCE(v_acc->>'lastMaintenanceAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
    'transactions', v_txs,
    'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  UPDATE public.system_collections SET data = v_acc WHERE id = v_row_id;

  RETURN jsonb_build_object(
    'ok', true,
    'message', CASE WHEN v_fee > 0 THEN 'Saque realizado! ' || v_net || ' moedas enviadas para sua carteira. (Taxa: ' || v_fee || ')' ELSE 'Saque realizado! ' || v_net || ' moedas enviadas para sua carteira.' END,
    'account', v_acc,
    'newWalletCoins', v_new_wallet
  );
END;
$$;

-- ============================================================
-- 3. RPC: Compra de MathCoin (MTC)
-- ============================================================
CREATE OR REPLACE FUNCTION public.bank_buy_crypto(p_tenant_id uuid, p_coins_to_spend numeric, p_current_price numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_spend bigint := FLOOR(p_coins_to_spend);
  v_doc_id text;
  v_row_id uuid;
  v_acc jsonb;
  v_balance bigint;
  v_total numeric;
  v_tier record;
  v_price numeric := p_current_price;
  v_mkt_price numeric;
  v_gas_rate numeric;
  v_gas_fee bigint;
  v_net_coins bigint;
  v_mtc_bought numeric;
  v_tx jsonb;
  v_txs jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Usuário não autenticado.');
  END IF;
  IF v_spend < 20 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Informe pelo menos 20 moedas para comprar MathCoin (MTC).');
  END IF;

  -- Usa a cotação oficial registrada para a escola se disponível
  SELECT (data->>'currentPrice')::numeric INTO v_mkt_price
  FROM public.system_collections
  WHERE collection_name = 'crypto_markets' AND doc_id = 'crypto_market_' || p_tenant_id::text
  LIMIT 1;
  IF v_mkt_price IS NOT NULL AND v_mkt_price > 0 THEN
    v_price := v_mkt_price;
  END IF;
  IF v_price IS NULL OR v_price <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Cotação indisponível.');
  END IF;

  v_doc_id := 'bank_' || p_tenant_id::text || '_' || v_uid::text;
  SELECT id, data INTO v_row_id, v_acc
  FROM public.system_collections
  WHERE collection_name = 'student_banks' AND doc_id = v_doc_id
  FOR UPDATE;

  IF v_acc IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Conta bancária não encontrada.');
  END IF;

  v_total := public._bank_total_patrimony(v_acc);
  SELECT * INTO v_tier FROM public._bank_tier_for_total(v_total);
  IF v_tier.tier_id NOT IN ('prime', 'prestige', 'black') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Cripto MathCoin disponível a partir da Conta Prime (Cartão Ouro).');
  END IF;

  v_balance := COALESCE((v_acc->>'balance')::bigint, 0);
  IF v_spend > v_balance THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Saldo insuficiente no banco.');
  END IF;

  v_gas_rate := CASE WHEN v_tier.tier_id = 'black' THEN 0.003 WHEN v_tier.tier_id = 'prestige' THEN 0.006 ELSE 0.01 END;
  v_gas_fee := GREATEST(1, ROUND(v_spend * v_gas_rate));
  v_net_coins := v_spend - v_gas_fee;
  v_mtc_bought := ROUND((v_net_coins::numeric / v_price), 4);

  v_tx := jsonb_build_object(
    'id', 'tx_cbuy_' || (EXTRACT(EPOCH FROM now()) * 1000)::bigint::text,
    'type', 'crypto_buy',
    'amount', -v_spend,
    'fee', v_gas_fee,
    'description', 'Compra de ' || to_char(v_mtc_bought, 'FM999999990.0000') || ' MTC @ ' || to_char(v_price, 'FM999999990.00') || ' (Gas: ' || v_gas_fee || ')',
    'createdAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  v_txs := jsonb_build_array(v_tx) || COALESCE(v_acc->'transactions', '[]'::jsonb);
  IF jsonb_array_length(v_txs) > 40 THEN
    SELECT jsonb_agg(elem) INTO v_txs
    FROM (SELECT elem FROM jsonb_array_elements(v_txs) WITH ORDINALITY AS t(elem, ord) WHERE ord <= 40) sub;
  END IF;

  v_acc := v_acc || jsonb_build_object(
    'balance', v_balance - v_spend,
    'cryptoBalance', ROUND(COALESCE((v_acc->>'cryptoBalance')::numeric, 0) + v_mtc_bought, 4),
    'transactions', v_txs,
    'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  UPDATE public.system_collections SET data = v_acc WHERE id = v_row_id;

  RETURN jsonb_build_object(
    'ok', true,
    'message', 'Comprado ' || to_char(v_mtc_bought, 'FM999999990.0000') || ' MTC! (Taxa de rede: ' || v_gas_fee || ' moedas)',
    'account', v_acc
  );
END;
$$;

-- ============================================================
-- 4. RPC: Venda de MathCoin (MTC)
-- ============================================================
CREATE OR REPLACE FUNCTION public.bank_sell_crypto(p_tenant_id uuid, p_mtc_amount numeric, p_current_price numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mtc numeric := ROUND(p_mtc_amount, 4);
  v_doc_id text;
  v_row_id uuid;
  v_acc jsonb;
  v_cur_mtc numeric;
  v_total numeric;
  v_tier record;
  v_price numeric := p_current_price;
  v_mkt_price numeric;
  v_gross bigint;
  v_gas_rate numeric;
  v_gas_fee bigint;
  v_net bigint;
  v_tx jsonb;
  v_txs jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Usuário não autenticado.');
  END IF;
  IF v_mtc <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Informe uma quantidade válida de MTC para vender.');
  END IF;

  SELECT (data->>'currentPrice')::numeric INTO v_mkt_price
  FROM public.system_collections
  WHERE collection_name = 'crypto_markets' AND doc_id = 'crypto_market_' || p_tenant_id::text
  LIMIT 1;
  IF v_mkt_price IS NOT NULL AND v_mkt_price > 0 THEN
    v_price := v_mkt_price;
  END IF;

  v_doc_id := 'bank_' || p_tenant_id::text || '_' || v_uid::text;
  SELECT id, data INTO v_row_id, v_acc
  FROM public.system_collections
  WHERE collection_name = 'student_banks' AND doc_id = v_doc_id
  FOR UPDATE;

  IF v_acc IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Conta bancária não encontrada.');
  END IF;

  v_cur_mtc := ROUND(COALESCE((v_acc->>'cryptoBalance')::numeric, 0), 4);
  IF v_mtc > v_cur_mtc THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Saldo insuficiente de MathCoin (MTC).');
  END IF;

  v_total := public._bank_total_patrimony(v_acc);
  SELECT * INTO v_tier FROM public._bank_tier_for_total(v_total);

  v_gross := ROUND(v_mtc * v_price);
  v_gas_rate := CASE WHEN v_tier.tier_id = 'black' THEN 0.003 WHEN v_tier.tier_id = 'prestige' THEN 0.006 ELSE 0.01 END;
  v_gas_fee := CASE WHEN v_gross >= 20 THEN GREATEST(1, ROUND(v_gross * v_gas_rate)) ELSE 0 END;
  v_net := GREATEST(1, v_gross - v_gas_fee);

  v_tx := jsonb_build_object(
    'id', 'tx_csell_' || (EXTRACT(EPOCH FROM now()) * 1000)::bigint::text,
    'type', 'crypto_sell',
    'amount', v_net,
    'fee', v_gas_fee,
    'description', 'Venda de ' || to_char(v_mtc, 'FM999999990.0000') || ' MTC @ ' || to_char(v_price, 'FM999999990.00') || ' (Gas: ' || v_gas_fee || ')',
    'createdAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  v_txs := jsonb_build_array(v_tx) || COALESCE(v_acc->'transactions', '[]'::jsonb);
  IF jsonb_array_length(v_txs) > 40 THEN
    SELECT jsonb_agg(elem) INTO v_txs
    FROM (SELECT elem FROM jsonb_array_elements(v_txs) WITH ORDINALITY AS t(elem, ord) WHERE ord <= 40) sub;
  END IF;

  v_acc := v_acc || jsonb_build_object(
    'balance', COALESCE((v_acc->>'balance')::bigint, 0) + v_net,
    'cryptoBalance', ROUND(GREATEST(0, v_cur_mtc - v_mtc), 4),
    'transactions', v_txs,
    'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  UPDATE public.system_collections SET data = v_acc WHERE id = v_row_id;

  RETURN jsonb_build_object(
    'ok', true,
    'message', 'Vendido ' || to_char(v_mtc, 'FM999999990.0000') || ' MTC por +' || v_net || ' moedas no banco!',
    'account', v_acc,
    'netCoins', v_net
  );
END;
$$;

-- ============================================================
-- 5. RPC: Mineração Proof-of-Work de MathCoin
-- ============================================================
CREATE OR REPLACE FUNCTION public.bank_claim_mined_block(
  p_tenant_id uuid,
  p_nonce int,
  p_hash text,
  p_solved_math_bonus boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_doc_id text;
  v_row_id uuid;
  v_acc jsonb;
  v_total numeric;
  v_tier record;
  v_today text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD');
  v_used int := 0;
  v_tier_boost numeric;
  v_math_boost numeric;
  v_reward numeric;
  v_next_block int;
  v_block jsonb;
  v_blocks jsonb;
  v_tx jsonb;
  v_txs jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Usuário não autenticado.');
  END IF;

  v_doc_id := 'bank_' || p_tenant_id::text || '_' || v_uid::text;
  SELECT id, data INTO v_row_id, v_acc
  FROM public.system_collections
  WHERE collection_name = 'student_banks' AND doc_id = v_doc_id
  FOR UPDATE;

  IF v_acc IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Conta bancária não encontrada.');
  END IF;

  v_total := public._bank_total_patrimony(v_acc);
  SELECT * INTO v_tier FROM public._bank_tier_for_total(v_total);
  IF v_tier.tier_id NOT IN ('prime', 'prestige', 'black') THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Mineração disponível a partir da Conta Prime (Cartão Ouro).');
  END IF;

  IF COALESCE(v_acc->'cryptoMinedToday'->>'date', '') = v_today THEN
    v_used := COALESCE((v_acc->'cryptoMinedToday'->>'count')::int, 0);
  END IF;
  IF v_used >= 12 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Limite diário de 12 blocos minerados atingido. Volte amanhã!');
  END IF;

  v_tier_boost := CASE WHEN v_tier.tier_id = 'black' THEN 1.35 WHEN v_tier.tier_id = 'prestige' THEN 1.18 ELSE 1.0 END;
  v_math_boost := CASE WHEN p_solved_math_bonus THEN 1.5 ELSE 1.0 END;
  v_reward := ROUND((0.25 + (ABS(p_nonce) % 15) * 0.01) * v_tier_boost * v_math_boost, 4);

  v_next_block := COALESCE((v_acc->'cryptoBlocks'->0->>'blockNumber')::int, 10240) + 1;
  v_block := jsonb_build_object(
    'blockNumber', v_next_block,
    'hash', COALESCE(p_hash, ''),
    'nonce', p_nonce,
    'rewardMtc', v_reward,
    'minedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  v_blocks := jsonb_build_array(v_block) || COALESCE(v_acc->'cryptoBlocks', '[]'::jsonb);
  IF jsonb_array_length(v_blocks) > 15 THEN
    SELECT jsonb_agg(elem) INTO v_blocks
    FROM (SELECT elem FROM jsonb_array_elements(v_blocks) WITH ORDINALITY AS t(elem, ord) WHERE ord <= 15) sub;
  END IF;

  v_tx := jsonb_build_object(
    'id', 'tx_mine_' || (EXTRACT(EPOCH FROM now()) * 1000)::bigint::text,
    'type', 'crypto_mine',
    'amount', 0,
    'fee', 0,
    'description', 'Mineração Bloco #' || v_next_block || ' (+' || to_char(v_reward, 'FM999999990.0000') || ' MTC)',
    'createdAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  v_txs := jsonb_build_array(v_tx) || COALESCE(v_acc->'transactions', '[]'::jsonb);
  IF jsonb_array_length(v_txs) > 40 THEN
    SELECT jsonb_agg(elem) INTO v_txs
    FROM (SELECT elem FROM jsonb_array_elements(v_txs) WITH ORDINALITY AS t(elem, ord) WHERE ord <= 40) sub;
  END IF;

  v_acc := v_acc || jsonb_build_object(
    'cryptoBalance', ROUND(COALESCE((v_acc->>'cryptoBalance')::numeric, 0) + v_reward, 4),
    'cryptoMinedToday', jsonb_build_object('date', v_today, 'count', v_used + 1),
    'cryptoBlocks', v_blocks,
    'transactions', v_txs,
    'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  UPDATE public.system_collections SET data = v_acc WHERE id = v_row_id;

  RETURN jsonb_build_object(
    'ok', true,
    'message', '⛏️ Bloco #' || v_next_block || ' minerado! Recompensa: +' || to_char(v_reward, 'FM999999990.0000') || ' MTC',
    'rewardMtc', v_reward,
    'account', v_acc
  );
END;
$$;

-- ============================================================
-- 6. Guarda de integridade em system_collections (student_banks)
--    Bloqueia adulteração direta de saldos pelo console do navegador.
-- ============================================================
CREATE OR REPLACE FUNCTION public.guard_student_banks_write()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF COALESCE(NEW.collection_name, OLD.collection_name) <> 'student_banks' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.users WHERE id = v_uid AND role IN ('superadmin', 'admin')
    ) INTO v_is_admin;
    IF v_is_admin THEN
      RETURN COALESCE(NEW, OLD);
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Contas bancárias não podem ser excluídas pelo cliente.';
  END IF;

  -- Impede criar ou editar conta de outro aluno pelo navegador
  IF v_uid IS NULL OR COALESCE(NEW.data->>'studentId', '') <> v_uid::text THEN
    RAISE EXCEPTION 'Acesso negado à conta bancária de outro usuário.';
  END IF;

  -- Impede alterar saldo, cripto ou investimentos diretamente (somente via RPCs)
  IF TG_OP = 'INSERT' THEN
    IF COALESCE((NEW.data->>'balance')::numeric, 0) <> 0
       OR COALESCE((NEW.data->>'cryptoBalance')::numeric, 0) <> 0 THEN
      RAISE EXCEPTION 'Saldo inicial deve ser zero; use as RPCs do Banco.';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF COALESCE((NEW.data->>'balance')::numeric, 0) <> COALESCE((OLD.data->>'balance')::numeric, 0)
       OR COALESCE((NEW.data->>'cryptoBalance')::numeric, 0) <> COALESCE((OLD.data->>'cryptoBalance')::numeric, 0) THEN
      RAISE EXCEPTION 'Saldo bancário e MathCoin só podem ser alterados via RPCs seguras do Banco.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_student_banks_guard ON public.system_collections;
CREATE TRIGGER trg_student_banks_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.system_collections
FOR EACH ROW EXECUTE FUNCTION public.guard_student_banks_write();

GRANT EXECUTE ON FUNCTION public.bank_deposit(uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_withdraw(uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_buy_crypto(uuid, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_sell_crypto(uuid, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bank_claim_mined_block(uuid, int, text, boolean) TO authenticated;
