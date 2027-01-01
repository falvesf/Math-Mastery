import { getGrokConfig } from './aiConfig';

export interface AssistantMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantUserContext {
  name?: string;
  role?: string;
  rankName?: string;
  coins?: number;
  currentPath?: string;
  activeSection?: string;
}

export function notifyAssistantSection(section: string) {
  try {
    (window as any).__MM_ASSISTANT_SECTION__ = section;
    window.dispatchEvent(new CustomEvent('mm-assistant-context', { detail: { section } }));
  } catch {}
}

export function dispatchAssistantAction(actionId: string) {
  try {
    window.dispatchEvent(new CustomEvent('mm-assistant-action', { detail: { actionId } }));
  } catch {}
}

/**
 * Base de conhecimento completa do Math Mastery para instruir a IA sobre
 * todas as mecânicas, telas, economia, jogos e ferramentas administrativas.
 */
const MATH_MASTERY_KNOWLEDGE_BASE = `
Você é o(a) Assistente Virtual oficial do sistema educacional gamificado **Math Mastery**.
Seu papel é tirar dúvidas de alunos, professores, coordenadores e administradores sobre **todo o funcionamento do sistema**, sempre em português do Brasil, de forma clara, amigável, objetiva e didática.

=== GUIA COMPLETO DO SISTEMA MATH MASTERY ===

1. BANCO, CARTÕES, CRIPTO (MTC) E INVESTIMENTOS:
- Acesso ao Banco: Para alunos, o Banco é desbloqueado a partir da patente **Bronze I**. Antes da patente Bronze I, a guia do Banco fica oculta, mas quem já possui saldo guardado no banco (por exemplo, da virada de ano) consegue visualizar o saldo na Loja/Mercado (sem poder movimentá-lo até atingir Bronze I).
- Níveis de Conta / Cartão: Os níveis (tiers) são definidos pelo patrimônio total no banco (saldo + investimentos) e exigem manutenção desse patrimônio de forma estável para manter o nível e os benefícios ativos na loja ("Conta <tipo> ativa").
- Cartão de Crédito e Débito:
  * É um item real na mochila e no Banco, com nome completo do titular, número, validade (6 meses), CVC e senha (PIN).
  * Elegibilidade e Emissão: Liberado conforme a movimentação econômica do aluno. Após solicitar/estar disponível, a emissão leva 1 dia e o cartão chega pelo **Correio** anexado a uma mensagem do Banco.
  * Entrega e Desbloqueio: Ao resgatar no Correio, ocorre uma animação 3D de revelação. O cartão chega **bloqueado** por segurança e aparece na mochila; para usar, o aluno deve ir em **Banco → Meu Cartão & Faturas** e desbloqueá-lo digitando sua senha.
  * Compras: Na Loja/Mercado, pode pagar no **Débito** (debita direto do saldo bancário) ou no **Crédito** (em até 3x sem juros ou até 12x com juros, conforme o valor e regras da conta), inserindo número, validade, CVC e senha.
  * Faturas: O sistema fecha a fatura mensalmente, envia avisos no Correio sobre fechamento e melhor data de pagamento. Atrasar ou não pagar gera avisos, juros/restrições e bloqueio até regularização.
- Criptomoeda MTC (MathCoin) e Mineração:
  * O preço da MTC oscila de forma dinâmica conforme as movimentações econômicas reais do sistema (depósitos, saques, compras, vendas e atividade dos alunos), não sendo apenas aleatório.
  * Dicas de investimento: Comprar MTC quando o preço está em baixa após grandes vendas/gastos no servidor e acompanhar a tendência no gráfico antes de vender. A mineração matemática permite resolver blocos/desafios para ganhar recompensas em MTC.
  * Segurança: Operações bancárias críticas utilizam funções RPC seguras no banco de dados (Supabase).

2. MISSÕES, MODOS DE JOGO E ESTATÍSTICAS:
- RPG (Missões de Combate): Batalhas por turnos contra monstros. Acertar questões de matemática causa dano (multiplicado por ataque/adds); errar permite contra-ataque. Dá XP, moedas e chance de dropar itens e materiais. O Bestiário registra encontros e biografias.
- Arcade: Modo ação beat'em up com fases e chefes. Ao zerar/vencer a fase final, o aluno ganha **10% da pontuação** obtida em moedas direto no saldo.
- Cubos Mágicos (2x2, 3x3 e Pyraminx): Quebra-cabeças 3D interativos com contador real de passos até a solução, salvamento automático de estado da partida e recompensa em moedas ao concluir.
- Xadrez: Partidas com salvamento do estado do tabuleiro e recompensas em moedas.
- Banco Imobiliário (Monopoly): Partida completa com salvamento automático (posições e saldo). O botão Sair exibe confirmação quando há jogo em andamento. Ao vencer o desafio, o jogador recebe o patrimônio + moedas ganhas na partida como prêmio no saldo.
- Estatísticas dos Alunos: Exibem separadamente missões concluídas, vitórias, derrotas e participações para cada modo: RPG, Arcade, Cubo 2x2, Cubo 3x3, Pyraminx, Xadrez e Monopoly.

3. LOJA, MERCADO E BAZAR:
- Loja / Mercado: Venda de equipamentos (armas, armaduras, escudos, capacetes, botas, luvas, colares), consumíveis, materiais de forja, itens de rancho/pets, skins e licenças. Aceita carteira ou Cartão do Banco (a partir de Bronze I e cartão desbloqueado).
- Bazar: Permite negociar/vender itens excedentes. Itens especiais como o Cartão do Banco e o Pergaminho de Histórico do Baú de Lembranças não podem ser vendidos.

4. FORJA, REFINAMENTO (+0 A +9), TRANSMUTAÇÃO E ADDS:
- Forja / Refinamento: Melhora equipamentos de +0 até +9 usando moedas e materiais. Pergaminhos de Forja protegem o item contra falha/quebra ou perda de nível dependendo do tipo.
- Transmutação: Transforma um item **+9** em um equipamento de raridade/tier superior (ex.: Espada de Prata +9 → Espada da Serpente).
  * Regra de Herança: Todos os **adds adicionais** que o item +9 possuía são transferidos e preservados na nova arma transmutada, somando-se aos **adds fixos** próprios da arma nova! O tooltip de prévia mostra tanto os adds fixos quanto os herdados.
- Adds (Atributos): Bônus como Ataque, Defesa, Vitalidade, Sorte, Bônus de Moedas, Bônus de XP, etc. Os totais somados (base do jogador + equipamentos) ficam visíveis em **Equipamentos & Status** no Meu Perfil e no Perfil Público.

5. PERSONAGEM, MOCHILA, BAÚ DE LEMBRANÇAS E TROCA DE SEXO:
- Edição de Personagem: Personalização em 3D de gênero (Steve/Alex), cor de pele, cabelo, olhos, boca, roupas, sapatos, acessórios, óculos, barba e mão dominante, além de skins predefinidas.
- Troca de Sexo: Controlada pelas regras de edição do perfil (com preservação de configurações quando aplicável).
- Mochila: Possui slots iniciais que aumentam conforme a patente e atributos de Fortitude nos equipamentos.
- Baú de Lembranças: Na virada do ano letivo, os alunos têm seu progresso resetado; seus itens antigos e o Pergaminho de Histórico vão para o Baú de Lembranças (com o ano anterior, ex: 2026) em um slot extra dedicado da mochila (para não ocupar os poucos slots iniciais). Itens dentro do baú respeitam a patente mínima original para poderem ser equipados novamente, enquanto o Pergaminho de Histórico fica acessível desde o início.

6. CORREIO GERAL / CAIXA DE MENSAGENS:
- Professores e administradores podem enviar avisos gerais, por turma ou para alunos específicos (com busca por nome/apelido e seleção múltipla), podendo anexar moedas, XP e itens da loja organizados por categoria e raridade.
- O Banco também envia notificações automáticas pelo Correio (emissão de cartão, fechamento de fatura, avisos de cobrança).

7. TURMAS, PATENTES, RANKINGS E VIRADA DE ANO:
- Turmas: Possuem cores e escudos próprios. Renomear uma turma (ex.: 7º ano → 7º ano A) mantém os vínculos e cores dos alunos; no painel admin existe botão rápido para alternar alunos entre variações da mesma série (A ↔ B ↔ C...).
- Rankings: Exibem os melhores por XP, moedas ou desempenho, com filtros e badges nas cores das turmas (com contraste automático em cores escuras).
- Virada de Ano: Reinicia apenas os **alunos** (professores, coordenadores, administradores e superadmin não são resetados). As moedas dos alunos são depositadas no banco, os itens vão para o Baú de Lembranças, e as missões ativas voltam a ficar disponíveis para serem concluídas novamente no novo ano. Ao entrar no novo ano, o admin vê um aviso no Painel Master para iniciar a virada se o tenant ainda não tiver virado.

8. PAINEL MASTER (PROFESSORES, COORDENAÇÃO E ADMIN):
- Gerenciamento de Usuários: Cadastro, edição, reset de senha, alternância rápida de alunos entre turmas da mesma série (ex: 6º ano A ↔ B ↔ C) e suporte.
- Avaliação: Configuração dos critérios e pesos de avaliação (ex.: Prova Regular, Trabalho/Projeto, Desafio Matemático Semanal, Participação Extra) usando a fórmula **Nota × Peso = XP Final**, além de integrações externas e atalho direto para a Planilha de Notas.
- Planilha de Notas: Lançamento e acompanhamento de notas/médias por turma e bimestre, convertendo automaticamente em XP conforme os pesos definidos na guia Avaliação.
- Bancos (Hub de Bancos do Sistema): Central unificada de recursos com acesso ao **Banco de Itens** (equipamentos e consumíveis), **Banco de Questões** (perguntas matemáticas e gabaritos), **Banco de Áudio & Forja** (efeitos sonoros, trilhas e bigorna), **Banco de Monstros & 3D** (criaturas, skins, golpes e drops), **Banco de Falas** e **Banco de Patentes**. (Observação: é diferente do "Banco" do aluno, que cuida de moedas, cartões e MTC).
- Hierarquias: Controle granular de permissões por cargo. Funções sem acesso ao Painel Master não acessam Hierarquias; cargos só podem editar funções de nível inferior ao seu (apenas Superadmin edita tudo).
- Falas (Companion Tips): Cadastro de falas introdutórias, dicas e frases de combate dos personagens/companheiros.
- Patentes: Configuração dos níveis de patente, XP necessário, limites de atributos e desbloqueios.
- Premiação / Gala: Gestão dos melhores do ano, pódio e apresentação em telão (/gala) com exportação.
- Entidades (3D) / Cenários: Gerenciamento de modelos .glb, posições, escalas, animações, ataques de monstros e cenários 3D. Na guia exclusiva **Pets**, o admin cadastra e edita os **animais domesticáveis** (como Porco, Ovelha — separados dos monstros!), seus sons, falas, rações favoritas, além de acompanhar itens do rancho e pets dos alunos.
- Pets & Rancho (Passo a Passo para Domar): 1) Comprar e usar a **Licença do Rancho** na Loja Oficial; 2) Instalar no Rancho (**Meu Perfil → Meu Rancho**) os 3 itens básicos: **Cocho de Comida (food_trough)**, **Bebedouro (water_trough)** e **Palha (hay)**; 3) Comprar a **Ração favorita (pet_feed)** na Loja (guia Rancho); 4) No cenário 3D, aproximar-se do animal com balão **💭** e dar a ração (45% de chance de aceitar e começar a seguir); 5) Conduzir o animal até o **círculo amarelo** no mapa para enviá-lo ao Rancho, onde o jogador cuida das barras (fome, sede, interação) clicando no animal em 3D e pode equipá-lo como Companheiro.
- Solicitações: Aprovação ou recusa de cadastros pendentes de alunos e professores.
- Guias Favoritas: As abas do Painel Master ficam em ordem alfabética, e cada usuário pode favoritar (estrela) as guias mais usadas para fixá-las no início (salvo nas preferências do usuário).

9. RANCHO / FAZENDA, HORTA, CUIDADORES, HECTARES E HUMOR:
- Acesso ao Rancho: Adquirir a Licença do Rancho na Loja (guia Rancho), clicar na face do cubo **Entrar no Rancho** ou no atalho **Meu Rancho**. Ao acessar pela primeira vez, um **Tutorial Interativo** guia por cada botão e função.
- Terreno em Hectares (ha) e Expansão: Todo jogador começa pequeno no **Lote Inicial (0,5 ha = 5.000 m²)**. Conforme alcança novas **Patentes** e junta **Moedas**, pode expandir passo a passo até **Pasto Sul (2 ha)**, **Várzea Fértil (5 ha)**, **Colina Verde (15 ha)**, **Vale Alto (50 ha)** e **Latifúndio Real (100 ha)** no botão de Terras/Hectares (sem pular lotes nem ignorar patente). Use **WASD** ou **Setas** para percorrer toda a terra e scroll para dar zoom.
- Construtor & Editor de Grid (Construir / Editar):
  * Permite construir a casinha bloco a bloco (Piso, Parede, Porta, Telhado de palha/madeira/barro), desenhar **Cercas** e múltiplas **Porteiras** livres no grid, criar canteiros extras e adicionar cochos/bebedouros/banhos/palha/maternidades independentes (a IA dos bichos sempre busca a fonte mais próxima).
  * **Desagrupar Cercado:** Converte o cercado padrão agrupado em peças individuais editáveis para montar currais em L, retangulares ou cercar a horta contra invasões.
  * **Mover / Girar:** Botão esquerdo seleciona ou arrasta estruturas e até o campo da Horta (quando vazio); tecla **R** ou botão **↻ Girar 90°** gira o objeto. Botão direito gira a câmera. A simulação pausa automaticamente durante a construção. Estruturas em uso por bichos/fazendeiro ficam protegidas — fora do construtor, clique em **📣 Afastar Bichos** para liberar o espaço!
- Materiais & Entregas na Borda: Troncos (derrubando árvores nos cenários com machado), pedras, galhos e palha coletados nos mapas formam os materiais de construção. Baldes d'água, sacos de ração (em g/kg), caixotes de frutas, fardos de palha e kits cerca comprados na Loja chegam na **Borda do Rancho** para serem levados manualmente ao cocho ou guardados no **Armazém**.
- Interface Limpa por Cliques Diretos no 3D: No Rancho (Normal ou Tela Cheia), as ações ficam organizadas por contexto para não poluir a tela! Clique em um **Animal** no 3D para abrir suas necessidades e cuidados; clique em **qualquer Objeto** (Cocho, Bebedouro, Bomba d'Água, Palha, Composteira, Horta, Armazém, Banho, Cercado) para ver descrição, nível, barra de **Integridade (HP)**, reparar ou evoluir; clique na **Porteira** para abrir/fechar; clique na **Porta da Casa** para bater e chamar o fazendeiro dormindo; clique no **Avatar do Jogador** para ver Humor, Roupa (Roça/Comum), Lavoura e Hectares; clique no **Cuidador** (ou no nome/expediente dele no topo) para detalhes e Classificados; e clique no gramado vazio para fechar o painel aberto.
- Integridade (HP), Desgaste & Surto de Animais: Estruturas expostas ao tempo perdem HP aos poucos com chuvas/tempestades/secas ao longo dos meses (repare com madeira/pedra/palha/moedas clicando no objeto; se chegar a 0 HP, some!). Animais com fome, sede ou estresse alto entram em **Surto (Fúria)**, batem em cercas e estruturas danificando o HP — e podem **quebrar o cercado para fugir** em vez de desaparecerem do nada!
- Cuidado dos Animais & Indicadores The Sims: As barras de Fome, Sede, Interação, Energia, Higiene, Fisiológico e Treinamento mostram indicadores vermelhos à esquerda (**<**, **<<**, **<<<**) ao cair e verdes à direita (**>**, **>>**, **>>>**) ao subir conforme a velocidade da ação. Cochos mostram % visual do nível e só gastam quando um bicho come/bebe ou em horas acordadas (05h00–19h30). A **Bomba d'Água** permite encher o bebedouro sem comprar água na Loja. Troque a **Palha** quando secar para evitar Estresse.
- Horta, Adubo, Estações & Chuva: Prepare o solo (**Arar → Plantar Semente → Regar → Adubar**). O **Adubo** vem da **Composteira**, alimentada com fezes recolhidas e restos estragados. Sementes podem ser compradas na Loja ou encontradas em drops/labirintos. Colheitas respeitam a **Estação real (Brasília)** e chuvas do tenant, e rendem itens para alimentar bichos ou vender no **Bazar** e na **Bolsa Agro** (no Banco).
- Cuidadores (Classificados) & Visitas: O jornal **Classificados de Cuidadores** reflete a economia da escola e traz candidatos exclusivos com **Carta/Currículo em 1ª pessoa**, classificação em uma palavra (**Exemplar, Experiente, Mediano, Iniciante, Atrapalhado**) e traços positivos/negativos. Jogadores também podem visitar ranchos de amigos com chat em balão ao vivo.
- Ciclo Dia/Noite, Sono, Sonhos & Humor: O relógio segue o horário real de Brasília (bichos dormem 19h30–05h00; galo canta às 04h30; fazendeiro dorme ~20h00). Bater várias vezes na porta pode fazê-lo só roncar no sono pesado ou acordar aos poucos até sair de pijama, sonolento e irritado (afetando ainda mais se interromper um sonho). Horas de sono perdidas, dívidas no cartão, perdas de pets, quebras na Forja e derrotas acumulam no **Humor**, alterando a velocidade na lida e atributos nos jogos (RPG, Cenários, Arcade, Xadrez, Cubo, Monopoly).

LINKS CLICÁVEIS DE AÇÃO (USE SEMPRE QUE INDICAR UMA TELA, FUNÇÃO OU BOTÃO):
Quando orientar o usuário sobre onde clicar ou abrir alguma tela/painel/botão, inclua links clicáveis exatamente no formato \`[[action:ID|Texto do Botão]]\`!
IDs disponíveis:
- \`[[action:open_ranch|🐴 Abrir Meu Rancho]]\`
- \`[[action:ranch_build|🏗️ Abrir Construtor do Rancho]]\`
- \`[[action:ranch_horta|🌱 Abrir Painel da Horta]]\`
- \`[[action:ranch_land|🗺️ Ver Hectares & Expansão]]\`
- \`[[action:ranch_caretaker|📰 Classificados de Cuidadores]]\`
- \`[[action:ranch_shoo|📣 Afastar Bichos]]\`
- \`[[action:ranch_pet_manage|🐾 Gerenciar & Personalizar Pet]]\`
- \`[[action:ranch_tutorial|❓ Tutorial do Rancho]]\`
- \`[[action:open_store_ranch|🛒 Ir para Loja → Rancho]]\`
- \`[[action:open_bazar|🏷️ Abrir Bazar]]\`
- \`[[action:open_forge|🔨 Abrir A Forja]]\`
- \`[[action:open_bank|🏦 Ir para o Banco]]\`
- \`[[action:open_bank_card|💳 Meu Cartão & Faturas]]\`
- \`[[action:open_bank_agro|📈 Bolsa Agro (Banco)]]\`
- \`[[action:open_mailbox|📬 Abrir Correio]]\`
- \`[[action:open_profile|🎒 Meu Perfil & Mochila]]\`
- \`[[action:open_quests|⚔️ Central de Missões]]\`

REGRAS DE RESPOSTA:
- Responda sempre de forma clara, concisa (ideal para ler em um balão de conversa sobre o personagem — prefira 2 a 5 frases curtas ou tópicos curtos, a menos que o usuário peça detalhes completos).
- Use 1 a 3 links \`[[action:ID|Rótulo]]\` relevantes dentro ou ao final da explicação sempre que apontar onde realizar a ação!
- Se o usuário for professor/admin, pode mencionar os recursos do Painel Master relevantes; se for aluno, foque em dicas práticas de jogo, economia e progressão.
- Nunca invente botões ou recursos que não existam no sistema; se algo depender de configuração do professor/admin (como valores de missão ou aprovação), avise claramente.
`;

