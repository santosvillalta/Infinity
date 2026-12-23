-- Guias para o Google, PR A (Arq 54 — docs/03-funcionalidades/GUIAS.md). ADITIVA: só cria as tabelas `guides` e `guide_old_slugs` e grava
-- os 3 guias do desenho aprovado como RASCUNHO, com o conteúdo técnico ainda por conferir (P1 a P7). Nada aparece na loja. Nada existente é alterado nem apagado; `products` e `categories` são só LIDAS,
-- para o link de cada peça apontar por identificador (peça que não existe = sem link). ON CONFLICT DO NOTHING: nunca grava por cima.
-- Rollback: docs/rollback/20261222140000_guides.down.sql.

CREATE TABLE "guides" (
  "id"           UUID        NOT NULL,
  "slug"         TEXT        NOT NULL,
  "status"       TEXT        NOT NULL DEFAULT 'draft',
  "sort_order"   INTEGER     NOT NULL DEFAULT 0,
  "draft"        JSONB       NOT NULL,
  "published"    JSONB,
  "version"      INTEGER     NOT NULL DEFAULT 1,
  "created_at"   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"   TIMESTAMPTZ NOT NULL,
  "published_at" TIMESTAMPTZ,
  "updated_by"   UUID,
  "published_by" UUID,
  CONSTRAINT "guides_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "guides_slug_format" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") <= 80),
  CONSTRAINT "guides_status" CHECK ("status" IN ('draft', 'published', 'archived')),
  CONSTRAINT "guides_draft_object" CHECK (jsonb_typeof("draft") = 'object'),
  -- no ar só com texto publicado e data: "publicado" sem conteúdo não existe
  CONSTRAINT "guides_published_complete" CHECK ("status" <> 'published' OR ("published" IS NOT NULL AND jsonb_typeof("published") = 'object' AND "published_at" IS NOT NULL))
);
CREATE UNIQUE INDEX "guides_slug_key" ON "guides"("slug");
CREATE INDEX "guides_status_sort_order_idx" ON "guides"("status", "sort_order");

