import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Award,
  Check,
  Crown,
  Download,
  Film,
  GripVertical,
  Image as ImageIcon,
  Music,
  Play,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  Users,
  Volume2,
} from 'lucide-react';
import type { UserData } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { useDialog } from '../contexts/DialogContext';
import { RANKS, initRanks } from '../lib/ranks';
import { loadPreAuthorizedStudentsAsUsers, loadHiddenStudentIds } from '../lib/gradebook';
import { normalizeForComparison } from '../lib/nameValidation';
import { applyRumoAoMeritoPreset, applyRedacaoPreset, RUMO_AO_MERITO_LIST } from '../lib/rumoAoMeritoPreset';
import { exportGalaToPptx } from '../lib/galaPptxExport';
import * as XLSX from 'xlsx';
import {
  buildClassCodeDisplayMap,
  buildGalaSlides,
  createDefaultGalaConfig,
  createInitialsAvatarSvg,
  DEFAULT_GALA_CATEGORY_TEXTS,
  DEFAULT_GALA_PROGRAM_ORDER,
  DEFAULT_MEDAL_OPTIONS,
  deleteGalaLocalAudio,
  formatXpPtBr,
  isStudentLegendary,
  loadGalaConfig,
  loadGalaLocalAudio,
  mergeGalaClassesAndStudents,
  resolveLegendaryMinXp,
  resolveStudentPhoto,
  saveGalaConfig,
  saveGalaLocalAudio,
  saveGalaStudentPhoto,
  sortClassesNaturally,
  uploadGalaAudioToSupabase,
  type GalaAudioStorageKey,
  type GalaBestOfYearOrderMode,
  type GalaBestOfYearStudentSort,
  type GalaBestStudentEntry,
  type GalaCategoryTextKey,
  type GalaConfig,
  type GalaProgramBlockId,
} from '../lib/gala';

interface AdminGalaManagerProps {
  students: UserData[];
  schoolClasses: { id: string; name: string }[];
}

type SubSection = 'geral' | 'lendarios' | 'especial' | 'melhores' | 'redacao' | 'adventure' | 'superacao';

