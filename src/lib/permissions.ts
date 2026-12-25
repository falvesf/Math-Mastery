import { useEffect, useState, useCallback } from 'react';
import { supabase } from './supabase';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';

export interface PermAction {
  view: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
}

export interface RoleDef {
  id: string;
  name: string;
  description?: string;
  tenant_id?: string | null;
  is_system?: boolean;
  permissions?: Record<string, PermAction>;
}

export interface AreaDef {
  key: string;
  label: string;
}

export const AREAS: AreaDef[] = [
  { key: 'quests', label: 'Central de Missões' },
  { key: 'profile', label: 'Personagem' },
  { key: 'ranking', label: 'Rankings' },
  { key: 'store', label: 'Mercado' },
  { key: 'inventory', label: 'Mochila' },
  { key: 'forge', label: 'A Forja' },
  { key: 'users', label: 'Alunos' },
  { key: 'quests_admin', label: 'Missões (Painel)' },
  { key: 'items', label: 'Itens da Loja' },
  { key: 'economy', label: 'Economia' },
  { key: 'classes', label: 'Turmas' },
  { key: 'approvals', label: 'Solicitações' },
  { key: 'config', label: 'Tipos de Avaliação' },
  { key: 'ranks', label: 'Patentes' },
  { key: 'gala', label: 'Premiação / Gala' },
  { key: 'rollover', label: 'Virada de Ano' },
  { key: 'speeches', label: 'Central de Falas' },
  { key: 'roles', label: 'Hierarquias' },
  { key: 'entities', label: 'Entidades 3D' },
  { key: 'models', label: 'Moldes 3D' },
  { key: 'skins', label: 'Skins' },
  { key: 'debug3d', label: 'Debug 3D' },
  { key: 'pre_authorized', label: 'Pré-autorizados' },
  { key: 'tenants', label: 'Escolas' },
  { key: 'companion', label: 'Companheiro' },
  { key: 'themes', label: 'Temas' },
  { key: 'arena_debug', label: 'Arena Debug' },
  { key: 'banks', label: 'Bancos' },
  { key: 'gradebook', label: 'Planilha de Notas' },
  { key: 'scenarios', label: 'Cenários (Mapas)' },
];

const FULL = (): PermAction => ({ view: true, create: true, update: true, delete: true });
const VIEW_ONLY = (): PermAction => ({ view: true, create: false, update: false, delete: false });
const NONE = (): PermAction => ({ view: false, create: false, update: false, delete: false });