CREATE TABLE "guide_old_slugs" (
  "old_slug"   TEXT        NOT NULL,
  "guide_id"   UUID        NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "guide_old_slugs_pkey" PRIMARY KEY ("old_slug")
);
CREATE INDEX "guide_old_slugs_guide_id_idx" ON "guide_old_slugs"("guide_id");
ALTER TABLE "guide_old_slugs" ADD CONSTRAINT "guide_old_slugs_guide_id_fkey" FOREIGN KEY ("guide_id") REFERENCES "guides"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3 guias do desenho aprovado; conteúdo técnico ainda por conferir (P1 a P7). As frases de P1 e P6 ficam só na conferência ("Acrescentar a frase"), fora do texto.
INSERT INTO "guides" ("id", "slug", "status", "sort_order", "draft", "updated_at")
SELECT '00000000-0000-4000-8000-0000000000a1', 'faixa-apagada-painel-de-led', 'draft', 1, (replace(replace(replace(replace($guide${
 "kind": "defeito",
 "crumb": "Faixa apagada",
 "title": "Faixa apagada no painel de LED: o que pode ser",
 "cardTitle": "Faixa apagada no painel de LED",
 "cardSummary": "O que o desenho da faixa indica e o que dá para conferir sem abrir nada.",
 "seoTitle": "Faixa apagada no painel de LED: o que pode ser",
 "seoDescription": "Faixa sem imagem na tela ou no telão de LED RGB: o que o desenho da faixa indica, o que conferir sem abrir nada e quando chamar a assistência.",
 "slug": "faixa-apagada-painel-de-led",
 "answer": "Uma faixa apagada costuma vir de um destes pontos: o *cabo flat* que leva o sinal, a *alimentação* do módulo, um *chip* do próprio módulo ou a *placa receptora*. O desenho da faixa mostra por onde começar.",
 "blocks": [
  {
   "type": "paragraph",
   "text": "Este guia é para tela ou telão de LED RGB, feito de módulos. Não é para luminária de teto.",
   "muted": true
  },
  {
   "type": "heading",
   "text": "O que o desenho da faixa indica"
  },
  {
   "type": "table",
   "head": [
    "O que você vê",
    "Por onde começar"
   ],
   "rows": [
    [
     "Linhas ou colunas apagadas dentro de um módulo",
     "Cabo flat; depois os chips que ligam as linhas (74HC138 e 4953) e o CI driver"
    ],
    [
     "Um grupo de pontos sem uma das cores",
     "CI driver"
    ],
    [
     "Um módulo inteiro apagado",
     "Plugue de energia do módulo e cabo flat"
    ],
    [
     "Vários módulos em fila apagados",
     "Entrada de sinal e energia do primeiro módulo da fila"
    ],
    [
     "Um canto inteiro do gabinete apagado",
     "A fonte que alimenta aquela área"
    ],
    [
     "Uma parte grande da tela sem imagem",
     "Também a placa receptora (receiving card)"
    ],
    [
     "Um ponto só apagado",
     "O LED (pixel); também pode ser solda ou trilha"
    ]
   ]
  },
  {
   "type": "paragraph",
   "text": "Isso indica por onde começar. Não é um diagnóstico.",
   "muted": true
  },
  {
   "type": "heading",
   "text": "O que dá para conferir sem abrir nada"
  },
  {
   "type": "list",
   "ordered": true,
   "items": [
    "Fotografe a tela ligada, de longe, mostrando a faixa inteira.",
    "Veja se a faixa é deitada ou em pé, se pega um módulo ou vários, e se aparece o tempo todo ou só às vezes.",
    "Troque o vídeo ou a imagem. Se a faixa continua no mesmo lugar, o defeito não está no conteúdo.",
    "Anote o que aconteceu antes: queda de energia, chuva, transporte ou manutenção."
   ]
  },
  {
   "type": "notice",
   "tone": "warn",
   "title": "Quando parar e chamar a assistência",
   "items": [
    "*Não abra a fonte.* Há alta tensão dentro dela.",
    "Medir energia, soldar e trocar chip é serviço para quem tem experiência e ferramenta.",
    "Antes de tocar em qualquer cabo ou placa de dentro, a tela precisa estar desligada.",
    "Cheiro de queimado, fumaça ou água dentro: desligue no disjuntor e chame a assistência."
   ]
  },
  {
   "type": "cta",
   "title": "A Infinity conserta",
   "text": "Na cidade de São Paulo, vamos até o local. Nas outras cidades, você envia o painel ou a Infinity busca, com o frete por sua conta, conforme a agenda. Relatório técnico assinado e 90 dias de garantia no serviço, conforme a lei.",
   "button": {
    "label": "Pedir avaliação do meu painel",
    "target": {
     "type": "maintenance"
    }
   }
  },
  {
   "type": "links",
   "title": "Peças relacionadas",
   "items": [
    {
     "label": "Circuitos integrados (CIs)",
     "target": {
      "type": "category",
      "id": "@@c:insumos-manutencao@@"
     }
    },
    {
     "label": "Folha de manutenção (circuit paper)",
     "target": {
      "type": "category",
      "id": "@@c:folha-de-manutencao-circuit-paper@@"
     }
    },
    {
     "label": "Fontes",
     "target": {
      "type": "category",
      "id": "@@c:fontes@@"
     }
    },
    {
     "label": "Placas receptoras",
     "target": {
      "type": "category",
      "id": "@@c:placas-receptoras@@"
     }
    }
   ]
  }
 ],
 "checks": [
  {
   "id": "P1",
   "question": "Podemos ensinar quem já faz manutenção a desligar da tomada e reencaixar o cabo flat? (Sugestão: não.)",
   "done": false,
   "sentence": "Se você já faz manutenção: com a tela desligada da tomada, veja se o cabo flat do primeiro módulo com defeito está bem encaixado."
  },
  {
   "id": "P2",
   "question": "A tabela do desenho da faixa e os 4 passos de conferência batem com o que você vê nos consertos?",
   "done": false
  },
  {
   "id": "P3",
   "question": "Podemos escrever: cheiro de queimado, fumaça ou água dentro, desligue no disjuntor e chame a assistência?",
   "done": false
  },
  {
   "id": "P7",
   "question": "O guia pode sair assinado como Infinity LED, sem o seu nome?",
   "done": false
  }
 ]
}$guide$::text,
  '@@c:insumos-manutencao@@', COALESCE((SELECT "id"::text FROM "categories" WHERE "slug" = 'insumos-manutencao'), '')),
  '@@c:folha-de-manutencao-circuit-paper@@', COALESCE((SELECT "id"::text FROM "categories" WHERE "slug" = 'folha-de-manutencao-circuit-paper'), '')),
  '@@c:fontes@@', COALESCE((SELECT "id"::text FROM "categories" WHERE "slug" = 'fontes'), '')),
  '@@c:placas-receptoras@@', COALESCE((SELECT "id"::text FROM "categories" WHERE "slug" = 'placas-receptoras'), '')))::jsonb, CURRENT_TIMESTAMP
