import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Save, Swords, Image as ImageIcon, Gift, Search, Plus, Trash2, Move, ChevronDown, Settings, Trophy, Menu, Volume2, XCircle, Box, Map as MapIcon } from 'lucide-react';
import AvatarCharacter, { type AvatarConfig, safeParseAvatarConfig } from './AvatarCharacter';
import DirectUploadButton from './DirectUploadButton';
import AudioBankPicker from './AudioBankPicker';
import { getSafeUrl } from '../lib/utils';
// @ts-ignore
import { VOXEL_BIOMES, type VoxelBiomeType } from '../lib/voxelTextures';
import { supabase } from '../lib/supabase';
import { GAME_MODES, type MissionGameMode, type RubikCategory } from '../lib/gameModes';
import MapExplorerPoC from './MapExplorerPoC';

// @ts-ignore
void Plus;
// @ts-ignore
void Trash2;

// Campo de som: input + botão "Banco" (abre o AudioBankPicker) + ouvir/parar + limpar.
// O volume (se informado) controla a reprodução e atualiza ao vivo durante o toque.
function SoundField({ label, value, onChange, categoryFilter = '', genderFilter = '', placeholder = 'URL do áudio...', volume }: {
  label: string; value: string; onChange: (v: string) => void; categoryFilter?: string; genderFilter?: string; placeholder?: string; volume?: number;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const togglePlay = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
      setIsPlaying(false);
      return;
    }
    if (!value) return;
    try {
      const a = new Audio(value);
      a.volume = volume !== undefined ? Math.max(0, Math.min(1, volume)) : 0.8;
      a.onended = () => { setIsPlaying(false); audioRef.current = null; };
      a.play().catch(() => { setIsPlaying(false); audioRef.current = null; });
      audioRef.current = a;
      setIsPlaying(true);
    } catch (e) {}
  };

  // Volume ao vivo: enquanto a música toca, o slider abaixa/subir em tempo real
  useEffect(() => {
    if (audioRef.current && volume !== undefined) {
      audioRef.current.volume = Math.max(0, Math.min(1, volume));
    }
  }, [volume]);

  // Para o som ao desmontar o campo
  useEffect(() => {
    return () => { if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; } };
  }, []);

  return (
    <div style={{ marginBottom: '0.75rem' }}>
      <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>{label}</label>
      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
        <input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={{ flex: 1, padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
        <button onClick={togglePlay} disabled={!value} style={{ padding: '0.5rem 0.7rem', background: isPlaying ? 'rgba(245,158,11,0.3)' : 'var(--btn-bg)', border: '1px solid var(--border-glass)', borderRadius: '8px', cursor: value ? 'pointer' : 'not-allowed', opacity: value ? 1 : 0.4, color: isPlaying ? 'var(--gold-primary)' : 'var(--text-primary)' }} title={isPlaying ? 'Parar' : 'Ouvir'}>{isPlaying ? '⏹' : '▶'}</button>
        <button onClick={() => setPickerOpen(true)} style={{ padding: '0.5rem 0.8rem', background: 'rgba(139,92,246,0.2)', color: '#c084fc', border: '1px solid rgba(139,92,246,0.4)', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 'bold', whiteSpace: 'nowrap' }}><Volume2 size={14} /> Banco</button>
        {value && (
          <button onClick={() => { if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; setIsPlaying(false); } onChange(''); }} style={{ padding: '0.5rem', background: 'transparent', border: 'none', color: 'var(--accent-red)', cursor: 'pointer' }} title="Limpar"><XCircle size={16} /></button>
        )}
      </div>
      <AudioBankPicker open={pickerOpen} onClose={() => setPickerOpen(false)} onSelect={(url) => { onChange(url); setPickerOpen(false); }} categoryFilter={categoryFilter} genderFilter={genderFilter} title={`Banco de Áudio — ${label}`} />
    </div>
  );
}

interface StoreItemOption {
  id: string;
  title?: string;
  type?: string;
  itemImageUrl?: string;
  imageUrl?: string;
  [key: string]: any;
}

