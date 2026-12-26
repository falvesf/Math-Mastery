import { supabase } from './supabase';

export interface RanchMusicConfig {
  track1Url: string;
  track1Name?: string;
  track2Url: string;
  track2Name?: string;
  useGlobal: boolean;
}

const COLLECTION = 'ranch_music_config';

export async function loadRanchMusicAdminConfig(tenantId?: string | null): Promise<RanchMusicConfig> {
  try {
    const [tenantRes, globalRes] = await Promise.all([
      tenantId
        ? supabase.from('system_collections').select('data').eq('collection_name', COLLECTION).eq('doc_id', tenantId).maybeSingle()
        : Promise.resolve({ data: null } as any),
      supabase.from('system_collections').select('data').eq('collection_name', COLLECTION).eq('doc_id', 'global').maybeSingle(),
    ]);

    const tData = tenantRes?.data?.data as Partial<RanchMusicConfig> | undefined;
    const gData = globalRes?.data?.data as Partial<RanchMusicConfig> | undefined;

    if (tData && tData.useGlobal === false) {
      return {
        track1Url: tData.track1Url || '',
        track1Name: tData.track1Name || '',
        track2Url: tData.track2Url || '',
        track2Name: tData.track2Name || '',
        useGlobal: false,
      };
    }

    if (gData) {
      return {
        track1Url: gData.track1Url || '',
        track1Name: gData.track1Name || '',
        track2Url: gData.track2Url || '',
        track2Name: gData.track2Name || '',
        useGlobal: true,
      };
    }

    if (tData) {
      return {
        track1Url: tData.track1Url || '',
        track1Name: tData.track1Name || '',
        track2Url: tData.track2Url || '',
        track2Name: tData.track2Name || '',
        useGlobal: tData.useGlobal !== false,
      };
    }
  } catch (e) {
    console.warn('Erro ao carregar configuração de músicas do rancho:', e);
  }
  return { track1Url: '', track1Name: '', track2Url: '', track2Name: '', useGlobal: true };
}

export async function saveRanchMusicConfig(tenantId: string | null, cfg: RanchMusicConfig): Promise<boolean> {
  try {
    const payload: RanchMusicConfig = {
      track1Url: (cfg.track1Url || '').trim(),
      track1Name: cfg.track1Name || '',
      track2Url: (cfg.track2Url || '').trim(),
      track2Name: cfg.track2Name || '',
      useGlobal: Boolean(cfg.useGlobal),
    };

    const targetDocId = payload.useGlobal || !tenantId ? 'global' : tenantId;
    const targetTenantId = payload.useGlobal || !tenantId ? null : tenantId;

    const { data: existing } = await supabase
      .from('system_collections')
      .select('id')
      .eq('collection_name', COLLECTION)
      .eq('doc_id', targetDocId)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await supabase.from('system_collections').update({ data: payload, tenant_id: targetTenantId }).eq('id', existing.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('system_collections').insert({
        collection_name: COLLECTION,
        doc_id: targetDocId,
        tenant_id: targetTenantId,
        data: payload,
      });
      if (error) throw error;
    }

    // Se marcou para usar globalmente e havia registro específico do tenant, atualiza useGlobal=true nele
    if (payload.useGlobal && tenantId) {
      const { data: tenantExisting } = await supabase
        .from('system_collections')
        .select('id')
        .eq('collection_name', COLLECTION)
        .eq('doc_id', tenantId)
        .maybeSingle();
      if (tenantExisting?.id) {
        await supabase.from('system_collections').update({ data: { ...payload, useGlobal: true } }).eq('id', tenantExisting.id);
      }
    }

    return true;
  } catch (e) {
    console.error('Erro ao salvar músicas do rancho:', e);
    return false;
  }
}

export async function resolveRanchPlaylist(tenantId?: string | null): Promise<string[]> {
  const cfg = await loadRanchMusicAdminConfig(tenantId);
  return [cfg.track1Url, cfg.track2Url].map(u => (u || '').trim()).filter(Boolean);
}