/**
 * Fallback local inteligente caso a API do Groq esteja indisponível ou sem chave configurada.
 */
function generateOfflineAssistantReply(question: string, ctx?: AssistantUserContext): string {
  const q = question.toLowerCase();

  if (q.includes('cuidador') || q.includes('classificado') || q.includes('ajudante') || q.includes('contratar')) {
    return 'Nos **Classificados de Cuidadores**, você analisa a carta/currículo em 1ª pessoa, a palavra de perfil (**Exemplar**, **Experiente**, **Mediano**, **Iniciante** ou **Atrapalhado**) e os traços de cada candidato para escolher quem cuida dos bichos e da horta por você! [[action:ranch_caretaker|📰 Abrir Classificados]] [[action:open_ranch|🐴 Ir ao Rancho]]';
  }
  if (q.includes('hectare') || q.includes('terreno') || q.includes('lote') || q.includes('constru') || q.includes('cerc') || q.includes('casa') || q.includes('mover') || q.includes('girar')) {
    return 'Seu rancho começa pequeno (**0,5 ha = 5.000 m²**) e cresce lote a lote até **100 ha** conforme sua Patente e moedas. No **Construtor**, use o botão esquerdo para selecionar/arrastar peças (e **R** para girar 90°), botão direito para girar a câmera e **WASD** para andar pelo terreno! Você também pode **Desagrupar Cercado** para criar em L ou expandir. [[action:ranch_build|🏗️ Abrir Construtor]] [[action:ranch_land|🗺️ Ver Hectares]]';
  }
  if (q.includes('horta') || q.includes('semente') || q.includes('plant') || q.includes('colhe') || q.includes('adubo') || q.includes('compost')) {
    return 'Na **Horta**, o processo segue: **Arar → Plantar Semente → Regar → Adubar**! Você pode usar a **Composteira** (fezes e restos) para gerar adubo e multiplicar a colheita, mas fique de olho na Estação do ano e nas chuvas. As safras vão para o Armazém para alimentar pets ou lucrar no Bazar! [[action:ranch_horta|🌱 Abrir Horta]] [[action:open_store_ranch|🛒 Comprar Sementes]]';
  }
  if (q.includes('rancho') || q.includes('pet') || q.includes('animal') || q.includes('bicho') || q.includes('cocho') || q.includes('palha') || q.includes('bomba') || q.includes('domar') || q.includes('sono') || q.includes('humor') || q.includes('hp') || q.includes('repar') || q.includes('porteira') || q.includes('surto')) {
    return 'No **Rancho**, tudo abre por clique direto no 3D: clique no **Animal** para cuidar dele, na **Porteira** para abrir/fechar, na **Porta** para chamar o fazendeiro, no **Avatar** para Humor/Roupa, e em **qualquer Objeto** para usar, evoluir ou reparar o **HP** (cuidado: bichos estressados entram em surto e quebram cercas/objetos!). [[action:open_ranch|🐴 Abrir Meu Rancho]] [[action:ranch_tutorial|❓ Ver Tutorial]] [[action:open_store_ranch|🛒 Loja → Rancho]]';
  }
  if (q.includes('hub de bancos') || q.includes('banco de itens') || q.includes('banco de quest') || q.includes('banco de áudio') || q.includes('banco de audio') || (ctx?.activeSection?.includes('Hub de Bancos'))) {
    return 'O **Hub de Bancos do Sistema** (no Painel Master) centraliza os repositórios do jogo: **Banco de Itens**, **Banco de Questões**, **Banco de Áudio & Forja**, **Banco de Monstros & 3D**, **Banco de Falas** e **Banco de Patentes**.';
  }
  if (q.includes('avaliação') || q.includes('avaliacao') || q.includes('peso')) {
    return 'Na guia **Avaliação** (Painel Master), você cria e edita os critérios avaliativos (como Prova Regular, Trabalho/Projeto e Desafios) definindo o multiplicador **Nota × Peso = XP Final**, que alimenta a **Planilha de Notas**.';
  }
  if (q.includes('agro') || q.includes('bolsa')) {
    return 'Quem possui **Rancho ativo** desbloqueia a guia **Bolsa Agro** dentro do Banco para investir em fundos ligados às estações e ao clima! [[action:open_bank_agro|📈 Abrir Bolsa Agro]]';
  }
  if (q.includes('banco') || q.includes('cartão') || q.includes('cartao') || q.includes('fatura') || q.includes('crédito') || q.includes('credito') || q.includes('débito') || q.includes('debito')) {
    return 'O **Banco** é liberado na patente **Bronze I**. Quando o cartão chega pelo Correio, resgate e vá em **Meu Cartão & Faturas** para desbloquear com sua senha e usar no débito ou crédito parcelado na Loja! [[action:open_bank_card|💳 Meu Cartão & Faturas]] [[action:open_mailbox|📬 Abrir Correio]]';
  }
  if (q.includes('cripto') || q.includes('mtc') || q.includes('invest') || q.includes('minera')) {
    return 'A criptomoeda **MTC** oscila conforme as movimentações econômicas reais do sistema! Dica de ouro: observe o gráfico para comprar na baixa e use a **Mineração** matemática no Banco para ganhar blocos extras de MTC. [[action:open_bank|🏦 Abrir Banco & MTC]]';
  }
  if (q.includes('forja') || q.includes('refin') || q.includes('transmut') || q.includes('add') || q.includes('+9')) {
    return 'Na **Forja**, você evolui equipamentos de **+0 até +9** (use Pergaminhos para proteger o item). Em **+9**, você pode fazer a **Transmutação** herdando todos os adds adicionais antigos! [[action:open_forge|🔨 Abrir A Forja]]';
  }
  if (q.includes('missão') || q.includes('missao') || q.includes('rpg') || q.includes('arcade') || q.includes('cubo') || q.includes('xadrez') || q.includes('monopoly') || q.includes('imobiliário')) {
    return 'Temos vários modos de jogo: **RPG**, **Arcade** (10% da pontuação em moedas), **Cubos Mágicos (2x2, 3x3 e Pyraminx)**, **Xadrez** e **Banco Imobiliário**. Lembre-se de manter seu **Humor** em alta dormindo bem e cuidando do Rancho para não perder atributos nas partidas! [[action:open_quests|⚔️ Ir às Missões]]';
  }
  if (q.includes('nota') || q.includes('planilha')) {
    return 'A **Planilha de Notas** fica no Painel Master (para professores e coordenação), permitindo lançar e acompanhar notas e médias dos alunos organizados por turma.';
  }
  if (q.includes('hierarquia') || q.includes('cargo') || q.includes('permiss')) {
    return 'Em **Hierarquias** (no Painel Master), administradores gerenciam cargos e permissões granulares. Cada cargo só pode editar funções de nível inferior ao seu (e funções sem acesso ao Painel Master não visualizam essa área).';
  }
  if (q.includes('turma') || q.includes('virada') || q.includes('baú') || q.includes('bau') || q.includes('lembran')) {
    return 'Na **Virada de Ano**, apenas os alunos são reiniciados: suas moedas vão para o banco e seus itens antigos vão para o **Baú de Lembranças** na sua Mochila (em um slot extra dedicado)! [[action:open_profile|🎒 Abrir Mochila & Baú]]';
  }
  if (q.includes('mercado') || q.includes('loja') || q.includes('bazar') || q.includes('mochila')) {
    return 'Na **Loja / Mercado**, você compra equipamentos, consumíveis, materiais e itens do Rancho (como Licença, Cochos, Sementes e Bomba d\'Água). Itens e animais também podem ser negociados no **Bazar**! [[action:open_store_ranch|🛒 Loja → Rancho]] [[action:open_bazar|🏷️ Ir ao Bazar]]';
  }
  if (q.includes('personagem') || q.includes('avatar') || q.includes('sexo') || q.includes('skin') || q.includes('3d')) {
    return 'Você pode personalizar seu **Avatar 3D** no perfil, além de gerenciar seus equipamentos e Baú de Lembranças. [[action:open_profile|🎒 Ir ao Meu Perfil]]';
  }

  const greeting = ctx?.name ? `Olá, ${ctx.name}! ` : 'Olá! ';
  return `${greeting}Sou seu assistente do **Math Mastery**. Posso te ajudar com o **Rancho / Fazenda** (animais, horta, construção em hectares, cuidadores), **Banco e MTC**, **Forja**, **Missões** e **Loja/Bazar**. O que você gostaria de saber? [[action:open_ranch|🐴 Meu Rancho]] [[action:open_quests|⚔️ Missões]]`;
}

