import { useState, useEffect, useRef } from 'react';
// @ts-ignore
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { Package, Lock, Terminal, Search, LayoutGrid, Grid, List as ListIcon, Image as ImageIcon, Shield, Coins, Trash2, Zap, Hand, Sparkles, FlaskConical, Sword, Filter, X, Archive, Landmark } from 'lucide-react';
import CachedImage from './CachedImage';
import SkinBuffIcon from './SkinBuffIcon';
import ItemIcon from './ItemIcon';
import ItemTooltip from './ItemTooltip';
import BankCard3D from './BankCard3D';
import { BANK_ACCOUNT_TIERS, isBankUnlockedForStudent } from '../lib/bank';
import type { UserData } from '../contexts/AuthContext';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { fetchEconomySettings } from '../lib/economy';
import { useDialog } from '../contexts/DialogContext';
import { RANKS, getRankForXp, getMaxAddsLimit, getMinRankIndex, resolveMinRankName } from '../lib/ranks';
import MemoryChestsModal from './MemoryChestsModal';
import { loadStudentMemoryChests, type YearMemoryChest } from '../lib/yearRollover';
// @ts-ignore
import { ATTRIBUTE_LABELS, rollExactAttributes, type ItemCategory, type AttributeType, type ItemAdd, calculateTotalStats, fetchGlobalGachaConfig, isStackableItemType, areItemsStackableMatch, getStackableItemSignature } from '../lib/gacha';
import { BAZAR_LICENSE_EFFECT, processMyExpiredSales } from '../lib/bazar';
import { isRanchUnlocked, isHiddenByRanchLock, RANCH_LICENSE_EFFECT } from '../lib/ranch';
import { computeMaxInventorySpace, getActiveInventorySpaceBuff, getLockedItemIds, INVENTORY_SPACE_EFFECT, applyInventorySpaceEffect } from '../lib/inventorySlots';
import { invalidateEquippedItems } from '../lib/equippedItems';
import { isEffectAddType, EFFECT_ADD_LABELS, applyEffectAdd, enhanceEffectAdd, toAddsArray, orderEffectFirst, type EffectAddType, type EnhanceEffectResult } from '../lib/damageEffects';
import { forgeItemName } from '../lib/forge';
import { DROPPED_STUDENT_ID } from '../lib/utils';
interface UserItem {
  id: string;
  itemId: string;
  itemTitle: string;
  itemType: 'consumable' | 'equippable' | 'other' | 'ranch';
  itemImageUrl: string;
  quantity: number;
  equipped: boolean;
  giftedBy?: string;
  gameEffect?: string;
  count?: number;
  docIds?: string[];
  avatarPart?: string;
  studentId?: string;
  droppedBy?: string;
  forSale?: boolean;
  price?: number;
  sellerName?: string;
  itemCategory?: ItemCategory;
  baseAttributeType?: AttributeType;
  isMemoryChest?: boolean;
  memoryChestYear?: number;
  memoryChestData?: YearMemoryChest;
  baseAttributeValue?: number;
  adds?: ItemAdd[];
  minSalePrice?: number; // Preço mínimo definido pelo admin
  preferredCurrency?: 'xp' | 'coins';
  itemDescription?: string;
  rarity?: string;
  damageEffect?: string;
  damageEffectMin?: number;
  damageEffectMax?: number;
  minecraftHeadValue?: string;
  unlockedSkinId?: string;
  buffDurationDays?: number;
  hpCooldownReductionMinutes?: number;
  buffDurationHours?: number;
  saleExpiresAt?: number;
  saleBuffDays?: number;
  hiddenFromMarket?: boolean;
  forgeLevel?: number;
  scrollChanceBonus?: number;
}

const getRarityLabel = (rarity?: string) => {
  switch (rarity) {
    case 'legendary': return 'Lendário';
    case 'mestre': return 'Mestre';
    case 'epic': return 'Épico';
    case 'rare': return 'Raro';
    case 'uncommon': return 'Incomum';
    case 'common':
    default: return 'Comum';
  }
};

// @ts-ignore
const RARITY_COLORS: Record<string, string> = {
  common: '#9ca3af',
  uncommon: '#10b981',
  rare: '#3b82f6',
  epic: '#8b5cf6',
  mestre: '#ef4444',
  legendary: '#f59e0b',
};


function MemoryChestIcon({ year, size = 48 }: { year: number; size?: number }) {
  return (
    <div style={{ position: 'relative', width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg viewBox="0 0 64 64" width={size} height={size} style={{ filter: 'drop-shadow(0 2px 5px rgba(0,0,0,0.45))' }}>
        <defs>
          <linearGradient id={`chestWood_${year}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#b45309" />
            <stop offset="55%" stopColor="#78350f" />
            <stop offset="100%" stopColor="#451a03" />
          </linearGradient>
          <linearGradient id={`chestGold_${year}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
        </defs>
        {/* Tampa arredondada */}
        <path d="M10 26 C10 15, 54 15, 54 26 L54 31 L10 31 Z" fill={`url(#chestWood_${year})`} stroke="#fbbf24" strokeWidth="2" />
        {/* Corpo do baú */}
        <rect x="10" y="30" width="44" height="24" rx="4" fill={`url(#chestWood_${year})`} stroke="#fbbf24" strokeWidth="2" />
        {/* Faixas metálicas douradas */}
        <rect x="17" y="18" width="5" height="36" rx="1.5" fill={`url(#chestGold_${year})`} />
        <rect x="42" y="18" width="5" height="36" rx="1.5" fill={`url(#chestGold_${year})`} />
        <rect x="9" y="28" width="46" height="4.5" rx="1.5" fill={`url(#chestGold_${year})`} />
        {/* Fechadura central */}
        <rect x="27" y="26" width="10" height="11" rx="2.5" fill={`url(#chestGold_${year})`} stroke="#78350f" strokeWidth="1.2" />
        <circle cx="32" cy="31.5" r="1.8" fill="#451a03" />
      </svg>
      <span
        style={{
          position: 'absolute',
          bottom: '-2px',
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'linear-gradient(135deg, #fbbf24, #d97706)',
          color: '#1e1b4b',
          fontSize: size <= 34 ? '0.5rem' : '0.58rem',
          fontWeight: 900,
          padding: '0 4px',
          borderRadius: '4px',
          lineHeight: 1.2,
          border: '1px solid #fef3c7',
          boxShadow: '0 1px 4px rgba(0,0,0,0.6)',
          letterSpacing: '0.3px',
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
        }}
      >
        {year}
      </span>
    </div>
  );
}

function BankCardSlotIcon({ tierId, size = 44 }: { tierId?: string; size?: number }) {
  const tier = BANK_ACCOUNT_TIERS.find(t => t.id === tierId) || BANK_ACCOUNT_TIERS[0];
  const w = Math.round(size * 1.12);
  const h = Math.round(w / 1.55);
  return (
    <div
      style={{
        width: `${w}px`,
        height: `${h}px`,
        borderRadius: '6px',
        background: tier.gradient,
        border: `1.5px solid ${tier.borderColor}`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '3px 4px',
        boxShadow: '0 3px 8px rgba(0,0,0,0.45)',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ width: '9px', height: '6px', borderRadius: '1.5px', background: 'linear-gradient(135deg, #fde68a, #d97706)' }} />
        <span style={{ fontSize: '5px', fontWeight: 800, color: tier.accentColor, letterSpacing: '0.2px' }}>MM</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '5px', fontFamily: 'monospace', color: '#e2e8f0', opacity: 0.9 }}>••••</span>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#ef4444' }} />
          <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: '#f59e0b', marginLeft: '-2px' }} />
        </div>
      </div>
    </div>
  );
}

