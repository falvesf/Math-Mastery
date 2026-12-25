-- ============================================================
-- RPCs SEGURAS PARA PAGAMENTO NO DÉBITO E FATURA DO CARTÃO
-- Execute no Supabase SQL Editor.
-- ============================================================

CREATE OR REPLACE FUNCTION public.bank_card_debit_pay(
  p_tenant_id uuid,
  p_amount numeric,
  p_description text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_amount bigint := FLOOR(p_amount);
  v_doc_id text;
  v_row_id uuid;
  v_acc jsonb;
  v_balance bigint;
  v_tx jsonb;
  v_txs jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Usuário não autenticado.');
  END IF;
  IF v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Valor inválido.');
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
    RETURN jsonb_build_object('ok', false, 'message', 'Saldo insuficiente no banco para débito.');
  END IF;

  v_tx := jsonb_build_object(
    'id', 'tx_deb_' || (EXTRACT(EPOCH FROM now()) * 1000)::bigint::text,
    'type', 'withdraw',
    'amount', -v_amount,
    'fee', GREATEST(0, FLOOR(COALESCE(p_late_fee, 0))),
    'description', COALESCE(p_description, 'Cartão Débito'),
    'createdAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  v_txs := jsonb_build_array(v_tx) || COALESCE(v_acc->'transactions', '[]'::jsonb);
  IF jsonb_array_length(v_txs) > 40 THEN
    SELECT jsonb_agg(elem) INTO v_txs
    FROM (SELECT elem FROM jsonb_array_elements(v_txs) WITH ORDINALITY AS t(elem, ord) WHERE ord <= 40) sub;
  END IF;

  v_acc := v_acc || jsonb_build_object(
    'balance', v_balance - v_amount,
    'transactions', v_txs,
    'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );

  UPDATE public.system_collections SET data = v_acc WHERE id = v_row_id;

  RETURN jsonb_build_object(
    'ok', true,
    'message', 'Pagamento de ' || v_amount || ' moedas aprovado no Débito!',
    'account', v_acc
  );
END;
$$;

DROP FUNCTION IF EXISTS public.bank_pay_credit_invoice(uuid, text[]);
CREATE OR REPLACE FUNCTION public.bank_pay_credit_invoice(
  p_tenant_id uuid,
  p_installment_ids text[],
  p_late_fee numeric DEFAULT 0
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
  v_balance bigint;
  v_total bigint := 0;
  v_paid_count int := 0;
  v_now text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_new_insts jsonb;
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

  IF v_acc IS NULL OR v_acc->'card' IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Cartão não encontrado.');
  END IF;

  SELECT COALESCE(SUM((elem->>'amount')::bigint), 0), COUNT(*)
  INTO v_total, v_paid_count
  FROM jsonb_array_elements(COALESCE(v_acc->'card'->'installments', '[]'::jsonb)) elem
  WHERE (elem->>'id') = ANY(p_installment_ids)
    AND COALESCE((elem->>'paid')::boolean, false) = false;

  IF v_paid_count = 0 OR v_total <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Nenhuma parcela em aberto encontrada.');
  END IF;

  v_total := v_total + GREATEST(0, FLOOR(COALESCE(p_late_fee, 0)));

  v_balance := COALESCE((v_acc->>'balance')::bigint, 0);
  IF v_balance < v_total THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Saldo insuficiente no banco para pagar a fatura (' || v_total || ' moedas).');
  END IF;

  SELECT COALESCE(jsonb_agg(
    CASE
      WHEN (elem->>'id') = ANY(p_installment_ids) AND COALESCE((elem->>'paid')::boolean, false) = false
      THEN elem || jsonb_build_object('paid', true, 'paidAt', v_now)
      ELSE elem
    END
  ), '[]'::jsonb)
  INTO v_new_insts
  FROM jsonb_array_elements(COALESCE(v_acc->'card'->'installments', '[]'::jsonb)) elem;

  v_tx := jsonb_build_object(
    'id', 'tx_invpay_' || (EXTRACT(EPOCH FROM now()) * 1000)::bigint::text,
    'type', 'withdraw',
    'amount', -v_total,
    'fee', GREATEST(0, FLOOR(COALESCE(p_late_fee, 0))),
    'description', 'Pagamento de Fatura do Cartão (' || v_paid_count || ' parcela(s))',
    'createdAt', v_now
  );

  v_txs := jsonb_build_array(v_tx) || COALESCE(v_acc->'transactions', '[]'::jsonb);
  IF jsonb_array_length(v_txs) > 40 THEN
    SELECT jsonb_agg(elem) INTO v_txs
    FROM (SELECT elem FROM jsonb_array_elements(v_txs) WITH ORDINALITY AS t(elem, ord) WHERE ord <= 40) sub;
  END IF;

  v_acc := v_acc || jsonb_build_object(
    'balance', v_balance - v_total,
    'card', (v_acc->'card') || jsonb_build_object('installments', v_new_insts),
    'transactions', v_txs,
    'updatedAt', v_now
  );

  UPDATE public.system_collections SET data = v_acc WHERE id = v_row_id;

  RETURN jsonb_build_object(
    'ok', true,
    'message', 'Fatura paga com sucesso! (-' || v_total || ' moedas do Banco)',
    'account', v_acc
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bank_card_debit_pay(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bank_card_debit_pay(uuid, numeric, text) TO authenticated;

REVOKE ALL ON FUNCTION public.bank_pay_credit_invoice(uuid, text[], numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bank_pay_credit_invoice(uuid, text[], numeric) TO authenticated;
