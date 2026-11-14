/**
 * Layout único dos e-mails (docs/03-funcionalidades/EMAILS_IDENTIDADE_VISUAL.md): marca, ~600 px, celular, modo escuro, versão
 * texto sempre, TUDO escapado, link e imagem só do próprio site (WhatsApp/e-mail de Empresa validados), nunca lança erro.
 * Funções puras (sem banco).
 */
import { describe, expect, it, vi } from "vitest";
import { buildBrand, escapeHtml, renderEmail, type EmailBlock } from "../email-layout";

const SITE = "https://loja.exemplo.com";
const brand = (extra: Parameters<typeof buildBrand>[0] = {}, site = SITE) => buildBrand({ name: "Infinity Technology", ...extra }, site);
const full = brand({ whatsappUrl: "https://wa.me/5511999990000", whatsappDigits: "11999990000", email: "contato@loja.exemplo.com" });
const mail = (over: Partial<Parameters<typeof renderEmail>[0]> = {}) => renderEmail({ subject: "Assunto", title: "Título", brand: full, blocks: [{ kind: "p", text: "Olá." }], ...over });
const links = (html: string) => [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]!);

describe("estrutura do layout", () => {
  it("documento completo, 600 px, celular, modo escuro, sem script e sem recurso externo além da marca", () => {
    const { html } = mail();
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toContain('lang="pt-BR"');
    expect(html).toContain('name="viewport"');
    expect(html).toContain('name="color-scheme" content="light dark"');
    expect(html).toContain("prefers-color-scheme: dark");
    expect(html).toContain("max-width:600px");
    expect(html).toContain('width="600"');
    expect(html).toMatch(/@media \(max-width: ?480px\)/);
    expect(html).not.toMatch(/<script|<link|@import|<iframe|<form|javascript:|url\(/i);
    expect(html.match(/<img\b/g)).toHaveLength(1);                       // só a marca
  });

  it("marca: faixa RGB, nome da loja em TEXTO (cabeçalho legível sem imagem) e ∞", () => {
    const { html } = mail();
    for (const c of ["#ff3355", "#1fe07a", "#2d6bff"]) expect(html).toContain(c);
    expect(html).toContain("Infinity");
    expect(html).toContain("Technology");
    expect(html).toContain('alt=""');                                     // imagem decorativa: o nome da loja já está em texto ao lado (WCAG 1.1.1)
    expect(html).toContain(`src="${SITE}/email/infinity-mark.png"`);
    expect(links(html)).toContain(SITE);                                  // a marca leva ao site
  });

  it("sem endereço público para a imagem (produção em localhost): sem <img>, o nome continua lá", () => {
    const b = { ...full, logoUrl: null };
    const { html } = mail({ brand: b });
    expect(html).not.toMatch(/<img\b/);
    expect(html).toContain("Infinity");
    expect(html).toContain("∞");
  });

  it("título aparece uma vez como cabeçalho; botão no padrão do site (grafite, texto claro) com variação escura", () => {
    const { html } = mail({ cta: { label: "Ver pedido", href: `${SITE}/p/1` } });
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("#16181d");                                   // tinta/botão do site
    expect(html).toContain("#ededea");                                   // tinta no escuro
    expect(html).toContain("#0f1013");                                   // fundo no escuro
    expect(html).toMatch(/<a [^>]*href="https:\/\/loja\.exemplo\.com\/p\/1"[^>]*>Ver pedido<\/a>/);
  });
});

describe("tudo escapado", () => {
  const evil = `<img src=x onerror=alert(1)> & "q" 'a' <script>x</script>`;
  it("título, parágrafos, itens, opção, código, nota, fatos, rodapé, nome da loja e contatos", () => {
    const blocks: EmailBlock[] = [
      { kind: "p", text: evil }, { kind: "lead", text: evil }, { kind: "note", text: evil }, { kind: "code", code: evil },
      { kind: "facts", rows: [{ label: evil, value: evil }] },
      { kind: "items", rows: [{ name: evil, option: evil, qty: 2, amount: evil }], totals: [{ label: evil, value: evil }] },
    ];
    const b = buildBrand({ name: evil, whatsappUrl: "https://wa.me/5511999990000", whatsappDigits: "11999990000", email: "contato@loja.exemplo.com" }, SITE);
    const { html, subject } = renderEmail({ subject: evil, title: evil, blocks, footer: evil, brand: b, cta: { label: evil, href: `${SITE}/x?a=1&b="2"<3` } });
    expect(html).not.toMatch(/<img src=x|<script>x|onerror=alert\(1\)>/);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&quot;q&quot;");
    expect(html).toContain("&#39;a&#39;");
    expect(html).toContain(`href="${SITE}/x?a=1&amp;b=&quot;2&quot;&lt;3"`);
    expect(subject).toBe(evil);                                          // assunto não é HTML: o provedor o trata como texto
    expect(escapeHtml(`'"<>&`)).toBe("&#39;&quot;&lt;&gt;&amp;");
  });
});

describe("link só do próprio site", () => {
  it("botão do próprio site vira link; texto traz 'Rótulo: endereço'", () => {
    const e = mail({ cta: { label: "Ver", href: `${SITE}/minha-conta/pedidos/9?x=1&y=2` } });
    expect(links(e.html)).toContain(`${SITE}/minha-conta/pedidos/9?x=1&amp;y=2`);
    expect(e.text).toContain(`Ver: ${SITE}/minha-conta/pedidos/9?x=1&y=2`);
  });

  it("endereço de fora, parecido, com credencial, protocolo estranho ou relativo: o botão some (HTML e texto), sem erro", () => {
    for (const href of ["https://evil.example/x", "https://loja.exemplo.com.evil.example/x", "https://loja.exemplo.com@evil.example/x",
      "javascript:alert(1)", "data:text/html,<b>x</b>", "//evil.example/x", "/minha-conta", "ftp://loja.exemplo.com/x", "http://loja.exemplo.com/x", ""]) {
      const e = mail({ cta: { label: "Clique", href } });
      expect(links(e.html).filter((l) => l !== SITE && !l.startsWith("https://wa.me/") && !l.startsWith("mailto:")), href).toEqual([]);
      expect(e.html, href).not.toContain("Clique");
      expect(e.text, href).not.toContain("Clique");
      expect(e.text, href).not.toMatch(/evil\.example|javascript:|data:text/);
    }
  });

  it("endereço do site no meio do parágrafo vira link; endereço de fora fica como texto, sem link", () => {
    const e = mail({ blocks: [{ kind: "p", text: `Entre em ${SITE}/entrar. Ou veja https://evil.example/x e depois ${SITE}/esqueci-minha-senha)` }] });
    const l = links(e.html);
    expect(l).toContain(`${SITE}/entrar`);                                // o ponto final não entra no link
    expect(l).toContain(`${SITE}/esqueci-minha-senha`);
    expect(l.some((x) => x.includes("evil"))).toBe(false);
    expect(e.html).toContain("https://evil.example/x");                   // continua legível, como texto
    expect(e.text).toContain(`Entre em ${SITE}/entrar. Ou veja https://evil.example/x`);   // o texto não muda
  });

  it("link explícito no texto: só do site ou WhatsApp wa.me/dígitos; qualquer outro vira texto sem link", () => {
    const e = mail({ blocks: [{ kind: "p", text: [{ b: "Nota:" }, " peça pelo ", { a: "WhatsApp", href: "https://wa.me/5511999990000" }, " ou ", { a: "Atendimento", href: `${SITE}/institucional/contato` },
      " ou ", { a: "Fora", href: "https://evil.example/x" }, " ou ", { a: "Falso", href: "https://wa.me.evil.example/5511999990000" }, " ou ", { a: "Letras", href: "https://wa.me/abc" }] }] });
    const l = links(e.html);
    expect(l).toContain("https://wa.me/5511999990000");
    expect(l).toContain(`${SITE}/institucional/contato`);
    expect(l.some((x) => /evil|abc/.test(x))).toBe(false);
    expect(e.html).toContain("Fora");
    expect(e.text).toContain("WhatsApp (https://wa.me/5511999990000)");
    expect(e.text).not.toMatch(/evil\.example|wa\.me\/abc/);
  });
});

describe("endereço longo no celular", () => {
  it("parágrafos e a linha 'copie o endereço' quebram em vez de estourar a largura", () => {
    const e = mail({ cta: { label: "Ver", href: `${SITE}/minha-conta/pedidos/${"x".repeat(80)}` } });
    expect(e.html).toMatch(/overflow-wrap:anywhere/);
    expect(e.html.match(/overflow-wrap:anywhere/g)!.length).toBeGreaterThanOrEqual(3);     // p do conteúdo, linha do endereço, rodapé
  });
});

describe("sem HTML cru (revisão do #68, M-1): `extra` não existe; `footer` sim", () => {
  const evil = [
    '<a href="https://evil.example/pix">Confirme o PIX</a>', '<img src="https://tracker.example/p.gif">', '<a href="&#106;avascript:alert(1)">x</a>',
    '<div style="background:url(https://evil.example/x)">x</div>', '<!--[if mso]><a href="https://evil.example">Pague aqui</a><![endif]-->',
    '</td></tr></table><a href="https://wa.me/5599999999999">Outro WhatsApp</a>', "<script>alert(1)</script>",
  ];
  it("um `extra` passado por engano (JS, versão antiga do #64) é IGNORADO: nada dele chega ao HTML nem ao texto", () => {
    for (const html of evil) {
      const e = renderEmail({ subject: "s", title: "t", brand: full, paragraphs: ["ok"], extra: { html, text: ["LINHA-EXTRA"] } } as never);
      expect(e.html, html).not.toContain("evil.example");
      expect(e.html, html).not.toContain("tracker.example");
      expect(e.html, html).not.toContain("5599999999999");
      expect(e.html, html).not.toContain("javascript");
      expect(e.html, html).not.toContain("<script");
      expect(e.text, html).not.toContain("LINHA-EXTRA");
      expect(e.html, html).toContain("ok");
    }
  });
  it("falso positivo antigo: cidade 'Campinas onclick=1' num bloco ESTRUTURADO sai inteira (escapada), sem apagar nada", () => {
    const e = mail({ blocks: [{ kind: "facts", rows: [{ label: "Destino", value: "Campinas onclick=1" }] }, { kind: "items", rows: [{ name: "Placa onboard =5V", qty: 1 }] }] });
    expect(e.html).toContain("Campinas onclick=1");
    expect(e.html).toContain("Placa onboard =5V");
    expect(e.text).toContain("Destino: Campinas onclick=1");
  });
  it("footer substitui a assinatura (usado pelo atendimento e pelo 'Falar com o cliente', #62)", () => {
    const e = renderEmail({ subject: "s", title: "t", brand: full, paragraphs: ["ok"], footer: "Aviso automático da loja." });
    expect(e.text.trimEnd().split("\n").at(-1)).toBe("Aviso automático da loja.");
    expect(e.html).toContain("Aviso automático da loja.");
  });
});

describe("tabela de itens para o aviso de venda (#64): foto, opção, valor unitário, total, frete e destino — tudo estruturado", () => {
  it("linha com 'N × preço' abaixo do nome, valor da linha, foto do site; frete/destino em fatos; total em destaque; tudo escapado", () => {
    const e = mail({ blocks: [
      { kind: "items", photos: true, rows: [{ name: "Placa <P39>", option: "Kit & cabo", qty: 2, unit: "R$ 10,00 cada", amount: "R$ 20,00", imageUrl: `${SITE}/uploads/a.jpg` }, { name: "Fonte", qty: 1, unit: "R$ 30,00 cada", amount: "R$ 30,00", imageUrl: null }],
        totals: [{ label: "Total do pedido", value: "R$ 50,00", strong: true }] },
      { kind: "facts", rows: [{ label: "Frete", value: "PAC <b>" }, { label: "Destino", value: "Campinas/SP (endereço completo no painel)" }] }] });
    for (const s of ["Placa &lt;P39&gt;", "Kit &amp; cabo", "R$ 10,00 cada", "R$ 20,00", "R$ 50,00", "PAC &lt;b&gt;", "Campinas/SP"]) expect(e.html, s).toContain(s);
    expect(e.html).toContain(`src="${SITE}/uploads/a.jpg"`);
    expect(e.html).toContain("sem foto");
    for (const t of ["2× Placa <P39> (Kit & cabo) — R$ 10,00 cada — R$ 20,00", "Total do pedido: R$ 50,00", "Frete: PAC <b>", "Destino: Campinas/SP (endereço completo no painel)"]) expect(e.text, t).toContain(t);
  });
  it("foto de origem configurada (S3/R2) vale; qualquer outra origem vira 'sem foto'", () => {
    const b = buildBrand({ name: "Infinity Technology" }, SITE, "https://cdn.exemplo.com/loja");
    const e = renderEmail({ subject: "s", title: "t", brand: b, blocks: [{ kind: "items", photos: true, rows: [
      { name: "A", qty: 1, imageUrl: "https://cdn.exemplo.com/loja/a.jpg" }, { name: "B", qty: 1, imageUrl: "https://cdn.exemplo.com.evil.example/b.jpg" }, { name: "C", qty: 1, imageUrl: "https://outro.exemplo.com/c.jpg" }] }] });
    expect(e.html).toContain('src="https://cdn.exemplo.com/loja/a.jpg"');
    expect(e.html).not.toContain("evil.example");
    expect(e.html).not.toContain("outro.exemplo.com");
    expect(e.html.match(/sem foto/g)).toHaveLength(2);
  });
});

describe("botão por item e lista sem quantidade (convite para avaliar, R-218)", () => {
  it("cada item pode ter um botão do PRÓPRIO site; sem a coluna 'N×'; texto leva 'Rótulo: endereço'; tudo escapado", () => {
    const e = renderEmail({ subject: "s", title: "t", brand: full, blocks: [{ kind: "items", photos: true, noQty: true, rows: [
      { name: "Placa <P39>", qty: 1, action: { label: "Avaliar", href: `${SITE}/avaliar/abc.def` } }, { name: "Fonte", qty: 1, action: { label: "Avaliar", href: `${SITE}/avaliar/ghi` } }] }] });
    expect(e.html.match(/>Avaliar</g)).toHaveLength(2);
    expect(e.html).toContain(`href="${SITE}/avaliar/abc.def"`);
    expect(e.html).toContain("Placa &lt;P39&gt;");
    expect(e.html).not.toMatch(/\d×/);
    expect(e.text).toContain(`Avaliar: ${SITE}/avaliar/abc.def`);
    expect(e.text).toContain("Placa <P39>");
    expect(e.text).not.toMatch(/\d× /);
  });
  it("botão com endereço de FORA do site é descartado (HTML e texto) — nunca vira link", () => {
    const e = renderEmail({ subject: "s", title: "t", brand: full, blocks: [{ kind: "items", noQty: true, rows: [
      { name: "A", qty: 1, action: { label: "Avaliar", href: "https://evil.example/avaliar/x" } }, { name: "B", qty: 1, action: { label: "Avaliar", href: "javascript:alert(1)" } }] }] });
    expect(e.html).not.toContain("evil.example"); expect(e.html).not.toContain("javascript:"); expect(e.html).not.toContain(">Avaliar<");
    expect(e.text).not.toContain("evil.example"); expect(e.text).not.toContain("javascript:");
  });
  it("os itens de sempre (com quantidade, sem botão) não mudam", () => {
    const e = mail({ blocks: [{ kind: "items", rows: [{ name: "Fonte", qty: 3, amount: "R$ 30,00" }] }] });
    expect(e.html).toContain("3×"); expect(e.text).toContain("3× Fonte — R$ 30,00");
  });
});

describe("texto de prévia (caixa de entrada)", () => {
  it("oculto, com a 1ª frase do e-mail escapada e curta — nunca o código", () => {
    const e = renderEmail({ subject: "s", title: "t", brand: full, blocks: [{ kind: "p", text: `Seu código para entrar: <b> ${"x".repeat(200)}` }, { kind: "code", code: "482913" }] });
    const m = /<div style="display:none[^>]*>([^<]*)<\/div>/.exec(e.html);
    expect(m).not.toBeNull();
    expect(m![1]).toContain("Seu código para entrar: &lt;b&gt; xxx");
    expect(m![1].replace(/(&nbsp;|&zwnj;)/g, "").length).toBeLessThanOrEqual(110 + 20);
    expect(m![1]).not.toContain("482913");
    expect(e.html.indexOf('display:none')).toBeLessThan(e.html.indexOf("<h1"));          // vem antes do cabeçalho
  });
  it("sem frase de abertura (o 1º bloco é o código ou não há blocos): sem prévia", () => {
    expect(renderEmail({ subject: "s", title: "t", brand: full, blocks: [{ kind: "code", code: "482913" }] }).html).not.toContain("display:none");
    expect(renderEmail({ subject: "s", title: "t", brand: full }).html).not.toContain("display:none");
  });
});

describe("WhatsApp: só o DA LOJA vira link (B-2); outro número em texto livre fica texto", () => {
  it("o número da loja vira link; outro wa.me — também com dígitos, ex.: código de rastreio digitado por um operador — fica como texto", () => {
    const e = mail({ blocks: [{ kind: "p", text: "Fale em https://wa.me/5511999990000. Não: https://wa.me/5599999999999 nem https://wa.me.evil.example/5511999990000 nem https://wa.me/abc" }] });
    const l = links(e.html);
    expect(l.filter((x) => x.startsWith("https://wa.me/"))).toEqual(["https://wa.me/5511999990000", "https://wa.me/5511999990000"]);   // o do texto + o do rodapé
    expect(e.html).toContain("https://wa.me/5599999999999");                                   // legível, sem link
    expect(e.html).toContain("https://wa.me.evil.example/5511999990000");
  });
  it("link explícito: outro número também vira texto; sem WhatsApp na loja, nenhum wa.me vira link", () => {
    const e = mail({ blocks: [{ kind: "p", text: [{ a: "outro", href: "https://wa.me/5599999999999" }] }] });
    expect(links(e.html).some((x) => x.includes("5599999999999"))).toBe(false);
    const sem = renderEmail({ subject: "s", title: "t", brand: brand(), blocks: [{ kind: "p", text: "https://wa.me/5511999990000" }] });
    expect(links(sem.html).some((x) => x.startsWith("https://wa.me/"))).toBe(false);
  });
});

describe("endereço com barra invertida (B-3) e e-mail de contato com '?' (M-2d)", () => {
  it("endereço com barra invertida (o parser WHATWG lê um host, outro parser lê outro): descartado no botão e no texto", () => {
    for (const href of ["https://loja.exemplo.com\\@evil.example/x", "https://loja.exemplo.com/a\\b", `${SITE}/x\\y`]) {
      const e = mail({ cta: { label: "Clique", href }, blocks: [{ kind: "p", text: `veja ${href}` }] });
      expect(e.html.includes("Clique"), href).toBe(false);
      expect(links(e.html).filter((l) => l !== SITE && !l.startsWith("https://wa.me/") && !l.startsWith("mailto:")), href).toEqual([]);
    }
  });
  it("e-mail de Empresa só vira mailto: se for um endereço simples — nada de ?bcc=, &, %, aspas ou vírgula", () => {
    for (const bad of ["a@loja.exemplo.com?bcc=x@evil.example", "a@loja.exemplo.com?subject=oi", "a&b@loja.exemplo.com", "a%40evil@x.com", "a@x.com,b@evil.example", "a b@x.com", "a@x"]) {
      const b = buildBrand({ name: "Loja", email: bad });
      expect(b.email, bad).toBeNull();
      expect(mail({ brand: b }).html, bad).not.toMatch(/mailto:/);
    }
    for (const ok of ["contato@loja.exemplo.com", "joao.silva+loja@exemplo.com.br", "a-b_c@sub.exemplo.com"]) expect(buildBrand({ name: "Loja", email: ok }).email, ok).toBe(ok);
  });
});

describe("rastro quando algo é descartado (B-7): aviso no log, sem dado pessoal", () => {
  it("botão de fora do site descartado → console.warn com o RÓTULO do botão, nunca o endereço", () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      mail({ cta: { label: "Ver pedido", href: "https://evil.example/x?token=SEGREDO" } });
      expect(spy).toHaveBeenCalledTimes(1);
      const msg = String(spy.mock.calls[0]!.join(" "));
      expect(msg).toMatch(/botão/);
      expect(msg).not.toMatch(/evil|SEGREDO|token/);
      spy.mockClear(); mail({ cta: { label: "Ver", href: `${SITE}/ok` } });
      expect(spy).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });
});