function StoreItemSelect({ value, onChange, items, placeholder = '(Nenhum Item)', disabledIds = [] }: {
  value: string;
  onChange: (id: string, item: StoreItemOption | null) => void;
  items: StoreItemOption[];
  placeholder?: string;
  disabledIds?: string[];
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedItem = items.find(i => i.id === value);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getSortKey = (item: StoreItemOption) => (item.title || '').toLowerCase();

  const filtered = items.filter(i => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (i.title || '').toLowerCase().includes(q) || (i.type || '').toLowerCase().includes(q);
  });

  const consumables = filtered.filter(i => i.type === 'consumable').sort((a, b) => getSortKey(a).localeCompare(getSortKey(b)));
  const equippables = filtered.filter(i => i.type !== 'consumable').sort((a, b) => getSortKey(a).localeCompare(getSortKey(b)));

  const renderOption = (item: StoreItemOption) => {
    const imgUrl = item.itemImageUrl || item.imageUrl || '';
    const isDisabled = disabledIds.includes(item.id);
    const typeLabel = item.type === 'consumable' ? 'Consumível' : 'Equipável';
    return (
      <div
        key={item.id}
        onClick={() => { if (!isDisabled) { onChange(item.id, item); setIsOpen(false); setSearch(''); } }}
        style={{
          display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 0.75rem',
          cursor: isDisabled ? 'not-allowed' : 'pointer', opacity: isDisabled ? 0.4 : 1,
          background: value === item.id ? 'rgba(245, 158, 11, 0.15)' : 'transparent',
          borderBottom: '1px solid rgba(255,255,255,0.05)',
          transition: 'background 0.15s',
        }}
        onMouseEnter={e => { if (!isDisabled) (e.currentTarget as HTMLDivElement).style.background = 'rgba(255,255,255,0.08)'; }}
        onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.background = value === item.id ? 'rgba(245, 158, 11, 0.15)' : 'transparent'; }}
      >
        {imgUrl ? (
          <img src={imgUrl} alt="" style={{ width: '24px', height: '24px', borderRadius: '4px', objectFit: 'cover', border: '1px solid rgba(255,255,255,0.1)' }} />
        ) : (
          <div style={{ width: '24px', height: '24px', borderRadius: '4px', background: 'rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px', color: 'var(--text-secondary)' }}>?</div>
        )}
        <span style={{ flex: 1, fontSize: '0.85rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title || 'Sem nome'}</span>
        <span style={{ fontSize: '0.7rem', color: item.type === 'consumable' ? '#10b981' : '#3b82f6', fontWeight: 'bold', flexShrink: 0 }}>{typeLabel}</span>
      </div>
    );
  };

  const renderGroup = (label: string, color: string, groupItems: StoreItemOption[]) => {
    if (groupItems.length === 0) return null;
    return (
      <div>
        <div style={{ padding: '0.4rem 0.75rem', fontSize: '0.7rem', fontWeight: 'bold', color, textTransform: 'uppercase', letterSpacing: '1px', background: 'rgba(0,0,0,0.3)', position: 'sticky', top: 0, zIndex: 1 }}>
          {label} ({groupItems.length})
        </div>
        {groupItems.map(renderOption)}
      </div>
    );
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', flex: 1 }}>
      <div
        onClick={() => setIsOpen(!isOpen)}
        style={{
          display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem',
          borderRadius: '8px', background: 'var(--bg-dark)', border: isOpen ? '1px solid var(--gold-primary)' : '1px solid var(--border-glass)',
          cursor: 'pointer', minHeight: '42px', transition: 'border-color 0.2s',
        }}
      >
        {selectedItem ? (
          <>
            {(selectedItem.itemImageUrl || selectedItem.imageUrl) ? (
              <img src={selectedItem.itemImageUrl || selectedItem.imageUrl} alt="" style={{ width: '20px', height: '20px', borderRadius: '3px', objectFit: 'cover' }} />
            ) : (
              <div style={{ width: '20px', height: '20px', borderRadius: '3px', background: 'rgba(255,255,255,0.1)' }} />
            )}
            <span style={{ flex: 1, fontSize: '0.85rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selectedItem.title || 'Sem nome'}</span>
            <span style={{ fontSize: '0.7rem', color: selectedItem.type === 'consumable' ? '#10b981' : '#3b82f6', fontWeight: 'bold' }}>{selectedItem.type === 'consumable' ? 'Cons.' : 'Equip.'}</span>
          </>
        ) : (
          <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{placeholder}</span>
        )}
        <ChevronDown size={14} style={{ color: 'var(--text-secondary)', marginLeft: 'auto', transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
      </div>

      {isOpen && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 9999,
          background: 'rgba(25, 30, 40, 0.98)', backdropFilter: 'blur(12px)',
          border: '1px solid var(--gold-primary)', borderRadius: '8px',
          marginTop: '4px', maxHeight: '280px', overflowY: 'auto',
          boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
        }}>
          <div style={{ padding: '0.5rem', borderBottom: '1px solid rgba(255,255,255,0.1)', position: 'sticky', top: 0, background: 'rgba(25, 30, 40, 0.98)', zIndex: 2 }}>
            <input
              autoFocus
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar item..."
              style={{ width: '100%', padding: '0.4rem 0.6rem', borderRadius: '6px', background: 'rgba(0,0,0,0.3)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontSize: '0.8rem', outline: 'none' }}
            />
          </div>
          <div onClick={() => { onChange('', null); setIsOpen(false); setSearch(''); }} style={{ padding: '0.5rem 0.75rem', cursor: 'pointer', color: 'var(--text-secondary)', fontSize: '0.85rem', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
            {placeholder}
          </div>
          {renderGroup('Consumíveis', '#10b981', consumables)}
          {renderGroup('Equipamentos', '#3b82f6', equippables)}
          {consumables.length === 0 && equippables.length === 0 && (
            <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Nenhum item encontrado</div>
          )}
        </div>
      )}
    </div>
  );
}

// @ts-ignore
void StoreItemSelect;

export interface QuestConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  // Monstro / Oponente
  questMonsterName: string;
  setQuestMonsterName: (v: string) => void;
  questMonsterConfig: AvatarConfig | null;
  setQuestMonsterConfig: (c: AvatarConfig | null) => void;
  questMonsterModelUrl: string;
  setQuestMonsterModelUrl: (v: string) => void;
  questMonsterQuotes: { hp100_80?: string; hp79_50?: string; hp49_25?: string; hp24_0?: string };
  setQuestMonsterQuotes: (q: any) => void;
  questMonsterDefeatQuotes: string;
  setQuestMonsterDefeatQuotes: (v: string) => void;
  questMonsterDrops: { itemId: string; dropChance: number }[];
  setQuestMonsterDrops: (d: any) => void;
  availableMonsters: any[];
  available3DModels: any[];
  availableStoreItems: any[];
  onCustomizeMonster: () => void;
  // Sons do Monstro (por gênero)
  questMonsterGender: string;
  setQuestMonsterGender: (v: string) => void;
  questMonsterAttackSound: string;
  setQuestMonsterAttackSound: (v: string) => void;
  questMonsterGruntSound: string;
  setQuestMonsterGruntSound: (v: string) => void;
  questMonsterDamageSound: string;
  setQuestMonsterDamageSound: (v: string) => void;
  // Arena
  questBattleBgUrl: string;
  setQuestBattleBgUrl: (v: string) => void;
  /** Arena 3D Voxel ligada/desligada (independente da imagem 2D). */
  questArena3D: boolean;
  setQuestArena3D: (v: boolean) => void;
  /** Bioma da arena 3D (independente da imagem 2D). */
  questBattleBiome: 'plains' | 'nether' | 'desert' | 'snow' | 'end';
  setQuestBattleBiome: (v: 'plains' | 'nether' | 'desert' | 'snow' | 'end') => void;
  // Mapa explorável
  questMapConfig: { mode: 'none' | 'scenario' | 'procedural'; scenarioId: string; monsters: string[]; bossId: string; gameMode?: MissionGameMode; boardPlayerCount?: number; rubikCategory?: RubikCategory };
  setQuestMapConfig: (v: any) => void;
  questBattleBgPosX: number;
  setQuestBattleBgPosX: (v: number) => void;
  questBattleBgPosY: number;
  setQuestBattleBgPosY: (v: number) => void;
  questBattleBgScale: number;
  setQuestBattleBgScale: (v: number) => void;
  questBattleBgMoveEnabled: boolean;
  setQuestBattleBgMoveEnabled: (v: boolean) => void;
  questBattleBgMoveDirection: 'horizontal' | 'vertical' | 'diagonal';
  setQuestBattleBgMoveDirection: (v: any) => void;
  questBattleBgMoveSpeed: number;
  setQuestBattleBgMoveSpeed: (v: number) => void;
  questBattleBgMoveDuration: number;
  setQuestBattleBgMoveDuration: (v: number) => void;
  onGalleryArena: () => void;
  onOpenArenaEditor: () => void;
  // Música ambiente da batalha
  questBattleMusicUrl: string;
  setQuestBattleMusicUrl: (v: string) => void;
  questBattleMusicVolume: number;
  setQuestBattleMusicVolume: (v: number) => void;
  // Pódio
  questPodiumBgUrl?: string;
  setQuestPodiumBgUrl?: (v: string) => void;
  onGalleryPodium?: () => void;
  // Recompensas
  questCombatCoinMin: number;
  setQuestCombatCoinMin: (v: number) => void;
  questCombatCoinMax: number;
  setQuestCombatCoinMax: (v: number) => void;
  questCombatCoinMinValue: number;
  setQuestCombatCoinMinValue: (v: number) => void;
  questCombatCoinMaxValue: number;
  setQuestCombatCoinMaxValue: (v: number) => void;
  questMode: 'classic' | 'live';
  questChestConfig: any;
  setQuestChestConfig: (c: any) => void;
  questLiveChest1st: any;
  setQuestLiveChest1st: (c: any) => void;
  questLiveChest2nd: any;
  setQuestLiveChest2nd: (c: any) => void;
  questLiveChest3rd: any;
  setQuestLiveChest3rd: (c: any) => void;
  availableChests: any[];
  renderChestConfig: (title: string, desc: string, chestConfig: any, setChestConfig: (c: any) => void, showDropChance: boolean) => React.JSX.Element;
}

type ConfigTab = 'monster' | 'arena' | 'map' | 'rewards';

/**
 * Modal de configurações do desafio dividido em dois lados:
 * - Esquerda: menu de abas (Monstro/Oponente, Arena, Recompensas)
 * - Direita: conteúdo da aba selecionada
 */
export default function QuestConfigModal(props: QuestConfigModalProps) {
  const { isOpen, onClose } = props;
  const [activeTab, setActiveTab] = useState<ConfigTab>('monster');
  const [sidebarOpen, setSidebarOpen] = useState(true);

  if (!isOpen) return null;

  const tabs: { id: ConfigTab; label: string; icon: any; color: string }[] = [
    { id: 'monster', label: 'Monstro / Oponente', icon: Swords, color: 'var(--accent-red)' },
    { id: 'arena', label: 'Arena', icon: ImageIcon, color: '#8b5cf6' },
    { id: 'map', label: 'Mapa', icon: MapIcon, color: '#10b981' },
    { id: 'rewards', label: 'Recompensas', icon: Gift, color: 'var(--gold-primary)' },
  ];

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.9)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 11010, padding: '1rem' }}>
      <div className="glass-panel" style={{ width: '1200px', maxWidth: '98vw', height: '90vh', maxHeight: '94vh', padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

        {/* Header */}
        <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid var(--border-glass)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button onClick={() => setSidebarOpen(!sidebarOpen)} style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border-glass)', borderRadius: '6px', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.4rem', display: 'flex', alignItems: 'center' }} title="Menu de Abas">
              <Menu size={18} />
            </button>
            <h2 style={{ margin: 0, fontSize: '1.4rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Settings color="var(--gold-primary)" /> Configurações do Desafio
            </h2>
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: 'pointer' }}>
            <X size={24} />
          </button>
        </div>

        {/* Corpo: esquerda (menu) + direita (conteúdo) */}
        <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>
          {/* ESQUERDA — menu de abas (overlay) */}
          {sidebarOpen && (
          <>
            <div onClick={() => setSidebarOpen(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 10 }} />
            <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: '230px', background: 'var(--bg-dark, #1a1a2e)', borderRight: '1px solid var(--border-glass)', display: 'flex', flexDirection: 'column', flexShrink: 0, zIndex: 11, boxShadow: '4px 0 20px rgba(0,0,0,0.5)' }}>
              <div style={{ flex: 1, overflowY: 'auto', padding: '0.75rem' }}>
                {tabs.map(tab => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <div
                      key={tab.id}
                      onClick={() => { setActiveTab(tab.id); setSidebarOpen(false); }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '0.6rem',
                        padding: '0.8rem 0.9rem', marginBottom: '0.4rem', borderRadius: '8px', cursor: 'pointer',
                        background: active ? 'rgba(255,255,255,0.07)' : 'transparent',
                        border: active ? '1px solid var(--gold-primary)' : '1px solid transparent',
                        fontWeight: active ? 'bold' : 'normal',
                      }}
                    >
                      <Icon size={18} color={tab.color} />
                      <span style={{ fontSize: '0.9rem', color: 'var(--text-primary)' }}>{tab.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
          )}

          {/* DIREITA — conteúdo da aba */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '1.5rem' }}>
            {activeTab === 'monster' && <MonsterTab {...props} />}
            {activeTab === 'arena' && <ArenaTab {...props} />}
            {activeTab === 'map' && <MapTab {...props} />}
            {activeTab === 'rewards' && <RewardsTab {...props} />}
          </div>
        </div>

        {/* Rodapé */}
        <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--border-glass)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', flexShrink: 0 }}>
          <button onClick={onClose} style={{ padding: '0.6rem 1.2rem', background: 'transparent', border: '1px solid var(--border-glass)', borderRadius: '8px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
            Cancelar
          </button>
          <button onClick={onClose} style={{ padding: '0.6rem 1.5rem', background: 'var(--gold-primary)', color: 'var(--text-on-gold,#000)', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Save size={16} /> Salvar Configurações
          </button>
        </div>
      </div>
    </div>
  );
}

function MonsterTab(p: QuestConfigModalProps) {
  // Identifica com precisão qual monstro está selecionado
  const selectedMonsterId = (() => {
    const pId = (p.questMonsterConfig as any)?.presetSkinId;
    if (pId) {
      const byPreset = p.availableMonsters.find(m => m.id === pId);
      if (byPreset) return byPreset.id;
    }
    const currentModel = p.questMonsterModelUrl || p.questMonsterConfig?.customModelUrl || '';
    const currentSkin = p.questMonsterConfig?.customSkinUrl || '';
    if (p.questMonsterName) {
      const byExact = p.availableMonsters.find(m => 
        m.name === p.questMonsterName && 
        ((m.config?.customModelUrl || '') === currentModel || (m.url && m.url === currentSkin))
      );
      if (byExact) return byExact.id;
      const byName = p.availableMonsters.find(m => m.name === p.questMonsterName);
      if (byName) return byName.id;
    }
    return '';
  })();

  const currentZoom = p.questMonsterConfig?.customZoom || 1;
  const currentAttacks = p.questMonsterConfig?.attacks;
  const hasConfiguredAttacks = !!currentAttacks && (
    !!currentAttacks.melee || !!currentAttacks.ranged?.enabled || !!currentAttacks.special?.enabled || !!currentAttacks.support?.enabled || !!currentAttacks.heal?.enabled
  );

  // Sincroniza automaticamente a configuração da missão com a galeria de monstros
  // caso o monstro tenha sido alterado em Entidades 3D > Monstros
  useEffect(() => {
    if (!selectedMonsterId) return;
    const found = p.availableMonsters.find(m => m.id === selectedMonsterId);
    if (!found?.config) return;

    const currentCfg = p.questMonsterConfig || {};
    const galleryAttacks = found.config.attacks;
    const galleryZoom = found.config.customZoom;
    const galleryRotY = found.config.customRotY;

    let needsUpdate = false;
    const nextCfg: any = { ...currentCfg };

    if (galleryAttacks && JSON.stringify(currentCfg.attacks) !== JSON.stringify(galleryAttacks)) {
      nextCfg.attacks = galleryAttacks;
      needsUpdate = true;
    }
    if (galleryZoom !== undefined && currentCfg.customZoom !== galleryZoom) {
      nextCfg.customZoom = galleryZoom;
      needsUpdate = true;
    }
    if (galleryRotY !== undefined && currentCfg.customRotY !== galleryRotY) {
      nextCfg.customRotY = galleryRotY;
      needsUpdate = true;
    }
    if (nextCfg.presetSkinId !== found.id) {
      nextCfg.presetSkinId = found.id;
      needsUpdate = true;
    }

    if (needsUpdate) {
      p.setQuestMonsterConfig(nextCfg);
    }
  }, [selectedMonsterId, p.availableMonsters]);

  return (
    <div style={{ background: 'rgba(0,0,0,0.2)', padding: '1.5rem', borderRadius: '8px', border: '1px solid var(--border-glass)' }}>
      <h4 style={{ color: 'var(--accent-primary)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}><Swords size={20} /> Configurar Monstro / Oponente</h4>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
        <div>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Nome do Monstro</label>
          <input type="text" value={p.questMonsterName} onChange={e => p.setQuestMonsterName(e.target.value)} placeholder="Ex: Golem de Pedra" style={{ width: '100%', padding: '1rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit' }} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Selecionar Monstro da Galeria</label>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
            <select
              value={selectedMonsterId}
              onChange={e => {
                const selected = p.availableMonsters.find(m => m.id === e.target.value);
                if (selected) {
                  p.setQuestMonsterName(selected.name);
                  const baseCfg: any = safeParseAvatarConfig(selected.config) || {};
                  
                  // Resolve o modelo 3D (customModelUrl do config ou o molde base)
                  let modelUrl = '';
                  if (baseCfg.customModelUrl) {
                    modelUrl = baseCfg.customModelUrl;
                  } else if (selected.baseModelId) {
                    const rawModel = p.available3DModels.find(m => m.id === selected.baseModelId);
                    modelUrl = rawModel ? rawModel.url : '';
                  }
                  p.setQuestMonsterModelUrl(modelUrl);
                  
                  // Monta o config RENDERIZÁVEL preservando ataques, escala (zoom) e skins
                  const mergedCfg: any = { 
                    ...baseCfg,
                    presetSkinId: selected.id,
                  };
                  if (modelUrl) mergedCfg.customModelUrl = modelUrl;
                  if (selected.url) mergedCfg.customSkinUrl = selected.url;
                  if (baseCfg.customZoom !== undefined) mergedCfg.customZoom = baseCfg.customZoom;
                  if (baseCfg.customRotY !== undefined) mergedCfg.customRotY = baseCfg.customRotY;
                  if (baseCfg.attacks) mergedCfg.attacks = baseCfg.attacks;
                  
                  p.setQuestMonsterConfig(mergedCfg);
                  // Preenche também os atributos vinculados à criatura se existirem
                  if (baseCfg.gender !== undefined) p.setQuestMonsterGender(baseCfg.gender);
                  if (baseCfg.attackSound !== undefined) p.setQuestMonsterAttackSound(baseCfg.attackSound);
                  if (baseCfg.gruntSound !== undefined) p.setQuestMonsterGruntSound(baseCfg.gruntSound);
                  if (baseCfg.damageSound !== undefined) p.setQuestMonsterDamageSound(baseCfg.damageSound);
                  if (baseCfg.quotes) {
                    p.setQuestMonsterQuotes({
                      hp100_80: baseCfg.quotes.hp100_80 || '',
                      hp79_50: baseCfg.quotes.hp79_50 || '',
                      hp49_25: baseCfg.quotes.hp49_25 || '',
                      hp24_0: baseCfg.quotes.hp24_0 || '',
                    });
                    if (baseCfg.quotes.defeat) p.setQuestMonsterDefeatQuotes(baseCfg.quotes.defeat);
                  }
                  if (Array.isArray(baseCfg.drops)) {
                    p.setQuestMonsterDrops(baseCfg.drops);
                  }
                } else {
                  p.setQuestMonsterName('');
                  p.setQuestMonsterConfig(null);
                  p.setQuestMonsterModelUrl('');
                }
              }}
              style={{ flex: 1, padding: '1rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit' }}
            >
              <option value="">(Personalizar um novo Monstro...)</option>
              {p.availableMonsters.map(monster => {
                const cfg = safeParseAvatarConfig(monster.config);
                const hasAttacks = !!cfg?.attacks;
                const zoomStr = cfg?.customZoom && cfg.customZoom !== 1 ? ` · ${cfg.customZoom}x` : '';
                const atkStr = hasAttacks ? ' · ⚔️ Golpes' : '';
                return (
                  <option key={monster.id} value={monster.id}>
                    {monster.name}{atkStr}{zoomStr}
                  </option>
                );
              })}
            </select>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
              <div style={{ width: '100px', height: '100px', borderRadius: '8px', border: '1px solid var(--border-glass)', overflow: 'hidden', background: 'var(--bg-dark)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {(p.questMonsterConfig || p.questMonsterModelUrl) ? (
                  <AvatarCharacter
                    config={p.questMonsterConfig || (p.questMonsterModelUrl ? { customModelUrl: p.questMonsterModelUrl } as AvatarConfig : null)}
                    size={90}
                    interactive={true}
                    animation="idle"
                    role="monster"
                  />
                ) : (
                  <Swords size={32} color="var(--text-secondary)" opacity={0.5} />
                )}
              </div>
              {(p.questMonsterConfig || p.questMonsterModelUrl) && (
                <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span style={{ color: currentZoom !== 1 ? 'var(--accent-primary)' : 'inherit', fontWeight: currentZoom !== 1 ? 'bold' : 'normal' }}>
                    📏 Escala: {currentZoom}x
                  </span>
                  {hasConfiguredAttacks ? (
                    <span style={{ color: '#10b981', fontWeight: 'bold' }}>⚔️ Golpes Ativos</span>
                  ) : (
                    <span style={{ color: 'var(--text-secondary)', opacity: 0.7 }}>⚔️ Golpe Básico</span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
            Selecionar Molde 3D (Skins de Monstros e Pets)
          </label>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
            <select
              value={p.available3DModels.filter(m => (m.category || 'skin') === 'skin').find(m => m.url === p.questMonsterModelUrl)?.id || ''}
              onChange={e => {
                const selected = p.available3DModels.find(m => m.id === e.target.value);
                if (selected) {
                  // Atualiza o modelo .glb preservando os golpes e o zoom configurados
                  p.setQuestMonsterModelUrl(selected.url);
                  const nextCfg = p.questMonsterConfig ? { ...p.questMonsterConfig } : ({} as any);
                  nextCfg.customModelUrl = selected.url;
                  p.setQuestMonsterConfig(nextCfg);
                } else {
                  p.setQuestMonsterModelUrl('');
                  if (p.questMonsterConfig) {
                    const nextCfg = { ...p.questMonsterConfig };
                    delete nextCfg.customModelUrl;
                    p.setQuestMonsterConfig(nextCfg);
                  }
                }
              }}
              style={{ flex: 1, padding: '1rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit' }}
            >
              <option value="">(Nenhum — usar o monstro acima/personalizado)</option>
              {p.available3DModels.filter(m => (m.category || 'skin') === 'skin').map(m => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', maxWidth: '230px', lineHeight: '1.35' }}>
              Modelos .glb com cores próprias aparecem direto, sem precisar de skin. Cadastre-os em Moldes 3D → Skins de Monstros e Pets.
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gridColumn: '1 / -1' }}>
          <button onClick={p.onCustomizeMonster} style={{ width: '100%', padding: '1rem', background: p.questMonsterConfig ? 'var(--gold-primary)' : 'rgba(59, 130, 246, 0.2)', color: p.questMonsterConfig ? 'var(--text-on-gold, #000000)' : 'var(--accent-primary)', border: `1px solid ${p.questMonsterConfig ? 'var(--gold-primary)' : 'var(--accent-primary)'}`, borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>
            {p.questMonsterConfig ? 'Editar Atributos e Aparência deste Monstro' : 'Criar Monstro 3D Personalizado'}
          </button>
        </div>
      </div>

      {/* Sons do Monstro nesta Missão */}
      <div style={{ marginTop: '2rem', paddingTop: '1.5rem', borderTop: '1px solid var(--border-glass)' }}>
        <h5 style={{ color: 'var(--gold-primary)', marginBottom: '0.4rem', fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <Volume2 size={18} /> Sons do Monstro nesta Missão
        </h5>
        <p style={{ margin: '0 0 1.25rem 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
          Escolha do Banco de Áudio ou insira URLs para os efeitos de áudio deste oponente durante o combate.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Gênero da Voz do Monstro</label>
            <select 
              value={p.questMonsterGender || ''} 
              onChange={e => p.setQuestMonsterGender(e.target.value)} 
              style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
            >
              <option value="">Neutro / Monstro</option>
              <option value="male">Masculino ♂</option>
              <option value="female">Feminino ♀</option>
            </select>
          </div>
          <SoundField label="Som de Ataque" value={p.questMonsterAttackSound} onChange={p.setQuestMonsterAttackSound} categoryFilter="voice" genderFilter={p.questMonsterGender} />
          <SoundField label="Grunido / Provocação" value={p.questMonsterGruntSound} onChange={p.setQuestMonsterGruntSound} categoryFilter="voice" genderFilter={p.questMonsterGender} />
          <SoundField label="Som de Dano (ao sofrer golpe)" value={p.questMonsterDamageSound} onChange={p.setQuestMonsterDamageSound} categoryFilter="voice" genderFilter={p.questMonsterGender} />
        </div>
      </div>

      {/* Falas do Monstro na Missão */}
      <div style={{ marginTop: '2rem', paddingTop: '1.5rem', borderTop: '1px solid var(--border-glass)' }}>
        <h5 style={{ color: 'var(--text-secondary)', marginBottom: '0.4rem', fontSize: '1.05rem' }}>
          💬 Falas do Monstro em Combate (Opcional)
        </h5>
        <p style={{ margin: '0 0 1rem 0', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
          Frases que o monstro fala durante a luta conforme o HP restante (separe por ponto e vírgula &quot;;&quot; para sortear).
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>HP 100% a 80%</label>
            <input 
              type="text" 
              value={p.questMonsterQuotes?.hp100_80 || ''} 
              onChange={e => p.setQuestMonsterQuotes({ ...p.questMonsterQuotes, hp100_80: e.target.value })} 
              placeholder="Ex: Grrr! Quem ousa me desafiar?" 
              style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} 
            />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>HP 79% a 50%</label>
            <input 
              type="text" 
              value={p.questMonsterQuotes?.hp79_50 || ''} 
              onChange={e => p.setQuestMonsterQuotes({ ...p.questMonsterQuotes, hp79_50: e.target.value })} 
              placeholder="Ex: Isso não é nada!" 
              style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} 
            />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>HP 49% a 25%</label>
            <input 
              type="text" 
              value={p.questMonsterQuotes?.hp49_25 || ''} 
              onChange={e => p.setQuestMonsterQuotes({ ...p.questMonsterQuotes, hp49_25: e.target.value })} 
              placeholder="Ex: Você é mais forte do que pensei..." 
              style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} 
            />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>HP 24% a 0%</label>
            <input 
              type="text" 
              value={p.questMonsterQuotes?.hp24_0 || ''} 
              onChange={e => p.setQuestMonsterQuotes({ ...p.questMonsterQuotes, hp24_0: e.target.value })} 
              placeholder="Ex: Maldito... Não serei derrotado!" 
              style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} 
            />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Fala ao ser Derrotado (Vitória do Herói)</label>
            <input 
              type="text" 
              value={p.questMonsterDefeatQuotes || ''} 
              onChange={e => p.setQuestMonsterDefeatQuotes(e.target.value)} 
              placeholder="Ex: Arghh... Impossível! Voltarei mais forte..." 
              style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} 
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function ArenaTab(p: QuestConfigModalProps) {
  // 2D e 3D são INDEPENDENTES: agora coexistem (uma imagem 2D e um bioma 3D salvos juntos).
  const is3D = p.questArena3D;
  const currentBiomeId = p.questBattleBiome || 'plains';
  const currentBiome = VOXEL_BIOMES.find(b => b.id === currentBiomeId) || VOXEL_BIOMES[0];

  return (
    <div style={{ background: 'rgba(139, 92, 246, 0.05)', padding: '1.5rem', borderRadius: '12px', border: '1px solid rgba(139, 92, 246, 0.3)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.8rem', marginBottom: '1rem' }}>
        <h4 style={{ color: '#8b5cf6', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <ImageIcon size={20} /> Cenário da Arena de Batalha
        </h4>

        {/* Alternador de Modo: 2D vs 3D Voxel */}
        <div style={{ display: 'flex', gap: '0.35rem', background: 'rgba(0, 0, 0, 0.4)', padding: '0.25rem', borderRadius: '8px', border: '1px solid var(--border-glass)' }}>
          <button
            type="button"
            onClick={() => {
              p.setQuestArena3D(false);
            }}
            style={{
              padding: '0.4rem 0.85rem',
              borderRadius: '6px',
              border: !is3D ? '1px solid rgba(139, 92, 246, 0.6)' : '1px solid transparent',
              background: !is3D ? 'rgba(139, 92, 246, 0.25)' : 'transparent',
              color: !is3D ? '#c084fc' : 'var(--text-secondary)',
              fontSize: '0.8rem',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              transition: 'all 0.15s ease',
            }}
          >
            <ImageIcon size={15} /> 🖼️ Imagem 2D
          </button>
          <button
            type="button"
            onClick={() => {
              p.setQuestArena3D(true);
              if (!p.questBattleBiome) p.setQuestBattleBiome('plains');
            }}
            style={{
              padding: '0.4rem 0.85rem',
              borderRadius: '6px',
              border: is3D ? '1px solid rgba(45, 212, 191, 0.6)' : '1px solid transparent',
              background: is3D ? 'rgba(45, 212, 191, 0.25)' : 'transparent',
              color: is3D ? '#2dd4bf' : 'var(--text-secondary)',
              fontSize: '0.8rem',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              transition: 'all 0.15s ease',
            }}
          >
            <Box size={15} /> 🧱 Arena 3D Voxel
          </button>
        </div>
      </div>

      <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1.2rem' }}>
        {is3D
          ? 'Escolha em qual bioma 3D estilo Minecraft este desafio será disputado. A arena será gerada proceduralmente em tempo real com iluminação e partículas imersivas.'
          : 'Escolha uma imagem de fundo personalizada para a arena de batalha. Se não selecionar, será usado o fundo padrão.'}
      </p>

      {/* SEÇÃO 3D VOXEL */}
      {is3D ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Banner de Status do Bioma Selecionado */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '1rem',
            padding: '0.85rem 1.2rem',
            borderRadius: '10px',
            background: 'rgba(45, 212, 191, 0.1)',
            border: '1px solid rgba(45, 212, 191, 0.35)',
            flexWrap: 'wrap',
          }}>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '8px',
              background: `radial-gradient(circle at 50% 30%, ${currentBiome.skyColor} 0%, #090d16 100%)`,
              border: `1px solid ${currentBiome.primaryColor}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '2rem',
              flexShrink: 0,
              boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
            }}>
              {currentBiome.icon}
            </div>

            <div style={{ flex: 1, minWidth: '180px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '1rem', fontWeight: '900', color: '#fff' }}>{currentBiome.title}</span>
                <span style={{ fontSize: '0.65rem', fontWeight: '900', background: '#2dd4bf', color: '#000', padding: '1px 6px', borderRadius: '4px' }}>
                  ARENA 3D ATIVA
                </span>
              </div>
              <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {currentBiome.description} • <span style={{ color: currentBiome.primaryColor, fontWeight: 'bold' }}>{currentBiome.ambientDesc}</span>
              </p>
            </div>
          </div>

          {/* Grade de Seleção dos Biomas */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
            gap: '0.75rem',
            marginTop: '0.5rem',
          }}>
            {VOXEL_BIOMES.map((b) => {
              const isSelected = currentBiomeId === b.id;
              return (
                <div
                  key={b.id}
                  onClick={() => p.setQuestBattleBiome(b.id as any)}
                  style={{
                    background: isSelected ? 'rgba(45, 212, 191, 0.16)' : 'rgba(255, 255, 255, 0.03)',
                    border: isSelected ? `2px solid #2dd4bf` : '1px solid var(--border-glass)',
                    borderRadius: '10px',
                    padding: '0.85rem',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.35rem',
                    position: 'relative',
                    transition: 'all 0.15s ease',
                    transform: isSelected ? 'scale(1.02)' : 'none',
                    boxShadow: isSelected ? '0 0 16px rgba(45, 212, 191, 0.25)' : 'none',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '1.6rem' }}>{b.icon}</span>
                    {isSelected ? (
                      <span style={{ fontSize: '0.62rem', background: '#2dd4bf', color: '#000', fontWeight: '900', padding: '2px 6px', borderRadius: '4px' }}>
                        ATIVO
                      </span>
                    ) : (
                      <span style={{ fontSize: '0.6rem', color: 'var(--text-secondary)', background: 'rgba(255,255,255,0.06)', padding: '2px 5px', borderRadius: '4px' }}>
                        3D
                      </span>
                    )}
                  </div>
                  <div style={{ fontWeight: 'bold', fontSize: '0.88rem', color: isSelected ? '#2dd4bf' : 'var(--text-primary)', marginTop: '0.2rem' }}>
                    {b.title}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', lineHeight: '1.25' }}>
                    {b.description}
                  </div>
                  <div style={{ fontSize: '0.65rem', color: b.primaryColor, marginTop: 'auto', paddingTop: '4px', fontWeight: 'bold' }}>
                    ✨ {b.ambientDesc}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* SEÇÃO 2D CLÁSSICA */
        <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* Preview do fundo atual */}
          <div style={{ width: '200px', height: '100px', borderRadius: '8px', border: '1px solid var(--border-glass)', overflow: 'hidden', background: 'var(--bg-dark)', flexShrink: 0 }}>
            {p.questBattleBgUrl ? (
              <div style={{
                width: '100%',
                height: '100%',
                backgroundImage: `url("${getSafeUrl(p.questBattleBgUrl)}")`,
                backgroundSize: `${p.questBattleBgScale * 100}%`,
                backgroundPosition: `${p.questBattleBgPosX}% ${p.questBattleBgPosY}%`,
                backgroundRepeat: 'no-repeat'
              }} />
            ) : (
              <div style={{ width: '100%', height: '100%', background: 'url(/battle_bg.png) center/cover', opacity: 0.5 }} />
            )}
          </div>

          <div style={{ flex: 1, minWidth: '200px', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {/* Botões de ação */}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                onClick={p.onGalleryArena}
                style={{ padding: '0.5rem 1rem', background: 'rgba(245, 158, 11, 0.15)', color: 'var(--gold-primary)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 'bold' }}
              >
                <Search size={16} /> Galeria
              </button>
              <DirectUploadButton
                folder="arena-backgrounds"
                onUploadComplete={(url) => p.setQuestBattleBgUrl(url)}
                buttonStyle={{ padding: '0.5rem 1rem', background: 'rgba(139, 92, 246, 0.2)', color: '#8b5cf6', border: '1px solid rgba(139, 92, 246, 0.3)' }}
              />
              {p.questBattleBgUrl && (
                <button
                  onClick={p.onOpenArenaEditor}
                  style={{ padding: '0.5rem 1rem', background: 'rgba(59, 130, 246, 0.2)', color: 'var(--accent-blue)', border: '1px solid rgba(59, 130, 246, 0.3)', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 'bold' }}
                >
                  <Move size={16} /> Ajustar Posição
                </button>
              )}
              <button
                onClick={() => { p.setQuestBattleBgUrl(''); p.setQuestBattleBgPosX(50); p.setQuestBattleBgPosY(50); p.setQuestBattleBgScale(1.2); p.setQuestBattleBgMoveEnabled(true); p.setQuestBattleBgMoveDirection('diagonal'); p.setQuestBattleBgMoveSpeed(10); p.setQuestBattleBgMoveDuration(30); }}
                style={{ padding: '0.5rem 1rem', background: 'rgba(239, 68, 68, 0.1)', color: 'var(--accent-red)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '8px', cursor: 'pointer', fontSize: '0.85rem' }}
              >
                Usar Padrão
              </button>
            </div>

            {/* Position Info */}
            {p.questBattleBgUrl && (p.questBattleBgPosX !== 50 || p.questBattleBgPosY !== 50 || p.questBattleBgScale !== 1.2) && (
              <div style={{
                display: 'flex', gap: '1rem',
                background: 'rgba(59, 130, 246, 0.1)',
                padding: '0.5rem 0.75rem',
                borderRadius: '6px',
                fontSize: '0.75rem',
                color: 'var(--accent-blue)'
              }}>
                <span>X: {p.questBattleBgPosX.toFixed(0)}%</span>
                <span>Y: {p.questBattleBgPosY.toFixed(0)}%</span>
                <span>Zoom: {p.questBattleBgScale.toFixed(2)}x</span>
              </div>
            )}

            {/* Input manual de URL */}
            <input
              type="text"
              value={p.questBattleBgUrl}
              onChange={e => p.setQuestBattleBgUrl(e.target.value)}
              placeholder="Ou cole a URL da imagem aqui..."
              style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit', fontSize: '0.85rem' }}
            />
          </div>
        </div>
      )}

      {/* SEÇÃO DA MÚSICA DA BATALHA */}
      <hr style={{ borderColor: 'rgba(255, 255, 255, 0.1)', margin: '1.5rem 0' }} />
      <h4 style={{ color: 'var(--gold-primary)', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Volume2 size={20} /> Música Ambiente da Batalha (Opcional)
      </h4>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>
        Escolha uma música do banco de áudio para tocar durante a batalha. Defina o volume.
      </p>
      <div style={{ maxWidth: '520px' }}>
        <SoundField label="Música da Batalha" value={p.questBattleMusicUrl} onChange={p.setQuestBattleMusicUrl} categoryFilter="music" placeholder="URL da música..." volume={p.questBattleMusicVolume ?? 0.5} />
        <div>
          <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Volume da música: {Math.round((p.questBattleMusicVolume ?? 0.5) * 100)}%</label>
          <input type="range" min="0" max="1" step="0.05" value={p.questBattleMusicVolume ?? 0.5} onChange={e => p.setQuestBattleMusicVolume(parseFloat(e.target.value))} style={{ width: '100%', accentColor: 'var(--gold-primary)' }} />
        </div>
      </div>

      {/* SEÇÃO DO CENÁRIO DO PÓDIO */}
      <hr style={{ borderColor: 'rgba(255, 255, 255, 0.1)', margin: '1.5rem 0' }} />

      <h4 style={{ color: 'var(--gold-primary)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Trophy size={20} /> Fundo do Pódio dos Campeões
      </h4>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>
        Escolha uma imagem de fundo para a consagração dos vencedores e pódio no Modo Ao Vivo. Fica incrível com as explosões de fogos!
      </p>

      <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {/* Preview do fundo do pódio atual */}
        <div style={{ width: '200px', height: '100px', borderRadius: '8px', border: '1px solid var(--border-glass)', overflow: 'hidden', background: 'var(--bg-dark)', flexShrink: 0 }}>
          {p.questPodiumBgUrl ? (
            <div style={{
              width: '100%',
              height: '100%',
              backgroundImage: `url(${p.questPodiumBgUrl})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              backgroundRepeat: 'no-repeat'
            }} />
          ) : (
            <div style={{ width: '100%', height: '100%', background: 'radial-gradient(ellipse at center, rgba(30, 27, 75, 0.9) 0%, rgba(10, 10, 20, 0.98) 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: '0.75rem', fontWeight: 'bold' }}>
              Fundo Padrão Cósmico
            </div>
          )}
        </div>

        <div style={{ flex: 1, minWidth: '200px', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {/* Botões de ação */}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {p.onGalleryPodium && (
              <button
                onClick={p.onGalleryPodium}
                style={{ padding: '0.5rem 1rem', background: 'rgba(245, 158, 11, 0.15)', color: 'var(--gold-primary)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 'bold' }}
              >
                <Search size={16} /> Galeria
              </button>
            )}
            <DirectUploadButton
              folder="podium-backgrounds"
              onUploadComplete={(url) => p.setQuestPodiumBgUrl && p.setQuestPodiumBgUrl(url)}
              buttonStyle={{ padding: '0.5rem 1rem', background: 'rgba(245, 158, 11, 0.2)', color: 'var(--gold-primary)', border: '1px solid rgba(245, 158, 11, 0.3)' }}
            />
            {p.questPodiumBgUrl && (
              <button
                onClick={() => p.setQuestPodiumBgUrl && p.setQuestPodiumBgUrl('')}
                style={{ padding: '0.5rem 1rem', background: 'rgba(239, 68, 68, 0.1)', color: 'var(--accent-red)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '8px', cursor: 'pointer', fontSize: '0.85rem' }}
              >
                Usar Padrão
              </button>
            )}
          </div>

          {/* Input manual de URL */}
          <input
            type="text"
            value={p.questPodiumBgUrl || ''}
            onChange={e => p.setQuestPodiumBgUrl && p.setQuestPodiumBgUrl(e.target.value)}
            placeholder="Ou cole a URL da imagem do pódio aqui..."
            style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit', fontSize: '0.85rem' }}
          />
        </div>
      </div>
    </div>
  );
}

function MapTab(p: QuestConfigModalProps) {
  const [scenarios, setScenarios] = useState<any[]>([]);
  const [testOpen, setTestOpen] = useState(false);

  useEffect(() => {
    let q = supabase.from('scenarios').select('*').order('created_at', { ascending: true });
    Promise.resolve(q).then(({ data }) => setScenarios(((data as any[]) || []).map(r => ({ id: r.id, name: r.name || 'Sem nome', config: r.config || {}, theme: r.theme || 'plains' })))).catch(() => {});
  }, []);

  const mc = p.questMapConfig || { mode: 'none' as const, scenarioId: '', monsters: [], bossId: '' };
  const setMC = (patch: any) => p.setQuestMapConfig({ ...mc, ...patch });
  const selectedGameMode: MissionGameMode = (mc as any).gameMode || 'rpg';

  const buildPreviewConfig = () => {
    if (mc.mode === 'scenario') {
      const sc = scenarios.find(s => s.id === mc.scenarioId);
      return sc?.config || {};
    }
    return {
      monsterConfig: {
        monsters: Array.isArray(mc.monsters) ? mc.monsters : [],
        bossMonsterId: mc.bossId || undefined
      },
      cols: 44,
      rows: 16,
      randomizeSize: false,
      wallDensity: 0.28,
      genDoors: 2,
      genRocks: 14,
      genChests: 4,
      genAnimals: 4,
    };
  };
  const previewTheme = mc.mode === 'scenario' ? (scenarios.find(s => s.id === mc.scenarioId)?.theme || 'plains') : 'plains';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      {/* Seletor de Modo de Jogo da Missão */}
      <div style={{ background: 'rgba(251, 191, 36, 0.06)', padding: '1.25rem', borderRadius: '12px', border: '1px solid rgba(251, 191, 36, 0.35)' }}>
        <h4 style={{ color: '#fbbf24', margin: '0 0 0.5rem', fontSize: '1.05rem' }}>
          🎮 Modo de Jogo da Missão
        </h4>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', margin: '0 0 0.9rem' }}>
          Escolha qual experiência o aluno abrirá ao iniciar esta missão (o card da missão exibirá este modo).
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: '0.6rem' }}>
          {(Object.keys(GAME_MODES) as MissionGameMode[]).map(gmKey => {
            const gm = GAME_MODES[gmKey];
            const active = selectedGameMode === gmKey;
            return (
              <button
                key={gmKey}
                type="button"
                onClick={() => setMC({ gameMode: gmKey })}
                style={{
                  padding: '0.7rem 0.85rem',
                  borderRadius: '10px',
                  border: active ? `2px solid ${gm.color}` : '1px solid var(--border-glass)',
                  background: active ? `${gm.color}22` : 'rgba(0,0,0,0.25)',
                  color: active ? '#ffffff' : 'var(--text-secondary)',
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                }}
              >
                <div style={{ fontWeight: 'bold', fontSize: '0.9rem', color: active ? gm.color : 'var(--text-primary)' }}>
                  {gm.badgeIcon} {gm.shortLabel}
                </div>
                <div style={{ fontSize: '0.74rem', lineHeight: 1.3 }}>{gm.description}</div>
              </button>
            );
          })}
        </div>

        {selectedGameMode === 'rubik' && (
          <div style={{ marginTop: '0.85rem', padding: '0.75rem 0.9rem', borderRadius: '10px', background: 'rgba(168,85,247,0.08)', border: '1px solid rgba(168,85,247,0.32)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 'bold', color: '#e9d5ff' }}>
                Tipo de Cubo Mágico da Missão
              </div>
              <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                O aluno verá o tutorial e o desafio exclusivamente para o cubo escolhido aqui.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              {([
                { id: '3x3', label: 'Cubo 3x3' },
                { id: '2x2', label: 'Cubo 2x2' },
                { id: 'pyraminx', label: 'Pyraminx' },
              ] as const).map(cat => {
                const currentCat = mc.rubikCategory || '3x3';
                const active = currentCat === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setMC({ rubikCategory: cat.id })}
                    style={{
                      padding: '0.38rem 0.78rem',
                      borderRadius: '8px',
                      border: `1px solid ${active ? '#a855f7' : 'rgba(255,255,255,0.14)'}`,
                      background: active ? 'rgba(168,85,247,0.28)' : 'rgba(255,255,255,0.04)',
                      color: active ? '#f3e8ff' : '#cbd5e1',
                      fontWeight: 'bold',
                      fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {selectedGameMode === 'board' && (
          <div style={{ marginTop: '0.85rem', padding: '0.75rem 0.9rem', borderRadius: '10px', background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.28)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 'bold', color: '#34d399' }}>
                Número de Participantes (Jogador + Monstros CPU)
              </div>
              <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                Jogador 1 é o aluno; os demais serão o monstro da missão e monstros aleatórios.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              {[2, 3, 4].map(cnt => {
                const currentCount = mc.boardPlayerCount || 4;
                const active = currentCount === cnt;
                return (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setMC({ boardPlayerCount: cnt })}
                    style={{
                      padding: '0.38rem 0.78rem',
                      borderRadius: '8px',
                      border: `1px solid ${active ? '#10b981' : 'rgba(255,255,255,0.14)'}`,
                      background: active ? 'rgba(16,185,129,0.25)' : 'rgba(255,255,255,0.04)',
                      color: active ? '#6ee7b7' : '#cbd5e1',
                      fontWeight: 'bold',
                      fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    {cnt} Jogadores
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div style={{ background: 'rgba(16, 185, 129, 0.05)', padding: '1.5rem', borderRadius: '12px', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
      <h4 style={{ color: '#10b981', margin: '0 0 0.8rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <MapIcon size={20} /> Mapa Explorável da Missão
      </h4>
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>
        Escolha um cenário criado no editor de Cenários OU gere um mapa procedural com os padrões. Use "Testar 3D" para pré-visualizar.
      </p>

      <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        {([{ id: 'none', label: '🚫 Não usar' }, { id: 'scenario', label: '🗺️ Cenário' }, { id: 'procedural', label: '🎲 Procedural (padrão)' }] as const).map(m => {
          const active = (mc.mode || 'none') === m.id;
          return (
            <button key={m.id} type="button" onClick={() => setMC({ mode: m.id })} style={{ padding: '0.5rem 0.9rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 'bold', border: active ? '1px solid #10b981' : '1px solid var(--border-glass)', background: active ? 'rgba(16,185,129,0.2)' : 'transparent', color: active ? '#34d399' : 'var(--text-secondary)' }}>
              {m.label}
            </button>
          );
        })}
      </div>

      {mc.mode === 'scenario' && (
        <div style={{ marginBottom: '1rem' }}>
          <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Cenário (mapa)</label>
          <select style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} value={mc.scenarioId} onChange={e => setMC({ scenarioId: e.target.value })}>
            <option value="">— selecione um cenário —</option>
            {scenarios.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', marginTop: '0.3rem' }}>O mapa usa paredes, portas, loot, chaves, monstros e boss definidos nesse cenário.</div>
        </div>
      )}

      {mc.mode === 'procedural' && (
        <div style={{ marginBottom: '1rem' }}>
          <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Monstros do mapa (padrões do jogo se vazio)</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: '0.8rem' }}>
            {(p.availableMonsters || []).map(m => {
              const on = (mc.monsters || []).includes(m.id);
              return <button key={m.id} type="button" onClick={() => { const cur = mc.monsters || []; setMC({ monsters: on ? cur.filter(x => x !== m.id) : [...cur, m.id] }); }} style={{ padding: '0.3rem 0.55rem', borderRadius: 20, cursor: 'pointer', fontSize: '0.7rem', fontWeight: 700, border: on ? '1px solid #10b981' : '1px solid var(--border-glass)', background: on ? 'rgba(16,185,129,0.25)' : 'rgba(255,255,255,0.04)', color: on ? '#34d399' : 'var(--text-secondary)' }}>{on ? '✓ ' : ''}{m.name}</button>;
            })}
          </div>
          <label style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Boss (célula Fim)</label>
          <select style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} value={mc.bossId} onChange={e => setMC({ bossId: e.target.value })}>
            <option value="">— fallback padrão —</option>
            {(p.availableMonsters || []).map(m => <option key={m.id} value={m.id}>👑 {m.name}</option>)}
          </select>
        </div>
      )}

      {((mc.mode === 'scenario' && !!mc.scenarioId) || mc.mode === 'procedural') && (
        <button type="button" onClick={() => setTestOpen(true)} style={{ padding: '0.55rem 1rem', borderRadius: '8px', cursor: 'pointer', background: 'rgba(16,185,129,0.25)', color: '#34d399', border: '1px solid rgba(16,185,129,0.5)', fontWeight: 'bold' }}>
          ▶️ Testar 3D
        </button>
      )}

      {testOpen && createPortal(
        <div style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 999999, display: 'flex', flexDirection: 'column' }}>
          <MapExplorerPoC onExit={() => setTestOpen(false)} playerMode scenarioConfig={buildPreviewConfig()} scenarioTheme={previewTheme as any} bossOverride={{ name: p.questMonsterName, config: p.questMonsterConfig }} />
        </div>,
        document.body
      )}
    </div>
    </div>
  );
}

function RewardsTab(p: QuestConfigModalProps) {
  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1.5rem', border: '1px solid var(--gold-primary)', borderRadius: '12px', background: 'rgba(251, 191, 36, 0.05)' }}>
        <h3 style={{ fontSize: '1.2rem', color: 'var(--gold-primary)', margin: 0 }}>Drop de Moedas em Combate</h3>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: 0 }}>
          Moedas caem do monstro a cada acerto, e o jogador clica para coletar. Vale quando a economia é "Moedas de Ouro" e "Moedas visíveis nos desafios" está ativa (também nas revisões). O baú e itens grandes só caem na 1ª conclusão.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1rem' }}>
          <div>
            <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Qtd. mínima de moedas</label>
            <input type="number" min="1" value={p.questCombatCoinMin} onChange={e => p.setQuestCombatCoinMin(Math.max(1, parseInt(e.target.value) || 1))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit' }} />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Qtd. máxima de moedas</label>
            <input type="number" min="1" value={p.questCombatCoinMax} onChange={e => p.setQuestCombatCoinMax(Math.max(1, parseInt(e.target.value) || 1))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit' }} />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Valor mín. por moeda</label>
            <input type="number" min="1" value={p.questCombatCoinMinValue} onChange={e => p.setQuestCombatCoinMinValue(Math.max(1, parseInt(e.target.value) || 1))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit' }} />
          </div>
          <div>
            <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Valor máx. por moeda</label>
            <input type="number" min="1" value={p.questCombatCoinMaxValue} onChange={e => p.setQuestCombatCoinMaxValue(Math.max(1, parseInt(e.target.value) || 1))} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'inherit' }} />
          </div>
        </div>
      </div>

      {p.renderChestConfig(
        p.questMode === 'classic' ? 'Baú de Recompensas (Final da Missão)' : 'Baú de Revisão (Final da Missão Normal)',
        'O jogador terá 100% de chance de receber Moedas aleatórias (entre 10% e o valor máximo). Cada item tem uma chance definida por slot (padrão: 50%, 25%, 10%, 5%) que pode ser ajustada abaixo. O próximo slot só é sorteado se o anterior for ganho.',
        p.questChestConfig,
        p.setQuestChestConfig,
        true
      )}

      {p.questMode === 'live' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '2rem', padding: '1.5rem', border: '1px solid var(--gold-primary)', borderRadius: '12px', background: 'rgba(251, 191, 36, 0.05)' }}>
          <h3 style={{ fontSize: '1.5rem', color: 'var(--gold-primary)', margin: 0 }}>Baús de Recompensa (Pódio Ao Vivo)</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', margin: 0 }}>No modo ao vivo, as chances de itens são sempre 100%. Configure um baú para o 1º, 2º e 3º colocado (que será entregue imediatamente no encerramento da batalha).</p>

          {p.renderChestConfig('Baú do 1º Lugar', '', p.questLiveChest1st, p.setQuestLiveChest1st, false)}
          {p.renderChestConfig('Baú do 2º Lugar', '', p.questLiveChest2nd, p.setQuestLiveChest2nd, false)}
          {p.renderChestConfig('Baú do 3º Lugar', '', p.questLiveChest3rd, p.setQuestLiveChest3rd, false)}
        </div>
      )}
    </>
  );
}