// Permissões padrão das funções de sistema
const STANDARD_ROLE_PERMS: Record<string, Record<string, PermAction>> = {
  admin: {
    quests: FULL(), profile: FULL(), ranking: FULL(), store: FULL(), inventory: FULL(), forge: FULL(),
    users: FULL(), quests_admin: FULL(), items: FULL(), economy: FULL(), classes: FULL(),
    approvals: FULL(), config: FULL(), ranks: FULL(), gala: FULL(), rollover: FULL(), speeches: FULL(), roles: FULL(),
    entities: FULL(), models: FULL(), skins: FULL(), debug3d: FULL(), pre_authorized: FULL(), tenants: FULL(), companion: FULL(),
    themes: FULL(), arena_debug: FULL(), banks: FULL(), gradebook: FULL(), scenarios: FULL(),
  },
  coordinator: {
    quests: FULL(), profile: FULL(), ranking: FULL(), store: FULL(), inventory: FULL(), forge: FULL(),
    users: FULL(), quests_admin: FULL(), items: FULL(), economy: FULL(), classes: FULL(),
    approvals: FULL(), config: FULL(), ranks: FULL(), gala: FULL(), rollover: NONE(), speeches: FULL(), roles: NONE(),
    entities: FULL(), models: FULL(), skins: FULL(), debug3d: FULL(), pre_authorized: FULL(), tenants: NONE(), companion: NONE(),
    themes: FULL(), arena_debug: VIEW_ONLY(), banks: FULL(), gradebook: FULL(), scenarios: FULL(),
  },
  teacher: {
    quests: FULL(), profile: FULL(), ranking: FULL(), store: FULL(), inventory: FULL(), forge: FULL(),
    users: VIEW_ONLY(), quests_admin: FULL(), items: FULL(), economy: NONE(), classes: VIEW_ONLY(),
    approvals: VIEW_ONLY(), config: NONE(), ranks: VIEW_ONLY(), gala: VIEW_ONLY(), rollover: NONE(), speeches: VIEW_ONLY(), roles: NONE(),
    entities: VIEW_ONLY(), models: VIEW_ONLY(), skins: VIEW_ONLY(), debug3d: NONE(), pre_authorized: VIEW_ONLY(), tenants: NONE(), companion: NONE(),
    themes: FULL(), arena_debug: NONE(), banks: NONE(), gradebook: FULL(), scenarios: VIEW_ONLY(),
  },
  student: {
    quests: VIEW_ONLY(), profile: FULL(), ranking: VIEW_ONLY(), store: VIEW_ONLY(), inventory: VIEW_ONLY(), forge: VIEW_ONLY(),
    users: NONE(), quests_admin: NONE(), items: NONE(), economy: NONE(), classes: NONE(),
    approvals: NONE(), config: NONE(), ranks: NONE(), gala: NONE(), rollover: NONE(), speeches: NONE(), roles: NONE(),
    entities: NONE(), models: NONE(), skins: NONE(), debug3d: NONE(), pre_authorized: NONE(), tenants: NONE(), companion: NONE(),
    themes: VIEW_ONLY(), arena_debug: NONE(), banks: NONE(), gradebook: NONE(), scenarios: NONE(),
  },
};

const STANDARD_ROLE_NAMES: Record<string, string> = {
  admin: 'Administrador',
  coordinator: 'Coordenador',
  teacher: 'Professor',
  student: 'Aluno',
};

export const STANDARD_ROLE_NAMES_SET = new Set(['Administrador', 'Coordenador', 'Professor', 'Aluno']);

/** Áreas pertencentes ao Painel do Aluno (não administrativas). */
export const STUDENT_PANEL_AREAS_SET = new Set(['quests', 'profile', 'ranking', 'store', 'inventory', 'forge', 'themes']);

/** Áreas administrativas pertencentes ao Painel Master. */
export const ADMIN_PANEL_AREAS: string[] = AREAS.map(a => a.key).filter(k => !STUDENT_PANEL_AREAS_SET.has(k));

/** Nível hierárquico de uma função (Superadmin = 100). */
export function getRoleHierarchyLevel(role: Pick<RoleDef, 'name' | 'is_system'>): number {
  const n = (role.name || '').trim();
  if (role.is_system) {
    if (n === 'Administrador') return 80;
    if (n === 'Coordenador') return 60;
    if (n === 'Professor') return 40;
    if (n === 'Aluno') return 10;
    return 30;
  }
  // Funções customizadas são menores que as funções padrão de equipe por padrão
  return 20;
}

/** Nível hierárquico do usuário atual. */
export function getActorHierarchyLevel(
  baseRole?: string | null,
  isSuperAdmin?: boolean,
  assignedRoles: RoleDef[] = []
): number {
  if (isSuperAdmin || baseRole === 'superadmin') return 100;
  let baseLevel = 10;
  if (baseRole === 'admin') baseLevel = 80;
  else if (baseRole === 'coordinator') baseLevel = 60;
  else if (baseRole === 'teacher') baseLevel = 40;

  // Se o usuário recebeu uma função padrão maior, considera o maior nível; funções customizadas ficam em 20
  for (const r of assignedRoles) {
    const lvl = getRoleHierarchyLevel(r);
    if (lvl > baseLevel) baseLevel = lvl;
  }
  return baseLevel;
}