export default function AdminGalaManager({ students, schoolClasses }: AdminGalaManagerProps) {
  const navigate = useNavigate();
  const { tenantId, tenant } = useTenant();
  const { showAlert } = useDialog();

  const [subSection, setSubSection] = useState<SubSection>(() => {
    try {
      const saved = sessionStorage.getItem('gala_admin_subsection') as SubSection | null;
      if (saved && ['geral', 'lendarios', 'especial', 'melhores', 'redacao', 'adventure', 'superacao'].includes(saved)) {
        return saved;
      }
    } catch {}
    return 'geral';
  });
  const [config, setConfig] = useState<GalaConfig>(() =>
    createDefaultGalaConfig(tenant?.name || 'Colégio Adventista de Ibiúna', 10000)
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exportingPptx, setExportingPptx] = useState(false);
  const [pptxProgress, setPptxProgress] = useState('');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'local'>('saved');
  const hasLoadedRef = React.useRef(false);
  const latestConfigRef = React.useRef(config);
  const latestTenantRef = React.useRef(tenantId || '');
  latestConfigRef.current = config;
  latestTenantRef.current = tenantId || '';

  // Áudios locais no IndexedDB
  const [localAudio1Name, setLocalAudio1Name] = useState<string>('');
  const [localAudio2Name, setLocalAudio2Name] = useState<string>('');
  const [localAudioRedacaoName, setLocalAudioRedacaoName] = useState<string>('');
  const [localAudioAdventureName, setLocalAudioAdventureName] = useState<string>('');
  const [localAudioSuperacaoName, setLocalAudioSuperacaoName] = useState<string>('');
  const [localAudioEspecialName, setLocalAudioEspecialName] = useState<string>('');
  const [uploadingAudioKey, setUploadingAudioKey] = useState<GalaAudioStorageKey | null>(null);
  const [dragBlockId, setDragBlockId] = useState<GalaProgramBlockId | null>(null);

  // Filtros
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>(() => {
    try {
      return sessionStorage.getItem('gala_admin_class_filter') || 'all';
    } catch {
      return 'all';
    }
  });
  useEffect(() => {
    try { sessionStorage.setItem('gala_admin_class_filter', selectedClassFilter); } catch {}
  }, [selectedClassFilter]);
  const [searchQuery, setSearchQuery] = useState('');

  // Form Medalha Especial
  const [specialStudentId, setSpecialStudentId] = useState<string>('');
  const [specialCustomName, setSpecialCustomName] = useState<string>('');
  const [specialSubtitle, setSpecialSubtitle] = useState<string>('');

  // Form Importar / Cadastrar Alunos da Gala (Educação Infantil ao EM, sem login)
  const [extraNameInput, setExtraNameInput] = useState('');
  const [extraClassInput, setExtraClassInput] = useState('4º ano A');
  const [bulkImportText, setBulkImportText] = useState('');
  const [bulkDefaultClass, setBulkDefaultClass] = useState('4º ano A');
  const [xlsxPreviewGroups, setXlsxPreviewGroups] = useState<Array<{
    rawCode: string;
    displayName: string;
    students: { name: string; className: string }[];
    selected: boolean;
    alreadyInSystemCount: number;
  }> | null>(null);
  const [xlsxFileName, setXlsxFileName] = useState('');

  const [ranksVersion, setRanksVersion] = useState(0);
  const [preAuthLoaded, setPreAuthLoaded] = useState(false);
  const dirtyRef = React.useRef(false);

  const defaultLegendaryXp = useMemo(() => {
    const r = RANKS.find(rk => rk.name.toLowerCase().includes('lend'));
    return r ? r.minXp : 10000;
  }, [ranksVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let active = true;
    setLoading(true);
    hasLoadedRef.current = false;
    dirtyRef.current = false;
    (async () => {
      await initRanks(tenantId || undefined);
      if (!active) return;
      setRanksVersion(v => v + 1);
      const legendRank = RANKS.find(rk => rk.name.toLowerCase().includes('lend'));
      const rankMinXp = legendRank ? legendRank.minXp : 10000;
      const [loadedCfg, a1, a2, aRed, aAdv, aSup, aEsp] = await Promise.all([
        loadGalaConfig(tenantId || '', tenant?.name || 'Colégio Adventista de Ibiúna', rankMinXp),
        loadGalaLocalAudio('moment1'),
        loadGalaLocalAudio('moment2'),
        loadGalaLocalAudio('redacao'),
        loadGalaLocalAudio('adventure'),
        loadGalaLocalAudio('superacao'),
        loadGalaLocalAudio('especial'),
      ]);
      if (!active) return;
      setConfig(loadedCfg);
      setLocalAudio1Name(a1?.name || '');
      setLocalAudio2Name(a2?.name || '');
      setLocalAudioRedacaoName(aRed?.name || '');
      setLocalAudioAdventureName(aAdv?.name || '');
      setLocalAudioSuperacaoName(aSup?.name || '');
      setLocalAudioEspecialName(aEsp?.name || '');
      hasLoadedRef.current = true;
    })().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [tenantId, tenant?.name]);

  const [preAuthStudents, setPreAuthStudents] = useState<UserData[]>([]);
  const [hiddenStudentIds, setHiddenStudentIds] = useState<string[]>([]);
  const rumoAutoSeededRef = React.useRef(false);
  const awardGridRef = React.useRef<HTMLDivElement | null>(null);
  const savedGridScrollRef = React.useRef<number | null>(null);
  const awardDraftsRef = React.useRef<Record<string, Record<string, GalaBestStudentEntry>>>({});
  const [selectedMedalFilter, setSelectedMedalFilter] = useState<'all' | 'diamante' | 'ouro' | 'prata' | 'bronze' | 'unselected'>('all');

  useEffect(() => {
    let active = true;
    setPreAuthLoaded(false);
    if (!tenantId) {
      setPreAuthStudents([]);
      setHiddenStudentIds([]);
      setPreAuthLoaded(true);
      return;
    }
    Promise.all([
      loadPreAuthorizedStudentsAsUsers(tenantId, students),
      loadHiddenStudentIds(tenantId),
    ]).then(([list, hidden]) => {
      if (active) {
        setPreAuthStudents(list);
        setHiddenStudentIds(hidden);
        setPreAuthLoaded(true);
      }
    });
    return () => { active = false; };
  }, [tenantId, students]);

  useEffect(() => {
    if (loading || !preAuthLoaded || rumoAutoSeededRef.current) return;
    rumoAutoSeededRef.current = true;
    let updated = config;
    let changed = false;
    if (Object.keys(updated.bestOfYear || {}).length === 0) {
      updated = applyRumoAoMeritoPreset(updated, [...students, ...preAuthStudents]).nextConfig;
      changed = true;
    }
    if (Object.keys(updated.redacaoAwards || {}).length === 0) {
      updated = applyRedacaoPreset(updated, [...students, ...preAuthStudents]).nextConfig;
      changed = true;
    }
    if (changed) {
      setConfig(updated);
    }
  }, [loading, preAuthLoaded, config, students, preAuthStudents]);

  const effectiveStudents = useMemo(() => {
    const hiddenSet = new Set(hiddenStudentIds);
    return [...students, ...preAuthStudents].filter(s => !hiddenSet.has(s.uid));
  }, [students, preAuthStudents, hiddenStudentIds]);

  const { mergedStudents, mergedClasses } = useMemo(
    () => mergeGalaClassesAndStudents(config, effectiveStudents, schoolClasses),
    [config, effectiveStudents, schoolClasses]
  );

  const studentsOnly = useMemo(() => mergedStudents.filter(u => u.role === 'student'), [mergedStudents]);

  // Garante que fotos já salvas em customPhotos sejam indexadas também na base única por nome
  useEffect(() => {
    if (loading || studentsOnly.length === 0) return;
    const existingPhotos = config.customPhotos || {};
    const byName = config.customPhotosByName || {};
    const missingEntries: Record<string, string> = {};
    for (const st of studentsOnly) {
      const photo = existingPhotos[st.uid];
      if (!photo) continue;
      const norm = normalizeForComparison(st.name || '');
      if (norm && !byName[norm]) {
        missingEntries[norm] = photo;
      }
    }
    if (Object.keys(missingEntries).length > 0) {
      setConfig(prev => ({
        ...prev,
        customPhotosByName: { ...(prev.customPhotosByName || {}), ...missingEntries },
      }));
    }
  }, [loading, studentsOnly, config.customPhotos, config.customPhotosByName]);
  const effectiveMinXp = useMemo(() => resolveLegendaryMinXp(config, RANKS), [config, ranksVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const sortedClasses = useMemo(
    () => sortClassesNaturally(mergedClasses),
    [mergedClasses]
  );

  const slidesPreview = useMemo(
    () => buildGalaSlides(config, effectiveStudents, schoolClasses, RANKS),
    [config, effectiveStudents, schoolClasses, ranksVersion] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const legendaryCount = useMemo(
    () => slidesPreview.filter(s => s.type === 'student_lendario').length,
    [slidesPreview]
  );
  const bestCount = useMemo(
    () => studentsOnly.filter(s => !!config.bestOfYear[s.uid]).length,
    [studentsOnly, config.bestOfYear]
  );
  const redacaoCount = useMemo(
    () => studentsOnly.filter(s => !!(config.redacaoAwards || {})[s.uid]).length,
    [studentsOnly, config.redacaoAwards]
  );
  const adventureCount = useMemo(
    () => studentsOnly.filter(s => !!(config.adventureAwards || {})[s.uid]).length,
    [studentsOnly, config.adventureAwards]
  );
  const superacaoCount = useMemo(
    () => studentsOnly.filter(s => !!(config.superacaoAwards || {})[s.uid]).length,
    [studentsOnly, config.superacaoAwards]
  );

  const initialMountConfigRef = React.useRef(true);
  // Salvamento automático (debounced) sempre que houver qualquer alteração do usuário
  useEffect(() => {
    if (loading || !hasLoadedRef.current) return;
    if (initialMountConfigRef.current) {
      initialMountConfigRef.current = false;
      return;
    }
    dirtyRef.current = true;
    setSaveStatus('saving');
    const timer = window.setTimeout(async () => {
      const ok = await saveGalaConfig(latestTenantRef.current, latestConfigRef.current);
      dirtyRef.current = false;
      setSaveStatus(ok ? 'saved' : 'local');
    }, 500);
    return () => window.clearTimeout(timer);
  }, [config, loading]);

  // Garante que qualquer alteração pendente seja salva ao trocar de aba no Painel
  useEffect(() => {
    return () => {
      if (hasLoadedRef.current && dirtyRef.current && latestTenantRef.current) {
        saveGalaConfig(latestTenantRef.current, latestConfigRef.current);
      }
    };
  }, []);

  const handleSave = async (silent = false) => {
    setSaving(true);
    setSaveStatus('saving');
    try {
      const ok = await saveGalaConfig(tenantId || '', config);
      setSaveStatus(ok ? 'saved' : 'local');
      if (!silent) {
        if (ok) {
          await showAlert('Configuração Salva', 'Os dados da Premiação de Gala foram salvos com sucesso!');
        } else {
          await showAlert('Salvo Localmente', 'A configuração foi salva no navegador (cache local).');
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const handleStartPresentation = async (onlyBlock?: GalaProgramBlockId) => {
    await saveGalaConfig(tenantId || '', config);
    dirtyRef.current = false;
    navigate(onlyBlock ? `/gala?block=${encodeURIComponent(onlyBlock)}` : '/gala');
  };

  const handleAudioUpload = async (key: GalaAudioStorageKey, file?: File | null) => {
    if (!file) return;
    const name = await saveGalaLocalAudio(key, file);
    if (key === 'moment1') setLocalAudio1Name(name);
    else if (key === 'moment2') setLocalAudio2Name(name);
    else if (key === 'redacao') setLocalAudioRedacaoName(name);
    else if (key === 'adventure') setLocalAudioAdventureName(name);
    else if (key === 'superacao') setLocalAudioSuperacaoName(name);
    else if (key === 'especial') setLocalAudioEspecialName(name);

    if (tenantId) {
      setUploadingAudioKey(key);
      try {
        const publicUrl = await uploadGalaAudioToSupabase(tenantId, key, file);
        if (publicUrl) {
          const urlFieldMap: Record<GalaAudioStorageKey, keyof GalaConfig> = {
            moment1: 'musicMoment1Url',
            moment2: 'musicMoment2Url',
            redacao: 'musicRedacaoUrl',
            adventure: 'musicAdventureUrl',
            superacao: 'musicSuperacaoUrl',
            especial: 'musicEspecialUrl',
          };
          const field = urlFieldMap[key];
          setConfig(prev => ({ ...prev, [field]: publicUrl }));
        } else {
          await showAlert(
            'Salvo apenas neste dispositivo',
            'Não foi possível enviar o arquivo para o Supabase Storage (verifique o tamanho do arquivo ou conexão). A música ficou salva localmente neste navegador.'
          );
        }
      } finally {
        setUploadingAudioKey(null);
      }
    }
  };

  const handleClearAudio = async (key: GalaAudioStorageKey) => {
    await deleteGalaLocalAudio(key);
    if (key === 'moment1') {
      setLocalAudio1Name('');
      setConfig(prev => ({ ...prev, musicMoment1Url: '' }));
    } else if (key === 'moment2') {
      setLocalAudio2Name('');
      setConfig(prev => ({ ...prev, musicMoment2Url: '' }));
    } else if (key === 'redacao') {
      setLocalAudioRedacaoName('');
      setConfig(prev => ({ ...prev, musicRedacaoUrl: '' }));
    } else if (key === 'adventure') {
      setLocalAudioAdventureName('');
      setConfig(prev => ({ ...prev, musicAdventureUrl: '' }));
    } else if (key === 'superacao') {
      setLocalAudioSuperacaoName('');
      setConfig(prev => ({ ...prev, musicSuperacaoUrl: '' }));
    } else if (key === 'especial') {
      setLocalAudioEspecialName('');
      setConfig(prev => ({ ...prev, musicEspecialUrl: '' }));
    }
  };

  const resolvedProgramOrder = useMemo<GalaProgramBlockId[]>(() => {
    const base = config.programOrder && config.programOrder.length > 0 ? [...config.programOrder] : [...DEFAULT_GALA_PROGRAM_ORDER];
    DEFAULT_GALA_PROGRAM_ORDER.forEach(id => {
      if (!base.includes(id)) base.push(id);
    });
    return base;
  }, [config.programOrder]);

  const moveProgramBlock = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= resolvedProgramOrder.length || fromIdx === toIdx) return;
    const next = [...resolvedProgramOrder];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setConfig(prev => ({ ...prev, programOrder: next }));
  };

  const handleCustomPhotoUpload = (studentId: string, file?: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 280;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
          if (awardGridRef.current) {
            savedGridScrollRef.current = awardGridRef.current.scrollTop;
          }
          const studentObj = studentsOnly.find(s => s.uid === studentId);
          const studentName = studentObj?.name || studentId;
          const normName = normalizeForComparison(studentName);
          const nextByName = { ...(latestConfigRef.current.customPhotosByName || {}) };
          if (normName) nextByName[normName] = dataUrl;
          const next: GalaConfig = {
            ...latestConfigRef.current,
            customPhotos: { ...latestConfigRef.current.customPhotos, [studentId]: dataUrl },
            customPhotosByName: nextByName,
          };
          latestConfigRef.current = next;
          setConfig(next);
          setSaveStatus('saving');
          // Salva imediatamente no cofre individual de fotos (rápido e sem risco de sobrescrever)
          saveGalaStudentPhoto(latestTenantRef.current, studentName, studentId, dataUrl)
            .then(ok => setSaveStatus(ok ? 'saved' : 'local'))
            .catch(() => setSaveStatus('local'));
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  React.useLayoutEffect(() => {
    if (savedGridScrollRef.current !== null && awardGridRef.current) {
      const top = savedGridScrollRef.current;
      awardGridRef.current.scrollTop = top;
      requestAnimationFrame(() => {
        if (awardGridRef.current) awardGridRef.current.scrollTop = top;
      });
      savedGridScrollRef.current = null;
    }
  }, [config.customPhotos]);

  const toggleClassIncluded = (classId: string) => {
    setConfig(prev => {
      const allIds = sortedClasses.map(c => c.id);
      const current = prev.includedClassIds.length === 0 ? allIds : prev.includedClassIds;
      const exists = current.includes(classId);
      const next = exists ? current.filter(id => id !== classId) : [...current, classId];
      return {
        ...prev,
        includedClassIds: next.length === allIds.length ? [] : next,
      };
    });
  };

  const toggleLegendaryOverride = (student: UserData) => {
    const currentlyIncluded = isStudentLegendary(student, effectiveMinXp, config);
    setConfig(prev => {
      const excluded = new Set(prev.excludedLegendaryIds || []);
      const extra = new Set(prev.extraLegendaryIds || []);
      if (currentlyIncluded) {
        extra.delete(student.uid);
        excluded.add(student.uid);
      } else {
        excluded.delete(student.uid);
        extra.add(student.uid);
      }
      return {
        ...prev,
        excludedLegendaryIds: Array.from(excluded),
        extraLegendaryIds: Array.from(extra),
      };
    });
  };

  type AwardMapKey = 'bestOfYear' | 'redacaoAwards' | 'adventureAwards' | 'superacaoAwards';

  const toggleAwardEntry = (awardKey: AwardMapKey, student: UserData) => {
    setConfig(prev => {
      const next = { ...(prev[awardKey] || {}) };
      if (next[student.uid]) {
        if (!awardDraftsRef.current[awardKey]) awardDraftsRef.current[awardKey] = {};
        awardDraftsRef.current[awardKey][student.uid] = { ...next[student.uid] };
        delete next[student.uid];
      } else {
        const savedDraft = awardDraftsRef.current[awardKey]?.[student.uid];
        if (savedDraft) {
          next[student.uid] = { ...savedDraft, studentId: student.uid };
        } else {
          const normName = normalizeForComparison(student.name || '');
          const rumoMatch = awardKey === 'bestOfYear'
            ? RUMO_AO_MERITO_LIST.find(r => normalizeForComparison(r.name) === normName)
            : undefined;
          next[student.uid] = {
            studentId: student.uid,
            medalLabel: rumoMatch?.medalLabel || 'Medalha de Ouro',
            boletimAverage: rumoMatch?.boletimAverage || '',
          };
        }
      }
      return { ...prev, [awardKey]: next };
    });
  };

  const updateAwardEntry = (awardKey: AwardMapKey, studentId: string, patch: { medalLabel?: string; boletimAverage?: string; subject?: string }) => {
    setConfig(prev => {
      const map = prev[awardKey] || {};
      const current = map[studentId];
      if (!current) return prev;
      return {
        ...prev,
        [awardKey]: {
          ...map,
          [studentId]: { ...current, ...patch },
        },
      };
    });
  };

  const addSingleExtraStudent = () => {
    const name = extraNameInput.trim();
    const className = extraClassInput.trim() || '4º ano';
    if (!name) return;
    const newEntry = {
      id: `gala_st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      className,
    };
    setConfig(prev => ({
      ...prev,
      extraStudents: [...(prev.extraStudents || []), newEntry],
    }));
    setExtraNameInput('');
  };

  const importBulkExtraStudents = () => {
    const lines = bulkImportText
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    const fallbackCls = bulkDefaultClass.trim() || '4º ano';
    const created = lines.map((line, idx) => {
      const sepMatch = line.split(/[;\t,]/).map(p => p.trim()).filter(Boolean);
      const name = sepMatch[0] || line;
      const className = sepMatch[1] || fallbackCls;
      return {
        id: `gala_st_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        name,
        className,
      };
    });
    setConfig(prev => ({
      ...prev,
      extraStudents: [...(prev.extraStudents || []), ...created],
    }));
    setBulkImportText('');
    showAlert(`${created.length} aluno(s) importado(s) para a Gala! Você já pode enviar a foto e selecioná-los nas abas de premiação.`);
  };

  const handleXlsxFileSelect = async (file?: File) => {
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(firstSheet, { defval: '' });
      if (!rows.length) {
        showAlert('Planilha vazia', 'Não foram encontradas linhas na planilha selecionada.');
        return;
      }

      const keys = Object.keys(rows[0] || {});
      const findKey = (patterns: RegExp[]) => keys.find(k => patterns.some(p => p.test(normalizeForComparison(k))));
      const codeKey = findKey([/^codigo da turma$/, /^codigo.*turma/, /^turma$/]) || keys[1] || '';
      const nameKey = findKey([/^nome completo$/, /^nome do aluno$/, /^nome$/]) || keys[keys.length - 1] || '';

      const rawCodes = rows.map(r => String(r[codeKey] || '').trim()).filter(Boolean);
      const codeMap = buildClassCodeDisplayMap(rawCodes);

      const existingStudentNames = new Set(
        studentsOnly.map(s => `${normalizeForComparison(s.name)}|${normalizeForComparison(s.classId || '')}`)
      );
      const existingClassNames = new Set(
        sortedClasses.map(c => normalizeForComparison(c.name))
      );

      const grouped = new Map<string, { rawCode: string; displayName: string; students: { name: string; className: string }[]; alreadyInSystemCount: number }>();

      for (const r of rows) {
        const rawCode = String(r[codeKey] || '').trim();
        const studentName = String(r[nameKey] || '').trim();
        if (!rawCode || !studentName) continue;
        const displayName = codeMap[rawCode] || rawCode;
        if (!grouped.has(rawCode)) {
          grouped.set(rawCode, { rawCode, displayName, students: [], alreadyInSystemCount: 0 });
        }
        const entry = grouped.get(rawCode)!;
        const sig = `${normalizeForComparison(studentName)}|${normalizeForComparison(displayName)}`;
        if (existingStudentNames.has(sig)) {
          entry.alreadyInSystemCount++;
        } else if (!entry.students.some(s => normalizeForComparison(s.name) === normalizeForComparison(studentName))) {
          entry.students.push({ name: studentName, className: displayName });
        }
      }

      const list = Array.from(grouped.values())
        .map(g => ({
          ...g,
          selected: !existingClassNames.has(normalizeForComparison(g.displayName)) && g.students.length > 0,
        }))
        .sort((a, b) => sortClassesNaturally([{ name: a.displayName }, { name: b.displayName }])[0].name === a.displayName ? -1 : 1);

      setXlsxFileName(file.name);
      setXlsxPreviewGroups(list);
    } catch (err: any) {
      showAlert('Erro ao ler planilha', err?.message || 'Não foi possível ler o arquivo selecionado.');
    }
  };

  const confirmXlsxImport = () => {
    if (!xlsxPreviewGroups) return;
    const selectedGroups = xlsxPreviewGroups.filter(g => g.selected && g.students.length > 0);
    if (selectedGroups.length === 0) {
      showAlert('Nenhuma turma selecionada', 'Marque ao menos uma turma com novos alunos para importar.');
      return;
    }

    const existingSet = new Set(
      (config.extraStudents || []).map(s => `${normalizeForComparison(s.name)}|${normalizeForComparison(s.className)}`)
    );
    const toAdd: Array<{ id: string; name: string; className: string }> = [];
    selectedGroups.forEach((g, gIdx) => {
      g.students.forEach((st, sIdx) => {
        const sig = `${normalizeForComparison(st.name)}|${normalizeForComparison(st.className)}`;
        if (!existingSet.has(sig)) {
          existingSet.add(sig);
          toAdd.push({
            id: `gala_st_${Date.now()}_${gIdx}_${sIdx}_${Math.random().toString(36).slice(2, 5)}`,
            name: st.name,
            className: st.className,
          });
        }
      });
    });

    setConfig(prev => ({
      ...prev,
      extraStudents: [...(prev.extraStudents || []), ...toAdd],
    }));
    setXlsxPreviewGroups(null);
    setXlsxFileName('');
    showAlert(`${toAdd.length} aluno(s) de ${selectedGroups.length} turma(s) importado(s)! As turmas já estão disponíveis nas abas de premiação. Lembre-se de clicar em Salvar Configuração.`);
  };

  const removeExtraStudent = (studentId: string) => {
    setConfig(prev => {
      const nextBest = { ...(prev.bestOfYear || {}) };
      const nextRed = { ...(prev.redacaoAwards || {}) };
      const nextAdv = { ...(prev.adventureAwards || {}) };
      const nextSup = { ...(prev.superacaoAwards || {}) };
      delete nextBest[studentId];
      delete nextRed[studentId];
      delete nextAdv[studentId];
      delete nextSup[studentId];
      return {
        ...prev,
        extraStudents: (prev.extraStudents || []).filter(s => s.id !== studentId),
        bestOfYear: nextBest,
        redacaoAwards: nextRed,
        adventureAwards: nextAdv,
        superacaoAwards: nextSup,
      };
    });
  };

  const addSpecialMedal = () => {
    const selectedStudent = studentsOnly.find(s => s.uid === specialStudentId);
    const name = selectedStudent ? selectedStudent.name : specialCustomName.trim();
    if (!name) return;

    const className = selectedStudent
      ? sortedClasses.find(c => c.id === selectedStudent.classId || c.name === selectedStudent.classId)?.name || selectedStudent.classId || ''
      : '';

    setConfig(prev => ({
      ...prev,
      specialMedals: [
        ...prev.specialMedals,
        {
          id: `sm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          studentId: selectedStudent?.uid,
          name,
          subtitle: specialSubtitle.trim() || className,
          photoUrl: selectedStudent ? resolveStudentPhoto(selectedStudent, prev) : undefined,
        },
      ],
    }));

    setSpecialStudentId('');
    setSpecialCustomName('');
    setSpecialSubtitle('');
  };

  const removeSpecialMedal = (id: string) => {
    setConfig(prev => ({
      ...prev,
      specialMedals: prev.specialMedals.filter(m => m.id !== id),
    }));
  };

  const classOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    sortedClasses.forEach((c, idx) => {
      map.set(c.id, idx);
      map.set(c.name, idx);
    });
    return map;
  }, [sortedClasses]);

  const classCounts = useMemo(() => {
    const leg: Record<string, number> = {};
    const best: Record<string, number> = {};
    const redacao: Record<string, number> = {};
    const adventure: Record<string, number> = {};
    const superacao: Record<string, number> = {};
    for (const cls of sortedClasses) {
      const inCls = studentsOnly.filter(s => s.classId === cls.id || s.classId === cls.name);
      leg[cls.id] = inCls.filter(s => isStudentLegendary(s, effectiveMinXp, config)).length;
      best[cls.id] = inCls.filter(s => !!config.bestOfYear[s.uid]).length;
      redacao[cls.id] = inCls.filter(s => !!(config.redacaoAwards || {})[s.uid]).length;
      adventure[cls.id] = inCls.filter(s => !!(config.adventureAwards || {})[s.uid]).length;
      superacao[cls.id] = inCls.filter(s => !!(config.superacaoAwards || {})[s.uid]).length;
    }
    return { leg, best, redacao, adventure, superacao };
  }, [sortedClasses, studentsOnly, effectiveMinXp, config]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const selectedCls = sortedClasses.find(c => c.id === selectedClassFilter);
    return studentsOnly
      .filter(s => {
        if (selectedClassFilter === 'all') return true;
        return s.classId === selectedClassFilter || (selectedCls ? s.classId === selectedCls.name : false);
      })
      .filter(s => !q || (s.name || '').toLowerCase().includes(q))
      .sort((a, b) => {
        const orderA = classOrderMap.get(a.classId || '') ?? 9999;
        const orderB = classOrderMap.get(b.classId || '') ?? 9999;
        if (orderA !== orderB) return orderA - orderB;
        return (a.name || '').localeCompare(b.name || '', 'pt-BR');
      });
  }, [studentsOnly, selectedClassFilter, searchQuery, sortedClasses, classOrderMap]);

  if (loading) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
        Carregando configurador da Premiação de Gala...
      </div>
    );
  }

  return (
    <div style={{ animation: 'fadeIn 0.3s ease-out', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header da Gala */}
      <div
        className="glass-panel"
        style={{
          padding: '1.35rem 1.5rem',
          border: '1px solid rgba(239, 189, 57, 0.45)',
          background: 'linear-gradient(135deg, rgba(239, 189, 57, 0.12), rgba(15, 23, 42, 0.6))',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.45rem', display: 'flex', alignItems: 'center', gap: '0.6rem', color: '#EFBD39' }}>
            <Trophy size={26} />
            Premiação de Gala — Fim de Ano
          </h2>
          <p style={{ margin: '0.35rem 0 0 0', color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            Apresentação cinematográfica no padrão do evento: <strong>Momento 1 (Os Lendários)</strong> + <strong>Top Ranking</strong> + <strong>Medalha Especial</strong> + <strong>Momento 2 (Os Melhores do Ano)</strong>.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: '0.82rem',
              padding: '0.35rem 0.7rem',
              borderRadius: '999px',
              background: saveStatus === 'saving' ? 'rgba(239, 189, 57, 0.15)' : 'rgba(34, 197, 94, 0.14)',
              color: saveStatus === 'saving' ? '#EFBD39' : '#4ade80',
              border: saveStatus === 'saving' ? '1px solid rgba(239,189,57,0.4)' : '1px solid rgba(34,197,94,0.35)',
            }}
          >
            {saveStatus === 'saving' ? 'Salvando...' : saveStatus === 'saved' ? '✓ Salvo no banco' : '✓ Salvo localmente'}
          </span>

          <button
            className="login-btn"
            onClick={() => handleSave(false)}
            disabled={saving}
            style={{
              padding: '0.65rem 1.15rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              border: '1px solid var(--border-glass)',
              background: 'var(--bg-card)',
            }}
          >
            <Save size={17} />
            {saving ? 'Salvando...' : 'Salvar Configuração'}
          </button>

          <button
            className="login-btn"
            type="button"
            disabled={exportingPptx || slidesPreview.length === 0}
            onClick={async () => {
              setExportingPptx(true);
              setPptxProgress(`0/${slidesPreview.length}`);
              try {
                await exportGalaToPptx(config, slidesPreview, (cur, tot) => setPptxProgress(`${cur}/${tot}`));
              } catch (err: any) {
                showAlert('Erro ao exportar PPTX: ' + (err?.message || 'falha inesperada.'));
              } finally {
                setExportingPptx(false);
                setPptxProgress('');
              }
            }}
            title="Baixar pacote ZIP completo para usar offline: PPTX + pasta midias (vídeo e músicas) + instruções passo a passo nas notas dos slides"
            style={{
              padding: '0.65rem 1.05rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              background: 'rgba(56, 189, 248, 0.16)',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              color: '#7dd3fc',
              fontWeight: 'bold',
            }}
          >
            <Download size={16} />
            {exportingPptx ? `Gerando Backup (${pptxProgress})...` : 'Exportar Backup PPTX + Mídias'}
          </button>

          <button
            className="login-btn"
            onClick={() => handleStartPresentation()}
            style={{
              padding: '0.7rem 1.4rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              background: 'linear-gradient(135deg, #EFBD39, #A97B34)',
              color: '#000',
              fontWeight: 'bold',
              border: 'none',
              boxShadow: '0 4px 18px rgba(239, 189, 57, 0.35)',
            }}
          >
            <Play size={18} fill="#000" />
            Iniciar Apresentação de Gala ({loading || !preAuthLoaded ? '...' : `${slidesPreview.length} slides`})
          </button>
        </div>
      </div>

      {/* Cards de resumo rápido */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem' }}>
        <div className="glass-panel" style={{ padding: '0.9rem 1.1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Total de Slides</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 'bold', color: '#EFBD39', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Film size={18} /> {loading || !preAuthLoaded ? '...' : slidesPreview.length}
          </div>
        </div>
        <div className="glass-panel" style={{ padding: '0.9rem 1.1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Lendários (Meta {formatXpPtBr(effectiveMinXp)} XP)</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 'bold', color: '#a855f7', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Crown size={18} /> {legendaryCount}
          </div>
        </div>
        <div className="glass-panel" style={{ padding: '0.9rem 1.1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Medalha Especial</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 'bold', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Sparkles size={18} /> {config.specialMedals.length}
          </div>
        </div>
        <div className="glass-panel" style={{ padding: '0.9rem 1.1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{config.melhoresTitle || 'Melhores do Ano'}</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 'bold', color: '#22c55e', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Award size={18} /> {bestCount}
          </div>
        </div>
        <div className="glass-panel" style={{ padding: '0.9rem 1.1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{config.redacaoTitle || 'Concurso de Redação'}</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 'bold', color: '#f59e0b', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Award size={18} /> {redacaoCount}
          </div>
        </div>
        <div className="glass-panel" style={{ padding: '0.9rem 1.1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{config.adventureTitle || 'Adventure School'}</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 'bold', color: '#ec4899', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Trophy size={18} /> {adventureCount}
          </div>
        </div>
        <div className="glass-panel" style={{ padding: '0.9rem 1.1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{config.superacaoTitle || 'Superação'}</div>
          <div style={{ fontSize: '1.45rem', fontWeight: 'bold', color: '#14b8a6', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Award size={18} /> {superacaoCount}
          </div>
        </div>
      </div>

      {/* Sub-abas do configurador (seguem automaticamente a ordem definida no programa) */}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {(() => {
          const blockTabMeta: Record<string, { label: string; icon: React.ReactNode }> = {
            lendarios: { label: `Os Lendários (${legendaryCount})`, icon: <Crown size={16} /> },
            especial: { label: `Medalha Especial (${config.specialMedals.length})`, icon: <Sparkles size={16} /> },
            melhores: { label: `${config.melhoresTitle || 'Melhores do Ano'} (${bestCount})`, icon: <Award size={16} /> },
            redacao: { label: `${config.redacaoTitle || 'Concurso de Redação'} (${redacaoCount})`, icon: <Award size={16} /> },
            adventure: { label: `${config.adventureTitle || 'Adventure School'} (${adventureCount})`, icon: <Trophy size={16} /> },
            superacao: { label: `${config.superacaoTitle || 'Superação'} (${superacaoCount})`, icon: <Award size={16} /> },
          };
          const dynamicTabs = resolvedProgramOrder
            .filter(id => id !== 'top_ranking' && blockTabMeta[id])
            .map((id, idx) => ({
              key: id,
              label: `${idx + 2}. ${blockTabMeta[id].label}`,
              icon: blockTabMeta[id].icon,
            }));
          return [
            { key: 'geral', label: '1. Geral, Turmas, Alunos & Músicas', icon: <Music size={16} /> },
            ...dynamicTabs,
          ];
        })().map(tab => (
          <button
            key={tab.key}
            onClick={() => {
              const nextSub = tab.key as SubSection;
              setSubSection(nextSub);
              try { sessionStorage.setItem('gala_admin_subsection', nextSub); } catch {}
            }}
            className="login-btn"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.6rem 1rem',
              borderRadius: '10px',
              background: subSection === tab.key ? 'rgba(239, 189, 57, 0.2)' : 'var(--bg-card)',
              border: subSection === tab.key ? '1px solid #EFBD39' : '1px solid var(--border-glass)',
              color: subSection === tab.key ? '#EFBD39' : 'var(--text-primary)',
              fontWeight: subSection === tab.key ? 'bold' : 'normal',
            }}
          >
            {tab.icon} {tab.label}
          </button>
        ))}
      </div>

      {/* SEÇÃO 1: GERAL, TURMAS & MÚSICAS */}
      {subSection === 'geral' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
          <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.08rem', color: '#EFBD39' }}>Identidade & Regras da Cerimônia</h3>

            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
                Artigo & Nome da Instituição (Slide de Abertura)
              </label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <select
                  value={config.schoolArticle ?? (/^(colégio|colegio|instituto|centro|liceu)/i.test((config.schoolName || '').trim()) ? 'O' : 'A')}
                  onChange={e => setConfig(prev => ({ ...prev, schoolArticle: e.target.value as 'A' | 'O' | '' }))}
                  style={{ width: '105px', padding: '0.6rem 0.5rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.4)', color: 'white', fontWeight: 'bold' }}
                >
                  <option value="O">O</option>
                  <option value="A">A</option>
                  <option value="">Sem artigo</option>
                </select>
                <input
                  type="text"
                  value={config.schoolName}
                  onChange={e => setConfig(prev => ({ ...prev, schoolName: e.target.value }))}
                  placeholder="Ex: Colégio Adventista de Ibiúna"
                  style={{ flex: 1, padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white' }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
                Título do Momento 2 (Editável — ex: Destaques do Ano ou Melhores do Ano)
              </label>
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  value={config.melhoresTitle ?? 'Melhores do Ano'}
                  onChange={e => setConfig(prev => ({ ...prev, melhoresTitle: e.target.value }))}
                  placeholder="Ex: Destaques do Ano"
                  style={{ flex: 1, minWidth: '180px', padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white' }}
                />
                <button
                  type="button"
                  onClick={() => setConfig(prev => ({ ...prev, melhoresTitle: 'Destaques do Ano' }))}
                  className="login-btn"
                  style={{ padding: '0.45rem 0.75rem', fontSize: '0.76rem', background: 'rgba(239,189,57,0.18)', border: '1px solid #EFBD39', color: '#EFBD39' }}
                >
                  Usar "Destaques do Ano"
                </button>
                <button
                  type="button"
                  onClick={() => setConfig(prev => ({ ...prev, melhoresTitle: 'Melhores do Ano' }))}
                  className="login-btn"
                  style={{ padding: '0.45rem 0.75rem', fontSize: '0.76rem', background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)' }}
                >
                  Usar "Melhores do Ano"
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
                  Título Modalidade Redação
                </label>
                <input
                  type="text"
                  value={config.redacaoTitle ?? 'Concurso de Redação'}
                  onChange={e => setConfig(prev => ({ ...prev, redacaoTitle: e.target.value }))}
                  style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
                  Título Modalidade Adventure
                </label>
                <input
                  type="text"
                  value={config.adventureTitle ?? 'Adventure School'}
                  onChange={e => setConfig(prev => ({ ...prev, adventureTitle: e.target.value }))}
                  style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
                  Título Modalidade Superação
                </label>
                <input
                  type="text"
                  value={config.superacaoTitle ?? 'Superação'}
                  onChange={e => setConfig(prev => ({ ...prev, superacaoTitle: e.target.value }))}
                  style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
                  Subtítulo Top Ranking
                </label>
                <input
                  type="text"
                  value={config.topRankingSubtitle}
                  onChange={e => setConfig(prev => ({ ...prev, topRankingSubtitle: e.target.value }))}
                  placeholder="6º AO 9º ANO"
                  style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
                  Meta XP Lendário (Patentes)
                </label>
                <div style={{ padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(239,189,57,0.08)', color: '#EFBD39', fontWeight: 'bold', fontSize: '0.92rem' }}>
                  {formatXpPtBr(effectiveMinXp)} XP (automático)
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.3rem' }}>
                  Ordem dos Alunos por Turma
                </label>
                <select
                  value={config.orderMode}
                  onChange={e => setConfig(prev => ({ ...prev, orderMode: e.target.value as 'alpha' | 'xp_desc' }))}
                  style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.4)', color: 'white' }}
                >
                  <option value="alpha">Ordem Alfabética (padrão PowerPoint)</option>
                  <option value="xp_desc">Maior Pontuação (XP)</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', cursor: 'pointer', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', width: '100%', background: 'rgba(239,189,57,0.06)' }}>
                  <input
                    type="checkbox"
                    checked={config.suspenseMode}
                    onChange={e => setConfig(prev => ({ ...prev, suspenseMode: e.target.checked }))}
                  />
                  <span style={{ fontSize: '0.88rem' }}>Modo Suspense (revelar nome/foto no 2º clique)</span>
                </label>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>
                Turmas Participantes ({config.includedClassIds.length === 0 ? 'Todas' : config.includedClassIds.length})
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {sortedClasses.map(cls => {
                  const active = config.includedClassIds.length === 0 || config.includedClassIds.includes(cls.id);
                  return (
                    <button
                      key={cls.id}
                      type="button"
                      onClick={() => toggleClassIncluded(cls.id)}
                      style={{
                        padding: '0.4rem 0.75rem',
                        borderRadius: '8px',
                        border: active ? '1px solid #EFBD39' : '1px solid var(--border-glass)',
                        background: active ? 'rgba(239, 189, 57, 0.18)' : 'transparent',
                        color: active ? '#EFBD39' : 'var(--text-secondary)',
                        cursor: 'pointer',
                        fontSize: '0.85rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                      }}
                    >
                      {active && <Check size={14} />} {cls.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.08rem', color: '#EFBD39', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Volume2 size={19} /> Trilha Sonora por Premiação
            </h3>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Cada premiação leva sua própria música junto, <strong>independente da ordem</strong> em que você a colocar no programa!
            </p>

            {([
              {
                key: 'moment2' as GalaAudioStorageKey,
                title: `Música — ${config.melhoresTitle || 'Melhores do Ano'}`,
                localName: localAudio2Name,
                urlField: 'musicMoment2Url' as const,
                defaultMsg: '🎵 Trilha oficial do PPTX (Momento 2) ativa',
              },
              {
                key: 'redacao' as GalaAudioStorageKey,
                title: `Música — ${config.redacaoTitle || 'Concurso de Redação'}`,
                localName: localAudioRedacaoName,
                urlField: 'musicRedacaoUrl' as const,
                defaultMsg: '🎵 Usa trilha padrão (envie MP3 exclusivo abaixo se desejar)',
              },
              {
                key: 'adventure' as GalaAudioStorageKey,
                title: `Música — ${config.adventureTitle || 'Adventure School'}`,
                localName: localAudioAdventureName,
                urlField: 'musicAdventureUrl' as const,
                defaultMsg: '🎵 Usa trilha padrão (envie MP3 exclusivo abaixo se desejar)',
              },
              {
                key: 'superacao' as GalaAudioStorageKey,
                title: `Música — ${config.superacaoTitle || 'Superação'}`,
                localName: localAudioSuperacaoName,
                urlField: 'musicSuperacaoUrl' as const,
                defaultMsg: '🎵 Usa trilha padrão (envie MP3 exclusivo abaixo se desejar)',
              },
              {
                key: 'moment1' as GalaAudioStorageKey,
                title: 'Música — Os Lendários (Math Mastery)',
                localName: localAudio1Name,
                urlField: 'musicMoment1Url' as const,
                defaultMsg: '🎵 Trilha oficial do PPTX (Lendários) ativa',
              },
              {
                key: 'especial' as GalaAudioStorageKey,
                title: 'Música — Medalha Especial (Sempre no Topo)',
                localName: localAudioEspecialName,
                urlField: 'musicEspecialUrl' as const,
                defaultMsg: '🎵 Usa trilha padrão (envie MP3 exclusivo abaixo se desejar)',
              },
            ]).map(slot => (
              <div key={slot.key} style={{ padding: '0.7rem 0.85rem', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.2)' }}>
                <div style={{ fontWeight: 'bold', fontSize: '0.86rem', marginBottom: '0.35rem', color: '#FAC966' }}>
                  {slot.title}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <label className="login-btn" style={{ padding: '0.38rem 0.75rem', fontSize: '0.8rem', cursor: uploadingAudioKey === slot.key ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', opacity: uploadingAudioKey === slot.key ? 0.7 : 1 }}>
                    <Upload size={13} /> {uploadingAudioKey === slot.key ? 'Enviando para nuvem...' : 'Escolher MP3'}
                    <input
                      type="file"
                      accept="audio/*"
                      disabled={uploadingAudioKey === slot.key}
                      style={{ display: 'none' }}
                      onChange={e => handleAudioUpload(slot.key, e.target.files?.[0])}
                    />
                  </label>
                  {uploadingAudioKey === slot.key ? null : config[slot.urlField] ? (
                    <span style={{ fontSize: '0.8rem', color: '#22c55e' }}>✓ Salvo na nuvem{slot.localName ? ` (${slot.localName})` : ''}</span>
                  ) : slot.localName ? (
                    <span style={{ fontSize: '0.8rem', color: '#facc15' }}>✓ {slot.localName} (apenas este dispositivo)</span>
                  ) : (
                    <span style={{ fontSize: '0.78rem', color: '#38bdf8' }}>{slot.defaultMsg}</span>
                  )}
                  {(slot.localName || config[slot.urlField]) && (
                    <button
                      type="button"
                      onClick={() => handleClearAudio(slot.key)}
                      style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '0.78rem' }}
                    >
                      Remover
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={config[slot.urlField] || ''}
                  onChange={e => setConfig(prev => ({ ...prev, [slot.urlField]: e.target.value }))}
                  placeholder="Ou cole uma URL de áudio MP3 (opcional)"
                  style={{ marginTop: '0.4rem', width: '100%', padding: '0.4rem 0.65rem', borderRadius: '6px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white', fontSize: '0.8rem' }}
                />
              </div>
            ))}
          </div>

          {/* PAINEL ARRASTÁVEL: ORDEM DO PROGRAMA DA CERIMÔNIA */}
          <div className="glass-panel" style={{ gridColumn: '1 / -1', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.08rem', color: '#EFBD39', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Film size={19} /> Ordem do Programa da Cerimônia (Arraste para Reordenar)
                </h3>
                <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  Arraste os blocos ou use as setas ↑ / ↓ para definir a sequência e marque quais momentos farão parte da cerimônia final.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setConfig(prev => ({
                    ...prev,
                    enabledProgramBlocks: {
                      melhores: true,
                      redacao: true,
                      adventure: true,
                      superacao: true,
                      lendarios: true,
                      top_ranking: true,
                      especial: true,
                    },
                  }))}
                  className="login-btn"
                  style={{ padding: '0.42rem 0.8rem', fontSize: '0.78rem', background: 'rgba(34, 197, 94, 0.14)', border: '1px solid rgba(34, 197, 94, 0.4)', color: '#86efac' }}
                >
                  Ativar Todos
                </button>
                <button
                  type="button"
                  onClick={() => setConfig(prev => ({ ...prev, programOrder: [...DEFAULT_GALA_PROGRAM_ORDER] }))}
                  className="login-btn"
                  style={{ padding: '0.42rem 0.8rem', fontSize: '0.78rem', background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-glass)', color: 'var(--text-secondary)' }}
                >
                  Restaurar Ordem 2026
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.6rem' }}>
              {resolvedProgramOrder.map((blockId, idx) => {
                const metaMap: Record<GalaProgramBlockId, { label: string; badge: string; color: string }> = {
                  melhores: { label: config.melhoresTitle || 'Melhores do Ano', badge: `${bestCount} aluno(s)`, color: '#22c55e' },
                  redacao: { label: config.redacaoTitle || 'Concurso de Redação', badge: `${redacaoCount} aluno(s)`, color: '#f59e0b' },
                  adventure: { label: config.adventureTitle || 'Adventure School', badge: `${adventureCount} aluno(s)`, color: '#ec4899' },
                  superacao: { label: config.superacaoTitle || 'Superação', badge: `${superacaoCount} aluno(s)`, color: '#14b8a6' },
                  lendarios: { label: 'Os Lendários (Math Mastery)', badge: `${legendaryCount} aluno(s)`, color: '#a855f7' },
                  top_ranking: { label: 'Top Ranking (Por Turma)', badge: 'Resumo Geral', color: '#38bdf8' },
                  especial: { label: 'Medalha Especial (Sempre no Topo)', badge: `${config.specialMedals.length} homenagem(ns)`, color: '#EFBD39' },
                };
                const info = metaMap[blockId];
                const isEnabled = config.enabledProgramBlocks?.[blockId] !== false;
                return (
                  <div
                    key={blockId}
                    draggable
                    onDragStart={() => setDragBlockId(blockId)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (!dragBlockId || dragBlockId === blockId) return;
                      const fromIdx = resolvedProgramOrder.indexOf(dragBlockId);
                      if (fromIdx >= 0) moveProgramBlock(fromIdx, idx);
                      setDragBlockId(null);
                    }}
                    onDragEnd={() => setDragBlockId(null)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem',
                      padding: '0.65rem 0.8rem',
                      borderRadius: '10px',
                      border: dragBlockId === blockId ? '1px dashed #EFBD39' : isEnabled ? '1px solid var(--border-glass)' : '1px solid rgba(255,255,255,0.06)',
                      background: isEnabled ? 'rgba(15, 23, 42, 0.72)' : 'rgba(15, 23, 42, 0.35)',
                      opacity: isEnabled ? 1 : 0.58,
                      cursor: 'grab',
                    }}
                  >
                    <GripVertical size={17} color="#94a3b8" />
                    <input
                      type="checkbox"
                      checked={isEnabled}
                      onChange={(e) => setConfig(prev => ({
                        ...prev,
                        enabledProgramBlocks: {
                          ...(prev.enabledProgramBlocks || {}),
                          [blockId]: e.target.checked,
                        },
                      }))}
                      title={isEnabled ? 'Desativar este momento na cerimônia' : 'Ativar este momento na cerimônia'}
                      style={{ width: '16px', height: '16px', accentColor: '#EFBD39', cursor: 'pointer', flexShrink: 0 }}
                    />
                    <span style={{ width: '24px', height: '24px', borderRadius: '50%', background: 'rgba(239,189,57,0.18)', color: '#EFBD39', fontWeight: 'bold', fontSize: '0.8rem', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {idx + 1}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 'bold', fontSize: '0.86rem', color: 'white', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textDecoration: isEnabled ? 'none' : 'line-through' }}>
                        {info.label}
                      </div>
                      <div style={{ fontSize: '0.73rem', color: isEnabled ? info.color : '#64748b' }}>
                        {isEnabled ? info.badge : `${info.badge} • Oculto na cerimônia`}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.2rem' }}>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveProgramBlock(idx, idx - 1)}
                        style={{ background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: '6px', padding: '0.28rem', color: idx === 0 ? '#475569' : '#e2e8f0', cursor: idx === 0 ? 'default' : 'pointer' }}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === resolvedProgramOrder.length - 1}
                        onClick={() => moveProgramBlock(idx, idx + 1)}
                        style={{ background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: '6px', padding: '0.28rem', color: idx === resolvedProgramOrder.length - 1 ? '#475569' : '#e2e8f0', cursor: idx === resolvedProgramOrder.length - 1 ? 'default' : 'pointer' }}
                      >
                        <ArrowDown size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* PAINEL DE IMPORTAÇÃO / CADASTRO DE ALUNOS (EDUCAÇÃO INFANTIL AO EM, SEM LOGIN) */}
          <div className="glass-panel" style={{ gridColumn: '1 / -1', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.08rem', color: '#EFBD39', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Users size={19} /> Importar / Cadastrar Alunos da Gala (Educação Infantil ao EM — Sem Login)
                </h3>
                <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  Importe turmas da planilha XLSX oficial (ex.: <code>Relatório_de_alunos_por_turma.xlsx</code>) escolhendo quais séries trazer, ou cadastre manualmente. As turmas importadas aparecem automaticamente nas guias de premiação.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <label className="login-btn" style={{ padding: '0.45rem 0.85rem', background: 'rgba(56, 189, 248, 0.16)', border: '1px solid rgba(56, 189, 248, 0.45)', color: '#7dd3fc', fontWeight: 'bold', fontSize: '0.82rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Upload size={14} /> Importar Planilha XLSX / CSV
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    style={{ display: 'none' }}
                    onChange={e => {
                      handleXlsxFileSelect(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <span style={{ fontSize: '0.82rem', color: '#38bdf8', fontWeight: 'bold' }}>
                  {(config.extraStudents || []).length} aluno(s) extra(s) cadastrado(s)
                </span>
              </div>
            </div>

            {xlsxPreviewGroups && (
              <div style={{ padding: '0.95rem', borderRadius: '10px', border: '1px solid rgba(56, 189, 248, 0.45)', background: 'rgba(15, 23, 42, 0.75)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <div style={{ fontWeight: 'bold', fontSize: '0.92rem', color: '#7dd3fc' }}>
                      Selecionar Turmas para Importar ({xlsxFileName})
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      Turmas novas já vêm pré-marcadas. Marque ou desmarque exatamente as turmas que deseja trazer:
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setXlsxPreviewGroups(prev => prev ? prev.map(g => ({ ...g, selected: g.students.length > 0 })) : prev)}
                      style={{ padding: '0.3rem 0.65rem', borderRadius: '6px', border: '1px solid var(--border-glass)', background: 'rgba(255,255,255,0.06)', color: 'white', fontSize: '0.76rem', cursor: 'pointer' }}
                    >
                      Marcar Todas
                    </button>
                    <button
                      type="button"
                      onClick={() => setXlsxPreviewGroups(prev => prev ? prev.map(g => ({ ...g, selected: false })) : prev)}
                      style={{ padding: '0.3rem 0.65rem', borderRadius: '6px', border: '1px solid var(--border-glass)', background: 'rgba(255,255,255,0.06)', color: 'white', fontSize: '0.76rem', cursor: 'pointer' }}
                    >
                      Desmarcar Todas
                    </button>
                    <button
                      type="button"
                      onClick={() => setXlsxPreviewGroups(null)}
                      style={{ padding: '0.3rem 0.65rem', borderRadius: '6px', border: '1px solid rgba(239,68,68,0.4)', background: 'rgba(239,68,68,0.12)', color: '#fca5a5', fontSize: '0.76rem', cursor: 'pointer' }}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '0.45rem', maxHeight: '260px', overflowY: 'auto' }}>
                  {xlsxPreviewGroups.map(g => (
                    <label
                      key={g.rawCode}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        padding: '0.48rem 0.65rem',
                        borderRadius: '8px',
                        border: g.selected ? '1px solid #38bdf8' : '1px solid var(--border-glass)',
                        background: g.selected ? 'rgba(56, 189, 248, 0.14)' : 'rgba(255,255,255,0.03)',
                        cursor: 'pointer',
                        fontSize: '0.8rem',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={g.selected}
                        onChange={() => setXlsxPreviewGroups(prev => prev ? prev.map(x => x.rawCode === g.rawCode ? { ...x, selected: !x.selected } : x) : prev)}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 'bold', color: g.selected ? '#bae6fd' : 'var(--text-primary)' }}>
                          {g.displayName}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                          {g.rawCode} • {g.students.length} novo(s){g.alreadyInSystemCount > 0 ? ` (${g.alreadyInSystemCount} já na lista)` : ''}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {xlsxPreviewGroups.filter(g => g.selected).reduce((acc, g) => acc + g.students.length, 0)} aluno(s) selecionado(s)
                  </span>
                  <button
                    type="button"
                    onClick={confirmXlsxImport}
                    className="login-btn"
                    style={{ padding: '0.5rem 0.95rem', background: '#22c55e', color: '#000', fontWeight: 'bold', fontSize: '0.83rem' }}
                  >
                    Importar Turmas Selecionadas
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
              <div style={{ padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.2)', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                <div style={{ fontWeight: 'bold', fontSize: '0.88rem', color: '#FAC966' }}>Cadastro Individual Rápido</div>
                <input
                  type="text"
                  value={extraNameInput}
                  onChange={e => setExtraNameInput(e.target.value)}
                  placeholder="Nome completo do aluno"
                  style={{ width: '100%', padding: '0.5rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: 'white', fontSize: '0.84rem' }}
                />
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    value={sortedClasses.some(c => c.name === extraClassInput) ? extraClassInput : '__custom__'}
                    onChange={e => setExtraClassInput(e.target.value === '__custom__' ? '' : e.target.value)}
                    style={{ flex: '1 1 150px', minWidth: 0, padding: '0.5rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.35)', color: 'white', fontSize: '0.84rem' }}
                  >
                    {sortedClasses.map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                    <option value="__custom__">+ Outra turma (digitar)...</option>
                  </select>
                  {!sortedClasses.some(c => c.name === extraClassInput) && (
                    <input
                      type="text"
                      list="gala-class-suggestions"
                      value={extraClassInput}
                      onChange={e => setExtraClassInput(e.target.value)}
                      placeholder="Nome da turma"
                      style={{ flex: '1 1 130px', minWidth: 0, padding: '0.5rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: 'white', fontSize: '0.84rem' }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={addSingleExtraStudent}
                    className="login-btn"
                    style={{ padding: '0.5rem 0.85rem', background: '#22c55e', color: '#000', fontWeight: 'bold', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.3rem', flexShrink: 0 }}
                  >
                    <Plus size={15} /> Adicionar
                  </button>
                </div>
              </div>

              <div style={{ padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.2)', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                <div style={{ fontWeight: 'bold', fontSize: '0.88rem', color: '#FAC966' }}>Importação em Massa (Colar Lista / CSV)</div>
                <textarea
                  rows={3}
                  value={bulkImportText}
                  onChange={e => setBulkImportText(e.target.value)}
                  placeholder={'Um aluno por linha. Ex:\nAna Silva; 4º ano\nPedro Santos; 5º ano'}
                  style={{ width: '100%', padding: '0.5rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: 'white', fontSize: '0.82rem', resize: 'vertical' }}
                />
                <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    value={sortedClasses.some(c => c.name === bulkDefaultClass) ? bulkDefaultClass : '__custom__'}
                    onChange={e => setBulkDefaultClass(e.target.value === '__custom__' ? '' : e.target.value)}
                    style={{ flex: '1 1 150px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.35)', color: 'white', fontSize: '0.8rem' }}
                  >
                    {sortedClasses.map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                    <option value="__custom__">+ Outra turma (digitar)...</option>
                  </select>
                  {!sortedClasses.some(c => c.name === bulkDefaultClass) && (
                    <input
                      type="text"
                      list="gala-class-suggestions"
                      value={bulkDefaultClass}
                      onChange={e => setBulkDefaultClass(e.target.value)}
                      placeholder="Turma padrão se omitida"
                      style={{ flex: '1 1 130px', minWidth: 0, padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: 'white', fontSize: '0.8rem' }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={importBulkExtraStudents}
                    className="login-btn"
                    style={{ padding: '0.48rem 0.85rem', background: '#EFBD39', color: '#000', fontWeight: 'bold', fontSize: '0.82rem', flexShrink: 0 }}
                  >
                    Importar Lista
                  </button>
                </div>
              </div>
            </div>

            <datalist id="gala-class-suggestions">
              {sortClassesNaturally(
                Array.from(
                  new Set([
                    ...sortedClasses.map(c => c.name),
                    'Maternal', 'Pré I', 'Pré II A', 'Pré II B',
                    '1º ano A', '1º ano B', '2º ano A', '2º ano B',
                    '3º ano A', '3º ano B', '4º ano A', '4º ano B',
                    '5º ano A', '5º ano B', '6º ano A', '6º ano B',
                    '7º ano', '8º ano', '9º ano',
                  ])
                ).map(name => ({ name }))
              ).map(c => (
                <option key={c.name} value={c.name} />
              ))}
            </datalist>

            {(config.extraStudents || []).length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.55rem', maxHeight: '240px', overflowY: 'auto' }}>
                {(config.extraStudents || []).map(ex => {
                  const photo = config.customPhotos?.[ex.id] || ex.photoUrl || createInitialsAvatarSvg(ex.name);
                  return (
                    <div key={ex.id} style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(255,255,255,0.03)' }}>
                      <img src={photo} alt={ex.name} style={{ width: '34px', height: '34px', borderRadius: '50%', objectFit: 'cover', objectPosition: '50% 15%', border: '1px solid #EFBD39' }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 'bold', fontSize: '0.82rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ex.name}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{ex.className}</div>
                      </div>
                      <label title="Enviar Foto Gala" style={{ cursor: 'pointer', padding: '0.25rem 0.45rem', borderRadius: '6px', background: 'rgba(56,189,248,0.16)', color: '#38bdf8', fontSize: '0.72rem', fontWeight: 'bold', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                        <ImageIcon size={12} /> Foto
                        <input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => handleCustomPhotoUpload(ex.id, e.target.files?.[0])} />
                      </label>
                      <button type="button" onClick={() => removeExtraStudent(ex.id)} style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '0.2rem' }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* BARRA DE BUSCA + GUIAS POR SÉRIE */}
      {(subSection === 'lendarios' || subSection === 'melhores' || subSection === 'redacao' || subSection === 'adventure' || subSection === 'superacao') && (
        <>
        <div className="glass-panel" style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          {(() => {
            const catKey = subSection as GalaCategoryTextKey;
            const defText = DEFAULT_GALA_CATEGORY_TEXTS[catKey];
            const currentSub = config.categoryTexts?.[catKey]?.subtitle ?? defText.subtitle;
            const currentBody = config.categoryTexts?.[catKey]?.body ?? defText.body;
            const isModified =
              (config.categoryTexts?.[catKey]?.subtitle !== undefined && config.categoryTexts?.[catKey]?.subtitle !== defText.subtitle) ||
              (config.categoryTexts?.[catKey]?.body !== undefined && config.categoryTexts?.[catKey]?.body !== defText.body);
            return (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#FAC966' }}>
                    Textos Exibidos no Slide do Aluno (Personalizável)
                  </span>
                  {isModified && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfig(prev => {
                          const nextTexts = { ...(prev.categoryTexts || {}) };
                          delete nextTexts[catKey];
                          return { ...prev, categoryTexts: nextTexts };
                        })
                      }
                      style={{ fontSize: '0.72rem', padding: '0.2rem 0.55rem', borderRadius: '6px', border: '1px solid var(--border-glass)', background: 'rgba(255,255,255,0.06)', color: 'var(--text-secondary)', cursor: 'pointer' }}
                    >
                      Restaurar texto padrão
                    </button>
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 1fr) minmax(280px, 2fr)', gap: '0.55rem' }}>
                  <input
                    type="text"
                    value={currentSub}
                    onChange={e =>
                      setConfig(prev => ({
                        ...prev,
                        categoryTexts: {
                          ...(prev.categoryTexts || {}),
                          [catKey]: { ...(prev.categoryTexts?.[catKey] || {}), subtitle: e.target.value },
                        },
                      }))
                    }
                    placeholder={defText.subtitle}
                    title="Subtítulo dourado exibido abaixo do nome do aluno"
                    style={{ padding: '0.42rem 0.65rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: '#FAC966', fontSize: '0.8rem' }}
                  />
                  <input
                    type="text"
                    value={currentBody}
                    onChange={e =>
                      setConfig(prev => ({
                        ...prev,
                        categoryTexts: {
                          ...(prev.categoryTexts || {}),
                          [catKey]: { ...(prev.categoryTexts?.[catKey] || {}), body: e.target.value },
                        },
                      }))
                    }
                    placeholder={defText.body}
                    title="Mensagem principal exibida no slide do aluno"
                    style={{ padding: '0.42rem 0.65rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.3)', color: 'white', fontSize: '0.8rem' }}
                  />
                </div>
              </>
            );
          })()}
        </div>
        <div className="glass-panel" style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', background: 'rgba(0,0,0,0.25)', padding: '0.45rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)' }}>
            <Search size={16} color="var(--text-secondary)" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Buscar aluno por nome..."
              style={{ background: 'transparent', border: 'none', color: 'white', width: '100%', outline: 'none' }}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setSelectedClassFilter('all')}
              style={{
                padding: '0.42rem 0.85rem',
                borderRadius: '8px',
                border: selectedClassFilter === 'all' ? '1px solid #EFBD39' : '1px solid var(--border-glass)',
                background: selectedClassFilter === 'all' ? '#EFBD39' : 'rgba(255,255,255,0.04)',
                color: selectedClassFilter === 'all' ? '#000' : 'var(--text-primary)',
                fontWeight: selectedClassFilter === 'all' ? 'bold' : 'normal',
                cursor: 'pointer',
                fontSize: '0.84rem',
              }}
            >
              Todas ({subSection === 'lendarios' ? legendaryCount : subSection === 'redacao' ? redacaoCount : subSection === 'adventure' ? adventureCount : subSection === 'superacao' ? superacaoCount : bestCount})
            </button>

            {sortedClasses.map(c => {
              const count =
                subSection === 'lendarios'
                  ? (classCounts.leg[c.id] || 0)
                  : subSection === 'redacao'
                  ? (classCounts.redacao[c.id] || 0)
                  : subSection === 'adventure'
                  ? (classCounts.adventure[c.id] || 0)
                  : subSection === 'superacao'
                  ? (classCounts.superacao[c.id] || 0)
                  : (classCounts.best[c.id] || 0);
              const active = selectedClassFilter === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedClassFilter(c.id)}
                  style={{
                    padding: '0.42rem 0.85rem',
                    borderRadius: '8px',
                    border: active ? '1px solid #EFBD39' : '1px solid var(--border-glass)',
                    background: active ? '#EFBD39' : 'rgba(255,255,255,0.04)',
                    color: active ? '#000' : 'var(--text-primary)',
                    fontWeight: active ? 'bold' : 'normal',
                    cursor: 'pointer',
                    fontSize: '0.84rem',
                  }}
                >
                  {c.name} ({count})
                </button>
              );
            })}
          </div>
        </div>
        </>
      )}

      {/* SEÇÃO 2: MOMENTO 1 — OS LENDÁRIOS */}
      {subSection === 'lendarios' && (
        <div className="glass-panel" style={{ padding: '1.1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ margin: 0, color: '#EFBD39' }}>Alunos Lendários (Automático por XP + Ajustes Manuais)</h3>
              <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                Todo aluno com <strong>{formatXpPtBr(effectiveMinXp)} XP</strong> ou patente Lendário entra automaticamente. Você pode ajustar a inclusão ou enviar uma foto especial de gala aqui.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleStartPresentation('lendarios')}
              className="login-btn"
              style={{ padding: '0.48rem 0.9rem', background: 'linear-gradient(135deg, #EFBD39, #B8862D)', color: '#000', fontWeight: 'bold', border: 'none', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <Play size={14} fill="currentColor" /> Visualizar só esta categoria
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '0.75rem', maxHeight: '520px', overflowY: 'auto', paddingRight: '0.25rem' }}>
            {filteredStudents.map(st => {
              const included = isStudentLegendary(st, effectiveMinXp, config);
              const clsName = sortedClasses.find(c => c.id === st.classId || c.name === st.classId)?.name || st.classId || 'Sem turma';
              const photo = resolveStudentPhoto(st, config);
              return (
                <div
                  key={st.uid}
                  style={{
                    padding: '0.75rem',
                    borderRadius: '10px',
                    border: included ? '1px solid rgba(239, 189, 57, 0.6)' : '1px solid var(--border-glass)',
                    background: included ? 'rgba(239, 189, 57, 0.08)' : 'rgba(255,255,255,0.02)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                  }}
                >
                  <img
                    src={photo}
                    alt={st.name}
                    onError={e => { e.currentTarget.src = createInitialsAvatarSvg(st.name || 'Aluno'); }}
                    style={{ width: '48px', height: '48px', borderRadius: '50%', objectFit: 'cover', objectPosition: '50% 15%', border: included ? '2px solid #EFBD39' : '1px solid var(--border-glass)' }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 'bold', fontSize: '0.92rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {st.name}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {clsName} • <strong style={{ color: '#EFBD39' }}>{formatXpPtBr(st.xp || 0)} XP</strong>
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.35rem', alignItems: 'center' }}>
                      <label style={{ fontSize: '0.74rem', color: '#38bdf8', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                        <ImageIcon size={12} /> Foto Gala
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={e => handleCustomPhotoUpload(st.uid, e.target.files?.[0])}
                        />
                      </label>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleLegendaryOverride(st)}
                    style={{
                      padding: '0.4rem 0.65rem',
                      borderRadius: '8px',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '0.78rem',
                      fontWeight: 'bold',
                      background: included ? '#EFBD39' : 'rgba(255,255,255,0.08)',
                      color: included ? '#000' : 'var(--text-secondary)',
                    }}
                  >
                    {included ? 'Lendário ✓' : 'Incluir'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SEÇÃO 3: MEDALHA ESPECIAL */}
      {subSection === 'especial' && (
        <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ margin: 0, color: '#EFBD39' }}>Medalha Especial — "Sempre no Topo"</h3>
              <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Homenagem especial exibida logo após o Top Ranking (como no slide 110–111 do PowerPoint).
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleStartPresentation('especial')}
              className="login-btn"
              style={{ padding: '0.48rem 0.9rem', background: 'linear-gradient(135deg, #EFBD39, #B8862D)', color: '#000', fontWeight: 'bold', border: 'none', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <Play size={14} fill="currentColor" /> Visualizar só esta categoria
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'flex-end' }}>
            <div style={{ flex: '1 1 220px' }}>
              <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                Selecionar aluno do sistema
              </label>
              <select
                value={specialStudentId}
                onChange={e => {
                  setSpecialStudentId(e.target.value);
                  if (e.target.value) setSpecialCustomName('');
                }}
                style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.35)', color: 'white' }}
              >
                <option value="">-- Ou digite o nome ao lado --</option>
                {studentsOnly.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR')).map(s => (
                  <option key={s.uid} value={s.uid}>
                    {s.name} ({sortedClasses.find(c => c.id === s.classId || c.name === s.classId)?.name || s.classId || 'Sem turma'})
                  </option>
                ))}
              </select>
            </div>

            <div style={{ flex: '1 1 200px' }}>
              <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                Ou nome manual
              </label>
              <input
                type="text"
                value={specialCustomName}
                onChange={e => {
                  setSpecialCustomName(e.target.value);
                  if (e.target.value) setSpecialStudentId('');
                }}
                placeholder="Nome do homenageado"
                style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white' }}
              />
            </div>

            <div style={{ flex: '0 1 160px' }}>
              <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                Turma / Ano (opcional)
              </label>
              <input
                type="text"
                value={specialSubtitle}
                onChange={e => setSpecialSubtitle(e.target.value)}
                placeholder="Ex: 9º ano"
                style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.25)', color: 'white' }}
              />
            </div>

            <button
              type="button"
              onClick={addSpecialMedal}
              className="login-btn"
              style={{ padding: '0.58rem 1rem', background: '#EFBD39', color: '#000', fontWeight: 'bold', border: 'none', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <Plus size={16} /> Adicionar
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '0.65rem' }}>
            {config.specialMedals.length === 0 ? (
              <div style={{ gridColumn: '1 / -1', padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)', border: '1px dashed var(--border-glass)', borderRadius: '10px' }}>
                Nenhum aluno adicionado à Medalha Especial ainda. Se ficar vazio, essa seção é pulada automaticamente na apresentação.
              </div>
            ) : (
              config.specialMedals.map(item => (
                <div key={item.id} style={{ padding: '0.75rem', borderRadius: '10px', border: '1px solid rgba(239,189,57,0.45)', background: 'rgba(239,189,57,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem' }}>
                  <div>
                    <div style={{ fontWeight: 'bold', color: '#FAC966' }}>{item.name}</div>
                    {item.subtitle && <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{item.subtitle}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeSpecialMedal(item.id)}
                    style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer' }}
                    title="Remover"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SEÇÕES 4, 5, 6 e 7: MELHORES/DESTAQUES, CONCURSO DE REDAÇÃO, ADVENTURE SCHOOL, SUPERAÇÃO */}
      {(subSection === 'melhores' || subSection === 'redacao' || subSection === 'adventure' || subSection === 'superacao') && (() => {
        const awardKey: AwardMapKey =
          subSection === 'redacao'
            ? 'redacaoAwards'
            : subSection === 'adventure'
            ? 'adventureAwards'
            : subSection === 'superacao'
            ? 'superacaoAwards'
            : 'bestOfYear';
        const sectionTitle =
          subSection === 'redacao'
            ? (config.redacaoTitle || 'Concurso de Redação')
            : subSection === 'adventure'
            ? (config.adventureTitle || 'Adventure School')
            : subSection === 'superacao'
            ? (config.superacaoTitle || 'Superação')
            : (config.melhoresTitle || 'Melhores do Ano');
        const sectionDesc =
          subSection === 'redacao'
            ? 'Selecione os vencedores do Concurso de Redação, escolha a medalha (Bronze, Prata, Ouro ou Diamante) — o slide já inclui o Certificado Oficial.'
            : subSection === 'adventure'
            ? 'Selecione os alunos que se destacaram no Projeto Adventure School e escolha a medalha de cada um.'
            : subSection === 'superacao'
            ? 'Selecione os alunos homenageados pela dedicação, esforço e evolução ao longo do ano, envie a Foto Gala e escolha a medalha de cada um.'
            : 'Marque os alunos que se destacaram, informe opcionalmente a média final, envie a Foto Gala e escolha a medalha de cada um.';
        const activeMap = config[awardKey] || {};
        const getMedalKey = (label?: string): 'diamante' | 'ouro' | 'prata' | 'bronze' => {
          const l = (label || '').toLowerCase();
          if (l.includes('diamante')) return 'diamante';
          if (l.includes('prata')) return 'prata';
          if (l.includes('bronze')) return 'bronze';
          return 'ouro';
        };
        const medalCounts = {
          all: filteredStudents.length,
          diamante: filteredStudents.filter(s => activeMap[s.uid] && getMedalKey(activeMap[s.uid].medalLabel) === 'diamante').length,
          ouro: filteredStudents.filter(s => activeMap[s.uid] && getMedalKey(activeMap[s.uid].medalLabel) === 'ouro').length,
          prata: filteredStudents.filter(s => activeMap[s.uid] && getMedalKey(activeMap[s.uid].medalLabel) === 'prata').length,
          bronze: filteredStudents.filter(s => activeMap[s.uid] && getMedalKey(activeMap[s.uid].medalLabel) === 'bronze').length,
          unselected: filteredStudents.filter(s => !activeMap[s.uid]).length,
        };
        const medalDisplayedStudents = filteredStudents.filter(s => {
          if (selectedMedalFilter === 'all') return true;
          if (selectedMedalFilter === 'unselected') return !activeMap[s.uid];
          return !!activeMap[s.uid] && getMedalKey(activeMap[s.uid].medalLabel) === selectedMedalFilter;
        });

        return (
          <div className="glass-panel" style={{ padding: '1.1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <h3 style={{ margin: 0, color: '#EFBD39' }}>{sectionTitle}</h3>
                <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  {sectionDesc}
                </p>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem', alignItems: 'center' }}>
              {(subSection === 'redacao' || subSection === 'adventure' || subSection === 'superacao') && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                  <label style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 'bold' }}>
                    Modo de Exibição nos Slides
                  </label>
                  <select
                    value={config.awardLayoutModes?.[subSection] || 'individual'}
                    onChange={e =>
                      setConfig(prev => ({
                        ...prev,
                        awardLayoutModes: {
                          ...(prev.awardLayoutModes || {}),
                          [subSection]: e.target.value as 'individual' | 'grid',
                        },
                      }))
                    }
                    style={{ padding: '0.42rem 0.65rem', borderRadius: '8px', border: '1px solid rgba(56,189,248,0.45)', background: 'rgba(0,0,0,0.45)', color: '#7dd3fc', fontSize: '0.8rem', fontWeight: 'bold' }}
                  >
                    <option value="individual">1 Aluno por Slide (Detalhado)</option>
                    <option value="grid">Todos Juntos na Tela (Grade Compacta)</option>
                  </select>
                </div>
              )}
              <button
                type="button"
                onClick={() => handleStartPresentation(subSection as GalaProgramBlockId)}
                className="login-btn"
                style={{ padding: '0.48rem 0.9rem', background: 'linear-gradient(135deg, #EFBD39, #B8862D)', color: '#000', fontWeight: 'bold', border: 'none', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', alignSelf: 'flex-end' }}
              >
                <Play size={14} fill="currentColor" /> Visualizar só esta categoria
              </button>
              {subSection === 'melhores' && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem', alignItems: 'center' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                    <label style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 'bold' }}>
                      Ordem de Chamada nos Slides
                    </label>
                    <select
                      value={config.bestOfYearOrderMode || 'class_desc'}
                      onChange={e => setConfig(prev => ({ ...prev, bestOfYearOrderMode: e.target.value as GalaBestOfYearOrderMode }))}
                      style={{ padding: '0.42rem 0.65rem', borderRadius: '8px', border: '1px solid rgba(239,189,57,0.45)', background: 'rgba(0,0,0,0.45)', color: '#FAC966', fontSize: '0.82rem', fontWeight: 'bold' }}
                    >
                      <option value="class_desc">Por Turma: Diamante → Ouro → Prata → Bronze (PDF)</option>
                      <option value="class_asc">Por Turma: Bronze → Prata → Ouro → Diamante (Inverso)</option>
                      <option value="medal_asc">Por Medalha (Todas as Séries): Bronze → Prata → Ouro → Diamante</option>
                      <option value="medal_desc">Por Medalha (Todas as Séries): Diamante → Ouro → Prata → Bronze</option>
                    </select>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                    <label style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 'bold' }}>
                      Ordem dentro da Medalha
                    </label>
                    <select
                      value={config.bestOfYearStudentSort || 'alpha'}
                      onChange={e => setConfig(prev => ({ ...prev, bestOfYearStudentSort: e.target.value as GalaBestOfYearStudentSort }))}
                      style={{ padding: '0.42rem 0.65rem', borderRadius: '8px', border: '1px solid rgba(239,189,57,0.45)', background: 'rgba(0,0,0,0.45)', color: '#FAC966', fontSize: '0.82rem', fontWeight: 'bold' }}
                    >
                      <option value="alpha">Ordem Alfabética (A → Z)</option>
                      <option value="score_desc">Por Nota (Maior → Menor)</option>
                      <option value="score_asc">Por Nota (Menor → Maior)</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const res = applyRumoAoMeritoPreset(config, [...students, ...preAuthStudents]);
                      setConfig(res.nextConfig);
                      showAlert(`Lista Rumo ao Mérito (PDF) aplicada! ${res.totalConfigured} aluno(s) configurado(s) (${res.matchedExisting} já existente(s) no sistema, ${res.createdExtras} novo(s) cadastrado(s) sem duplicar). Clique em Salvar Configuração para gravar.`);
                    }}
                    className="login-btn"
                    style={{ padding: '0.48rem 0.85rem', background: 'rgba(56,189,248,0.16)', border: '1px solid rgba(56,189,248,0.45)', color: '#7dd3fc', fontWeight: 'bold', fontSize: '0.8rem', alignSelf: 'flex-end' }}
                    title="Aplicar/sincronizar alunos e medalhas do arquivo Média 1º,2º e 3ºBimestre.pdf sem duplicar existentes"
                  >
                    Sincronizar Lista PDF (Rumo ao Mérito)
                  </button>
                </div>
              )}
              {subSection === 'redacao' && (
                <button
                  type="button"
                  onClick={() => {
                    const res = applyRedacaoPreset(config, [...students, ...preAuthStudents]);
                    setConfig(res.nextConfig);
                    showAlert(`Lista do Concurso de Redação aplicada! ${res.totalConfigured} vencedor(es) configurado(s) (${res.matchedExisting} já existente(s) no sistema, ${res.createdExtras} novo(s) cadastrado(s) com nome completo sem duplicar). Clique em Salvar Configuração para gravar.`);
                  }}
                  className="login-btn"
                  style={{ padding: '0.48rem 0.85rem', background: 'rgba(245,158,11,0.16)', border: '1px solid rgba(245,158,11,0.45)', color: '#fbbf24', fontWeight: 'bold', fontSize: '0.8rem' }}
                  title="Cadastrar e marcar os 27 vencedores do Concurso de Redação (2ºA ao 6ºB) com nome completo sem duplicar existentes"
                >
                  Sincronizar Lista Concurso de Redação (27)
                </button>
              )}
              </div>
            </div>

            {/* Guias de filtro por medalha dentro da série selecionada */}
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
              {[
                { id: 'all' as const, label: `Todos (${medalCounts.all})`, color: '#EFBD39', bg: 'rgba(239,189,57,0.16)' },
                { id: 'diamante' as const, label: `Diamante (${medalCounts.diamante})`, color: '#38bdf8', bg: 'rgba(56,189,248,0.16)' },
                { id: 'ouro' as const, label: `Ouro (${medalCounts.ouro})`, color: '#fbbf24', bg: 'rgba(251,191,36,0.16)' },
                { id: 'prata' as const, label: `Prata (${medalCounts.prata})`, color: '#cbd5e1', bg: 'rgba(203,213,225,0.16)' },
                { id: 'bronze' as const, label: `Bronze (${medalCounts.bronze})`, color: '#f97316', bg: 'rgba(249,115,22,0.16)' },
                { id: 'unselected' as const, label: `Não marcados (${medalCounts.unselected})`, color: '#94a3b8', bg: 'rgba(148,163,184,0.14)' },
              ].map(tab => {
                const active = selectedMedalFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedMedalFilter(tab.id)}
                    style={{
                      padding: '0.35rem 0.75rem',
                      borderRadius: '999px',
                      border: active ? `1px solid ${tab.color}` : '1px solid var(--border-glass)',
                      background: active ? tab.bg : 'rgba(255,255,255,0.03)',
                      color: active ? tab.color : 'var(--text-secondary)',
                      fontWeight: active ? 'bold' : 'normal',
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div ref={awardGridRef} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '0.75rem', maxHeight: '540px', overflowY: 'auto', paddingRight: '0.25rem' }}>
              <datalist id="gala-adventure-subjects">
                <option value="Português" />
                <option value="Matemática" />
                <option value="Ensino Religioso" />
                <option value="Ciências" />
                <option value="História" />
                <option value="Geografia" />
                <option value="Inglês" />
              </datalist>
              {medalDisplayedStudents.map(st => {
                const entry = activeMap[st.uid];
                const isSelected = !!entry;
                const clsName = sortedClasses.find(c => c.id === st.classId || c.name === st.classId)?.name || st.classId || 'Sem turma';
                const photo = resolveStudentPhoto(st, config);

                return (
                  <div
                    key={st.uid}
                    style={{
                      padding: '0.8rem',
                      borderRadius: '10px',
                      border: isSelected ? '1px solid #22c55e' : '1px solid var(--border-glass)',
                      background: isSelected ? 'rgba(34, 197, 94, 0.08)' : 'rgba(255,255,255,0.02)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.6rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                      <img
                        src={photo}
                        alt={st.name}
                        onError={e => { e.currentTarget.src = createInitialsAvatarSvg(st.name || 'Aluno'); }}
                        style={{ width: '44px', height: '44px', borderRadius: '50%', objectFit: 'cover', objectPosition: '50% 15%', border: isSelected ? '2px solid #22c55e' : '1px solid var(--border-glass)' }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 'bold', fontSize: '0.92rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {st.name}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          <Users size={11} style={{ verticalAlign: 'middle' }} /> {clsName}
                        </div>
                      </div>
                      <label
                        title="Alterar ou enviar Foto Gala"
                        style={{ padding: '0.35rem 0.55rem', borderRadius: '8px', border: '1px solid var(--border-glass)', cursor: 'pointer', fontSize: '0.74rem', color: '#38bdf8', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', background: 'rgba(56,189,248,0.1)' }}
                      >
                        <ImageIcon size={12} /> Foto Gala
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onClick={e => { (e.currentTarget as HTMLInputElement).value = ''; }}
                          onChange={e => handleCustomPhotoUpload(st.uid, e.target.files?.[0])}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => toggleAwardEntry(awardKey, st)}
                        style={{
                          padding: '0.4rem 0.75rem',
                          borderRadius: '8px',
                          border: 'none',
                          cursor: 'pointer',
                          fontSize: '0.78rem',
                          fontWeight: 'bold',
                          background: isSelected ? '#22c55e' : 'rgba(255,255,255,0.08)',
                          color: isSelected ? '#000' : 'var(--text-secondary)',
                        }}
                      >
                        {isSelected ? 'Selecionado ✓' : 'Marcar'}
                      </button>
                    </div>

                    {isSelected && (
                      <div style={{ display: 'grid', gridTemplateColumns: subSection === 'adventure' ? '1fr 140px' : '1fr 90px', gap: '0.5rem', paddingTop: '0.4rem', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                        <select
                          value={DEFAULT_MEDAL_OPTIONS.includes(entry.medalLabel) ? entry.medalLabel : '__custom__'}
                          onChange={e => {
                            if (e.target.value !== '__custom__') {
                              updateAwardEntry(awardKey, st.uid, { medalLabel: e.target.value });
                            }
                          }}
                          style={{ padding: '0.4rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.35)', color: 'white', fontSize: '0.8rem' }}
                        >
                          {DEFAULT_MEDAL_OPTIONS.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>

                        {subSection === 'adventure' ? (
                          <input
                            type="text"
                            list="gala-adventure-subjects"
                            value={entry.subject || ''}
                            onChange={e => updateAwardEntry(awardKey, st.uid, { subject: e.target.value })}
                            placeholder="Disciplina"
                            title="Disciplina (ex: Português, Matemática, Ensino Religioso)"
                            style={{ padding: '0.4rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.35)', color: 'white', fontSize: '0.78rem' }}
                          />
                        ) : (
                          <input
                            type="text"
                            value={entry.boletimAverage || ''}
                            onChange={e => updateAwardEntry(awardKey, st.uid, { boletimAverage: e.target.value })}
                            placeholder={subSection === 'redacao' ? 'Nota (opc.)' : 'Média (opc.)'}
                            style={{ padding: '0.4rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-glass)', background: 'rgba(0,0,0,0.35)', color: 'white', fontSize: '0.8rem', textAlign: 'center' }}
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
