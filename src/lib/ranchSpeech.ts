export interface SpeechPetRef {
  name?: string | null;
  hasCustomName?: boolean;
  gender?: 'male' | 'female';
}

export function petGenderTerms(pet?: SpeechPetRef | null) {
  const isF = pet?.gender === 'female';
  const hasCustom = Boolean(pet?.hasCustomName && pet?.name && pet.name.trim());
  const custom = hasCustom ? pet!.name!.trim() : '';
  return {
    isFemale: isF,
    hasCustomName: hasCustom,
    // Nome próprio quando batizado; caso contrário, termo genérico respeitando gênero
    callName: hasCustom ? custom : (isF ? 'amiguinha' : 'amiguinho'),
    subjectWithArticle: hasCustom ? `${isF ? 'a' : 'o'} ${custom}` : (isF ? 'essa amiguinha' : 'esse amigão'),
    ofTarget: hasCustom ? `${isF ? 'da' : 'do'} ${custom}` : (isF ? 'dela' : 'dele'),
    toTarget: hasCustom ? `${isF ? 'pra' : 'pro'} ${custom}` : (isF ? 'pra você, amiguinha' : 'pra você, amigão'),
    pronoun: isF ? 'ela' : 'ele',
    cuteAdj: isF ? 'fofinha' : 'fofinho',
    smartAdj: isF ? 'esperta' : 'esperto',
    littleAdj: isF ? 'pequena' : 'pequeno',
  };
}

export function pickFarmerGreeting(livingPets: SpeechPetRef[], hasRoosterLive: boolean, afterWake: boolean): string {
  const cnt = livingPets.length;
  if (cnt === 0) {
    return hasRoosterLive && afterWake ? 'Bom dia! O galo já cantou! 🐓☀️' : 'Bom dia! Dia lindo no rancho! ☀️';
  }
  if (cnt === 1) {
    const t = petGenderTerms(livingPets[0]);
    if (hasRoosterLive && afterWake) {
      return `Bom dia! O galo cantou, hora de cuidar ${t.ofTarget}! 🐓☀️`;
    }
    return `Bom dia! Hora de cuidar ${t.ofTarget}! ☀️`;
  }
  return hasRoosterLive && afterWake
    ? 'Bom dia! O galo cantou, bora cuidar dos bichos! 🐓☀️'
    : 'Bom dia! Hora de cuidar dos bichos! ☀️';
}

export function pickFarmerWatchPhrase(livingPets: SpeechPetRef[]): string {
  if (livingPets.length === 0) return 'Cafezinho olhando o rancho ☕🌿';
  if (livingPets.length === 1) {
    const t = petGenderTerms(livingPets[0]);
    return `Cafezinho olhando ${t.subjectWithArticle} ☕💚`;
  }
  return 'Cafezinho olhando os bichos ☕💚';
}

export function pickFarmerAffectionLine(pet: SpeechPetRef, isSleepingHours: boolean, visitorName?: string | null): string {
  const t = petGenderTerms(pet);
  if (visitorName) {
    const pool = [
      `Bem-vindo, ${visitorName}! 🤠`,
      `Olha como ${t.pronoun} é ${t.smartAdj}!`,
      'Fique à vontade no rancho! 💚',
    ];
    return pool[Math.floor(Math.random() * pool.length)];
  }
  if (isSleepingHours) {
    const pool = [
      `Boa noite, ${t.callName}! 🌙`,
      `Dorme bem, ${t.callName}! 💤`,
    ];
    return pool[Math.floor(Math.random() * pool.length)];
  }
  const pool = [
    `Que ${t.cuteAdj}! 💚`,
    `Carinho ${t.toTarget}! 💚`,
    `Estou aqui, ${t.callName}! 🐾`,
    `Você é demais, ${t.callName}! 🐾`,
  ];
  return pool[Math.floor(Math.random() * pool.length)];
}

export type CaretakerPersonalityKind = 'culto' | 'simples' | 'alegre' | 'recatado' | 'piadista' | 'resmungao';