/** Nível mínimo necessário para poder delegar/atribuir permissões de uma área. */
export function getMinLevelToGrantArea(areaKey: string): number {
  if (areaKey === 'tenants') return 100; // Apenas Superadmin
  if (areaKey === 'roles' || areaKey === 'rollover') return 80; // Admin ou Superadmin
  if (['economy', 'ranks', 'gala', 'users', 'approvals', 'pre_authorized', 'config'].includes(areaKey)) return 60; // Coordenador+
  return 20;
}

export function canManageTargetRole(actorLevel: number, targetRole: RoleDef, isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true;
  // Só pode editar/excluir funções de nível estritamente menor que o seu
  return getRoleHierarchyLevel(targetRole) < actorLevel;
}

export function canAssignTargetRole(actorLevel: number, targetRole: RoleDef, isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true;
  return getRoleHierarchyLevel(targetRole) < actorLevel;
}

/** Rótulo do painel pela função base (quando não há função de hierarquia). */
export function baseRolePanelLabel(role?: string): string {
  switch (role) {
    case 'admin':
    case 'superadmin':
      return 'Master';
    case 'teacher':
      return 'Professor';
    case 'coordinator':
      return 'Coordenador';
    default:
      return 'Professor';
  }
}

/**
 * Nome da função que dá título ao painel: usa a função de hierarquia
 * delegada ao usuário (ex: Designer, Coordenador) se houver; senão, a base.
 */
export async function getPanelRoleName(uid: string, tenantId?: string | null, baseRole?: string): Promise<string> {
  try {
    const assigned = await fetchUserRoles(uid, tenantId);
    if (assigned.length > 0) {
      const roles = await fetchRoles(tenantId);
      const found = roles.find(r => assigned.includes(r.id) && !STANDARD_ROLE_NAMES_SET.has(r.name));
      if (found) return found.name;
    }
  } catch (e) {
    console.error('Erro ao carregar função do painel:', e);
  }
  return baseRolePanelLabel(baseRole);
}

/** Texto do botão/título do painel (ex: "Painel Master", "Painel do Designer"). */
export function panelLabel(roleName: string): string {
  return roleName === 'Master' ? 'Painel Master' : `Painel do ${roleName}`;
}

/**
 * Nome da FUNÇÃO DE HIERARQUIA (customizada) do usuário, ou '' se não tiver.
 * Diferente de getPanelRoleName: NÃO cai para a função base — só retorna a
 * função hierárquica delegada (ex: Designer, Vice-Coordenador).
 */
export async function getCustomRoleName(uid: string, tenantId?: string | null): Promise<string> {
  try {
    const assigned = await fetchUserRoles(uid, tenantId);
    if (assigned.length === 0) return '';
    const roles = await fetchRoles(tenantId);
    const found = roles.find(r => assigned.includes(r.id) && !STANDARD_ROLE_NAMES_SET.has(r.name));
    return found ? found.name : '';
  } catch (e) {
    console.error('Erro ao carregar função hierárquica:', e);
    return '';
  }
}

/**
 * Garante que as funções padrão existam para a escola (com permissões iniciais editáveis).
 */
