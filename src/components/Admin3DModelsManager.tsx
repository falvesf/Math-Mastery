import { useState, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { supabase } from '../lib/supabase';
import { Plus, Trash2, Edit2, Save, X, Box, Globe, Building2, Swords, Package, Coins, Check, Image as ImageIcon, Key, FlaskConical } from 'lucide-react';
import { useDialog } from '../contexts/DialogContext';
import { useTenant } from '../contexts/TenantContext';
import { useAuth } from '../contexts/AuthContext';
import MonsterThumb from './MonsterThumb';
import { getSafeUrl } from '../lib/utils';
import DirectUploadButton from './DirectUploadButton';
import ImageGalleryModal from './ImageGalleryModal';
import AudioBankPicker from './AudioBankPicker';
import { MonsterAttributesEditor, type MonsterAttributesConfig } from './MonsterAttributesEditor';
import ItemSelectDropdown from './ItemSelectDropdown';
import InteractiveModelPreview from './InteractiveModelPreview';
import { playChestAudio } from '../lib/audio';
import { playSound } from '../lib/audioBank';
import { sessionCache, CACHE_KEYS } from '../lib/sessionCache';
import { pickWildAppearance } from '../lib/petCustomization';

export interface Model3D {
  id: string;
  name: string;
  url: string;
  category?: 'skin' | 'chest' | 'coin' | 'door' | 'scenery' | 'animal' | 'key';
  rarity?: string;
  open_url?: string;
  slot_count?: number;
  is_active?: boolean;
  chestScale?: number;
  chestZoom?: number;
  chestOffsetX?: number;
  chestOffsetY?: number;
  chestRotY?: number;
  chestOpenOffsetX?: number;
  chestOpenOffsetY?: number;
  chestSwapSides?: boolean;
  chestAudioUrl?: string;
  chestAudioRate?: number;
  chestAudioStart?: number;
  chestAudioDuration?: number;
  coinSoundUrl?: string;
  /** Cenário: subtipo (tree|bush|flower|rock|water|floor). */
  kind?: string;
  /** Animais/cenário: som. */
  soundUrl?: string;
  /** Animais: falas do balão separadas por ';'. */
  lines?: string;
  /** Escala no mapa (1 = padrão). */
  renderScale?: number;
  /** Altura em blocos (água/chão). */
  renderHeight?: number;
  /** Config dos ANIMAIS (stats, drops, efeitos) — mesmo formato dos monstros. */
  config?: any;
  _isGlobal?: boolean;
}

export type ModelCategory = 'skin' | 'chest' | 'coin' | 'door' | 'scenery' | 'animal' | 'key';

const RARITIES: { value: string; label: string }[] = [
  { value: 'common', label: 'Comum' },
  { value: 'uncommon', label: 'Incomum' },
  { value: 'rare', label: 'Raro' },
  { value: 'epic', label: 'Épico' },
  { value: 'mestre', label: 'Mestre' },
  { value: 'legendary', label: 'Lendário' },
];

const CATEGORY_LABELS: Record<ModelCategory, string> = {
  skin: 'Skins de Monstros e Pets',
  chest: 'Baús de Recompensa',
  coin: 'Moedas',
  door: 'Portas de Calabouço',
  scenery: 'Cenário (árvores, pedras, água, chão)',
  animal: 'Animais (som + falas)',
  key: 'Chaves (Boss / Portas)',
};

const CATEGORY_COLORS: Record<ModelCategory, string> = {
  skin: '#10b981',
  chest: '#f59e0b',
  coin: '#fbbf24',
  door: '#8b5a2b',
  scenery: '#22c55e',
  animal: '#38bdf8',
  key: '#eab308',
};

const SCENERY_KINDS: { value: string; label: string }[] = [
  { value: 'tree', label: '🌳 Árvore' },
  { value: 'bush', label: '🌿 Arbusto' },
  { value: 'flower', label: '🌸 Flor' },
  { value: 'rock', label: '🪨 Pedra/Rocha' },
  { value: 'water', label: '💧 Água (bloco inteiro)' },
  { value: 'floor', label: '🧱 Chão (bloco)' },
  { value: 'mineral', label: '💎 Veio mineral (HP + minério)' },
];
// Temas de cenário (batem com o themeKey do mapa). Vazio no modelo = aparece em TODOS.
const SCENE_THEMES: { value: string; label: string }[] = [
  { value: 'plains', label: '🌱 Planície Verdejante' },
  { value: 'desert', label: '🏜️ Deserto' },
  { value: 'nether', label: '🔥 Nether Vulcânico' },
  { value: 'tundra', label: '❄️ Tundra Congelada' },
  { value: 'end', label: '🌌 O Fim (apocalíptico)' },
];

export default function Admin3DModelsManager({ mode = 'models' }: { mode?: 'models' | 'animalsOnly' } = {}) {
  const { showAlert, showConfirm, showToast } = useDialog();
  const { tenantId, isSuperAdmin } = useTenant();
  const { userData, updateUserDataLocally } = useAuth();
  const [models, setModels] = useState<Model3D[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ModelCategory>(mode === 'animalsOnly' ? 'animal' : 'skin');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState<ModelCategory>(mode === 'animalsOnly' ? 'animal' : 'skin');
  const [rarity, setRarity] = useState<string>('common');
  const [openUrl, setOpenUrl] = useState('');
  const [slotCount, setSlotCount] = useState(4);
  const [isActive, setIsActive] = useState(false);
  const [chestScale, setChestScale] = useState(1);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [previewOffsetX, setPreviewOffsetX] = useState(0);
  const [previewOffsetY, setPreviewOffsetY] = useState(0);
  const [previewRotY, setPreviewRotY] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewOpenOffsetX, setPreviewOpenOffsetX] = useState(0);
  const [previewOpenOffsetY, setPreviewOpenOffsetY] = useState(0);
  const [previewSwapSides, setPreviewSwapSides] = useState(false);
  const [chestAudioUrl, setChestAudioUrl] = useState('');
  const [chestAudioRate, setChestAudioRate] = useState(1);
  const [chestAudioStart, setChestAudioStart] = useState(0);
  const [chestAudioDuration, setChestAudioDuration] = useState(0);
  const [coinSoundUrl, setCoinSoundUrl] = useState('');
  // Cenário / Animais
  const [sceneryKind, setSceneryKind] = useState('tree');
  const [scenerySoundUrl, setScenerySoundUrl] = useState('');
  // Veio mineral (kind='mineral'): HP, defesa, minério que dropa e quantidade.
  const [veinHp, setVeinHp] = useState(800);
  const [veinDef, setVeinDef] = useState(15);
  const [veinItemId, setVeinItemId] = useState('');
  const [veinDropMin, setVeinDropMin] = useState(1);
  const [veinDropMax, setVeinDropMax] = useState(7);
  // Cor do minério (usada no FALLBACK procedural do veio quando não há .glb).
  const [veinColor, setVeinColor] = useState('#7ea6e0');
  // Drop OPCIONAL ao ESGOTAR o veio (item do catálogo + quantidade).
  const [veinDepleteItemId, setVeinDepleteItemId] = useState('');
  const [veinDepleteQty, setVeinDepleteQty] = useState(1);
  // Temas em que o modelo aparece (vazio = todos).
  const [sceneryThemes, setSceneryThemes] = useState<string[]>([]);
  const [animalThemes, setAnimalThemes] = useState<string[]>([]);
  const [animalLines, setAnimalLines] = useState('');
  const [renderScale, setRenderScale] = useState(1);
  const [renderHeight, setRenderHeight] = useState(1);
  // Seletor do BANCO DE SONS (som de cenário/animal).
  const [soundPickerOpen, setSoundPickerOpen] = useState(false);
  const [soundPickerTarget, setSoundPickerTarget] = useState<'scenery' | 'animal' | 'chest' | 'coin' | null>(null);
  // Atributos/drops dos ANIMAIS (reusa o editor de atributos dos monstros).
  const [animalConfig, setAnimalConfig] = useState<MonsterAttributesConfig>({});
  const [storeItems, setStoreItems] = useState<any[]>([]);
  const [galleryTarget, setGalleryTarget] = useState<'url' | 'openUrl' | null>(null);

  const fetchModels = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      // Moldes 3D COMPARTILHADOS entre as escolas → lista TODOS (qualquer tenant) + globais.
      const query = supabase.from('3d_models').select('*');
      const { data: snap, error } = await query;
      if (error) {
        console.error('Supabase fetch error:', error);
        showAlert(`Erro do Supabase: ${error.message}`);
      } else if (snap) {
        setModels((snap as any[]).map((m: any) => ({
          ...m,
          category: m.category || 'skin',
          rarity: m.rarity || undefined,
          open_url: m.open_url || undefined,
          slot_count: m.slot_count ?? 4,
          is_active: m.is_active ?? false,
          chestScale: m.chest_scale ?? 1,
          chestZoom: m.chest_zoom ?? 1,
          chestOffsetX: m.chest_offset_x ?? 0,
          chestOffsetY: m.chest_offset_y ?? 0,
          chestRotY: m.chest_rot_y ?? 0,
          chestOpenOffsetX: m.chest_open_offset_x ?? 0,
          chestOpenOffsetY: m.chest_open_offset_y ?? 0,
          chestSwapSides: m.chest_swap_sides ?? false,
          chestAudioUrl: m.chest_audio_url || '',
          chestAudioRate: m.chest_audio_rate ?? 1,
          chestAudioStart: m.chest_audio_start ?? 0,
          chestAudioDuration: m.chest_audio_duration ?? 0,
          coinSoundUrl: m.coin_sound_url || '',
          kind: m.kind || undefined,
          soundUrl: m.sound_url || '',
          lines: m.lines || '',
          renderScale: m.render_scale ?? 1,
          renderHeight: m.render_height ?? 1,
          config: m.config || undefined,
          _isGlobal: m.is_global ?? false,
        })));
      }
    } catch (e: any) {
      console.error(e);
      showAlert(`Erro ao buscar modelos 3D: ${e.message}`);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchModels();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  // Catálogo de itens (store_items) para o editor de DROPS dos animais.
  useEffect(() => {
    Promise.resolve(supabase.from('store_items').select('*')).then(({ data }) => {
      setStoreItems(((data as any[]) || []).map(r => ({
        id: r.id,
        itemTitle: r.name || r.data?.title || r.id,
        imageUrl: r.data?.imageUrl || r.data?.itemImageUrl || '',
        avatarPart: r.data?.avatarPart,
        type: r.data?.type,
        rarity: r.data?.rarity,
        gameEffect: r.data?.gameEffect || 'none',
      })));
    }).catch(() => {});
  }, []);
  // Itens com poder "Quebrar / Triturar no Ferreiro" (material bruto) — usados nos veios minerais.
  const rawMaterialOptions = storeItems
    .filter((it: any) => it.gameEffect === 'break_item')
    .map((it: any) => ({ id: it.id, title: it.itemTitle, imageUrl: it.imageUrl, rarity: it.rarity }));

  const filteredModels = models.filter(m => (m.category || 'skin') === activeTab);

  const handleOpenModal = (model?: Model3D) => {
    if (model) {
      setEditingId(model.id);
      setName(model.name);
      setUrl(model.url);
      setCategory((model.category || 'skin') as ModelCategory);
      setRarity(model.rarity || 'common');
      setOpenUrl(model.open_url || '');
      setSlotCount(model.slot_count ?? 4);
      setIsActive(model.is_active ?? false);
      setChestScale(model.chestScale ?? 1);
      setPreviewZoom(model.chestZoom ?? 1);
      setPreviewOffsetX(model.chestOffsetX ?? 0);
      setPreviewOffsetY(model.chestOffsetY ?? 0);
      setPreviewRotY(model.chestRotY ?? 0);
      setPreviewOpenOffsetX(model.chestOpenOffsetX ?? 0);
      setPreviewOpenOffsetY(model.chestOpenOffsetY ?? 0);
      setPreviewSwapSides(model.chestSwapSides ?? false);
      setChestAudioUrl(model.chestAudioUrl || '');
      setChestAudioRate(model.chestAudioRate ?? 1);
      setChestAudioStart(model.chestAudioStart ?? 0);
      setChestAudioDuration(model.chestAudioDuration ?? 0);
      setCoinSoundUrl(model.coinSoundUrl || '');
      setSceneryKind(model.kind || 'tree');
      setScenerySoundUrl(model.soundUrl || '');
      setAnimalLines(model.lines || '');
      setRenderScale(model.renderScale ?? 1);
      setRenderHeight(model.renderHeight ?? 1);
      setAnimalConfig((model as any).config || {});
      {
        const vc = (model as any).config || {};
        setVeinHp(Number(vc.veinHp) || 800);
        setVeinDef(Number(vc.veinDef) || 15);
        setVeinItemId(String(vc.veinItemId || ''));
        setVeinDropMin(Number(vc.veinDropMin) || 1);
        setVeinDropMax(Number(vc.veinDropMax) || 7);
        setVeinDepleteItemId(String(vc.veinDepleteItemId || ''));
        setVeinDepleteQty(Number(vc.veinDepleteQty) || 1);
        setVeinColor(String(vc.veinColor || '#7ea6e0'));
        setSceneryThemes(Array.isArray(vc.themes) ? vc.themes : []);
        setAnimalThemes(Array.isArray(vc.themes) ? vc.themes : []);
      }
    } else {
      setEditingId(null);
      setName('');
      setUrl('');
      setCategory(activeTab);
      setRarity('common');
      setOpenUrl('');
      setSlotCount(4);
      setIsActive(false);
      setChestScale(1);
      setPreviewZoom(1);
      setPreviewOffsetX(0);
      setPreviewOffsetY(0);
      setPreviewRotY(0);
      setPreviewOpenOffsetX(0);
      setPreviewOpenOffsetY(0);
      setPreviewSwapSides(false);
      setChestAudioUrl('');
      setChestAudioRate(1);
      setChestAudioStart(0);
      setChestAudioDuration(0);
      setCoinSoundUrl('');
      setSceneryKind('tree');
      setScenerySoundUrl('');
      setAnimalLines('');
      setRenderScale(1);
      setRenderHeight(1);
      setAnimalConfig({});
      setVeinHp(800); setVeinDef(15); setVeinItemId(''); setVeinDropMin(1); setVeinDropMax(7); setVeinDepleteItemId(''); setVeinDepleteQty(1); setVeinColor('#7ea6e0');
      setSceneryThemes([]); setAnimalThemes([]);
    }
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    // Cenário (incl. veio mineral) pode ser PROCEDURAL (sem URL) — usa o fallback do jogo.
    const urlOptional = category === 'scenery';
    if (!name.trim() || (!urlOptional && !url.trim())) {
      showAlert('Preencha o nome' + (urlOptional ? '' : ' e a URL do modelo (.glb, .gltf, .png).'));
      return;
    }

    const urlLower = url.toLowerCase();
    const isGlbOrGltf = urlLower.includes('.glb') || urlLower.includes('.gltf') || url.startsWith('data:');
    const isImage = urlLower.includes('.png') || urlLower.includes('.jpg') || urlLower.includes('.jpeg') || urlLower.includes('.webp') || url.startsWith('data:image/');

    if (url.trim() && !isGlbOrGltf && !isImage) {
      const confirm = await showConfirm(
        'A URL não parece conter .glb/.gltf ou uma imagem (.png/.jpg). Você tem certeza que é um modelo válido? Deseja salvar mesmo assim?'
      );
      if (!confirm) return;
    }

    try {
      const data: any = {
        name: name.trim(),
        url: url.trim(),
        category,
        tenant_id: tenantId || null,
        is_global: false,
      };

      if (category === 'chest') {
        data.rarity = rarity || null;
        data.open_url = openUrl.trim() || null;
        data.slot_count = Math.max(1, Math.min(10, slotCount || 4));
        data.chest_scale = Math.max(0.5, Math.min(5, chestScale || 1));
        data.chest_zoom = Math.max(0.1, Math.min(5, previewZoom || 1));
        data.chest_offset_x = previewOffsetX || 0;
        data.chest_offset_y = previewOffsetY || 0;
        data.chest_rot_y = previewRotY || 0;
        data.chest_open_offset_x = previewOpenOffsetX || 0;
        data.chest_open_offset_y = previewOpenOffsetY || 0;
        data.chest_swap_sides = previewSwapSides;
        data.chest_audio_url = chestAudioUrl.trim() || null;
        data.chest_audio_rate = Math.max(0.25, Math.min(3, chestAudioRate || 1));
        data.chest_audio_start = Math.max(0, chestAudioStart || 0);
        data.chest_audio_duration = Math.max(0, chestAudioDuration || 0);
        data.is_active = isActive;
        if (isActive) {
          // Só um baú padrão por tenant (ou global quando sem tenant)
          if (tenantId) {
            await supabase.from('3d_models').update({ is_active: false }).eq('category', 'chest').eq('tenant_id', tenantId);
          } else {
            await supabase.from('3d_models').update({ is_active: false }).eq('category', 'chest').is('tenant_id', null);
          }
        }
      } else if (category === 'coin') {
        data.open_url = openUrl.trim() || null;
        data.coin_sound_url = coinSoundUrl.trim() || null;
        data.is_active = isActive;
        if (isActive) {
          if (tenantId) {
            await supabase.from('3d_models').update({ is_active: false }).eq('category', 'coin').eq('tenant_id', tenantId);
          } else {
            await supabase.from('3d_models').update({ is_active: false }).eq('category', 'coin').is('tenant_id', null);
          }
          await supabase.from('3d_models').update({ is_active: false }).eq('category', 'coin').is('tenant_id', null);
        }
      } else if (category === 'door') {
        data.open_url = openUrl.trim() || null;
        data.is_active = isActive;
        if (isActive) {
          if (tenantId) {
            await supabase.from('3d_models').update({ is_active: false }).eq('category', 'door').eq('tenant_id', tenantId);
          } else {
            await supabase.from('3d_models').update({ is_active: false }).eq('category', 'door').is('tenant_id', null);
          }
        }
      } else if (category === 'scenery') {
        data.kind = sceneryKind || 'tree';
        data.render_scale = Math.max(0.1, Math.min(10, renderScale || 1));
        data.render_height = Math.max(0.1, Math.min(8, renderHeight || 1));
        data.sound_url = scenerySoundUrl.trim() || null;
        data.is_active = false;
        // Temas + (se veio mineral) HP/defesa/minério no config (lidos pelo mapa).
        data.config = {
          ...(sceneryKind === 'mineral' ? {
            veinHp: Math.max(1, veinHp || 800),
            veinDef: Math.max(1, veinDef || 15),
            veinItemId: veinItemId.trim(),
            veinDropMin: Math.max(1, veinDropMin || 1),
            veinDropMax: Math.max(1, veinDropMax || 7),
            veinDepleteItemId: veinDepleteItemId.trim() || '',
            veinDepleteQty: Math.max(1, veinDepleteQty || 1),
            veinColor: veinColor || '#7ea6e0',
          } : {}),
          themes: sceneryThemes,
        };
      } else if (category === 'animal') {
        data.sound_url = scenerySoundUrl.trim() || null;
        data.lines = animalLines.trim() || null;
        data.render_scale = Math.max(0.1, Math.min(10, renderScale || 1));
        data.config = { ...(animalConfig || {}), themes: animalThemes };
        data.is_active = false;
      }

      if (editingId) {
        const editingModel = models.find(m => m.id === editingId);
        if (editingModel?._isGlobal && !isSuperAdmin) {
          showAlert('Modelos globais só podem ser editados pelo superadmin.');
          return;
        }
        const { error: updateError } = await supabase.from('3d_models').update(data).eq('id', editingId);
        if (updateError) {
          console.error('Erro ao atualizar modelo:', updateError);
          if ((updateError.message || '').includes('category') || (updateError.message || '').includes('does not exist')) {
            showAlert('Faltam colunas novas na tabela 3d_models. Rode o migration_3d_models_categories.sql no Supabase.');
          } else {
            showAlert(`Erro ao atualizar o modelo: ${updateError.message}`);
          }
          return;
        }
        showAlert('Modelo atualizado com sucesso!');
      } else {
        const { error: insertError } = await supabase.from('3d_models').insert({ id: uuidv4(), ...data });
        if (insertError) {
          console.error('Erro ao inserir modelo:', insertError);
          if ((insertError.message || '').includes('category') || (insertError.message || '').includes('does not exist')) {
            showAlert('Faltam colunas novas na tabela 3d_models. Rode o migration_3d_models_categories.sql no Supabase.');
          } else {
            showAlert(`Erro ao salvar o modelo: ${insertError.message}`);
          }
          return;
        }
        showAlert('Modelo adicionado com sucesso!');
      }
      sessionCache.invalidate(CACHE_KEYS.models3d());
      if (tenantId) sessionCache.invalidate(CACHE_KEYS.models3d(tenantId));
      window.dispatchEvent(new CustomEvent('models3d-changed'));
      setIsModalOpen(false);
      fetchModels(false);
    } catch (e) {
      console.error(e);
      showAlert('Erro ao salvar o modelo.');
    }
  };

  const handleDelete = async (id: string) => {
    if (await showConfirm('Deseja realmente excluir este modelo 3D? Ele deixará de funcionar nas skins que o utilizam.')) {
      try {
        const model = models.find(m => m.id === id);
        if (model?._isGlobal && !isSuperAdmin) {
          showAlert('Modelos globais só podem ser excluídos pelo superadmin.');
          return;
        }
        await supabase.from('3d_models').delete().eq('id', id);
        // Remove o vínculo das skins pré-definidas que apontavam para este molde,
        // para não ficarem órfãs (baseModelId inexistente → nada renderiza).
        await supabase.from('preset_skins').update({ baseModelId: null }).eq('baseModelId', id);
        sessionCache.invalidate(CACHE_KEYS.models3d());
        sessionCache.invalidate(CACHE_KEYS.presetSkins(tenantId));
        window.dispatchEvent(new CustomEvent('models3d-changed'));
        showAlert('Modelo excluído com sucesso!');
        fetchModels(false);
      } catch (e) {
        console.error(e);
        showAlert('Erro ao excluir modelo.');
      }
    }
  };

  const handleActivateCoin = async (model: Model3D) => {
    if (model._isGlobal && !isSuperAdmin) {
      showAlert('Modelos globais só podem ser editados pelo superadmin.');
      return;
    }
    try {
      const { error: e1 } = tenantId
          ? await supabase.from('3d_models').update({ is_active: false }).eq('category', 'coin').eq('tenant_id', tenantId)
          : await supabase.from('3d_models').update({ is_active: false }).eq('category', 'coin').is('tenant_id', null);
      const { error: e2 } = await supabase.from('3d_models').update({ is_active: false }).eq('category', 'coin').is('tenant_id', null);
      const { error: e3 } = await supabase.from('3d_models').update({ is_active: true }).eq('id', model.id);
      const err = e1 || e2 || e3;
      if (err) {
        console.error('Erro ao ativar moeda:', err);
        if ((err.message || '').includes('category') || (err.message || '').includes('does not exist')) {
          showAlert('Faltam colunas novas na tabela 3d_models. Rode o migration_3d_models_categories.sql no Supabase.');
        } else {
          showAlert(`Erro ao ativar moeda: ${err.message}`);
        }
        return;
      }
      sessionCache.invalidate(CACHE_KEYS.models3d());
      if (tenantId) sessionCache.invalidate(CACHE_KEYS.models3d(tenantId));
      window.dispatchEvent(new CustomEvent('models3d-changed'));
      fetchModels(false);
      showAlert(`Moeda "${model.name}" ativada!`);
    } catch (e) {
      console.error(e);
      showAlert('Erro ao ativar moeda.');
    }
  };

  const handleActivateChest = async (model: Model3D) => {
    if (model._isGlobal && !isSuperAdmin) {
      showAlert('Modelos globais só podem ser editados pelo superadmin.');
      return;
    }
    try {
      const { error: e1 } = tenantId
          ? await supabase.from('3d_models').update({ is_active: false }).eq('category', 'chest').eq('tenant_id', tenantId)
          : await supabase.from('3d_models').update({ is_active: false }).eq('category', 'chest').is('tenant_id', null);
      const { error: e2 } = await supabase.from('3d_models').update({ is_active: true }).eq('id', model.id);
      const err = e1 || e2;
      if (err) {
        console.error('Erro ao definir baú padrão:', err);
        if ((err.message || '').includes('category') || (err.message || '').includes('does not exist')) {
          showAlert('Faltam colunas novas na tabela 3d_models. Rode o migration_3d_models_categories.sql no Supabase.');
        } else {
          showAlert(`Erro ao definir baú padrão: ${err.message}`);
        }
        return;
      }
      sessionCache.invalidate(CACHE_KEYS.models3d());
      if (tenantId) sessionCache.invalidate(CACHE_KEYS.models3d(tenantId));
      window.dispatchEvent(new CustomEvent('models3d-changed'));
      fetchModels(false);
      showAlert(`Baú "${model.name}" definido como padrão!`);
    } catch (e) {
      console.error(e);
      showAlert('Erro ao definir baú padrão.');
    }
  };

  const handleActivateDoor = async (model: Model3D) => {
    if (model._isGlobal && !isSuperAdmin) {
      showAlert('Modelos globais só podem ser editados pelo superadmin.');
      return;
    }
    try {
      const { error: e1 } = tenantId
        ? await supabase.from('3d_models').update({ is_active: false }).eq('category', 'door').eq('tenant_id', tenantId)
        : await supabase.from('3d_models').update({ is_active: false }).eq('category', 'door').is('tenant_id', null);
      const { error: e2 } = await supabase.from('3d_models').update({ is_active: true }).eq('id', model.id);
      const err = e1 || e2;
      if (err) {
        console.error('Erro ao definir porta padrão:', err);
        if ((err.message || '').includes('category') || (err.message || '').includes('does not exist')) {
          showAlert('Faltam colunas novas na tabela 3d_models. Rode o migration_3d_models_categories.sql no Supabase.');
        } else {
          showAlert(`Erro ao definir porta padrão: ${err.message}`);
        }
        return;
      }
      sessionCache.invalidate(CACHE_KEYS.models3d());
      if (tenantId) sessionCache.invalidate(CACHE_KEYS.models3d(tenantId));
      window.dispatchEvent(new CustomEvent('models3d-changed'));
      fetchModels(false);
      showAlert(`Porta "${model.name}" definida como padrão!`);
    } catch (e) {
      console.error(e);
      showAlert('Erro ao definir porta padrão.');
    }
  };

  const handleTestAnimalInMyRanch = async (model: Model3D) => {
    if (!userData?.uid) return;
    try {
      // 1. Garante que o rancho do admin esteja desbloqueado
      if (!userData.ranchUnlocked) {
        await supabase.from('users').update({ ranch_unlocked: true }).eq('id', userData.uid);
        updateUserDataLocally({ ranchUnlocked: true });
      }
      // 2. Garante os 3 itens básicos do rancho para poder cuidar do pet
      const { data: existingRanch } = await supabase
        .from('ranch_items')
        .select('kind')
        .eq('student_id', userData.uid);
      const existingKinds = new Set(((existingRanch as any[]) || []).map(r => String(r.kind)));
      const basics = [
        { kind: 'food_trough', name: 'Cocho de Comida' },
        { kind: 'water_trough', name: 'Cocho de Água' },
        { kind: 'hay', name: 'Palha' },
      ];
      for (const b of basics) {
        if (!existingKinds.has(b.kind)) {
          await supabase.from('ranch_items').insert({
            student_id: userData.uid,
            tenant_id: tenantId || null,
            kind: b.kind,
            name: b.name,
          });
        }
      }
      // 3. Insere o pet diretamente no rancho do administrador
      const st = model.config?.stats || {};
      const stats = {
        hp: Math.round(Number(st.hp) || 100),
        attack: Math.round(Number(st.attack) || 12),
        defense: Math.round(Number(st.defense) || 6),
        evasion: Math.round(Number(st.evasion) || 5),
        critChance: Math.round(Number(st.critChance) || 5),
        speed: Number(model.config?.moveSpeed) || 1,
        attackSpeed: 1,
        appearance: pickWildAppearance(),
      };
      const { error: petErr } = await supabase.from('pets').insert({
        student_id: userData.uid,
        tenant_id: tenantId || null,
        animal_model_id: model.id,
        species_name: model.name,
        name: model.name,
        level: 1,
        xp: 0,
        relationship: 2,
        hunger: 100,
        thirst: 100,
        interaction: 100,
        training: 0,
        state: 'ranch',
        equipped: false,
        stats,
        history: [{ at: new Date().toISOString(), type: 'record', text: `Adicionado ao rancho para teste do administrador (${model.name}).` }],
      });
      if (petErr) {
        showToast(`Erro ao adicionar pet de teste: ${petErr.message}`, 'error');
        return;
      }
      window.dispatchEvent(new CustomEvent('pets-changed'));
      showToast(`🐾 "${model.name}" adicionado ao seu Rancho! Acesse Meu Perfil → Meu Rancho para testar.`, 'success');
    } catch (e: any) {
      showToast(`Erro ao testar pet: ${e?.message || 'falha inesperada'}`, 'error');
    }
  };

  const handleActivateKey = async (model: Model3D) => {
    if (model._isGlobal && !isSuperAdmin) {
      showAlert('Modelos globais só podem ser editados pelo superadmin.');
      return;
    }
    try {
      const { error: e1 } = tenantId
        ? await supabase.from('3d_models').update({ is_active: false }).eq('category', 'key').eq('tenant_id', tenantId)
        : await supabase.from('3d_models').update({ is_active: false }).eq('category', 'key').is('tenant_id', null);
      const { error: e2 } = await supabase.from('3d_models').update({ is_active: true }).eq('id', model.id);
      const err = e1 || e2;
      if (err) {
        console.error('Erro ao definir chave padrão:', err);
        showAlert(`Erro ao definir chave padrão: ${err.message}`);
        return;
      }
      sessionCache.invalidate(CACHE_KEYS.models3d());
      if (tenantId) sessionCache.invalidate(CACHE_KEYS.models3d(tenantId));
      window.dispatchEvent(new CustomEvent('models3d-changed'));
      fetchModels(false);
      showAlert(`Chave "${model.name}" definida como padrão para drops de boss e portas!`);
    } catch (e) {
      console.error(e);
      showAlert('Erro ao definir chave padrão.');
    }
  };

  const renderIcon = (cat: ModelCategory) => {
    switch (cat) {
      case 'chest': return <Package size={24} color="#f59e0b" />;
      case 'coin': return <Coins size={24} color="#fbbf24" />;
      case 'door': return <Box size={24} color="#8b5a2b" />;
      case 'key': return <Key size={24} color="#eab308" />;
      default: return <Box size={24} color="#10b981" />;
    }
  };

  const renderRarityBadge = (model: Model3D) => {
    if (model.category !== 'chest' || !model.rarity) return null;
    const rarityColors: Record<string, string> = {
      common: '#9ca3af',
      uncommon: '#4ade80',
      rare: '#60a5fa',
      epic: '#c084fc',
      mestre: '#ef4444',
      legendary: '#fbbf24',
    };
    return (
      <span style={{ fontSize: '0.7rem', padding: '0.15rem 0.5rem', borderRadius: '999px', background: 'rgba(0,0,0,0.4)', color: rarityColors[model.rarity] || '#9ca3af', border: `1px solid ${rarityColors[model.rarity] || '#9ca3af'}`, textTransform: 'capitalize' }}>
        {model.rarity}
      </span>
    );
  };

  return (
    <div style={{ background: 'var(--bg-card)', padding: '1.5rem', borderRadius: '12px', border: '1px solid var(--border-color)', marginTop: mode === 'animalsOnly' ? '0' : '2rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h3 style={{ fontSize: '1.25rem', fontWeight: 'bold', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Box size={20} color="var(--accent-primary)" /> {mode === 'animalsOnly' ? 'Animais Domesticáveis (3D, Som, Falas & Rações)' : 'Moldes 3D Customizados'}
          </h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            {mode === 'animalsOnly'
              ? 'Cadastre e edite os animais que vagam pelos cenários (ex: Porco, Ovelha), com som, falas, rações favoritas e drops.'
              : 'Cadastre moldes (.glb) para skins, baús de recompensa e moedas de batalha. Moldes globais (🌐) são somente leitura.'}
          </p>
        </div>
        <button onClick={() => handleOpenModal()} className="btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Plus size={18} /> {mode === 'animalsOnly' ? 'Novo Animal' : 'Novo Molde'}
        </button>
      </div>

      {/* Tabs de categoria (ocultas no modo exclusivo de Animais/Pets; "animal" fica apenas na guia Pets) */}
      {mode !== 'animalsOnly' && (
        <div style={{ display: 'flex', gap: '1rem', borderBottom: '1px solid var(--border-glass)', paddingBottom: '0.75rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
          {(Object.keys(CATEGORY_LABELS) as ModelCategory[]).filter(cat => cat !== 'animal').map(cat => {
            const color = CATEGORY_COLORS[cat];
            return (
              <button
                key={cat}
                onClick={() => { setActiveTab(cat); setCategory(cat); }}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  padding: '0.5rem 1.25rem', borderRadius: '8px',
                  color: activeTab === cat ? color : 'var(--text-secondary)',
                  backgroundColor: activeTab === cat ? `${color}1a` : 'transparent',
                  fontWeight: activeTab === cat ? 'bold' : 'normal',
                  display: 'flex', alignItems: 'center', gap: '0.5rem',
                  transition: 'all 0.2s'
                }}
              >
                {cat === 'skin' ? <Swords size={16} /> : cat === 'chest' ? <Package size={16} /> : cat === 'coin' ? <Coins size={16} /> : cat === 'key' ? <Key size={16} /> : <Box size={16} />}
                {CATEGORY_LABELS[cat]}
              </button>
            );
          })}
        </div>
      )}

      {isModalOpen ? (
        <div style={{ background: 'var(--bg-main)', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-color)', marginTop: '1rem' }}>
          <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-card)' }}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 'bold', margin: 0 }}>{editingId ? 'Editar Molde' : 'Novo Molde'}</h2>
            <button onClick={() => setIsModalOpen(false)} style={{ color: 'var(--text-secondary)', cursor: 'pointer', background: 'none', border: 'none' }}>
              <X size={24} />
            </button>
          </div>
          
          <div style={{ padding: '1.5rem' }}>
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Categoria</label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value as ModelCategory)}
                style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
              >
                {(Object.keys(CATEGORY_LABELS) as ModelCategory[]).map(cat => (
                  <option key={cat} value={cat}>{CATEGORY_LABELS[cat]}</option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Nome do Molde</label>
              <input 
                type="text" 
                value={name} 
                onChange={e => setName(e.target.value)} 
                placeholder={category === 'chest' ? "Ex: Baú Lendário" : category === 'coin' ? "Ex: Moeda de Ouro" : category === 'key' ? "Ex: Chave Mestra Dourada" : "Ex: Iron Golem"} 
                style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} 
              />
            </div>
            
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                URL do Modelo ({category === 'skin' ? '.glb' : '.glb ou .png'})
              </label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input 
                  type="text" 
                  value={url} 
                  onChange={e => setUrl(e.target.value)} 
                  placeholder={category === 'skin' ? "https://meusite.com/golem.glb" : category === 'chest' ? "https://meusite.com/baú_fechado.png" : category === 'key' ? "https://meusite.com/chave.glb" : "https://meusite.com/moeda.png"} 
                  style={{ flex: 1, padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} 
                />
                <DirectUploadButton 
                  onUploadComplete={setUrl} 
                  folder={category === 'skin' ? '3d_models' : category === 'chest' ? 'chests' : category === 'door' ? 'doors' : category === 'key' ? 'keys' : category === 'scenery' ? 'scenery' : category === 'animal' ? 'animals' : 'coins'} 
                  accept={category === 'skin' ? '.glb,.gltf' : '.glb,.gltf,.png,.jpg,.jpeg,.webp'}
                />
                <button
                  onClick={() => setGalleryTarget('url')}
                  title="Escolher imagem da galeria"
                  style={{
                    background: 'rgba(139, 92, 246, 0.2)',
                    color: '#a78bfa',
                    border: '1px solid rgba(139, 92, 246, 0.4)',
                    borderRadius: '8px',
                    padding: '0 1rem',
                    cursor: 'pointer',
                    fontWeight: 'bold',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    fontSize: '0.8rem',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <ImageIcon size={18} /> Galeria
                </button>
              </div>
            </div>

            {(category === 'chest' || category === 'coin') && (
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                  URL do Modelo Aberto ({category === 'chest' ? 'baú aberto' : 'moeda animada'} — .png opcional)
                </label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input 
                    type="text" 
                    value={openUrl} 
                    onChange={e => setOpenUrl(e.target.value)} 
                    placeholder={category === 'chest' ? "https://meusite.com/baú_aberto.png" : "https://meusite.com/moeda_aberta.png"} 
                    style={{ flex: 1, padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} 
                  />
                  <DirectUploadButton 
                    onUploadComplete={setOpenUrl} 
                    folder={category === 'chest' ? 'chests' : 'coins'} 
                    accept=".png,.jpg,.jpeg,.webp"
                  />
                  <button
                    onClick={() => setGalleryTarget('openUrl')}
                    title="Escolher imagem da galeria"
                    style={{
                      background: 'rgba(139, 92, 246, 0.2)',
                      color: '#a78bfa',
                      border: '1px solid rgba(139, 92, 246, 0.4)',
                      borderRadius: '8px',
                      padding: '0 1rem',
                      cursor: 'pointer',
                      fontWeight: 'bold',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      fontSize: '0.8rem',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    <ImageIcon size={18} /> Galeria
                  </button>
                </div>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', display: 'block', marginTop: '0.35rem' }}>
                  Para PNG: use a URL fechado no campo acima e o aberto aqui — a animação simula o baú/moeda abrindo.
                </span>
              </div>
            )}

            {(category === 'scenery' || category === 'animal') && (
              <div style={{ marginBottom: '1rem', padding: '0.75rem', borderRadius: 8, background: 'rgba(34,197,94,0.06)', border: '1px solid rgba(34,197,94,0.2)' }}>
                {category === 'scenery' && (
                  <div style={{ marginBottom: '0.75rem' }}>
                    <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)' }}>Temas em que aparece (vazio = todos)</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                      {SCENE_THEMES.map(t => (
                        <label key={t.value} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.8rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                          <input type="checkbox" checked={sceneryThemes.includes(t.value)} onChange={e => setSceneryThemes(prev => e.target.checked ? [...new Set([...prev, t.value])] : prev.filter(x => x !== t.value))} style={{ accentColor: 'var(--gold-primary)' }} />
                          {t.label}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                {category === 'scenery' && (
                  <div style={{ marginBottom: '0.75rem' }}>
                    <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Tipo de cenário</label>
                    <select value={sceneryKind} onChange={e => setSceneryKind(e.target.value)} style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}>
                      {SCENERY_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
                    </select>
                    <span style={{ display: 'block', marginTop: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.78rem' }}>
                      💧 Água e 🧱 Chão preenchem o BLOCO inteiro (não são pintura): a altura vem do campo "Altura (blocos)".
                    </span>
                  </div>
                )}
                {category === 'scenery' && sceneryKind === 'mineral' && (
                  <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.75rem', padding: '0.6rem', background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 8 }}>
                    <div style={{ width: 110 }}>
                      <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>HP do veio</label>
                      <input type="number" min={1} value={veinHp} onChange={e => setVeinHp(Math.max(1, parseInt(e.target.value) || 800))} style={{ width: '100%', padding: '0.5rem', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                    </div>
                    <div style={{ width: 110 }}>
                      <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Defesa (dureza)</label>
                      <input type="number" min={1} value={veinDef} onChange={e => setVeinDef(Math.max(1, parseInt(e.target.value) || 15))} style={{ width: '100%', padding: '0.5rem', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                    </div>
                    <div style={{ width: 110 }}>
                      <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Cor do minério</label>
                      <input type="color" value={veinColor} onChange={e => setVeinColor(e.target.value)} style={{ width: '100%', height: 38, padding: 2, borderRadius: 8, background: 'rgba(0,0,0,0.3)', border: '1px solid var(--border-glass)' }} />
                    </div>
                    <div style={{ flex: '1 1 260px' }}>
                      <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Minério (bruto) que dropa — itens com poder “Quebrar/Triturar”</label>
                      <ItemSelectDropdown items={rawMaterialOptions} value={veinItemId} onChange={(id) => setVeinItemId(id)} placeholder="Selecione o item bruto (ex.: Cobre Bruto)..." />
                    </div>
                    <div style={{ width: 80 }}>
                      <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Drop mín</label>
                      <input type="number" min={1} value={veinDropMin} onChange={e => setVeinDropMin(Math.max(1, parseInt(e.target.value) || 1))} style={{ width: '100%', padding: '0.5rem', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                    </div>
                    <div style={{ width: 80 }}>
                      <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Drop máx</label>
                      <input type="number" min={1} value={veinDropMax} onChange={e => setVeinDropMax(Math.max(1, parseInt(e.target.value) || 7))} style={{ width: '100%', padding: '0.5rem', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                    </div>
                    <div style={{ flex: '1 1 260px' }}>
                      <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Item ao ESGOTAR o veio (opcional)</label>
                      <ItemSelectDropdown items={storeItems.map((it: any) => ({ id: it.id, title: it.itemTitle, imageUrl: it.imageUrl, rarity: it.rarity }))} value={veinDepleteItemId} onChange={(id) => setVeinDepleteItemId(id)} placeholder="Nenhum — não dropa ao esgotar..." />
                    </div>
                    <div style={{ width: 80 }}>
                      <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Qtd</label>
                      <input type="number" min={1} value={veinDepleteQty} onChange={e => setVeinDepleteQty(Math.max(1, parseInt(e.target.value) || 1))} style={{ width: '100%', padding: '0.5rem', borderRadius: 8, background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                    </div>
                    <div style={{ flexBasis: '100%', fontSize: '0.72rem', color: 'var(--text-secondary)' }}>O veio encolhe conforme o dano e solta 1–{veinDropMax} minérios com 10% de chance por golpe. Ao ESGOTAR, pode soltar o item opcional definido acima. Ele quebra com picareta ou arma de Peso &gt; Defesa.</div>
                  </div>
                )}
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div style={{ width: 150 }}>
                    <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Escala no mapa</label>
                    <input type="number" step={0.1} min={0.1} value={renderScale} onChange={e => setRenderScale(parseFloat(e.target.value) || 1)} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                  </div>
                  {category === 'animal' && (
                    <div style={{ width: 190 }}>
                      <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>🧭 Frente do modelo (GLB)</label>
                      <select value={animalConfig.modelForward || 'z'} onChange={e => setAnimalConfig({ ...animalConfig, modelForward: e.target.value })} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}>
                        <option value="z">Frente padrão (+Z)</option>
                        <option value="-z">Frente invertida (-Z)</option>
                        <option value="x">Frente para a direita (+X)</option>
                        <option value="-x">Frente para a esquerda (-X)</option>
                      </select>
                    </div>
                  )}
                  {category === 'animal' && (
                    <div style={{ flexBasis: '100%', marginTop: '0.5rem' }}>
                      <label style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-secondary)' }}>Temas em que o animal aparece (vazio = todos)</label>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                        {SCENE_THEMES.map(t => (
                          <label key={t.value} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.8rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                            <input type="checkbox" checked={animalThemes.includes(t.value)} onChange={e => setAnimalThemes(prev => e.target.checked ? [...new Set([...prev, t.value])] : prev.filter(x => x !== t.value))} style={{ accentColor: 'var(--gold-primary)' }} />
                            {t.label}
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  {category === 'animal' && url && (() => {
                    const fwd = animalConfig.modelForward || 'z';
                    const animalPreviewRotY = (fwd === '-z' ? 0 : fwd === 'x' ? 90 : fwd === '-x' ? -90 : 180) + previewRotY;
                    return (
                      <div style={{ flexBasis: '100%', marginTop: '0.5rem' }}>
                        <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Pré-visualização do modelo (arraste p/ girar)</label>
                        <InteractiveModelPreview modelUrl={url} size={220} zoom={previewZoom} offsetX={previewOffsetX} offsetY={previewOffsetY} rotY={animalPreviewRotY} onZoomChange={setPreviewZoom} onOffsetXChange={setPreviewOffsetX} onOffsetYChange={setPreviewOffsetY} onRotYChange={(r) => setPreviewRotY(r - (fwd === '-z' ? 0 : fwd === 'x' ? 90 : fwd === '-x' ? -90 : 180))} />
                      </div>
                    );
                  })()}
                  {category === 'scenery' && (
                    <div style={{ width: 150 }}>
                      <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Altura (blocos)</label>
                      <input type="number" step={0.5} min={0.1} value={renderHeight} onChange={e => setRenderHeight(parseFloat(e.target.value) || 1)} style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                    </div>
                  )}
                </div>
                <div style={{ marginTop: '0.75rem' }}>
                  <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>{category === 'scenery' && sceneryKind === 'rock' ? '⛏️ Som do IMPACTO da picareta na rocha/veio (banco de sons)' : 'Som (banco de sons — opcional)'}</label>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <input type="text" value={scenerySoundUrl} onChange={e => setScenerySoundUrl(e.target.value)} placeholder="https://.../som.mp3" style={{ flex: '1 1 240px', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                    <button type="button" onClick={() => playSound(scenerySoundUrl || '')} disabled={!scenerySoundUrl} title="Ouvir" style={{ padding: '0.5rem 0.7rem', background: 'var(--btn-bg)', border: '1px solid var(--border-glass)', borderRadius: '8px', cursor: scenerySoundUrl ? 'pointer' : 'not-allowed', opacity: scenerySoundUrl ? 1 : 0.4 }}>🔊</button>
                    <button type="button" onClick={() => { setSoundPickerTarget('scenery'); setSoundPickerOpen(true); }} style={{ padding: '0.5rem 0.8rem', background: 'rgba(139,92,246,0.2)', color: '#c084fc', border: '1px solid rgba(139,92,246,0.4)', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 'bold', whiteSpace: 'nowrap' }}>Banco de Áudio</button>
                  </div>
                </div>
                {category === 'animal' && (
                  <>
                    <div style={{ marginTop: '0.75rem' }}>
                      <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Falas do balão (separe por ';')</label>
                      <textarea value={animalLines} onChange={e => setAnimalLines(e.target.value)} rows={2} placeholder="Muuu!; Moo..." style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', resize: 'vertical' }} />
                    </div>
                    <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border-glass)', paddingTop: '0.9rem' }}>
                      <MonsterAttributesEditor
                        value={animalConfig}
                        onChange={setAnimalConfig}
                        availableStoreItems={storeItems}
                        tabMode="all"
                        monsterName={name || 'Animal'}
                        isAnimal
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            {category === 'chest' && (
              <>
                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Raridade do Baú</label>
                  <select
                    value={rarity}
                    onChange={e => setRarity(e.target.value)}
                    style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
                  >
                    {RARITIES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </select>
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', display: 'block', marginTop: '0.35rem' }}>
                    Quanto maior a raridade, melhores os itens dentro do baú.
                  </span>
                </div>

                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Quantidade de Slots (itens no baú)</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={slotCount}
                    onChange={e => setSlotCount(parseInt(e.target.value) || 4)}
                    style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
                  />
                </div>

                {/* Pré-visualização + Tamanho do baú na premiação */}
                <div style={{ marginBottom: '1rem', borderTop: '1px solid var(--border-glass)', paddingTop: '1rem' }}>
                  <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                    Pré-visualização (igual à premiação — arraste p/ girar o objeto, scroll p/ zoom)
                  </label>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '1.5rem' }}>
                    <div style={{ width: 260, minWidth: 260, maxWidth: 260, height: 260, flexShrink: 0, position: 'sticky', top: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <InteractiveModelPreview
                        modelUrl={url}
                        size={260}
                        zoom={previewZoom}
                        offsetX={previewOffsetX}
                        offsetY={previewOffsetY}
                        rotY={previewRotY}
                        open={previewOpen}
                        openOffsetX={previewOpenOffsetX}
                        openOffsetY={previewOpenOffsetY}
                        swapSides={previewSwapSides}
                        onZoomChange={setPreviewZoom}
                        onOffsetXChange={setPreviewOffsetX}
                        onOffsetYChange={setPreviewOffsetY}
                        onRotYChange={setPreviewRotY}
                      />
                    </div>
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button
                          onClick={() => setPreviewOpen(false)}
                          style={{ flex: 1, padding: '0.35rem 0.5rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 'bold', background: !previewOpen ? 'rgba(16,185,129,0.2)' : 'var(--btn-bg)', color: !previewOpen ? '#10b981' : 'var(--text-secondary)', border: `1px solid ${!previewOpen ? 'rgba(16,185,129,0.5)' : 'var(--border-glass)'}` }}
                        >
                          Baú Fechado
                        </button>
                        <button
                          onClick={() => setPreviewOpen(true)}
                          style={{ flex: 1, padding: '0.35rem 0.5rem', borderRadius: '8px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 'bold', background: previewOpen ? 'rgba(245,158,11,0.2)' : 'var(--btn-bg)', color: previewOpen ? 'var(--gold-primary)' : 'var(--text-secondary)', border: `1px solid ${previewOpen ? 'rgba(245,158,11,0.5)' : 'var(--border-glass)'}` }}
                        >
                          Simular Aberto
                        </button>
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
                          <label style={{ color: 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.85rem' }}>Tamanho (cenário e premiação)</label>
                          <span style={{ color: 'var(--gold-primary)', fontWeight: 'bold' }}>{(chestScale * 100).toFixed(0)}%</span>
                        </div>
                        <input type="range" min="0.5" max="5" step="0.05" value={chestScale} onChange={e => setChestScale(parseFloat(e.target.value))} style={{ width: '100%', accentColor: 'var(--gold-primary)' }} />
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
                          <label style={{ color: 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.85rem' }}>Zoom do objeto</label>
                          <span style={{ color: 'var(--accent-blue)', fontWeight: 'bold' }}>{(previewZoom * 100).toFixed(0)}%</span>
                        </div>
                        <input type="range" min="0.1" max="5" step="0.05" value={previewZoom} onChange={e => setPreviewZoom(parseFloat(e.target.value))} style={{ width: '100%', accentColor: 'var(--accent-blue)' }} />
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
                          <label style={{ color: 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.85rem' }}>
                            Posição X {previewOpen ? '(aberto)' : '(fechado)'}
                          </label>
                          <span style={{ color: 'var(--accent-blue)', fontWeight: 'bold' }}>{(previewOpen ? previewOpenOffsetX : previewOffsetX).toFixed(1)}</span>
                        </div>
                        <input
                          type="range"
                          min="-8"
                          max="8"
                          step="0.1"
                          value={previewOpen ? previewOpenOffsetX : previewOffsetX}
                          onChange={e => (previewOpen ? setPreviewOpenOffsetX(parseFloat(e.target.value)) : setPreviewOffsetX(parseFloat(e.target.value)))}
                          style={{ width: '100%', accentColor: 'var(--accent-blue)' }}
                        />
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
                          <label style={{ color: 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.85rem' }}>
                            Posição Y {previewOpen ? '(aberto)' : '(fechado)'}
                          </label>
                          <span style={{ color: 'var(--accent-blue)', fontWeight: 'bold' }}>{(previewOpen ? previewOpenOffsetY : previewOffsetY).toFixed(1)}</span>
                        </div>
                        <input
                          type="range"
                          min="-8"
                          max="8"
                          step="0.1"
                          value={previewOpen ? previewOpenOffsetY : previewOffsetY}
                          onChange={e => (previewOpen ? setPreviewOpenOffsetY(parseFloat(e.target.value)) : setPreviewOffsetY(parseFloat(e.target.value)))}
                          style={{ width: '100%', accentColor: 'var(--accent-blue)' }}
                        />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <input
                          type="checkbox"
                          checked={previewSwapSides}
                          onChange={e => setPreviewSwapSides(e.target.checked)}
                          style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                        />
                        <label style={{ color: 'var(--text-primary)', fontSize: '0.85rem', cursor: 'pointer' }}>Inverter abertura (usar apenas se começar aberto)</label>
                      </div>
                      <div style={{ fontSize: '0.73rem', color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', padding: '0.45rem 0.65rem', borderRadius: '6px', border: '1px solid rgba(16, 185, 129, 0.25)', lineHeight: 1.4 }}>
                        ✨ <b>Baú duplo no cenário:</b> se o arquivo GLB tiver os dois baús lado a lado (fechado e aberto), o cenário 3D exibirá primeiramente o baú fechado e ele abrirá quando o jogador interagir!
                      </div>
                      <div>
                        <div style={{ marginBottom: '0.3rem' }}>
                          <label style={{ color: 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.85rem' }}>Som ao abrir (opcional)</label>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <input
                            type="text"
                            value={chestAudioUrl}
                            onChange={e => setChestAudioUrl(e.target.value)}
                            placeholder="URL do áudio (mp3/ogg)..."
                            style={{ flex: 1, padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
                          />
                          <DirectUploadButton folder="audio" accept="audio/*" onUploadComplete={setChestAudioUrl} buttonStyle={{ minHeight: '100%', padding: '0 0.75rem' }} />
                          <button type="button" onClick={() => { setSoundPickerTarget('chest'); setSoundPickerOpen(true); }} style={{ padding: '0.5rem 0.8rem', background: 'rgba(139,92,246,0.2)', color: '#c084fc', border: '1px solid rgba(139,92,246,0.4)', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 'bold', whiteSpace: 'nowrap' }}>Banco de Áudio</button>
                        </div>
                        {chestAudioUrl && (
                          <>
                            <div style={{ marginTop: '0.5rem', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem' }}>
                              <div>
                                <label style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '0.72rem', marginBottom: '0.2rem' }}>Velocidade</label>
                                <input type="number" min="0.25" max="3" step="0.05" value={chestAudioRate} onChange={e => setChestAudioRate(parseFloat(e.target.value) || 1)} style={{ width: '100%', padding: '0.4rem', borderRadius: '6px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                              </div>
                              <div>
                                <label style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '0.72rem', marginBottom: '0.2rem' }}>Início (seg)</label>
                                <input type="number" min="0" step="0.1" value={chestAudioStart} onChange={e => setChestAudioStart(Math.max(0, parseFloat(e.target.value) || 0))} style={{ width: '100%', padding: '0.4rem', borderRadius: '6px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                              </div>
                              <div>
                                <label style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '0.72rem', marginBottom: '0.2rem' }}>Duração (0=tudo)</label>
                                <input type="number" min="0" step="0.1" value={chestAudioDuration} onChange={e => setChestAudioDuration(Math.max(0, parseFloat(e.target.value) || 0))} style={{ width: '100%', padding: '0.4rem', borderRadius: '6px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.5rem' }}>
                              <audio controls src={chestAudioUrl} style={{ flex: 1, height: '38px' }} />
                              <button
                                onClick={() => playChestAudio(chestAudioUrl, chestAudioRate, chestAudioStart, chestAudioDuration)}
                                style={{ padding: '0.4rem 0.8rem', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.75rem', background: 'rgba(16,185,129,0.2)', color: '#10b981', border: '1px solid rgba(16,185,129,0.5)', whiteSpace: 'nowrap' }}
                              >
                                ▶ Testar com corte
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
                          <label style={{ color: 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.85rem' }}>Giro do objeto</label>
                          <span style={{ color: 'var(--accent-blue)', fontWeight: 'bold' }}>{Math.round(previewRotY)}°</span>
                        </div>
                        <input type="range" min="0" max="360" step="1" value={previewRotY} onChange={e => setPreviewRotY(parseFloat(e.target.value))} style={{ width: '100%', accentColor: 'var(--accent-blue)' }} />
                      </div>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                        O preview é idêntico à premiação. Arraste para girar e use o scroll (ou os sliders) para ajustar zoom/posição/giro. Salve para aplicar.
                      </span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {category === 'chest' && (
              <div style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={e => setIsActive(e.target.checked)}
                  style={{ width: '20px', height: '20px' }}
                />
                <label style={{ color: 'var(--text-primary)' }}>Marcar como baú padrão (usado quando a missão não define um baú específico)</label>
              </div>
            )}

            {category === 'coin' && (
              <>
                <div style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={e => setIsActive(e.target.checked)}
                    style={{ width: '20px', height: '20px' }}
                  />
                  <label style={{ color: 'var(--text-primary)' }}>Marcar como moeda ativa nas batalhas</label>
                </div>
                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Som ao cair no chão (opcional)</label>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <input
                      type="text"
                      value={coinSoundUrl}
                      onChange={e => setCoinSoundUrl(e.target.value)}
                      placeholder="URL do som..."
                      style={{ flex: 1, padding: '0.6rem', borderRadius: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
                    />
                    <button onClick={() => playSound(coinSoundUrl)} disabled={!coinSoundUrl} style={{ padding: '0.5rem 0.7rem', background: 'var(--btn-bg)', border: '1px solid var(--border-glass)', borderRadius: '8px', cursor: coinSoundUrl ? 'pointer' : 'not-allowed', opacity: coinSoundUrl ? 1 : 0.4 }}>▶</button>
                    <DirectUploadButton folder="audio" accept="audio/*" onUploadComplete={setCoinSoundUrl} buttonStyle={{ minHeight: '100%', padding: '0 0.75rem' }} />
                    <button type="button" onClick={() => { setSoundPickerTarget('coin'); setSoundPickerOpen(true); }} style={{ padding: '0.5rem 0.8rem', background: 'rgba(139,92,246,0.2)', color: '#c084fc', border: '1px solid rgba(139,92,246,0.4)', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 'bold', whiteSpace: 'nowrap' }}>Banco de Áudio</button>
                  </div>
                </div>
              </>
            )}

            {category === 'key' && (
              <div style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={e => setIsActive(e.target.checked)}
                  style={{ width: '20px', height: '20px' }}
                />
                <label style={{ color: 'var(--text-primary)' }}>Marcar como chave padrão (usada na chave do Boss e portas)</label>
              </div>
            )}

            <button 
              onClick={handleSave} 
              className="btn-primary" 
              style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', padding: '0.75rem' }}
            >
              <Save size={18} /> Salvar
            </button>
          </div>
        </div>
      ) : (
        <>
          {loading ? (
            <p style={{ color: 'var(--text-secondary)' }}>Carregando moldes...</p>
          ) : filteredModels.length === 0 ? (
            <div style={{ padding: '2rem', textAlign: 'center', background: 'rgba(255,255,255,0.02)', borderRadius: '8px', border: '1px dashed var(--border-color)' }}>
              <p style={{ color: 'var(--text-secondary)' }}>
                {activeTab === 'skin' ? 'Nenhum molde 3D de skin cadastrado.' : activeTab === 'chest' ? 'Nenhum baú de recompensa cadastrado.' : activeTab === 'door' ? 'Nenhuma porta de calabouço cadastrada.' : 'Nenhuma moeda cadastrada.'}
              </p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '1rem' }}>
              {filteredModels.map(model => (
                <div key={model.id} style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '1rem', background: 'rgba(255, 255, 255, 0.05)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div style={{ width: model.category === 'animal' ? '58px' : '48px', height: model.category === 'animal' ? '58px' : '48px', borderRadius: '8px', background: 'var(--bg-card)', border: '1px solid var(--border-glass)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' }}>
                    {model.category === 'animal' && model.url && /\.(glb|gltf)/i.test(model.url) ? (() => {
                      const cfg = model.config as any;
                      const fwd = cfg?.modelForward || 'z';
                      const rotY = cfg?.customRotY != null
                        ? Number(cfg.customRotY) + 180
                        : (fwd === '-z' ? 0 : fwd === 'x' ? 90 : fwd === '-x' ? -90 : 180);
                      return (
                        <MonsterThumb
                          thumbKey={`animal_v3_${model.id}_${model.url}_${fwd}_${cfg?.customRotY ?? ''}`}
                          modelUrl={getSafeUrl(model.url) || model.url}
                          rotY={rotY}
                          zoom={Number(cfg?.customZoom ?? 1)}
                          size={56}
                          fallbackIcon={renderIcon('animal')}
                        />
                      );
                    })() : (
                      renderIcon(model.category || 'skin')
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h4 style={{ fontWeight: 'bold', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', margin: '0 0 0.25rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      {model.name}
                      {model._isGlobal ? <span title="Global (somente leitura)"><Globe size={14} color="var(--text-secondary)" /></span> : <span title="Local (editável)"><Building2 size={14} color="#10b981" /></span>}
                    </h4>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {renderRarityBadge(model)}
                      {model.category === 'chest' && model.slot_count && (
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{model.slot_count} slots</span>
                      )}
                      {model.category === 'chest' && (
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{Math.round((model.chestScale ?? 1) * 100)}%</span>
                      )}
                      {model.category === 'chest' && model.is_active && (
                        <span style={{ fontSize: '0.7rem', padding: '0.15rem 0.5rem', borderRadius: '999px', background: 'rgba(245, 158, 11, 0.2)', color: '#f59e0b', border: '1px solid #f59e0b', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                          <Check size={11} /> Padrão
                        </span>
                      )}
                      {model.category === 'coin' && model.is_active && (
                        <span style={{ fontSize: '0.7rem', padding: '0.15rem 0.5rem', borderRadius: '999px', background: 'rgba(251, 191, 36, 0.2)', color: '#fbbf24', border: '1px solid #fbbf24', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                          <Check size={11} /> Ativa
                        </span>
                      )}
                      {model.category === 'door' && model.is_active && (
                        <span style={{ fontSize: '0.7rem', padding: '0.15rem 0.5rem', borderRadius: '999px', background: 'rgba(139, 90, 43, 0.25)', color: '#c98a4b', border: '1px solid #8b5a2b', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                          <Check size={11} /> Padrão
                        </span>
                      )}
                      {model.category === 'key' && model.is_active && (
                        <span style={{ fontSize: '0.7rem', padding: '0.15rem 0.5rem', borderRadius: '999px', background: 'rgba(234, 179, 8, 0.2)', color: '#eab308', border: '1px solid #eab308', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                          <Check size={11} /> Padrão
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexShrink: 0 }}>
                    {model.category === 'chest' && !model.is_active && (
                      <button onClick={() => handleActivateChest(model)} disabled={model._isGlobal && !isSuperAdmin} title="Definir como baú padrão" style={{ padding: '0.5rem', color: '#f59e0b', background: 'rgba(245, 158, 11, 0.1)', borderRadius: '8px', cursor: model._isGlobal && !isSuperAdmin ? 'not-allowed' : 'pointer', border: 'none', opacity: model._isGlobal && !isSuperAdmin ? 0.4 : 1 }}>
                        <Check size={16} />
                      </button>
                    )}
                    {model.category === 'coin' && !model.is_active && (
                      <button onClick={() => handleActivateCoin(model)} disabled={model._isGlobal && !isSuperAdmin} title="Ativar moeda" style={{ padding: '0.5rem', color: '#fbbf24', background: 'rgba(251, 191, 36, 0.1)', borderRadius: '8px', cursor: model._isGlobal && !isSuperAdmin ? 'not-allowed' : 'pointer', border: 'none', opacity: model._isGlobal && !isSuperAdmin ? 0.4 : 1 }}>
                        <Check size={16} />
                      </button>
                    )}
                    {model.category === 'door' && !model.is_active && (
                      <button onClick={() => handleActivateDoor(model)} disabled={model._isGlobal && !isSuperAdmin} title="Definir como porta padrão" style={{ padding: '0.5rem', color: '#c98a4b', background: 'rgba(139, 90, 43, 0.15)', borderRadius: '8px', cursor: model._isGlobal && !isSuperAdmin ? 'not-allowed' : 'pointer', border: 'none', opacity: model._isGlobal && !isSuperAdmin ? 0.4 : 1 }}>
                        <Check size={16} />
                      </button>
                    )}
                    {model.category === 'key' && !model.is_active && (
                      <button onClick={() => handleActivateKey(model)} disabled={model._isGlobal && !isSuperAdmin} title="Definir como chave padrão" style={{ padding: '0.5rem', color: '#eab308', background: 'rgba(234, 179, 8, 0.15)', borderRadius: '8px', cursor: model._isGlobal && !isSuperAdmin ? 'not-allowed' : 'pointer', border: 'none', opacity: model._isGlobal && !isSuperAdmin ? 0.4 : 1 }}>
                        <Check size={16} />
                      </button>
                    )}
                    {mode === 'animalsOnly' && model.category === 'animal' && (
                      <button
                        type="button"
                        onClick={() => handleTestAnimalInMyRanch(model)}
                        title="Testar este pet direto no meu Rancho (sem precisar domar)"
                        style={{ padding: '0.5rem 0.65rem', color: '#34d399', background: 'rgba(16, 185, 129, 0.14)', border: '1px solid rgba(16, 185, 129, 0.35)', borderRadius: '8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', fontWeight: 700 }}
                      >
                        <FlaskConical size={14} /> Testar
                      </button>
                    )}
                    <button onClick={() => handleOpenModal(model)} disabled={model._isGlobal && !isSuperAdmin} style={{ padding: '0.5rem', color: '#60a5fa', background: 'rgba(59, 130, 246, 0.1)', borderRadius: '8px', cursor: model._isGlobal && !isSuperAdmin ? 'not-allowed' : 'pointer', border: 'none', opacity: model._isGlobal && !isSuperAdmin ? 0.4 : 1 }}>
                      <Edit2 size={16} />
                    </button>
                    <button onClick={() => handleDelete(model.id)} disabled={model._isGlobal && !isSuperAdmin} style={{ padding: '0.5rem', color: '#f87171', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '8px', cursor: model._isGlobal && !isSuperAdmin ? 'not-allowed' : 'pointer', border: 'none', opacity: model._isGlobal && !isSuperAdmin ? 0.4 : 1 }}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {galleryTarget && (
        <ImageGalleryModal
          onSelectImage={(imageUrl) => {
            if (galleryTarget === 'url') setUrl(imageUrl);
            else setOpenUrl(imageUrl);
          }}
          onClose={() => setGalleryTarget(null)}
        />
      )}

      <AudioBankPicker
        open={soundPickerOpen}
        onClose={() => { setSoundPickerOpen(false); setSoundPickerTarget(null); }}
        onSelect={(soundUrl) => {
          if (soundPickerTarget === 'chest') setChestAudioUrl(soundUrl);
          else if (soundPickerTarget === 'coin') setCoinSoundUrl(soundUrl);
          else setScenerySoundUrl(soundUrl);
          setSoundPickerOpen(false); setSoundPickerTarget(null);
        }}
        title="Banco de Sons — Som do Cenário/Animal"
      />
    </div>
  );
}