describe("frase antes e depois do botão", () => {
  it("hint: no HTML antes do botão; no texto só quando não há textLine. after: depois do botão, nos dois", () => {
    const href = `${SITE}/meus-pedidos`;
    const a = mail({ cta: { label: "Acompanhar pedido", href, hint: "Use o número do pedido." }, after: "Se não foi você, ignore." });
    expect(a.html.indexOf("Use o número do pedido.")).toBeLessThan(a.html.indexOf("Acompanhar pedido"));
    expect(a.html.indexOf("Se não foi você, ignore.")).toBeGreaterThan(a.html.indexOf("Acompanhar pedido"));
    expect(a.text).toMatch(/Use o número do pedido\.\n\nAcompanhar pedido: .*\n\nSe não foi você, ignore\./);
    const b = mail({ cta: { label: "Acompanhar pedido", href, hint: "Use o número do pedido.", textLine: `Acompanhe em ${href}` } });
    expect(b.text).toContain(`Acompanhe em ${href}`);
    expect(b.text).not.toContain("Use o número do pedido.");              // a textLine já a contém
  });
  it("botão descartado (endereço de fora): a frase 'antes' também some do texto, e a 'depois' continua", () => {
    const e = mail({ cta: { label: "Ver", href: "https://evil.example/x", hint: "Use o código." }, after: "Ignore se não pediu." });
    expect(e.text).not.toContain("Use o código.");
    expect(e.text).toContain("Ignore se não pediu.");
  });
});