ON CONFLICT DO NOTHING;

INSERT INTO "guides" ("id", "slug", "status", "sort_order", "draft", "updated_at")
SELECT '00000000-0000-4000-8000-0000000000a2', 'qual-ci-o-modulo-usa', 'draft', 2, (replace(replace(replace(replace($guide${
 "kind": "peca",
 "crumb": "Qual CI o módulo usa",
 "title": "Qual CI o módulo usa",
 "cardTitle": "Qual CI o módulo usa",
 "cardSummary": "Onde está o código do chip e o que conferir antes de comprar.",
 "seoTitle": "Qual CI o módulo de LED usa e como achar a peça certa",
 "seoDescription": "O código do CI está escrito no próprio chip, no verso do módulo de LED RGB. Veja o que anotar e o que conferir antes de comprar a reposição.",
 "slug": "qual-ci-o-modulo-usa",
 "answer": "O código está *escrito no próprio chip*, no verso do módulo. Anote o código inteiro, letra por letra (por exemplo, `ICND2153AP` ou `C8455QP`), e compre exatamente esse.",
 "blocks": [
  {
   "type": "heading",
   "text": "O módulo tem chips diferentes"
  },
  {
   "type": "table",
   "head": [
    "Chip",
    "O que faz"
   ],
   "rows": [
    [
     "CI driver (o que costuma ser chamado de “CI do módulo”)",
     "Controla a corrente e acende os LEDs. O ICND2153, por exemplo, tem 16 saídas."
    ],
    [
     "74HC245",
     "Reforça os sinais que chegam pelo cabo flat."
    ],
    [
     "74HC138",
     "Escolhe qual linha acende."
    ]
   ]
  },
  {
   "type": "paragraph",
   "text": "Os nomes acima são exemplos: cada módulo pode usar outros.",
   "muted": true
  },
  {
   "type": "heading",
   "text": "Como achar o código"
  },
  {
   "type": "list",
   "ordered": true,
   "items": [
    "Se o módulo está instalado na tela, deixe a retirada com quem tem experiência.",
    "No verso, procure os chips iguais que se repetem.",
    "Fotografe de perto, com boa luz, o que está escrito neles.",
    "Anote o código completo, incluindo as letras do fim."
   ]
  },
  {
   "type": "heading",
   "text": "Antes de comprar, confira"
  },
  {
   "type": "list",
   "ordered": false,
   "items": [
    "*O código inteiro.* As letras do fim mudam o formato: o ICND2153AP é um chip SSOP-24 e o ICND2153AN é QFN-24. Um não entra no lugar do outro.",
    "*O formato e a posição das pernas* (pinagem) iguais aos do chip original.",
    "*Não misture* drivers diferentes no mesmo módulo.",
    "A troca exige estação de retrabalho (ar quente) e proteção contra descarga eletrostática.",
    "Vai trocar o módulo ou a placa receptora? Informe o CI: a placa é configurada conforme o módulo."
   ]
  },
  {
   "type": "notice",
   "tone": "info",
   "title": "Não achou o código?",
   "text": "Mande a foto do chip e do verso do módulo, que a Infinity ajuda a conferir.",
   "button": {
    "label": "Mandar a foto pelo WhatsApp",
    "target": {
     "type": "whatsapp"
    }
   }
  },
  {
   "type": "links",
   "title": "CIs no catálogo",
   "items": [
    {
     "label": "CI ICND2153AP Chipone",
     "target": {
      "type": "product",
      "id": "@@p:ci-icnd2153ap-chipone-para-reposicao@@"
     }
    },
    {
     "label": "Kit com 10 CIs ICND2153AP",
     "target": {
      "type": "product",
      "id": "@@p:kit-10-un-ci-icnd2153ap-chiphone-para-reposicao@@"
     }
    },
    {
     "label": "CI Driver C8455QP (10 unidades)",
     "target": {
      "type": "product",
      "id": "@@p:ci-ic-c8455qp-driver-led-chipfountain-reposicao-modulo-painel-led@@"
     }
    },
    {
     "label": "Ver todos os CIs",
     "target": {
      "type": "category",
      "id": "@@c:insumos-manutencao@@"
     }
    }
   ]
  },
  {
   "type": "cta",
   "title": "Prefere não mexer?",
   "text": "Mande o painel ou peça a avaliação.",
   "button": {
    "label": "Manutenção de painel de LED",
    "target": {
     "type": "maintenance"
    }
   }
  }
 ],
 "checks": [
  {
   "id": "P4",
   "question": "No verso do módulo, os chips iguais que se repetem são os CIs driver?",
   "done": false
  },
  {
   "id": "P5",
   "question": "Se o cliente mandar a foto do chip, você ajuda a identificar, mesmo quando a loja não tem aquele CI?",
   "done": false
  },
  {
   "id": "P7",
   "question": "O guia pode sair assinado como Infinity LED, sem o seu nome?",
   "done": false
  }
 ]
}$guide$::text,
  '@@p:ci-icnd2153ap-chipone-para-reposicao@@', COALESCE((SELECT "id"::text FROM "products" WHERE "slug" = 'ci-icnd2153ap-chipone-para-reposicao'), '')),
  '@@p:kit-10-un-ci-icnd2153ap-chiphone-para-reposicao@@', COALESCE((SELECT "id"::text FROM "products" WHERE "slug" = 'kit-10-un-ci-icnd2153ap-chiphone-para-reposicao'), '')),
  '@@p:ci-ic-c8455qp-driver-led-chipfountain-reposicao-modulo-painel-led@@', COALESCE((SELECT "id"::text FROM "products" WHERE "slug" = 'ci-ic-c8455qp-driver-led-chipfountain-reposicao-modulo-painel-led'), '')),
  '@@c:insumos-manutencao@@', COALESCE((SELECT "id"::text FROM "categories" WHERE "slug" = 'insumos-manutencao'), '')))::jsonb, CURRENT_TIMESTAMP