export function pickCaretakerMorningLine(
  livingPets: SpeechPetRef[],
  isLate: boolean,
  personality: CaretakerPersonalityKind = 'simples',
  gender: 'male' | 'female' = 'male'
): string {
  const cnt = livingPets.length;
  const one = cnt === 1 ? petGenderTerms(livingPets[0]) : null;
  const oa = gender === 'female' ? 'a' : 'o';
  if (isLate) {
    switch (personality) {
      case 'culto': return 'Peço desculpas pelo breve atraso desta manhã. Já estou iniciando os trabalhos.';
      case 'simples': return 'Vixe, atrasei um tiquim hoje, mais já cheguei na lida! 😅';
      case 'alegre': return 'Bom diaaa!! Corri igual foguete pra chegar logo!! 😅☀️';
      case 'recatado': return `Desculpe o atraso... já vou começar quietinh${oa}.`;
      case 'piadista': return 'O galo botou no soneca hoje, chefia! Cheguei! 😂';
      case 'resmungao': return 'Trânsito na porteira logo cedo... tô aqui, né.';
    }
  }
  switch (personality) {
    case 'culto':
      return one ? `Bom dia. Já estou a postos para cuidar ${one.ofTarget} com atenção. ☀️` : 'Bom dia. Tudo organizado para o manejo de hoje. ☀️';
    case 'simples':
      return one ? `Bão dia! Vô lá oiá ${one.subjectWithArticle} logo cedo! ☀️` : 'Bão dia! Bora trabaiá e oiá os bicho tudo! ☀️';
    case 'alegre':
      return one ? `Bom diaaa!! Que alegria cuidar ${one.ofTarget} hoje!! ✨☀️` : 'Bom diaaa!! Mais um dia maravilhoso no rancho!! 🌟☀️';
    case 'recatado':
      return one ? `Bom dia... com licença, vou cuidar ${one.ofTarget}.` : 'Bom dia... já cheguei e vou começar o serviço.';
    case 'piadista':
      return one ? `Acorda ${one.callName}, que o serviço não paga boleto! 😂☀️` : 'Bom dia turma! O café já acabou ou ainda sobra pro peão? ☕😄';
    case 'resmungao':
      return one ? `Já de pé... vamos ver como está ${one.subjectWithArticle}.` : 'Mais um dia longo no curral... vamos lá então.';
  }
}

export function pickCaretakerNightLine(
  livingPets: SpeechPetRef[],
  isLate: boolean,
  personality: CaretakerPersonalityKind = 'simples',
  gender: 'male' | 'female' = 'male'
): string {
  const one = livingPets.length === 1 ? petGenderTerms(livingPets[0]) : null;
  const oa = gender === 'female' ? 'a' : 'o';
  if (isLate) {
    switch (personality) {
      case 'culto': return 'Preciso encerrar meu expediente um pouco mais cedo hoje. Até breve. 👋';
      case 'simples': return 'Vô indo mais cedo hoje, patrão! Inté amanhã! 👋';
      case 'alegre': return 'Indo mais cedo hoje, mas amanhã tô de volta com tudo! 👋✨';
      case 'recatado': return 'Com licença... preciso sair um pouco antes hoje. 👋';
      case 'piadista': return 'Bati o ponto e saí de fininho! Até amanhã, chefe! 👋😄';
      case 'resmungao': return `Chega por hoje, tô exaust${oa}. Fui! 👋`;
    }
  }
  switch (personality) {
    case 'culto':
      return one ? `${one.hasCustomName ? one.callName : 'O animal'} já está descansando. Tenha uma boa noite. 🌙` : 'Animais recolhidos para o descanso noturno. Até amanhã. 🌙';
    case 'simples':
      return one ? `Uai, ${one.hasCustomName ? one.callName : 'u bichim'} já drumiu! Inté amanhã, gente! 🌙` : 'Os bicho tudo drumindo já! Vô pra casa, inté! 🌙';
    case 'alegre':
      return one ? `Bons sonhos, ${one.hasCustomName ? one.callName : 'fofura'}!! Até amanhã!! 🌙✨` : 'Bichinhos dormindo em paz! Até amanhã, pessoal!! 🌙💖';
    case 'recatado':
      return 'Já estão dormindo... boa noite e até amanhã. 🌙';
    case 'piadista':
      return 'Fechando a boate rural porque a bicharada já roncou! 🌙😂';
    case 'resmungao':
      return 'Finalmente foram dormir. Até amanhã... se eu aguentar voltar. 🌙';
  }
}