export default function StudentInventory({ userData, onEquip, inventoryRefresh, highlightMemoryChestYear, onOpenBank }: { userData: UserData, onEquip?: () => void, inventoryRefresh?: number, highlightMemoryChestYear?: number | null, onOpenBank?: () => void }) {
  const { showAlert, showConfirm, showConfirmWithCheckbox, showToast, showPrompt } = useDialog();
  const { tenantId } = useTenant();
  const { updateUserDataLocally } = useAuth();
  const [cardPreviewItem, setCardPreviewItem] = useState<UserItem | null>(null);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const [items, setItems] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sellModalItem, setSellModalItem] = useState<UserItem | null>(null);
  const [sellPrice, setSellPrice] = useState('');
  const [sellQuantity, setSellQuantity] = useState(1);
  const [selectedLicenseId, setSelectedLicenseId] = useState('');
  const [trashModalItem, setTrashModalItem] = useState<UserItem | null>(null);
  const [trashQuantity, setTrashQuantity] = useState(1);
  const [preferredCurrency, setPreferredCurrency] = useState<'xp' | 'coins'>('xp');
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [draggedItem, setDraggedItem] = useState<UserItem | null>(null);
  const [economyType, setEconomyType] = useState<'xp'|'coins'>('coins');
  const [economySettings, setEconomySettings] = useState<any>(null);

  const [viewMode, setViewMode] = useState<'icons' | 'grid-large' | 'grid-small' | 'list'>(
    (userData.inventoryPreferences?.viewMode as any) || (localStorage.getItem('inventory_viewMode') as any) || 'icons'
  );
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isMemoryChestsOpen, setIsMemoryChestsOpen] = useState(false);
  const [memoryChestInitialYear, setMemoryChestInitialYear] = useState<number | null>(null);
  const [memoryChests, setMemoryChests] = useState<YearMemoryChest[]>([]);
  const [filterRarity, setFilterRarity] = useState<string>(userData.inventoryPreferences?.filterRarity || 'all');
  
  const [activeCategory, setActiveCategory] = useState<string>(sessionStorage.getItem('pendingCategory') || userData.inventoryPreferences?.activeCategory || 'Todos');
  const [cascadeAnimationTrigger, setCascadeAnimationTrigger] = useState<number>(sessionStorage.getItem('pendingCategory') ? Date.now() : 0);
  const ranchUnlocked = isRanchUnlocked(userData);

  useEffect(() => {
    if (sessionStorage.getItem('pendingCategory')) {
      sessionStorage.removeItem('pendingCategory');
      setTimeout(() => setCascadeAnimationTrigger(0), 4000);
    }
    const handleTabSelect = (e: any) => {
      setActiveCategory(e.detail.category);
      setCascadeAnimationTrigger(Date.now());
      // Remover a animação depois que terminar para poder rodar de novo se clicar na mesma aba
      setTimeout(() => setCascadeAnimationTrigger(0), 4000); 
    };
    window.addEventListener('select-inventory-tab', handleTabSelect);

    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('select-inventory-tab', handleTabSelect);
      window.removeEventListener('resize', handleResize);
    };
  }, []);
  
  // Custom slot mapping
  const [slotMap, setSlotMap] = useState<Record<string, number>>((userData.inventoryPreferences as any)?.slotMap || {});
  
  const inventoryRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const handleDragOverAutoScroll = (e: React.DragEvent) => {
    if (!draggedItem) return;
    e.preventDefault();
    const el = scrollContainerRef.current;
    const clientY = e.clientY;

    // Auto-scroll no container da mochila
    if (el) {
      const rect = el.getBoundingClientRect();
      const threshold = 70;
      if (clientY < rect.top + threshold && clientY >= rect.top - 20) {
        const ratio = 1 - Math.max(0, clientY - rect.top) / threshold;
        el.scrollTop -= Math.max(8, Math.round(ratio * 25));
      } else if (clientY > rect.bottom - threshold && clientY <= rect.bottom + 20) {
        const ratio = 1 - Math.max(0, rect.bottom - clientY) / threshold;
        el.scrollTop += Math.max(8, Math.round(ratio * 25));
      }
    }

    // Auto-scroll na janela inteira (window) caso a página esteja com zoom alto
    const winThreshold = 80;
    if (clientY < winThreshold) {
      window.scrollBy({ top: -16, behavior: 'instant' as any });
    } else if (clientY > window.innerHeight - winThreshold) {
      window.scrollBy({ top: 16, behavior: 'instant' as any });
    }
  };

  // Mantém o tooltip dentro da tela (não corta nas bordas direita/inferior)
  useEffect(() => {
    if (hoveredItem && tooltipRef.current) {
      const el = tooltipRef.current;
      const rect = el.getBoundingClientRect();
      if (rect.right > window.innerWidth - 8) {
        el.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`;
      }
      if (rect.bottom > window.innerHeight - 8) {
        el.style.top = `${Math.max(8, window.innerHeight - rect.height - 8)}px`;
      }
    }
  }, [hoveredItem, mousePos]);

  useEffect(() => {
    if (!userData.uid) return;
    const savePreferences = async () => {
      try {
        const prev = userData.inventoryPreferences || {};
        const newPrefs = { ...prev, viewMode, activeCategory, filterRarity, slotMap };
        await supabase.from('users').update({ inventory_preferences: newPrefs }).eq('id', userData.uid);
        updateUserDataLocally({ inventoryPreferences: newPrefs });
      } catch (err) {}
    };
    const t = setTimeout(savePreferences, 1000);
    return () => clearTimeout(t);
  }, [viewMode, activeCategory, filterRarity, slotMap, userData.uid]);

  const currentRank = getRankForXp(userData.xp || 0, (userData as any).classId);
  // @ts-ignore
  const currentRankIndex = RANKS.findIndex(r => r.name === currentRank.name) || 0;
  const totalEquippedStats = calculateTotalStats(items.filter(i => i.equipped), userData?.distributedStats);
  const extraSlotsFromFortitude = Math.floor(totalEquippedStats.fortitude / 1);
  // Cada Baú de Lembranças concede +1 slot extra na mochila para não prejudicar a capacidade pós-virada de ano
  const maxInventorySpace = computeMaxInventorySpace(userData, extraSlotsFromFortitude) + memoryChests.length;
  const memoryChestVirtualItems: UserItem[] = memoryChests.map((c) => ({
    id: `memory_chest_${c.year}`,
    itemId: `memory_chest_${c.year}`,
    itemTitle: `Baú de Lembranças ${c.year}`,
    itemType: 'other',
    itemImageUrl: '',
    quantity: 1,
    equipped: false,
    rarity: 'legendary',
    isMemoryChest: true,
    memoryChestYear: c.year,
    memoryChestData: c,
  }));
  // Itens BLOQUEADOS (mochila cheia): como se não existissem — não podem ser usados/equipados.
  const lockedItemIdsRef = useRef<Set<string>>(new Set());
  lockedItemIdsRef.current = getLockedItemIds(items.filter(i => !i.equipped), slotMap, maxInventorySpace);
  const currentSpaceOccupied = items.filter(i => !i.equipped).length + memoryChestVirtualItems.length;

  // Licenças de venda no bazar (usadas/consumidas ao colocar um item à venda)
  const bazarLicenses = items.filter(i => i.gameEffect === BAZAR_LICENSE_EFFECT);

  useEffect(() => {
    fetchInventory();
    if (userData?.uid && tenantId) {
      loadStudentMemoryChests(userData.uid, tenantId).then(setMemoryChests).catch(() => {});
    }
  }, [userData.uid, tenantId, inventoryRefresh]);

  useEffect(() => {
    const handleRefresh = () => {
      fetchInventory(true);
      if (userData?.uid && tenantId) {
        loadStudentMemoryChests(userData.uid, tenantId).then(setMemoryChests).catch(() => {});
      }
    };
    window.addEventListener('refresh-inventory', handleRefresh);
    return () => window.removeEventListener('refresh-inventory', handleRefresh);
  }, [userData?.uid, tenantId]);

  useEffect(() => {
    const handleEquipEvent = (e: any) => {
      const { itemId, targetSlot } = e.detail;
      const itemToEquip = items.find(i => i.id === itemId);
      if (!itemToEquip) return;
      
      let compatible = false;
      if (itemToEquip.avatarPart === targetSlot) compatible = true;
      if (itemToEquip.avatarPart === 'hand' && (targetSlot === 'hand1' || targetSlot === 'hand2')) compatible = true;
      if (itemToEquip.avatarPart === 'two_handed' && (targetSlot === 'hand1' || targetSlot === 'hand2')) compatible = true;
      if (itemToEquip.avatarPart === 'pickaxe' && (targetSlot === 'hand1' || targetSlot === 'hand2')) compatible = true;
      if (itemToEquip.avatarPart === 'rightHand' && targetSlot === 'hand1') compatible = true;
      if (itemToEquip.avatarPart === 'leftHand' && targetSlot === 'hand2') compatible = true;

      if (compatible && !itemToEquip.equipped) {
        handleEquip(itemToEquip);
      } else if (!compatible) {
         showAlert('Este item não pode ser equipado neste slot!');
      }
    };
    window.addEventListener('equip-item', handleEquipEvent);
    return () => window.removeEventListener('equip-item', handleEquipEvent);
  }, [items]);

  const fetchInventory = async (silent = false) => {
    if (!userData.uid) return;
    if (!silent && items.length === 0) setLoading(true);

    // Bônus de mochila EXPIRADO → limpa (senão o jogador fica sem os slots e o
    // bônus fantasma continua no banco).
    if ((userData.inventorySpaceBuff || 0) > 0 && userData.inventorySpaceBuffUntil && userData.inventorySpaceBuffUntil <= Date.now()) {
      supabase.from('users').update({ inventory_space_buff: 0, inventory_space_buff_until: null, inventory_space_buff_days: 0 }).eq('id', userData.uid).then(() => {});
      if (updateUserDataLocally) updateUserDataLocally({ inventorySpaceBuff: 0, inventorySpaceBuffUntil: null, inventorySpaceBuffDays: 0 });
    }

    // Anúncios com buff vencido voltam automaticamente para a mochila
    await processMyExpiredSales(userData.uid);

    const econ = await fetchEconomySettings(tenantId);
    setEconomyType(econ.currencyType);
    setEconomySettings(econ);

    const { data: storeSnap } = await supabase.from('store_items').select('id, data');
    const storeRarities = new Map<string, string>();
    const storeEffects = new Map<string, string>();
    const storeScrollBonuses = new Map<string, number>();
    const storeTitles = new Map<string, string>();
    const storeImages = new Map<string, string>();
    const storeTypes = new Map<string, string>();
    (storeSnap || []).forEach(d => {
      storeRarities.set(d.id, d.data?.rarity || 'common');
      const effect = d.data?.gameEffect || (d.data?.type === 'consumable' ? '' : '');
      storeEffects.set(d.id, effect || '');
      storeTitles.set(d.id, d.data?.itemTitle || d.data?.title || d.data?.name || '');
      storeImages.set(d.id, d.data?.itemImageUrl || d.data?.imageUrl || d.data?.image_url || '');
      storeTypes.set(d.id, d.data?.itemType || d.data?.type || '');
      if (d.data?.scrollChanceBonus !== undefined && d.data?.scrollChanceBonus !== null && d.data?.scrollChanceBonus !== '') {
        storeScrollBonuses.set(d.id, Number(d.data.scrollChanceBonus));
      }
    });

    const { data: snap } = await supabase.from('user_items').select('*').eq('student_id', userData.uid);
    const loaded: UserItem[] = [];
    (snap || []).forEach(row => {
      const data = row.data as any;
      // Itens ganhos em baú podem vir sem data (sem gameEffect) — completa do catálogo
      const patchedEffect = data?.gameEffect || storeEffects.get(row.item_id) || 'none';
      const patchedScrollBonus = (data?.scrollChanceBonus !== undefined && data?.scrollChanceBonus !== null && data?.scrollChanceBonus !== '')
        ? Number(data.scrollChanceBonus)
        : (storeScrollBonuses.get(row.item_id) ?? (patchedEffect === 'blacksmith_scroll' ? 30 : undefined));
      // Normaliza adds (podem vir como string JSON no banco) e coloca os de EFEITO no topo
      let parsedAdds: any[] = [];
      if (data?.adds) {
        try { parsedAdds = typeof data.adds === 'string' ? JSON.parse(data.adds) : data.adds; } catch (e) { parsedAdds = []; }
      }
      parsedAdds = orderEffectFirst(parsedAdds);
      loaded.push({ ...(data || {}), itemId: row.item_id || data?.itemId, adds: parsedAdds, id: row.id, equipped: row.equipped, studentId: row.student_id, gameEffect: patchedEffect, scrollChanceBonus: patchedScrollBonus, rarity: data?.rarity || storeRarities.get(row.item_id) || 'common', itemTitle: data?.itemTitle || data?.title || data?.name || storeTitles.get(row.item_id) || 'Item Desconhecido', itemImageUrl: data?.itemImageUrl || data?.imageUrl || data?.image_url || storeImages.get(row.item_id) || '', itemType: (data?.itemType || data?.type || storeTypes.get(row.item_id) || 'other'), rawData: data } as UserItem);
    });

    const finalItems: UserItem[] = [];

    // BACKFILL: itens antigos com damageEffect mas sem add de efeito ganham o add
    // (chance 2-50% sorteada) — assim eles passam a exibir a descrição e a chance.
    const toBackfill = loaded.filter(i =>
      i.damageEffect && i.damageEffect !== 'none' && !(i.adds || []).some((a: any) => isEffectAddType(a.type))
    );
    toBackfill.forEach(i => {
      const newAdds = applyEffectAdd(i.adds, i.damageEffect, i.damageEffectMin, i.damageEffectMax);
      if (newAdds.length !== (i.adds || []).length) {
        const { id, docIds, count, ...rest } = i as any;
        supabase.from('user_items').update({ data: { ...rest, adds: newAdds } }).eq('id', i.id).then(() => {
          invalidateEquippedItems(userData.uid);
        });
      }
    });

    // 1. Agrupar e consolidar pilhas duplicadas do mesmo item empilhável (ex: Poções de tenants diferentes)
    const stackGroups: Record<string, UserItem[]> = {};
    const unstackableList: UserItem[] = [];

    for (const item of loaded) {
      if (item.forSale || (item as any).isDropped || item.studentId === 'dropped' || item.studentId === DROPPED_STUDENT_ID || item.equipped) {
        unstackableList.push(item);
        continue;
      }
      const sig = getStackableItemSignature(item);
      if (sig) {
        if (!stackGroups[sig]) stackGroups[sig] = [];
        stackGroups[sig].push(item);
      } else {
        unstackableList.push(item);
      }
    }

    let needSlotMapUpdate = false;
    const currentSlotMap = { ...slotMap };
    const consolidatedStackables: UserItem[] = [];

    for (const sig in stackGroups) {
      const group = stackGroups[sig];
      if (group.length === 1) {
        consolidatedStackables.push(group[0]);
        continue;
      }

      // Mais de um registro para o mesmo item empilhável: consolidar pilhas até 99
      let totalQty = group.reduce((sum, it) => sum + (it.quantity || it.count || 1), 0);

      for (let i = 0; i < group.length; i++) {
        const it = group[i];
        const stackQty = Math.min(99, totalQty);
        totalQty -= stackQty;

        if (stackQty > 0) {
          const oldQty = it.quantity || it.count || 1;
          it.quantity = stackQty;
          it.count = stackQty;
          consolidatedStackables.push(it);

          if (oldQty !== stackQty) {
            const baseData = (it as any).rawData || (it as any).data || {};
            await supabase.from('user_items').update({ data: { ...baseData, quantity: stackQty } }).eq('id', it.id);
          }
        } else {
          // Pilha absorvida: deletar do banco e remover de slotMap
          await supabase.from('user_items').delete().eq('id', it.id);
          if (currentSlotMap[it.id] !== undefined) {
            delete currentSlotMap[it.id];
            needSlotMapUpdate = true;
          }
        }
      }
    }

    if (needSlotMapUpdate) {
      setSlotMap(currentSlotMap);
      if (userData.inventoryPreferences) {
        (userData.inventoryPreferences as any).slotMap = currentSlotMap;
      }
      await supabase.from('users').update({ inventory_preferences: { ...userData.inventoryPreferences, slotMap: currentSlotMap } }).eq('id', userData.uid);
    }

    const itemsToProcess = [...unstackableList, ...consolidatedStackables];

    for (const item of itemsToProcess) {
      // Ocultar itens que foram dropados ou que estão à venda
      if (item.forSale || (item as any).isDropped || item.studentId === 'dropped' || item.studentId === DROPPED_STUDENT_ID) continue;
      
      if (isStackableItemType(item.itemType)) {
        const qty = item.quantity || 1;
        if (qty > 99) {
          const excess = qty - 99;
          item.count = 99;
          
          if (!(window as any)[`migrating_${item.id}`]) {
            (window as any)[`migrating_${item.id}`] = true;
            
            const { id, docIds, count, rarity, ...itemDataToDuplicate } = item as any;
            Promise.all([
              supabase.from('user_items').update({ data: { ...itemDataToDuplicate, quantity: 99 } }).eq('id', item.id),
              supabase.from('user_items').insert({ student_id: userData.uid, item_id: item.itemId, equipped: false, data: { ...itemDataToDuplicate, quantity: excess } })
            ]).finally(() => {
              setTimeout(() => { (window as any)[`migrating_${item.id}`] = false; }, 2000);
            });
          }
        } else {
          item.count = qty;
        }
      }
      
      finalItems.push(item);
    }

    setItems(finalItems);
    setLoading(false);
  };

  const consumeItemQuantity = async (itemId: string, amount: number = 1, specificDocId?: string) => {
    if (!userData.uid) return;
    let remainingToRemove = amount;

    if (specificDocId) {
      const { data: specificDocSnap } = await supabase.from('user_items').select('*').eq('id', specificDocId).single();
      if (specificDocSnap) {
        const data = specificDocSnap.data as any;
        if (!data.forSale && specificDocSnap.student_id === userData.uid) {
          const qty = data.quantity || 1;
          if (qty <= remainingToRemove) {
            await supabase.from('user_items').delete().eq('id', specificDocId);
            remainingToRemove -= qty;
          } else {
            const newData = { ...data, quantity: qty - remainingToRemove };
            await supabase.from('user_items').update({ data: newData }).eq('id', specificDocId);
            remainingToRemove = 0;
          }
        }
      }
    }

    if (remainingToRemove <= 0) return;

    const { data: snap } = await supabase.from('user_items').select('*').eq('student_id', userData.uid).eq('item_id', itemId);
    
    for (const d of (snap || [])) {
      if (d.id === specificDocId) continue;
      if (remainingToRemove <= 0) break;
      const data = d.data as any;
      if (!isStackableItemType(data.itemType) || data.forSale) continue;
      
      const qty = data.quantity || 1;
      if (qty <= remainingToRemove) {
        await supabase.from('user_items').delete().eq('id', d.id);
        remainingToRemove -= qty;
      } else {
        const newData = { ...data, quantity: qty - remainingToRemove };
        await supabase.from('user_items').update({ data: newData }).eq('id', d.id);
        remainingToRemove = 0;
      }
    }
  };

  const _updateEq = async (id: string, equipped: boolean) => {
    await supabase.from('user_items').update({ equipped }).eq('id', id);
  };

  const handleEquip = async (item: UserItem) => {
    // Item BLOQUEADO (mochila cheia): não pode ser equipado.
    if (lockedItemIdsRef.current.has(item.id)) {
      showToast('Este item está bloqueado (mochila cheia). Libere espaço para equipá-lo.', 'error');
      return;
    }
    const newState = !item.equipped;
    const docToUpdate = item.docIds ? item.docIds[0] : item.id;

    if (newState) {
      // Verifica patente mínima exigida para equipar (ex.: após virada de ano com patente zerada)
      const itemMinRank = (item as any).minRank ?? (item as any).rawData?.minRank;
      const minIdx = getMinRankIndex(itemMinRank);
      if (minIdx > 0 && userData) {
        const curRank = getRankForXp(userData.xp || 0, userData.classId);
        const curIdx = Math.max(0, RANKS.findIndex(r => r.name === curRank.name));
        if (curIdx < minIdx) {
          const reqName = resolveMinRankName(itemMinRank) || 'superior';
          showToast(`"${item.itemTitle}" exige a patente "${reqName}" para ser equipado.`, 'error');
          return;
        }
      }

      // Item equipável SEM representação (URL do modelo/sprite e textura Minecraft vazios)
      // ficaria invisível/bugando outros itens. Fundo e mascotes usam a imagem do item.
      const isBgPet = item.avatarPart === 'background' || item.avatarPart === 'pet';
      const hasRep = !!((item as any).gameModelUrl?.trim() || (item as any).minecraftHeadValue?.trim());
      const hasImage = !!((item as any).imageUrl || (item as any).itemImageUrl || '').trim();
      if (!hasRep && !(isBgPet && hasImage)) {
        showToast(`"${item.itemTitle}" não pode ser equipado até ter o modelo 2D/3D definido (URL do modelo ou textura Minecraft).`);
        return;
      }
    }

    if (newState && item.avatarPart) {
      const unequip = async (i: UserItem) => {
        const did = i.docIds ? i.docIds[0] : i.id;
        await _updateEq(did, false);
      };
      // Arma (tudo que não é escudo) x escudo ('defense'): não podem coexistir dois do mesmo tipo na mão.
      // PICARETA conta como DUAS MÃOS → ocupa arma E escudo.
      const isWeapon = item.itemCategory !== 'defense';
      const HAND_PARTS = ['hand', 'rightHand', 'leftHand', 'two_handed', 'pickaxe'];
      const handsEquipped = items.filter(i => i.equipped && i.id !== item.id && HAND_PARTS.includes(i.avatarPart as string));
      if (item.avatarPart === 'pickaxe' || item.avatarPart === 'two_handed') {
        // Duas mãos (inclui picareta): desequipa TODA arma e escudo.
        for (const o of handsEquipped) await unequip(o);
      } else if (item.avatarPart === 'hand' || item.avatarPart === 'rightHand' || item.avatarPart === 'leftHand') {
        // Equipar item de mão SUBSTITUI a arma/escudo do mesmo tipo no slot (e remove duas mãos/picareta).
        for (const o of handsEquipped) {
          const oTwoHand = o.avatarPart === 'two_handed' || o.avatarPart === 'pickaxe';
          const otherIsWeapon = o.itemCategory !== 'defense';
          if (oTwoHand || otherIsWeapon === isWeapon) await unequip(o);
        }
      } else {
        const alreadyEquipped = items.find(i => i.equipped && i.avatarPart === item.avatarPart && i.id !== item.id);
        if (alreadyEquipped) {
          await unequip(alreadyEquipped);
        }
      }
    }

    await _updateEq(docToUpdate, newState);
    if (onEquip) onEquip();
    fetchInventory();
  };

  const handleUseConsumable = async (item: UserItem) => {
    // Item BLOQUEADO (mochila cheia): como se não existisse — não pode ser usado.
    if (lockedItemIdsRef.current.has(item.id)) {
      showToast('Este item está bloqueado (mochila cheia). Libere espaço para usá-lo.', 'error');
      return;
    }
    if (item.gameEffect === INVENTORY_SPACE_EFFECT) {
      const res = await applyInventorySpaceEffect(userData.uid, userData, item);
      if (!res.ok) { await showAlert('Erro ao ativar o aumento de mochila: ' + res.message); return; }
      const now = Date.now();
      const local: any = {};
      if (res.days <= 0) {
        local.extraInventorySpace = (Number(userData.extraInventorySpace) || 0) + res.bonus;
      } else {
        const curBuff = getActiveInventorySpaceBuff(userData);
        const curUntil = (userData.inventorySpaceBuffUntil && userData.inventorySpaceBuffUntil > now) ? userData.inventorySpaceBuffUntil : now;
        local.inventorySpaceBuff = curBuff + res.bonus;
        local.inventorySpaceBuffUntil = curUntil + res.days * 24 * 60 * 60 * 1000;
        local.inventorySpaceBuffDays = res.days;
      }
      if (updateUserDataLocally) updateUserDataLocally(local);
      await consumeItemQuantity(item.itemId, 1, item.id);
      fetchInventory();
      await showAlert(`🎒 Mochila aumentada! ${res.message}.`);
      return;
    }
    if (item.gameEffect === 'heal_1_hp') {
      const currentRankIndex = RANKS.findIndex(r => r.name === userData.lastSeenRank) || 0;
      const maxHearts = 3 + Math.floor(currentRankIndex / 2);
      if ((userData.hp || 0) >= maxHearts) {
        showToast("Sua vida já está cheia!");
        return;
      }
      const confirmed = await showConfirm(`Deseja usar "${item.itemTitle}" para restaurar 1 coração?`);
      if (!confirmed) return;

      const newHp = Math.min(maxHearts, (userData.hp || 0) + 1);
      // Limpa o timestamp de regeneração para o heartbeat do Dashboard não
      // sobrescrever a cura aplicada agora.
      await supabase.from('users').update({ hp: newHp, hp_recovery_start_timestamp: null }).eq('id', userData.uid);
      userData.hp = newHp;
      userData.hpRecoveryStartTimestamp = null;

      await consumeItemQuantity(item.itemId, 1, item.id);
      fetchInventory();
      showToast("❤️ 1 coração restaurado!");
      return;
    }

    if (item.gameEffect === 'restore_hp') {
      const currentRankIndex = RANKS.findIndex(r => r.name === userData.lastSeenRank) || 0;
      const maxHearts = 3 + Math.floor(currentRankIndex / 2);
      
      if ((userData.hp || 0) >= maxHearts) {
        showToast("Sua vida já está cheia!");
        return;
      }
      const confirmed = await showConfirm(`Deseja beber "${item.itemTitle}" e restaurar todo o seu HP?`);
      if (!confirmed) return;
      
      await supabase.from('users').update({ 
        hp: maxHearts,
        hp_recovery_start_timestamp: null,
        happy_buff_until: null,
        happy_buff_duration: null,
        stunned_until: null
      }).eq('id', userData.uid);
      userData.hp = maxHearts;
      userData.hpRecoveryStartTimestamp = null;

      await consumeItemQuantity(item.itemId, 1, item.id);
      fetchInventory();
      showToast("❤️ HP restaurado completamente!");
      return;
    }

    if (item.gameEffect === RANCH_LICENSE_EFFECT) {
      if (ranchUnlocked) {
        await showAlert('O rancho já está desbloqueado na sua conta.');
        return;
      }
      const confirmed = await showConfirm('Deseja usar a Licença do Rancho? Isso desbloqueia o rancho, a criação de animais e libera os itens de rancho na loja.');
      if (!confirmed) return;
      const { error } = await supabase.from('users').update({ ranch_unlocked: true }).eq('id', userData.uid);
      if (error) { await showAlert('Não foi possível ativar a licença: ' + error.message); return; }
      updateUserDataLocally?.({ ranchUnlocked: true });
      await consumeItemQuantity(item.itemId, 1, item.id);
      fetchInventory();
      const openNow = await showConfirm('🏡 Rancho desbloqueado! Agora você pode criar animais, plantar na Horta e os itens de rancho aparecem na Loja.\n\nDeseja abrir o seu Rancho agora para iniciar o tutorial interativo passo a passo?');
      if (openNow) {
        window.dispatchEvent(new CustomEvent('open-ranch-modal'));
      }
      return;
    }

    if (item.gameEffect === 'unlock_skin') {
      const skinId = item.unlockedSkinId;
      if (!skinId) {
        await showAlert('Este buff não possui uma skin configurada corretamente.');
        return;
      }
      
      const { data: skinsSnap } = await supabase.from('preset_skins').select('*').eq('url', skinId);
      
      if (skinsSnap && skinsSnap.length > 0) {
        const skinData = skinsSnap[0] as any;
        const genderTarget = skinData.genderTarget || skinData.gender_target;
        const currentGender = userData.avatarConfig?.gender || 'male';
        if (genderTarget && genderTarget !== 'both' && genderTarget !== currentGender) {
          await showAlert(`Esta skin é exclusiva para o gênero ${genderTarget === 'male' ? 'Masculino' : 'Feminino'}. Mude o gênero do seu avatar para usá-la.`);
          return;
        }
      }
      
      const confirmed = await showConfirm(`Deseja usar este item para liberar a skin por ${item.buffDurationDays || 7} dias?`);
      if (!confirmed) return;
      
      const durationMs = (item.buffDurationDays || 7) * 24 * 60 * 60 * 1000;
      const currentExpiry = (userData.unlockedSkins || {})[skinId] || 0;
      const now = Date.now();
      
      const newExpiry = currentExpiry > now ? currentExpiry + durationMs : now + durationMs;
      
      const newUnlockedSkins = { ...userData.unlockedSkins, [skinId]: newExpiry };
      await supabase.from('users').update({ unlocked_skins: newUnlockedSkins }).eq('id', userData.uid);
      
      if (!userData.unlockedSkins) userData.unlockedSkins = {};
      userData.unlockedSkins[skinId] = newExpiry;
      if (updateUserDataLocally) {
        updateUserDataLocally({ unlockedSkins: newUnlockedSkins });
      }

      await consumeItemQuantity(item.itemId, 1, item.id);
      fetchInventory();
      await showAlert(`A skin foi ativada/estendida com sucesso e está disponível em "Personalizar Personagem"!`);
      return;
    }

    if (item.gameEffect === 'unlock_gender') {
      const confirmed = await showConfirm(`Deseja usar este item para liberar a troca de gênero por 15 minutos?`);
      if (!confirmed) return;
      
      const newUnlock = Date.now() + 15 * 60 * 1000;
      await supabase.from('users').update({ avatar_config: { ...userData.avatarConfig, genderUnlockUntil: newUnlock } }).eq('id', userData.uid);
      
      await consumeItemQuantity(item.itemId, 1, item.id);
      fetchInventory();
      await showAlert(`Seletor de gênero liberado por 15 minutos!`);
      return;
    }

    if (item.gameEffect === 'rename_character') {
      const { validateCharacterName, normalizeForComparison } = await import('../lib/nameValidation');
      
      const newName = await showPrompt(
        'Digite o novo nome do seu personagem (até 12 caracteres, sem acentos/espaços/símbolos):',
        userData.characterName || '',
        'Renomear Personagem'
      );
      
      if (!newName || newName.trim() === (userData.characterName || '')) return;
      
      const validation = validateCharacterName(newName);
      if (!validation.valid) {
        showToast(validation.error!, 'error');
        return;
      }
      
      const { data: existing } = await supabase.from('users')
        .select('id, character_name')
        .not('id', 'eq', userData.uid)
        .not('character_name', 'is', null);
      
      if (existing) {
        const normalizedNew = normalizeForComparison(newName);
        const conflict = existing.find(u => {
          const existingNorm = normalizeForComparison(u.character_name || '');
          return existingNorm === normalizedNew || 
                 existingNorm.includes(normalizedNew) || 
                 normalizedNew.includes(existingNorm);
        });
        
        if (conflict) {
          showToast('Este nome já está em uso ou é muito similar ao de outro personagem. Escolha outro nome.', 'error');
          return;
        }
      }
      
      await supabase.from('users').update({ character_name: newName.trim() }).eq('id', userData.uid);
      userData.characterName = newName.trim();
      
      await consumeItemQuantity(item.itemId, 1, item.id);
      fetchInventory();
      showToast(`Nome do personagem alterado para "${newName.trim()}"!`, 'success');
      return;
    }

    if (item.gameEffect === 'reduce_hp_cooldown') {
      const reductionMinutes = item.hpCooldownReductionMinutes || 10;
      const durationHours = item.buffDurationHours || 24;
      const durationMs = durationHours * 60 * 60 * 1000;
      const now = Date.now();

      const durationText = durationHours >= 24 
        ? `${Math.round(durationHours / 24)} dia(s)` 
        : `${durationHours} hora(s)`;

      const confirmed = await showConfirm(
        `Deseja usar "${item.itemTitle}" para acelerar a recarga de vida em ${reductionMinutes} minutos por coração (cada coração encherá em ${30 - reductionMinutes} min) durante ${durationText}?`
      );
      if (!confirmed) return;

      const currentExpiry = (userData.hpCooldownReductionUntil && userData.hpCooldownReductionUntil > now) 
        ? userData.hpCooldownReductionUntil 
        : now;
      const newExpiry = currentExpiry + durationMs;

      await supabase.from('users').update({
        hp_cooldown_reduction_until: newExpiry,
        hp_cooldown_reduction_minutes: reductionMinutes
      }).eq('id', userData.uid);

      userData.hpCooldownReductionUntil = newExpiry;
      userData.hpCooldownReductionMinutes = reductionMinutes;
      updateUserDataLocally({
        hpCooldownReductionUntil: newExpiry,
        hpCooldownReductionMinutes: reductionMinutes
      });

      await consumeItemQuantity(item.itemId, 1, item.id);
      fetchInventory();
      await showAlert(`Acelerador ativado com sucesso! Cada coração agora encherá em ${30 - reductionMinutes} minutos durante ${durationText}.`);
      return;
    }

    if (item.gameEffect === BAZAR_LICENSE_EFFECT) {
      await showAlert(`"${item.itemTitle}" é uma Licença de Venda do Bazar. Ela é consumida automaticamente quando você coloca um item à venda (em "Vender"), mantendo o anúncio ativo por ${item.buffDurationDays || 3} dia(s).`);
      return;
    }

    if (item.gameEffect === 'blacksmith_scroll') {
      const bonus = item.scrollChanceBonus ?? 30;
      await showAlert(`"${item.itemTitle}" é um Pergaminho do Ferreiro (+${bonus}% de chance de sucesso na forja e protege contra destruição; se falhar, o item regride 1 nível até o mínimo +0). Para utilizá-lo, acesse a aba "A Forja", selecione um equipamento e marque a opção do pergaminho.`);
      return;
    }

    if (item.gameEffect === 'break_item') {
      await showAlert(`"${item.itemTitle}" é um material bruto que pode ser lapidado ou triturado no Ferreiro. Acesse a aba "Forja" para transformá-lo em fragmentos.`);
      return;
    }

    if (item.gameEffect === 'fuse_item') {
      await showAlert(`"${item.itemTitle}" são fragmentos de minério que podem ser fundidos no Ferreiro. Junte a quantidade necessária e acesse a aba "Forja" para forjar lingotes.`);
      return;
    }

    if (item.gameEffect && item.gameEffect !== 'none' && item.gameEffect !== 'restore_hp' && item.gameEffect !== 'reduce_hp_cooldown' && item.gameEffect !== 'unlock_skin' && item.gameEffect !== 'unlock_gender' && item.gameEffect !== 'rename_character') {
      await showAlert(`O item "${item.itemTitle}" é um Poder de Jogo! Você só pode utilizá-lo de dentro de uma Missão/Desafio ativo.`);
      return;
    }

    const confirmed = await showConfirm(`Tem certeza que deseja consumir "${item.itemTitle}" agora? O professor precisará validar a ação na vida real.`);
    if (!confirmed) return;
    
    await consumeItemQuantity(item.itemId, 1, item.id);
    fetchInventory();
    await showAlert(`Você utilizou o item: ${item.itemTitle}! Avise seu professor para que ele valide o efeito.`);
  };

  const handleDropItemToTrash = async (item: UserItem) => {
    if (item.equipped) {
      await showAlert("Desequipe o item antes de jogá-lo fora!");
      return;
    }

    if (isStackableItemType(item.itemType) && item.count && item.count > 1) {
      setTrashModalItem(item);
      setTrashQuantity(1);
      return;
    }

    const result = await showConfirmWithCheckbox(
      `Tem certeza que deseja DESCARTAR 1x "${item.itemTitle}"? Ele ficará perdido e poderá ser encontrado por outros jogadores em missões.`,
      "Destruir item permanentemente (ninguém poderá encontrar)"
    );
    if (!result || !result.confirmed) return;
    
    if (isStackableItemType(item.itemType)) {
      // count === 1: o RPC move/deleta o registro DIRETO (sem consumir antes —
      // senão o registro some e o RPC retorna "item não encontrado").
      const { data: rpcData, error: dropErr } = await supabase.rpc('drop_user_item', { p_uid: userData.uid, p_doc_id: item.id, p_destroy: result.checked });
      if (dropErr) {
        console.error('drop_user_item RPC error:', dropErr);
        showToast(`Erro ao jogar fora o item: ${dropErr.message || 'desconhecido'}`, 'error');
        return;
      }
      if (rpcData && rpcData.ok === false) {
        showToast(rpcData.error || 'Não foi possível jogar fora o item.', 'error');
        return;
      }
    } else {
      const docToUpdate = item.docIds ? item.docIds[0] : item.id;
      const { data: rpcData, error: dropErr } = await supabase.rpc('drop_user_item', { p_uid: userData.uid, p_doc_id: docToUpdate, p_destroy: result.checked });
      if (dropErr) {
        console.error('drop_user_item RPC error:', dropErr);
        showToast(`Erro ao descartar o item: ${dropErr.message || 'desconhecido'}`, 'error');
        return;
      }
      if (rpcData && rpcData.ok === false) {
        showToast(rpcData.error || 'Não foi possível descartar o item.', 'error');
        return;
      }
    }
    
    fetchInventory();
    showToast(result.checked ? "Item destruído permanentemente!" : "Item jogado fora!", 'info');
  };

  const submitTrash = async (permanent: boolean) => {
    if (!trashModalItem) return;
    
    if (trashQuantity < 1 || trashQuantity > (trashModalItem.count || 1)) {
      await showAlert('Quantidade inválida!');
      return;
    }

    // Para itens empilháveis (consumíveis), consumir a quantidade primeiro
    // e depois marcar isDropped via RPC (sem FK inválido).
    if (isStackableItemType(trashModalItem.itemType)) {
      // Reduz a pilha; se sobrou algo e não é permanente, marca isDropped no registro
      await consumeItemQuantity(trashModalItem.itemId, trashQuantity, trashModalItem.id);
      if (!permanent) {
        // O item já foi consumido; inserir um registro de drop sem FK seria inválido.
        // Em vez disso, a RPC marca o item existente como isDropped (se ainda existir).
        // Como consumeItemQuantity pode ter deletado o registro, nada mais a fazer aqui.
      }
    } else {
      // Item não empilhável: usa a RPC que marca isDropped sem mudar student_id
      const docToUpdate = trashModalItem.docIds ? trashModalItem.docIds[0] : trashModalItem.id;
      const { data: rpcData, error: dropErr } = await supabase.rpc('drop_user_item', {
        p_uid: userData.uid,
        p_doc_id: docToUpdate,
        p_destroy: permanent
      });
      if (dropErr) {
        console.error('submitTrash RPC error:', dropErr);
        showToast(`Erro ao descartar item: ${dropErr.message || 'desconhecido'}`, 'error');
        return;
      }
      if (rpcData && rpcData.ok === false) {
        showToast(rpcData.error || 'Não foi possível descartar o item.', 'error');
        return;
      }
    }
    
    setTrashModalItem(null);
    setTrashQuantity(1);
    fetchInventory();
    showToast(permanent ? "Itens destruídos permanentemente!" : "Itens jogados fora!", 'info');
  };

  const handleItemDrop = async (dragItem: UserItem, targetItem: UserItem) => {
    if (!dragItem || dragItem.id === targetItem.id) return;

    if (dragItem.gameEffect === 'add_attribute') {
      if (targetItem.itemType !== 'equippable') {
        showToast("Você só pode usar este pergaminho em itens equipáveis!", 'error');
        return;
      }
      const targetDocId = targetItem.docIds ? targetItem.docIds[0] : targetItem.id;
      // Lê os adds FRESCOS do banco (o targetItem da interface pode estar desatualizado)
      const { data: currentData } = await supabase.from('user_items').select('data').eq('id', targetDocId).single();
      const freshAdds = toAddsArray(currentData?.data?.adds);
      const effectAdd = freshAdds.find((a: any) => isEffectAddType(a.type));
      // Se o item tem um ADD de EFEITO, o pergaminho AUMENTA a chance dele respeitando o range [min, max] da arma (90% sucesso, 10% falha)
      if (effectAdd) {
        await consumeItemQuantity(dragItem.itemId, 1, dragItem.id);
        const { data: storeItemSnap } = await supabase.from('store_items').select('data').eq('id', targetItem.itemId).single();
        const storeItemData = storeItemSnap?.data as any;
        const minChance = Number(storeItemData?.damageEffectMin ?? currentData?.data?.damageEffectMin ?? targetItem.damageEffectMin ?? 1);
        const maxChance = Number(storeItemData?.damageEffectMax ?? currentData?.data?.damageEffectMax ?? targetItem.damageEffectMax ?? 25);

        const res = enhanceEffectAdd(effectAdd.value, minChance, maxChance);
        const newChance = res.newValue;

        if (currentData) {
          await supabase.from('user_items').update({ data: { ...(currentData.data as any), adds: freshAdds.map((a: any) => a.type === effectAdd.type ? { ...a, value: newChance } : a) } }).eq('id', targetDocId);
        }
        invalidateEquippedItems(userData.uid);
        const effectName = EFFECT_ADD_LABELS[effectAdd.type as EffectAddType]?.label || effectAdd.type;
        if (res.isSuccess) {
          if (res.delta > 0) {
            showToast(`✨ SUCESSO! O efeito "${effectName}" foi aprimorado para ${newChance}% de chance (+${res.delta}%)! [Máx: ${res.max}%]`, 'success');
          } else {
            showToast(`✨ SUCESSO! O efeito "${effectName}" já está na força máxima permitida de ${res.max}%!`, 'success');
          }
        } else {
          showToast(`💥 FALHA no aprimoramento (10% de chance)! O efeito "${effectName}" perdeu ${res.delta}% de força e caiu para ${newChance}%. [Mín: ${res.min}%]`, 'error');
        }
        fetchInventory();
        return;
      }
      const currentAddsCount = freshAdds.length;
      const maxAddsLimit = getMaxAddsLimit(currentRank.name) ?? 2;
      if (currentAddsCount >= maxAddsLimit) {
        showToast(`Este item já possui o limite máximo de atributos extras (${maxAddsLimit})!`, 'error');
        return;
      }

      await consumeItemQuantity(dragItem.itemId, 1, dragItem.id);

      const isSuccess = Math.random() < 0.70;
      if (!isSuccess) {
        showToast("O pergaminho falhou e foi destruído... Mais sorte na próxima vez!", 'error');
        fetchInventory();
        return;
      }

      const amountToGenerate = 1;
      
      const { data: storeItemSnap } = await supabase.from('store_items').select('data').eq('id', targetItem.itemId).single();
      const storeItemData = storeItemSnap?.data as any;
      const globalGachaConfig = await fetchGlobalGachaConfig();

      const existingTypes = freshAdds.map((a: any) => a.type as AttributeType);
      const fixedWithoutDamage = (storeItemData?.fixedAttributes as ItemAdd[] | undefined)?.filter(f => f.type !== 'damage' && !existingTypes.includes(f.type as AttributeType));
      const newAdds = rollExactAttributes(
        amountToGenerate, 
        existingTypes, 
        storeItemData?.gachaConfig, 
        fixedWithoutDamage && fixedWithoutDamage.length > 0 ? fixedWithoutDamage : undefined, 
        (storeItemData?.useGlobalGacha ?? true) ? globalGachaConfig : undefined,
        getMaxAddsLimit(storeItemData?.minRankRequired)
      );
      const finalAdds = [...freshAdds, ...newAdds].slice(0, 4);

      if (currentData) {
        await supabase.from('user_items').update({ data: { ...(currentData.data as any), adds: finalAdds } }).eq('id', targetDocId);
      }
      
      invalidateEquippedItems(userData.uid);
      showToast("SUCESSO! O poder do pergaminho fluiu para o equipamento e gerou novos atributos!", 'success');
      fetchInventory();
    }
    else if (dragItem.gameEffect === 'reroll_attributes') {
      if (targetItem.itemType !== 'equippable') {
        showToast("Você só pode usar este pergaminho em itens equipáveis!", 'error');
        return;
      }
      const targetDocId = targetItem.docIds ? targetItem.docIds[0] : targetItem.id;
      // Lê os adds FRESCOS do banco (o targetItem da interface pode estar desatualizado)
      const { data: currentData } = await supabase.from('user_items').select('data').eq('id', targetDocId).single();
      const targetAdds = toAddsArray(currentData?.data?.adds);
      const currentAddsCount = targetAdds.length;
      if (currentAddsCount === 0) {
        showToast("Este item não possui atributos extras para rerolar!", 'error');
        return;
      }

      await consumeItemQuantity(dragItem.itemId, 1, dragItem.id);

      const { data: storeItemSnap } = await supabase.from('store_items').select('data').eq('id', targetItem.itemId).single();
      const storeItemData = storeItemSnap?.data as any;
      const globalGachaConfig = await fetchGlobalGachaConfig();

      const areAddsEqual = (addsA: ItemAdd[], addsB: ItemAdd[]) => {
        if (addsA.length !== addsB.length) return false;
        return addsA.every((a, i) => a.type === addsB[i].type && a.value === addsB[i].value);
      };

      // 1. O add de EFEITO: preserva ele e aprimora respeitando o range [min, max] da arma (90% sucesso, 10% falha)
      const minChance = Number(storeItemData?.damageEffectMin ?? currentData?.data?.damageEffectMin ?? targetItem.damageEffectMin ?? 1);
      const maxChance = Number(storeItemData?.damageEffectMax ?? currentData?.data?.damageEffectMax ?? targetItem.damageEffectMax ?? 25);

      let effectEnhanceResult: EnhanceEffectResult | null = null;
      const effectAdds = targetAdds
        .filter((a: any) => isEffectAddType(a.type))
        .map((a: any) => {
          const res = enhanceEffectAdd(a.value, minChance, maxChance);
          effectEnhanceResult = res;
          return { ...a, value: res.newValue };
        });

      // 2. Atributo DANO:
      // Se for modo 'forge', o pergaminho NÃO altera nada (preserva intacto).
      // Se for modo 'roll', sorteia um novo número inteiro entre -25% e +45%!
      let rolledDamageValue: number | null = null;
      const damageAdds = targetAdds
        .filter((a: any) => a.type === 'damage')
        .map((a: any) => {
          const storeFixed = storeItemData?.fixedAttributes?.find((f: any) => f.type === 'damage');
          const isForge = a.damageMode === 'forge' || storeFixed?.damageMode === 'forge';
          if (isForge) {
            return {
              ...a,
              damageMode: 'forge' as const,
              damagePerLevel: a.damagePerLevel || storeFixed?.damagePerLevel
            };
          }
          const minDmg = -25;
          const maxDmg = 45;
          const rolled = Math.floor(Math.random() * (maxDmg - minDmg + 1)) + minDmg;
          rolledDamageValue = rolled;
          return {
            ...a,
            value: rolled,
            damageMode: 'roll' as const
          };
        });

      // 3. Atributos normais (não efeito, não dano)
      const normalOldAdds = targetAdds.filter((a: any) => !isEffectAddType(a.type) && a.type !== 'damage');
      const normalCount = normalOldAdds.length;

      const storeFixedNoDamage = storeItemData?.fixedAttributes
        ? (storeItemData.fixedAttributes as ItemAdd[]).filter(f => f.type !== 'damage' && !isEffectAddType(f.type))
        : undefined;

      let newNormal: ItemAdd[] = [];
      let attempts = 0;
      do {
        newNormal = normalCount > 0 ? rollExactAttributes(
          normalCount,
          [],
          storeItemData?.gachaConfig,
          storeFixedNoDamage && storeFixedNoDamage.length > 0 ? storeFixedNoDamage : undefined,
          (storeItemData?.useGlobalGacha ?? true) ? globalGachaConfig : undefined,
          getMaxAddsLimit(storeItemData?.minRankRequired)
        ) : [];
        attempts++;
      } while (areAddsEqual(newNormal, normalOldAdds) && attempts < 10);

      const newAdds: ItemAdd[] = [...effectAdds, ...damageAdds, ...newNormal];

      if (currentData) {
        await supabase.from('user_items').update({ data: { ...(currentData.data as any), adds: newAdds } }).eq('id', targetDocId);
      }
      
      invalidateEquippedItems(userData.uid);
      if (rolledDamageValue !== null) {
        const sign = (rolledDamageValue as number) >= 0 ? '+' : '';
        showToast(`💥 SUCESSO! O Pergaminho do Aprimoramento definiu o Dano em ${sign}${rolledDamageValue}%!`, 'success');
      } else if (effectEnhanceResult) {
        const ef = effectAdds[0];
        const res = effectEnhanceResult as EnhanceEffectResult;
        const effectName = EFFECT_ADD_LABELS[ef.type as EffectAddType]?.label || ef.type;
        if (res.isSuccess) {
          if (res.delta > 0) {
            showToast(`✨ SUCESSO! O efeito "${effectName}" foi aprimorado para ${res.newValue}% de chance (+${res.delta}%)! [Máx: ${res.max}%]`, 'success');
          } else {
            showToast(`✨ SUCESSO! O efeito "${effectName}" já está na força máxima permitida de ${res.max}%!`, 'success');
          }
        } else {
          showToast(`💥 FALHA no aprimoramento (10% de chance)! O efeito "${effectName}" perdeu ${res.delta}% de força e caiu para ${res.newValue}%. [Mín: ${res.min}%]`, 'error');
        }
      } else {
        showToast("SUCESSO! O equipamento brilhou e seus atributos foram completamente renovados!", 'success');
      }
      fetchInventory();
    }
  };

  const submitSell = async () => {
    if (!sellModalItem) return;
    const price = parseInt(sellPrice, 10);
    if (isNaN(price) || price <= 0) {
      await showAlert('Digite um valor válido maior que zero!');
      return;
    }

    const minSalePriceCoins = sellModalItem.minSalePrice || 0;
    const isXp = preferredCurrency === 'xp';
    const minSalePrice = isXp ? Math.max(1, Math.floor(minSalePriceCoins / (economySettings?.coinToXPRatio || 10))) : minSalePriceCoins;
    
    if (minSalePrice > 0 && price < minSalePrice) {
      await showAlert(`Este item tem um preço mínimo de revenda de ${minSalePrice} ${isXp ? 'XP' : 'moedas'}. Você não pode colocar à venda por menos que isso.`);
      return;
    }

    // Licença de Venda no Bazar é obrigatória (define a validade do anúncio)
    const license = bazarLicenses.find(l => l.id === selectedLicenseId);
    if (!license) {
      await showAlert('Você precisa de uma Licença de Venda no Bazar para colocar itens à venda. Compre uma na Loja Oficial ou ganhe em missões.');
      return;
    }
    const buffDays = Math.min(15, license.buffDurationDays || 3);
    const saleExpiresAt = Date.now() + buffDays * 24 * 60 * 60 * 1000;
    const consumeLicense = async () => {
      if (isStackableItemType(license.itemType)) {
        await consumeItemQuantity(license.itemId, 1, license.id);
      } else {
        const docToDelete = license.docIds ? license.docIds[0] : license.id;
        await supabase.from('user_items').delete().eq('id', docToDelete);
      }
    };
    await consumeLicense();
    
    if (isStackableItemType(sellModalItem.itemType)) {
      if (sellQuantity < 1 || sellQuantity > (sellModalItem.count || 1)) {
        await showAlert('Quantidade inválida!');
        return;
      }
      
      await consumeItemQuantity(sellModalItem.itemId, sellQuantity, sellModalItem.id);
      
      const { id, count, docIds, ...itemDataToSell } = sellModalItem;
      let sellerClassName = '';
      let sellerClassColor = '';
      if (userData.classId) {
        const { data: classDoc } = await supabase.from('system_collections').select('*').eq('collection_name', 'classes').eq('id', userData.classId).single();
        if (classDoc) {
          const classData = classDoc.data as any;
          sellerClassName = classData.name || '';
          sellerClassColor = classData.color || '';
        }
      }

      await supabase.from('user_items').insert({
        student_id: userData.uid,
        item_id: sellModalItem.itemId,
        equipped: false,
        data: {
          ...itemDataToSell,
          quantity: sellQuantity,
          forSale: true,
          price: price,
          preferredCurrency: preferredCurrency,
          sellerName: userData.name,
          sellerClassName: (userData.role !== 'student' && !userData.studentViewActive) ? 'Staff' : sellerClassName,
          sellerClassColor: (userData.role !== 'student' && !userData.studentViewActive) ? '#f59e0b' : sellerClassColor,
          isStaffSeller: (userData.role !== 'student' && !userData.studentViewActive),
          sellerRole: userData.role,
          sellerPersuasion: totalEquippedStats.persuasion,
          saleExpiresAt,
          saleBuffDays: buffDays
        }
      });
    } else {
      let sellerClassName = '';
      let sellerClassColor = '';
      if (userData.classId) {
        const { data: classDoc } = await supabase.from('classes').select('*').eq('id', userData.classId).single();
        if (classDoc) {
          sellerClassName = classDoc.name || '';
          sellerClassColor = classDoc.color || '';
        }
      }

      const docToUpdate = sellModalItem.docIds ? sellModalItem.docIds[0] : sellModalItem.id;
      const { data: oldItem } = await supabase.from('user_items').select('data').eq('id', docToUpdate).single();
      if (oldItem) {
        await supabase.from('user_items').update({
          data: {
            ...(oldItem.data as any),
            forSale: true,
            price: price,
            preferredCurrency: preferredCurrency,
            sellerName: userData.name,
            sellerClassName: (userData.role !== 'student' && !userData.studentViewActive) ? 'Staff' : sellerClassName,
            sellerClassColor: (userData.role !== 'student' && !userData.studentViewActive) ? '#f59e0b' : sellerClassColor,
            isStaffSeller: (userData.role !== 'student' && !userData.studentViewActive),
            sellerRole: userData.role,
            sellerPersuasion: totalEquippedStats.persuasion,
            saleExpiresAt,
            saleBuffDays: buffDays
          }
        }).eq('id', docToUpdate);
      }
    }
    
    // Registra conquista de primeiro item anunciado no Bazar se ainda não tiver
    try {
      const userPrefs = (userData as any)?.inventory_preferences || {};
      if (!userPrefs.firstBazarListing) {
        const updatedPrefs = {
          ...userPrefs,
          firstBazarListing: {
            itemTitle: sellModalItem.itemTitle || (sellModalItem as any).title || 'Item',
            itemImageUrl: sellModalItem.itemImageUrl || (sellModalItem as any).imageUrl || '',
            timestamp: Date.now(),
            dateStr: new Date().toISOString()
          }
        };
        await supabase.from('users').update({ inventory_preferences: updatedPrefs }).eq('id', userData.uid);
        (userData as any).inventory_preferences = updatedPrefs;
      }
    } catch (bazarListingErr) {
      console.error('Erro ao registrar primeiro anúncio no bazar:', bazarListingErr);
    }

    setSellModalItem(null);
    setSellPrice('');
    setSellQuantity(1);
    setPreferredCurrency('xp');
    fetchInventory();
    window.dispatchEvent(new CustomEvent('bazar-badge-updated'));
    await showAlert('Item colocado à venda com sucesso!');
  };

  if (loading) return <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>Carregando Mochila...</div>;

  const fullBag = [
    ...memoryChestVirtualItems,
    ...items.filter(i => !i.equipped).filter(i => !isHiddenByRanchLock(i, ranchUnlocked)),
  ];
  const totalBagCount = fullBag.length;

  // Posição REAL de cada item na mochila (como aparece na guia "Todos") — define se o
  // item está num slot BLOQUEADO (excedente). Essa condição vale para TODAS as guias:
  // o mesmo item bloqueado em "Todos" continua bloqueado nos filtros.
  const fullTotal = Math.max(maxInventorySpace, totalBagCount);
  const fullSlots: (UserItem | null)[] = Array(fullTotal).fill(null);
  const fullUnplaced: UserItem[] = [];
  fullBag.forEach(item => {
    const idx = slotMap[item.id];
    if (idx !== undefined && idx >= 0 && idx < fullTotal && fullSlots[idx] === null) fullSlots[idx] = item;
    else fullUnplaced.push(item);
  });
  fullUnplaced.forEach(item => { const ei = fullSlots.indexOf(null); if (ei !== -1) fullSlots[ei] = item; else fullSlots.push(item); });
  const realSlotIndex = new Map<string, number>();
  fullSlots.forEach((it, i) => { if (it) realSlotIndex.set(it.id, i); });

  let bagItems = fullBag;

  if (searchQuery) bagItems = bagItems.filter(i => i.itemTitle.toLowerCase().includes(searchQuery.toLowerCase()));
  if (filterRarity !== 'all') bagItems = bagItems.filter(i => (i.rarity || 'common') === filterRarity);

  if (activeCategory !== 'Todos') {
    bagItems = bagItems.filter(i => {
      if (activeCategory === 'Consumíveis') return i.itemType === 'consumable';
      if (activeCategory === 'Rancho') return i.itemType === 'ranch' || i.gameEffect === RANCH_LICENSE_EFFECT;
      if (activeCategory === 'Ataque') {
        return ['two_handed', 'rightHand', 'leftHand'].includes(i.avatarPart || '') || 
               (i.avatarPart === 'hand' && i.itemCategory !== 'defense');
      }
      if (activeCategory === 'Defesa') {
        return ['head', 'body', 'legs', 'feet'].includes(i.avatarPart || '') || 
               (i.avatarPart === 'hand' && i.itemCategory === 'defense');
      }
      if (activeCategory === 'Outros') {
        return !['consumable'].includes(i.itemType) && 
               !['hand', 'two_handed', 'rightHand', 'leftHand', 'head', 'body', 'legs', 'feet'].includes(i.avatarPart || '');
      }
      return true;
    });
  }

  bagItems.sort((a, b) => (a.itemTitle || '').localeCompare(b.itemTitle || ''));

  // Guias filtradas (Ataque, Defesa, busca, raridade...): mostra APENAS os itens
  // filtrados, compactos — sem slots vazios "sobrando". A guia "Todos" (sem filtros)
  // mantém a grade real com as posições salvas.
  const isCompactView = activeCategory !== 'Todos' || !!searchQuery || filterRarity !== 'all';
  const totalSlotsToRender = isCompactView ? bagItems.length : Math.max(maxInventorySpace, totalBagCount);
  const slots: (UserItem | null)[] = Array(totalSlotsToRender).fill(null);

  if (isCompactView) {
    bagItems.forEach((item, i) => { slots[i] = item; });
  } else {
    const unplacedItems: UserItem[] = [];
    bagItems.forEach(item => {
      const idx = slotMap[item.id];
      if (idx !== undefined && idx >= 0 && idx < totalSlotsToRender && slots[idx] === null) {
        slots[idx] = item;
      } else {
        unplacedItems.push(item);
      }
    });
    unplacedItems.forEach(item => {
      const emptyIdx = slots.indexOf(null);
      if (emptyIdx !== -1) {
        slots[emptyIdx] = item;
      } else {
        slots.push(item);
      }
    });
  }

  const handleGridSwap = async (draggedItem: UserItem, targetIndex: number, targetItem: UserItem | null) => {
    if (draggedItem.id === targetItem?.id) return;
    
    // Combinar pilhas de itens empilháveis iguais (consumível ou outro)
    if (targetItem && areItemsStackableMatch(draggedItem, targetItem)) {
      const draggedQty = draggedItem.count || draggedItem.quantity || 1;
      const targetQty = targetItem.count || targetItem.quantity || 1;
      
      if (targetQty < 99) {
        const spaceLeft = 99 - targetQty;
        const transferAmount = Math.min(spaceLeft, draggedQty);
        
        if (transferAmount === draggedQty) {
          await supabase.from('user_items').delete().eq('id', draggedItem.id);
          if (slotMap[draggedItem.id] !== undefined) {
            const newMap = { ...slotMap };
            delete newMap[draggedItem.id];
            setSlotMap(newMap);
            if (userData.inventoryPreferences) {
              (userData.inventoryPreferences as any).slotMap = newMap;
            }
            await supabase.from('users').update({ inventory_preferences: { ...userData.inventoryPreferences, slotMap: newMap } }).eq('id', userData.uid);
          }
        } else {
          const { data: draggedData } = await supabase.from('user_items').select('data').eq('id', draggedItem.id).single();
          if (draggedData) await supabase.from('user_items').update({ data: { ...(draggedData.data as any), quantity: draggedQty - transferAmount } }).eq('id', draggedItem.id);
        }
        const { data: targetData } = await supabase.from('user_items').select('data').eq('id', targetItem.id).single();
        if (targetData) await supabase.from('user_items').update({ data: { ...(targetData.data as any), quantity: targetQty + transferAmount } }).eq('id', targetItem.id);
        
        setDraggedItem(null);
        fetchInventory();
        return;
      }
    }

    // If dropping a scroll onto a valid item, use the scroll instead of swapping!
    if (targetItem && ['add_attribute', 'remove_attribute', 'reroll_attributes'].includes(draggedItem.gameEffect || '')) {
      handleItemDrop(draggedItem, targetItem);
      setDraggedItem(null);
      return;
    }

    const newMap = { ...slotMap };
    const draggedOldIndex = slots.findIndex(s => s?.id === draggedItem.id);
    
    newMap[draggedItem.id] = targetIndex;
    if (targetItem) {
      newMap[targetItem.id] = draggedOldIndex;
    } else if (draggedOldIndex !== -1) {
      // It moved to an empty slot, clear its old slot mapping if we were tracking it
      // Wait, if it swaps with null, targetItem is null. The old slot becomes empty.
      // We just don't map anything to draggedOldIndex.
    }

    setSlotMap(newMap);
    setDraggedItem(null);
    await supabase.from('users').update({ inventory_preferences: { ...userData.inventoryPreferences, slotMap: newMap } }).eq('id', userData.uid);
  };

  const getGridItemStyle = () => {
    return { width: '100%', minHeight: viewMode === 'list' ? '60px' : 'auto' };
  };

  return (
    <div 
      ref={inventoryRef}
      style={{ animation: 'fadeIn 0.3s ease-out', display: 'flex', flexDirection: 'column', minHeight: '400px', height: 'auto' }}
      onDragOver={(e) => { e.preventDefault(); handleDragOverAutoScroll(e); }}
      onDrop={(e) => { e.preventDefault(); }}
    >
      <style>{`
        .inventory-item-card {
          transition: transform 0.2s;
        }
        .inventory-item-card:hover {
          transform: translateY(-5px);
        }
        }
        @media (max-width: 850px) {
          .inventory-layout {
            flex-direction: column !important;
          }
          .inventory-avatar-col {
            position: relative !important;
            top: 0 !important;
            width: 100% !important;
            margin-bottom: 2rem;
          }
        }
        @keyframes highlight-cascade {
          0% { box-shadow: 0 0 0px transparent; transform: scale(1); filter: brightness(1); }
          50% { box-shadow: 0 0 15px rgba(255, 215, 0, 0.6); transform: scale(1.05); filter: brightness(1.2); }
          100% { box-shadow: 0 0 0px transparent; transform: scale(1); filter: brightness(1); }
        }
        @media (max-width: 600px) {
          .inventory-tab-text { display: none; }
          .inventory-tab-btn { padding: 0.5rem !important; justify-content: center; width: 40px; height: 40px; }
          .inventory-tabs-container { gap: 0.25rem !important; }
        }
        /* Custom scrollbar for tabs */
        .inventory-tabs-container::-webkit-scrollbar { height: 4px; }
        .inventory-tabs-container::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 4px; }
      `}</style>

      <div style={{ paddingBottom: '0.75rem', borderBottom: '1px solid var(--border-glass)', marginBottom: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Package size={isMobile ? 18 : 22} color="var(--gold-primary)" />
            <h3 style={{ fontSize: isMobile ? '1.1rem' : '1.3rem', margin: 0 }}>Minha Mochila</h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <div style={{ color: 'var(--text-secondary)', fontSize: isMobile ? '0.7rem' : '0.85rem', background: 'rgba(0,0,0,0.3)', padding: isMobile ? '0.2rem 0.5rem' : '0.35rem 0.75rem', borderRadius: '12px' }}>
              Espaço: <strong style={{ color: currentSpaceOccupied >= maxInventorySpace ? 'var(--accent-red)' : 'var(--accent-green)' }}>{currentSpaceOccupied}</strong> / {maxInventorySpace}
            </div>
            {(userData?.role === 'admin' || userData?.role === 'superadmin') && (
              <button
                onClick={() => window.dispatchEvent(new CustomEvent('open-admin-console'))}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: isMobile ? '0.25rem 0.5rem' : '0.35rem 0.65rem',
                  background: 'rgba(16, 185, 129, 0.15)',
                  color: '#10b981',
                  borderRadius: '8px',
                  border: '1px solid rgba(16, 185, 129, 0.4)',
                  cursor: 'pointer',
                  transition: 'all 0.2s',
                }}
                title="Abrir Console Admin ( ' )"
              >
                <Terminal size={isMobile ? 14 : 16} />
                {!isMobile && <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>Console</span>}
              </button>
            )}
            <button
              onClick={() => setIsFiltersOpen(!isFiltersOpen)}
              style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', padding: isMobile ? '0.25rem 0.5rem' : '0.35rem 0.65rem', background: isFiltersOpen ? 'var(--btn-hover)' : 'var(--btn-bg)', color: 'var(--text-primary)', borderRadius: '8px', border: '1px solid var(--border-glass)', cursor: 'pointer', transition: 'all 0.2s' }}
              title="Mostrar / Ocultar Filtros"
            >
              <Filter size={isMobile ? 14 : 16} />
            </button>
          </div>
        </div>

        {/* Categorias Rápidas */}
        <div className="inventory-tabs-container" style={{ display: 'flex', gap: '0.4rem', flexWrap: 'nowrap', overflowX: 'auto', alignItems: 'center', marginBottom: isFiltersOpen ? '0.75rem' : '0.25rem', paddingBottom: '0.25rem' }}>
          {[
            { id: 'Todos', icon: <Sparkles size={14} /> },
            { id: 'Consumíveis', icon: <FlaskConical size={14} /> },
            { id: 'Ataque', icon: <Sword size={14} /> },
            { id: 'Defesa', icon: <Shield size={14} /> },
            { id: 'Outros', icon: <Package size={14} /> },
            ...(ranchUnlocked ? [{ id: 'Rancho', icon: <span style={{ fontSize: '0.85rem' }}>🐾</span> }] : []),
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveCategory(tab.id);
                setCascadeAnimationTrigger(Date.now());
                setTimeout(() => setCascadeAnimationTrigger(0), 2000);
              }}
              className="inventory-tab-btn"
              style={{
                display: 'flex', alignItems: 'center', gap: '0.3rem',
                padding: '0.35rem 0.7rem',
                borderRadius: '999px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.8rem',
                whiteSpace: 'nowrap',
                transition: 'all 0.2s ease',
                background: activeCategory === tab.id ? 'var(--gold-primary)' : 'var(--btn-bg)',
                color: activeCategory === tab.id ? 'var(--text-on-gold, #000000)' : 'var(--text-secondary)'
              }}
            >
              {tab.icon} <span className="inventory-tab-text">{tab.id}</span>
            </button>
          ))}
        </div>

        <MemoryChestsModal
          isOpen={isMemoryChestsOpen}
          onClose={() => setIsMemoryChestsOpen(false)}
          studentId={userData?.uid || ''}
          tenantId={tenantId || ''}
          studentXp={userData?.xp || 0}
          studentClassId={userData?.classId}
          initialYear={memoryChestInitialYear}
          onItemRedeemed={() => {
            fetchInventory();
            if (userData?.uid && tenantId) {
              loadStudentMemoryChests(userData.uid, tenantId).then(setMemoryChests).catch(() => {});
            }
            if (onEquip) onEquip();
          }}
        />

        {/* Barra de Filtros Retrátil */}
        {isFiltersOpen && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', animation: 'fadeIn 0.2s ease-out' }}>
            <div style={{ flex: 1, minWidth: '130px', display: 'flex', alignItems: 'center', background: 'rgba(0,0,0,0.3)', border: '1px solid var(--border-glass)', borderRadius: '8px', padding: '0 0.5rem' }}>
              <Search size={14} color="var(--text-secondary)" />
              <input type="text" placeholder="Buscar item..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} style={{ width: '100%', padding: '0.4rem', background: 'transparent', border: 'none', color: 'var(--text-primary)', outline: 'none', fontSize: '0.85rem' }} />
            </div>
            <select value={filterRarity} onChange={e => setFilterRarity(e.target.value)} style={{ padding: '0.4rem 0.6rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontSize: '0.85rem' }}>
              <option value="all">Raridades</option>
              <option value="common">Comum</option>
              <option value="uncommon">Incomum</option>
              <option value="rare">Raro</option>
              <option value="epic">Épico</option>
              <option value="mestre">Mestre</option>
              <option value="legendary">Lendário</option>
            </select>
            
            <div style={{ display: 'flex', gap: '0.2rem', background: 'rgba(0,0,0,0.3)', padding: '0.2rem', borderRadius: '8px', border: '1px solid var(--border-glass)' }}>
              <button onClick={() => { setViewMode('icons'); localStorage.setItem('inventory_viewMode', 'icons'); }} style={{ padding: '0.35rem', background: viewMode === 'icons' ? 'rgba(255,255,255,0.1)' : 'transparent', border: 'none', borderRadius: '4px', cursor: 'pointer', color: viewMode === 'icons'  ? 'var(--text-primary)' : 'var(--text-secondary)' }} title="Ícones (padrão)"><ImageIcon size={15} /></button>
              <button onClick={() => { setViewMode('grid-large'); localStorage.setItem('inventory_viewMode', 'grid-large'); }} style={{ padding: '0.35rem', background: viewMode === 'grid-large' ? 'rgba(255,255,255,0.1)' : 'transparent', border: 'none', borderRadius: '4px', cursor: 'pointer', color: viewMode === 'grid-large'  ? 'var(--text-primary)' : 'var(--text-secondary)' }} title="Grid Grande"><LayoutGrid size={15} /></button>
              <button onClick={() => { setViewMode('grid-small'); localStorage.setItem('inventory_viewMode', 'grid-small'); }} style={{ padding: '0.35rem', background: viewMode === 'grid-small' ? 'rgba(255,255,255,0.1)' : 'transparent', border: 'none', borderRadius: '4px', cursor: 'pointer', color: viewMode === 'grid-small'  ? 'var(--text-primary)' : 'var(--text-secondary)' }} title="Grid Pequeno"><Grid size={15} /></button>
              <button onClick={() => { setViewMode('list'); localStorage.setItem('inventory_viewMode', 'list'); }} style={{ padding: '0.35rem', background: viewMode === 'list' ? 'rgba(255,255,255,0.1)' : 'transparent', border: 'none', borderRadius: '4px', cursor: 'pointer', color: viewMode === 'list'  ? 'var(--text-primary)' : 'var(--text-secondary)' }} title="Lista"><ListIcon size={15} /></button>
            </div>
          </div>
        )}
      </div>

      <div 
        ref={scrollContainerRef}
        className="inventory-items-col" 
        onDragOver={handleDragOverAutoScroll}
        style={{ 
        flex: 1, 
        overflowY: 'auto', 
        overflowX: 'hidden',
        paddingRight: '0.25rem',
        display: 'grid', 
        gridTemplateColumns: viewMode === 'list' ? 'repeat(2, 1fr)' : (viewMode === 'icons' ? 'repeat(auto-fill, minmax(52px, 1fr))' : (viewMode === 'grid-small' ? 'repeat(auto-fill, minmax(65px, 1fr))' : 'repeat(auto-fill, minmax(85px, 1fr))')), 
        gap: '0.65rem',
        alignContent: 'start'
      }}>
          {slots.map((item, index) => {
            const isOverflow = (item ? (realSlotIndex.get(item.id) ?? index) : index) >= maxInventorySpace;
            
            if (item) {
              const isDragged = draggedItem?.id === item.id;
              const isFullyDragged = isDragged && (!item.count || item.count <= 1);
              const isPartiallyDragged = isDragged && (item.count && item.count > 1);
              const displayCount = isPartiallyDragged ? (item.count! - 1) : item.count;

              return (
                <div key={item.id || index} 
                  className={`inventory-item-card ${isFullyDragged ? '' : `rarity-${item.rarity || 'common'}`}`}
                  onClick={() => {
                    if (item.isMemoryChest && !isOverflow) {
                      setMemoryChestInitialYear(item.memoryChestYear ?? null);
                      setIsMemoryChestsOpen(true);
                    } else if ((item as any).isBankCardItem) {
                      setCardPreviewItem(item);
                    }
                  }}
                  onMouseEnter={(e) => {
                    if (!isOverflow && !draggedItem) {
                      setHoveredItem(item.id);
                      setMousePos({ x: e.clientX, y: e.clientY });
                    }
                  }}
                  onMouseLeave={() => setHoveredItem(null)}
                  onMouseMove={(e) => {
                    if (!draggedItem && hoveredItem === item.id) {
                      setMousePos({ x: e.clientX, y: e.clientY });
                    }
                  }}
                  draggable={!isOverflow}
                  onDragStart={(e) => {
                    setHoveredItem(null);
                    if (isOverflow) {
                      e.preventDefault();
                      return;
                    }
                    if (!isOverflow) {
                      const imgEl = e.currentTarget.querySelector('img');
                      if (imgEl) {
                        e.dataTransfer.setDragImage(imgEl, imgEl.width / 2, imgEl.height / 2);
                      }
                      e.dataTransfer.setData('text/plain', item.id);
                      e.dataTransfer.effectAllowed = 'move';
                      setDraggedItem(item);
                    } else {
                      e.preventDefault();
                    }
                  }}
                  onDragEnd={(e) => {
                    setHoveredItem(null);
                    setDraggedItem(null);
                    if (item.isMemoryChest || (item as any).isBankCardItem) return;
                    if (inventoryRef.current) {
                      const rect = inventoryRef.current.getBoundingClientRect();
                      const isOutside = e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
                      if (isOutside && e.dataTransfer.dropEffect === 'none') {
                        handleDropItemToTrash(item);
                      }
                    }
                  }}
                  onDragOver={(e) => {
                    if (!isOverflow && draggedItem && draggedItem.id !== item.id) {
                      e.preventDefault();
                      handleDragOverAutoScroll(e);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (!isOverflow && draggedItem) {
                      handleGridSwap(draggedItem, index, item);
                    }
                  }}
                  style={{ 
                    ...getGridItemStyle(),
                  background: isFullyDragged ? 'var(--btn-bg)' : 'var(--bg-card)', 
                  padding: viewMode === 'icons' ? '2px' : (viewMode === 'list' ? '0.4rem 0.5rem' : (viewMode === 'grid-small' ? '0.35rem' : '0.5rem')), 
                  borderRadius: '8px', 
                  animation: (item.isMemoryChest && highlightMemoryChestYear === item.memoryChestYear)
                    ? 'pulse 1.1s ease-in-out infinite'
                    : ((cascadeAnimationTrigger && item) ? `highlight-cascade 1.2s ease-out ${0.2 + index * 0.15}s` : undefined),
                  border: isFullyDragged
                    ? '2px dashed rgba(255,255,255,0.3)'
                    : ((item.isMemoryChest && highlightMemoryChestYear === item.memoryChestYear) ? '2px solid #fbbf24' : undefined),
                  display: 'flex', 
                  flexDirection: viewMode === 'list' ? 'row' : 'column', 
                  alignItems: viewMode === 'list' ? 'center' : 'stretch',
                  gap: viewMode === 'list' ? '0.5rem' : '0.25rem', 
                  position: 'relative',
                  zIndex: hoveredItem === item.id ? 100 : ((item.isMemoryChest && highlightMemoryChestYear === item.memoryChestYear) ? 20 : 1),
                  cursor: isOverflow ? 'not-allowed' : (item.isMemoryChest ? 'pointer' : 'grab'),
                  boxShadow: isFullyDragged
                    ? 'none'
                    : ((item.isMemoryChest && highlightMemoryChestYear === item.memoryChestYear) ? '0 0 22px rgba(251, 191, 36, 0.9), inset 0 0 12px rgba(251, 191, 36, 0.35)' : undefined),
                  opacity: isFullyDragged ? 0.5 : 1,
                  filter: isOverflow ? 'grayscale(100%)' : (isPartiallyDragged ? 'brightness(0.8)' : 'none'),
                  boxSizing: 'border-box',
                  ...(viewMode === 'list' ? { minWidth: 0, overflow: 'hidden' } : {})
                }}>
                    {isOverflow && (
                      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10, background: 'rgba(0,0,0,0.5)', borderRadius: '10px' }}>
                        <Lock size={32} color="var(--accent-red)" />
                      </div>
                    )}
                    
                    {hoveredItem === item.id && viewMode !== 'list' && (
                      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(20, 20, 30, 0.85)', backdropFilter: 'blur(4px)', borderRadius: '8px', display: 'flex', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: viewMode === 'icons' ? '2px' : '6px', zIndex: 1000, padding: viewMode === 'icons' ? '2px' : '0.25rem' }}>
                        {item.isMemoryChest ? (
                          <button
                            title={`Abrir Baú ${item.memoryChestYear}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMemoryChestInitialYear(item.memoryChestYear ?? null);
                              setIsMemoryChestsOpen(true);
                            }}
                            style={{ background: 'rgba(251, 191, 36, 0.25)', color: '#fbbf24', border: '1px solid rgba(251, 191, 36, 0.6)', padding: '0.25rem 0.45rem', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem', fontSize: viewMode === 'icons' ? '0.55rem' : '0.68rem', fontWeight: 700 }}
                          >
                            <Archive size={viewMode === 'icons' ? 11 : 14} />
                            {viewMode !== 'icons' && 'Abrir'}
                          </button>
                        ) : (item as any).isBankCardItem ? (
                          <button
                            title="Visualizar Cartão 3D"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCardPreviewItem(item);
                            }}
                            style={{ background: 'rgba(56, 189, 248, 0.25)', color: '#38bdf8', border: '1px solid rgba(56, 189, 248, 0.6)', padding: '0.25rem 0.45rem', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem', fontSize: viewMode === 'icons' ? '0.55rem' : '0.68rem', fontWeight: 700 }}
                          >
                            💳 {viewMode !== 'icons' && 'Ver'}
                          </button>
                        ) : (
                          <>
                        {item.itemType === 'equippable' && (!item.gameEffect || item.gameEffect === 'none') ? (
                          <button 
                            title={item.equipped ? '✔ Equipado' : 'Equipar'}
                            onClick={(e) => { e.stopPropagation(); handleEquip(item); }} 
                            style={{ background: item.equipped ? 'rgba(16, 185, 129, 0.2)' : 'var(--btn-bg)', color: item.equipped  ? 'var(--accent-green)'  : 'var(--text-primary)', border: item.equipped ? '1px solid var(--accent-green)' : '1px solid var(--border-glass)', padding: '0.2rem', borderRadius: '4px', cursor: 'pointer', transition: 'all 0.2s', display: 'flex', alignItems: 'center', justifyContent: 'center', width: viewMode === 'icons' ? '18px' : (viewMode === 'grid-small' ? '24px' : '28px'), height: viewMode === 'icons' ? '18px' : (viewMode === 'grid-small' ? '24px' : '28px') }}>
                            <Shield size={viewMode === 'icons' ? 10 : (viewMode === 'grid-small' ? 12 : 14)} />
                          </button>
                        ) : (
                          ['add_attribute', 'remove_attribute', 'reroll_attributes'].includes(item.gameEffect || '') ? (
                            <div title="Arraste para usar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--btn-bg)', color: 'var(--text-secondary)', padding: '0.2rem', borderRadius: '4px', border: '1px dashed rgba(255,255,255,0.2)', cursor: 'grab', width: viewMode === 'icons' ? '18px' : (viewMode === 'grid-small' ? '24px' : '28px'), height: viewMode === 'icons' ? '18px' : (viewMode === 'grid-small' ? '24px' : '28px') }}>
                              <Hand size={viewMode === 'icons' ? 10 : (viewMode === 'grid-small' ? 12 : 14)} />
                            </div>
                          ) : (
                            <button 
                              title="Usar Item"
                              onClick={(e) => { e.stopPropagation(); handleUseConsumable(item); }} 
                              style={{ background: 'rgba(251, 191, 36, 0.2)', color: 'var(--gold-primary)', border: '1px solid rgba(251, 191, 36, 0.3)', padding: '0.2rem', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', width: viewMode === 'icons' ? '18px' : (viewMode === 'grid-small' ? '24px' : '28px'), height: viewMode === 'icons' ? '18px' : (viewMode === 'grid-small' ? '24px' : '28px') }}>
                              <Zap size={viewMode === 'icons' ? 10 : (viewMode === 'grid-small' ? 12 : 14)} />
                            </button>
                          )
                        )}
                        <button 
                          title="Vender"
                          disabled={isOverflow}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (item.equipped) { showAlert("Desequipe antes de vender."); return; }
                            setSellModalItem(item);
                          }} 
                          style={{ background: 'rgba(59, 130, 246, 0.2)', color: '#60A5FA', border: '1px solid rgba(59, 130, 246, 0.3)', padding: '0.2rem', borderRadius: '4px', cursor: isOverflow ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: isOverflow ? 0.5 : 1, width: viewMode === 'icons' ? '18px' : (viewMode === 'grid-small' ? '24px' : '28px'), height: viewMode === 'icons' ? '18px' : (viewMode === 'grid-small' ? '24px' : '28px') }}>
                          <Coins size={viewMode === 'icons' ? 10 : (viewMode === 'grid-small' ? 12 : 14)} />
                        </button>
                        <button 
                          title="Jogar Fora"
                          disabled={isOverflow}
                          onClick={(e) => { e.stopPropagation(); handleDropItemToTrash(item); }} 
                          style={{ background: 'rgba(239, 68, 68, 0.2)', color: '#F87171', border: '1px solid rgba(239, 68, 68, 0.3)', padding: '0.2rem', borderRadius: '4px', cursor: isOverflow ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: isOverflow ? 0.5 : 1, width: viewMode === 'icons' ? '18px' : (viewMode === 'grid-small' ? '24px' : '28px'), height: viewMode === 'icons' ? '18px' : (viewMode === 'grid-small' ? '24px' : '28px') }}>
                          <Trash2 size={viewMode === 'icons' ? 10 : (viewMode === 'grid-small' ? 12 : 14)} />
                        </button>
                          </>
                        )}
                      </div>
                    )}
                    
                  {viewMode !== 'icons' && (
                    <div className={`rarity-badge ${item.rarity || 'common'}`}>
                      {getRarityLabel(item.rarity)}
                    </div>
                  )}
                    
                  <div style={{ 
                    position: 'relative', 
                    display: 'flex', 
                    justifyContent: 'center', 
                    alignItems: 'center', 
                    height: viewMode === 'icons' ? '40px' : (viewMode === 'grid-small' ? '36px' : (viewMode === 'list' ? '32px' : '48px')), 
                    width: viewMode === 'list' ? '32px' : (viewMode === 'icons' ? '40px' : 'fit-content'), 
                    margin: viewMode === 'list' ? '2px 0 0 0' : '0 auto', 
                    flexShrink: 0 
                  }}>
                    {item.isMemoryChest && item.memoryChestYear ? (
                      <MemoryChestIcon year={item.memoryChestYear} size={viewMode === 'icons' ? 38 : (viewMode === 'grid-small' ? 36 : (viewMode === 'list' ? 28 : 48))} />
                    ) : (item as any).isBankCardItem ? (
                      <BankCardSlotIcon tierId={(item as any).tierId} size={viewMode === 'icons' ? 34 : (viewMode === 'grid-small' ? 34 : (viewMode === 'list' ? 26 : 44))} />
                    ) : item.gameEffect === 'unlock_skin' && item.unlockedSkinId ? (
                      <SkinBuffIcon skinUrl={item.unlockedSkinId} durationDays={item.buffDurationDays || 7} size={viewMode === 'icons' ? 38 : (viewMode === 'grid-small' ? 36 : (viewMode === 'list' ? 28 : 48))} />
                    ) : (
                      <ItemIcon item={item} size={viewMode === 'icons' ? 38 : (viewMode === 'grid-small' ? 36 : (viewMode === 'list' ? 28 : 48))} />
                    )}

                    {displayCount && displayCount > 1 && (
                      <div style={{
                        position: 'absolute',
                        bottom: '1px',
                        right: '2px',
                        color: '#ffffff',
                        textShadow: '0 0 2px #000, 1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000',
                        fontSize: viewMode === 'grid-small' ? '0.72rem' : (viewMode === 'icons' ? '0.75rem' : '0.82rem'),
                        fontWeight: 800,
                        zIndex: 2,
                        pointerEvents: 'none',
                        lineHeight: 1,
                        userSelect: 'none'
                      }}>
                        {displayCount}
                      </div>
                    )}
                  </div>
                  
                  {viewMode === 'list' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', flex: 1, minWidth: 0, justifyContent: 'center' }}>
                      <h4 style={{ margin: 0, fontSize: '0.7rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.itemTitle}>{item.itemType === 'equippable' ? forgeItemName(item.itemTitle, item.forgeLevel || 0) : item.itemTitle}</h4>
                      <div style={{ display: 'flex', gap: '0.25rem', marginTop: '2px' }}>
                        <span style={{ 
                          fontSize: '0.6rem', 
                          color: 'var(--text-secondary)', 
                          background: 'rgba(255,255,255,0.05)',
                          padding: '0.1rem 0.3rem',
                          borderRadius: '4px',
                          border: '1px solid var(--border-glass)'
                        }}>
                          {item.isMemoryChest ? 'Baú de Lembrança' : (item as any).isBankCardItem ? 'Cartão Bancário' : (item.itemType === 'consumable' ? 'Consumível' : item.itemType === 'other' ? 'Material' : item.itemType === 'ranch' ? 'Rancho' : 'Equipável')}
                        </span>
                        <div style={{ display: 'flex', gap: '2px', marginLeft: 'auto', alignItems: 'center' }}>
                          {item.isMemoryChest ? (
                            <button
                              title={`Abrir Baú ${item.memoryChestYear}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setMemoryChestInitialYear(item.memoryChestYear ?? null);
                                setIsMemoryChestsOpen(true);
                              }}
                              style={{ background: 'rgba(251, 191, 36, 0.22)', color: '#fbbf24', border: '1px solid rgba(251, 191, 36, 0.5)', padding: '0.15rem 0.4rem', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.65rem', fontWeight: 700 }}
                            >
                              <Archive size={11} /> Abrir
                            </button>
                          ) : (item as any).isBankCardItem ? (
                            <button
                              title="Visualizar Cartão 3D"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCardPreviewItem(item);
                              }}
                              style={{ background: 'rgba(56, 189, 248, 0.22)', color: '#38bdf8', border: '1px solid rgba(56, 189, 248, 0.5)', padding: '0.15rem 0.4rem', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.65rem', fontWeight: 700 }}
                            >
                              💳 Ver
                            </button>
                          ) : (
                            <>
                          {item.itemType === 'equippable' && (!item.gameEffect || item.gameEffect === 'none') ? (
                            <button 
                              title={item.equipped ? '✔ Equipado' : 'Equipar'}
                              onClick={() => handleEquip(item)} 
                              style={{ background: item.equipped ? 'rgba(16, 185, 129, 0.2)' : 'var(--btn-bg)', color: item.equipped  ? 'var(--accent-green)'  : 'var(--text-primary)', border: item.equipped ? '1px solid var(--accent-green)' : '1px solid var(--border-glass)', padding: '0.2rem', borderRadius: '4px', cursor: 'pointer', transition: 'all 0.2s', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '22px', height: '22px' }}>
                              <Shield size={12} />
                            </button>
                          ) : (
                            ['add_attribute', 'remove_attribute', 'reroll_attributes'].includes(item.gameEffect || '') ? (
                              <div title="Arraste para usar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--btn-bg)', color: 'var(--text-secondary)', padding: '0.2rem', borderRadius: '4px', border: '1px dashed rgba(255,255,255,0.2)', cursor: 'grab', width: '22px', height: '22px' }}>
                                <Hand size={12} />
                              </div>
                            ) : (
                              <button 
                                title="Usar Item"
                                onClick={() => handleUseConsumable(item)} 
                                style={{ background: 'rgba(251, 191, 36, 0.2)', color: 'var(--gold-primary)', border: '1px solid rgba(251, 191, 36, 0.3)', padding: '0.2rem', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '22px', height: '22px' }}>
                                <Zap size={12} />
                              </button>
                            )
                          )}
                          <button 
                            title="Vender"
                            disabled={isOverflow}
                            onClick={() => {
                              if (item.equipped) { showAlert("Desequipe antes de vender."); return; }
                              setSellModalItem(item);
                              setSelectedLicenseId(bazarLicenses[0]?.id || '');
                            }} 
                            style={{ background: 'rgba(59, 130, 246, 0.2)', color: '#60A5FA', border: '1px solid rgba(59, 130, 246, 0.3)', padding: '0.2rem', borderRadius: '4px', cursor: isOverflow ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: isOverflow ? 0.5 : 1, width: '22px', height: '22px' }}>
                            <Coins size={12} />
                          </button>
                          <button 
                            title="Jogar Fora"
                            disabled={isOverflow}
                            onClick={() => handleDropItemToTrash(item)} 
                            style={{ background: 'rgba(239, 68, 68, 0.2)', color: '#F87171', border: '1px solid rgba(239, 68, 68, 0.3)', padding: '0.2rem', borderRadius: '4px', cursor: isOverflow ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: isOverflow ? 0.5 : 1, width: '22px', height: '22px' }}>
                            <Trash2 size={12} />
                          </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : viewMode === 'icons' ? (
                    <div style={{ textAlign: 'center', position: 'relative' }} />
                  ) : (
                    <div style={{ textAlign: 'center', position: 'relative' }}>
                      <h4 style={{ margin: '0 0 0.15rem 0', fontSize: viewMode === 'grid-small' ? '0.6rem' : '0.8rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.itemTitle}>{item.itemType === 'equippable' ? forgeItemName(item.itemTitle, item.forgeLevel || 0) : item.itemTitle}</h4>
                      <span style={{ fontSize: viewMode === 'grid-small' ? '0.55rem' : '0.7rem', color: 'var(--text-secondary)' }}>
                        {item.isMemoryChest ? 'Baú de Lembrança' : (item.itemType === 'consumable' ? 'Consumível' : item.itemType === 'other' ? 'Material' : item.itemType === 'ranch' ? 'Rancho' : 'Equipável')}
                      </span>
                      

                    </div>
                  )}
              </div>
            );
            } else {
              const isOverflowEmpty = index >= maxInventorySpace;
              return (
                <div key={`empty-${index}`} 
                  className="inventory-item-card"
                  onDragOver={(e) => { 
                    if (!isOverflowEmpty) { 
                      e.preventDefault(); 
                      handleDragOverAutoScroll(e); 
                    } 
                  }}
                  onDrop={(e) => { 
                    e.preventDefault(); 
                    if (draggedItem && !isOverflowEmpty) handleGridSwap(draggedItem, index, null); 
                  }}
                  style={{ 
                    ...getGridItemStyle(),
                  background: isOverflowEmpty ? 'rgba(0,0,0,0.35)' : 'var(--btn-bg)', 
                  borderRadius: '8px', 
                  border: isOverflowEmpty ? '2px solid rgba(239,68,68,0.35)' : '2px dashed var(--border-glass)', 
                  display: 'flex', 
                  justifyContent: 'center', 
                  alignItems: 'center',
                  minHeight: viewMode === 'list' ? '60px' : (viewMode === 'icons' ? '60px' : '100px'),
                  ...(viewMode === 'list' ? { boxSizing: 'border-box', minWidth: 0 } : {})
                }}>
                   {isOverflowEmpty
                     ? <Lock size={viewMode === 'grid-small' ? 18 : 28} color="var(--accent-red)" />
                     : <div style={{ width: viewMode === 'grid-small' ? '24px' : '32px', height: viewMode === 'grid-small' ? '24px' : '32px', background: 'var(--btn-bg)', borderRadius: '50%' }} />}
                </div>
              );
            }
          })}
        </div>

      {sellModalItem && typeof document !== 'undefined' && createPortal(
        <div 
          className="modal-overlay" 
          style={{ zIndex: 21000 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setSellModalItem(null);
          }}
        >
          <div 
            className="glass-panel modal-content modal-content-sm" 
            style={{ 
              maxHeight: '90vh', 
              overflowY: 'auto', 
              position: 'relative', 
              display: 'flex', 
              flexDirection: 'column',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.7)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, color: 'var(--gold-primary)', fontSize: '1.4rem' }}>Vender no Bazar do Jogador</h3>
              <button 
                onClick={() => setSellModalItem(null)} 
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                title="Fechar"
              >
                <X size={22} />
              </button>
            </div>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '1.25rem', fontSize: '0.9rem' }}>
              Ao colocar este item à venda, ele sairá da sua mochila. Uma taxa de 10% será descontada se outro jogador comprar.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', background: 'rgba(0,0,0,0.2)', padding: '0.85rem', borderRadius: '12px', marginBottom: '1.25rem' }}>
              {sellModalItem.itemImageUrl || sellModalItem.minecraftHeadValue ? (
                <ItemIcon item={sellModalItem} size={40} />
              ) : (
                <CachedImage src={sellModalItem.itemImageUrl} alt="" style={{ width: '40px', height: '40px', objectFit: 'contain' }} />
              )}
              <div>
                <strong>{sellModalItem.itemTitle}</strong>
                {sellModalItem.itemType === 'consumable' && (
                  <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Quantidade:</label>
                    <input 
                      type="number" 
                      min={1} 
                      max={sellModalItem.count || 1} 
                      value={sellQuantity}
                      onChange={e => setSellQuantity(Math.min(Math.max(1, parseInt(e.target.value) || 1), sellModalItem.count || 1))}
                      style={{ width: '60px', padding: '0.3rem', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', borderRadius: '4px' }}
                    />
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>/ {sellModalItem.count || 1}</span>
                  </div>
                )}
                {sellModalItem.itemType !== 'consumable' && (
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Quantidade a vender: 1</div>
                )}
              </div>
            </div>
            
            {/* Licença de Venda no Bazar (obrigatória) */}
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>
                Licença de Venda no Bazar <span style={{ color: 'var(--accent-red)' }}>*</span>
              </label>
              {bazarLicenses.length === 0 ? (
                <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '8px', padding: '0.75rem 1rem', fontSize: '0.85rem', color: '#f87171' }}>
                  Você não possui nenhuma Licença de Venda. Compre uma na Loja Oficial ou ganhe em missões para poder vender itens no Bazar.
                </div>
              ) : (
                <select
                  value={selectedLicenseId}
                  onChange={(e) => setSelectedLicenseId(e.target.value)}
                  style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
                >
                  {bazarLicenses.map(l => (
                    <option key={l.id} value={l.id}>
                      {l.itemTitle} — {l.buffDurationDays || 3} dia(s) de anúncio (restam {l.count || 1})
                    </option>
                  ))}
                </select>
              )}
              <p style={{ margin: '0.35rem 0 0 0', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                A licença é consumida ao colocar o item à venda. Quando o anúncio expirar, o item volta ao seu inventário automaticamente.
              </p>
            </div>

            {economyType === 'xp' && (
              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Moeda de Recebimento:</label>
                <select 
                  value={preferredCurrency} 
                  onChange={(e) => setPreferredCurrency(e.target.value as 'xp' | 'coins')}
                  style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
                >
                  <option value="xp">Receber em XP (Padrão)</option>
                  <option value="coins">Receber em Moedas</option>
                </select>
              </div>
            )}
            
            {(sellModalItem.minSalePrice ?? 0) > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.3)', borderRadius: '8px', padding: '0.6rem 1rem', marginBottom: '1rem' }}>
                <span style={{ fontSize: '1.1rem' }}>⚠️</span>
                <span style={{ fontSize: '0.85rem', color: 'var(--gold-primary)' }}>
                  Preço mínimo de revenda: <strong>
                    {preferredCurrency === 'xp' 
                      ? Math.max(1, Math.floor((sellModalItem.minSalePrice || 0) / (economySettings?.coinToXPRatio || 10))) + ' XP'
                      : (sellModalItem.minSalePrice || 0) + ' moedas'}
                  </strong>
                </span>
              </div>
            )}

            <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Preço de Venda</label>
            <input 
              type="number" 
              value={sellPrice} 
              onChange={e => setSellPrice(e.target.value)}
              className="login-input" 
              placeholder={`Mínimo: ${preferredCurrency === 'xp' ? Math.max(1, Math.floor((sellModalItem.minSalePrice || 0) / (economySettings?.coinToXPRatio || 10))) : (sellModalItem.minSalePrice || 1)}`}
              autoFocus
              min={preferredCurrency === 'xp' ? Math.max(1, Math.floor((sellModalItem.minSalePrice || 0) / (economySettings?.coinToXPRatio || 10))) : (sellModalItem.minSalePrice || 1)}
            />
            
            <div style={{ display: 'flex', gap: '1rem', marginTop: '1.75rem', position: 'sticky', bottom: 0, background: 'inherit', paddingTop: '0.5rem' }}>
              <button onClick={() => setSellModalItem(null)} className="login-btn" style={{ flex: 1, background: 'var(--bg-dark)', color: 'white' }}>Cancelar</button>
              <button onClick={submitSell} className="login-btn" style={{ flex: 1, background: 'var(--gold-primary)', color: 'var(--text-on-gold, #000000)' }}>Confirmar Venda</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {trashModalItem && typeof document !== 'undefined' && createPortal(
        <div 
          className="modal-overlay" 
          style={{ zIndex: 21000 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setTrashModalItem(null);
          }}
        >
          <div 
            className="glass-panel modal-content modal-content-sm" 
            style={{ 
              maxHeight: '90vh', 
              overflowY: 'auto', 
              position: 'relative', 
              display: 'flex', 
              flexDirection: 'column',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.7)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ marginTop: 0, marginBottom: 0, color: 'var(--accent-red)', fontSize: '1.4rem' }}>Jogar Item Fora</h3>
              <button 
                onClick={() => setTrashModalItem(null)} 
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                title="Fechar"
              >
                <X size={22} />
              </button>
            </div>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
              Selecione a quantidade que deseja descartar. Itens não destruídos poderão ser encontrados por outros jogadores em missões.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', background: 'rgba(0,0,0,0.2)', padding: '1rem', borderRadius: '12px', marginBottom: '1.5rem' }}>
              {trashModalItem.itemImageUrl || trashModalItem.minecraftHeadValue ? (
                <ItemIcon item={trashModalItem} size={40} />
              ) : (
                <CachedImage src={trashModalItem.itemImageUrl} alt="" style={{ width: '40px', height: '40px', objectFit: 'contain' }} />
              )}
              <div>
                <strong>{trashModalItem.itemTitle}</strong>
                <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Quantidade:</label>
                  <input 
                    type="range" 
                    min={1} 
                    max={trashModalItem.count || 1} 
                    value={trashQuantity}
                    onChange={e => setTrashQuantity(parseInt(e.target.value) || 1)}
                    style={{ width: '100px', accentColor: 'var(--accent-red)' }}
                  />
                  <input 
                    type="number" 
                    min={1} 
                    max={trashModalItem.count || 1} 
                    value={trashQuantity}
                    onChange={e => setTrashQuantity(Math.min(Math.max(1, parseInt(e.target.value) || 1), trashModalItem.count || 1))}
                    style={{ width: '50px', padding: '0.2rem', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', borderRadius: '4px', textAlign: 'center' }}
                  />
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>/ {trashModalItem.count || 1}</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '2rem' }}>
              <button onClick={() => setTrashModalItem(null)} style={{ flex: 1, padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'var(--bg-dark)', color: 'white', cursor: 'pointer', fontWeight: 'bold' }}>
                Cancelar
              </button>
              <button onClick={() => submitTrash(false)} style={{ flex: 1, padding: '0.75rem', borderRadius: '8px', border: 'none', background: 'var(--gold-primary)', color: 'var(--text-on-gold, #000000)', cursor: 'pointer', fontWeight: 'bold' }}>
                Jogar Fora
              </button>
              <button onClick={() => submitTrash(true)} style={{ flex: 1, padding: '0.75rem', borderRadius: '8px', border: 'none', background: 'var(--accent-red)', color: 'white', cursor: 'pointer', fontWeight: 'bold' }} title="Destruir Permanentemente">
                Destruir
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Tooltip Portal */}
      {hoveredItem && !draggedItem && (
        <ItemTooltip 
          item={items.find(i => i.id === hoveredItem)} 
          mousePos={mousePos} 
        />
      )}

      {/* Modal 3D do Cartão Bancário (dados ocultos + botão para ir ao Banco) */}
      {cardPreviewItem && createPortal(
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', backdropFilter: 'blur(6px)', zIndex: 10050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
          onClick={() => setCardPreviewItem(null)}
        >
          <div
            className="glass-panel"
            onClick={e => e.stopPropagation()}
            style={{ width: '460px', maxWidth: '95vw', padding: '1.4rem', border: '1px solid rgba(56,189,248,0.4)', background: 'var(--bg-dark)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}
          >
            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--text-primary)' }}>💳 {cardPreviewItem.itemTitle}</h3>
              <button onClick={() => setCardPreviewItem(null)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={20} /></button>
            </div>

            <BankCard3D
              tierId={(cardPreviewItem as any).tierId}
              cardNumberMasked={(cardPreviewItem as any).cardNumberMasked}
              holderName={userData.name || (cardPreviewItem as any).holderName || 'Titular'}
              expiryLabel={(cardPreviewItem as any).expiryLabel || '••/••'}
              revealDetails={false}
              maxWidth={370}
            />

            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', textAlign: 'center' }}>
              Por segurança, o número completo, a validade e o CVC ficam ocultos na mochila.
            </p>

            {onOpenBank && isBankUnlockedForStudent(userData.xp || 0, userData.classId) && (
              <button
                type="button"
                onClick={() => {
                  setCardPreviewItem(null);
                  onOpenBank();
                }}
                className="login-btn"
                style={{ width: '100%', padding: '0.65rem', background: 'var(--gold-primary)', color: 'var(--text-on-gold, #000)', border: 'none', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem' }}
              >
                <Landmark size={16} /> Ir para o Banco (Ver detalhes completos)
              </button>
            )}
          </div>
        </div>,
        document.body
      )}
      
    </div>
  );
}