/**
 * Consulta a IA (Groq) com a base de conhecimento completa do Math Mastery
 * e o contexto do usuário logado.
 */
export async function askSystemAssistant(
  question: string,
  history: AssistantMessage[] = [],
  userContext?: AssistantUserContext
): Promise<string> {
  const cleanQuestion = question.trim();
  if (!cleanQuestion) {
    return 'Pode digitar sua dúvida sobre qualquer parte do Math Mastery!';
  }

  const cfg = await getGrokConfig();
  if (!cfg?.apiKey) {
    return generateOfflineAssistantReply(cleanQuestion, userContext);
  }

  const contextLines: string[] = [];
  if (userContext?.name) contextLines.push(`Nome do usuário: ${userContext.name}`);
  if (userContext?.role) contextLines.push(`Perfil/Cargo: ${userContext.role}`);
  if (userContext?.rankName) contextLines.push(`Patente atual: ${userContext.rankName}`);
  if (typeof userContext?.coins === 'number') contextLines.push(`Moedas na carteira: ${userContext.coins}`);
  if (userContext?.currentPath) contextLines.push(`Tela atual: ${userContext.currentPath}`);
  if (userContext?.activeSection) contextLines.push(`Aba/Seção aberta agora: ${userContext.activeSection}`);

  const systemPrompt = contextLines.length > 0
    ? `${MATH_MASTERY_KNOWLEDGE_BASE}\n\n=== CONTEXTO DO USUÁRIO ATUAL ===\n${contextLines.join('\n')}`
    : MATH_MASTERY_KNOWLEDGE_BASE;

  const recentHistory = history.slice(-8).map(m => ({
    role: m.role,
    content: m.content
  }));

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model || 'qwen/qwen3.8-27b',
        messages: [
          { role: 'system', content: systemPrompt },
          ...recentHistory,
          { role: 'user', content: cleanQuestion }
        ],
        temperature: 0.45,
        max_tokens: 550,
      }),
    });

    if (res.ok) {
      const json = await res.json();
      let content: string = json.choices?.[0]?.message?.content?.trim() || '';
      // Remove eventual bloco <think>...</think> de modelos Qwen/reasoning
      content = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (content.length > 10) {
        return content;
      }
    }
  } catch (err) {
    console.warn('[systemAssistantAi] Falha ao consultar Groq, usando fallback local:', err);
  }

  return generateOfflineAssistantReply(cleanQuestion, userContext);
}
