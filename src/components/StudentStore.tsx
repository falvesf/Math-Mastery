import { useState, useEffect, useRef } from 'react';
// @ts-ignore
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { ShoppingCart, Star, Coins, Store, Filter, Eye, X, ShieldAlert, Gift, Search, Edit3, Trash2, LayoutGrid, Grid, List as ListIcon, FlaskConical, Sword, Shield, Package, Sparkles, Swords, CreditCard } from 'lucide-react';
import type { UserData } from '../contexts/AuthContext';
import { isRanchUnlocked, isHiddenByRanchLock, isRanchLicense } from '../lib/ranch';
import { computeMaxInventorySpace, applyInventorySpaceEffect, fetchUserInventorySpace } from '../lib/inventorySlots';
import { useTenant } from '../contexts/TenantContext';
import { fetchEconomySettings } from '../lib/economy';
import { useDialog } from '../contexts/DialogContext';
import { RANKS, getRankForXp, resolveMinRankName, getMinRankIndex, getMaxAddsLimit } from '../lib/ranks';
// @ts-ignore
import { type ItemCategory, type AttributeType, type ItemAdd, rollItemAdds, calculateTotalStats, fetchGlobalGachaConfig, ATTRIBUTE_LABELS, isStackableItemType, getAddEffectiveValue } from '../lib/gacha';
// @ts-ignore
import { applyEffectAdd, isEffectAddType, EFFECT_ADD_LABELS, DAMAGE_EFFECTS } from '../lib/damageEffects';
import { forgeItemName, forgeAttributeValueWithConfig } from '../lib/forge';
import { fetchActiveCoin, fetchAnimalModels } from '../lib/model3d';
import { DROPPED_STUDENT_ID, getSafeUrl } from '../lib/utils';
import { fetchBazarPets, buyBazarPet, unlistPetFromBazar, type Pet } from '../lib/pets';
import { resolvePetGender } from '../lib/petCustomization';
import { computePetLifeState, formatPetAgeShort, lineageLabel, resolvePetVisualAppearance } from '../lib/petGenetics';
import MonsterThumb from './MonsterThumb';
import { getGlobalModelTransforms, loadGlobalItemTransforms } from '../lib/itemTransforms';
import type { StoreItem } from './AdminStoreManager';
import AvatarCharacter, { type EquippedItem } from './AvatarCharacter';
import SkinBuffIcon from './SkinBuffIcon';
import ItemIcon from './ItemIcon';
import ItemTooltip from './ItemTooltip';
import { processExpiredSales, formatSaleRemaining, getUnseenBazarCount, markBazarAsSeen } from '../lib/bazar';
import { enqueueRanchStagingItems, inferFoodWeightGrams, type RanchStagingKind } from '../lib/ranchMaterials';
import { generateSeedDesignUrl } from '../lib/seedDesigner';
import { creditBankCashback, getBankAccountTotalValue, getBankTierByTotal, isBankUnlockedForStudent, loadBankAccount, payWithBankCard, calculateCreditPlan, recordCryptoEconomySignal, type BankAccountTier } from '../lib/bank';

interface MarketItem {
  id: string;
  itemId: string;
  itemTitle: string;
  title?: string;
  itemType: 'consumable' | 'equippable' | 'other' | 'ranch';
  itemImageUrl: string;
  quantity: number;
  description?: string;
  itemDescription?: string;
  damageEffect?: string;
  damageEffectMin?: number;
  damageEffectMax?: number;
  price?: number;
  sellerName?: string;
  sellerClassName?: string;
  sellerClassColor?: string;
  itemCategory?: ItemCategory;
  baseAttributeType?: AttributeType;
  baseAttributeValue?: number;
  adds?: ItemAdd[];
  studentId: string;
  gameEffect?: string;
  avatarPart?: string;
  rarity?: string;
  gameModelUrl?: string;
  modelTextureUrl?: string;
  minecraftHeadValue?: string;
  modelTransforms?: any;
  forgeLevel?: number;
  forgeConfig?: any;
  unlockedSkinId?: string;
  buffDurationDays?: number;
  saleExpiresAt?: number;
  saleBuffDays?: number;
  hiddenFromMarket?: boolean;
}

const getAttributeName = (type: string) => {
  switch(type) {
    case 'attack': return 'Ataque';
    case 'defense': return 'Defesa';
    case 'xp': return 'XP Extra';
    case 'coins': return 'Moedas Extras';
    case 'vitality': return 'Vitalidade';
    case 'fortitude': return 'Fortitude';
    case 'persuasion': return 'Persuasão';
    case 'damage': return 'Dano';
    default: return type;
  }
};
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

// @ts-ignore
const CATEGORY_LABELS: Record<string, string> = {
  attack: '⚔️ Ataque',
  defense: '🛡️ Defesa',
  support: '✨ Suporte',
  none: '—',
};

