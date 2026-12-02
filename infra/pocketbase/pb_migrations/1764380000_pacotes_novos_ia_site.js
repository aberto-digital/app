/// <reference path="../pb_data/types.d.ts" />
// 02/12/2026: pacotes reorganizados (Start, Completo e Personalizado). Atualiza o que a IA do chat do site sabe sobre os pacotes.
migrate((app) => {
  try {
    const r = app.findFirstRecordByFilter("canais_site", "chave = 'abertodigital'")
    const novas = [
      "Pacotes (implantação + mensalidade). Start: R$ 650 + R$ 49/mês. Perfil no Google otimizado e verificado, site de 1 página com botão de WhatsApp, domínio no 1º ano e hospedagem, logo e identidade visual, AbertoCore com assistente de IA interno (1 usuário), agendamento, orçamento e pedidos online (lojinha virtual), chatbot de menu, dashboard, 600 ações de IA por mês e 1 alteração por mês no site/app ou 1 consultoria por mês de até 1 hora. No Start a IA trabalha para a equipe do cliente e não atende os clientes nos canais. Entrega em 7 dias úteis.",
      "Completo (o mais escolhido): R$ 1.650 + R$ 150/mês. Tudo do Start + WhatsApp Business com catálogo e respostas rápidas, ManyChat (marketing automatizado), atendimento e vendas com IA no WhatsApp, Instagram, Messenger e site (SMS só nos EUA), IA que aprende com o negócio e sugere melhorias, AbertoCore com até 5 usuários, 2.500 ações de IA por mês, até 5 funis Kanban personalizados, lembretes automáticos e sistema de agendamento, depoimentos (avaliações), recompensas e indicações, dashboard completo e 1º mês de acompanhamento com relatório do Google. Entrega em 15 dias úteis.",
      "Personalizado (para empresas médias e grandes): R$ 3.500 + R$ 450/mês. Tudo do Completo + 5.000 ações de IA por mês e a parte social na mesma caixa, opção de e-mail, emissão de notas, integração com pedidos e estoque, até 10 usuários (com opção de aumentar), personalização do CRM e ajustes sob medida. Entrega em 30 dias úteis.",
    ]
    const linhas = String(r.get("contexto") || "").split("\n").filter((l) => !/^(Pacotes \(implantação|Presença \(o mais|Completo: R\$|Start: R\$)/.test(l))
    const i = linhas.findIndex((l) => l.indexOf("Planos:") === 0)
    let saida = i >= 0 ? linhas.slice(0, i).concat(novas, linhas.slice(i)) : linhas.concat(novas)
    saida = saida.map((l) => l.indexOf("Planos:") === 0 ? l.replace("12 meses com 30%.", "12 meses com 30%. No plano de 12 meses a implantação pode ser diluída em 12 parcelas somadas à mensalidade: Start R$ 88,47/mês, Completo R$ 242,50/mês, Personalizado R$ 606,67/mês.") : l)
    r.set("contexto", saida.join("\n"))
    app.save(r)
  } catch (e) {}
}, (app) => {})
