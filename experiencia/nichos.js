/* AbertoCore · Link de experiência: conteúdo padrão de cada nicho.
   Cada nicho tem o modelo (pedido | agendamento | orcamento), a cor padrão, os textos do site
   em pt e en, o cardápio/catálogo e os contatos de exemplo que aparecem na vitrine.
   Pedido: itens com preco (R$) e precoUsd (US$). Agendamento: itens com dur (min) e preço.
   Orçamento: itens com faixa de/ate e perguntas. img é um emoji usado como ilustração. */
(function (raiz) {
  var NICHOS = {
    pizzaria: {
      modelo: 'pedido', cor: '#C0392B', taxa: 6, taxaUsd: 3.99,
      textos: {
        pt: { titulo: 'Pizza quentinha na sua casa', chamada: 'Massa de fermentação lenta, forno a lenha e entrega rápida.', tipo: 'Pizzaria', prazo: '40 a 50 min' },
        en: { titulo: 'Hot pizza at your door', chamada: 'Slow-fermented dough, wood-fired oven and fast delivery.', tipo: 'Pizzeria', prazo: '40 to 50 min' },
      },
      categorias: [
        { nome: { pt: 'Pizzas', en: 'Pizzas' }, grupos: [
          { id: 'tam', rot: { pt: 'Qual o tamanho da sua fome?', en: 'How hungry are you?' }, obrig: true, max: 1, op: [
            { id: 'media', nome: { pt: 'Média', en: 'Medium' }, ds: { pt: '6 fatias', en: '6 slices' }, preco: 0, precoUsd: 0 },
            { id: 'grande', nome: { pt: 'Grande', en: 'Large' }, ds: { pt: '8 fatias', en: '8 slices' }, preco: 12, precoUsd: 4 } ] },
          { id: 'extra', rot: { pt: 'Que tal turbinar sua pizza?', en: 'Want to level it up?' }, max: 3, op: [
            { id: 'borda', nome: { pt: 'Borda recheada', en: 'Stuffed crust' }, preco: 8, precoUsd: 3 },
            { id: 'bacon', nome: { pt: 'Bacon extra', en: 'Extra bacon' }, preco: 6, precoUsd: 2 },
            { id: 'queijo', nome: { pt: 'Queijo extra', en: 'Extra cheese' }, preco: 5, precoUsd: 2 } ] } ], itens: [
          { id: 'mussarela', img: '🍕', nome: { pt: 'Mussarela', en: 'Mozzarella' }, ds: { pt: 'Mussarela, tomate e orégano', en: 'Mozzarella, tomato and oregano' }, preco: 44.9, precoUsd: 16.9 },
          { id: 'calabresa', etq: { pt: 'Mais pedido', en: 'Best seller' }, img: '🍕', nome: { pt: 'Calabresa', en: 'Pepperoni' }, ds: { pt: 'Calabresa fatiada e cebola', en: 'Pepperoni and onion' }, preco: 49.9, precoUsd: 18.9 },
          { id: 'margherita', etq: { pt: 'Recomendado', en: 'Recommended' }, img: '🍅', nome: { pt: 'Margherita', en: 'Margherita' }, ds: { pt: 'Mussarela de búfala, tomate e manjericão', en: 'Buffalo mozzarella, tomato and basil' }, preco: 54.9, precoUsd: 19.9 },
          { id: 'portuguesa', img: '🥚', nome: { pt: 'Portuguesa', en: 'Ham & egg' }, ds: { pt: 'Presunto, ovo, cebola e azeitona', en: 'Ham, egg, onion and olives' }, preco: 52.9, precoUsd: 19.5 },
          { id: 'frango', img: '🍗', nome: { pt: 'Frango com catupiry', en: 'Chicken & cream cheese' }, ds: { pt: 'Frango desfiado e catupiry', en: 'Shredded chicken and cream cheese' }, preco: 54.9, precoUsd: 19.9 },
        ] },
        { nome: { pt: 'Doces', en: 'Desserts' }, itens: [
          { id: 'chocolate', img: '🍫', nome: { pt: 'Pizza de chocolate', en: 'Chocolate pizza' }, ds: { pt: 'Chocolate ao leite e granulado', en: 'Milk chocolate and sprinkles' }, preco: 42.9, precoUsd: 15.9 },
        ] },
        { nome: { pt: 'Bebidas', en: 'Drinks' }, itens: [
          { id: 'refri', img: '🥤', nome: { pt: 'Refrigerante 2 L', en: 'Soda 2 L' }, ds: { pt: 'Coca-Cola ou Guaraná', en: 'Coke or ginger ale' }, preco: 14, precoUsd: 3.5 },
          { id: 'suco', img: '🧃', nome: { pt: 'Suco natural 500 ml', en: 'Fresh juice 16 oz' }, ds: { pt: 'Laranja ou limão', en: 'Orange or lemonade' }, preco: 10, precoUsd: 4.5 },
        ] },
      ],
      exemplos: [
        { nome: 'Carla Souza', canal: 'WhatsApp', txt: { pt: 'Vocês entregam no centro?', en: 'Do you deliver downtown?' } },
        { nome: 'Rafael Lima', canal: 'Instagram', txt: { pt: 'Qual o valor da calabresa?', en: 'How much is the pepperoni?' } },
        { nome: 'Ana Paula', canal: 'Site', txt: { pt: 'Pedido #101 entregue, obrigada!', en: 'Order #101 delivered, thanks!' } },
      ],
    },
    hamburgueria: {
      modelo: 'pedido', cor: '#E67E22', taxa: 5, taxaUsd: 2.99,
      textos: {
        pt: { titulo: 'Smash burger do jeito certo', chamada: 'Pão brioche, blend da casa e batata crocante.', tipo: 'Hamburgueria', prazo: '30 a 40 min' },
        en: { titulo: 'Smash burgers done right', chamada: 'Brioche bun, house blend and crispy fries.', tipo: 'Burger joint', prazo: '30 to 40 min' },
      },
      categorias: [
        { nome: { pt: 'Lanches', en: 'Burgers' }, grupos: [
          { id: 'tam', rot: { pt: 'Qual o tamanho da sua fome?', en: 'How hungry are you?' }, obrig: true, max: 1, op: [
            { id: 'simples', nome: { pt: 'Simples', en: 'Single' }, ds: { pt: 'Um smash de 90 g', en: 'One 3 oz smash' }, preco: 0, precoUsd: 0 },
            { id: 'duplo', nome: { pt: 'Duplo', en: 'Double' }, ds: { pt: 'Dois smashs de 90 g', en: 'Two 3 oz smashes' }, preco: 11, precoUsd: 3.5 } ] },
          { id: 'extra', rot: { pt: 'Que tal turbinar seu burger?', en: 'Want to level it up?' }, max: 10, op: [
            { id: 'ovo', nome: { pt: 'Ovo', en: 'Egg' }, preco: 4, precoUsd: 1.5 },
            { id: 'bacon', nome: { pt: 'Bacon', en: 'Bacon' }, preco: 6, precoUsd: 2 },
            { id: 'cheddar', nome: { pt: 'Cheddar extra', en: 'Extra cheddar' }, preco: 5, precoUsd: 1.5 } ] } ], itens: [
          { id: 'classico', etq: { pt: 'Mais pedido', en: 'Best seller' }, img: '🍔', nome: { pt: 'Smash clássico', en: 'Classic smash' }, ds: { pt: 'Blend 90 g, queijo e molho da casa', en: '3 oz patty, cheese and house sauce' }, preco: 29.9, precoUsd: 9.9 },
          { id: 'duplo', img: '🍔', nome: { pt: 'Smash duplo', en: 'Double smash' }, ds: { pt: '2 blends, cheddar e cebola caramelizada', en: '2 patties, cheddar and caramelized onion' }, preco: 36.9, precoUsd: 12.9 },
          { id: 'bacon', etq: { pt: 'Recomendado', en: 'Recommended' }, img: '🥓', nome: { pt: 'Bacon burger', en: 'Bacon burger' }, ds: { pt: 'Blend, bacon crocante e barbecue', en: 'Patty, crispy bacon and BBQ' }, preco: 38.9, precoUsd: 13.5 },
          { id: 'frango', img: '🍗', nome: { pt: 'Chicken crispy', en: 'Crispy chicken' }, ds: { pt: 'Frango empanado e maionese verde', en: 'Fried chicken and herb mayo' }, preco: 32.9, precoUsd: 11.5 },
        ] },
        { nome: { pt: 'Acompanhamentos', en: 'Sides' }, itens: [
          { id: 'batata', img: '🍟', nome: { pt: 'Batata frita', en: 'Fries' }, ds: { pt: 'Porção individual', en: 'Regular portion' }, preco: 14.9, precoUsd: 4.5 },
          { id: 'onion', img: '🧅', nome: { pt: 'Onion rings', en: 'Onion rings' }, ds: { pt: '8 unidades', en: '8 pieces' }, preco: 18.9, precoUsd: 5.5 },
        ] },
        { nome: { pt: 'Bebidas', en: 'Drinks' }, itens: [
          { id: 'refri', img: '🥤', nome: { pt: 'Refrigerante lata', en: 'Canned soda' }, ds: { pt: '350 ml', en: '12 oz' }, preco: 7, precoUsd: 2.5 },
          { id: 'milkshake', img: '🥛', nome: { pt: 'Milkshake', en: 'Milkshake' }, ds: { pt: 'Chocolate ou morango', en: 'Chocolate or strawberry' }, preco: 19.9, precoUsd: 6.5 },
        ] },
      ],
      exemplos: [
        { nome: 'Bruno Costa', canal: 'WhatsApp', txt: { pt: 'Tem opção sem glúten?', en: 'Any gluten-free option?' } },
        { nome: 'Juliana M.', canal: 'Instagram', txt: { pt: 'Vocês abrem domingo?', en: 'Are you open on Sunday?' } },
        { nome: 'Pedro Alves', canal: 'Site', txt: { pt: 'Pedido #101 chegou, muito bom!', en: 'Order #101 arrived, so good!' } },
      ],
    },
    // ---------------- Pedido: docinhos e salgados ----------------
    doceria: {
      modelo: 'pedido', cor: '#6F4E37', taxa: 7, taxaUsd: 4.99,
      textos: {
        pt: { titulo: 'Docinhos e salgados para a sua festa', chamada: 'Feitos no dia, em porções, meio cento ou cento, com entrega.', tipo: 'Doceria e salgadaria', prazo: '50 a 60 min' },
        en: { titulo: 'Sweets and savory snacks for your party', chamada: 'Made fresh, in boxes of 10, 50 or 100, with delivery.', tipo: 'Sweets & savory shop', prazo: '50 to 60 min' },
      },
      categorias: [
        { nome: { pt: 'Docinhos', en: 'Sweets' }, grupos: [
          { id: 'qtd', rot: { pt: 'Quantas unidades?', en: 'How many pieces?' }, obrig: true, max: 1, op: [
            { id: 'p10', nome: { pt: 'Porção com 10', en: 'Box of 10' }, preco: 0, precoUsd: 0 },
            { id: 'p50', nome: { pt: 'Meio cento (50)', en: 'Half hundred (50)' }, ds: { pt: 'Melhor preço por unidade', en: 'Better price per piece' }, preco: 90, precoUsd: 34 },
            { id: 'p100', nome: { pt: 'Cento (100)', en: 'Hundred (100)' }, ds: { pt: 'Ideal para festa', en: 'Great for parties' }, preco: 170, precoUsd: 65 } ] },
          { id: 'extra', rot: { pt: 'Quer deixar mais especial?', en: 'Want to make it special?' }, max: 2, op: [
            { id: 'caixa', nome: { pt: 'Caixa para presente', en: 'Gift box' }, preco: 8, precoUsd: 3 },
            { id: 'cartao', nome: { pt: 'Cartão com mensagem', en: 'Message card' }, preco: 5, precoUsd: 2 } ] } ], itens: [
          { id: 'brigadeiro', etq: { pt: 'Mais pedido', en: 'Best seller' }, img: '🍫', nome: { pt: 'Brigadeiro gourmet', en: 'Gourmet brigadeiro' }, ds: { pt: 'Chocolate belga e granulado', en: 'Belgian chocolate and sprinkles' }, preco: 28, precoUsd: 10 },
          { id: 'beijinho', img: '🥥', nome: { pt: 'Beijinho', en: 'Coconut kisses' }, ds: { pt: 'Coco e cravo, cobertura de açúcar', en: 'Coconut, sugar coated' }, preco: 26, precoUsd: 9.5 },
          { id: 'casadinho', etq: { pt: 'Recomendado', en: 'Recommended' }, img: '🍪', nome: { pt: 'Casadinho', en: 'Casadinho' }, ds: { pt: 'Brigadeiro branco e de chocolate', en: 'White and dark brigadeiro' }, preco: 30, precoUsd: 11 },
          { id: 'cajuzinho', img: '🥜', nome: { pt: 'Cajuzinho', en: 'Cajuzinho' }, ds: { pt: 'Amendoim e chocolate', en: 'Peanut and chocolate' }, preco: 26, precoUsd: 9.5 },
          { id: 'trufa', img: '🍬', nome: { pt: 'Trufas recheadas', en: 'Filled truffles' }, ds: { pt: 'Sabores sortidos', en: 'Assorted flavors' }, preco: 38, precoUsd: 14 },
        ] },
        { nome: { pt: 'Salgados', en: 'Savory snacks' }, grupos: [
          { id: 'qtd', rot: { pt: 'Quantas unidades?', en: 'How many pieces?' }, obrig: true, max: 1, op: [
            { id: 'p10', nome: { pt: 'Porção com 10', en: 'Box of 10' }, preco: 0, precoUsd: 0 },
            { id: 'p50', nome: { pt: 'Meio cento (50)', en: 'Half hundred (50)' }, ds: { pt: 'Melhor preço por unidade', en: 'Better price per piece' }, preco: 80, precoUsd: 30 },
            { id: 'p100', nome: { pt: 'Cento (100)', en: 'Hundred (100)' }, ds: { pt: 'Ideal para festa', en: 'Great for parties' }, preco: 155, precoUsd: 58 } ] },
          { id: 'preparo', rot: { pt: 'Como prefere?', en: 'How do you want them?' }, obrig: true, max: 1, op: [
            { id: 'frito', nome: { pt: 'Frito na hora', en: 'Fried to order' }, preco: 0, precoUsd: 0 },
            { id: 'assado', nome: { pt: 'Assado', en: 'Baked' }, preco: 0, precoUsd: 0 } ] },
          { id: 'extra', rot: { pt: 'Acompanha?', en: 'Add on?' }, max: 2, op: [
            { id: 'molho', nome: { pt: 'Molho de pimenta da casa', en: 'House hot sauce' }, preco: 4, precoUsd: 1.5 },
            { id: 'embalagem', nome: { pt: 'Embalagem para festa', en: 'Party packaging' }, preco: 6, precoUsd: 2.5 } ] } ], itens: [
          { id: 'coxinha', etq: { pt: 'Mais pedido', en: 'Best seller' }, img: '🍗', nome: { pt: 'Coxinha de frango', en: 'Chicken coxinha' }, ds: { pt: 'Massa leve e frango desfiado', en: 'Light dough, shredded chicken' }, preco: 22, precoUsd: 8 },
          { id: 'kibe', img: '🧆', nome: { pt: 'Kibe', en: 'Kibbeh' }, ds: { pt: 'Carne e hortelã', en: 'Beef and mint' }, preco: 22, precoUsd: 8 },
          { id: 'empadinha', img: '🥧', nome: { pt: 'Empadinha', en: 'Mini pie' }, ds: { pt: 'Frango com catupiry ou palmito', en: 'Chicken with cream cheese or hearts of palm' }, preco: 28, precoUsd: 10 },
          { id: 'esfiha', img: '🥟', nome: { pt: 'Esfiha aberta', en: 'Open esfiha' }, ds: { pt: 'Carne ou queijo', en: 'Beef or cheese' }, preco: 26, precoUsd: 9.5 },
          { id: 'pastelzinho', img: '🥟', nome: { pt: 'Pastelzinho', en: 'Mini pastel' }, ds: { pt: 'Queijo, carne ou pizza', en: 'Cheese, beef or pizza' }, preco: 24, precoUsd: 9 },
          { id: 'risole', img: '🍤', nome: { pt: 'Risole de camarão', en: 'Shrimp rissole' }, ds: { pt: 'Camarão cremoso', en: 'Creamy shrimp' }, preco: 30, precoUsd: 11 },
        ] },
        { nome: { pt: 'Para a festa', en: 'For parties' }, itens: [
          { id: 'cento', img: '🎉', nome: { pt: 'Cento de salgados variados', en: 'Hundred mixed snacks' }, ds: { pt: 'Coxinha, kibe, esfiha, risole e pastel', en: 'Coxinha, kibbeh, esfiha, rissole and pastel' }, preco: 120, precoUsd: 45 },
          { id: 'kit', etq: { pt: 'Combo festa', en: 'Party combo' }, img: '🎂', nome: { pt: 'Kit festa (50 docinhos + 50 salgados)', en: 'Party kit (50 sweets + 50 snacks)' }, ds: { pt: 'Entrega no horário combinado', en: 'Delivered at the agreed time' }, preco: 125, precoUsd: 48 },
        ] },
        { nome: { pt: 'Bebidas', en: 'Drinks' }, itens: [
          { id: 'refri', img: '🥤', nome: { pt: 'Refrigerante 2 L', en: 'Soda 2 L' }, ds: { pt: 'Coca-Cola ou Guaraná', en: 'Coke or ginger ale' }, preco: 14, precoUsd: 3.5 },
          { id: 'suco', img: '🧃', nome: { pt: 'Suco natural 500 ml', en: 'Fresh juice 16 oz' }, ds: { pt: 'Laranja ou limão', en: 'Orange or lemonade' }, preco: 10, precoUsd: 4.5 },
        ] },
      ],
      exemplos: [
        { nome: 'Marta Silva', canal: 'WhatsApp', txt: { pt: 'Faz cento de coxinha para sábado?', en: 'Can you do 100 coxinhas for Saturday?' } },
        { nome: 'Camila Rocha', canal: 'Instagram', txt: { pt: 'Qual o valor do cento de brigadeiro?', en: 'How much for 100 brigadeiros?' } },
        { nome: 'Rodrigo Alves', canal: 'Site', txt: { pt: 'Pedido #101 chegou certinho, obrigado!', en: 'Order #101 arrived perfectly, thanks!' } },
      ],
    },
    // ---------------- Agendamento ----------------
    // abre/fecha: horário de atendimento (horas cheias); fechado: dias da semana sem atendimento (0 = domingo);
    // sinal: valor de exemplo pago via Pix para garantir o horário (R$ / US$). dur em minutos.
    estetica: {
      modelo: 'agendamento', cor: '#B5487A', abre: 9, fecha: 19, fechado: [0], sinal: 20, sinalUsd: 10,
      textos: {
        pt: { titulo: 'Agende seu horário em 1 minuto', chamada: 'Sobrancelhas, cílios, unhas e pele com hora marcada e lembrete no WhatsApp.', tipo: 'Estética e beleza', info: 'Segunda a sábado · 9h às 19h' },
        en: { titulo: 'Book your appointment in 1 minute', chamada: 'Brows, lashes, nails and skin care with a set time and a text reminder.', tipo: 'Beauty studio', info: 'Monday to Saturday · 9 am to 7 pm' },
      },
      profissionais: [{ id: 'camila', nome: 'Camila' }, { id: 'bianca', nome: 'Bianca' }],
      categorias: [
        { nome: { pt: 'Sobrancelhas e cílios', en: 'Brows & lashes' }, itens: [
          { id: 'sobrancelha', img: '✨', nome: { pt: 'Design de sobrancelhas', en: 'Brow shaping' }, ds: { pt: 'Com pinça e linha', en: 'Tweezers and threading' }, dur: 45, preco: 60, precoUsd: 35 },
          { id: 'henna', img: '🎨', nome: { pt: 'Sobrancelha com henna', en: 'Brow henna tint' }, ds: { pt: 'Design + henna', en: 'Shaping + henna tint' }, dur: 60, preco: 80, precoUsd: 45 },
          { id: 'lash', img: '👁️', nome: { pt: 'Lash lifting', en: 'Lash lift' }, ds: { pt: 'Curvatura natural por até 6 semanas', en: 'Natural curl for up to 6 weeks' }, dur: 60, preco: 120, precoUsd: 75 },
          { id: 'cilios', img: '🦋', nome: { pt: 'Extensão de cílios fio a fio', en: 'Classic lash extensions' }, ds: { pt: 'Aplicação completa', en: 'Full set' }, dur: 120, preco: 180, precoUsd: 120 },
        ] },
        { nome: { pt: 'Unhas', en: 'Nails' }, itens: [
          { id: 'manicure', img: '💅', nome: { pt: 'Manicure', en: 'Manicure' }, ds: { pt: 'Cutilagem e esmaltação', en: 'Cuticle care and polish' }, dur: 45, preco: 35, precoUsd: 25 },
          { id: 'pemao', img: '💅', nome: { pt: 'Pé e mão', en: 'Mani + pedi' }, ds: { pt: 'Manicure e pedicure', en: 'Manicure and pedicure' }, dur: 90, preco: 60, precoUsd: 45 },
        ] },
        { nome: { pt: 'Pele', en: 'Skin' }, itens: [
          { id: 'limpeza', img: '🧖', nome: { pt: 'Limpeza de pele', en: 'Facial cleansing' }, ds: { pt: 'Extração, máscara e hidratação', en: 'Extraction, mask and hydration' }, dur: 90, preco: 150, precoUsd: 95 },
        ] },
      ],
      exemplos: [
        { nome: 'Fernanda R.', canal: 'WhatsApp', txt: { pt: 'Tem horário sábado de manhã?', en: 'Any time Saturday morning?' } },
        { nome: 'Patrícia L.', canal: 'Instagram', txt: { pt: 'Quanto fica o lash lifting?', en: 'How much is the lash lift?' } },
        { nome: 'Juliana S.', canal: 'Site', txt: { pt: 'Amei o resultado, obrigada!', en: 'Loved it, thank you!' } },
      ],
    },
    barbearia: {
      modelo: 'agendamento', cor: '#1F2A36', abre: 9, fecha: 20, fechado: [0], sinal: 15, sinalUsd: 10,
      textos: {
        pt: { titulo: 'Seu corte sem fila de espera', chamada: 'Escolha o barbeiro, o dia e o horário. A gente te lembra antes.', tipo: 'Barbearia', info: 'Segunda a sábado · 9h às 20h' },
        en: { titulo: 'Your cut, no waiting line', chamada: 'Pick your barber, the day and the time. We remind you before.', tipo: 'Barbershop', info: 'Monday to Saturday · 9 am to 8 pm' },
      },
      profissionais: [{ id: 'rafa', nome: 'Rafa' }, { id: 'diego', nome: 'Diego' }],
      categorias: [
        { nome: { pt: 'Cabelo e barba', en: 'Hair & beard' }, itens: [
          { id: 'corte', img: '💈', nome: { pt: 'Corte', en: 'Haircut' }, ds: { pt: 'Máquina e tesoura, com lavagem', en: 'Clippers and scissors, with wash' }, dur: 40, preco: 45, precoUsd: 30 },
          { id: 'barba', img: '🧔', nome: { pt: 'Barba', en: 'Beard trim' }, ds: { pt: 'Navalha e toalha quente', en: 'Straight razor and hot towel' }, dur: 30, preco: 35, precoUsd: 20 },
          { id: 'combo', img: '✂️', nome: { pt: 'Corte + barba', en: 'Cut + beard' }, ds: { pt: 'O combo completo', en: 'The full combo' }, dur: 70, preco: 70, precoUsd: 45 },
          { id: 'pezinho', img: '🪒', nome: { pt: 'Pezinho', en: 'Line-up' }, ds: { pt: 'Acabamento entre cortes', en: 'Touch-up between cuts' }, dur: 15, preco: 15, precoUsd: 10 },
          { id: 'sobrancelha', img: '👁️', nome: { pt: 'Sobrancelha', en: 'Eyebrows' }, ds: { pt: 'Na navalha', en: 'Razor cleanup' }, dur: 15, preco: 15, precoUsd: 10 },
        ] },
      ],
      exemplos: [
        { nome: 'Lucas M.', canal: 'WhatsApp', txt: { pt: 'Tem horário hoje à noite?', en: 'Any slot tonight?' } },
        { nome: 'Gabriel T.', canal: 'Instagram', txt: { pt: 'O Rafa atende sábado?', en: 'Does Rafa work Saturday?' } },
        { nome: 'André P.', canal: 'Site', txt: { pt: 'Valeu, ficou top!', en: 'Thanks, looks great!' } },
      ],
    },
    pilates: {
      modelo: 'agendamento', cor: '#2E8B7A', abre: 7, fecha: 20, fechado: [0], sinal: 30, sinalUsd: 20,
      textos: {
        pt: { titulo: 'Agende sua aula ou sessão', chamada: 'Pilates e fisioterapia com turmas pequenas e horário marcado.', tipo: 'Pilates e fisioterapia', info: 'Segunda a sábado · 7h às 20h' },
        en: { titulo: 'Book your class or session', chamada: 'Pilates and physical therapy in small groups, by appointment.', tipo: 'Pilates & physical therapy', info: 'Monday to Saturday · 7 am to 8 pm' },
      },
      profissionais: [{ id: 'ana', nome: 'Dra. Ana' }, { id: 'lucas', nome: 'Prof. Lucas' }],
      categorias: [
        { nome: { pt: 'Pilates', en: 'Pilates' }, itens: [
          { id: 'experimental', img: '🎁', nome: { pt: 'Aula experimental', en: 'Trial class' }, ds: { pt: 'Conheça o estúdio, sem custo', en: 'Get to know the studio, free' }, dur: 50, preco: 0, precoUsd: 0 },
          { id: 'aula', img: '🧘', nome: { pt: 'Aula de pilates', en: 'Pilates class' }, ds: { pt: 'Aula avulsa em aparelhos', en: 'Single equipment class' }, dur: 50, preco: 80, precoUsd: 45 },
        ] },
        { nome: { pt: 'Fisioterapia', en: 'Physical therapy' }, itens: [
          { id: 'avaliacao', img: '📋', nome: { pt: 'Avaliação postural', en: 'Posture assessment' }, ds: { pt: 'Avaliação completa e plano de tratamento', en: 'Full assessment and treatment plan' }, dur: 60, preco: 120, precoUsd: 90 },
          { id: 'fisio', img: '🩺', nome: { pt: 'Sessão de fisioterapia', en: 'PT session' }, ds: { pt: 'Atendimento individual', en: 'One-on-one session' }, dur: 50, preco: 130, precoUsd: 95 },
        ] },
      ],
      exemplos: [
        { nome: 'Renata C.', canal: 'WhatsApp', txt: { pt: 'Vocês aceitam convênio?', en: 'Do you take insurance?' } },
        { nome: 'Marcos V.', canal: 'Instagram', txt: { pt: 'Tem aula às 7h?', en: 'Any class at 7 am?' } },
        { nome: 'Sônia A.', canal: 'Site', txt: { pt: 'Minha dor nas costas melhorou muito!', en: 'My back pain is so much better!' } },
      ],
    },
    pole: {
      modelo: 'agendamento', cor: '#C9A24A', abre: 9, fecha: 21, fechado: [0], sinal: 20, sinalUsd: 15,
      textos: {
        pt: { titulo: 'Agende sua aula de pole', chamada: 'Turmas pequenas, horário marcado e a sua vaga confirmada na hora.', tipo: 'Pole dance e alta performance', info: 'Segunda a sábado · 9h às 21h' },
        en: { titulo: 'Book your pole class', chamada: 'Small groups, fixed times and your spot confirmed right away.', tipo: 'Pole dance & high performance', info: 'Monday to Saturday · 9 am to 9 pm' },
      },
      profissionais: [{ id: 'instrutor', nome: 'Instrutor' }],
      categorias: [
        { nome: { pt: 'Aulas em grupo', en: 'Group classes' }, itens: [
          { id: 'experimental', img: '🎁', nome: { pt: 'Aula experimental', en: 'Trial class' }, ds: { pt: 'Sua primeira aula, para conhecer o estúdio', en: 'Your first class, to get to know the studio' }, dur: 60, preco: 29, precoUsd: 20 },
          { id: 'aula', img: '💃', nome: { pt: 'Aula de pole dance', en: 'Pole dance class' }, ds: { pt: 'Aula avulsa em turma pequena', en: 'Single class in a small group' }, dur: 60, preco: 70, precoUsd: 40 },
          { id: 'performance', img: '🏅', nome: { pt: 'Aula de alta performance', en: 'High performance class' }, ds: { pt: 'Força, técnica e acrobacias', en: 'Strength, technique and tricks' }, dur: 60, preco: 80, precoUsd: 45 },
        ] },
        { nome: { pt: 'Individual', en: 'One-on-one' }, itens: [
          { id: 'particular', img: '⭐', nome: { pt: 'Aula particular', en: 'Private class' }, ds: { pt: 'Atenção só para você', en: 'All attention on you' }, dur: 60, preco: 150, precoUsd: 90 },
        ] },
      ],
      exemplos: [
        { nome: 'Camila R.', canal: 'WhatsApp', txt: { pt: 'Nunca fiz pole, posso fazer a experimental?', en: 'I have never done pole, can I book a trial?' } },
        { nome: 'Bianca S.', canal: 'Instagram', txt: { pt: 'Tem turma de noite?', en: 'Any evening class?' } },
        { nome: 'Larissa M.', canal: 'Site', txt: { pt: 'Amei a aula, já quero voltar!', en: 'Loved the class, I want to come back!' } },
      ],
    },

    // ---------------- Orçamento ----------------
    // de/ate: faixa de referência em R$ (deUsd/ateUsd em US$). O valor final só sai depois de avaliar.
    // perguntas: com op = escolha por botões; sem op = texto curto (ph = exemplo).
    mecanica: {
      modelo: 'orcamento', cor: '#1565C0',
      textos: {
        pt: { titulo: 'Orçamento do seu carro sem sair de casa', chamada: 'Conte o que está acontecendo, mande uma foto e receba o valor no mesmo dia.', tipo: 'Mecânica e centro automotivo', info: 'Segunda a sexta · 8h às 18h · Sábado 8h às 12h' },
        en: { titulo: 'Get a quote for your car from home', chamada: 'Tell us what is going on, send a photo and get a price the same day.', tipo: 'Auto repair shop', info: 'Monday to Friday · 8 am to 6 pm · Saturday 8 am to noon' },
      },
      perguntas: [
        { id: 'carro', rot: { pt: 'Carro e ano', en: 'Car and year' }, ph: { pt: 'Ex.: Onix 2019', en: 'E.g. Corolla 2019' } },
        { id: 'sintoma', rot: { pt: 'O que está acontecendo?', en: 'What is going on?' }, ph: { pt: 'Ex.: barulho ao frear', en: 'E.g. noise when braking' } },
        { id: 'urgencia', rot: { pt: 'Para quando?', en: 'How soon?' }, op: { pt: ['Hoje', 'Esta semana', 'Sem pressa'], en: ['Today', 'This week', 'No rush'] } },
      ],
      categorias: [
        { nome: { pt: 'Serviços', en: 'Services' }, itens: [
          { id: 'revisao', img: '🔧', nome: { pt: 'Revisão completa', en: 'Full service' }, ds: { pt: 'Óleo, filtros e checagem geral', en: 'Oil, filters and full inspection' }, de: 350, ate: 900, deUsd: 150, ateUsd: 400 },
          { id: 'freios', img: '🛑', nome: { pt: 'Freios', en: 'Brakes' }, ds: { pt: 'Pastilhas, discos e fluido', en: 'Pads, rotors and fluid' }, de: 250, ate: 700, deUsd: 150, ateUsd: 450 },
          { id: 'suspensao', img: '🚙', nome: { pt: 'Suspensão', en: 'Suspension' }, ds: { pt: 'Amortecedores e barulhos', en: 'Shocks and noises' }, de: 400, ate: 1200, deUsd: 300, ateUsd: 900 },
          { id: 'oleo', img: '🛢️', nome: { pt: 'Troca de óleo', en: 'Oil change' }, ds: { pt: 'Óleo e filtro', en: 'Oil and filter' }, de: 150, ate: 300, deUsd: 50, ateUsd: 120 },
          { id: 'ar', img: '❄️', nome: { pt: 'Ar-condicionado', en: 'A/C' }, ds: { pt: 'Carga de gás e higienização', en: 'Recharge and cleaning' }, de: 200, ate: 600, deUsd: 120, ateUsd: 350 },
          { id: 'diagnostico', img: '💡', nome: { pt: 'Diagnóstico (luz no painel)', en: 'Diagnostics (warning light)' }, ds: { pt: 'Scanner e avaliação', en: 'Scan and inspection' }, de: 120, ate: 400, deUsd: 80, ateUsd: 200 },
        ] },
      ],
      exemplos: [
        { nome: 'Roberto F.', canal: 'WhatsApp', txt: { pt: 'Vocês buscam o carro?', en: 'Do you pick up the car?' } },
        { nome: 'Cláudia M.', canal: 'Instagram', txt: { pt: 'Quanto fica a revisão do HB20?', en: 'How much for a full service?' } },
        { nome: 'Sérgio N.', canal: 'Site', txt: { pt: 'Aprovado, pode fazer.', en: 'Approved, go ahead.' } },
      ],
    },
    tattoo: {
      modelo: 'orcamento', cor: '#E8372D',
      textos: {
        pt: { titulo: 'Conte a sua ideia e receba uma estimativa', chamada: 'Diga a região do corpo, o tamanho e mande referências. O artista responde com valor e horários.', tipo: 'Estúdio de tatuagem', info: 'Com hora marcada · atendimento em português e inglês' },
        en: { titulo: 'Tell us your idea and get an estimate', chamada: 'Share the body area, size and references. The artist replies with a price and available times.', tipo: 'Tattoo studio', info: 'By appointment · Portuguese and English' },
      },
      perguntas: [
        { id: 'regiao', rot: { pt: 'Região do corpo', en: 'Body area' }, ph: { pt: 'Ex.: antebraço', en: 'E.g. forearm' } },
        { id: 'tamanho', rot: { pt: 'Tamanho aproximado', en: 'Approximate size' }, op: { pt: ['Pequena (até 10 cm)', 'Média (10 a 20 cm)', 'Grande (20 a 30 cm)', 'Projeto grande'], en: ['Small (up to 4 in)', 'Medium (4 to 8 in)', 'Large (8 to 12 in)', 'Big project'] } },
        { id: 'ideia', rot: { pt: 'Qual é a ideia?', en: 'What is the idea?' }, ph: { pt: 'Ex.: leão fineline com coroa', en: 'E.g. fine line lion with a crown' } },
      ],
      categorias: [
        { nome: { pt: 'Estilos', en: 'Styles' }, itens: [
          { id: 'pretocinza', img: '🖤', nome: { pt: 'Preto e cinza', en: 'Black and grey' }, ds: { pt: 'Sombreado e realismo', en: 'Shading and realism' }, de: 400, ate: 1500, deUsd: 150, ateUsd: 600 },
          { id: 'colorida', img: '🎨', nome: { pt: 'Colorida', en: 'Color' }, ds: { pt: 'Cores vivas e anime', en: 'Bold color and anime' }, de: 500, ate: 1800, deUsd: 200, ateUsd: 750 },
          { id: 'chicano', img: '🃏', nome: { pt: 'Chicano', en: 'Chicano' }, ds: { pt: 'Retratos e letras', en: 'Portraits and lettering' }, de: 450, ate: 1600, deUsd: 180, ateUsd: 650 },
          { id: 'fineline', img: '✒️', nome: { pt: 'Fineline', en: 'Fine line' }, ds: { pt: 'Traço fino e delicado', en: 'Delicate thin lines' }, de: 250, ate: 900, deUsd: 100, ateUsd: 350 },
          { id: 'fechamento', img: '💪', nome: { pt: 'Fechamento de braço ou perna', en: 'Full sleeve or leg' }, ds: { pt: 'Projeto em várias sessões', en: 'Multi-session project' }, de: 2500, ate: 9000, deUsd: 1000, ateUsd: 3500 },
        ] },
      ],
      exemplos: [
        { nome: 'Lucas P.', canal: 'Instagram', txt: { pt: 'Quero fechar o braço com preto e cinza.', en: 'I want a black and grey sleeve.' } },
        { nome: 'Camila R.', canal: 'WhatsApp', txt: { pt: 'Tem horário para fineline no sábado?', en: 'Any fine line slots on Saturday?' } },
        { nome: 'Diego S.', canal: 'Site', txt: { pt: 'Aprovado, pode marcar.', en: 'Approved, go ahead and book.' } },
      ],
    },
    tatuagem: {
      // cliente nos EUA com texto em português: `moeda: 'usd'` mostra preço em dólar (os campos preco e sinal já estão em US$)
      modelo: 'agendamento', moeda: 'usd', cor: '#C8C8C8', abre: 10, fecha: 19, fechado: [0, 1], sinal: 100, sinalUsd: 100,
      textos: {
        pt: { titulo: 'Reserve a sua sessão de tatuagem', chamada: 'Escolha o tipo de sessão, o dia e o horário. O sinal garante a data e abate do valor final.', tipo: 'Estúdio de tatuagem', info: 'Terça a sábado · 10h às 19h · com hora marcada' },
        en: { titulo: 'Book your tattoo session', chamada: 'Pick the session type, the day and the time. The deposit holds the date and counts toward the final price.', tipo: 'Tattoo studio', info: 'Tuesday to Saturday · 10 am to 7 pm · by appointment' },
      },
      profissionais: [{ id: 'artista', nome: 'Artista' }],
      categorias: [
        { nome: { pt: 'Primeiro contato', en: 'First contact' }, itens: [
          { id: 'consulta', img: '💬', nome: { pt: 'Consulta do projeto', en: 'Project consultation' }, ds: { pt: 'Conversa sobre a ideia, região e referências', en: 'Talk about the idea, area and references' }, dur: 30, preco: 0, precoUsd: 0 },
        ] },
        { nome: { pt: 'Sessões', en: 'Sessions' }, itens: [
          { id: 'pequena', img: '🖤', nome: { pt: 'Peça pequena', en: 'Small piece' }, ds: { pt: 'Até 2 horas, preto e cinza', en: 'Up to 2 hours, black and grey' }, dur: 120, preco: 300, precoUsd: 300 },
          { id: 'meiodia', img: '🌓', nome: { pt: 'Meio dia', en: 'Half day' }, ds: { pt: 'Cerca de 4 horas, realismo em preto e cinza', en: 'About 4 hours, black and grey realism' }, dur: 240, preco: 500, precoUsd: 500 },
          { id: 'diainteiro', img: '💀', nome: { pt: 'Dia inteiro', en: 'Full day' }, ds: { pt: 'Cerca de 8 horas, para fechamento de braço ou perna', en: 'About 8 hours, for sleeves and legs' }, dur: 480, preco: 1000, precoUsd: 1000 },
        ] },
      ],
      exemplos: [
        { nome: 'Lucas P.', canal: 'Instagram', txt: { pt: 'Quero fechar o braço em preto e cinza. Tem data em janeiro?', en: 'I want a black and grey sleeve. Any date in January?' } },
        { nome: 'Camila R.', canal: 'WhatsApp', txt: { pt: 'Posso mandar a referência do retrato?', en: 'Can I send the portrait reference?' } },
        { nome: 'Diego S.', canal: 'Site', txt: { pt: 'Sinal pago, obrigado!', en: 'Deposit paid, thanks!' } },
      ],
    },
    vidracaria: {
      modelo: 'orcamento', cor: '#00838F',
      textos: {
        pt: { titulo: 'Vidro e serralheria sob medida', chamada: 'Mande as medidas e uma foto do local. O orçamento chega no seu WhatsApp.', tipo: 'Vidraçaria e serralheria', info: 'Segunda a sexta · 8h às 18h · Sábado 8h às 12h' },
        en: { titulo: 'Custom glass and metal work', chamada: 'Send the measurements and a photo of the spot. Your quote comes by text.', tipo: 'Glass & metal shop', info: 'Monday to Friday · 8 am to 6 pm · Saturday 8 am to noon' },
      },
      perguntas: [
        { id: 'medidas', rot: { pt: 'Medidas aproximadas', en: 'Approximate size' }, ph: { pt: 'Ex.: 1,20 x 1,90 m', en: 'E.g. 4 x 6 ft' } },
        { id: 'bairro', rot: { pt: 'Bairro', en: 'Neighborhood' }, ph: { pt: 'Ex.: Centro', en: 'E.g. Downtown' } },
        { id: 'urgencia', rot: { pt: 'Para quando?', en: 'How soon?' }, op: { pt: ['Urgente', 'Esta semana', 'Sem pressa'], en: ['Urgent', 'This week', 'No rush'] } },
      ],
      categorias: [
        { nome: { pt: 'Serviços', en: 'Services' }, itens: [
          { id: 'box', img: '🚿', nome: { pt: 'Box para banheiro', en: 'Shower enclosure' }, ds: { pt: 'Vidro temperado 8 mm', en: 'Tempered glass' }, de: 900, ate: 1800, deUsd: 800, ateUsd: 1800 },
          { id: 'janela', img: '🪟', nome: { pt: 'Janela ou porta de vidro', en: 'Glass window or door' }, ds: { pt: 'Com instalação', en: 'Installed' }, de: 700, ate: 2500, deUsd: 600, ateUsd: 2500 },
          { id: 'espelho', img: '🪞', nome: { pt: 'Espelho sob medida', en: 'Custom mirror' }, ds: { pt: 'Lapidado, com fixação', en: 'Polished edges, mounted' }, de: 250, ate: 900, deUsd: 200, ateUsd: 700 },
          { id: 'portao', img: '🚪', nome: { pt: 'Portão ou grade', en: 'Gate or railing' }, ds: { pt: 'Serralheria sob medida', en: 'Custom metal work' }, de: 1200, ate: 4500, deUsd: 1200, ateUsd: 4500 },
          { id: 'cobertura', img: '🏠', nome: { pt: 'Cobertura de vidro', en: 'Glass canopy' }, ds: { pt: 'Varanda, garagem ou área', en: 'Patio, carport or deck' }, de: 2500, ate: 8000, deUsd: 2500, ateUsd: 8000 },
          { id: 'manutencao', img: '🛠️', nome: { pt: 'Manutenção e troca de vidro', en: 'Repair or glass replacement' }, ds: { pt: 'Roldanas, borrachas, vidro quebrado', en: 'Rollers, seals, broken glass' }, de: 150, ate: 500, deUsd: 150, ateUsd: 450 },
        ] },
      ],
      exemplos: [
        { nome: 'Helena B.', canal: 'WhatsApp', txt: { pt: 'Fazem espelho redondo?', en: 'Do you make round mirrors?' } },
        { nome: 'Wagner S.', canal: 'Instagram', txt: { pt: 'Quanto tempo para instalar o box?', en: 'How long to install a shower door?' } },
        { nome: 'Luciana P.', canal: 'Site', txt: { pt: 'Ficou perfeito, obrigada!', en: 'It looks perfect, thanks!' } },
      ],
    },
    reformas: {
      modelo: 'orcamento', cor: '#8D5B3A',
      textos: {
        pt: { titulo: 'Reformas e reparos com orçamento rápido', chamada: 'Pintura, elétrica, hidráulica e acabamento. Mande fotos e receba o valor.', tipo: 'Reformas e manutenção', info: 'Segunda a sábado · 8h às 18h' },
        en: { titulo: 'Home repairs with a fast quote', chamada: 'Painting, electrical, plumbing and finishing. Send photos and get a price.', tipo: 'Home improvement', info: 'Monday to Saturday · 8 am to 6 pm' },
      },
      perguntas: [
        { id: 'tamanho', rot: { pt: 'Tamanho do serviço', en: 'Job size' }, op: { pt: ['1 cômodo', '2 a 3 cômodos', 'Casa toda'], en: ['1 room', '2 to 3 rooms', 'Whole house'] } },
        { id: 'bairro', rot: { pt: 'Bairro', en: 'Neighborhood' }, ph: { pt: 'Ex.: Jardim Real', en: 'E.g. Lake Nona' } },
        { id: 'quando', rot: { pt: 'Quando quer começar?', en: 'When do you want to start?' }, op: { pt: ['Já', 'Este mês', 'Estou planejando'], en: ['Right away', 'This month', 'Just planning'] } },
      ],
      categorias: [
        { nome: { pt: 'Serviços', en: 'Services' }, itens: [
          { id: 'pintura', img: '🖌️', nome: { pt: 'Pintura', en: 'Painting' }, ds: { pt: 'Interna ou externa, com massa', en: 'Interior or exterior, with patching' }, de: 800, ate: 3500, deUsd: 600, ateUsd: 3500 },
          { id: 'eletrica', img: '⚡', nome: { pt: 'Elétrica', en: 'Electrical' }, ds: { pt: 'Tomadas, quadro, chuveiro, iluminação', en: 'Outlets, panel, lighting' }, de: 150, ate: 1200, deUsd: 150, ateUsd: 1200 },
          { id: 'hidraulica', img: '🚰', nome: { pt: 'Hidráulica', en: 'Plumbing' }, ds: { pt: 'Vazamentos, torneiras, encanamento', en: 'Leaks, faucets, pipes' }, de: 150, ate: 1000, deUsd: 150, ateUsd: 1000 },
          { id: 'piso', img: '🧱', nome: { pt: 'Piso e revestimento', en: 'Flooring & tile' }, ds: { pt: 'Assentamento e rejunte', en: 'Install and grout' }, de: 1500, ate: 6000, deUsd: 1500, ateUsd: 6000 },
          { id: 'banheiro', img: '🛁', nome: { pt: 'Reforma de banheiro', en: 'Bathroom remodel' }, ds: { pt: 'Completa, do piso ao teto', en: 'Full, floor to ceiling' }, de: 4000, ate: 15000, deUsd: 5000, ateUsd: 15000 },
          { id: 'reparos', img: '🔨', nome: { pt: 'Pequenos reparos', en: 'Small repairs' }, ds: { pt: 'Marido de aluguel', en: 'Handyman visit' }, de: 120, ate: 400, deUsd: 100, ateUsd: 350 },
        ] },
      ],
      exemplos: [
        { nome: 'Marta G.', canal: 'WhatsApp', txt: { pt: 'Vocês fazem visita para medir?', en: 'Can you come to measure?' } },
        { nome: 'Paulo R.', canal: 'Instagram', txt: { pt: 'Quanto fica pintar um quarto?', en: 'How much to paint a bedroom?' } },
        { nome: 'Denise O.', canal: 'Site', txt: { pt: 'Serviço impecável, recomendo!', en: 'Spotless work, recommended!' } },
      ],
    },
    // Loja de fios e cabos (Japa Fios e Cabos): sem tabela de preço ainda, tudo vai como pedido de orçamento (consulta: true).
    cabos: {
      modelo: 'orcamento', cor: '#FF6A13',
      textos: {
        pt: { titulo: 'Fios e cabos direto do fabricante', chamada: 'Cabo de rack, cabo manga e cabos de energia. Monte o pedido e finalize pelo WhatsApp.', tipo: 'Fios e cabos', info: 'Segunda a sábado · 8h às 18h' },
        en: { titulo: 'Wires and cables direct from the maker', chamada: 'Rack cable, sleeved cable and power cables. Build your order and finish on WhatsApp.', tipo: 'Wires and cables', info: 'Monday to Saturday · 8 am to 6 pm' },
      },
      perguntas: [
        { id: 'metros', rot: { pt: 'Quantos metros?', en: 'How many meters?' }, ph: { pt: 'Ex.: 50', en: 'E.g. 50' } },
        { id: 'cidade', rot: { pt: 'Cidade de entrega', en: 'Delivery city' }, ph: { pt: 'Ex.: São Paulo', en: 'E.g. São Paulo' } },
        { id: 'quando', rot: { pt: 'Para quando?', en: 'When do you need it?' }, op: { pt: ['Urgente', 'Esta semana', 'Estou pesquisando'], en: ['Urgent', 'This week', 'Just researching'] } },
      ],
      categorias: [
        { nome: { pt: 'Fios e cabos', en: 'Wires and cables' }, itens: [
          { id: 'rack2', img: '🔌', nome: { pt: 'Cabo de rack 2 vias', en: '2-core rack cable' }, ds: { pt: 'Iluminação e som, condutores de cobre', en: 'Lighting and sound, copper conductors' }, consulta: true, de: 0, ate: 0, deUsd: 0, ateUsd: 0 },
          { id: 'rack5', img: '🔌', nome: { pt: 'Cabo de rack 5 vias', en: '5-core rack cable' }, ds: { pt: 'Cobre com isolamento de PVC', en: 'Copper with PVC insulation' }, consulta: true, de: 0, ate: 0, deUsd: 0, ateUsd: 0 },
          { id: 'rack9', img: '🔌', nome: { pt: 'Cabo de rack 9 vias', en: '9-core rack cable' }, ds: { pt: 'Instalações profissionais', en: 'Professional installations' }, consulta: true, de: 0, ate: 0, deUsd: 0, ateUsd: 0 },
          { id: 'manga', img: '⚪', nome: { pt: 'Cabo manga', en: 'Sleeved multi-core cable' }, ds: { pt: 'Agrupa vários fios, cor branca', en: 'Bundles several wires, white' }, consulta: true, de: 0, ate: 0, deUsd: 0, ateUsd: 0 },
          { id: 'energia', img: '⚡', nome: { pt: 'Cabos de energia', en: 'Power cables' }, ds: { pt: 'Diversas bitolas, conforme as normas', en: 'Several gauges, to code' }, consulta: true, de: 0, ate: 0, deUsd: 0, ateUsd: 0 },
        ] },
      ],
      exemplos: [
        { nome: 'Carlos M.', canal: 'WhatsApp', txt: { pt: 'Tem cabo manga branco, 50 metros?', en: 'Do you have white sleeved cable, 50 m?' } },
        { nome: 'Renata T.', canal: 'Instagram', txt: { pt: 'Vocês enviam para Campinas?', en: 'Do you ship to Campinas?' } },
        { nome: 'Edu S.', canal: 'Site', txt: { pt: 'Pedido recebido, obrigado!', en: 'Order received, thanks!' } },
      ],
    },
  };
  // Fotos ilustrativas (Unsplash, licença livre para uso comercial; veja fotos/CREDITOS.md).
  // Cada item aponta para experiencia/fotos/<código>.jpg. Sem foto, o site usa o emoji do item.
  var FOTOS = {
    doceria: { brigadeiro: '1599599810769-bcde5a160d32', trufa: '1511381939415-e44015466834', beijinho: '1548848221-0c2e497ed557', casadinho: '1499636136210-6f4ee915583e', cajuzinho: '1563729784474-d77dbb933a9e', coxinha: '1626082927389-6cd097cdc6ec', kibe: '1626645738196-c2a7c87a8f58', empadinha: '1534432182912-63863115e106', esfiha: '1601050690597-df0568f70950', pastelzinho: '1626645738196-c2a7c87a8f58', risole: '1626082927389-6cd097cdc6ec', cento: '1534432182912-63863115e106', kit: '1541529086526-db283c563270', refri: '1622483767028-3f66f32aef97', suco: '1600271886742-f049cd451bba' },
    pizzaria: { mussarela: '1574071318508-1cdbab80d002', calabresa: '1604382354936-07c5d9983bd3', margherita: '1513104890138-7c749659a591', portuguesa: '1565299624946-b28f40a0ae38', frango: '1565299624946-b28f40a0ae38', chocolate: '1606313564200-e75d5e30476c', refri: '1622483767028-3f66f32aef97', suco: '1600271886742-f049cd451bba' },
    hamburgueria: { classico: '1568901346375-23c9450c58cd', duplo: '1572802419224-296b0aeee0d9', bacon: '1571091718767-18b5b1457add', frango: '1586190848861-99aa4a171e90', batata: '1573080496219-bb080dd4f877', onion: '1639024471283-03518883512d', refri: '1581636625402-29b2a704ef13', milkshake: '1572490122747-3968b75cc699' },
    estetica: { sobrancelha: '1487412947147-5cebf100ffc2', henna: '1596462502278-27bfdc403348', lash: '1487412947147-5cebf100ffc2', cilios: '1487412947147-5cebf100ffc2', manicure: '1522337660859-02fbefca4702', pemao: '1604654894610-df63bc536371', limpeza: '1570172619644-dfd03ed5d881' },
    barbearia: { corte: '1622286342621-4bd786c2447c', barba: '1503951914875-452162b0f3f1', combo: '1599351431202-1e0f0137899a', pezinho: '1605497788044-5a32c7078486', sobrancelha: '1621605815971-fbc98d665033' },
    pilates: { experimental: '1518611012118-696072aa579a', aula: '1544367567-0f2fcb009e0b', avaliacao: '1576091160399-112ba8d25d1d', fisio: '1571019613454-1cb2f99b2d8b' },
    mecanica: { revisao: '1625047509248-ec889cbff17f', freios: '1619642751034-765dfdf7c58e', suspensao: '1530046339160-ce3e530c7d2f', oleo: '1486262715619-67b85e0b08d3', ar: '1625047509248-ec889cbff17f', diagnostico: '1486262715619-67b85e0b08d3' },
    vidracaria: { box: '1584622650111-993a426fbf0a', janela: '1560448204-e02f11c3d0e2', espelho: '1618220179428-22790b461013', portao: '1600566753190-17f0baa2a6c3', cobertura: '1613490493576-7fde63acd811', manutencao: '1600607687939-ce8a6c25118c' },
    reformas: { pintura: '1562259949-e8e7689d7828', eletrica: '1621905251189-08b45d6a269e', hidraulica: '1585704032915-c3400ca199e7', piso: '1581858726788-75bc0f6a952d', banheiro: '1552321554-5fefe8c9ef14', reparos: '1589939705384-5185137a7f0f' },
  };
  Object.keys(FOTOS).forEach(function (n) {
    NICHOS[n].categorias.forEach(function (c) { c.itens.forEach(function (i) { if (FOTOS[n][i.id]) i.foto = 'fotos/' + FOTOS[n][i.id] + '.jpg'; }); });
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = NICHOS;
  else raiz.NICHOS = NICHOS;
})(typeof window !== 'undefined' ? window : this);