// @ts-ignore
export default function StudentStore({ userData, equippedItems = [] }: { userData: UserData, equippedItems?: EquippedItem[] }) {
  const { showAlert, showConfirm, showPrompt, showToast } = useDialog();
  const { tenantId } = useTenant();
  const [activeTab, setActiveTab] = useState<'official' | 'market'>('official');
  const [showHiddenItems, setShowHiddenItems] = useState(false);
  const [bazarBadgeCount, setBazarBadgeCount] = useState<number>(0);

  const refreshBazarBadge = async () => {
    if (!userData?.uid) return;
    const count = await getUnseenBazarCount(userData.uid, tenantId, (userData as any).classId || (userData as any).turmaId);
    setBazarBadgeCount(count);
  };
  const ranchUnlocked = isRanchUnlocked(userData);
  const [officialCategoryTab, setOfficialCategoryTab] = useState<'all' | 'consumable' | 'attack' | 'defense' | 'ranch' | 'other'>('all');

  useEffect(() => {
    const applyStoreNav = (nav: { tab?: 'official' | 'market'; category?: any } | null | undefined) => {
      if (!nav) return;
      if (nav.tab === 'market') setActiveTab('market');
      else if (nav.tab === 'official') setActiveTab('official');
      if (nav.category) setOfficialCategoryTab(nav.category);
    };
    try {
      const pending = (window as any).__MM_PENDING_STORE_NAV__;
      if (pending) {
        applyStoreNav(pending);
        (window as any).__MM_PENDING_STORE_NAV__ = null;
      }
    } catch {}
    const onNav = (ev: Event) => {
      applyStoreNav((ev as CustomEvent)?.detail);
    };
    window.addEventListener('mm-assistant-store-nav', onNav);
    return () => window.removeEventListener('mm-assistant-store-nav', onNav);
  }, []);
  const [items, setItems] = useState<StoreItem[]>([]);
  const [marketItems, setMarketItems] = useState<MarketItem[]>([]);
  const [bazarPets, setBazarPets] = useState<Pet[]>([]);
  const [animalModels, setAnimalModels] = useState<any[]>([]);
  const [myInventoryCount, setMyInventoryCount] = useState(0);
  const [myConsumableQuantities, setMyConsumableQuantities] = useState<Record<string, number>>({});
  const [totalEquippedStats, setTotalEquippedStats] = useState(calculateTotalStats([], userData?.distributedStats));
  const [economyType, setEconomyType] = useState<'xp' | 'coins'>('coins');
  const [economySettings, setEconomySettings] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeCoin, setActiveCoin] = useState<any>(null);
  const [purchasing, setPurchasing] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const tooltipRef = useRef<HTMLDivElement>(null);

  // Mantém o tooltip dentro da tela (não corta nas bordas direita/inferior)
  useEffect(() => {
    if (hoveredItem && tooltipRef.current) {
      const el = tooltipRef.current;
      const rect = el.getBoundingClientRect();
      if (rect.right > window.innerWidth - 8) el.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`;
      if (rect.bottom > window.innerHeight - 8) el.style.top = `${Math.max(8, window.innerHeight - rect.height - 8)}px`;
    }
  }, [hoveredItem, mousePos]);
  
  // Presente (Gifting)
  const [students, setStudents] = useState<UserData[]>([]);
  const [giftingItemId, setGiftingItemId] = useState<string | null>(null);
  const [selectedGiftRecipient, setSelectedGiftRecipient] = useState<string>('');
  const [giftWrapItemIds, setGiftWrapItemIds] = useState<string[]>([]);
  
  // Market Buy Modal
  const [marketBuyModalItem, setMarketBuyModalItem] = useState<MarketItem | null>(null);
  const [marketBuyQuantity, setMarketBuyQuantity] = useState(1);
  const [marketBuyPaymentMethod, setMarketBuyPaymentMethod] = useState<'xp' | 'coins'>('xp');
  const [bankTier, setBankTier] = useState<BankAccountTier | null>(null);
  const [bankBalance, setBankBalance] = useState<number>(0);
  const [hasActiveCard, setHasActiveCard] = useState<boolean>(false);
  const [cardStatus, setCardStatus] = useState<'none' | 'locked' | 'active' | 'expired'>('none');
  const [cardCheckoutModal, setCardCheckoutModal] = useState<
    | { kind: 'official'; item: StoreItem; isGift: boolean; amount: number; label: string }
    | { kind: 'market'; amount: number; label: string }
    | null
  >(null);
  const [cardMode, setCardMode] = useState<'debit' | 'credit'>('debit');
  const [cardInstallments, setCardInstallments] = useState<number>(1);
  const [cardNumberInput, setCardNumberInput] = useState('');
  const [cardExpiryInput, setCardExpiryInput] = useState('');
  const [cardCvcInput, setCardCvcInput] = useState('');
  const [cardPinInput, setCardPinInput] = useState('');
  const [cardProcessing, setCardProcessing] = useState(false);

  const isSavedCardExpired = (expiry: string) => {
    const m = /^(\d{2})\/(\d{2})$/.exec((expiry || '').trim());
    if (!m) return true;
    const mm = Number(m[1]);
    const yy = 2000 + Number(m[2]);
    if (mm < 1 || mm > 12) return true;
    const now = new Date();
    const curY = now.getFullYear();
    const curM = now.getMonth() + 1;
    return yy < curY || (yy === curY && mm < curM);
  };

  const [savedCard, setSavedCard] = useState<{ number: string; last4: string; expiry: string } | null>(() => {
    try {
      const dbCard = (userData?.inventoryPreferences as any)?.savedBankCard;
      if (dbCard?.number && dbCard?.expiry) return dbCard;
      const raw = localStorage.getItem(`mm_saved_card_${userData?.uid || ''}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.number && parsed?.expiry) return parsed;
      }
    } catch {}
    return null;
  });
  const [useSavedCard, setUseSavedCard] = useState<boolean>(true);
  const [saveCardPrompt, setSaveCardPrompt] = useState<{ number: string; last4: string; expiry: string } | null>(null);

  const persistSavedCard = async (cardData: { number: string; last4: string; expiry: string } | null) => {
    setSavedCard(cardData);
    try {
      if (cardData) {
        localStorage.setItem(`mm_saved_card_${userData?.uid || ''}`, JSON.stringify(cardData));
      } else {
        localStorage.removeItem(`mm_saved_card_${userData?.uid || ''}`);
      }
    } catch {}
    if (userData?.uid) {
      const prefs = { ...((userData as any).inventoryPreferences || {}), savedBankCard: cardData };
      (userData as any).inventoryPreferences = prefs;
      await supabase.from('users').update({ inventory_preferences: prefs }).eq('id', userData.uid);
    }
  };

  useEffect(() => {
    if (cardCheckoutModal) {
      const validSaved = !!(savedCard && !isSavedCardExpired(savedCard.expiry));
      setUseSavedCard(validSaved);
      setCardCvcInput('');
      setCardPinInput('');
    }
  }, [cardCheckoutModal]);
  const isStaffUser = !!(userData && userData.role !== 'student' && !userData.studentViewActive);
  const bankUnlocked = isStaffUser || isBankUnlockedForStudent(userData?.xp || 0, userData?.classId);

  useEffect(() => {
    if (!userData?.uid || !tenantId) return;
    let active = true;
    loadBankAccount(userData.uid, tenantId)
      .then(acc => {
        if (!active) return;
        setBankBalance(acc.balance || 0);
        setBankTier(bankUnlocked ? getBankTierByTotal(getBankAccountTotalValue(acc)) : null);
        if (!acc.card) {
          setHasActiveCard(false);
          setCardStatus('none');
        } else if (new Date(acc.card.expiresAt).getTime() <= Date.now()) {
          setHasActiveCard(false);
          setCardStatus('expired');
        } else if (acc.card.locked) {
          setHasActiveCard(false);
          setCardStatus('locked');
        } else {
          setHasActiveCard(true);
          setCardStatus('active');
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [userData?.uid, tenantId, bankUnlocked]);

  // Preview Modal
  const [previewItem, setPreviewItem] = useState<StoreItem | MarketItem | null>(null);
  // Garante que os transforms do Debug 3D (globais) estejam carregados para o provador
  // e re-renderiza quando chegarem (senão o item aparece em posição padrão/aleatória).
  const [, setTransformsTick] = useState(0);
  useEffect(() => {
    const h = () => setTransformsTick(t => t + 1);
    window.addEventListener('avatar-transforms-updated', h);
    return () => window.removeEventListener('avatar-transforms-updated', h);
  }, []);
  useEffect(() => {
    if (previewItem) loadGlobalItemTransforms().catch(() => {});
  }, [previewItem]);

  // Filtros e View
  const [viewMode, setViewMode] = useState<'grid-large' | 'grid-small' | 'list'>(
    (localStorage.getItem('store_viewMode') as any) || 'list'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<string>(localStorage.getItem('store_filterType') || 'all');
  const [filterRarity, setFilterRarity] = useState<string>(localStorage.getItem('store_filterRarity') || 'all');
  const [sortBy, setSortBy] = useState<string>(localStorage.getItem('store_sortBy') || 'rarity-desc');
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem('store_viewMode', viewMode);
    localStorage.setItem('store_filterType', filterType);
    localStorage.setItem('store_filterRarity', filterRarity);
    localStorage.setItem('store_sortBy', sortBy);
  }, [viewMode, filterType, filterRarity, sortBy]);

  useEffect(() => {
    refreshBazarBadge();
    const handleUpdate = () => refreshBazarBadge();
    window.addEventListener('bazar-badge-updated', handleUpdate);
    return () => window.removeEventListener('bazar-badge-updated', handleUpdate);
  }, [userData?.uid, tenantId, (userData as any)?.classId, (userData as any)?.turmaId]);

  useEffect(() => {
    if (activeTab === 'market' && userData?.uid && marketItems.length > 0) {
      markBazarAsSeen(userData.uid, marketItems.map(i => i.id));
      setBazarBadgeCount(0);
    }
  }, [activeTab, marketItems, userData?.uid]);

  useEffect(() => {
    fetchStoreData();
  }, [tenantId]);

  // Ao alternar o modo "itens ocultos" (staff), recarrega a lista da loja
  useEffect(() => {
    fetchStoreData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHiddenItems]);

  // Moeda ativa (arte definida em Moldes 3D > Moedas)
  useEffect(() => {
    let isMounted = true;
    fetchActiveCoin(tenantId).then(m => { if (isMounted) setActiveCoin(m); });
    return () => { isMounted = false; };
  }, [tenantId]);

  // Enquanto o Bazar estiver aberto, processa anúncios expirados periodicamente
  // (buff vencido -> item volta ao inventário ou é ocultado sem espaço)
  useEffect(() => {
    if (activeTab !== 'market') return;
    const int = setInterval(() => { fetchStoreData(false); }, 60 * 1000);
    return () => clearInterval(int);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const fetchStoreData = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    const econ = await fetchEconomySettings(tenantId);
    setEconomyType(econ.currencyType);
    setEconomySettings(econ);

    // Buscar itens da loja: APENAS os locais da escola (catálogo montado pelo admin)
    let storeQuery = supabase.from('store_items').select('*').eq('active', true);
    if (tenantId) {
      storeQuery = storeQuery.eq('tenant_id', tenantId);
    } else {
      // Sem tenant: não listar itens órfãos de outras escolas (evita o "limbo")
      storeQuery = storeQuery.eq('tenant_id', '00000000-0000-0000-0000-000000000001');
    }
    const { data: storeSnap } = await storeQuery;
    const rawItems = (storeSnap || []).map((d: any) => ({ ...(d.data as any), id: d.id, price: d.price }));
    // Não aparecem na loja:
    // - itens "Transmutados" (só obtidos por transmutação);
    // - itens "Outros / Diversos" (materiais dropados por monstros/baús);
    // - itens com efeito de quebra ou fundição do ferreiro (break_item / fuse_item),
    //   para que só possam ser obtidos por missões/drops e refinados no ferreiro.
    // Staff (admin/teacher) pode revelá-los pelo ícone de olho para comprar direto / testar.
    const isHiddenFromStore = (i: any) =>
      i.isTransmuted ||
      i.type === 'other' ||
      i.gameEffect === 'break_item' ||
      i.gameEffect === 'fuse_item' ||
      ((i.gameEffect === 'ranch_seed') && (i.seedSource === 'drop_maze' || i.seedSource === 'drop_only')) ||
      isHiddenByRanchLock(i, ranchUnlocked) ||
      // Rancho já desbloqueado → a Licença do Rancho não fica mais disponível para compra.
      (ranchUnlocked && isRanchLicense(i));

    let ownsRanchLicense = false;
    if (userData.uid) {
      const { data: myItemsSnap } = await supabase.from('user_items').select('*').eq('student_id', userData.uid);
      let count = 0;
      const wrapIds: string[] = [];
      const consumableQuantities: Record<string, number> = {};
      const equippedItemsForStats: any[] = [];

      (myItemsSnap || []).forEach(doc => {
        const d = doc.data as any;
        if (!d.forSale && !d.isDropped && doc.student_id !== 'dropped' && doc.student_id !== DROPPED_STUDENT_ID) {
          if (isRanchLicense(d) || d.gameEffect === 'ranch_license') {
            ownsRanchLicense = true;
          }
          if (doc.equipped) {
            equippedItemsForStats.push(d);
          }
          if (isStackableItemType(d.itemType)) {
            const key = d.gameEffect === 'ranch_seed' ? `seed_${d.seedTargetFoodId || doc.item_id}` : doc.item_id;
            if (!doc.equipped) {
              consumableQuantities[key] = (consumableQuantities[key] || 0) + (d.quantity || 1);
            }
          } else {
            if (!doc.equipped) count++;
          }

          if (d.gameEffect === 'gift_wrap') {
            wrapIds.push(doc.id);
          }
        }
      });
      
      Object.values(consumableQuantities).forEach((qty) => {
         count += Math.ceil(qty / 99);
      });
      
      setMyConsumableQuantities(consumableQuantities);
      setMyInventoryCount(count);
      setGiftWrapItemIds(wrapIds);
      setTotalEquippedStats(calculateTotalStats(equippedItemsForStats, userData?.distributedStats));
    }

    // Gera automaticamente os pacotes de sementes compráveis na Loja (guia Rancho) para cada alimento (pet_feed) com seedSource !== 'drop_maze'
    const autoSeedItems: StoreItem[] = [];
    const existingExplicitSeedFoodIds = new Set(
      rawItems
        .filter((x: any) => x.gameEffect === 'ranch_seed' && x.seedTargetFoodId)
        .map((x: any) => String(x.seedTargetFoodId))
    );
    if (ranchUnlocked || isStaffUser) {
      for (const food of rawItems) {
        if (food.gameEffect !== 'pet_feed') continue;
        if (food.seedSource === 'drop_maze') continue;
        if (existingExplicitSeedFoodIds.has(String(food.id))) continue;
        const sTitle = food.seedName || `Semente de ${food.title}`;
        const vType = food.plantVisualType || 'plant';
        autoSeedItems.push({
          ...food,
          id: `__vseed__${food.id}`,
          _virtualSeedForFoodId: food.id,
          title: sTitle,
          description: `Pacote de sementes para cultivar ${food.title} na horta do seu Rancho (maturação: ${food.harvestTimeHours || 24}h · colher em até ${food.harvestWindowHours || 72}h).`,
          cost: Number(food.seedCost) > 0 ? Number(food.seedCost) : Math.max(15, Math.round((Number(food.cost) || 40) * 0.4)),
          type: 'ranch',
          gameEffect: 'ranch_seed',
          seedTargetFoodId: food.id,
          plantVisualType: vType,
          imageUrl: generateSeedDesignUrl(food.title, vType, food.imageUrl),
          minSalePrice: 0,
        } as any);
      }
    }

    const loaded: StoreItem[] = [
      ...rawItems.filter((i: any) => {
        if (showHiddenItems) return true;
        if (isHiddenFromStore(i)) return false;
        if (ownsRanchLicense && isRanchLicense(i)) return false;
        return true;
      }),
      ...autoSeedItems,
    ];
    setItems(loaded);

    let userQuery = supabase.from('users').select('*').eq('role', 'student');
    if (tenantId) {
      userQuery = userQuery.eq('tenant_id', tenantId);
    }
    const { data: userSnap } = await userQuery;
    const loadedStudents: UserData[] = [];
    (userSnap || []).forEach(d => {
       const u = d.data as UserData;
       loadedStudents.push({ ...u, uid: d.id, name: d.name, email: d.email, xp: d.xp, coins: d.coins, role: d.role, photoURL: d.photo_url, classId: d.class_id });
    });
    loadedStudents.sort((a, b) => {
      const classA = a.classId || 'Sem Turma';
      const classB = b.classId || 'Sem Turma';
      if (classA !== classB) {
        return classA.localeCompare(classB);
      }
      return a.name.localeCompare(b.name);
    });
    setStudents(loadedStudents);
    
    // Processar anúncios expirados (buff vencido -> item volta ao inventário
    // ou é ocultado do bazar até haver espaço) antes de listar o bazar.
    await processExpiredSales();

    const { data: marketSnap } = await supabase.from('user_items').select('*').eq('data->>forSale', 'true');
    const loadedMarket: MarketItem[] = [];
    (marketSnap || []).forEach(d => {
      const data = d.data as MarketItem;
      // Ocultos: buff expirado e vendedor sem espaço — não aparecem no bazar
      if (data.hiddenFromMarket === true) return;
      // Identifica se o vendedor é da Staff/Administração (sem turma fixa)
      const isSellerStaff = (data as any).isStaffSeller === true || 
        (data as any).sellerRole === 'admin' || 
        (data as any).sellerRole === 'superadmin' || 
        (data as any).sellerRole === 'teacher' ||
        data.sellerClassName === 'Staff' ||
        !data.sellerClassName;

      // Filtrar conforme o alcance configurado no Bazar (economia da escola)
      const scope = econ.bazarCommerceScope || 'all';
      if (scope === 'school' && tenantId && d.tenant_id !== tenantId) return;
      if (scope === 'class') {
        const sellerClass = data.sellerClassName || '';
        const myClass = userData?.classId || '';
        if (tenantId && d.tenant_id !== tenantId) return;
        // Staff/Admin fica SEMPRE liberado para todas as turmas!
        if (!isSellerStaff && myClass && sellerClass && sellerClass !== myClass) return;
      }
      const originalStoreItem = rawItems.find((si: any) => si.id === d.item_id);
      const patchedRarity = data.rarity || originalStoreItem?.rarity || 'common';
      const patchedDesc = data.description || (data as any).itemDescription || originalStoreItem?.description || '';
      const patchedCategory = data.itemCategory || originalStoreItem?.itemCategory;
      const patchedEffect = data.damageEffect || (originalStoreItem as any)?.damageEffect;
      const patchedEffectMin = (data as any).damageEffectMin ?? (originalStoreItem as any)?.damageEffectMin;
      const patchedEffectMax = (data as any).damageEffectMax ?? (originalStoreItem as any)?.damageEffectMax;
      const patchedFixed = (data as any).fixedAttributes || (originalStoreItem as any)?.fixedAttributes || [];
      const patchedForgeConfig = (data as any).forgeConfig || (originalStoreItem as any)?.forgeConfig;
      const patchedAdds = (data as any).adds || (originalStoreItem as any)?.adds || [];

      loadedMarket.push({
        ...(originalStoreItem || {}),
        ...data,
        id: d.id,
        itemId: d.item_id,
        rarity: patchedRarity,
        description: patchedDesc,
        itemCategory: patchedCategory,
        damageEffect: patchedEffect,
        damageEffectMin: patchedEffectMin,
        damageEffectMax: patchedEffectMax,
        fixedAttributes: patchedFixed,
        forgeConfig: patchedForgeConfig,
        adds: patchedAdds,
        forgeLevel: (data as any).forgeLevel || 0,
        title: (data as any).itemTitle || (data as any).title || originalStoreItem?.title || 'Item',
        itemTitle: (data as any).itemTitle || (data as any).title || originalStoreItem?.title || 'Item'
      });
    });
    setMarketItems(loadedMarket);

    try {
      const [bp, am] = await Promise.all([
        fetchBazarPets(tenantId),
        fetchAnimalModels(tenantId).catch(() => []),
      ]);
      setBazarPets(bp);
      setAnimalModels(am);
    } catch { /* noop */ }

    setLoading(false);
  };

  const handleBuyBazarPet = async (pet: Pet) => {
    const listing = pet.stats?.bazarListing;
    if (!listing || !userData?.uid) return;
    if (pet.student_id === userData.uid) {
      await unlistPetFromBazar(pet);
      setBazarPets(prev => prev.filter(p => p.id !== pet.id));
      showToast(`${pet.name || pet.species_name} foi retirado do Bazar e voltou ao seu rancho.`, 'success');
      return;
    }
    const price = Math.max(1, Number(listing.price) || 1);
    const { data: buyerRow } = await supabase.from('users').select('coins').eq('id', userData.uid).maybeSingle();
    const buyerCoins = Number(buyerRow?.coins ?? userData.coins ?? 0);
    if (buyerCoins < price) {
      showAlert('Você não tem moedas suficientes para comprar este animal.', 'Saldo Insuficiente');
      return;
    }
    const ok = await showConfirm(`Comprar ${pet.name || pet.species_name} (Nv.${pet.level}, Treino ${pet.training || 0}%) por ${price} moedas?`);
    if (!ok) return;
    setPurchasing(pet.id);
    try {
      await supabase.from('users').update({ coins: buyerCoins - price }).eq('id', userData.uid);
      if (userData) userData.coins = buyerCoins - price;
      const { data: sellerRow } = await supabase.from('users').select('coins').eq('id', pet.student_id).maybeSingle();
      if (sellerRow) {
        await supabase.from('users').update({ coins: Number(sellerRow.coins || 0) + price }).eq('id', pet.student_id);
      }
      await buyBazarPet(pet, userData.uid, userData.name || 'Jogador');
      setBazarPets(prev => prev.filter(p => p.id !== pet.id));
      showToast(`🎉 ${pet.name || pet.species_name} agora faz parte do seu Rancho!`, 'success');
      try { window.dispatchEvent(new CustomEvent('pets-changed')); } catch { /* noop */ }
    } catch (e: any) {
      showAlert(e?.message || 'Erro ao comprar pet no Bazar.', 'Erro');
    } finally {
      setPurchasing(null);
    }
  };

  const handlePurchase = async (item: StoreItem, isGift: boolean = false, paymentMethod?: 'xp' | 'coins', paidViaCard: boolean = false) => {
    if (!userData.uid) return;

    // Itens OCULTOS (transmutáveis / Material / Refino) só podem ser comprados por staff via RPC
    // validada no servidor — o aluno NÃO tem permissão e não consegue forçar a compra.
    const isHiddenItem = (item as any).isTransmuted === true || item.type === 'other' || item.gameEffect === 'break_item' || item.gameEffect === 'fuse_item';
    if (isHiddenItem) {
      const isStaff = userData.role !== 'student' && !userData.studentViewActive;
      if (!isStaff) {
        showToast('Este item só pode ser obtido através de missões, baús ou no Ferreiro.', 'error');
        return;
      }
      if (isGift) {
        showToast('Itens ocultos não podem ser presenteados.', 'error');
        return;
      }
      setPurchasing(item.id);

      const quantityToBuy = isStackableItemType(item.type) ? (quantities[item.id] || 1) : 1;
      let purchasedSuccessfully = false;

      // 1. Tenta a RPC no Supabase primeiro
      try {
        const { data, error } = await supabase.rpc('buy_hidden_store_item', { p_item_id: item.id });
        if (!error && data?.ok) {
          purchasedSuccessfully = true;
        } else {
          console.warn('buy_hidden_store_item RPC returned not ok, using staff direct fallback:', data?.error || error?.message);
        }
      } catch (err) {
        console.warn('buy_hidden_store_item RPC exception, using staff direct fallback:', err);
      }

      // Se a RPC comprou 1 item com sucesso, resta comprar o restante (se quantityToBuy > 1)
      let remaining = purchasedSuccessfully ? quantityToBuy - 1 : quantityToBuy;

      // 2. Fallback direto para staff: insere ou empilha os itens no inventário
      if (remaining > 0 && isStaff) {
        try {
          const isStackable = isStackableItemType(item.type);
          if (isStackable) {
            const { data: existingRows } = await supabase
              .from('user_items')
              .select('id, data')
              .eq('student_id', userData.uid)
              .eq('item_id', item.id)
              .eq('equipped', false);

            if (existingRows && existingRows.length > 0) {
              for (const row of existingRows) {
                if (remaining <= 0) break;
                const rowData = (row.data || {}) as any;
                const currentQty = Number(rowData.quantity) || 1;
                if (currentQty < 99) {
                  const space = 99 - currentQty;
                  const add = Math.min(space, remaining);
                  const updatedData = { ...rowData, quantity: currentQty + add };
                  await supabase.from('user_items').update({ data: updatedData }).eq('id', row.id);
                  remaining -= add;
                }
              }
            }
          }

          while (remaining > 0) {
            const qty = Math.min(remaining, 99);
            const itemPayload: any = {
              itemTitle: item.title,
              itemDescription: item.description || '',
              itemType: item.type || 'other',
              itemImageUrl: item.imageUrl || '',
gameEffect: item.gameEffect || 'none',
              spaceBonus: item.gameEffect === 'inventory_space' ? Math.max(1, Number((item as any).spaceBonus) || 5) : undefined,
              inventorySpaceDuration: item.gameEffect === 'inventory_space' ? Number((item as any).inventorySpaceDuration) ?? 7 : undefined,
              usableInQuest: item.usableInQuest || false,
              battleSoundUrl: (item as any).battleSoundUrl || '',
              quantity: qty,
              giftedBy: null,
              avatarPart: item.avatarPart || null,
              itemCategory: item.itemCategory || 'none',
              baseAttributeType: item.baseAttributeType || 'none',
              baseAttributeValue: item.baseAttributeValue || 0,
              forgeLevel: 0,
              gameModelUrl: item.gameModelUrl || '',
              keepMetal: (item as any).keepMetal || false,
              modelTextureUrl: item.modelTextureUrl || '',
              minecraftHeadValue: item.minecraftHeadValue || '',
              modelTransforms: item.modelTransforms || null,
              adds: applyEffectAdd([], (item as any).damageEffect, (item as any).damageEffectMin, (item as any).damageEffectMax),
              minSalePrice: item.minSalePrice || 0,
              rarity: item.rarity || 'common',
              unlockedSkinId: item.unlockedSkinId || '',
              buffDurationDays: item.buffDurationDays || 7,
              backColor: item.backColor || '',
              damageEffect: (item as any).damageEffect || 'none',
              damageEffectMin: (item as any).damageEffectMin ?? null,
              damageEffectMax: (item as any).damageEffectMax ?? null,
              forgeConfig: (item as any).forgeConfig || null,
              scrollChanceBonus: (item as any).gameEffect === 'blacksmith_scroll'
                ? ((item as any).scrollChanceBonus ?? 30)
                : ((item as any).scrollChanceBonus ?? null),
              breakTargetItemId: (item as any).breakTargetItemId || null,
              breakMinQty: (item as any).breakMinQty ?? null,
              breakMaxQty: (item as any).breakMaxQty ?? null,
              breakCost: (item as any).breakCost ?? null,
              fuseTargetItemId: (item as any).fuseTargetItemId || null,
              fuseRequiredQty: (item as any).fuseRequiredQty ?? null,
              fuseResultQty: (item as any).fuseResultQty ?? null,
              fuseCost: (item as any).fuseCost ?? null,
            };

            const insertRow: any = {
              student_id: userData.uid,
              item_id: item.id,
              equipped: false,
              data: itemPayload,
            };
            if ((item as any).tenant_id) {
              insertRow.tenant_id = (item as any).tenant_id;
            }

            const { error: insErr } = await supabase.from('user_items').insert(insertRow);
            if (insErr) throw insErr;
            remaining -= qty;
          }

          purchasedSuccessfully = true;
        } catch (fbErr: any) {
          console.error('Fallback purchase error:', fbErr);
          if (!purchasedSuccessfully) {
            showToast('Erro ao processar a compra do item oculto.', 'error');
            setPurchasing(null);
            return;
          }
        }
      }

      if (purchasedSuccessfully) {
        showToast(quantityToBuy > 1 ? `Compra realizada: ${quantityToBuy}x ${item.title}!` : `Compra realizada: ${item.title}!`, 'success');
        setPurchasing(null);
        fetchStoreData(false);
        return;
      } else {
        showToast('Permissão negada para comprar este item.', 'error');
        setPurchasing(null);
        return;
      }
    }

    const recipientId = isGift ? selectedGiftRecipient : userData.uid;
    if (isGift && !recipientId) {
      showToast("Por favor, selecione um aluno para presentear.", 'error');
      return;
    }

    // Presente: o DESTINATÁRIO precisa de espaço na mochila para receber.
    if (isGift && recipientId) {
      try {
        const recSpace = await fetchUserInventorySpace(recipientId);
        if (recSpace.free <= 0) {
          showToast('Inventário cheio! O destinatário não pode receber o presente agora (liberar espaço).', 'error');
          return;
        }
      } catch { /* se a checagem falhar, deixa prosseguir */ }
    }

    const isStaff = userData.role !== 'student' && !userData.studentViewActive;
    const method = paymentMethod || economyType;
    let quantityToBuy = (isStackableItemType(item.type) && !isRanchLicense(item)) ? (quantities[item.id] || 1) : 1;
    let wasCapped = false;
    let autoUseSpaceBuff = false;

    if (isRanchLicense(item) && !isGift) {
      const alreadyOwned = ranchUnlocked || (myConsumableQuantities[item.id] || 0) > 0;
      if (alreadyOwned) {
        showToast('Você já possui a Licença do Rancho (limite de 1 por jogador)!', 'error');
        return;
      }
      quantityToBuy = 1;
    }
    
    if (!isStaff) {
      const currentRank = getRankForXp(userData.xp || 0, (userData as any).classId);
      const currentRankIndex = RANKS.findIndex(r => r.name === currentRank.name) || 0;
      if (currentRankIndex < getMinRankIndex(item.minRankRequired)) {
        showToast(`Sua patente é muito baixa! Você precisa ser no mínimo ${resolveMinRankName(item.minRankRequired) || 'Sem Patente'} para comprar este item.`, 'error');
        return;
      }

      if (!isGift) {
        const extraSlotsFromFortitude = Math.floor(totalEquippedStats.fortitude / 1);
        const maxInventorySpace = computeMaxInventorySpace(userData, extraSlotsFromFortitude);
        const availableSlots = Math.max(0, maxInventorySpace - myInventoryCount);
        const isSpaceBuff = item.gameEffect === 'inventory_space';

        // SEM nenhum espaço disponível:
        if (availableSlots === 0) {
          if (isSpaceBuff) {
            // Buff de mochila: NÃO ocupa slot — é utilizado IMEDIATAMENTE na compra.
            autoUseSpaceBuff = true;
            quantityToBuy = 1;
          } else {
            showToast('Inventário cheio! Libere espaço (venda/jogue fora) para comprar este item.', 'error');
            return;
          }
        } else {
          let maxQuantityAllowed = 0;
          if (item.type === 'equippable') {
            maxQuantityAllowed = availableSlots > 0 ? 1 : 0;
          } else {
            const qKey = (item as any).gameEffect === 'ranch_seed'
              ? `seed_${(item as any).seedTargetFoodId || (item as any)._virtualSeedForFoodId || item.id}`
              : item.id;
            const currentQuantity = myConsumableQuantities[qKey] || 0;
            const capacityInLastSlot = currentQuantity === 0 ? 0 : (currentQuantity % 99 === 0 ? 0 : 99 - (currentQuantity % 99));
            const capacityFromNewSlots = availableSlots * 99;
            maxQuantityAllowed = capacityInLastSlot + capacityFromNewSlots;
          }

          if (maxQuantityAllowed === 0) {
            showToast('Inventário cheio! Libere espaço (venda/jogue fora) para comprar este item.', 'error');
            return;
          }

          if (quantityToBuy > maxQuantityAllowed) {
            quantityToBuy = maxQuantityAllowed;
            wasCapped = true;
          }
        }
      }
    }

    // Apply Persuasion discount + Bank Tier discount (max 60% combined)
    const discountMultiplier = Math.max(0.4, 1 - (totalEquippedStats.persuasion / 100) - (bankTier?.storeDiscountRate || 0));
    const ratio = economySettings?.coinToXPRatio || 10;
    
    const unitCost = Math.floor((economyType === 'xp' && method === 'coins') ? item.cost * ratio * discountMultiplier : item.cost * discountMultiplier);
    const finalCost = unitCost * quantityToBuy;
    const balanceToCheck = method === 'xp' ? (userData.xp || 0) : (userData.coins || 0);
    
    if (!isStaff && !paidViaCard && balanceToCheck < finalCost) {
      showToast(`Você não tem ${method === 'xp' ? 'XP' : 'Moedas'} suficiente para comprar ${quantityToBuy}x.`, 'error');
      return;
    }

    setPurchasing(item.id);

    try {
      if (isGift && !isStaff) {
        if (giftWrapItemIds.length === 0) {
          await showAlert("Você não tem nenhuma Caixa de Presente no inventário.");
          setPurchasing(null);
          return;
        }
        const boxIdToConsume = giftWrapItemIds[0];
        await supabase.from('user_items').delete().eq('id', boxIdToConsume);
        setGiftWrapItemIds(prev => prev.slice(1));
      }

      let newBalance = balanceToCheck;
      if (!isStaff && !paidViaCard) {
        newBalance = balanceToCheck - finalCost;
        if (method === 'xp') {
          await supabase.from('users').update({ xp: newBalance }).eq('id', userData.uid);
          userData.xp = newBalance;
        } else {
          await supabase.from('users').update({ coins: newBalance }).eq('id', userData.uid);
          userData.coins = newBalance;
        }
      }

      let finalAdds: ItemAdd[] = [];
      if (item.type === 'equippable') {
        const globalGachaConfig = await fetchGlobalGachaConfig();
        finalAdds = rollItemAdds(item.gachaConfig, item.fixedAttributes, (item.useGlobalGacha ?? true) ? globalGachaConfig : undefined, getMaxAddsLimit(item.minRankRequired));
      }

      // Buff de mochila comprado sem espaço: ATIVA na hora, não ocupa slot.
      if (autoUseSpaceBuff && !isGift) {
        const res = await applyInventorySpaceEffect(userData.uid, userData, item);
        if (!res.ok) {
          showToast('Erro ao ativar o buff de mochila: ' + res.message, 'error');
          setPurchasing(null);
          return;
        }
        showToast(`🎒 Buff de mochila ATIVADO automaticamente na compra! ${res.message}.`, 'success');
        setPurchasing(null);
        fetchStoreData(false);
        return;
      }
      
      let remainingToBuy = quantityToBuy;
      const realItemId = (item as any)._virtualSeedForFoodId || item.id;
      while (remainingToBuy > 0) {
        const qty = Math.min(remainingToBuy, 99);
        await supabase.from('user_items').insert({
          student_id: recipientId,
          item_id: realItemId,
          equipped: false,
          data: {
            itemTitle: item.title,
            itemDescription: item.description || '',
            itemType: item.type,
            itemImageUrl: item.imageUrl || '',
            gameEffect: item.gameEffect || 'none',
            seedTargetFoodId: (item as any).seedTargetFoodId || (item as any)._virtualSeedForFoodId || null,
            plantVisualType: (item as any).plantVisualType || null,
            usableInQuest: item.usableInQuest || false,
            battleSoundUrl: (item as any).battleSoundUrl || '',
            quantity: qty,
            giftedBy: isGift ? userData.name : null,
            avatarPart: item.avatarPart || null,
            itemCategory: item.itemCategory || 'none',
            baseAttributeType: item.baseAttributeType || 'none',
            baseAttributeValue: item.baseAttributeValue || 0,
            forgeLevel: 0,
            gameModelUrl: item.gameModelUrl || '',
            modelTextureUrl: item.modelTextureUrl || '',
            minecraftHeadValue: item.minecraftHeadValue || '',
            modelTransforms: item.modelTransforms || null,
            adds: applyEffectAdd(finalAdds, (item as any).damageEffect, (item as any).damageEffectMin, (item as any).damageEffectMax),
            minSalePrice: item.minSalePrice || 0,
            rarity: item.rarity || 'common',
            unlockedSkinId: item.unlockedSkinId || '',
            buffDurationDays: item.buffDurationDays || 7,
            backColor: item.backColor || '',
            damageEffect: (item as any).damageEffect || 'none',
            damageEffectMin: (item as any).damageEffectMin ?? null,
            damageEffectMax: (item as any).damageEffectMax ?? null,
            forgeConfig: (item as any).forgeConfig || null,
            scrollChanceBonus: (item as any).gameEffect === 'blacksmith_scroll'
              ? ((item as any).scrollChanceBonus ?? 30)
              : ((item as any).scrollChanceBonus ?? null),
            breakTargetItemId: (item as any).breakTargetItemId || null,
            breakMinQty: (item as any).breakMinQty ?? null,
            breakMaxQty: (item as any).breakMaxQty ?? null,
            breakCost: (item as any).breakCost ?? null,
            fuseTargetItemId: (item as any).fuseTargetItemId || null,
            fuseRequiredQty: (item as any).fuseRequiredQty ?? null,
            fuseResultQty: (item as any).fuseResultQty ?? null,
            fuseCost: (item as any).fuseCost ?? null
          }
        });
        remainingToBuy -= qty;
      }

      let cbText = '';
      if (!isStaff && method === 'coins' && tenantId && finalCost > 0) {
        recordCryptoEconomySignal(tenantId, 'store_spend', finalCost).catch(() => {});
      }
      if (!isStaff && method === 'coins' && tenantId && finalCost > 0 && (bankTier?.cashbackRate || 0) > 0) {
        try {
          const cb = await creditBankCashback(userData.uid, tenantId, finalCost, item.title);
          if (cb && cb.cashback > 0) {
            cbText = ` • 💳 Cashback ${cb.tier.accountName}: +${cb.cashback} moedas no banco!`;
          }
        } catch { /* noop */ }
      }

      // Envia representação física para a borda do Rancho (balde d'água, ração em g/kg, caixote de frutas, fardo de palha, kit cerca)
      try {
        const eff = String(item.gameEffect || '');
        const rKind = String((item as any).ranchKind || '');
        const nm = String(item.title || '').toLowerCase();
        const isWater = (rKind === 'water_refill' || (!rKind && (eff === 'ranch_item' || eff === 'pet_feed') && /\b(água|agua|balde d'água|galão)\b/i.test(nm))) && rKind !== 'water_pump' && !nm.includes('bebed');
        const itemsToStage: Array<{ kind: RanchStagingKind; title: string; itemId?: string; imageUrl?: string; weightGrams?: number; quantity: number; level?: number; ranchKind?: string }> = [];
        if (isWater) {
          for (let q = 0; q < Math.min(10, quantityToBuy); q++) {
            itemsToStage.push({ kind: 'water_bucket', title: item.title, itemId: item.id, imageUrl: item.imageUrl, quantity: 1 });
          }
        } else if (eff === 'ranch_item' && rKind === 'hay') {
          for (let q = 0; q < Math.min(8, quantityToBuy); q++) {
            itemsToStage.push({ kind: 'hay_bale', title: item.title, itemId: item.id, imageUrl: item.imageUrl, quantity: 1, ranchKind: rKind, level: Number((item as any).ranchLevel) || 1 });
          }
        } else if (eff === 'ranch_item' && rKind === 'pen_fence') {
          for (let q = 0; q < Math.min(6, quantityToBuy); q++) {
            itemsToStage.push({ kind: 'fence_kit', title: item.title, itemId: item.id, imageUrl: item.imageUrl, quantity: 10, ranchKind: rKind, level: Number((item as any).ranchLevel) || 1 });
          }
        } else if (eff === 'pet_feed' || item.consumableAnimPreset === 'eat_food') {
          const wGrams = inferFoodWeightGrams({ weightGrams: (item as any).weightGrams, feedHours: (item as any).feedHours, title: item.title });
          const isFruit = wGrams < 250 && !/ra[çc][ãa]o|feno|saco/i.test(nm);
          if (isFruit) {
            itemsToStage.push({ kind: 'fruit_crate', title: item.title, itemId: item.id, imageUrl: item.imageUrl, weightGrams: wGrams, quantity: quantityToBuy });
          } else {
            for (let q = 0; q < Math.min(8, quantityToBuy); q++) {
              itemsToStage.push({ kind: 'ration_bag', title: item.title, itemId: item.id, imageUrl: item.imageUrl, weightGrams: wGrams, quantity: 1 });
            }
          }
        } else if (eff === 'ranch_item') {
          itemsToStage.push({ kind: 'structure_crate', title: item.title, itemId: item.id, imageUrl: item.imageUrl, quantity: quantityToBuy, ranchKind: rKind || undefined, level: Number((item as any).ranchLevel) || 1 });
        }
        if (itemsToStage.length > 0) {
          enqueueRanchStagingItems(recipientId, (item as any).tenant_id || tenantId || null, itemsToStage).catch(() => {});
        }
      } catch { /* noop */ }

      if (wasCapped) {
        showToast(`Espaço insuficiente na mochila! A compra foi ajustada para ${quantityToBuy}x ${item.title}.${cbText}`, 'success');
      } else {
        showToast((isGift ? "Presente enviado com sucesso!" : `Compra realizada: ${quantityToBuy}x ${item.title}!`) + cbText, 'success');
      }

      if (isGift) {
        try {
          const prevPrefs = (userData as any)?.inventory_preferences || {};
          if (!prevPrefs.firstGiftSent) {
            const recipientStudent = students.find(s => s.uid === recipientId);
            const newPrefs = {
              ...prevPrefs,
              firstGiftSent: {
                recipientName: recipientStudent?.name || 'Colega',
                itemTitle: item.title,
                itemImageUrl: item.imageUrl || '',
                timestamp: Date.now(),
                dateStr: new Date().toISOString()
              }
            };
            await supabase.from('users').update({ inventory_preferences: newPrefs }).eq('id', userData.uid);
            (userData as any).inventory_preferences = newPrefs;
          }
        } catch (prefErr) {
          console.error('Erro ao registrar primeiro presente enviado:', prefErr);
        }
      }
      
      setGiftingItemId(null);
      setSelectedGiftRecipient('');
      
      // Atualiza o limite de mochila e balance
      fetchStoreData(false);
    } catch (err) {
      showToast('Erro ao processar o pagamento.', 'error');
    }
    setPurchasing(null);
  };

  const submitMarketBuy = async (paidViaCard: boolean = false) => {
    if (!userData.uid || !marketBuyModalItem) return;
    
    const isStaff = userData.role !== 'student' && !userData.studentViewActive;
    const currentBalance = economyType === 'xp' 
      ? (marketBuyPaymentMethod === 'xp' ? (userData.xp || 0) : (userData.coins || 0)) 
      : (userData.coins || 0);
      
    // Calcule o preço total
    // O preço base é marketBuyModalItem.price.
    // Se pagar em moedas num sistema XP, é 10x mais caro.
    let basePrice = marketBuyModalItem.price || 0;
    let unitCost = basePrice;
    if (economyType === 'xp' && marketBuyPaymentMethod === 'coins') {
      unitCost = basePrice * (economySettings?.coinToXPRatio || 10);
    }
    const totalCost = unitCost * marketBuyQuantity;
    
    if (!isStaff && !paidViaCard && currentBalance < totalCost) {
      await showAlert(`Você não tem saldo suficiente para comprar este item.`);
      return;
    }

    const currentRank = getRankForXp(userData.xp || 0, (userData as any).classId);
    // @ts-ignore
    const currentRankIndex = RANKS.findIndex(r => r.name === currentRank.name) || 0;
    const extraSlotsFromFortitude = Math.floor(totalEquippedStats.fortitude / 1);
    const maxInventorySpace = computeMaxInventorySpace(userData, extraSlotsFromFortitude);
    if (!isStaff && myInventoryCount >= maxInventorySpace) {
      await showAlert("Sua mochila está cheia!");
      return;
    }

    setPurchasing(marketBuyModalItem.id);

    try {
      if (!isStaff && !paidViaCard) {
        const newBalance = currentBalance - totalCost;
        if (economyType === 'xp') {
          if (marketBuyPaymentMethod === 'xp') {
            await supabase.from('users').update({ xp: newBalance }).eq('id', userData.uid);
            userData.xp = newBalance;
          } else {
            await supabase.from('users').update({ coins: newBalance }).eq('id', userData.uid);
            userData.coins = newBalance;
          }
        } else {
          await supabase.from('users').update({ coins: newBalance }).eq('id', userData.uid);
          userData.coins = newBalance;
        }
      }

      const { data: sellerSnap } = await supabase.from('users').select('*').eq('id', marketBuyModalItem.studentId).single();
      if (sellerSnap) {
        const sellerPref = (marketBuyModalItem as any).preferredCurrency || economyType;
        const persuasionBonus = (marketBuyModalItem as any).sellerPersuasion ? (basePrice * ((marketBuyModalItem as any).sellerPersuasion / 100)) : 0;
        
        let sellerUnitReceive = basePrice;
        if (sellerPref === 'coins' && economyType === 'xp') {
          sellerUnitReceive = basePrice * (economySettings?.coinToXPRatio || 10);
        }
        const netValuePerUnit = Math.floor((sellerUnitReceive * 0.90) + persuasionBonus);
        const totalNetValue = netValuePerUnit * marketBuyQuantity;

        if (sellerPref === 'xp') {
          const sellerXp = (sellerSnap.xp || 0) + totalNetValue;
          await supabase.from('users').update({ xp: sellerXp }).eq('id', marketBuyModalItem.studentId);
        } else {
          const sellerCoins = (sellerSnap.coins || 0) + totalNetValue;
          await supabase.from('users').update({ coins: sellerCoins }).eq('id', marketBuyModalItem.studentId);
        }

        // Registra conquista de primeira venda no Bazar para o vendedor
        try {
          const sellerPrefs = (sellerSnap as any).inventory_preferences || {};
          if (!sellerPrefs.firstBazarSale) {
            const updatedSellerPrefs = {
              ...sellerPrefs,
              firstBazarSale: {
                itemTitle: (marketBuyModalItem as any).itemTitle || (marketBuyModalItem as any).title || 'Item',
                itemImageUrl: (marketBuyModalItem as any).itemImageUrl || (marketBuyModalItem as any).imageUrl || '',
                buyerName: userData.name || 'Outro Jogador',
                timestamp: Date.now(),
                dateStr: new Date().toISOString()
              }
            };
            await supabase.from('users').update({ inventory_preferences: updatedSellerPrefs }).eq('id', marketBuyModalItem.studentId);
          }
        } catch (bazarSaleErr) {
          console.error('Erro ao registrar primeira venda no bazar:', bazarSaleErr);
        }
      }

      if (marketBuyQuantity < (marketBuyModalItem.quantity || 1)) {
        const { data: oldItem } = await supabase.from('user_items').select('data').eq('id', marketBuyModalItem.id).single();
        if (oldItem) await supabase.from('user_items').update({ data: { ...(oldItem.data as any), quantity: (marketBuyModalItem.quantity || 1) - marketBuyQuantity } }).eq('id', marketBuyModalItem.id);
        
        const { id, docIds, count, forSale, price, sellerName, sellerPersuasion, preferredCurrency, ...itemDataToDuplicate } = marketBuyModalItem as any;
        await supabase.from('user_items').insert({
          student_id: userData.uid,
          item_id: marketBuyModalItem.itemId,
          equipped: false,
          data: {
            ...itemDataToDuplicate,
            quantity: marketBuyQuantity
          }
        });
      } else {
        const { data: oldItem } = await supabase.from('user_items').select('data').eq('id', marketBuyModalItem.id).single();
        if (oldItem) await supabase.from('user_items').update({
          student_id: userData.uid,
          data: {
            ...(oldItem.data as any),
            forSale: false,
            price: null,
            sellerName: null,
            sellerPersuasion: null,
            preferredCurrency: null,
            saleExpiresAt: null,
            saleBuffDays: null,
            hiddenFromMarket: null
          }
        }).eq('id', marketBuyModalItem.id);
      }

      let cbText = '';
      const paidWithCoins = economyType === 'coins' || marketBuyPaymentMethod === 'coins';
      if (!isStaff && paidWithCoins && tenantId && totalCost > 0) {
        recordCryptoEconomySignal(tenantId, 'store_spend', totalCost).catch(() => {});
      }
      if (!isStaff && paidWithCoins && tenantId && totalCost > 0 && (bankTier?.cashbackRate || 0) > 0) {
        try {
          const cb = await creditBankCashback(userData.uid, tenantId, totalCost, marketBuyModalItem.title || marketBuyModalItem.itemTitle || 'Item');
          if (cb && cb.cashback > 0) {
            cbText = ` • 💳 Cashback ${cb.tier.accountName}: +${cb.cashback} moedas no banco!`;
          }
        } catch { /* noop */ }
      }

      showToast(`Compra no Mercado realizada com sucesso!${cbText}`, 'success');
      setMarketBuyModalItem(null);
      window.dispatchEvent(new CustomEvent('bazar-badge-updated'));
      fetchStoreData(false);

    } catch (err) {
      showToast('Erro ao processar a compra no mercado.', 'error');
    }
    setPurchasing(null);
  };

  const handleCancelSale = async (item: MarketItem) => {
    const isStaff = userData.role !== 'student' && !userData.studentViewActive;
    const currentRank = getRankForXp(userData.xp || 0, (userData as any).classId);
    // @ts-ignore
    const currentRankIndex = RANKS.findIndex(r => r.name === currentRank.name) || 0;
    const extraSlotsFromFortitude = Math.floor(totalEquippedStats.fortitude / 1);
    const maxInventorySpace = computeMaxInventorySpace(userData, extraSlotsFromFortitude);

    if (!isStaff && myInventoryCount >= maxInventorySpace) {
      await showAlert("Sua mochila está cheia! Você não pode cancelar a venda enquanto não tiver espaço para receber o item de volta.");
      return;
    }

    const confirmed = await showConfirm(`Tem certeza que deseja cancelar a venda de "${item.itemTitle}"? Ele voltará para sua mochila.`);
    if (!confirmed) return;

    try {
      const { data: oldItem } = await supabase.from('user_items').select('data').eq('id', item.id).single();
      if (oldItem) await supabase.from('user_items').update({
        data: { ...(oldItem.data as any), forSale: false, price: null, sellerName: null, saleExpiresAt: null, saleBuffDays: null, hiddenFromMarket: null }
      }).eq('id', item.id);
      await showAlert("Venda cancelada! O item voltou para sua mochila.");
      fetchStoreData(false);
    } catch (err) {
      await showAlert("Erro ao cancelar a venda.");
    }
  };

  const handleEditPrice = async (item: MarketItem) => {
    const priceStr = await showPrompt(`Digite o novo preço para "${item.itemTitle}":`, item.price?.toString() || '');
    if (!priceStr) return;
    
    const price = parseInt(priceStr, 10);
    if (isNaN(price) || price <= 0) {
      await showAlert("Valor inválido!");
      return;
    }

    try {
      const { data: oldItem } = await supabase.from('user_items').select('data').eq('id', item.id).single();
      if (oldItem) await supabase.from('user_items').update({
        data: { ...(oldItem.data as any), price: price }
      }).eq('id', item.id);
      await showAlert("Preço atualizado com sucesso!");
      fetchStoreData(false);
    } catch (err) {
      await showAlert("Erro ao atualizar o preço.");
    }
  };

  if (loading) return <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>Carregando a loja...</div>;

  const currentBalance = economyType === 'xp' ? (userData.xp || 0) : (userData.coins || 0);
  const coinUrl = activeCoin?.open_url || activeCoin?.url || '';
  const currentRank = getRankForXp(userData.xp || 0, (userData as any).classId);
  const currentRankIndex = RANKS.findIndex(r => r.name === currentRank.name) || 0;
  
  const extraSlotsFromFortitude = Math.floor(totalEquippedStats.fortitude / 1);
  const maxInventorySpace = computeMaxInventorySpace(userData, extraSlotsFromFortitude);

  const getProcessedItems = () => {
    let result = [...items];
    const isStaff = userData.role !== 'student' && !userData.studentViewActive;
    
    // Esconde os itens se a patente do aluno for menor que a exigida, e só exibe estruturas de Rancho Nível 1 na Loja (evolução Nv.2+ é feita no Rancho com refines)
    if (!isStaff) {
      result = result.filter(i => {
        if (getMinRankIndex(i.minRankRequired) > currentRankIndex) return false;
        if (i.gameEffect === 'ranch_item' && Number((i as any).ranchLevel || 1) > 1) return false;
        return true;
      });
    }

    if (searchQuery) {
      result = result.filter(i => i.title.toLowerCase().includes(searchQuery.toLowerCase()) || i.description.toLowerCase().includes(searchQuery.toLowerCase()));
    }
    
    if (officialCategoryTab === 'consumable') {
      result = result.filter(i => i.type === 'consumable');
    } else if (officialCategoryTab === 'attack') {
      result = result.filter(i => i.type === 'equippable' && i.itemCategory === 'attack');
    } else if (officialCategoryTab === 'defense') {
      result = result.filter(i => i.type === 'equippable' && i.itemCategory === 'defense');
    } else if (officialCategoryTab === 'other') {
      result = result.filter(i =>
        (i.type === 'equippable' && i.itemCategory !== 'attack' && i.itemCategory !== 'defense') ||
        i.type === 'other' ||
        (!ranchUnlocked && !isStaffUser && i.gameEffect === 'ranch_license')
      );
    } else if (officialCategoryTab === 'ranch') {
      result = result.filter(i => i.type === 'ranch' || i.gameEffect === 'ranch_license' || i.gameEffect === 'pet_feed' || i.gameEffect === 'ranch_seed');
    }

    if (filterType !== 'all') result = result.filter(i => i.type === filterType);
    if (filterRarity !== 'all') result = result.filter(i => (i.rarity || 'common') === filterRarity);
    
    result.sort((a, b) => {
      if (sortBy === 'name-asc') return a.title.localeCompare(b.title);
      if (sortBy === 'name-desc') return b.title.localeCompare(a.title);
      if (sortBy === 'price-asc') return a.cost - b.cost;
      if (sortBy === 'price-desc') return b.cost - a.cost;
      if (sortBy === 'rarity-desc') {
        const order: Record<string, number> = { legendary: 6, mestre: 5, epic: 4, rare: 3, uncommon: 2, common: 1 };
        return (order[b.rarity || 'common'] || 1) - (order[a.rarity || 'common'] || 1);
      }
      if (sortBy === 'rarity-asc') {
        const order: Record<string, number> = { legendary: 6, mestre: 5, epic: 4, rare: 3, uncommon: 2, common: 1 };
        return (order[a.rarity || 'common'] || 1) - (order[b.rarity || 'common'] || 1);
      }
      return 0;
    });
    return result;
  };

  const getProcessedMarketItems = () => {
    let result = [...marketItems];
    const isStaff = userData.role !== 'student' && !userData.studentViewActive;
    
    // Esconde itens do mercado se a patente do aluno for menor que a exigida
    if (!isStaff) {
      result = result.filter(i => {
        // Encontrar o item original para checar a patente mínima (já que o marketItem pode não ter)
        const originalItem = items.find(storeI => storeI.id === i.itemId);
        const minRank = originalItem ? getMinRankIndex(originalItem.minRankRequired) : 0;
        return minRank <= currentRankIndex;
      });
    }

    if (searchQuery) result = result.filter(i => i.itemTitle.toLowerCase().includes(searchQuery.toLowerCase()));
    if (filterType !== 'all') result = result.filter(i => i.itemType === filterType);
    if (filterRarity !== 'all') result = result.filter(i => (i.rarity || 'common') === filterRarity);
    
    result.sort((a, b) => {
      if (sortBy === 'name-asc') return a.itemTitle.localeCompare(b.itemTitle);
      if (sortBy === 'name-desc') return b.itemTitle.localeCompare(a.itemTitle);
      if (sortBy === 'price-asc') return (a.price || 0) - (b.price || 0);
      if (sortBy === 'price-desc') return (b.price || 0) - (a.price || 0);
      return 0;
    });
    return result;
  };

  const processedItems = getProcessedItems();
  const processedMarketItems = getProcessedMarketItems();

  const getGridStyle = () => {
    if (viewMode === 'grid-small') return { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '0.5rem' };
    if (viewMode === 'list') return { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))', gap: '0.5rem' };
    return { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '0.5rem' };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 180px)', minHeight: '520px', animation: 'fadeIn 0.3s ease-out' }}>
      {previewItem && typeof document !== 'undefined' && createPortal(
        <div 
          className="modal-overlay" 
          style={{ zIndex: 21000 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewItem(null);
          }}
        >
          <div className="glass-panel modal-content modal-content-sm" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', background: 'var(--bg-dark)', border: '2px solid var(--border-color)', borderRadius: '16px', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 20px 50px rgba(0, 0, 0, 0.7)' }}>
            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.2rem', color: 'var(--text-primary)' }}>
                Prévia: {((previewItem as any).type || (previewItem as any).itemType) === 'equippable'
                  ? forgeItemName(
                      (previewItem as StoreItem).title || (previewItem as MarketItem).itemTitle,
                      (previewItem as any).forgeLevel || 0
                    )
                  : ((previewItem as StoreItem).title || (previewItem as MarketItem).itemTitle)}
              </h3>
              <button onClick={() => setPreviewItem(null)} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="Fechar">
                <X size={24} />
              </button>
            </div>
            
            <div style={{ height: '380px', width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', background: 'var(--bg-card)', borderRadius: '12px', overflow: 'hidden' }}>
              {(() => {
                let previewConfig: any = { ...(userData.avatarConfig || { gender: 'male' as any, skinColor: '#ffcc99', hairColor: '#4a3000', eyeColor: '#000000', hairStyle: 'short', mouthStyle: 'smile', facialHair: 'none' as any, handedness: 'right' as any, animationState: 'idle' as any }) };
                if (previewConfig.gender === 'male' && previewConfig.hairStyle === 'long') {
                  previewConfig.hairStyle = 'short';
                }
                // Provador: mostra o personagem SEM equipamentos e veste APENAS o item
                // desta loja, para o jogador ver como ele fica (não os itens já equipados).
                let previewEquipped: EquippedItem[] = [];
                
                const type = (previewItem as StoreItem).type || (previewItem as MarketItem).itemType;
                const isSkinPreview = previewItem.gameEffect === 'unlock_skin';
                if (isSkinPreview) {
                  previewConfig.customSkinUrl = previewItem.unlockedSkinId || '';
                  previewEquipped = [];
                } else if (type === 'equippable') {
                  const part = previewItem.avatarPart;
                  if (part) {
                    previewEquipped = previewEquipped.filter(i => i.avatarPart !== part);
                  }
                  const storeTitle = (previewItem as any).itemTitle || (previewItem as any).title;
                  // Rota/transform do Debug 3D: usa a do próprio item OU a global (por
                  // título + parte + modelo). Sem isso o item cai numa posição padrão.
                  const ownMt = (previewItem as any).modelTransforms;
                  const resolvedMt = ownMt && Object.keys(ownMt).length > 0
                    ? ownMt
                    : getGlobalModelTransforms({
                        itemTitle: storeTitle,
                        title: storeTitle,
                        avatarPart: previewItem.avatarPart,
                        gameModelUrl: previewItem.gameModelUrl,
                        itemId: previewItem.id,
                        id: previewItem.id,
                      });
                  previewEquipped.push({
                    itemId: previewItem.id,
                    itemTitle: storeTitle,
                    itemCategory: previewItem.itemCategory,
                    imageUrl: (previewItem as any).imageUrl || (previewItem as any).itemImageUrl || '',
                    avatarPart: previewItem.avatarPart as any,
                    gameModelUrl: previewItem.gameModelUrl,
                    keepMetal: (previewItem as any).keepMetal || false,
                    modelTextureUrl: previewItem.modelTextureUrl,
                    minecraftHeadValue: previewItem.minecraftHeadValue,
                    modelTransforms: resolvedMt,
                    forgeLevel: (previewItem as any).forgeLevel || 0,
                    forgeConfig: (previewItem as any).forgeConfig || null
                  });
                  if (previewConfig.hiddenSlots && previewItem.avatarPart) {
                    previewConfig.hiddenSlots = previewConfig.hiddenSlots.filter((slot: string) => slot !== previewItem.avatarPart);
                  }
                }
                let previewAnimation = "idle";
                if (previewItem && (previewItem.avatarPart === 'legs' || previewItem.avatarPart === 'feet')) {
                  previewAnimation = "walk";
                }
                
                return <AvatarCharacter config={previewConfig} equippedItems={previewEquipped} size={200} animation={previewAnimation as any} hideConfigAddons={isSkinPreview} />;
              })()}
            </div>
            <p style={{ marginTop: '1rem', color: 'var(--text-secondary)', fontSize: '0.85rem', textAlign: 'center' }}>
              Arraste para girar. O item já está pré-visualizado em seu personagem!
            </p>
          </div>
        </div>,
        document.body
      )}

      <div style={{ flexShrink: 0, background: 'var(--bg-panel)', backdropFilter: 'blur(16px)', padding: '0.65rem 0.85rem', border: '1px solid var(--border-glass)', borderRadius: '14px', marginBottom: '0.75rem', boxShadow: '0 8px 30px rgba(0,0,0,0.5)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h2 style={{ fontSize: '1.3rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Store size={24} color="var(--gold-primary)" /> Lojas do Acampamento
          </h2>
          
          {/* Saldo Permanente de Moedas e XP */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: 'var(--bg-badge)', padding: '0.35rem 0.75rem', borderRadius: '20px', border: '1px solid var(--gold-primary)', marginLeft: 'auto' }}>
            {economyType === 'xp' ? (
              <>
                <Star size={16} color="var(--gold-primary)" />
                <span style={{ fontSize: '0.95rem', fontWeight: 'bold', color: 'var(--gold-primary)', marginRight: '0.5rem' }}>
                  {(userData.role !== 'student' && !userData.studentViewActive) ? 'Staff' : `${userData.xp || 0} XP`}
                </span>
                {coinUrl ? <img src={coinUrl} alt="Moeda" style={{ width: 16, height: 16, objectFit: 'contain' }} /> : <Coins size={16} color="var(--gold-primary)" />}
                <span style={{ fontSize: '0.95rem', fontWeight: 'bold', color: 'var(--gold-primary)' }}>
                  {userData.role !== 'student' ? '' : `${userData.coins || 0} M`}
                </span>
              </>
            ) : (
              <>
                {coinUrl ? <img src={coinUrl} alt="Moeda" style={{ width: 16, height: 16, objectFit: 'contain' }} /> : <Coins size={16} color="var(--gold-primary)" />}
                <span style={{ fontSize: '0.95rem', fontWeight: 'bold', color: 'var(--gold-primary)' }}>
                  {(userData.role !== 'student' && !userData.studentViewActive) ? 'Staff' : `${userData.coins || 0} Moedas`}
                </span>
              </>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem', alignItems: 'center' }}>
          <button 
            onClick={() => setActiveTab('official')}
            className="login-btn"
            style={{ flex: 1, padding: '0.4rem', background: activeTab === 'official' ? 'var(--gold-primary)' : 'var(--bg-card)', color: activeTab === 'official' ? 'var(--text-on-gold, #000000)' : 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.85rem', justifyContent: 'center' }}
          >
            Loja Oficial
          </button>
          <button 
            onClick={() => {
              setActiveTab('market');
              if (userData?.uid && marketItems.length > 0) {
                markBazarAsSeen(userData.uid, marketItems.map(i => i.id));
                setBazarBadgeCount(0);
              }
            }}
            className="login-btn"
            style={{ position: 'relative', flex: 1, padding: '0.4rem', background: activeTab === 'market' ? 'var(--gold-primary)' : 'var(--bg-card)', color: activeTab === 'market' ? 'var(--text-on-gold, #000000)' : 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.85rem', justifyContent: 'center', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
          >
            <span>Bazar</span>
            {bazarBadgeCount > 0 && (
              <span style={{
                background: '#ef4444',
                color: '#ffffff',
                fontSize: '0.65rem',
                fontWeight: '900',
                minWidth: '18px',
                height: '18px',
                borderRadius: '9999px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 5px',
                boxShadow: '0 2px 6px rgba(239, 68, 68, 0.6)',
                lineHeight: 1,
                border: '1px solid rgba(255,255,255,0.4)'
              }}>
                {bazarBadgeCount > 99 ? '99+' : bazarBadgeCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setIsFiltersOpen(!isFiltersOpen)}
            style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', padding: '0.4rem 0.75rem', background: isFiltersOpen ? 'var(--btn-hover)' : 'var(--btn-bg)', color: 'var(--text-primary)', borderRadius: '8px', border: '1px solid var(--border-glass)', cursor: 'pointer', transition: 'all 0.2s', fontSize: '0.85rem' }}
            title="Mostrar / Ocultar Filtros"
          >
            <Filter size={16} />
          </button>
          {activeTab === 'official' && (userData.role !== 'student' && !userData.studentViewActive) && (
            <button
              onClick={() => setShowHiddenItems(v => !v)}
              style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', padding: '0.4rem 0.75rem', background: showHiddenItems ? 'rgba(168,85,247,0.25)' : 'var(--btn-bg)', color: showHiddenItems ? '#c084fc' : 'var(--text-secondary)', borderRadius: '8px', border: `1px solid ${showHiddenItems ? '#a855f7' : 'var(--border-glass)'}`, cursor: 'pointer', transition: 'all 0.2s', fontSize: '0.85rem' }}
              title={showHiddenItems ? "Ocultar itens transmutáveis/Materiais" : "Ver itens transmutáveis e Materiais (compra direta para staff)"}
            >
              {showHiddenItems ? <Eye size={16} /> : <Eye size={16} />}
              {showHiddenItems && <span style={{ fontSize: '0.7rem', fontWeight: 'bold' }}>Ocultos</span>}
            </button>
          )}
        </div>

        {/* Barra de Filtros */}
        {isFiltersOpen && (
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem', flexWrap: 'wrap', animation: 'fadeIn 0.2s ease-out' }}>
            <div style={{ flex: 1, minWidth: '130px', display: 'flex', alignItems: 'center', background: 'var(--bg-badge)', border: '1px solid var(--border-glass)', borderRadius: '8px', padding: '0 0.5rem' }}>
              <Search size={14} color="var(--text-secondary)" />
              <input type="text" placeholder="Buscar item..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} style={{ width: '100%', padding: '0.4rem', fontSize: '0.85rem', background: 'transparent', border: 'none', color: 'var(--text-primary)', outline: 'none' }} />
            </div>
            <select value={filterType} onChange={e => setFilterType(e.target.value)} style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}>
              <option value="all">Todos os Tipos</option>
              <option value="consumable">Consumível</option>
              <option value="equippable">Equipável</option>
              {ranchUnlocked && <option value="ranch">Rancho</option>}
            </select>
            <select value={filterRarity} onChange={e => setFilterRarity(e.target.value)} style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}>
              <option value="all">Qualquer Raridade</option>
              <option value="common">Comum</option>
              <option value="uncommon">Incomum</option>
              <option value="rare">Raro</option>
              <option value="epic">Épico</option>
              <option value="mestre">Mestre</option>
              <option value="legendary">Lendário</option>
            </select>
            <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={{ padding: '0.4rem 0.6rem', fontSize: '0.85rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}>
              <option value="name-asc">A-Z</option>
              <option value="name-desc">Z-A</option>
              <option value="price-asc">Menor Preço</option>
              <option value="price-desc">Maior Preço</option>
              <option value="rarity-desc">Raridade (Maior)</option>
              <option value="rarity-asc">Raridade (Menor)</option>
            </select>
            <div style={{ display: 'flex', gap: '0.2rem', background: 'var(--bg-badge)', padding: '0.2rem', borderRadius: '8px', border: '1px solid var(--border-glass)' }}>
              <button onClick={() => { setViewMode('grid-large'); localStorage.setItem('store_viewMode', 'grid-large'); }} style={{ padding: '0.35rem', background: viewMode === 'grid-large' ? 'rgba(255,255,255,0.1)' : 'transparent', border: 'none', borderRadius: '4px', cursor: 'pointer', color: viewMode === 'grid-large'  ? 'var(--text-primary)' : 'var(--text-secondary)' }} title="Grid Grande"><LayoutGrid size={16} /></button>
              <button onClick={() => { setViewMode('grid-small'); localStorage.setItem('store_viewMode', 'grid-small'); }} style={{ padding: '0.35rem', background: viewMode === 'grid-small' ? 'rgba(255,255,255,0.1)' : 'transparent', border: 'none', borderRadius: '4px', cursor: 'pointer', color: viewMode === 'grid-small'  ? 'var(--text-primary)' : 'var(--text-secondary)' }} title="Grid Pequeno"><Grid size={16} /></button>
              <button onClick={() => { setViewMode('list'); localStorage.setItem('store_viewMode', 'list'); }} style={{ padding: '0.35rem', background: viewMode === 'list' ? 'rgba(255,255,255,0.1)' : 'transparent', border: 'none', borderRadius: '4px', cursor: 'pointer', color: viewMode === 'list'  ? 'var(--text-primary)' : 'var(--text-secondary)' }} title="Lista"><ListIcon size={16} /></button>
            </div>
          </div>
        )}

        {bankUnlocked && bankTier && (bankTier.storeDiscountRate > 0 || bankTier.cashbackRate > 0) && (
          <div style={{ padding: '0.42rem 0.75rem', borderRadius: '8px', background: bankTier.badgeBg, border: `1px solid ${bankTier.borderColor}`, color: bankTier.accentColor, fontSize: '0.78rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.35rem' }}>
            <span>
              💳 {bankTier.accountName} ativa
              {cardStatus === 'active' ? ' • Cartão liberado (clique no ícone 💳 do item)' : cardStatus === 'locked' ? ' • 🔒 Cartão bloqueado (desbloqueie em Banco → Meu Cartão)' : ''}
            </span>
            <span>
              {bankTier.storeDiscountRate > 0 ? `-${(bankTier.storeDiscountRate * 100).toFixed(0)}% na Loja` : ''}
              {bankTier.storeDiscountRate > 0 && bankTier.cashbackRate > 0 ? ' • ' : ''}
              {bankTier.cashbackRate > 0 ? `+${(bankTier.cashbackRate * 100).toFixed(1).replace(/\.0$/, '')}% cashback em moedas direto no Banco` : ''}
            </span>
          </div>
        )}
        {!bankUnlocked && bankBalance > 0 && (
          <div style={{ padding: '0.42rem 0.75rem', borderRadius: '8px', background: 'rgba(148, 163, 184, 0.12)', border: '1px solid rgba(148, 163, 184, 0.3)', color: 'var(--text-secondary)', fontSize: '0.78rem', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.35rem' }}>
            <span>🏦 Saldo guardado no Banco: <strong style={{ color: 'var(--gold-primary)' }}>{bankBalance.toLocaleString('pt-BR')} moedas</strong></span>
            <span>Uso do saldo e benefícios do cartão liberados na patente Bronze I</span>
          </div>
        )}

        {/* Barra Inferior: Categorias Rápidas + Espaço da Mochila */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', paddingTop: '0.25rem' }}>
          <div>
            {activeTab === 'official' && !isFiltersOpen && (
              <div className="compact-tab-row" style={{ display: 'flex', gap: '0.35rem', overflowX: 'auto' }}>
                <button 
                  onClick={() => setOfficialCategoryTab('all')}
                  title="Todos"
                  style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.35rem 0.65rem', fontSize: '0.8rem', borderRadius: '20px', border: 'none', cursor: 'pointer', background: officialCategoryTab === 'all' ? 'var(--gold-primary)' : 'var(--bg-card)', color: officialCategoryTab === 'all' ? 'var(--text-on-gold, #000000)' : 'var(--text-primary)', fontWeight: 'bold' }}
                >
                  <Sparkles size={14} /> <span className="category-tab-text">Todos</span>
                </button>
                <button 
                  onClick={() => setOfficialCategoryTab('consumable')}
                  title="Consumíveis"
                  style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.35rem 0.65rem', fontSize: '0.8rem', borderRadius: '20px', border: 'none', cursor: 'pointer', background: officialCategoryTab === 'consumable' ? 'var(--gold-primary)' : 'var(--bg-card)', color: officialCategoryTab === 'consumable' ? 'var(--text-on-gold, #000000)' : 'var(--text-primary)', fontWeight: 'bold' }}
                >
                  <FlaskConical size={14} /> <span className="category-tab-text">Consumíveis</span>
                </button>
                <button 
                  onClick={() => setOfficialCategoryTab('attack')}
                  title="Ataque"
                  style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.35rem 0.65rem', fontSize: '0.8rem', borderRadius: '20px', border: 'none', cursor: 'pointer', background: officialCategoryTab === 'attack' ? 'var(--gold-primary)' : 'var(--btn-bg)', color: officialCategoryTab === 'attack'  ? 'var(--text-on-gold, #000000)' : 'var(--text-primary)', fontWeight: 'bold' }}
                >
                  <Sword size={14} /> <span className="category-tab-text">Ataque</span>
                </button>
                <button 
                  onClick={() => setOfficialCategoryTab('defense')}
                  title="Defesa"
                  style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.35rem 0.65rem', fontSize: '0.8rem', borderRadius: '20px', border: 'none', cursor: 'pointer', background: officialCategoryTab === 'defense' ? 'var(--gold-primary)' : 'var(--btn-bg)', color: officialCategoryTab === 'defense'  ? 'var(--text-on-gold, #000000)' : 'var(--text-primary)', fontWeight: 'bold' }}
                >
                  <Shield size={14} /> <span className="category-tab-text">Defesa</span>
                </button>
                <button 
                  onClick={() => setOfficialCategoryTab('other')}
                  title="Outros"
                  style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.35rem 0.65rem', fontSize: '0.8rem', borderRadius: '20px', border: 'none', cursor: 'pointer', background: officialCategoryTab === 'other' ? 'var(--gold-primary)' : 'var(--btn-bg)', color: officialCategoryTab === 'other'  ? 'var(--text-on-gold, #000000)' : 'var(--text-primary)', fontWeight: 'bold' }}
                >
                  <Package size={14} /> <span className="category-tab-text">Outros</span>
                </button>
                {(ranchUnlocked || isStaffUser) && (
                  <button
                    onClick={() => setOfficialCategoryTab('ranch')}
                    title="Itens do Rancho"
                    style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.35rem 0.65rem', fontSize: '0.8rem', borderRadius: '20px', border: 'none', cursor: 'pointer', background: officialCategoryTab === 'ranch' ? 'var(--gold-primary)' : 'var(--btn-bg)', color: officialCategoryTab === 'ranch' ? 'var(--text-on-gold, #000000)' : 'var(--text-primary)', fontWeight: 'bold' }}
                  >
                    <span style={{ fontSize: '0.85rem' }}>🐾</span> <span className="category-tab-text">Rancho</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div style={{ color: 'var(--text-secondary)', background: 'var(--bg-badge)', padding: '0.35rem 0.65rem', borderRadius: '12px', fontSize: '0.8rem', marginLeft: 'auto' }}>
            Mochila: <strong style={{ color: myInventoryCount >= maxInventorySpace ? 'var(--accent-red)' : 'var(--accent-green)' }}>{myInventoryCount}</strong> / {maxInventorySpace}
          </div>
        </div>
      </div>

      {/* Container Rolável Exclusivo dos Itens */}
      <div style={{ flex: 1, overflowY: 'auto', paddingRight: '0.25rem' }}>
        {activeTab === 'official' && (
          <div className={viewMode === 'list' ? 'store-grid-list' : ''} style={getGridStyle()}>
          {processedItems.map(item => {
            const isStaff = userData.role !== 'student' && !userData.studentViewActive;
            const itemQty = (item.type === 'consumable' && !isRanchLicense(item)) ? (quantities[item.id] || 1) : 1;
            const discountMultiplier = Math.max(0.4, 1 - (totalEquippedStats.persuasion / 100) - (bankTier?.storeDiscountRate || 0));
            const totalCost = Math.floor(item.cost * discountMultiplier) * itemQty;
            const ratio = economyType === 'xp' ? (economySettings?.coinToXPRatio || 10) : 1;
            const totalCostCoins = Math.floor(item.cost * ratio * discountMultiplier) * itemQty;
            
            const canAfford = isStaff || currentBalance >= (economyType === 'xp' ? totalCost : totalCostCoins);
            const currentRank = getRankForXp(userData.xp || 0, (userData as any).classId);
            const currentRankIndex = RANKS.findIndex(r => r.name === currentRank.name) || 0;
            const meetsRank = isStaff || currentRankIndex >= getMinRankIndex(item.minRankRequired);
            const isGiftingThis = giftingItemId === item.id;

            const isList = viewMode === 'list';

            return (
              <div key={item.id} className={`glass-panel rarity-${item.rarity || 'common'} ${isList ? 'store-list-card' : ''}`} style={{ position: 'relative', padding: 0, overflow: 'hidden', display: 'flex', flexDirection: isList ? 'row' : 'column' }}
                onMouseEnter={(e) => { setHoveredItem(item.id); setMousePos({ x: e.clientX, y: e.clientY }); }}
                onMouseLeave={() => setHoveredItem(null)}
                onMouseMove={(e) => { if (hoveredItem === item.id) setMousePos({ x: e.clientX, y: e.clientY }); }}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button, input, select')) return;
                  setHoveredItem(prev => prev === item.id ? null : item.id);
                  setMousePos({ x: e.clientX, y: e.clientY });
                }}
              >
                <div className={isList ? 'store-list-card-media' : ''} style={{ position: 'relative', width: isList ? '75px' : '100%', aspectRatio: isList ? 'none' : '1', minHeight: isList ? '75px' : undefined, background: 'rgba(0,0,0,0.3)', borderRadius: '10px', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  {item.gameEffect === 'unlock_skin' && item.unlockedSkinId ? (
                    <SkinBuffIcon skinUrl={item.unlockedSkinId} durationDays={item.buffDurationDays || 7} size={50} />
                  ) : (
                    <ItemIcon item={item} size={isList ? 70 : 120} />
                  )}
                  {item.type === 'equippable' && (
                    <div style={{ position: 'absolute', top: '4px', right: '4px', background: 'rgba(0,0,0,0.8)', padding: '2px', borderRadius: '3px' }}>
                      <Swords size={11} color="var(--gold-primary)" />
                    </div>
                  )}
                  {(item.type === 'equippable' || item.gameEffect === 'unlock_skin') && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setPreviewItem(item); }}
                      title="Ver no Personagem"
                      style={{
                        position: 'absolute',
                        bottom: '4px',
                        right: '4px',
                        background: 'rgba(0,0,0,0.7)',
                        border: 'none',
                        borderRadius: '4px',
                        padding: '3px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--text-secondary)',
                        zIndex: 6
                      }}
                    >
                      <Eye size={12} />
                    </button>
                  )}
                  {item.type === 'consumable' && !isRanchLicense(item) && (
                    <div style={{
                      position: 'absolute',
                      bottom: '4px',
                      left: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '2px',
                      background: 'rgba(0,0,0,0.7)',
                      borderRadius: '4px',
                      padding: '2px 4px',
                      zIndex: 6
                    }}>
                      <span style={{ fontSize: '0.6rem', color: 'var(--text-secondary)' }}>Qtd:</span>
                      <input 
                        type="number" 
                        min="1" 
                        max="999" 
                        value={quantities[item.id] || 1} 
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setQuantities({...quantities, [item.id]: Math.max(1, Math.min(999, parseInt(e.target.value) || 1))})}
                        style={{ width: '32px', padding: '1px 2px', borderRadius: '4px', background: 'rgba(255,255,255,0.15)', color: 'white', border: 'none', fontSize: '0.65rem', textAlign: 'center' }}
                      />
                    </div>
                  )}
                  <div className={`rarity-badge ${item.rarity || 'common'}`}>
                    {getRarityLabel(item.rarity)}
                  </div>
                  {viewMode !== 'list' && (
                    <div style={{ position: 'absolute', top: '4px', right: '4px', background: canAfford ? 'var(--bg-badge)' : 'rgba(239, 68, 68, 0.9)', padding: '0.15rem 0.4rem', borderRadius: '8px', border: `1px solid ${canAfford ? 'var(--gold-primary)' : 'var(--accent-red)'}`, color: canAfford  ? 'var(--gold-primary)'  : 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.7rem' }}>
                       {isStaff ? 'Grátis' : `${economyType === 'xp' ? totalCost + ' XP' : totalCostCoins + ' Moedas'}`}
                    </div>
                  )}
                </div>
                <div style={{ padding: '0.5rem 0.65rem', display: 'flex', flexDirection: 'column', flex: 1, gap: '0.25rem', minWidth: 0, justifyContent: 'center' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                    <h3 title={item.title} style={{ fontSize: '0.85rem', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, lineHeight: 1.2, fontWeight: 'bold' }}>{item.title}</h3>
                    {isList && (
                      <div style={{ flexShrink: 0, background: canAfford ? 'var(--bg-badge)' : 'rgba(239, 68, 68, 0.9)', padding: '0.15rem 0.4rem', borderRadius: '8px', border: `1px solid ${canAfford ? 'var(--gold-primary)' : 'var(--accent-red)'}`, color: canAfford  ? 'var(--gold-primary)'  : 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.7rem' }}>
                         {isStaff ? 'Grátis' : `${economyType === 'xp' ? totalCost + ' XP' : totalCostCoins + ' M'}`}
                      </div>
                    )}
                  </div>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', margin: 0, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {item.description}
                  </p>
                  
                  {!meetsRank ? (
                    <div style={{ padding: '0.4rem', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid var(--accent-red)', borderRadius: '6px', color: 'var(--accent-red)', fontSize: '0.75rem', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem' }}>
                      <ShieldAlert size={14} /> Requer Patente: {resolveMinRankName(item.minRankRequired) || 'Sem Patente'}
                    </div>
                  ) : (
                    <>
                      {!isGiftingThis ? (
                        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'nowrap', alignItems: 'center', marginTop: '0.2rem' }}>
                          
                          <div style={{ display: 'flex', gap: '0.3rem', flex: 1 }}>
                          {economyType === 'xp' ? (
                             <>
                              <button 
                                className="login-btn hover-brightness" 
                                disabled={!canAfford || purchasing === item.id}
                                title={canAfford ? 'Comprar com XP' : 'Sem XP'}
                                onClick={() => handlePurchase(item, false, 'xp')}
                                style={{ 
                                  flex: 1,
                                  background: canAfford ? 'var(--gold-primary)' : 'rgba(255,255,255,0.1)', 
                                  color: canAfford ? 'var(--text-on-gold, #000000)' : 'var(--text-secondary)', 
                                  border: 'none', 
                                  padding: '0.3rem 0.4rem',
                                  opacity: canAfford ? 1 : 0.5,
                                  cursor: canAfford ? 'pointer' : 'not-allowed',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '0.25rem'
                                }}
                              >
                                {purchasing === item.id ? <span style={{ fontSize: '0.75rem' }}>...</span> : (
                                  <>
                                    <Star size={13} fill="currentColor" />
                                    <span style={{ fontWeight: 'bold', fontSize: '0.75rem' }}>{totalCost}</span>
                                  </>
                                )}
                              </button>
                              {economySettings?.coinsCanBuyItems && (
                                <button 
                                  className="login-btn hover-brightness" 
                                  disabled={isStaff ? false : ((userData.coins || 0) < totalCostCoins) || purchasing === item.id}
                                  title={(isStaff || (userData.coins || 0) >= totalCostCoins) ? 'Comprar com Moedas' : 'Sem Moedas'}
                                  onClick={() => handlePurchase(item, false, 'coins')}
                                  style={{ 
                                    flex: 1,
                                    background: (isStaff || (userData.coins || 0) >= totalCostCoins) ? 'var(--btn-bg)' : 'rgba(255,255,255,0.05)', 
                                    color: (isStaff || (userData.coins || 0) >= totalCostCoins) ? 'var(--gold-primary)' : 'var(--text-secondary)', 
                                    border: '1px solid var(--border-glass)', 
                                    padding: '0.3rem 0.4rem',
                                    opacity: (isStaff || (userData.coins || 0) >= totalCostCoins) ? 1 : 0.5,
                                    cursor: (isStaff || (userData.coins || 0) >= totalCostCoins) ? 'pointer' : 'not-allowed',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '0.25rem'
                                  }}
                                >
                                  {purchasing === item.id ? <span style={{ fontSize: '0.75rem' }}>...</span> : (
                                    <>
                                      <Coins size={13} />
                                      <span style={{ fontWeight: 'bold', fontSize: '0.75rem' }}>{totalCostCoins}</span>
                                    </>
                                  )}
                                </button>
                              )}
                              {hasActiveCard && bankUnlocked && economySettings?.coinsCanBuyItems && (
                                <button
                                  type="button"
                                  className="login-btn hover-brightness"
                                  disabled={purchasing === item.id}
                                  title="Pagar com Cartão do Banco (Débito ou Crédito)"
                                  onClick={() => {
                                    setCardMode('debit');
                                    setCardInstallments(1);
                                    setCardCheckoutModal({ kind: 'official', item, isGift: false, amount: totalCostCoins, label: item.title });
                                  }}
                                  style={{ padding: '0.3rem 0.45rem', background: 'rgba(56,189,248,0.14)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.38)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                >
                                  <CreditCard size={13} />
                                </button>
                              )}
                             </>
                          ) : (
                            <>
                              <button 
                                className="login-btn hover-brightness" 
                                disabled={!canAfford || purchasing === item.id}
                                title={canAfford ? 'Comprar com Moedas' : 'Sem Moedas'}
                                onClick={() => handlePurchase(item, false, 'coins')}
                                style={{ 
                                  flex: 1,
                                  background: canAfford ? 'var(--gold-primary)' : 'rgba(255,255,255,0.1)', 
                                  color: canAfford ? 'var(--text-on-gold, #000000)' : 'var(--text-secondary)', 
                                  border: 'none', 
                                  padding: '0.3rem 0.4rem',
                                  opacity: canAfford ? 1 : 0.5,
                                  cursor: canAfford ? 'pointer' : 'not-allowed',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '0.25rem'
                                }}
                              >
                                {purchasing === item.id ? <span style={{ fontSize: '0.75rem' }}>...</span> : (
                                  <>
                                    <Coins size={13} />
                                    <span style={{ fontWeight: 'bold', fontSize: '0.75rem' }}>{totalCostCoins}</span>
                                  </>
                                )}
                              </button>
                              {hasActiveCard && bankUnlocked && (
                                <button
                                  type="button"
                                  className="login-btn hover-brightness"
                                  disabled={purchasing === item.id}
                                  title="Pagar com Cartão do Banco (Débito ou Crédito)"
                                  onClick={() => {
                                    setCardMode('debit');
                                    setCardInstallments(1);
                                    setCardCheckoutModal({ kind: 'official', item, isGift: false, amount: totalCostCoins, label: item.title });
                                  }}
                                  style={{ padding: '0.3rem 0.45rem', background: 'rgba(56,189,248,0.14)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.38)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                >
                                  <CreditCard size={13} />
                                </button>
                              )}
                            </>
                          )}
                          </div>

                          {((userData.role !== 'student' && !userData.studentViewActive) || giftWrapItemIds.length > 0) && (
                            <button
                              onClick={() => setGiftingItemId(item.id)}
                              className="login-btn hover-brightness"
                              title="Presentear um Colega (Gasta 1 Embalagem)"
                              style={{ padding: '0.3rem 0.45rem', background: 'rgba(168, 85, 247, 0.2)', border: '1px solid #a855f7', color: '#c084fc', borderRadius: '8px' }}
                            >
                              <Gift size={13} />
                            </button>
                          )}
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', background: 'rgba(0,0,0,0.4)', padding: '0.4rem', borderRadius: '8px', border: '1px solid #a855f7', marginTop: '0.2rem' }}>
                          <span style={{ fontSize: '0.7rem', color: '#c084fc', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                            <Gift size={11} /> Escolha o colega:
                          </span>
                          <select
                            value={selectedGiftRecipient}
                            onChange={(e) => setSelectedGiftRecipient(e.target.value)}
                            style={{ width: '100%', padding: '0.25rem', borderRadius: '4px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontSize: '0.75rem' }}
                          >
                            <option value="">Selecione um aluno...</option>
                            {(() => {
                              const grouped: Record<string, typeof students> = {};
                              students.filter(s => s.uid !== userData.uid).forEach(s => {
                                const cName = s.classId || 'Sem Turma';
                                if (!grouped[cName]) grouped[cName] = [];
                                grouped[cName].push(s);
                              });
                              return Object.entries(grouped).map(([cName, classStudents]) => (
                                <optgroup key={cName} label={cName}>
                                  {classStudents.map(s => (
                                    <option key={s.uid} value={s.uid}>{s.name}</option>
                                  ))}
                                </optgroup>
                              ));
                            })()}
                          </select>
                          <div style={{ display: 'flex', gap: '0.25rem' }}>
                            <button
                              onClick={() => { setGiftingItemId(null); setSelectedGiftRecipient(''); }}
                              style={{ flex: 1, padding: '0.25rem', borderRadius: '4px', background: 'transparent', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)', fontSize: '0.7rem', cursor: 'pointer' }}
                            >
                              Cancelar
                            </button>
                            <button
                              disabled={!selectedGiftRecipient || !canAfford || purchasing === item.id}
                              onClick={() => handlePurchase(item, true, economyType)}
                              style={{ flex: 1, padding: '0.25rem', borderRadius: '4px', background: selectedGiftRecipient && canAfford ? '#a855f7' : 'rgba(255,255,255,0.1)', border: 'none', color: 'white', fontWeight: 'bold', fontSize: '0.7rem', cursor: selectedGiftRecipient && canAfford ? 'pointer' : 'not-allowed' }}
                            >
                              {purchasing === item.id ? '...' : 'Enviar'}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
          {processedItems.length === 0 && (
            <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
              <Store size={48} style={{ margin: '0 auto 1rem auto', opacity: 0.5 }} />
              <p>Nenhum item encontrado.</p>
            </div>
          )}
        </div>
        )}

        {activeTab === 'market' && (
          <>
          {bazarPets.length > 0 && (
            <div style={{ marginBottom: '1rem', padding: '0.75rem', borderRadius: '12px', background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.32)' }}>
              <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#6ee7b7', marginBottom: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                🐾 Animais à Venda no Bazar ({bazarPets.length})
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.65rem' }}>
                {bazarPets.map(pet => {
                  const listing = pet.stats?.bazarListing;
                  const price = Number(listing?.price) || 0;
                  const isMine = pet.student_id === userData.uid;
                  const modelMatch = animalModels.find((m: any) => String(m.id) === String(pet.animal_model_id))
                    || animalModels.find((m: any) => (m.name || '').toLowerCase() === (pet.species_name || '').toLowerCase());
                  const cfg = modelMatch?.config || {};
                  const fwd = cfg?.modelForward || 'z';
                  const rotY = cfg?.customRotY != null
                    ? Number(cfg.customRotY) + 180
                    : (fwd === '-z' ? 0 : fwd === 'x' ? 90 : fwd === '-x' ? -90 : 180);
                  const gender = resolvePetGender(pet.id, pet.stats?.appearance);
                  const petApp = resolvePetVisualAppearance(pet);
                  const petLife = computePetLifeState(pet);
                  const tier = lineageLabel(petLife.genetics.lineageTier);
                  return (
                    <div key={pet.id} className="glass-panel" style={{ padding: '0.65rem', borderRadius: '10px', border: '1px solid rgba(16,185,129,0.35)', display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
                      <div style={{ width: 62, height: 62, borderRadius: 10, background: 'rgba(0,0,0,0.45)', border: '1px solid var(--border-glass)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {modelMatch?.url ? (
                          <MonsterThumb
                            thumbKey={`bazar_pet_v2_${pet.id}_${JSON.stringify(petApp || {})}`}
                            modelUrl={getSafeUrl(modelMatch.url) || modelMatch.url}
                            rotY={rotY}
                            zoom={Number(cfg?.customZoom ?? 1)}
                            size={58}
                            petAppearance={petApp}
                            fallbackIcon={<span>🐾</span>}
                          />
                        ) : <span>🐾</span>}
                      </div>
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {pet.name || pet.species_name} <span style={{ fontSize: '0.72rem', opacity: 0.75 }}>{gender === 'female' ? '♀️' : '♂️'}</span>
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                          {pet.species_name} · Nv.{pet.level} · {petLife.stageEmoji} {formatPetAgeShort(petLife.ageDays)} · <span style={{ color: tier.color }}>{tier.label}</span>
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                          Dono: <b style={{ color: 'var(--gold-primary)' }}>{listing?.sellerName || 'Jogador'}</b>
                        </div>
                        <button
                          type="button"
                          disabled={purchasing === pet.id}
                          onClick={() => handleBuyBazarPet(pet)}
                          style={{
                            marginTop: '0.2rem', padding: '0.28rem 0.55rem', borderRadius: '7px', border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: '0.74rem',
                            background: isMine ? 'rgba(239,68,68,0.22)' : 'var(--gold-primary)',
                            color: isMine ? '#fca5a5' : 'var(--text-on-gold, #000)',
                          }}
                        >
                          {purchasing === pet.id ? '...' : isMine ? 'Cancelar Anúncio' : `Comprar · ${price} Moedas`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        <div className={viewMode === 'list' ? 'store-grid-list' : ''} style={getGridStyle()}>
          {processedMarketItems.length === 0 && bazarPets.length === 0 && (
            <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
              Nenhum item encontrado no Bazar.
            </div>
          )}
          {processedMarketItems.map(item => {
            const isStaff = userData.role !== 'student' && !userData.studentViewActive;
            const canAfford = isStaff || currentBalance >= (item.price || 0);
            const isList = viewMode === 'list';
            
            return (
              <div key={item.id} className={`glass-panel rarity-${item.rarity || 'common'} ${isList ? 'store-list-card' : ''}`} style={{ position: 'relative', padding: 0, overflow: 'hidden', display: 'flex', flexDirection: isList ? 'row' : 'column', cursor: 'pointer' }}
                onMouseEnter={(e) => { setHoveredItem(item.id); setMousePos({ x: e.clientX, y: e.clientY }); }}
                onMouseLeave={() => setHoveredItem(null)}
                onMouseMove={(e) => { if (hoveredItem === item.id) setMousePos({ x: e.clientX, y: e.clientY }); }}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button, input, select')) return;
                  setHoveredItem(prev => prev === item.id ? null : item.id);
                  setMousePos({ x: e.clientX, y: e.clientY });
                }}
              >
                <div className={isList ? 'store-list-card-media' : ''} style={{ position: 'relative', width: isList ? '75px' : '100%', height: isList ? '75px' : undefined, aspectRatio: isList ? 'none' : '1', background: 'rgba(0,0,0,0.5)', borderRadius: '10px', overflow: 'hidden', border: '1px solid var(--border-glass)', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <ItemIcon item={item} size={isList ? 70 : 80} />
                  {((item as any).forgeLevel || 0) > 0 && (
                    <div style={{
                      position: 'absolute',
                      top: '4px',
                      left: '4px',
                      fontSize: '0.75rem',
                      color: '#ffffff',
                      background: (item.forgeLevel || 0) >= 9 ? 'linear-gradient(135deg, #ef4444, #f59e0b)' : 'var(--accent-red, #ef4444)',
                      fontWeight: '900',
                      padding: '2px 6px',
                      borderRadius: '6px',
                      boxShadow: (item.forgeLevel || 0) >= 9 ? '0 0 10px rgba(245, 158, 11, 0.9)' : '0 2px 4px rgba(0,0,0,0.5)',
                      zIndex: 6,
                      border: '1px solid rgba(255,255,255,0.6)',
                      letterSpacing: '0.5px'
                    }}>
                      +{item.forgeLevel}
                    </div>
                  )}
                  <div 
                    className={`rarity-badge ${item.rarity || 'common'}`}
                    style={((item as any).forgeLevel || 0) > 0 ? { left: '36px' } : undefined}
                  >
                    {getRarityLabel(item.rarity)}
                  </div>
                  {(((item as any).itemType === 'equippable' || (item as any).type === 'equippable') || item.gameEffect === 'unlock_skin') && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setPreviewItem(item); }}
                      title="Ver no Personagem"
                      style={{
                        position: 'absolute',
                        bottom: '4px',
                        right: '4px',
                        background: 'rgba(0,0,0,0.7)',
                        border: 'none',
                        borderRadius: '4px',
                        padding: '3px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--text-secondary)',
                        zIndex: 6
                      }}
                    >
                      <Eye size={12} />
                    </button>
                  )}
                  {item.quantity && item.quantity > 1 && (
                    <div style={{
                      position: 'absolute',
                      bottom: '5px',
                      right: '5px',
                      color: 'white',
                      textShadow: '1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000',
                      fontSize: '1.1rem',
                      fontWeight: 'bold',
                      zIndex: 2,
                      pointerEvents: 'none',
                      lineHeight: 1
                    }}>
                      {item.quantity}
                    </div>
                  )}
                  {!isList && (
                    <div style={{ position: 'absolute', top: '5px', right: '5px', background: canAfford ? 'var(--bg-badge)' : 'rgba(239, 68, 68, 0.9)', padding: '0.25rem 0.5rem', borderRadius: '12px', border: `1px solid ${canAfford ? 'var(--gold-primary)' : 'var(--accent-red)'}`, color: canAfford  ? 'var(--gold-primary)'  : 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.8rem', zIndex: 6 }}>
                      {item.price || 0} {economyType === 'xp' ? 'XP' : 'Moedas'}
                    </div>
                  )}
                  {(item as any).isTransmuted === true || (item as any).type === 'other' ? (
                    <div style={{ position: 'absolute', bottom: '4px', left: '4px', background: 'rgba(168,85,247,0.9)', padding: '0.15rem 0.4rem', borderRadius: '8px', color: 'white', fontWeight: 'bold', fontSize: '0.65rem', zIndex: 6 }}>
                      {(item as any).type === 'other' ? 'MATERIAL' : 'TRANSMUTÁVEL'}
                    </div>
                  ) : null}
                </div>
                <div style={{ padding: '0.5rem 0.65rem', display: 'flex', flexDirection: 'column', flex: 1, gap: '0.25rem', minWidth: 0, justifyContent: 'center' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                    <h3 title={item.itemTitle} style={{ fontSize: viewMode === 'grid-small' ? '0.85rem' : '0.95rem', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, lineHeight: 1.2, fontWeight: 'bold' }}>{((item as any).type || (item as any).itemType) === 'equippable' ? forgeItemName(item.itemTitle, (item as any).forgeLevel || 0) : item.itemTitle}</h3>
                    {isList && (
                      <div style={{ flexShrink: 0, background: canAfford ? 'var(--bg-badge)' : 'rgba(239, 68, 68, 0.9)', padding: '0.15rem 0.4rem', borderRadius: '8px', border: `1px solid ${canAfford ? 'var(--gold-primary)' : 'var(--accent-red)'}`, color: canAfford  ? 'var(--gold-primary)'  : 'var(--text-primary)', fontWeight: 'bold', fontSize: '0.75rem' }}>
                        {item.price || 0} {economyType === 'xp' ? 'XP' : 'M'}
                      </div>
                    )}
                  </div>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    Vendido por: <strong style={{ color: 'var(--gold-primary)' }}>
                      {item.sellerName?.split(' ')[0]} 
                      {((item as any).isStaffSeller || (item as any).sellerRole === 'admin' || (item as any).sellerRole === 'superadmin' || item.sellerClassName === 'Staff') ? (
                        <span style={{ color: '#f59e0b', background: 'rgba(245,158,11,0.15)', padding: '1px 5px', borderRadius: '4px', fontSize: '0.65rem', marginLeft: '4px', border: '1px solid rgba(245,158,11,0.3)', fontWeight: 'bold' }}>
                          Staff
                        </span>
                      ) : item.sellerClassName ? (
                        <span style={{ color: item.sellerClassColor || 'inherit' }}> | {item.sellerClassName}</span>
                      ) : null}
                    </strong>
                  </p>
                  {item.saleExpiresAt && (
                    <div style={{ fontSize: '0.68rem', color: 'var(--gold-primary)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      ⏳ Anúncio expira em <strong>{formatSaleRemaining(item.saleExpiresAt)}</strong>
                    </div>
                  )}
                  {viewMode !== 'grid-small' && items.find(si => si.id === item.itemId)?.description && (
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {items.find(si => si.id === item.itemId)?.description}
                    </p>
                  )}
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.3rem', marginTop: '0.2rem' }}>
                    <div>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', background: 'rgba(0,0,0,0.3)', padding: '0.15rem 0.4rem', borderRadius: '4px' }}>
                        {item.itemType === 'consumable' ? 'Consumível' : item.itemType === 'other' ? 'Material' : 'Equipável'}
                      </span>
                    </div>
                    {item.itemType === 'equippable' && item.baseAttributeType && item.baseAttributeType !== 'none' && (
                      <div style={{ fontSize: '0.75rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.3rem' }}>
                        <div style={{ color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                          <strong style={{ color: 'var(--gold-primary)' }}>+{forgeAttributeValueWithConfig(item.baseAttributeValue || 0, item.forgeLevel || 0, (item as any).forgeConfig)}</strong> {getAttributeName(item.baseAttributeType)}
                        </div>
                        {item.adds && item.adds.length > 0 && item.adds.map((add, idx) => (
                          <div key={idx} style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{ color: 'var(--border-glass)' }}>|</span>
                            <span>
                              {(() => {
                                const effVal = isEffectAddType(add.type) ? add.value : getAddEffectiveValue(add, item.forgeLevel || 0);
                                return (
                                  <strong style={{ color: add.type === 'damage' ? '#F97316' : '#60A5FA' }}>
                                    {add.type === 'damage' ? `${(effVal || 0) >= 0 ? '+' : ''}${effVal}%` : `+${effVal}`}
                                  </strong>
                                );
                              })()} {getAttributeName(add.type)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  
                  <div style={{ display: 'flex', gap: '0.3rem', width: '100%', marginTop: '0.2rem', alignItems: 'center' }}>
                    {item.studentId === userData.uid ? (
                      <div style={{ display: 'flex', gap: '0.3rem', flex: 1 }}>
                        <button 
                          className="login-btn hover-brightness" 
                          onClick={() => handleEditPrice(item)}
                          title="Editar Preço"
                          style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', background: 'rgba(59, 130, 246, 0.2)', color: '#60A5FA', border: '1px solid rgba(59, 130, 246, 0.3)', padding: '0.35rem' }}
                        >
                          <Edit3 size={14} />
                        </button>
                        <button 
                          className="login-btn hover-brightness" 
                          onClick={() => handleCancelSale(item)}
                          title="Cancelar Venda"
                          style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', background: 'rgba(239, 68, 68, 0.2)', color: '#F87171', border: '1px solid rgba(239, 68, 68, 0.3)', padding: '0.35rem' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button 
                          className="login-btn hover-brightness" 
                          disabled={(!canAfford && !(hasActiveCard && bankUnlocked && (economyType === 'coins' || economySettings?.coinsCanBuyItems))) || purchasing === item.id}
                          onClick={() => {
                            setMarketBuyModalItem(item);
                            setMarketBuyQuantity(1);
                            setMarketBuyPaymentMethod(economyType === 'coins' ? 'coins' : 'xp');
                          }}
                          title={canAfford ? 'Comprar' : (hasActiveCard && bankUnlocked ? 'Comprar com Cartão do Banco' : 'Sem Saldo')}
                          style={{ 
                            flex: 1,
                            display: 'flex', justifyContent: 'center', alignItems: 'center',
                            background: canAfford ? 'var(--gold-primary)' : 'rgba(255,255,255,0.1)', 
                            color: canAfford ? 'var(--text-on-gold, #000000)' : 'var(--text-secondary)', 
                            border: 'none', 
                            padding: '0.35rem',
                            opacity: (canAfford || (hasActiveCard && bankUnlocked)) ? 1 : 0.5,
                            cursor: (canAfford || (hasActiveCard && bankUnlocked)) ? 'pointer' : 'not-allowed'
                          }}
                        >
                          {purchasing === item.id ? <span style={{ fontSize: '0.75rem' }}>...</span> : <ShoppingCart size={15} />}
                        </button>
                        {hasActiveCard && bankUnlocked && (economyType === 'coins' || economySettings?.coinsCanBuyItems) && (
                          <button
                            type="button"
                            className="login-btn hover-brightness"
                            disabled={purchasing === item.id}
                            title="Pagar com Cartão do Banco (Débito ou Crédito)"
                            onClick={() => {
                              const mAmt = economyType === 'xp'
                                ? (item.price || 0) * (economySettings?.coinToXPRatio || 10)
                                : (item.price || 0);
                              setMarketBuyModalItem(item);
                              setMarketBuyQuantity(1);
                              setMarketBuyPaymentMethod('coins');
                              setCardMode('debit');
                              setCardInstallments(1);
                              setCardCheckoutModal({ kind: 'market', amount: mAmt, label: `1x ${item.itemTitle}` });
                            }}
                            style={{ padding: '0.35rem 0.48rem', background: 'rgba(56,189,248,0.14)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.38)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                          >
                            <CreditCard size={14} />
                          </button>
                        )}
                      </>
                    )}
                    
                    {(((item as any).itemType === 'equippable' || (item as any).type === 'equippable') || item.gameEffect === 'unlock_skin') && (
                      <button
                        className="login-btn hover-brightness"
                        onClick={() => setPreviewItem(item)}
                        title="Ver no Personagem"
                        style={{
                          background: 'var(--btn-bg)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--border-glass)',
                          padding: '0.35rem 0.5rem',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        <Eye size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        </>
        )}
      </div>

      {marketBuyModalItem && typeof document !== 'undefined' && createPortal(
        <div 
          className="modal-overlay" 
          style={{ zIndex: 21000 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMarketBuyModalItem(null);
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
              <h3 style={{ margin: 0, color: 'var(--gold-primary)', fontSize: '1.4rem' }}>Confirmar Compra</h3>
              <button 
                onClick={() => setMarketBuyModalItem(null)} 
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                title="Fechar"
              >
                <X size={22} />
              </button>
            </div>
            <div className="glass-panel" style={{ display: 'flex', gap: '1rem', alignItems: 'center', marginBottom: '1.5rem', background: 'rgba(0,0,0,0.3)' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'var(--bg-dark)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' }}>
              {marketBuyModalItem.itemImageUrl || marketBuyModalItem.minecraftHeadValue ? (
                <ItemIcon item={marketBuyModalItem} size={40} />
              ) : (
                <Package size={20} color="var(--text-secondary)" />
              )}
            </div>
              <div>
                <strong>{marketBuyModalItem.itemTitle}</strong>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Vendido por: {marketBuyModalItem.sellerName}</div>
              </div>
            </div>

            {isStackableItemType(marketBuyModalItem.itemType) && (
              <div style={{ marginBottom: '1.5rem' }}>
                <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Quantidade (Máx: {marketBuyModalItem.quantity || 1}):</label>
                <input 
                  type="number" 
                  min="1" 
                  max={marketBuyModalItem.quantity || 1} 
                  value={marketBuyQuantity}
                  onChange={(e) => setMarketBuyQuantity(Math.min(marketBuyModalItem.quantity || 1, Math.max(1, parseInt(e.target.value) || 1)))}
                  style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.5)', color: 'white' }}
                />
              </div>
            )}
            {marketBuyModalItem.itemType !== 'consumable' && (
              <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>Quantidade: 1</div>
            )}

            {economyType === 'xp' ? (
              <div style={{ marginBottom: '1.5rem' }}>
                <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>Forma de Pagamento:</label>
                {economySettings?.coinsCanBuyItems ? (
                  <select 
                    value={marketBuyPaymentMethod} 
                    onChange={(e) => setMarketBuyPaymentMethod(e.target.value as 'xp' | 'coins')}
                    style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}
                  >
                    <option value="xp">Pagar com XP ({(marketBuyModalItem.price || 0) * marketBuyQuantity} XP)</option>
                    <option value="coins">Pagar com Moedas ({(marketBuyModalItem.price || 0) * (economySettings?.coinToXPRatio || 10) * marketBuyQuantity} Moedas)</option>
                  </select>
                ) : (
                  <div style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}>
                    Pagar com XP ({(marketBuyModalItem.price || 0) * marketBuyQuantity} XP)
                  </div>
                )}
              </div>
            ) : (
              <div style={{ marginBottom: '1.5rem', fontSize: '1.1rem' }}>
                Total: <strong style={{ color: 'var(--gold-primary)' }}>{(marketBuyModalItem.price || 0) * marketBuyQuantity} Moedas</strong>
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.75rem', position: 'sticky', bottom: 0, background: 'inherit', paddingTop: '0.5rem', flexWrap: 'wrap' }}>
              <button onClick={() => setMarketBuyModalItem(null)} className="login-btn hover-brightness" style={{ flex: 1, background: 'var(--btn-bg)', color: 'var(--text-primary)', border: '1px solid var(--border-glass)' }}>Cancelar</button>
              {hasActiveCard && bankUnlocked && (economyType === 'coins' || economySettings?.coinsCanBuyItems) && (
                <button
                  type="button"
                  onClick={() => {
                    const mAmt = economyType === 'xp'
                      ? (marketBuyModalItem.price || 0) * (economySettings?.coinToXPRatio || 10) * marketBuyQuantity
                      : (marketBuyModalItem.price || 0) * marketBuyQuantity;
                    setMarketBuyPaymentMethod('coins');
                    setCardMode('debit');
                    setCardInstallments(1);
                    setCardCheckoutModal({ kind: 'market', amount: mAmt, label: `${marketBuyQuantity}x ${marketBuyModalItem.itemTitle}` });
                  }}
                  className="login-btn"
                  style={{ flex: 1, background: 'rgba(56,189,248,0.18)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.45)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem' }}
                >
                  <CreditCard size={15} /> Cartão
                </button>
              )}
              <button onClick={() => submitMarketBuy(false)} className="login-btn" disabled={purchasing === marketBuyModalItem.id} style={{ flex: 1, background: 'var(--gold-primary)', color: 'var(--text-on-gold, #000000)' }}>Confirmar</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Checkout com Cartão (Débito / Crédito) */}
      {cardCheckoutModal && createPortal(
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', backdropFilter: 'blur(6px)', zIndex: 10050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={() => !cardProcessing && setCardCheckoutModal(null)}>
          <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ width: '440px', maxWidth: '95vw', padding: '1.4rem', border: '1px solid rgba(56,189,248,0.45)', background: 'var(--bg-dark)', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <CreditCard size={20} /> Pagar com Cartão
              </h3>
              <button onClick={() => !cardProcessing && setCardCheckoutModal(null)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={20} /></button>
            </div>

            <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              Compra: <strong style={{ color: 'var(--text-primary)' }}>{cardCheckoutModal.label}</strong> • <strong style={{ color: 'var(--gold-primary)' }}>{cardCheckoutModal.amount.toLocaleString('pt-BR')} moedas</strong>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" onClick={() => { setCardMode('debit'); setCardInstallments(1); }} className="login-btn" style={{ flex: 1, padding: '0.5rem', background: cardMode === 'debit' ? '#10b981' : 'var(--bg-card)', color: cardMode === 'debit' ? '#022c22' : 'var(--text-primary)', border: '1px solid var(--border-glass)', fontWeight: 700 }}>
                Débito (Saldo Banco)
              </button>
              <button type="button" onClick={() => setCardMode('credit')} className="login-btn" style={{ flex: 1, padding: '0.5rem', background: cardMode === 'credit' ? '#38bdf8' : 'var(--bg-card)', color: cardMode === 'credit' ? '#082f49' : 'var(--text-primary)', border: '1px solid var(--border-glass)', fontWeight: 700 }}>
                Crédito (Fatura)
              </button>
            </div>

            {cardMode === 'credit' && (() => {
              const maxInst = cardCheckoutModal.amount >= 300 ? 12 : cardCheckoutModal.amount >= 100 ? 6 : 3;
              const plan = calculateCreditPlan(cardCheckoutModal.amount, cardInstallments);
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', padding: '0.65rem', borderRadius: '8px', background: 'rgba(56,189,248,0.08)', border: '1px solid rgba(56,189,248,0.25)' }}>
                  <label style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Parcelamento (1x–3x sem juros • 4x–12x com juros):</label>
                  <select value={cardInstallments} onChange={e => setCardInstallments(Number(e.target.value))} style={{ width: '100%', padding: '0.5rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }}>
                    {Array.from({ length: maxInst }, (_, i) => i + 1).map(n => {
                      const p = calculateCreditPlan(cardCheckoutModal.amount, n);
                      return (
                        <option key={n} value={n}>
                          {n}x de {p.perInstallment.toLocaleString('pt-BR')} moedas {p.interestRatePct === 0 ? '(sem juros)' : `(+${p.interestRatePct}% juros • total ${p.totalWithInterest.toLocaleString('pt-BR')})`}
                        </option>
                      );
                    })}
                  </select>
                  <span style={{ fontSize: '0.74rem', color: '#7dd3fc' }}>
                    Total na fatura: <strong>{plan.totalWithInterest.toLocaleString('pt-BR')} moedas</strong>
                  </span>
                </div>
              );
            })()}

            {(() => {
              const savedExpired = !!(savedCard && isSavedCardExpired(savedCard.expiry));
              const usingSaved = !!(savedCard && !savedExpired && useSavedCard);
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                  {savedExpired && savedCard && (
                    <div style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.45)', color: '#fca5a5', fontSize: '0.78rem' }}>
                      ⚠️ Seu cartão salvo (•••• {savedCard.last4}, val. {savedCard.expiry}) expirou e não pode ser usado. Atualize os dados abaixo.
                    </div>
                  )}

                  {usingSaved && savedCard ? (
                    <>
                      <div style={{ padding: '0.65rem 0.75rem', borderRadius: '8px', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#34d399', fontFamily: 'monospace' }}>
                            💳 •••• •••• •••• {savedCard.last4}
                          </span>
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                            Validade: ••/•• (dados ocultos)
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.4rem' }}>
                          <button
                            type="button"
                            onClick={() => setUseSavedCard(false)}
                            style={{ fontSize: '0.7rem', padding: '0.25rem 0.5rem', borderRadius: '6px', background: 'rgba(255,255,255,0.08)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', cursor: 'pointer' }}
                          >
                            Outro cartão
                          </button>
                          <button
                            type="button"
                            onClick={() => { persistSavedCard(null); setUseSavedCard(false); }}
                            style={{ fontSize: '0.7rem', padding: '0.25rem 0.5rem', borderRadius: '6px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#fca5a5', cursor: 'pointer' }}
                          >
                            Remover
                          </button>
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                        <input type="password" maxLength={3} value={cardCvcInput} onChange={e => setCardCvcInput(e.target.value.replace(/\D/g, ''))} placeholder="CVC (3 dígitos)" style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'monospace' }} />
                        <input type="password" maxLength={6} value={cardPinInput} onChange={e => setCardPinInput(e.target.value.replace(/\D/g, ''))} placeholder="Senha do cartão" style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                      </div>
                    </>
                  ) : (
                    <>
                      {savedCard && !savedExpired && (
                        <button
                          type="button"
                          onClick={() => setUseSavedCard(true)}
                          style={{ alignSelf: 'flex-start', fontSize: '0.74rem', padding: '0.25rem 0.55rem', borderRadius: '6px', background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.35)', color: '#7dd3fc', cursor: 'pointer' }}
                        >
                          ← Usar cartão salvo (•••• {savedCard.last4})
                        </button>
                      )}
                      <input type="text" value={cardNumberInput} onChange={e => setCardNumberInput(e.target.value)} placeholder="Número do cartão (16 dígitos)" style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'monospace' }} />
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                        <input type="text" maxLength={5} value={cardExpiryInput} onChange={e => setCardExpiryInput(e.target.value)} placeholder="Validade (MM/AA)" style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'monospace' }} />
                        <input type="text" maxLength={3} value={cardCvcInput} onChange={e => setCardCvcInput(e.target.value.replace(/\D/g, ''))} placeholder="CVC (3 dígitos)" style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)', fontFamily: 'monospace' }} />
                      </div>
                      <input type="password" maxLength={6} value={cardPinInput} onChange={e => setCardPinInput(e.target.value.replace(/\D/g, ''))} placeholder="Senha do cartão" style={{ padding: '0.55rem 0.7rem', borderRadius: '8px', background: 'var(--bg-dark)', border: '1px solid var(--border-glass)', color: 'var(--text-primary)' }} />
                    </>
                  )}
                </div>
              );
            })()}

            <button
              type="button"
              disabled={cardProcessing}
              onClick={async () => {
                if (!userData?.uid || !tenantId || !cardCheckoutModal) return;
                const savedExpired = !!(savedCard && isSavedCardExpired(savedCard.expiry));
                const usingSaved = !!(savedCard && !savedExpired && useSavedCard);
                const effNumber = usingSaved && savedCard ? savedCard.number : cardNumberInput;
                const effExpiry = usingSaved && savedCard ? savedCard.expiry : cardExpiryInput;

                if (usingSaved && savedExpired) {
                  showToast('Cartão salvo expirado! Atualize os dados do cartão.', 'error');
                  setUseSavedCard(false);
                  return;
                }

                setCardProcessing(true);
                try {
                  const res = await payWithBankCard({
                    studentId: userData.uid,
                    tenantId,
                    mode: cardMode,
                    amount: cardCheckoutModal.amount,
                    installments: cardMode === 'credit' ? cardInstallments : 1,
                    cardNumberInput: effNumber,
                    expiryInput: effExpiry,
                    cvcInput: cardCvcInput,
                    pinInput: cardPinInput,
                    description: cardCheckoutModal.label,
                  });
                  if (!res.ok) {
                    if (/expirad|vencid/i.test(res.message) && usingSaved) {
                      setUseSavedCard(false);
                    }
                    if (res.account?.card?.locked) {
                      setHasActiveCard(false);
                      setCardStatus('locked');
                      setCardCheckoutModal(null);
                      setCardPinInput('');
                      setCardCvcInput('');
                    }
                    showToast(res.message, 'error');
                    return;
                  }
                  if (res.account) setBankBalance(res.account.balance || 0);
                  const cleanDigits = effNumber.replace(/\D/g, '');
                  const cleanExpiry = effExpiry.trim();
                  const shouldPromptSave = !usingSaved && cleanDigits.length >= 12 && (
                    !savedCard || savedCard.number !== cleanDigits || savedCard.expiry !== cleanExpiry
                  );
                  const target = cardCheckoutModal;
                  setCardCheckoutModal(null);
                  setCardPinInput('');
                  setCardCvcInput('');
                  showToast(res.message, 'success');
                  if (target.kind === 'official') {
                    await handlePurchase(target.item, target.isGift, 'coins', true);
                  } else {
                    await submitMarketBuy(true);
                  }
                  if (shouldPromptSave) {
                    setSaveCardPrompt({
                      number: cleanDigits,
                      last4: cleanDigits.slice(-4),
                      expiry: cleanExpiry,
                    });
                  }
                } finally {
                  setCardProcessing(false);
                }
              }}
              className="login-btn"
              style={{ padding: '0.65rem', background: 'var(--gold-primary)', color: 'var(--text-on-gold, #000)', border: 'none', fontWeight: 800 }}
            >
              {cardProcessing ? 'Processando...' : `Autorizar ${cardMode === 'debit' ? 'Débito' : 'Crédito'}`}
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* Modal: Perguntar se deseja salvar o cartão para futuras compras */}
      {saveCardPrompt && createPortal(
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(5px)', zIndex: 10060, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={() => setSaveCardPrompt(null)}>
          <div className="glass-panel" onClick={e => e.stopPropagation()} style={{ width: '400px', maxWidth: '95vw', padding: '1.35rem', border: '1px solid rgba(56,189,248,0.45)', background: 'var(--bg-dark)', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.02rem', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <CreditCard size={18} /> Salvar Cartão para Futuras Compras?
            </h3>
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Deseja salvar os dados do cartão <strong style={{ color: 'var(--text-primary)', fontFamily: 'monospace' }}>•••• {saveCardPrompt.last4}</strong>? Nas próximas compras, eles ficarão ocultos e você precisará digitar apenas o <strong>CVC</strong> e a <strong>senha</strong> (enquanto o cartão não expirar).
            </p>
            <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setSaveCardPrompt(null)}
                className="login-btn"
                style={{ padding: '0.5rem 0.9rem', background: 'transparent', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)' }}
              >
                Agora não
              </button>
              <button
                type="button"
                onClick={async () => {
                  const toSave = saveCardPrompt;
                  setSaveCardPrompt(null);
                  await persistSavedCard(toSave);
                  showToast(`Cartão •••• ${toSave.last4} salvo com segurança!`, 'success');
                }}
                className="login-btn"
                style={{ padding: '0.5rem 1rem', background: '#10b981', color: '#022c22', border: 'none', fontWeight: 800 }}
              >
                Sim, salvar cartão
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Tooltip Portal */}
      {hoveredItem && (
        <ItemTooltip 
          item={items.find(i => i.id === hoveredItem) || marketItems.find(i => i.id === hoveredItem)} 
          mousePos={mousePos} 
        />
      )}
    </div>
  );
}