export async function ensureStandardRoles(tenantId?: string | null): Promise<void> {
  try {
    for (const key of Object.keys(STANDARD_ROLE_PERMS)) {
      let q = supabase.from('roles').select('id').eq('name', STANDARD_ROLE_NAMES[key]).eq('is_system', true);
      q = tenantId ? q.eq('tenant_id', tenantId) : q.is('tenant_id', null);
      const { data } = await q.limit(1);

      let roleId = data && data.length > 0 ? data[0].id : null;
      if (!roleId) {
        roleId = `role_${key}_${tenantId ? tenantId.replace(/-/g, '').substring(0, 8) : 'global'}`;
        const { error: roleErr } = await supabase.from('roles').upsert({
          id: roleId,
          name: STANDARD_ROLE_NAMES[key],
          description: `Função padrão: ${STANDARD_ROLE_NAMES[key]}`,
          tenant_id: tenantId || null,
          is_system: true
        });
        if (roleErr) { console.error('Erro ao criar role padrão:', roleErr); continue; }
      }

      // Garante que todas as áreas padrão (inclusive novas como 'gradebook') existam em role_permissions
      const perms = STANDARD_ROLE_PERMS[key];
      const { data: existingPerms } = await supabase
        .from('role_permissions')
        .select('area')
        .eq('role_id', roleId);

      const existingAreas = new Set((existingPerms || []).map((p: any) => p.area));
      const missingAreas = Object.keys(perms).filter(a => !existingAreas.has(a));

      if (missingAreas.length > 0) {
        const rows = missingAreas.map(area => ({
          id: `${roleId}_${area}`,
          role_id: roleId,
          area,
          can_view: perms[area].view,
          can_create: perms[area].create,
          can_update: perms[area].update,
          can_delete: perms[area].delete
        }));
        const { error: permErr } = await supabase.from('role_permissions').upsert(rows);
        if (permErr) console.error('Erro ao criar permissões faltantes:', permErr);
      }
    }
  } catch (e) {
    console.error('Erro em ensureStandardRoles:', e);
  }
}

export async function fetchRoles(tenantId?: string | null): Promise<RoleDef[]> {
  try {
    let q = supabase.from('roles').select('*');
    if (tenantId) {
      // Na escola, mostra apenas as funções da própria escola (sem as globais)
      q = q.eq('tenant_id', tenantId);
    } else {
      q = q.is('tenant_id', null);
    }
    const { data } = await q.order('name');
    if (!data) return [];
    const roles: RoleDef[] = [];
    for (const r of data as any[]) {
      const { data: permsData } = await supabase.from('role_permissions').select('*').eq('role_id', r.id);
      const permissions: Record<string, PermAction> = {};
      (permsData || []).forEach((p: any) => {
        permissions[p.area] = { view: p.can_view, create: p.can_create, update: p.can_update, delete: p.can_delete };
      });
      roles.push({
        id: r.id,
        name: r.name,
        description: r.description,
        tenant_id: r.tenant_id,
        is_system: r.is_system,
        permissions
      });
    }
    return roles;
  } catch (e) {
    console.error('Erro ao buscar roles:', e);
    return [];
  }
}

// @ts-ignore
export async function saveRole(role: RoleDef, isSuperAdmin: boolean): Promise<boolean> {
  try {
    const { error: roleErr } = await supabase.from('roles').upsert({
      id: role.id,
      name: role.name,
      description: role.description || '',
      tenant_id: role.tenant_id || null,
      is_system: role.is_system || false
    });
    if (roleErr) { console.error('Erro ao salvar role:', roleErr); return false; }

    const perms = role.permissions || {};
    const rows = AREAS
      .filter(a => perms[a.key])
      .map(a => ({
        id: `${role.id}_${a.key}`,
        role_id: role.id,
        area: a.key,
        can_view: perms[a.key].view,
        can_create: perms[a.key].create,
        can_update: perms[a.key].update,
        can_delete: perms[a.key].delete
      }));
    const { error: delErr } = await supabase.from('role_permissions').delete().eq('role_id', role.id);
    if (delErr) { console.error('Erro ao limpar permissões:', delErr); }
    if (rows.length > 0) {
      const { error: permErr } = await supabase.from('role_permissions').insert(rows);
      if (permErr) { console.error('Erro ao salvar permissões:', permErr); return false; }
    }
    return true;
  } catch (e) {
    console.error('Erro em saveRole:', e);
    return false;
  }
}

export async function deleteRole(roleId: string): Promise<boolean> {
  try {
    const { error } = await supabase.from('roles').delete().eq('id', roleId);
    return !error;
  } catch (e) {
    console.error('Erro ao excluir role:', e);
    return false;
  }
}

