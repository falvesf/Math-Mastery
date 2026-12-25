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
- Pets & Rancho (Passo a Passo para Domar): 1) Comprar e usar a **Licença do Rancho** na Loja Oficial; 2) Instalar no Rancho (**Meu Perfil → Meu Rancho**) os 3 itens básicos: **Cocho de Comida (food_trough)**, **Bebedouro (water_trough)** e **Palha (hay)**; 3) Comprar a **Ração favorita (pet_feed)** na Loja (guia Rancho); 4) No cenário 3D, aproximar-se do animal com balão **💭** e dar a ração (45% de chance de aceitar e começar a seguir); 5) Conduzir o animal até o **círculo amarelo** no mapa para enviá-lo ao Rancho, onde o jogador cuida das barras (fome, sede, interação) e equipa como Companheiro (equipado, as barras não caem).
- Solicitações: Aprovação ou recusa de cadastros pendentes de alunos e professores.
- Guias Favoritas: As abas do Painel Master ficam em ordem alfabética, e cada usuário pode favoritar (estrela) as guias mais usadas para fixá-las no início (salvo nas preferências do usuário).

REGRAS DE RESPOSTA:
- Responda sempre de forma clara, concisa (ideal para ler em um balão de conversa sobre o personagem — prefira 2 a 5 frases curtas ou tópicos curtos, a menos que o usuário peça detalhes completos).
- Se o usuário for professor/admin, pode mencionar os recursos do Painel Master relevantes; se for aluno, foque em dicas práticas de jogo, economia e progressão.
- Nunca invente botões ou recursos que não existam no sistema; se algo depender de configuração do professor/admin (como valores de missão ou aprovação), avise claramente.
`;

/**
 * Fallback local inteligente caso a API do Groq esteja indisponível ou sem chave configurada.
 */
function generateOfflineAssistantReply(question: string, ctx?: AssistantUserContext): string {
  const q = question.toLowerCase();

  if (q.includes('hub de bancos') || q.includes('banco de itens') || q.includes('banco de quest') || q.includes('banco de áudio') || q.includes('banco de audio') || (ctx?.activeSection?.includes('Hub de Bancos'))) {
    return 'O **Hub de Bancos do Sistema** (no Painel Master) centraliza os repositórios do jogo: **Banco de Itens**, **Banco de Questões**, **Banco de Áudio & Forja**, **Banco de Monstros & 3D**, **Banco de Falas** e **Banco de Patentes**.';
  }
  if (q.includes('avaliação') || q.includes('avaliacao') || q.includes('peso')) {
    return 'Na guia **Avaliação** (Painel Master), você cria e edita os critérios avaliativos (como Prova Regular, Trabalho/Projeto e Desafios) definindo o multiplicador **Nota × Peso = XP Final**, que alimenta a **Planilha de Notas**.';
  }
  if (q.includes('banco') || q.includes('cartão') || q.includes('cartao') || q.includes('fatura') || q.includes('crédito') || q.includes('credito') || q.includes('débito') || q.includes('debito')) {
    return 'O **Banco** é liberado na patente **Bronze I**. Lá você acompanha saldo, extrato, criptomoeda MTC e seu **Cartão**! Quando o cartão fica disponível, ele leva 1 dia para ser emitido e chega pelo **Correio** bloqueado; após resgatar, vá em **Banco → Meu Cartão & Faturas** e digite sua senha para desbloquear e usar no débito ou crédito parcelado na Loja.';
  }
  if (q.includes('cripto') || q.includes('mtc') || q.includes('invest') || q.includes('minera')) {
    return 'A criptomoeda **MTC** oscila conforme as movimentações econômicas reais do sistema! Dica de ouro: observe o gráfico para comprar na baixa, faça reservas estáveis para subir seu nível de conta/cartão e use a **Mineração** matemática no Banco para ganhar blocos extras de MTC.';
  }
  if (q.includes('forja') || q.includes('refin') || q.includes('transmut') || q.includes('add') || q.includes('+9')) {
    return 'Na **Forja**, você evolui equipamentos de **+0 até +9** (use Pergaminhos para proteger o item). Quando um item chega a **+9**, você pode fazer a **Transmutação** para um equipamento superior: todos os **adds adicionais** do item antigo são herdados e somados aos adds fixos da nova arma!';
  }
  if (q.includes('missão') || q.includes('missao') || q.includes('rpg') || q.includes('arcade') || q.includes('cubo') || q.includes('xadrez') || q.includes('monopoly') || q.includes('imobiliário')) {
    return 'Temos vários modos de jogo: **RPG** (batalhas por turnos com drops e XP), **Arcade** (dá **10% da pontuação** em moedas ao zerar), **Cubos Mágicos (2x2, 3x3 e Pyraminx)**, **Xadrez** e **Banco Imobiliário** (que premia patrimônio + moedas ao vencer e salva seu progresso automaticamente). Todas as vitórias e derrotas ficam nas suas estatísticas!';
  }
  if (q.includes('nota') || q.includes('planilha')) {
    return 'A **Planilha de Notas** fica no Painel Master (para professores e coordenação), permitindo lançar e acompanhar notas e médias dos alunos organizados por turma.';
  }
  if (q.includes('hierarquia') || q.includes('cargo') || q.includes('permiss')) {
    return 'Em **Hierarquias** (no Painel Master), administradores gerenciam cargos e permissões granulares. Cada cargo só pode editar funções de nível inferior ao seu (e funções sem acesso ao Painel Master não visualizam essa área).';
  }
  if (q.includes('turma') || q.includes('virada') || q.includes('baú') || q.includes('bau') || q.includes('lembran')) {
    return 'As **Turmas** possuem cores/escudos próprios e alternância rápida entre turmas da mesma série (A ↔ B) no painel admin. Na **Virada de Ano**, apenas os alunos são reiniciados: suas moedas vão para o banco e seus itens antigos vão para o **Baú de Lembranças** na mochila (em um slot extra dedicado)!';
  }
  if (q.includes('mercado') || q.includes('loja') || q.includes('bazar') || q.includes('mochila')) {
    return 'Na **Loja / Mercado**, você compra equipamentos, consumíveis, materiais e skins usando moedas da carteira ou o **Cartão do Banco** (a partir de Bronze I). Itens sobrando podem ser negociados no **Bazar**, e sua **Mochila** ganha mais slots conforme sua patente e itens com Fortitude!';
  }
  if (q.includes('personagem') || q.includes('avatar') || q.includes('sexo') || q.includes('skin') || q.includes('3d')) {
    return 'Você pode personalizar seu **Avatar 3D** (cabelo, roupas, acessórios, gênero/troca de sexo e skins) no perfil. Administradores também gerenciam **Entidades 3D / Moldes 3D (.glb)**, **Falas** e **Solicitações** de aprovação no Painel Master.';
  }

  const greeting = ctx?.name ? `Olá, ${ctx.name}! ` : 'Olá! ';
  return `${greeting}Sou seu assistente do **Math Mastery**. Posso te ajudar com **Banco e Cartões**, **MTC e investimentos**, **Forja e Transmutação**, **Missões (RPG, Arcade, Cubos, Xadrez, Monopoly)**, **Mercado/Bazar**, **Mochila**, **Correio**, **Turmas**, **Planilha de Notas**, **Hierarquias** e **Entidades 3D**. O que você gostaria de saber?`;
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
