/// <reference path="../pb_data/types.d.ts" />
// 09/12/2026: Conhecimento da IA vira a fonte única da abertodigital.
// 1) objetivo e pacotes atuais em "Informações do negócio" (ia.base), trocando os textos antigos (Presença/Completo/Planos).
// 2) o playbook comercial que estava embutido no código (iFood, Cardápio Web) passa a ser afirmações ativas P01 a P03.
// Roda uma vez; não mexe em mais nada da configuração.
migrate((app) => {
  let emp = null
  try { emp = app.findFirstRecordByFilter("empresas", "nome ~ 'abertodigital'") } catch (e) { return }
  const OBJETIVO = "marcar uma reunião para apresentar o atendimento automatizado por IA e o app AbertoCore. O cliente deve organizar o atendimento primeiro, antes de investir em Meta Ads ou Google Ads, para dar conta de todo o volume que os anúncios trazem"
  const PACOTES = [
  "Pacotes (mostre sempre o valor em 12x; só detalhe implantação e mensalidade se o cliente perguntar). Start: 12x de R$ 88,47 (tabela: R$ 650 + R$ 49/mês). Perfil no Google otimizado e verificado, site de 1 página com botão de WhatsApp, domínio no 1º ano e hospedagem, logo e identidade visual, AbertoCore com assistente de IA interno (1 usuário), agendamento, orçamento e pedidos online (lojinha virtual), chatbot de menu, dashboard, 600 ações de IA por mês e 1 alteração por mês no site/app ou 1 consultoria por mês de até 1 hora. No Start a IA trabalha para a equipe do cliente e não atende os clientes nos canais. Entrega em 7 dias úteis.",
  "Completo (o mais escolhido): 12x de R$ 242,50 (tabela: R$ 1.650 + R$ 150/mês). Tudo do Start + WhatsApp Business com catálogo e respostas rápidas, ManyChat (marketing automatizado), atendimento e vendas com IA no WhatsApp, Instagram, Messenger e site (SMS só nos EUA), IA que aprende com o negócio e sugere melhorias, AbertoCore com até 5 usuários, 2.500 ações de IA por mês, até 5 funis Kanban personalizados, lembretes automáticos e sistema de agendamento, depoimentos (avaliações), recompensas e indicações, dashboard completo e 1º mês de acompanhamento com relatório do Google. Entrega em 15 dias úteis.",
  "Personalizado (para empresas médias e grandes): a partir de 12x de R$ 606,67 (tabela: R$ 3.500 + R$ 450/mês). Tudo do Completo + 5.000 ações de IA por mês e a parte social na mesma caixa, opção de e-mail, emissão de notas, integração com pedidos e estoque, até 10 usuários (com opção de aumentar), personalização do CRM e ajustes sob medida. Entrega em 30 dias úteis."
]
  try {
    const cfg = app.findFirstRecordByFilter("configuracoes", "empresa = {:e}", { e: emp.id })
    let d = {}
    try { d = JSON.parse(cfg.getString("dados") || "{}") || {} } catch (e) {}
    d.ia = d.ia || {}
    d.ia.objetivo = OBJETIVO
    const velhas = /^(Pacotes?\b|Start\b|Presença\b|Completo\b|Personalizado\b)/
    const linhas = String(d.ia.base || "").split("\n").filter((l) => !velhas.test(l.trim()) && l.indexOf("Presença R$") < 0)
    const i = linhas.findIndex((l) => l.trim().indexOf("Planos:") === 0)
    d.ia.base = (i >= 0 ? linhas.slice(0, i).concat(PACOTES, linhas.slice(i)) : PACOTES.concat(linhas)).join("\n").trim()
    cfg.set("dados", d)
    app.save(cfg)
  } catch (e) {}
  // o chat do site segue a mesma regra: planos em 12x
  try {
    const r = app.findFirstRecordByFilter("canais_site", "chave = 'abertodigital'")
    const TROCAS = [["Pacotes (implantação + mensalidade). Start: R$ 650 + R$ 49/mês.", "Pacotes (mostre sempre o valor em 12x; só detalhe implantação e mensalidade se o cliente perguntar). Start: 12x de R$ 88,47 (tabela: R$ 650 + R$ 49/mês)."], ["Completo (o mais escolhido): R$ 1.650 + R$ 150/mês.", "Completo (o mais escolhido): 12x de R$ 242,50 (tabela: R$ 1.650 + R$ 150/mês)."], ["Personalizado (para empresas médias e grandes): R$ 3.500 + R$ 450/mês.", "Personalizado (para empresas médias e grandes): a partir de 12x de R$ 606,67 (tabela: R$ 3.500 + R$ 450/mês)."]]
    let c = String(r.get("contexto") || "")
    TROCAS.forEach((t) => { c = c.split(t[0]).join(t[1]) })
    r.set("contexto", c)
    app.save(r)
  } catch (e) {}
  const PLAYBOOK = [
  "PLAYBOOK COMERCIAL DA ABERTODIGITAL (fatos conferidos em 23/11/2026; use só estes números e cite que podem mudar)\n\n1) iFood e apps de entrega (alimentação e bebidas)\n- Posição: NÃO competimos com o iFood. iFood = conquistar cliente novo; canal próprio (WhatsApp, site, cardápio próprio) = o cliente que já gosta da casa pedir de novo sem pagar comissão.\n- Taxas públicas do iFood (podem mudar): Plano Básico 12% de comissão por pedido + cerca de 3,2% nos pagamentos pelo app + mensalidade de R$ 110 se vender mais de R$ 1.800/mês (entrega por conta da loja). Plano Entrega: 23% de comissão + cerca de 3,2% no pagamento online (entrega do iFood). Em um pedido de R$ 100 no Básico, sobram cerca de R$ 84,80 antes dos custos.\n- Conta para mostrar (sempre com os números do próprio cliente; o exemplo é ilustrativo): vendendo R$ 15 mil/mês no Básico, paga cerca de R$ 2.300 em comissão e taxa. Se 20% dos pedidos forem de clientes recorrentes que passam a pedir direto, economiza cerca de R$ 450/mês, o que cobre o pacote Presença (R$ 150/mês).\n- Argumentos: o contato do cliente fica com a plataforma, então o restaurante não consegue chamá-lo de volta; no app ele disputa atenção com dezenas de concorrentes e promoções; com o canal próprio o cliente vira da casa (lista de clientes, campanhas de recompra). Tática: QR code ou cartão na embalagem do iFood com vantagem para pedir direto (\"peça pelo WhatsApp e ganhe...\"); o primeiro pedido paga comissão, os seguintes não.\n- Objeção \"não preciso de site nem WhatsApp automático, já vendo no iFood\": concordar e reposicionar: \"não é para sair do iFood, é para o cliente que já gosta de você pedir a segunda vez sem pagar comissão\".\n- Contexto de mercado: 99Food, Rappi e Keeta voltaram ao delivery com taxas promocionais; pergunte em quais apps o cliente está antes de fazer a conta.\n- Nunca prometa número de pedidos nem aumento de vendas.",
  "2) Cardápio Web (cardapioweb.com) e sistemas de pedido como Anota AI\n- O que é: software de cardápio digital e pedidos para food service (pizzaria, hamburgueria, açaí, marmitaria...). Tem cardápio digital (delivery, mesa, balcão, totem), robô com IA e PDV no WhatsApp, Pix e cartão online, caixa, estoque, nota fiscal, KDS de cozinha, mesas e comandas, roteirização de entrega, disparo em massa no WhatsApp, fidelidade, cupons, cashback, CRM e integração com iFood. Planos sob consulta, a partir de R$ 169,99/mês até cerca de R$ 624,93/mês (site deles em 23/11/2026; promoções variam). Divulgam 18 mil clientes.\n- Posição: é um bom SOFTWARE de operação de pedidos; a abertodigital é SERVIÇO feito para o dono. Não falar mal; reconhecer que para operação de pedidos, cozinha e nota fiscal ele é forte.\n- Onde a abertodigital entra no lugar ou junto: (a) ser encontrado: Perfil no Google otimizado, avaliações, site com o domínio da casa, Instagram profissional e conteúdo, que um sistema de pedidos não faz; (b) a gente monta, configura, treina e acompanha todo mês, com gente de Arujá, em vez de o dono configurar sozinho; (c) conversas que não são pedido (eventos, encomendas, reclamações, fornecedores, Instagram e e-mail) ficam no AbertoCore com a marca da casa; (d) negócios fora de alimentação não se encaixam no Cardápio Web.\n- Se o cliente já usa Cardápio Web ou Anota AI: não sugerir trocar; vender o que falta (Google, site, Instagram, recompra, auditoria) e, se fizer sentido, a abertodigital pode cuidar da configuração e das campanhas dentro da ferramenta que ele já usa.\n- Se o cliente ainda não tem sistema de pedidos e precisa de PDV, comanda e nota fiscal: ser honesto que um sistema de pedidos especializado faz isso melhor, e a abertodigital cuida do resto (presença, marca, conteúdo e atendimento fora do pedido).\n- Pergunta-chave para qualificar: \"Hoje, quantos pedidos por dia chegam pelo app e quantos direto pelo WhatsApp?\"",
  "3) Regras gerais\n- Só usar estes fatos e as informações do negócio. Sempre dizer \"conforme o site deles\" quando citar preço de terceiros. Nunca garantir resultado, posição no Google ou número de vendas."
]
  PLAYBOOK.forEach((texto, n) => {
    const codigo = "P0" + (n + 1)
    try {
      app.findFirstRecordByFilter("conhecimento", "empresa = {:e} && codigo = {:c}", { e: emp.id, c: codigo })
      return
    } catch (e) {}
    try {
      const r = new Record(app.findCollectionByNameOrId("conhecimento"))
      r.set("empresa", emp.id); r.set("tipo", "afirmacao"); r.set("codigo", codigo); r.set("status", "ativo")
      r.set("texto", texto); r.set("pode_usar", true); r.set("fonte", "manual"); r.set("origem", "Playbook que estava no código (09/12/2026)")
      app.save(r)
    } catch (e) {}
  })
}, (app) => {})