export async function fetchUserRoles(userId: string, tenantId?: string | null): Promise<string[]> {
  try {
    let q = supabase.from('user_roles').select('role_id');
    if (tenantId) {
      q = q.or(`tenant_id.eq.${tenantId},tenant_id.is.null`);
    }
    const { data } = await q.eq('user_id', userId);
    return (data || []).map((r: any) => r.role_id);
  } catch (e) {
    console.error('Erro ao buscar roles do usuário:', e);
    return [];
  }
}

export async function assignRoleToUser(userId: string, roleId: string, tenantId?: string | null): Promise<boolean> {
  try {
    const { error } = await supabase.from('user_roles').upsert({
      id: `ur_${userId}_${roleId}_${tenantId || 'global'}`.replace(/-/g, ''),
      user_id: userId,
      role_id: roleId,
      tenant_id: tenantId || null
    }, { onConflict: 'user_id,role_id,tenant_id' });
    return !error;
  } catch (e) {
    console.error('Erro ao atribuir role:', e);
    return false;
  }
}

export async function removeRoleFromUser(userId: string, roleId: string, tenantId?: string | null): Promise<boolean> {
  try {
    let q = supabase.from('user_roles').delete().eq('user_id', userId).eq('role_id', roleId);
    q = tenantId ? q.eq('tenant_id', tenantId) : q.is('tenant_id', null);
    const { error } = await q;
    return !error;
  } catch (e) {
    console.error('Erro ao remover role:', e);
    return false;
  }
}

/**
 * Hook: permissões efetivas do usuário atual para a escola atual.
 */
export function usePermissions() {
  const { userData } = useAuth();
  const { tenantId, isSuperAdmin } = useTenant();
  const [perms, setPerms] = useState<Record<string, PermAction>>({});
  const [loading, setLoading] = useState(true);
  const [userRoleIds, setUserRoleIds] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!userData?.uid) { setPerms({}); setLoading(false); return; }
      if (isSuperAdmin) {
        // Superadmin tem acesso total
        const full: Record<string, PermAction> = {};
        AREAS.forEach(a => { full[a.key] = FULL(); });
        setPerms(full);
        setLoading(false);
        return;
      }
      try {
        // Garantir que as funções padrão existam para a escola
        await ensureStandardRoles(tenantId);

        const roleIds = await fetchUserRoles(userData.uid, tenantId);
        if (!active) return;
        setUserRoleIds(roleIds);

        // Fallback: se não há funções customizadas, usa a função base do usuário (compatibilidade)
        if (roleIds.length === 0) {
          const std = STANDARD_ROLE_PERMS[userData.role || ''];
          if (std) {
            const fallback: Record<string, PermAction> = {};
            AREAS.forEach(a => { fallback[a.key] = std[a.key] || NONE(); });
            setPerms(fallback);
          } else {
            setPerms({});
          }
          setLoading(false);
          return;
        }

        const merged: Record<string, PermAction> = {};
        AREAS.forEach(a => { merged[a.key] = NONE(); });
        for (const roleId of roleIds) {
          const { data } = await supabase.from('role_permissions').select('*').eq('role_id', roleId);
          (data || []).forEach((p: any) => {
            if (!merged[p.area]) merged[p.area] = NONE();
            merged[p.area].view = merged[p.area].view || p.can_view;
            merged[p.area].create = merged[p.area].create || p.can_create;
            merged[p.area].update = merged[p.area].update || p.can_update;
            merged[p.area].delete = merged[p.area].delete || p.can_delete;
          });
        }
        if (active) setPerms(merged);
      } catch (e) {
        console.error('Erro ao carregar permissões:', e);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [userData?.uid, tenantId, isSuperAdmin]);

  const can = useCallback((area: string, action: 'view' | 'create' | 'update' | 'delete' = 'view'): boolean => {
    if (isSuperAdmin) return true;
    return !!perms[area]?.[action];
  }, [perms, isSuperAdmin]);

  return { can, perms, loading, roleIds: userRoleIds };
}