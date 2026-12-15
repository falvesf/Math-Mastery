export type MissionGameMode = 'rpg' | 'arcade' | 'chess' | 'rubik' | 'board';
export type RubikCategory = '3x3' | '2x2' | 'pyraminx';

export interface GameModeMeta {
  id: MissionGameMode;
  label: string;
  shortLabel: string;
  badgeIcon: string;
  color: string;
  description: string;
  objectiveText: string;
  supportsPvp: boolean;
  maxPlayers: number;
}

export const GAME_MODES: Record<MissionGameMode, GameModeMeta> = {
  rpg: {
    id: 'rpg',
    label: 'RPG Perguntas & Respostas',
    shortLabel: 'RPG',
    badgeIcon: '⚔️',
    color: '#fbbf24',
    description: 'Batalha clássica com perguntas, cenário 3D e ataques contra monstros.',
    objectiveText: 'Objetivo: acertar mais perguntas do que errar.',
    supportsPvp: true,
    maxPlayers: 2,
  },
  arcade: {
    id: 'arcade',
    label: "Modo Arcade (Beat 'Em Up)",
    shortLabel: 'Arcade',
    badgeIcon: '🥊',
    color: '#f97316',
    description: 'Ação lateral em 3D enfrentando ondas de inimigos e chefes.',
    objectiveText: 'Objetivo: derrotar todos os chefes e zerar o jogo.',
    supportsPvp: false,
    maxPlayers: 1,
  },
  chess: {
    id: 'chess',
    label: 'Xadrez 3D',
    shortLabel: 'Xadrez 3D',
    badgeIcon: '♟️',
    color: '#38bdf8',
    description: 'Partida completa de xadrez 3D contra CPU ou outro jogador, com avatares reagindo às capturas.',
    objectiveText: 'Objetivo: vencer a partida aplicando Xeque-Mate.',
    supportsPvp: true,
    maxPlayers: 2,
  },
  rubik: {
    id: 'rubik',
    label: 'Cubo Mágico 3D',
    shortLabel: 'Cubo Mágico',
    badgeIcon: '🧩',
    color: '#a855f7',
    description: 'Tutorial completo e desafio cronometrado em 3x3, 2x2 e Pyraminx.',
    objectiveText: 'Objetivo: resolver o cubo mágico embaralhado.',
    supportsPvp: true,
    maxPlayers: 2,
  },
  board: {
    id: 'board',
    label: 'Tabuleiro (Banco Imobiliário 3D)',
    shortLabel: 'Banco Imobiliário',
    badgeIcon: '🎲',
    color: '#22c55e',
    description: 'Jogo de tabuleiro para até 4 jogadores com 2 dados 3D, propriedades, cartas e avatares como pinos.',
    objectiveText: 'Objetivo: vencer os adversários no Banco Imobiliário.',
    supportsPvp: true,
    maxPlayers: 4,
  },
};

export function resolveMissionGameMode(quest: any): MissionGameMode {
  const mode =
    quest?.mapConfig?.gameMode ||
    quest?.map_config?.gameMode ||
    quest?.chestConfig?._gameMode ||
    quest?.chestconfig?._gameMode ||
    quest?.questMapConfig?.gameMode ||
    quest?.quest_map_config?.gameMode ||
    'rpg';
  if (mode === 'arcade' || mode === 'chess' || mode === 'rubik' || mode === 'board') {
    return mode;
  }
  return 'rpg';
}