describe("versão texto (sempre, do mesmo modelo)", () => {
  it("título, blocos, itens, total, botão, contatos e rodapé — sem nenhuma tag", () => {
    const e = renderEmail({ subject: "S", title: "Pedido 12 recebido", brand: full, footer: "Aviso automático.",
      blocks: [{ kind: "p", text: "Recebemos seu pedido." }, { kind: "lead", text: "Tudo certo." },
        { kind: "items", rows: [{ name: "Placa P39", option: "Kit 2", qty: 3 }, { name: "Fonte", qty: 1 }], totals: [{ label: "Total", value: "R$ 49,75", strong: true }] },
        { kind: "facts", rows: [{ label: "Frete", value: "PAC" }] }, { kind: "code", code: "123456" }, { kind: "note", text: "Nota fiscal: sob pedido." }],
      cta: { label: "Acompanhar pedido", href: `${SITE}/meus-pedidos`, textLine: `Acompanhe em ${SITE}/meus-pedidos` } });
    expect(e.text.split("\n")[0]).toBe("Pedido 12 recebido");
    for (const s of ["Recebemos seu pedido.", "Tudo certo.", "3× Placa P39 (Kit 2)", "1× Fonte", "Total: R$ 49,75", "Frete: PAC", "123456", "Nota fiscal: sob pedido.",
      `Acompanhe em ${SITE}/meus-pedidos`, "WhatsApp: https://wa.me/5511999990000", "E-mail: contato@loja.exemplo.com", "Aviso automático."]) expect(e.text, s).toContain(s);
    expect(e.text).not.toMatch(/<[a-z!/]/i);
    expect(e.text).not.toMatch(/&amp;|&lt;|&quot;/);
  });

  it("sem rodapé explícito, assina com o nome da loja", () => {
    expect(mail({ brand: brand() }).text.trimEnd().split("\n").at(-1)).toBe("Infinity Technology");
  });
});

