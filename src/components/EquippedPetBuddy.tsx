import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAnimalModels } from '../lib/model3d';
import { getSafeUrl } from '../lib/utils';
import MonsterThumb from './MonsterThumb';
import { resolvePetVisualAppearance } from '../lib/petGenetics';

interface EquippedPetBuddyProps {
  studentId?: string | null;
  tenantId?: string | null;
  contextLabel?: string;
}

/**
 * Companheiro flutuante discreto para exibir o pet equipado nos modos Arcade, Cubo, Xadrez, Banco Imobiliário, PVP e LiveQuest.
 */
export default function EquippedPetBuddy({ studentId, tenantId, contextLabel }: EquippedPetBuddyProps) {
  const [pet, setPet] = useState<{ name: string; level: number; model?: any; appearance?: any } | null>(null);
  const [hop, setHop] = useState(false);

  useEffect(() => {
    if (!studentId) { setPet(null); return; }
    let active = true;
    const load = async () => {
      try {
        const [{ data: row }, models] = await Promise.all([
          supabase.from('pets').select('id, name, species_name, level, animal_model_id, stats').eq('student_id', studentId).eq('equipped', true).maybeSingle(),
          fetchAnimalModels(tenantId).catch(() => []),
        ]);
        if (!active) return;
        if (!row) { setPet(null); return; }
        const mm = models.find((m: any) => row.animal_model_id && String(m.id) === String(row.animal_model_id))
          || models.find((m: any) => row.species_name && m.name?.toLowerCase() === String(row.species_name).toLowerCase())
          || null;
        setPet({ name: row.name || row.species_name || 'Pet', level: row.level || 1, model: mm, appearance: resolvePetVisualAppearance(row) });
      } catch {
        if (active) setPet(null);
      }
    };
    load();
    window.addEventListener('pets-changed', load);
    return () => { active = false; window.removeEventListener('pets-changed', load); };
  }, [studentId, tenantId]);

  useEffect(() => {
    if (!pet) return;
    const id = setInterval(() => {
      setHop(true);
      setTimeout(() => setHop(false), 600);
    }, 7000);
    return () => clearInterval(id);
  }, [pet]);

  if (!pet) return null;

  const cfg = pet.model?.config as any;
  const fwd = cfg?.modelForward || 'z';
  const rotY = cfg?.customRotY != null ? Number(cfg.customRotY) + 180 : (fwd === '-z' ? 0 : fwd === 'x' ? 90 : fwd === '-x' ? -90 : 180);

  return (
    <div
      title={`${pet.name} (Nv.${pet.level})${contextLabel ? ` — ${contextLabel}` : ''} • Acompanhando e coletando recompensas`}
      style={{
        position: 'fixed',
        left: 14,
        bottom: 14,
        zIndex: 850,
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '6px 10px 6px 6px',
        borderRadius: 999,
        background: 'rgba(15, 23, 42, 0.86)',
        border: '1px solid rgba(251, 191, 36, 0.45)',
        boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
        backdropFilter: 'blur(6px)',
        pointerEvents: 'none',
        transform: hop ? 'translateY(-6px)' : 'translateY(0)',
        transition: 'transform 0.25s ease',
      }}
    >
      <div style={{ width: 38, height: 38, borderRadius: '50%', background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {pet.model?.url && /\.(glb|gltf)/i.test(pet.model.url) ? (
          <MonsterThumb
            thumbKey={`buddy_v2_${pet.model.id}_${pet.model.url}_${JSON.stringify(pet.appearance || null)}`}
            modelUrl={getSafeUrl(pet.model.url) || pet.model.url}
            rotY={rotY}
            zoom={Number(cfg?.customZoom ?? 1)}
            size={36}
            petAppearance={pet.appearance}
            fallbackIcon={<span style={{ fontSize: '1.2rem' }}>🐾</span>}
          />
        ) : (
          <span style={{ fontSize: '1.2rem' }}>🐾</span>
        )}
      </div>
      <div style={{ lineHeight: 1.15 }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#fde68a' }}>{pet.name} 🐾</div>
        <div style={{ fontSize: '0.62rem', color: '#94a3b8' }}>Nv.{pet.level} • Coletor ativo</div>
      </div>
    </div>
  );
}
