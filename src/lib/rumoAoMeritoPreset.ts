import type { UserData } from '../contexts/AuthContext';
import type { GalaBestStudentEntry, GalaConfig, GalaExtraStudent } from './gala';
import { normalizeForComparison } from './nameValidation';

export interface RumoAoMeritoEntry {
  name: string;
  className: string;
  medalLabel: 'Medalha de Diamante' | 'Medalha de Ouro' | 'Medalha de Prata' | 'Medalha de Bronze';
  boletimAverage: string;
}

export const RUMO_AO_MERITO_LIST: RumoAoMeritoEntry[] = [
  // 4º ano A (EFUND04MA)
  { name: 'Davi Pereira de Almeida', className: '4º ano A', medalLabel: 'Medalha de Diamante', boletimAverage: '9,7' },
  { name: 'Mateus Mascarenhas da Matta', className: '4º ano A', medalLabel: 'Medalha de Ouro', boletimAverage: '9,4' },
  { name: 'Nicolas Manoel Monteiro Rosa', className: '4º ano A', medalLabel: 'Medalha de Ouro', boletimAverage: '9,3' },
  { name: 'Maria Rita Queiroz Vieira', className: '4º ano A', medalLabel: 'Medalha de Ouro', boletimAverage: '9,2' },
  { name: 'Eduardo Fabrizio Tozarelli', className: '4º ano A', medalLabel: 'Medalha de Ouro', boletimAverage: '9,0' },
  { name: 'Nicole de Oliveira', className: '4º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Pedro Trindade Melo', className: '4º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Lorena de Morais Camargo', className: '4º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,6' },
  { name: 'Aline Vieira Machado', className: '4º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Sofia Camargo da Conceição', className: '4º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Sophia Abdala de Almeida', className: '4º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Pedro Rodrigues de Oliveira', className: '4º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,4' },
  { name: 'Davi Nunes Cassetari', className: '4º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,3' },
  { name: 'Miguel Camargo Martinelli', className: '4º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,3' },
  { name: 'Graziella Oliveira Duarte', className: '4º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,2' },
  { name: 'Pietro Oliveira Santos de Almeida', className: '4º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,2' },
  { name: 'Valentina Oliveira de Mello', className: '4º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },
  { name: 'Guilherme Gama da Silva', className: '4º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },
  { name: 'Valentina Vilas Boas Cardoso', className: '4º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },

  // 4º ano B (EFUND04TA)
  { name: 'Fernando Henrique Rodrigues Soleira', className: '4º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,3' },
  { name: 'Heloisé Modesto de Santana', className: '4º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,3' },
  { name: 'Laura Emi Kimura França', className: '4º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,3' },
  { name: 'Heitor Rodrigues Caffé', className: '4º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,2' },
  { name: 'Heloísa Nunes Leite', className: '4º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,2' },
  { name: 'Milena Alves de Souza', className: '4º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,2' },
  { name: 'Jaddy de Jesus Bispo', className: '4º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,0' },
  { name: 'Ana Clara Honda de Camargo', className: '4º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,9' },
  { name: 'Ana Laura Prado Estácio', className: '4º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,9' },
  { name: 'Ana Beatriz dos Santos Ferreira', className: '4º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,8' },
  { name: 'Heloísa Vitória Cavalcante dos Santos', className: '4º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,8' },
  { name: 'Theo Lorenzo Florencio dos Santos', className: '4º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,8' },
  { name: 'Heitor Rigoleto Fernandes Pereira', className: '4º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Miguel Feretti Silva', className: '4º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Samuel Chagas Baptiston', className: '4º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Sarah Kvetiki Garcia', className: '4º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,6' },
  { name: 'Davi Germano Pontes de Moraes', className: '4º ano B', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },

  // 5º ano A (EFUND05MA)
  { name: 'Guilherme Martinho Nunes da Silva', className: '5º ano A', medalLabel: 'Medalha de Diamante', boletimAverage: '9,6' },
  { name: 'Sophia Camargo Lima', className: '5º ano A', medalLabel: 'Medalha de Diamante', boletimAverage: '9,5' },
  { name: 'Lorena da Rosa Oliveira Alves', className: '5º ano A', medalLabel: 'Medalha de Ouro', boletimAverage: '9,2' },
  { name: 'Manuela Liberalino Fernandes da Silva', className: '5º ano A', medalLabel: 'Medalha de Ouro', boletimAverage: '9,0' },
  { name: 'Pedro de Campos Freire', className: '5º ano A', medalLabel: 'Medalha de Ouro', boletimAverage: '9,0' },
  { name: 'Alice Ferreira Franco', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,9' },
  { name: 'Fernanda Melo Nogueira', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,9' },
  { name: 'Matheus Antonio de Jesus Costa', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,9' },
  { name: 'Henrique Manoel dos Santos Sequeira', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,8' },
  { name: 'Davi Carvalho Borges dos Santos', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Ester Maciel Fiuza', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Gustavo Henrique dos Santos Pereira', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Jhoás Guimarães Dourado da Silva', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Mateus Silva Lima', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,6' },
  { name: 'Laura Almeida Bonetti', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Murilo Santos Deleffe', className: '5º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Vinicius Cesar de Oliveira', className: '5º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,4' },
  { name: 'Lara Sofia Fernandes Chiochetta', className: '5º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,2' },
  { name: 'Enzo Prestridge', className: '5º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },
  { name: 'Lais Teixeira Queiroz', className: '5º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },

  // 5º ano B (EFUND05TA)
  { name: 'Anna Laura Oliveira de Almeida Lima', className: '5º ano B', medalLabel: 'Medalha de Diamante', boletimAverage: '9,5' },
  { name: 'Davi de Jesus Bispo', className: '5º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,4' },
  { name: 'Betina Coutinho Dourado de Oliveira', className: '5º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,3' },
  { name: 'Melissa Oliveira Francisco', className: '5º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,2' },
  { name: 'Ester Vitória Moraes de Oliveira', className: '5º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,9' },
  { name: 'Sophia Nicolly Duarte Moraes', className: '5º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,8' },
  { name: 'Davi Rodrigues Mendonça Prado', className: '5º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,6' },
  { name: 'Jose Fernando Latarulo Xavier de Moraes', className: '5º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,6' },
  { name: 'Lívia Mayumi Melo Oliveira', className: '5º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,6' },
  { name: 'Augusto Gabriel Pereira Domingues', className: '5º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Sophia Volpolini dos Santos', className: '5º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'João Antônio Veras Moraes', className: '5º ano B', medalLabel: 'Medalha de Bronze', boletimAverage: '8,3' },
  { name: 'Talita Siqueira Campos', className: '5º ano B', medalLabel: 'Medalha de Bronze', boletimAverage: '8,2' },
  { name: 'Lorena Viana de Jesus', className: '5º ano B', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },
  { name: 'Laura Bueno Sampaio', className: '5º ano B', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },

  // 6º ano A (EFUND06MA)
  { name: 'Isabela Lima Rodrigues', className: '6º ano A', medalLabel: 'Medalha de Diamante', boletimAverage: '9,6' },
  { name: 'Letícia Correia dos Santos', className: '6º ano A', medalLabel: 'Medalha de Ouro', boletimAverage: '9,1' },
  { name: 'Arthur Dias Leite', className: '6º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Lívia Fernandes Gonçalves da Silva', className: '6º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Heloisa Barbosa de Souza', className: '6º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Maria Isis Coelho Ramalho Maia', className: '6º ano A', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Davi Vidal Coelho Ramalho', className: '6º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,4' },
  { name: 'Maya Miranda Reis', className: '6º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,3' },
  { name: 'Clara de Oliveira Queiroz', className: '6º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },
  { name: 'Gustavo Alves Bispo', className: '6º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },
  { name: 'João Ricardo Ramalho Vieira', className: '6º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },
  { name: 'Luiza Montenegro Pereira', className: '6º ano A', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },

  // 6º ano B (EFUND06TA)
  { name: 'Mateus Miquelino Góes', className: '6º ano B', medalLabel: 'Medalha de Diamante', boletimAverage: '9,9' },
  { name: 'Eloá Louise Soares Nascimento', className: '6º ano B', medalLabel: 'Medalha de Ouro', boletimAverage: '9,1' },
  { name: 'Emanuelly de Albuquerque Cardoso', className: '6º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Mariana Prado Soares', className: '6º ano B', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Benjamin Chagas Baptiston', className: '6º ano B', medalLabel: 'Medalha de Bronze', boletimAverage: '8,3' },
  { name: 'Letícia de Macedo Nascimento', className: '6º ano B', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },
  { name: 'Miguel de Aguiar Damasceno', className: '6º ano B', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },

  // 7º ano (EFUND07MA)
  { name: 'Beatriz Pereira Alves', className: '7º ano', medalLabel: 'Medalha de Diamante', boletimAverage: '9,5' },
  { name: 'Donbrayan de Jesus Vieira', className: '7º ano', medalLabel: 'Medalha de Ouro', boletimAverage: '9,4' },
  { name: 'Louise Domingues Lima', className: '7º ano', medalLabel: 'Medalha de Ouro', boletimAverage: '9,4' },
  { name: 'Alice Teixeira Queiroz', className: '7º ano', medalLabel: 'Medalha de Ouro', boletimAverage: '9,1' },
  { name: 'Mayra Akemi Kanashiro', className: '7º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,8' },
  { name: 'Taís Namie Onoda', className: '7º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,8' },
  { name: 'Eloísa Santos Custódio', className: '7º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,6' },
  { name: 'Mariana de Morais Camargo', className: '7º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Maria Eduarda dos Reis Dias', className: '7º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,2' },
  { name: 'Giuliano Barbagallo Filho', className: '7º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },
  { name: 'Leticia Cristina Martinho Nunes da Silva', className: '7º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },
  { name: 'Victoria Nascimento Souza Franca', className: '7º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },

  // 8º ano (EFUND08MA)
  { name: 'Breno Pedron Oliveira de Moraes', className: '8º ano', medalLabel: 'Medalha de Diamante', boletimAverage: '9,5' },
  { name: 'Larissa Fernandes Gonçalves da Silva', className: '8º ano', medalLabel: 'Medalha de Ouro', boletimAverage: '9,2' },
  { name: 'Beatriz Lima Rodrigues', className: '8º ano', medalLabel: 'Medalha de Ouro', boletimAverage: '9,1' },
  { name: 'Rogério Milanez Borges', className: '8º ano', medalLabel: 'Medalha de Ouro', boletimAverage: '9,0' },
  { name: 'Kauan Vitor da Silva Machado', className: '8º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,8' },
  { name: 'Yasmim Machado de Oliveira', className: '8º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,8' },
  { name: 'Benjamim Jose Feitosa dos Santos', className: '8º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Davi de Oliveira Coelho', className: '8º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,6' },
  { name: 'Isabela Bottura Vieira', className: '8º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Luíz Miguel Rodrigues da Silva Soares', className: '8º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Mateus Ferreira Fernandes', className: '8º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Murillo Rodrigues da Silva Moraes', className: '8º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Heloiza Saori Lima Matunaga', className: '8º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,3' },
  { name: 'Flavia Rocha Monteiro Fiaiz', className: '8º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,2' },
  { name: 'Amauri Godinho da Silva Junior', className: '8º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },
  { name: 'Júlia Avelino de Borba', className: '8º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },
  { name: 'Emmanoel Ferreira Sacramento', className: '8º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },
  { name: 'João Victor Volpolini dos Santos', className: '8º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },

  // 9º ano (EFUND09MA)
  { name: 'João Pedro Abad da Costa', className: '9º ano', medalLabel: 'Medalha de Ouro', boletimAverage: '9,3' },
  { name: 'Alan Francisco Vieira Machado', className: '9º ano', medalLabel: 'Medalha de Ouro', boletimAverage: '9,1' },
  { name: 'Lays Sayumi Yamacita', className: '9º ano', medalLabel: 'Medalha de Ouro', boletimAverage: '9,1' },
  { name: 'Victória Menezes Ferreira', className: '9º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,8' },
  { name: 'Gabriel Henrique Vieira Durante', className: '9º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Gustavo de Góes Ramalho', className: '9º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Raissa Barnes Campos', className: '9º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,7' },
  { name: 'Kauã Ferreira Albertin', className: '9º ano', medalLabel: 'Medalha de Prata', boletimAverage: '8,5' },
  { name: 'Allice Carolyne da Silva Rodrigues de Freitas', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,4' },
  { name: 'Davi Lucas Rodrigues Sanches', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,4' },
  { name: 'Arthur Henriques Leal', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,3' },
  { name: 'Eliza Oliveira Andrade', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,3' },
  { name: 'Isabel de Jesus Batista', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,3' },
  { name: 'Lorena Soares Prestes', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,3' },
  { name: 'Davi Lucca Maciel Fiuza', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,2' },
  { name: 'Guilherme Gregório Dias Vieira', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,2' },
  { name: 'Arthur de Moraes Santos', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },
  { name: 'Sophia Yukari Shimono Pimentel', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,1' },
  { name: 'Arthur Vinícius Vieira de Lima', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },
  { name: 'Lavinia Reimberg Soares', className: '9º ano', medalLabel: 'Medalha de Bronze', boletimAverage: '8,0' },
];

const levenshtein = (a: string, b: string): number => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const temp = dp[i];
      dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
      prev = temp;
    }
  }
  return dp[a.length];
};

function findExistingStudent(entry: RumoAoMeritoEntry, pool: UserData[]): UserData | undefined {
  const norm = normalizeForComparison(entry.name);
  const exact = pool.find(
    u => normalizeForComparison(u.name || '') === norm || normalizeForComparison(u.characterName || '') === norm
  );
  if (exact) return exact;
  return pool.find(u => {
    const c1 = normalizeForComparison(u.name || '');
    const c2 = normalizeForComparison(u.characterName || '');
    return (c1 && levenshtein(norm, c1) <= 2) || (c2 && levenshtein(norm, c2) <= 2);
  });
}

export function applyRumoAoMeritoPreset(
  config: GalaConfig,
  existingUsers: UserData[]
): {
  nextConfig: GalaConfig;
  matchedExisting: number;
  createdExtras: number;
  totalConfigured: number;
} {
  const nextExtras: GalaExtraStudent[] = [...(config.extraStudents || [])];
  const nextBest: Record<string, GalaBestStudentEntry> = { ...(config.bestOfYear || {}) };

  const pool: UserData[] = [
    ...existingUsers,
    ...nextExtras.map(ex => ({ uid: ex.id, name: ex.name, classId: ex.className, role: 'student' } as UserData)),
  ];

  let matchedExisting = 0;
  let createdExtras = 0;

  RUMO_AO_MERITO_LIST.forEach((entry, idx) => {
    let targetUid = '';
    const found = findExistingStudent(entry, pool);
    if (found) {
      targetUid = found.uid;
      matchedExisting++;
    } else {
      targetUid = `gala_rumo_${idx}_${normalizeForComparison(entry.name).replace(/\s+/g, '_').slice(0, 24)}`;
      const newExtra: GalaExtraStudent = {
        id: targetUid,
        name: entry.name,
        className: entry.className,
      };
      nextExtras.push(newExtra);
      pool.push({ uid: targetUid, name: entry.name, classId: entry.className, role: 'student' } as UserData);
      createdExtras++;
    }

    nextBest[targetUid] = {
      ...(nextBest[targetUid] || {}),
      studentId: targetUid,
      medalLabel: entry.medalLabel,
      boletimAverage: entry.boletimAverage,
    };
  });

  return {
    nextConfig: {
      ...config,
      extraStudents: nextExtras,
      bestOfYear: nextBest,
    },
    matchedExisting,
    createdExtras,
    totalConfigured: RUMO_AO_MERITO_LIST.length,
  };
}

export interface RedacaoPresetEntry {
  name: string;
  className: string;
  medalLabel: 'Medalha de Ouro' | 'Medalha de Prata' | 'Medalha de Bronze';
}

export const REDACAO_PRESET_LIST: RedacaoPresetEntry[] = [
  // 2º ano A
  { name: 'Pietro Alves Tadei', className: '2º ano A', medalLabel: 'Medalha de Ouro' },
  { name: 'Manuella Shinoka Leonardo', className: '2º ano A', medalLabel: 'Medalha de Prata' },
  { name: 'Diego Atsushi Hara Mineta', className: '2º ano A', medalLabel: 'Medalha de Bronze' },
  // 2º ano B
  { name: 'Lorena Maximo de Oliveira', className: '2º ano B', medalLabel: 'Medalha de Ouro' },
  { name: 'Isadora Rebechi Ribeiro dos Santos', className: '2º ano B', medalLabel: 'Medalha de Prata' },
  { name: 'Henrique Ferreira Fernandes', className: '2º ano B', medalLabel: 'Medalha de Bronze' },
  // 3º ano A
  { name: 'Arthur dos Santos Máximo', className: '3º ano A', medalLabel: 'Medalha de Ouro' },
  { name: 'Carlos Eduardo Catoia Souza Cordeiro', className: '3º ano A', medalLabel: 'Medalha de Prata' },
  { name: 'Mariana Coelho Ramalho Maia', className: '3º ano A', medalLabel: 'Medalha de Bronze' },
  // 3º ano B
  { name: 'Heloisa do Nascimento Borges', className: '3º ano B', medalLabel: 'Medalha de Ouro' },
  { name: 'Isabela Harumi Ramos Endo', className: '3º ano B', medalLabel: 'Medalha de Prata' },
  { name: 'Emilly dos Santos Ferreira', className: '3º ano B', medalLabel: 'Medalha de Bronze' },
  // 4º ano A
  { name: 'Davi Pereira de Almeida', className: '4º ano A', medalLabel: 'Medalha de Ouro' },
  { name: 'Nicole de Oliveira', className: '4º ano A', medalLabel: 'Medalha de Prata' },
  { name: 'Valentina Oliveira de Mello', className: '4º ano A', medalLabel: 'Medalha de Bronze' },
  // 4º ano B
  { name: 'Miguel Feretti Silva', className: '4º ano B', medalLabel: 'Medalha de Ouro' },
  { name: 'Milena Alves de Souza', className: '4º ano B', medalLabel: 'Medalha de Prata' },
  { name: 'Fernando Henrique Rodrigues Soleira', className: '4º ano B', medalLabel: 'Medalha de Bronze' },
  // 5º ano A
  { name: 'Lais Teixeira Queiroz', className: '5º ano A', medalLabel: 'Medalha de Ouro' },
  { name: 'Alice Ferreira Franco', className: '5º ano A', medalLabel: 'Medalha de Prata' },
  { name: 'Fernanda Melo Nogueira', className: '5º ano A', medalLabel: 'Medalha de Bronze' },
  // 5º ano B
  { name: 'Betina Coutinho Dourado de Oliveira', className: '5º ano B', medalLabel: 'Medalha de Ouro' },
  { name: 'Lorena Viana de Jesus', className: '5º ano B', medalLabel: 'Medalha de Prata' },
  { name: 'Ester Vitória Moraes de Oliveira', className: '5º ano B', medalLabel: 'Medalha de Bronze' },
  // 6º ano B
  { name: 'Mateus Miquelino Góes', className: '6º ano B', medalLabel: 'Medalha de Ouro' },
  { name: 'Mariana Prado Soares', className: '6º ano B', medalLabel: 'Medalha de Prata' },
  { name: 'Emanuelly de Albuquerque Cardoso', className: '6º ano B', medalLabel: 'Medalha de Bronze' },
];

export function applyRedacaoPreset(
  config: GalaConfig,
  existingUsers: UserData[]
): {
  nextConfig: GalaConfig;
  matchedExisting: number;
  createdExtras: number;
  totalConfigured: number;
} {
  const nextExtras: GalaExtraStudent[] = [...(config.extraStudents || [])];
  const nextRedacao: Record<string, GalaBestStudentEntry> = { ...(config.redacaoAwards || {}) };

  const pool: UserData[] = [
    ...existingUsers,
    ...nextExtras.map(ex => ({ uid: ex.id, name: ex.name, classId: ex.className, role: 'student' } as UserData)),
  ];

  let matchedExisting = 0;
  let createdExtras = 0;

  REDACAO_PRESET_LIST.forEach((entry, idx) => {
    let targetUid = '';
    const found = findExistingStudent({ ...entry, medalLabel: 'Medalha de Ouro', boletimAverage: '' }, pool);
    if (found) {
      targetUid = found.uid;
      matchedExisting++;
    } else {
      targetUid = `gala_redacao_${idx}_${normalizeForComparison(entry.name).replace(/\s+/g, '_').slice(0, 24)}`;
      const newExtra: GalaExtraStudent = {
        id: targetUid,
        name: entry.name,
        className: entry.className,
      };
      nextExtras.push(newExtra);
      pool.push({ uid: targetUid, name: entry.name, classId: entry.className, role: 'student' } as UserData);
      createdExtras++;
    }

    nextRedacao[targetUid] = {
      ...(nextRedacao[targetUid] || {}),
      studentId: targetUid,
      medalLabel: entry.medalLabel,
    };
  });

  return {
    nextConfig: {
      ...config,
      extraStudents: nextExtras,
      redacaoAwards: nextRedacao,
    },
    matchedExisting,
    createdExtras,
    totalConfigured: REDACAO_PRESET_LIST.length,
  };
}