export function pickCaretakerTaskLine(
  task: 'clean_poop' | 'refill_food' | 'fetch_water_pump' | 'fetch_water_store' | 'feed_pet' | 'water_pet' | 'bath_pet' | 'interact_pet' | 'harvest_crop' | 'clear_spoiled' | 'tidy_hay' | 'water_crop' | 'idle' | 'forgot' | 'greet' | 'arriving_horizon',
  personality: CaretakerPersonalityKind = 'simples',
  targetLabel = '',
  gender: 'male' | 'female' = 'male'
): string {
  const oa = gender === 'female' ? 'a' : 'o';
  switch (personality) {
    case 'culto': {
      const m: Record<string, string> = {
        clean_poop: 'Fazendo a limpeza completa do curral. 🧹',
        refill_food: 'Reabastecendo o cocho com ração fresca. 🍽️',
        fetch_water_pump: 'Bombeando água limpa para os animais. 🚰',
        fetch_water_store: 'Buscando reposição de água na loja. 🏪',
        feed_pet: `Alimentando ${targetLabel} com o devido cuidado. 🍖`,
        water_pet: `Levando água limpa ${targetLabel}. 💧`,
        bath_pet: `Dando um banho caprichado em ${targetLabel}. 🛁`,
        interact_pet: `Dando atenção e carinho para ${targetLabel}. 💛`,
        harvest_crop: `Realizando a colheita de ${targetLabel}. 🧺`,
        clear_spoiled: 'Retirando o que estragou para manter a horta saudável. ♻️',
        tidy_hay: 'Organizando a cama de palha dos animais. 🌾',
        water_crop: `Irrigando o canteiro ${targetLabel}. 🌱`,
        idle: 'Tudo verificado e em ordem no rancho. ✅',
        forgot: 'Com licença... acabei perdendo a concentração por um momento. 🤔',
        greet: `Muito prazer, sou ${targetLabel}. Conte com meu trabalho. 🤝`,
        arriving_horizon: 'Apresentando-me ao trabalho conforme combinado. 📰',
      };
      return m[task] || m.idle;
    }
    case 'simples': {
      const m: Record<string, string> = {
        clean_poop: 'Eita, lá vai eu tirá os cocô du chão! 🧹',
        refill_food: 'Bora incher esse côcho prus bicho num passá fomi! 🍽️',
        fetch_water_pump: 'Puxando água fresquinha na bomba! 🚰',
        fetch_water_store: 'Correndo lá na venda buscá água! 🏪',
        feed_pet: `Ô ${targetLabel}, vem cumê cumigo! 🍖`,
        water_pet: `Vem bebê uma aguinha, ${targetLabel}! 💧`,
        bath_pet: `Hora du banho, ${targetLabel}, fica quetim! 🛁`,
        interact_pet: `Oiá qui lindeza qui é ${targetLabel}! 💛`,
        harvest_crop: `Óia quanta coisa boa pra cuiê (${targetLabel})! 🧺`,
        clear_spoiled: 'Ihh, estragô tudo aqui... vô limpá! 🧹',
        tidy_hay: 'Afofando a paia prus bicho drumi macio! 🌾',
        water_crop: `Jugando água nu ${targetLabel} pra crecê bunito! 🌱`,
        idle: 'Tudo sussegado por aqui hoje, patrão! ✅',
        forgot: 'Uai... u qui mesmo qui eu ia fazê? Esquici! 🤯',
        greet: `Opa! Eu sô ${targetLabel}, muito prazê! 🤝`,
        arriving_horizon: 'Vindo da cidade pro serviço! 📰🚶',
      };
      return m[task] || m.idle;
    }
    case 'alegre': {
      const m: Record<string, string> = {
        clean_poop: 'Curral limpinho em 3, 2, 1!! 🧹✨',
        refill_food: 'Comida gostosa chegando no cocho!! 🍽️🎉',
        fetch_water_pump: 'Água fresquinha na bomba, que beleza!! 🚰💙',
        fetch_water_store: 'Indo buscar água na loja com energia total!! 🏪✨',
        feed_pet: `Hora do lanchinho especial pra ${targetLabel}!! 🍖😄`,
        water_pet: `Água geladinha pra ${targetLabel}!! 💧✨`,
        bath_pet: `Banho de espuma divertido pra ${targetLabel}!! 🛁🫧`,
        interact_pet: `Abraço e carinho de montão pra ${targetLabel}!! 💖🐾`,
        harvest_crop: `Ebaa!! Hora de colher ${targetLabel}!! 🧺🌟`,
        clear_spoiled: 'Bora deixar esse canteiro novinho em folha! 🧹✨',
        tidy_hay: 'Palha fofinha e cheirosa chegando!! 🌾💛',
        water_crop: `Regando ${targetLabel} pra ficar lindão!! 🌱💧`,
        idle: 'Tudo brilhando e feliz por aqui!! ✅🌟',
        forgot: 'Hihi, me distraí com tanta beleza! O que era mesmo? 😅',
        greet: `Oiêê!! Eu sou ${targetLabel}, que felicidade!! 🤗`,
        arriving_horizon: `Chegando super animad${oa} pro trabalho!! 📰🏃`,
      };
      return m[task] || m.idle;
    }
    case 'recatado': {
      const m: Record<string, string> = {
        clean_poop: 'Limpando devagarinho aqui... 🧹',
        refill_food: 'Colocando comida no cocho sem fazer barulho... 🍽️',
        fetch_water_pump: 'Pegando água ali na bomba... 🚰',
        fetch_water_store: 'Vou buscar água rapidinho na loja... 🏪',
        feed_pet: `Aqui está sua comidinha, ${targetLabel}... 🍖`,
        water_pet: `Vamos beber água quietinhos, ${targetLabel}... 💧`,
        bath_pet: `Com licença, vou dar banho em ${targetLabel}... 🛁`,
        interact_pet: `Fazendo um carinho calmo em ${targetLabel}... 💚`,
        harvest_crop: `Colhendo ${targetLabel} com cuidado... 🧺`,
        clear_spoiled: 'Retirando o que estragou sem tumulto... 🧹',
        tidy_hay: 'Arrumando a palha devagar... 🌾',
        water_crop: `Regando ${targetLabel} em silêncio... 🌱`,
        idle: 'Tudo calmo e em ordem... ✅',
        forgot: 'Ah... acho que esqueci o que estava fazendo... 😳',
        greet: `Olá... meu nome é ${targetLabel}, muito prazer. 🤝`,
        arriving_horizon: 'Chegando devagarinho pelo caminho... 🚶',
      };
      return m[task] || m.idle;
    }
    case 'piadista': {
      const m: Record<string, string> = {
        clean_poop: 'Serviço de patrão? Não, serviço de pá mesmo! 😂🧹',
        refill_food: 'Restaurante do Rancho aberto, sirvam-se! 🍽️😄',
        fetch_water_pump: 'Malhando o bíceps aqui na bomba! 💪🚰',
        fetch_water_store: 'Delivery de balde saindo da Loja! 🏪😂',
        feed_pet: `Menu degustação chegando pra ${targetLabel}! 🍖😎`,
        water_pet: `Drink sem gelo pra ${targetLabel}! 💧😂`,
        bath_pet: `Spa de luxo e bolhas pra ${targetLabel}! 🛁🤣`,
        interact_pet: `Contando uma piada pra ${targetLabel}! 😜💛`,
        harvest_crop: `Colhendo o lucro da firma (${targetLabel})! 🧺🤑`,
        clear_spoiled: 'Esse pé aqui já passou da validade faz tempo! 😂🧹',
        tidy_hay: 'Arrumando o colchão 5 estrelas! 🌾😎',
        water_crop: `Dando um gole d'água pra ${targetLabel}! 🌱😂`,
        idle: 'Tudo nos trinques! Merecia aumento, hein? 😂✅',
        forgot: 'Ih, deu tela azul no meu cérebro agora! 🤯😂',
        greet: `E aí chefe! ${targetLabel} na área! 😎🤝`,
        arriving_horizon: 'Chegando igual entrega expressa! 📰😂',
      };
      return m[task] || m.idle;
    }
    case 'resmungao': {
      const m: Record<string, string> = {
        clean_poop: 'Aff, de novo sujeira pra todo lado... 😒🧹',
        refill_food: 'Carregando comida pesada pra esse cocho... 🍽️😮‍💨',
        fetch_water_pump: 'Essa bomba dura enferruja o braço da gente... 🚰😤',
        fetch_water_store: 'Tenho cara de carregador de balde agora... 🏪😒',
        feed_pet: `Come logo, ${targetLabel}, não tenho o dia todo! 🍖😒`,
        water_pet: `Bebe essa água de uma vez, ${targetLabel}... 💧😮‍💨`,
        bath_pet: `Segura firme pro banho, ${targetLabel}, tô cansad${oa}! 🛁😤`,
        interact_pet: `Tá bom, tá bom, faz carinho rápido em ${targetLabel}... 😒`,
        harvest_crop: `Colhendo ${targetLabel}... minhas costas já doem... 🧺😮‍💨`,
        clear_spoiled: 'Deixaram apodrecer e sobra pra mim limpar... 😤🧹',
        tidy_hay: 'Espalham essa palha toda hora... 🌾😒',
        water_crop: `Carregando água até pra planta (${targetLabel})... 🌱😮‍💨`,
        idle: 'Por enquanto ninguém me deu mais trabalho... ✅😒',
        forgot: 'Droga... tanta coisa na cabeça que esqueci! 😠',
        greet: `Hmph. Sou ${targetLabel}. Onde está o trabalho? 😒`,
        arriving_horizon: 'Estrada longa e empoeirada até aqui... 🚶😒',
      };
      return m[task] || m.idle;
    }
  }
}

export function formatAnimalsCountPhrase(livingPets: SpeechPetRef[], singularVerb: string, pluralVerb: string): string {
  if (livingPets.length === 1) {
    const t = petGenderTerms(livingPets[0]);
    return `${t.subjectWithArticle} ${singularVerb}`;
  }
  return `Os animais ${pluralVerb}`;
}
