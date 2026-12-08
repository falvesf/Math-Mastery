import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import {
  DEFAULT_GALA_CATEGORY_TEXTS,
  formatXpPtBr,
  loadGalaLocalAudio,
  type GalaAudioStorageKey,
  type GalaCategoryTextKey,
  type GalaConfig,
  type GalaMusicKey,
  type GalaSlide,
} from './gala';
import { formatFirstAndLastName } from './nameValidation';

async function toRasterDataUrl(src?: string): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith('data:image/jpeg') || src.startsWith('data:image/png') || src.startsWith('data:image/webp')) {
    return src;
  }
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(480, img.naturalWidth || 256);
        canvas.height = Math.min(480, img.naturalHeight || 256);
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function getMedalHex(label?: string): { bg: string; border: string; text: string } {
  const l = (label || '').toLowerCase();
  if (l.includes('diamante')) return { bg: '0EA5E9', border: '7DD3FC', text: 'FFFFFF' };
  if (l.includes('prata')) return { bg: '64748B', border: 'E2E8F0', text: 'FFFFFF' };
  if (l.includes('bronze')) return { bg: 'C2410C', border: 'FDBA74', text: 'FFFFFF' };
  return { bg: 'B45309', border: 'FDE047', text: 'FEF9C3' };
}