describe("contatos de Empresa no rodapé", () => {
  it("WhatsApp e e-mail, quando há: link wa.me e mailto, número formatado", () => {
    const { html, text } = mail();
    expect(links(html)).toEqual(expect.arrayContaining(["https://wa.me/5511999990000", "mailto:contato@loja.exemplo.com"]));
    expect(html).toContain("(11) 99999-0000");
    expect(text).toContain("WhatsApp: https://wa.me/5511999990000");
  });
  it("só um dos dois, ou nenhum: sem link vazio, sem 'undefined', sem rótulo órfão", () => {
    const onlyMail = mail({ brand: brand({ email: "contato@loja.exemplo.com" }) });
    expect(onlyMail.html).not.toMatch(/WhatsApp|wa\.me/);
    expect(onlyMail.text).not.toMatch(/WhatsApp/);
    const onlyWa = mail({ brand: brand({ whatsappUrl: "https://wa.me/5511999990000", whatsappDigits: "11999990000" }) });
    expect(onlyWa.html).not.toMatch(/mailto:|E-mail:/);
    const none = mail({ brand: brand() });
    for (const s of [none.html, none.text]) expect(s).not.toMatch(/undefined|null|href=""|mailto:|wa\.me|WhatsApp/);
  });
  it("contato inválido é ignorado (não vira link): e-mail com tag, wa.me de outro host", () => {
    const b = brand({ email: 'a<b>"@x.com', whatsappUrl: "https://evil.example/5511999990000", whatsappDigits: "11999990000" });
    expect(b.email).toBeNull();
    expect(b.whatsappUrl).toBeNull();
    const e = mail({ brand: b });
    expect(e.html).not.toMatch(/evil|mailto:/);
  });
});

