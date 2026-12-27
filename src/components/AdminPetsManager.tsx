import { useEffect, useState } from 'react';
import { Building2, Dog, Edit2, Globe, Heart, Music, Package, RefreshCw, Save, ShieldCheck, Trash2, Utensils, Droplets } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useTenant } from '../contexts/TenantContext';
import { useDialog } from '../contexts/DialogContext';
import { computePet, relationshipName, type Pet } from '../lib/pets';
import { computePetLifeState, formatPetAgeShort, lineageLabel, resolvePetVisualAppearance } from '../lib/petGenetics';
import { fetchAnimalModels } from '../lib/model3d';
import Admin3DModelsManager from './Admin3DModelsManager';
import AudioBankPicker from './AudioBankPicker';
import { loadRanchMusicAdminConfig, saveRanchMusicConfig, type RanchMusicConfig } from '../lib/ranchMusic';
import ItemIcon from './ItemIcon';
import MonsterThumb from './MonsterThumb';
import { getSafeUrl } from '../lib/utils';
import AvatarCharacter, { safeParseAvatarConfig, type AvatarConfig } from './AvatarCharacter';

interface PetOwnerInfo {
  name: string;
  nickname?: string;
  avatarConfig: AvatarConfig | null;
}

export default function AdminPetsManager({ onGoToMonsters: _onGoToMonsters }: { onGoToMonsters?: () => void }) {
  const { tenantId } = useTenant();
  const { showPrompt, showToast } = useDialog();
  const [loading, setLoading] = useState(true);
  const [pets, setPets] = useState<Array<Pet & { owner?: PetOwnerInfo }>>([]);
  const [animalCount, setAnimalCount] = useState(0);
  const [animalModelsMap, setAnimalModelsMap] = useState<Map<string, any>>(new Map());
  const [ranchCatalogItems, setRanchCatalogItems] = useState<any[]>([]);
  const [musicCfg, setMusicCfg] = useState<RanchMusicConfig>({ track1Url: '', track1Name: '', track2Url: '', track2Name: '', useGlobal: true });
  const [savingMusic, setSavingMusic] = useState(false);
  const [musicPickerSlot, setMusicPickerSlot] = useState<1 | 2 | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [petsRes, animalsList, itemsRes, usersRes] = await Promise.all([
        tenantId
          ? supabase.from('pets').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false })
          : supabase.from('pets').select('*').order('created_at', { ascending: false }),
        fetchAnimalModels(tenantId).catch(() => []),
        tenantId
          ? supabase.from('store_items').select('*').eq('tenant_id', tenantId)
          : supabase.from('store_items').select('*').is('tenant_id', null),
        tenantId
          ? supabase.from('users').select('id, name, character_name, avatar_config').eq('tenant_id', tenantId)
          : supabase.from('users').select('id, name, character_name, avatar_config'),
      ]);

      const userMap = new Map<string, PetOwnerInfo>();
      ((usersRes.data as any[]) || []).forEach(u => {
        userMap.set(u.id, {
          name: u.name || 'Jogador',
          nickname: u.character_name || undefined,
          avatarConfig: safeParseAvatarConfig(u.avatar_config),
        });
      });

      const aMap = new Map<string, any>();
      (Array.isArray(animalsList) ? animalsList : []).forEach((am: any) => {
        if (am.id) aMap.set(String(am.id), am);
        if (am.name) aMap.set(String(am.name).toLowerCase(), am);
      });
      setAnimalModelsMap(aMap);
      setAnimalCount(Array.isArray(animalsList) ? animalsList.length : 0);

      const petList = ((petsRes.data as any[]) || []).map(p => ({
        ...p,
        owner: userMap.get(p.student_id) || { name: 'Jogador', avatarConfig: null },
      }));
      setPets(petList);

      const ranchItems = ((itemsRes.data as any[]) || [])
        .map(r => ({
          id: r.id,
          title: r.title || r.data?.title || 'Item',
          price: Number(r.price ?? r.data?.price ?? 0),
          ...(r.data || {}),
          type: r.type || r.data?.type,
          gameEffect: r.gameEffect || r.game_effect || r.data?.gameEffect,
          imageUrl: r.image_url || r.data?.imageUrl || r.data?.image_url || '',
        }))
        .filter(i => i.type === 'ranch' || i.gameEffect === 'ranch_license' || i.gameEffect === 'pet_feed');
      setRanchCatalogItems(ranchItems);
    } catch (e) {
      console.error('Erro ao carregar dados de Pets:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    loadRanchMusicAdminConfig(tenantId).then(setMusicCfg);
    const onPetsChanged = () => loadAll();
    window.addEventListener('pets-changed', onPetsChanged);
    return () => window.removeEventListener('pets-changed', onPetsChanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  const hasLicenseItem = ranchCatalogItems.some(i => i.gameEffect === 'ranch_license');
  const feedItems = ranchCatalogItems.filter(i => i.gameEffect === 'pet_feed');
  const ranchInfraItems = ranchCatalogItems.filter(i => i.type === 'ranch');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Guia Unificado do Sistema de Pets */}
      <div className="glass-panel" style={{ padding: '1.25rem', border: '1px solid rgba(16, 185, 129, 0.35)', background: 'rgba(16, 185, 129, 0.06)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Dog size={22} color="#10b981" />
            <div>
              <h3 style={{ margin: 0, fontSize: '1.08rem', color: '#34d399' }}>Central de Pets, Animais, Rancho & Domesticação</h3>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                Tudo sobre espécies de animais (não monstros!), rações, rancho e acompanhamento dos pets dos jogadores em um só lugar
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="login-btn"
            style={{ padding: '0.45rem 0.85rem', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', fontSize: '0.8rem' }}>
          <div style={{ padding: '0.75rem', borderRadius: '10px', background: 'rgba(0,0,0,0.22)', border: '1px solid var(--border-glass)' }}>
            <strong style={{ color: '#fbbf24', display: 'block', marginBottom: '0.3rem' }}>1. Licença & Estrutura do Rancho</strong>
            <div style={{ color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              No <strong>Catálogo de Itens</strong>, cadastre:
              <br />• 1 item <code>ranch_license</code> ({hasLicenseItem ? '✅ Cadastrado' : '⚠️ Faltando'})
              <br />• Itens de rancho: <strong>Cocho</strong> (<code>food_trough</code>), <strong>Bebedouro</strong> (<code>water_trough</code>) e <strong>Palha</strong> (<code>hay</code>) ({ranchInfraItems.length} item(ns)).
            </div>
          </div>

          <div style={{ padding: '0.75rem', borderRadius: '10px', background: 'rgba(0,0,0,0.22)', border: '1px solid var(--border-glass)' }}>
            <strong style={{ color: '#38bdf8', display: 'block', marginBottom: '0.3rem' }}>2. Animais & Rações</strong>
            <div style={{ color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              • Cadastre rações com efeito <code>pet_feed</code> ({feedItems.length} ração(ões)).
              <br />• Cadastre as <strong>espécies de animais</strong> logo abaixo nesta guia ({animalCount} animal(is) cadastrado(s), ex: Porco, Ovelha) definindo modelo <code>.glb</code>, som, falas e rações favoritas.
            </div>
          </div>

          <div style={{ padding: '0.75rem', borderRadius: '10px', background: 'rgba(0,0,0,0.22)', border: '1px solid var(--border-glass)' }}>
            <strong style={{ color: '#34d399', display: 'block', marginBottom: '0.3rem' }}>3. Domar no Cenário & Cuidar</strong>
            <div style={{ color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Nos cenários 3D, os animais vagam pelo mapa e exibem <strong>💭</strong> quando o aluno possui a ração e o rancho básico. Ao aceitar (45%), o aluno conduz o animal até o <strong>anel amarelo</strong>; depois cuida em <strong>Meu Perfil → Meu Rancho</strong> e equipa como companheiro!
            </div>
          </div>
        </div>
      </div>

      {/* Editor unificado de Animais Domesticáveis (com preview 3D e botão Testar no Meu Rancho) */}
      <Admin3DModelsManager mode="animalsOnly" />

      {/* Itens do Rancho & Rações (com ícone + ajuste rápido de preço) */}
      <div className="glass-panel" style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.65rem' }}>
          <div>
            <h4 style={{ margin: 0, fontSize: '0.94rem', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Package size={16} /> Itens do Rancho & Rações deste Tenant ({ranchCatalogItems.length})
            </h4>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
              Conferência rápida dos itens necessários para o rancho/domesticação (para criar novos ou mudar arte, use o Catálogo de Itens)
            </span>
          </div>
        </div>
        {ranchCatalogItems.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            Nenhum item de rancho ou ração cadastrado no Catálogo de Itens deste tenant.
          </p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.5rem', maxHeight: '240px', overflowY: 'auto' }}>
            {ranchCatalogItems.map(it => (
              <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.55rem', padding: '0.48rem 0.65rem', borderRadius: '8px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-glass)', fontSize: '0.8rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                  <div style={{ width: '36px', height: '36px', borderRadius: '7px', background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border-glass)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' }}>
                    <ItemIcon item={it} size={32} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</span>
                    <span style={{ fontSize: '0.7rem', color: '#fbbf24' }}>{Number(it.price || 0).toLocaleString('pt-BR')} moedas</span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                  <span style={{ fontSize: '0.7rem', padding: '0.12rem 0.45rem', borderRadius: '999px', background: 'rgba(56,189,248,0.14)', color: '#7dd3fc' }}>
                    {it.gameEffect === 'ranch_license' ? 'Licença' : it.gameEffect === 'pet_feed' ? 'Ração' : 'Rancho'}
                  </span>
                  <button
                    type="button"
                    title="Editar preço na Loja"
                    onClick={async () => {
                      const val = await showPrompt(`Novo preço para "${it.title}":`, String(it.price || 0));
                      if (val === null) return;
                      const num = Math.max(0, Math.floor(Number(val)));
                      if (!Number.isFinite(num)) return;
                      const { error } = await supabase.from('store_items').update({ price: num }).eq('id', it.id);
                      if (error) {
                        showToast(`Erro ao atualizar preço: ${error.message}`, 'error');
                      } else {
                        setRanchCatalogItems(prev => prev.map(x => (x.id === it.id ? { ...x, price: num } : x)));
                        showToast(`Preço de "${it.title}" atualizado para ${num}!`, 'success');
                      }
                    }}
                    style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid var(--border-glass)', borderRadius: '6px', padding: '0.22rem', cursor: 'pointer', color: 'var(--text-secondary)', display: 'inline-flex' }}
                  >
                    <Edit2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pets Domesticados pelos Jogadores (com visualização 3D do pet + avatar e nome do dono) */}
      <div className="glass-panel" style={{ padding: '1rem' }}>
        <h4 style={{ margin: '0 0 0.75rem 0', fontSize: '0.96rem', color: '#34d399', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <ShieldCheck size={17} /> Pets Domesticados pelos Jogadores ({pets.length})
        </h4>
        {loading ? (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>Carregando pets...</p>
        ) : pets.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Nenhum pet foi domesticado ainda neste tenant.
          </p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '0.75rem' }}>
            {pets.map(pet => {
              const c = computePet(pet);
              const life = computePetLifeState(pet);
              const tier = lineageLabel(life.genetics.lineageTier);
              const modelMatch =
                (pet.animal_model_id && animalModelsMap.get(String(pet.animal_model_id))) ||
                (pet.species_name && animalModelsMap.get(String(pet.species_name).toLowerCase()));
              const defaultSpecies = pet.species_name || modelMatch?.name || 'Pet';
              const customName = pet.name && pet.name !== defaultSpecies ? pet.name : null;

              return (
                <div key={pet.id} style={{ padding: '0.8rem', borderRadius: '12px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-glass)', display: 'flex', flexDirection: 'column', gap: '0.55rem', fontSize: '0.78rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                    {/* Visualização 3D do Pet */}
                    <div style={{ width: '56px', height: '56px', borderRadius: '10px', background: 'rgba(0,0,0,0.35)', border: '1px solid var(--border-glass)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' }}>
                      {modelMatch?.url && /\.(glb|gltf)/i.test(modelMatch.url) ? (() => {
                        const cfg = modelMatch.config as any;
                        const fwd = cfg?.modelForward || 'z';
                        const rotY = cfg?.customRotY != null
                          ? Number(cfg.customRotY) + 180
                          : (fwd === '-z' ? 0 : fwd === 'x' ? 90 : fwd === '-x' ? -90 : 180);
                        const petApp = resolvePetVisualAppearance(pet);
                        const appKey = JSON.stringify(petApp);
                        return (
                          <MonsterThumb
                            thumbKey={`tamed_pet_v3_${pet.id}_${modelMatch.id || defaultSpecies}_${appKey}`}
                            modelUrl={getSafeUrl(modelMatch.url) || modelMatch.url}
                            rotY={rotY}
                            zoom={Number(cfg?.customZoom ?? 1)}
                            size={54}
                            petAppearance={petApp}
                            fallbackIcon={<Dog size={26} color="#34d399" />}
                          />
                        );
                      })() : (
                        <Dog size={26} color="#34d399" />
                      )}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem' }}>
                        <strong style={{ color: 'var(--text-primary)', fontSize: '0.88rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {customName ? `${customName} (${defaultSpecies})` : defaultSpecies}
                        </strong>
                        <span style={{
                          fontSize: '0.66rem',
                          fontWeight: 700,
                          padding: '0.12rem 0.45rem',
                          borderRadius: '999px',
                          flexShrink: 0,
                          background: pet.equipped ? 'rgba(16,185,129,0.2)' : pet.state === 'ranch' ? 'rgba(56,189,248,0.16)' : 'rgba(239,68,68,0.16)',
                          color: pet.equipped ? '#34d399' : pet.state === 'ranch' ? '#7dd3fc' : '#fca5a5',
                        }}>
                          {pet.equipped ? 'Equipado' : pet.state === 'ranch' ? 'No Rancho' : pet.state === 'ran_away' ? 'Fugiu' : 'Morto'}
                        </span>
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.73rem', marginTop: '0.15rem' }}>
                        Nv {pet.level} • {relationshipName(pet.relationship)} • {life.stageEmoji} {formatPetAgeShort(life.ageDays)} • <span style={{ color: tier.color }}>{tier.label}</span>
                        {life.injuries.length > 0 && ` • 🩹 ${life.injuries.length}`}
                      </div>
                    </div>
                  </div>

                  {/* Dono do Pet (Avatar + Nome/Apelido) */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.35rem 0.5rem', borderRadius: '8px', background: 'rgba(0,0,0,0.22)' }}>
                    <div style={{ width: '32px', height: '32px', borderRadius: '50%', overflow: 'hidden', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.06)' }}>
                      <AvatarCharacter config={pet.owner?.avatarConfig || null} size={32} animation="idle" interactive={false} />
                    </div>
                    <div style={{ minWidth: 0, fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                      Dono:{' '}
                      <strong style={{ color: 'var(--gold-primary)' }}>
                        {pet.owner?.name || 'Jogador'}
                        {pet.owner?.nickname && pet.owner.nickname !== pet.owner.name ? ` (${pet.owner.nickname})` : ''}
                      </strong>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.75rem', fontSize: '0.72rem', color: '#cbd5e1' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}><Utensils size={11} color="#fbbf24" /> {Math.round(c.hunger)}%</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}><Droplets size={11} color="#38bdf8" /> {Math.round(c.thirst)}%</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}><Heart size={11} color="#f472b6" /> {Math.round(c.interaction)}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Música de Fundo do Rancho (2 faixas em loop alternado + fade-out ao sair) */}
      <div className="glass-panel" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <h4 style={{ margin: 0, fontSize: '0.96rem', color: '#a78bfa', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Music size={17} /> Música de Fundo do Rancho (Banco de Áudio)
            </h4>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
              As duas músicas tocam em sequência contínua (Faixa 1 → Faixa 2 → Faixa 1...) e silenciam em fade-out ao sair do rancho.
            </span>
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--text-primary)', cursor: 'pointer', padding: '0.35rem 0.65rem', borderRadius: '8px', background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border-glass)' }}>
            <input
              type="checkbox"
              checked={musicCfg.useGlobal}
              onChange={e => setMusicCfg(prev => ({ ...prev, useGlobal: e.target.checked }))}
              style={{ accentColor: '#a78bfa', width: '15px', height: '15px', cursor: 'pointer' }}
            />
            {musicCfg.useGlobal ? <Globe size={14} color="#a78bfa" /> : <Building2 size={14} color="#34d399" />}
            <span>{musicCfg.useGlobal ? 'Global (todas as escolas)' : 'Por Tenant (apenas esta escola)'}</span>
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.65rem' }}>
          {([1, 2] as const).map(slot => {
            const url = slot === 1 ? musicCfg.track1Url : musicCfg.track2Url;
            const label = slot === 1 ? musicCfg.track1Name : musicCfg.track2Name;
            return (
              <div key={slot} style={{ padding: '0.65rem 0.8rem', borderRadius: '10px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-glass)', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Música {slot} {slot === 1 ? '(Principal)' : '(Alternada)'}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <input
                    type="text"
                    readOnly
                    value={label || url || ''}
                    placeholder="Nenhuma música selecionada..."
                    style={{ flex: 1, minWidth: 0, padding: '0.42rem 0.6rem', borderRadius: '7px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: url ? 'var(--text-primary)' : 'var(--text-secondary)', fontSize: '0.78rem', overflow: 'hidden', textOverflow: 'ellipsis' }}
                  />
                  <button
                    type="button"
                    onClick={() => setMusicPickerSlot(slot)}
                    style={{ padding: '0.42rem 0.7rem', borderRadius: '7px', background: 'rgba(139,92,246,0.2)', color: '#c4b5fd', border: '1px solid rgba(139,92,246,0.4)', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 600, whiteSpace: 'nowrap' }}
                  >
                    Banco de Áudio
                  </button>
                  {url && (
                    <button
                      type="button"
                      title="Remover música"
                      onClick={() => setMusicCfg(prev => slot === 1 ? { ...prev, track1Url: '', track1Name: '' } : { ...prev, track2Url: '', track2Name: '' })}
                      style={{ padding: '0.38rem', borderRadius: '7px', background: 'rgba(239,68,68,0.14)', color: '#fca5a5', border: '1px solid rgba(239,68,68,0.35)', cursor: 'pointer', display: 'inline-flex' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            disabled={savingMusic}
            onClick={async () => {
              setSavingMusic(true);
              const ok = await saveRanchMusicConfig(tenantId || null, musicCfg);
              setSavingMusic(false);
              if (ok) showToast(`Músicas do rancho salvas (${musicCfg.useGlobal ? 'Global' : 'Tenant'})!`, 'success');
              else showToast('Erro ao salvar músicas do rancho.', 'error');
            }}
            className="login-btn"
            style={{ padding: '0.5rem 1rem', background: 'linear-gradient(135deg, #8b5cf6, #6d28d9)', color: '#fff', fontWeight: 600, fontSize: '0.82rem', border: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
          >
            <Save size={15} />
            {savingMusic ? 'Salvando...' : 'Salvar Músicas do Rancho'}
          </button>
        </div>
      </div>

      <AudioBankPicker
        open={musicPickerSlot !== null}
        onClose={() => setMusicPickerSlot(null)}
        categoryFilter="music"
        title={`Banco de Áudio — Música ${musicPickerSlot || 1} do Rancho`}
        onSelect={(url, name) => {
          if (musicPickerSlot === 1) {
            setMusicCfg(prev => ({ ...prev, track1Url: url, track1Name: name }));
          } else if (musicPickerSlot === 2) {
            setMusicCfg(prev => ({ ...prev, track2Url: url, track2Name: name }));
          }
          setMusicPickerSlot(null);
        }}
      />
    </div>
  );
}
