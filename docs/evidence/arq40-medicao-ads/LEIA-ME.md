# Evidências — medição dos anúncios do Google (R-220, Arquiteto 40)

- `antes-testes-falham.log`: os testes novos rodados **antes** do código (4 arquivos falham por não existir o módulo; 2 testes de CSP falham por faltar a opção `googleAds`).
- `depois-testes-passam.log`: os mesmos testes (e os que o PR toca) rodados depois do código.
- `verificacao-navegador.json`: roteiro em Chrome real contra a loja em desenvolvimento (banco de teste `arq40-pg`; o Google foi **interceptado** — nenhum pedido saiu da máquina). Prova: sem escolha nenhuma requisição ao Google e nenhum cookie de marketing; "Aceitar" baixa só `https://www.googletagmanager.com/gtag/js?id=AW-…` e empurra `consent default (denied) → consent update (granted) → js → config`; pedido pago gera **um** evento `conversion` (valor sem frete, BRL, `transaction_id` = o esperado), recarregar não gera outro; pedido aguardando pagamento não gera; checkout não carrega o Google; "Recusar" depois apaga a escolha e recarrega sem o script; Sec-GPC = sem faixa; nenhuma violação de CSP no console.
- Capturas: `coordenacao\portfolio\2026-11-17-medicao-anuncios\` (fora do repositório; com dados de teste).
- Também verificado em Chrome real: aceitar **na própria página do pedido** dispara o evento uma vez (valor 140 = produtos − cupom, sem frete) e recarregar não dispara outro.