async function fetchAsBlob(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

interface BlockRangeInfo {
  key: GalaMusicKey;
  label: string;
  fileName: string;
  startSlide: number; // 1-based
  endSlide: number;   // 1-based
}

export async function exportGalaToPptx(
  config: GalaConfig,
  slides: GalaSlide[],
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
  pptx.title = `Premiação de Gala - ${config.schoolName || 'Math Mastery'}`;

  const logoRaster = await toRasterDataUrl('/Logo - Educação Adventista.png');
  const photoCache = new Map<string, string | null>();
  const getPhoto = async (src?: string) => {
    if (!src) return null;
    if (photoCache.has(src)) return photoCache.get(src) || null;
    const res = await toRasterDataUrl(src);
    photoCache.set(src, res);
    return res;
  };

  // Mapeia faixas exatas de slides por trilha sonora e slides com vídeo de luzes
  const trackMeta: Record<GalaMusicKey, { label: string; fileName: string; storageKey: GalaAudioStorageKey; configUrl?: string; defaultUrl: string }> = {
    lendarios: { label: 'Os Lendários', fileName: '01_Os_Lendarios.mp3', storageKey: 'moment1', configUrl: config.musicMoment1Url, defaultUrl: '/gala/moment1.mp3' },
    melhores: { label: config.melhoresTitle || 'Melhores do Ano', fileName: '02_Melhores_do_Ano.mp3', storageKey: 'moment2', configUrl: config.musicMoment2Url, defaultUrl: '/gala/moment2.mp3' },
    redacao: { label: config.redacaoTitle || 'Concurso de Redação', fileName: '03_Concurso_Redacao.mp3', storageKey: 'redacao', configUrl: config.musicRedacaoUrl, defaultUrl: '/gala/moment2.mp3' },
    adventure: { label: config.adventureTitle || 'Adventure School', fileName: '04_Adventure_School.mp3', storageKey: 'adventure', configUrl: config.musicAdventureUrl, defaultUrl: '/gala/moment2.mp3' },
    superacao: { label: config.superacaoTitle || 'Superação', fileName: '05_Superacao.mp3', storageKey: 'superacao', configUrl: config.musicSuperacaoUrl, defaultUrl: '/gala/moment2.mp3' },
    especial: { label: 'Medalha Especial (Sempre no Topo)', fileName: '06_Medalha_Especial.mp3', storageKey: 'especial', configUrl: config.musicEspecialUrl, defaultUrl: '/gala/moment1.mp3' },
  };

  const blockRanges: BlockRangeInfo[] = [];
  const darkVideoSlideNumbers: number[] = [];

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    const num = i + 1;
    const isDarkVideo =
      s.type === 'intro_school' ||
      s.type === 'intro_lendarios' ||
      s.type === 'intro_melhores' ||
      s.type === 'intro_redacao' ||
      s.type === 'intro_adventure' ||
      s.type === 'intro_superacao' ||
      s.type === 'top_ranking_title' ||
      s.type === 'special_medal_title' ||
      s.type === 'closing_title' ||
      s.type === 'closing_thanks';
    if (isDarkVideo) darkVideoSlideNumbers.push(num);

    const key: GalaMusicKey = s.musicKey || (s.moment === 2 ? 'melhores' : 'lendarios');
    const last = blockRanges[blockRanges.length - 1];
    if (last && last.key === key) {
      last.endSlide = num;
    } else {
      blockRanges.push({
        key,
        label: trackMeta[key].label,
        fileName: trackMeta[key].fileName,
        startSlide: num,
        endSlide: num,
      });
    }
  }

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    const slideNum = i + 1;
    if (onProgress && (i % 5 === 0 || i === slides.length - 1)) {
      onProgress(i + 1, slides.length);
    }

    const slide = pptx.addSlide();
    const classHex = (s.classColor || '#00449E').replace('#', '');

    // Notas do apresentador com instruções exatas de vídeo e áudio
    const matchingBlock = blockRanges.find(b => b.startSlide === slideNum);
    const notesLines: string[] = [];
    if (s.type === 'intro_school') {
      notesLines.push(
        '=== INSTRUÇÕES DE VÍDEO DE FUNDO (POWERPOINT) ===',
        'Arquivo: midias/video/intro-lights.mp4',
        `Slides com este vídeo: ${darkVideoSlideNumbers.join(', ')}`,
        'Como aplicar: Inserir > Vídeo > Vídeo em Meu PC > Enviar para Trás (Camada Inferior) > Reprodução: Iniciar Automaticamente + Repetir até Parar.',
        ''
      );
    }
    if (matchingBlock && slideNum > 1) {
      const span = matchingBlock.endSlide - matchingBlock.startSlide + 1;
      notesLines.push(
        `=== TRILHA SONORA DESTE BLOCO (${matchingBlock.label.toUpperCase()}) ===`,
        `Arquivo de áudio: midias/musicas/${matchingBlock.fileName}`,
        `Abrange os slides: ${matchingBlock.startSlide} até ${matchingBlock.endSlide} (${span} slides)`,
        'Como configurar no PowerPoint:',
        `1) Neste slide (${slideNum}): Inserir > Áudio > Áudio em Meu PC > selecione "midias/musicas/${matchingBlock.fileName}".`,
        `2) Na guia Reprodução: Iniciar = "Automaticamente", marque "Executar entre slides", "Repetir até parar" e "Ocultar durante a apresentação".`,
        `3) Em Animações > Painel de Animação > Opções de Efeito do áudio: Parar a reprodução após ${span} slides (para trocar para a música do próximo bloco).`
      );
    }
    if (notesLines.length > 0) {
      slide.addNotes(notesLines.join('\n'));
    }

    if (s.type === 'intro_school') {
      slide.background = { color: '0D0905' };
      if (logoRaster) {
        slide.addImage({ data: logoRaster, x: 6.1, y: 1.45, w: 1.13, h: 1.13 });
      }
      const article = config.schoolArticle !== undefined ? config.schoolArticle : 'O';
      const fullSchool = `${article ? `${article} ` : ''}${config.schoolName || 'Colégio Adventista de Ibiúna'}`;
      slide.addText(fullSchool, {
        x: 0.8, y: 2.9, w: 11.73, h: 1.0,
        align: 'center', fontFace: 'Montserrat', fontSize: 34, bold: true, color: 'FFFFFF',
      });
      slide.addText(s.subtitle || 'Apresenta', {
        x: 1.5, y: 4.05, w: 10.33, h: 0.6,
        align: 'center', fontFace: 'Montserrat', fontSize: 22, color: 'EFBD39',
      });
      continue;
    }

    if (
      s.type === 'intro_lendarios' ||
      s.type === 'intro_melhores' ||
      s.type === 'intro_redacao' ||
      s.type === 'intro_adventure' ||
      s.type === 'intro_superacao' ||
      s.type === 'top_ranking_title' ||
      s.type === 'special_medal_title' ||
      s.type === 'closing_title' ||
      s.type === 'closing_thanks'
    ) {
      slide.background = { color: '0D0905' };
      const title =
        s.type === 'intro_lendarios' ? 'OS LENDÁRIOS'
        : s.type === 'top_ranking_title' ? 'TOP RANKING'
        : s.type === 'special_medal_title' ? 'MEDALHA ESPECIAL'
        : s.type === 'closing_title' ? 'PARABÉNS A TODOS!'
        : s.type === 'closing_thanks' ? 'OBRIGADO PELA PRESENÇA!'
        : (s.sectionTitle || 'PREMIAÇÃO').toUpperCase();
      const sub =
        s.type === 'intro_lendarios' ? `MATH MASTERY ${config.year || ''}`
        : s.type === 'top_ranking_title' ? (config.topRankingSubtitle || 'POR TURMA')
        : s.type === 'special_medal_title' ? 'SEMPRE NO TOPO'
        : s.type === 'closing_thanks' ? `${config.schoolName || ''} • ${config.year || ''}`
        : `${config.schoolName || ''} • ${config.year || ''}`;

      slide.addText(title, {
        x: 0.8, y: 2.5, w: 11.73, h: 1.2,
        align: 'center', fontFace: 'Montserrat', fontSize: 44, bold: true, color: 'F7E99C',
      });
      slide.addText(sub, {
        x: 1.2, y: 3.9, w: 10.93, h: 0.6,
        align: 'center', fontFace: 'Montserrat', fontSize: 20, color: 'D4AF37',
      });
      continue;
    }

    if (
      s.type === 'class_title_lendarios' ||
      s.type === 'class_title_melhores' ||
      s.type === 'class_title_redacao' ||
      s.type === 'class_title_adventure' ||
      s.type === 'class_title_superacao' ||
      s.type === 'class_highlights'
    ) {
      slide.background = { color: '0B101D' };
      slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.55, h: 7.5, fill: { color: classHex } });
      slide.addShape(pptx.ShapeType.rect, { x: 0.55, y: 0, w: 0.1, h: 7.5, fill: { color: 'D4AF37' } });
      if (s.sectionTitle) {
        slide.addText(s.sectionTitle.toUpperCase(), {
          x: 1.0, y: 2.0, w: 11.5, h: 0.6,
          align: 'center', fontFace: 'Montserrat', fontSize: 20, color: 'D4AF37', bold: true,
        });
      }
      slide.addText(s.className || '', {
        x: 1.0, y: 2.85, w: 11.5, h: 1.4,
        align: 'center', fontFace: 'Montserrat', fontSize: 52, bold: true, color: 'F7E99C',
      });
      continue;
    }

    if (s.type === 'student_lendario' && s.student) {
      slide.background = { color: 'F8FAFC' };
      slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 2.65, h: 7.5, fill: { color: classHex } });
      slide.addShape(pptx.ShapeType.rect, { x: 2.65, y: 0, w: 0.14, h: 7.5, fill: { color: 'D4AF37' } });
      slide.addText(s.className || s.student.className || '', {
        x: 0.15, y: 5.9, w: 2.35, h: 0.8,
        align: 'center', fontFace: 'Georgia', fontSize: 26, italic: true, bold: true, color: 'F7E99C',
      });

      const photo = await getPhoto(s.student.photoUrl);
      if (photo) {
        slide.addImage({ data: photo, x: 10.65, y: 0.45, w: 2.1, h: 2.6 });
      }

      slide.addText('PARABÉNS!', {
        x: 3.1, y: 1.05, w: 7.3, h: 0.85,
        align: 'center', fontFace: 'Georgia', fontSize: 40, color: '1E293B',
      });
      slide.addText(s.student.name, {
        x: 3.1, y: 2.05, w: 7.3, h: 1.15,
        align: 'center', fontFace: 'Georgia', fontSize: 32, italic: true, bold: true, color: '0F172A',
      });
      const legSub = config.categoryTexts?.lendarios?.subtitle?.trim() || DEFAULT_GALA_CATEGORY_TEXTS.lendarios.subtitle;
      const legBody = config.categoryTexts?.lendarios?.body?.trim() || DEFAULT_GALA_CATEGORY_TEXTS.lendarios.body;
      slide.addText(legSub, {
        x: 3.1, y: 3.35, w: 7.3, h: 0.5,
        align: 'center', fontFace: 'Montserrat', fontSize: 18, bold: true, color: 'A97B34',
      });
      slide.addText(legBody, {
        x: 3.2, y: 3.95, w: 7.1, h: 0.9,
        align: 'center', fontFace: 'Montserrat', fontSize: 14, color: '64748B',
      });
      slide.addText(`${formatXpPtBr(s.student.xp)} XP`, {
        x: 3.1, y: 5.05, w: 7.3, h: 0.9,
        align: 'center', fontFace: 'Montserrat', fontSize: 34, bold: true, color: '1E293B',
      });
      continue;
    }

    if (
      (s.type === 'student_melhor' ||
        s.type === 'student_redacao' ||
        s.type === 'student_adventure' ||
        s.type === 'student_superacao') &&
      s.student
    ) {
      slide.background = { color: '0B101D' };
      slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 2.65, h: 7.5, fill: { color: classHex } });
      slide.addShape(pptx.ShapeType.rect, { x: 2.65, y: 0, w: 0.14, h: 7.5, fill: { color: 'D4AF37' } });
      slide.addText(s.className || s.student.className || '', {
        x: 0.15, y: 5.9, w: 2.35, h: 0.8,
        align: 'center', fontFace: 'Georgia', fontSize: 24, italic: true, bold: true, color: 'F7E99C',
      });

      const photo = await getPhoto(s.student.photoUrl);
      if (photo) {
        slide.addImage({ data: photo, x: 10.65, y: 0.45, w: 2.1, h: 2.6 });
      }

      slide.addText((s.sectionTitle || 'MELHORES DO ANO').toUpperCase(), {
        x: 3.1, y: 0.55, w: 7.3, h: 0.45,
        align: 'center', fontFace: 'Montserrat', fontSize: 14, bold: true, color: 'D4AF37',
      });
      slide.addText('PARABÉNS!', {
        x: 3.1, y: 1.05, w: 7.3, h: 0.8,
        align: 'center', fontFace: 'Georgia', fontSize: 36, color: 'F7E99C',
      });
      slide.addText(s.student.name, {
        x: 3.1, y: 1.95, w: 7.3, h: 1.15,
        align: 'center', fontFace: 'Georgia', fontSize: 30, italic: true, bold: true, color: 'FFFFFF',
      });

      const catKey: GalaCategoryTextKey =
        s.type === 'student_redacao' ? 'redacao'
        : s.type === 'student_adventure' ? 'adventure'
        : s.type === 'student_superacao' ? 'superacao'
        : 'melhores';
      const subText = config.categoryTexts?.[catKey]?.subtitle?.trim() || DEFAULT_GALA_CATEGORY_TEXTS[catKey].subtitle;
      const bodyText = config.categoryTexts?.[catKey]?.body?.trim() || DEFAULT_GALA_CATEGORY_TEXTS[catKey].body;

      slide.addText(subText, {
        x: 3.1, y: 3.25, w: 7.3, h: 0.45,
        align: 'center', fontFace: 'Montserrat', fontSize: 17, bold: true, color: 'D4AF37',
      });
      slide.addText(bodyText, {
        x: 3.2, y: 3.78, w: 7.1, h: 0.85,
        align: 'center', fontFace: 'Montserrat', fontSize: 13.5, color: 'CBD5E1',
      });

      const medalPalette = getMedalHex(s.student.medalLabel);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: 4.9, y: 4.85, w: 3.7, h: 0.65,
        fill: { color: medalPalette.bg },
        line: { color: medalPalette.border, width: 1.5 },
        rectRadius: 0.2,
      });
      slide.addText(s.student.medalLabel || 'Medalha de Ouro', {
        x: 4.9, y: 4.88, w: 3.7, h: 0.6,
        align: 'center', fontFace: 'Montserrat', fontSize: 16, bold: true, color: medalPalette.text,
      });

      const extras: string[] = [];
      if (s.hasCertificate) extras.push('+ Certificado Oficial');
      if (s.student.subject) extras.push(`Disciplina: ${s.student.subject}`);
      if (s.student.boletimAverage) extras.push(`${s.type === 'student_redacao' ? 'Nota' : 'Média'}: ${s.student.boletimAverage}`);
      if (extras.length > 0) {
        slide.addText(extras.join('   •   '), {
          x: 3.1, y: 5.75, w: 7.3, h: 0.45,
          align: 'center', fontFace: 'Montserrat', fontSize: 14, bold: true, color: 'FDE68A',
        });
      }
      continue;
    }

    if (s.type === 'top_ranking_summary') {
      slide.background = { color: '0D0905' };
      slide.addText(`TOP RANKING — ${config.topRankingSubtitle || ''}`, {
        x: 0.6, y: 0.35, w: 12.13, h: 0.6,
        align: 'center', fontFace: 'Montserrat', fontSize: 24, bold: true, color: 'F7E99C',
      });
      const items = s.classTops || [];
      items.slice(0, 6).forEach((ct, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const x = 0.65 + col * 4.1;
        const y = 1.15 + row * 2.95;
        slide.addShape(pptx.ShapeType.roundRect, {
          x, y, w: 3.85, h: 2.7,
          fill: { color: '171412' },
          line: { color: 'A97B34', width: 1 },
          rectRadius: 0.1,
        });
        slide.addText(ct.className, {
          x: x + 0.15, y: y + 0.12, w: 3.55, h: 0.4,
          fontFace: 'Montserrat', fontSize: 15, bold: true, color: 'EFBD39',
        });
        const lines = ct.topStudents.map((st, rIdx) => `${rIdx + 1}º ${st.name} (${formatXpPtBr(st.xp)} XP)`).join('\n');
        slide.addText(lines, {
          x: x + 0.15, y: y + 0.62, w: 3.55, h: 1.9,
          fontFace: 'Montserrat', fontSize: 11.5, color: 'E2E8F0', valign: 'top',
        });
      });
      continue;
    }

    if (s.type === 'award_grid_summary') {
      slide.background = { color: '0B101D' };
      const titleText = `${(s.sectionTitle || 'PREMIAÇÃO').toUpperCase()}${s.gridTotalPages && s.gridTotalPages > 1 ? ` (${s.gridPageIndex}/${s.gridTotalPages})` : ''}`;
      slide.addText(titleText, {
        x: 0.5, y: 0.25, w: 12.33, h: 0.55,
        align: 'center', fontFace: 'Montserrat', fontSize: 22, bold: true, color: 'F7E99C',
      });
      const list = s.gridStudents || [];
      const cols = list.length <= 12 ? 4 : list.length <= 18 ? 6 : 7;
      const cellW = 12.3 / cols;
      const rows = Math.ceil(list.length / cols);
      const cellH = Math.min(2.2, 6.2 / Math.max(1, rows));
      for (let gIdx = 0; gIdx < list.length; gIdx++) {
        const st = list[gIdx];
        const col = gIdx % cols;
        const row = Math.floor(gIdx / cols);
        const x = 0.5 + col * cellW;
        const y = 0.9 + row * cellH;
        const photo = await getPhoto(st.photoUrl);
        if (photo) {
          const imgSize = Math.min(0.85, cellH * 0.48);
          slide.addImage({ data: photo, x: x + (cellW - imgSize) / 2, y: y + 0.05, w: imgSize, h: imgSize });
        }
        const shortName = formatFirstAndLastName(st.name);
        const subLine = `${st.className} • ${(st.medalLabel || 'Ouro').replace('Medalha de ', '')}${st.subject ? ` (${st.subject})` : ''}`;
        slide.addText(shortName, {
          x: x + 0.04, y: y + Math.min(0.92, cellH * 0.54), w: cellW - 0.08, h: 0.28,
          align: 'center', fontFace: 'Montserrat', fontSize: 9.5, bold: true, color: 'FFFFFF',
        });
        slide.addText(subLine, {
          x: x + 0.04, y: y + Math.min(1.18, cellH * 0.72), w: cellW - 0.08, h: 0.25,
          align: 'center', fontFace: 'Montserrat', fontSize: 8, color: 'FDE68A',
        });
      }
      continue;
    }

    if (s.type === 'special_medal_list') {
      slide.background = { color: '0D0905' };
      slide.addText('MEDALHA ESPECIAL — SEMPRE NO TOPO', {
        x: 0.6, y: 0.45, w: 12.13, h: 0.65,
        align: 'center', fontFace: 'Montserrat', fontSize: 26, bold: true, color: 'F7E99C',
      });
      const list = (s.specialMedals || []).map(m => `• ${m.name}${m.subtitle ? ` (${m.subtitle})` : ''}`).join('\n');
      slide.addText(list || 'Homenagem Especial', {
        x: 1.2, y: 1.5, w: 10.93, h: 5.2,
        align: 'center', fontFace: 'Montserrat', fontSize: 22, color: 'FFFFFF', valign: 'middle',
      });
    }
  }

  // Monta o pacote ZIP com o PPTX + pasta midias (vídeo e trilhas sonoras) + README
  const zip = new JSZip();
  const safeName = (config.schoolName || 'Gala').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const pptxBlob = (await pptx.write({ outputType: 'blob' })) as Blob;
  zip.file(`Apresentacao_Gala_${safeName}_${config.year || '2026'}.pptx`, pptxBlob);

  // Vídeo de luzes do fundo
  const videoBlob = await fetchAsBlob('/gala/intro-lights.mp4');
  if (videoBlob) {
    zip.file('midias/video/intro-lights.mp4', videoBlob);
  }

  // Músicas usadas (prioriza MP3 local do IndexedDB -> URL configurada -> padrão do sistema)
  const usedKeys = Array.from(new Set(blockRanges.map(b => b.key)));
  for (const key of usedKeys) {
    const meta = trackMeta[key];
    const localAudio = await loadGalaLocalAudio(meta.storageKey);
    const srcUrl = localAudio?.url || meta.configUrl || meta.defaultUrl;
    const blob = await fetchAsBlob(srcUrl);
    if (blob) {
      zip.file(`midias/musicas/${meta.fileName}`, blob);
    }
  }

  const readmeLines = [
    `BACKUP OFFLINE — PREMIAÇÃO DE GALA (${config.schoolName || ''} • ${config.year || '2026'})`,
    `Total de slides: ${slides.length}`,
    '',
    '1. COMO INSERIR O VÍDEO DE LUZES EM MOVIMENTO:',
    '   - Arquivo: midias/video/intro-lights.mp4',
    `   - Slides onde o vídeo aparece no modo online: ${darkVideoSlideNumbers.join(', ')}`,
    '   - Passo a passo no PowerPoint: Inserir > Vídeo > Vídeo em Meu PC > Enviar para Trás.',
    '     Em Reprodução: Iniciar = "Automaticamente" e marque "Repetir até parar".',
    '',
    '2. COMO INSERIR AS TRILHAS SONORAS POR CATEGORIA (NA ORDEM CONFIGURADA):',
    ...blockRanges.map(b => {
      const span = b.endSlide - b.startSlide + 1;
      return `   - Slides ${b.startSlide} a ${b.endSlide} (${span} slides) — ${b.label}: midias/musicas/${b.fileName} (Parar após ${span} slides)`;
    }),
    '',
    '   Passo a passo no PowerPoint para cada música:',
    '   a) Vá até o primeiro slide do bloco indicado acima.',
    '   b) Inserir > Áudio > Áudio em Meu PC e escolha o MP3 correspondente.',
    '   c) Na guia Reprodução: Iniciar = "Automaticamente", marque "Executar entre slides", "Repetir até parar" e "Ocultar durante a apresentação".',
    '   d) Em Animações > Painel de Animação > Opções de Efeito do áudio: defina "Parar a reprodução após X slides" conforme indicado acima.',
    '',
    '3. DICA DE TRANSIÇÃO:',
    '   - Selecione todos os slides (Ctrl+A) e aplique a transição "Transformar" (Morph) ou "Esmaecer" (Fade) na guia Transições.',
    '   - Obs.: cada slide de abertura de categoria já traz essas instruções também nas Notas do Apresentador!',
  ];
  zip.file('README_INSTRUCOES_POWERPOINT.txt', readmeLines.join('\r\n'));

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Backup_Gala_${safeName}_${config.year || '2026'}_Offline.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