describe("bloco de itens (pedido e, depois, aviso de venda)", () => {
  const rows = [{ name: "Placa <P39>", option: "Kit & cabo", qty: 2 }, { name: "Fonte 5V", qty: 1, amount: "R$ 30,00" }];
  it("tabela: quantidade, nome e opção escapados; total em destaque; sem foto por padrão", () => {
    const { html } = mail({ blocks: [{ kind: "items", rows, totals: [{ label: "Total", value: "R$ 49,75", strong: true }] }] });
    expect(html).toContain("Placa &lt;P39&gt;");
    expect(html).toContain("Kit &amp; cabo");
    expect(html).toContain("2×");
    expect(html).toContain("R$ 49,75");
    expect(html.match(/<img\b/g)).toHaveLength(1);                        // só a marca
  });
  it("com fotos: imagem só do próprio site; sem foto ou de fora → quadro 'sem foto'", () => {
    const { html } = mail({ blocks: [{ kind: "items", photos: true, rows: [
      { name: "A", qty: 1, imageUrl: `${SITE}/uploads/a.jpg` }, { name: "B", qty: 1, imageUrl: "https://evil.example/b.jpg" }, { name: "C", qty: 1, imageUrl: null }] }] });
    expect(html).toContain(`src="${SITE}/uploads/a.jpg"`);
    expect(html).not.toContain("evil.example");
    expect(html.match(/sem foto/g)).toHaveLength(2);
  });
});

describe("código de acesso", () => {
  it("em destaque, com fonte de largura fixa; o assunto não é tocado", () => {
    const e = mail({ subject: "Seu código de acesso à Infinity", blocks: [{ kind: "p", text: "Seu código:" }, { kind: "code", code: "123456" }] });
    expect(e.html).toMatch(/monospace/);
    expect(e.html).toContain("123456");
    expect(e.subject).not.toContain("123456");
  });
});

describe("nunca lança", () => {
  it("campos vazios, sem blocos, sem marca, rótulos absurdos", () => {
    expect(() => renderEmail({ subject: "", title: "" })).not.toThrow();
    const e = renderEmail({ subject: "", title: "", blocks: [{ kind: "items", rows: [] }, { kind: "facts", rows: [] }, { kind: "p", text: [] }] });
    expect(typeof e.html).toBe("string");
    expect(typeof e.text).toBe("string");
    expect(e.html).not.toMatch(/undefined|NaN/);
  });
});