ON CONFLICT DO NOTHING;

INSERT INTO "guides" ("id", "slug", "status", "sort_order", "draft", "updated_at")
SELECT '00000000-0000-4000-8000-0000000000a3', 'diferenca-p2-5-p3-9-p4', 'draft', 3, (replace(replace(replace(replace(replace(replace($guide${
 "kind": "peca",
 "crumb": "P2.5, P3.9 e P4",
 "title": "P2.5, P3.9 e P4: qual a diferença",
 "cardTitle": "P2.5, P3.9 e P4: qual a diferença",
 "cardSummary": "O que é o número P, como medir e o que muda na peça.",
 "seoTitle": "P2.5, P3.9 ou P4: qual a diferença no painel de LED",
 "seoDescription": "O número P é a distância em milímetros entre os pontos da tela de LED RGB. Veja como medir o seu módulo e o que muda na hora de comprar a peça.",
 "slug": "diferenca-p2-5-p3-9-p4",
 "answer": "O número depois do *P* é a distância, em milímetros, entre o centro de um ponto de luz (pixel) e o centro do vizinho. No P2.5 são 2,5 mm; no P3.9, cerca de 3,9 mm; no P4, 4 mm. *Quanto menor o número, mais pontos cabem no mesmo espaço.*",
 "blocks": [
  {
   "type": "dots",
   "caption": "Desenho ilustrativo: o mesmo espaço com pontos mais juntos e mais afastados.",
   "figures": [
    {
     "label": "P2.5",
     "spacing": "close"
    },
    {
     "label": "P4",
     "spacing": "wide"
    }
   ]
  },
  {
   "type": "heading",
   "text": "Lado a lado"
  },
  {
   "type": "table",
   "head": [
    "Modelo",
    "Entre pontos",
    "Módulo comum",
    "Pontos no módulo",
    "Pontos em 1 m²"
   ],
   "rows": [
    [
     "P2.5",
     "2,5 mm",
     "320 × 160 mm",
     "128 × 64",
     "160.000"
    ],
    [
     "P3.9",
     "3,91 mm",
     "250 × 250 mm",
     "64 × 64",
     "65.536"
    ],
    [
     "P4",
     "4 mm",
     "256 × 128 mm",
     "64 × 32",
     "62.500"
    ]
   ]
  },
  {
   "type": "paragraph",
   "text": "P3.9 e P4 têm números parecidos, mas os módulos comuns têm tamanhos diferentes: um não é peça do outro.",
   "muted": true
  },
  {
   "type": "heading",
   "text": "Como descobrir o P do seu módulo"
  },
  {
   "type": "list",
   "ordered": true,
   "items": [
    "Com a tela desligada, meça a largura do módulo em milímetros.",
    "Conte quantos pontos há nessa largura.",
    "Divida: 320 mm ÷ 128 pontos = 2,5. É um P2.5."
   ]
  },
  {
   "type": "paragraph",
   "text": "Atalho: meça do centro do 1º ponto ao centro do 11º e divida por 10.",
   "muted": true
  },
  {
   "type": "heading",
   "text": "O que muda na compra da peça"
  },
  {
   "type": "list",
   "ordered": false,
   "items": [
    "*LED (pixel):* o tamanho do LED muda. Nas peças da loja: P2.5 usa 1415 ou 1515; P3.9 interno usa 2121; P3.9 externo usa 1921; P4 usa 1921 ou 2121.",
    "*Folha de manutenção:* escolha pelo P e compare o desenho das trilhas com o seu módulo.",
    "*CI:* se escolhe pelo código escrito no chip, não pelo P.",
    "*Placa receptora:* ela tem um limite de pontos. Com P menor há mais pontos na mesma área, então cada placa cobre uma área menor."
   ]
  },
  {
   "type": "notice",
   "tone": "info",
   "title": "Atenção",
   "text": "O mesmo P e o mesmo tamanho de LED não garantem que a peça serve. Confira polaridade e desenho, ou mande uma foto."
  },
  {
   "type": "links",
   "title": "Peças por P",
   "items": [
    {
     "label": "Folha de manutenção P2.5",
     "target": {
      "type": "product",
      "id": "@@p:pcb-folha-de-manutencao-p2-5-para-led-smd-1415-e-1515-painel-led@@"
     }
    },
    {
     "label": "Folha de manutenção P3.9",
     "target": {
      "type": "product",
      "id": "@@p:pcb-modulo-led-p3-9@@"
     }
    },
    {
     "label": "Pixels 2121, P3.9 interno",
     "target": {
      "type": "product",
      "id": "@@p:pixel-led-p3-9-indoor@@"
     }
    },
    {
     "label": "100 pixels 1921, P3.9 externo",
     "target": {
      "type": "product",
      "id": "@@p:kit-100-pixels-led-smd-1921-rgb-p3-9-outdoor-reposicao-painel-led@@"
     }
    },
    {
     "label": "Folha de manutenção P4.0",
     "target": {
      "type": "product",
      "id": "@@p:pcb-folha-de-manutencao-circuit-paper-p4-0-para-led-smd-1921-e-2121@@"
     }
    },
    {
     "label": "Ver todos os pixels",
     "target": {
      "type": "category",
      "id": "@@c:pixels-lampadas@@"
     }
    }
   ]
  },
  {
   "type": "cta",
   "title": "Prefere não mexer?",
   "text": "Mande o painel ou peça a avaliação.",
   "button": {
    "label": "Manutenção de painel de LED",
    "target": {
     "type": "maintenance"
    }
   }
  }
 ],
 "checks": [
  {
   "id": "P6",
   "question": "O P costuma vir escrito no verso ou na etiqueta dos módulos que você conserta?",
   "done": false,
   "sentence": "Muitas vezes o P vem escrito no verso ou na etiqueta do módulo."
  },
  {
   "id": "P7",
   "question": "O guia pode sair assinado como Infinity LED, sem o seu nome?",
   "done": false
  }
 ]
}$guide$::text,
  '@@p:pcb-folha-de-manutencao-p2-5-para-led-smd-1415-e-1515-painel-led@@', COALESCE((SELECT "id"::text FROM "products" WHERE "slug" = 'pcb-folha-de-manutencao-p2-5-para-led-smd-1415-e-1515-painel-led'), '')),
  '@@p:pcb-modulo-led-p3-9@@', COALESCE((SELECT "id"::text FROM "products" WHERE "slug" = 'pcb-modulo-led-p3-9'), '')),
  '@@p:pixel-led-p3-9-indoor@@', COALESCE((SELECT "id"::text FROM "products" WHERE "slug" = 'pixel-led-p3-9-indoor'), '')),
  '@@p:kit-100-pixels-led-smd-1921-rgb-p3-9-outdoor-reposicao-painel-led@@', COALESCE((SELECT "id"::text FROM "products" WHERE "slug" = 'kit-100-pixels-led-smd-1921-rgb-p3-9-outdoor-reposicao-painel-led'), '')),
  '@@p:pcb-folha-de-manutencao-circuit-paper-p4-0-para-led-smd-1921-e-2121@@', COALESCE((SELECT "id"::text FROM "products" WHERE "slug" = 'pcb-folha-de-manutencao-circuit-paper-p4-0-para-led-smd-1921-e-2121'), '')),
  '@@c:pixels-lampadas@@', COALESCE((SELECT "id"::text FROM "categories" WHERE "slug" = 'pixels-lampadas'), '')))::jsonb, CURRENT_TIMESTAMP
ON CONFLICT DO NOTHING;
