/**
 * Etapa 23B — operações administrativas novas. Cada teste exercita o SERVICE real (o mesmo que a tela chama),
 * com foco em: rascunho incompleto x publicação, estoque só por movimento, frete sem "grátis" implícito,
 * dados da empresa sem invenção, usuários sem escalada e sessão que reflete desativação na hora.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verify } from "@node-rs/argon2";
import { db, truncateAll } from "./setup";
import { runSeed } from "../../prisma/seed/seed";
import { roles } from "@config/roles";
import { ForbiddenError, type SessionUser } from "@/modules/auth/rbac";
import * as P from "@/modules/products/products.service";
import { setChannelPrice, resolveUnitPrice } from "@/modules/pricing/pricing.service";
import { adjustStock, getStock } from "@/modules/inventory/inventory.service";
import * as Ship from "@/modules/shipping/shipping-admin.service";
import * as Store from "@/modules/store-settings/store-settings.service";
import * as Users from "@/modules/users/users.service";
import { loadSessionUser } from "@/modules/auth/session-user";
import { runReadiness } from "@/modules/ops/readiness";
import { storeContact } from "@/modules/catalog/catalog.service";
import { ValidationError, ConflictError } from "@/lib/errors";

const admin: SessionUser = { id: "00000000-0000-4000-8000-0000000023b1", email: "a@x", name: "a", roles: ["admin"], permissions: [...roles.admin] };
const estoque: SessionUser = { id: "00000000-0000-4000-8000-0000000023b2", email: "e@x", name: "e", roles: ["estoque"], permissions: [...roles.estoque] };
const nobody: SessionUser = { id: "00000000-0000-4000-8000-0000000023b3", email: "n@x", name: "n", roles: [], permissions: [] };
let adminId = "";

beforeAll(async () => {
  process.env.SEED_ADMIN_PASSWORD = "dev-only-change-me";
  await truncateAll(); await runSeed();
  adminId = (await db.user.findFirstOrThrow({ where: { email: "admin@infinity.local" } })).id;
  admin.id = adminId;
});
afterAll(async () => { await truncateAll(); await db.$disconnect(); });

describe("23B — produtos: rascunho, checklist e publicação", () => {
  let id = "";
  it("rascunho incompleto salva sem exigir o que só a publicação exige", async () => {
    const p = await P.createProduct(admin, { sku: "TESTE-23B", name: "Produto de teste 23B" });
    id = p.id;
    await P.updateProduct(admin, id, { shortDescription: "resumo" });  // sem preço, foto ou medidas: ok
    expect((await db.product.findUniqueOrThrow({ where: { id } })).status).toBe("draft");
  });

  it("checklist usa as regras reais: obrigatórios x recomendados, com a aba que resolve", async () => {
    const c = await P.publicationChecklist(id);
    const req = c.filter((i) => i.required && !i.ok).map((i) => i.key);
    // createProduct já cria a opção de venda padrão (1 unidade): ela conta como ativa
    expect(req).toEqual(["price", "photo", "dimensions"]);
    expect(c.find((i) => i.key === "offer")).toMatchObject({ required: true, ok: true });
    expect(c.find((i) => i.key === "stock")).toMatchObject({ required: false });      // estoque não bloqueia publicação hoje
    expect(c.find((i) => i.key === "category")).toMatchObject({ required: false });
    expect(c.find((i) => i.key === "price")!.tab).toBe("venda");
    expect(P.missingSentence(c)).toBe("preço no site, foto e peso e medidas");
    // o texto antigo de bloqueio deriva da MESMA regra
    expect((await P.activationBlockers(id)).length).toBe(c.filter((i) => i.required && !i.ok).length);
  });

  it("publicação inválida é recusada com frase humana e nada muda", async () => {
    await expect(P.setProductStatus(admin, id, "active")).rejects.toThrow(/Este produto ainda não pode aparecer na loja porque falta:/);
    expect((await db.product.findUniqueOrThrow({ where: { id } })).status).toBe("draft");
  });

  it("preço pela aba Venda usa setChannelPrice (histórico) e o resolvedor de preço enxerga", async () => {
    const offer = await db.productOffer.findFirstOrThrow({ where: { productId: id, packQty: 1 } });
    await setChannelPrice(admin, { channelCode: "site", offerId: offer.id, regularPriceCents: 1990 });
    await setChannelPrice(admin, { channelCode: "site", offerId: offer.id, regularPriceCents: 2190 });
    expect(await db.priceHistory.count({ where: { offerId: offer.id } })).toBeGreaterThanOrEqual(2);
    expect((await resolveUnitPrice({ offerId: offer.id, channelCode: "site", quantity: 1 })).unitPriceCents).toBe(2190);
    // preço do site nunca é copiado para o Mercado Livre
    expect(await db.channelPrice.count({ where: { offerId: offer.id, channel: { code: "mercado_livre" } } })).toBe(0);
  });

  it("fotos: principal e ordem; a primeira enviada vira principal", async () => {
    const a = await P.addImage(admin, id, { url: "/uploads/a.jpg" });
    const b = await P.addImage(admin, id, { url: "/uploads/b.jpg" });
    const c = await P.addImage(admin, id, { url: "/uploads/c.jpg" });
    const ids = (a as { id: string }).id ? [a, b, c].map((x) => (x as { id: string }).id) : (await db.productImage.findMany({ where: { productId: id }, orderBy: { sortOrder: "asc" } })).map((x) => x.id);
    expect((await db.productImage.findUniqueOrThrow({ where: { id: ids[0] } })).isPrimary).toBe(true);
    await P.setPrimaryImage(admin, ids[2]);
    const imgs = await db.productImage.findMany({ where: { productId: id } });
    expect(imgs.filter((i) => i.isPrimary).map((i) => i.id)).toEqual([ids[2]]);                  // uma única principal
    await P.moveImage(admin, ids[2], "up");
    const ordem = (await db.productImage.findMany({ where: { productId: id }, orderBy: { sortOrder: "asc" } })).map((i) => i.id);
    expect(ordem).toEqual([ids[0], ids[2], ids[1]]);
    await P.moveImage(admin, ordem[0], "up");                                                       // já é a primeira: nada muda
    expect((await db.productImage.findMany({ where: { productId: id }, orderBy: { sortOrder: "asc" } })).map((i) => i.id)).toEqual(ordem);
    await P.removeImage(admin, ids[1]);
    expect(await db.productImage.count({ where: { productId: id } })).toBe(2);
    expect(await db.auditLog.count({ where: { entityId: id, action: { in: ["product.image.primary", "product.image.reordered"] } } })).toBeGreaterThanOrEqual(2);
  });

  it("dimensões: peso e medidas salvos em g/mm; publicação válida passa", async () => {
    await P.updateProduct(admin, id, { weightGrams: 250, heightMm: 50, widthMm: 100, lengthMm: 150 });
    expect(P.missingSentence(await P.publicationChecklist(id))).toBe("");
    await P.setProductStatus(admin, id, "active");
    expect((await db.product.findUniqueOrThrow({ where: { id } })).status).toBe("active");
  });

  it("sem permissão, nenhuma operação de foto/publicação passa", async () => {
    const img = await db.productImage.findFirstOrThrow({ where: { productId: id } });
    await expect(P.setPrimaryImage(nobody, img.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(P.moveImage(nobody, img.id, "down")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(P.setProductStatus(nobody, id, "inactive")).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("23B — ajuste de estoque", () => {
  let pid = "";
  beforeAll(async () => { pid = (await db.product.findUniqueOrThrow({ where: { sku: "PCB-P39" } })).id; });

  it("entrada, saída e correção criam movimentos novos (nunca UPDATE de saldo) e auditoria", async () => {
    const antes = await db.inventoryMovement.count({ where: { productId: pid } });
    await adjustStock(admin, { productId: pid, kind: "entrada", quantity: 10, reason: "compra do fornecedor" });
    await adjustStock(admin, { productId: pid, kind: "saida", quantity: 3, reason: "amostra para cliente" });
    expect((await getStock(pid)).onHand).toBe(7);
    await adjustStock(admin, { productId: pid, kind: "correcao", quantity: 5, reason: "contagem do mês" });
    expect((await getStock(pid)).onHand).toBe(5);
    const movs = await db.inventoryMovement.findMany({ where: { productId: pid }, orderBy: { createdAt: "asc" } });
    expect(movs.length - antes).toBe(3);
    expect(movs.map((m) => m.type)).toEqual(expect.arrayContaining(["in_", "out", "inventory_count"]));
    expect(movs.at(-1)!.note).toMatch(/contagem do mês/);
    expect(await db.auditLog.count({ where: { entityId: pid, action: { startsWith: "inventory." } } })).toBeGreaterThanOrEqual(3);
  });

  it("motivo é obrigatório e quantidade precisa fazer sentido", async () => {
    await expect(adjustStock(admin, { productId: pid, kind: "entrada", quantity: 1, reason: "" })).rejects.toThrow(/motivo/i);
    await expect(adjustStock(admin, { productId: pid, kind: "entrada", quantity: 0, reason: "teste" })).rejects.toBeInstanceOf(ValidationError);
    await expect(adjustStock(admin, { productId: pid, kind: "entrada", quantity: -5, reason: "teste" })).rejects.toThrow();
  });

  it("saída maior que o saldo é recusada com explicação; saldo nunca fica negativo", async () => {
    const s = (await getStock(pid)).onHand;
    await expect(adjustStock(admin, { productId: pid, kind: "saida", quantity: s + 1, reason: "teste" })).rejects.toThrow(new RegExp(`Só há ${s} unidade`));
    expect((await getStock(pid)).onHand).toBe(s);
  });

  it("concorrência: duas saídas simultâneas que juntas estouram o saldo — só uma passa", async () => {
    const s = (await getStock(pid)).onHand; // 5
    const r = await Promise.allSettled([
      adjustStock(admin, { productId: pid, kind: "saida", quantity: s - 1, reason: "venda balcão A" }),
      adjustStock(admin, { productId: pid, kind: "saida", quantity: s - 1, reason: "venda balcão B" }),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await getStock(pid)).onHand).toBe(1);
  });

  it("permissão: operador de estoque pode; sem permissão não", async () => {
    await adjustStock(estoque, { productId: pid, kind: "entrada", quantity: 1, reason: "recebimento" });
    await expect(adjustStock(nobody, { productId: pid, kind: "entrada", quantity: 1, reason: "x" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("23B — frete comercial", () => {
  it("tabela por linhas, com validação; frete grátis só quando explícito; sem cotação = sem opção (nunca zero)", async () => {
    await Ship.setOriginAndPickup(admin, { originZip: "12245-000", pickupAddress: "" });
    expect((await Ship.getShippingSettings(admin)).originZip).toMatch(/12245/);
    await expect(Ship.addTableRule(admin, { zipFrom: "09999-999", zipTo: "01000-000", maxWeightKg: 1, priceCents: 1000 })).rejects.toThrow(/CEP inicial/);
    await expect(Ship.addTableRule(admin, { zipFrom: "0100", zipTo: "01999-999", maxWeightKg: 1, priceCents: 1000 })).rejects.toThrow(/8 dígitos/);
    await Ship.addTableRule(admin, { zipFrom: "01000-000", zipTo: "09999-999", maxWeightKg: 5, priceCents: 2500, etaDays: 3 });
    await Ship.setTableOptions(admin, { displayName: "Envio padrão", isActive: true });
    await Ship.setFreeShipping(admin, { freeAboveCents: null, capCents: 3_000 });          // R-190: o frete grátis saiu das opções da tabela
    const pacote = { weightKg: 1, heightCm: 10, widthCm: 10, lengthCm: 10 };

    const cobrado = await Ship.testShippingQuote(admin, { destinationZip: "04567-000", ...pacote, subtotalCents: 999_999 });
    expect(cobrado.options.find((o) => o.providerId === "internal_table")).toMatchObject({ priceCents: 2500, priceStatus: "quoted" }); // sem regra de grátis: cobra

    await Ship.setFreeShipping(admin, { freeAboveCents: 50_000, capCents: 3_000 });        // R-190: faixa de R$ 25,00 ≤ teto de R$ 30,00 → grátis
    const gratis = await Ship.testShippingQuote(admin, { destinationZip: "04567-000", ...pacote, subtotalCents: 60_000 });
    expect(gratis.options.find((o) => o.providerId === "internal_table")).toMatchObject({ priceCents: 0, priceStatus: "free" });

    const fora = await Ship.testShippingQuote(admin, { destinationZip: "69900-000", ...pacote, subtotalCents: 60_000 });
    expect(fora.options.filter((o) => o.providerId === "internal_table")).toEqual([]);
    if (fora.options.length === 0) expect(fora.unavailableReason).toMatch(/disponível/i);
    expect(fora.options.every((o) => o.priceStatus !== "free" || o.providerId !== "internal_table")).toBe(true);
  });

  it("teste por produto sem medidas explica o motivo; remoção de faixa auditada; permissão exigida", async () => {
    const semMedidas = await db.productOffer.findFirstOrThrow({ where: { product: { sku: "RCV-DH7508" } } });
    await expect(Ship.testShippingQuote(admin, { destinationZip: "04567-000", offerId: semMedidas.id })).rejects.toThrow(/não tem peso e medidas/);
    await Ship.removeTableRule(admin, 0);
    expect((await Ship.getShippingSettings(admin)).table.rules).toHaveLength(0);
    expect(await db.auditLog.count({ where: { action: "shipping.table.rule_removed" } })).toBe(1);
    await expect(Ship.addTableRule(estoque, { zipFrom: "01000-000", zipTo: "01999-999", maxWeightKg: 1, priceCents: 1 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(Ship.testShippingQuote(nobody, { destinationZip: "04567-000", weightKg: 1, heightCm: 1, widthCm: 1, lengthCm: 1 })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("23B — dados da empresa e políticas", () => {
  it("vazio é pendente (nada inventado); salva, valida CNPJ e alimenta o rodapé", async () => {
    const antes = await Store.getCompany(admin);
    expect(antes.find((f) => f.key === "store.cnpj")).toMatchObject({ value: "", pending: true });
    expect((await storeContact()).cnpj).toBeNull();
    await expect(Store.updateCompany(admin, { "store.cnpj": "11.111.111/1111-11" })).rejects.toThrow(/CNPJ inválido/);
    await expect(Store.updateCompany(admin, { "store.email": "nao-e-email" })).rejects.toThrow();
    // CNPJ sintaticamente válido usado só como dado de teste
    const r = await Store.updateCompany(admin, { "store.name": "Infinity Technology", "store.legal_name": "Razão Social de Teste", "store.cnpj": "11222333000181", "store.address": "", "store.email": "", "store.whatsapp_number": "" });
    expect(r.changed).toEqual(expect.arrayContaining(["Razão social", "CNPJ"]));
    expect((await storeContact())).toMatchObject({ legalName: "Razão Social de Teste", cnpj: "11.222.333/0001-81", address: null });
    await Store.updateCompany(admin, { "store.name": "Infinity Technology", "store.legal_name": "", "store.cnpj": "" }); // apagar volta a pendente
    expect((await storeContact()).cnpj).toBeNull();
    expect((await Store.getCompany(admin)).find((f) => f.key === "store.legal_name")!.pending).toBe(true);
    await expect(Store.updateCompany(admin, { "store.name": "" })).rejects.toThrow(/não pode ficar vazio/);
  });

  it("políticas: sem texto = pendente; texto vira parágrafos escapados (sem HTML)", async () => {
    expect((await Store.getPolicies(admin)).every((p) => p.pending)).toBe(true);
    await Store.updatePolicy(admin, "policies.privacy_html", "Primeiro parágrafo.\n\nSegundo <script>alert(1)</script> parágrafo.");
    const privacy = (await Store.getPolicies(admin)).find((p) => p.key === "policies.privacy_html")!;
    expect(privacy.pending).toBe(false);
    const pars = Store.policyParagraphs(privacy.value);
    expect(pars).toHaveLength(2);
    expect(pars[1]).toContain("<script>");                 // guardado como texto; o React escapa ao exibir
    await expect(Store.updatePolicy(admin, "policies.inexistente", "x")).rejects.toThrow(/desconhecida/);
    await Store.updatePolicy(admin, "policies.privacy_html", "   ");
    expect((await Store.getPolicies(admin)).find((p) => p.key === "policies.privacy_html")!.pending).toBe(true);
    expect(Store.policyParagraphs("[CONFIGURAR_PRIVACY]")).toEqual([]);
  });

  it("RBAC: sem settings.write não lê nem grava empresa/políticas", async () => {
    for (const fn of [() => Store.getCompany(estoque), () => Store.updateCompany(estoque, {}), () => Store.getPolicies(nobody), () => Store.updatePolicy(nobody, "policies.privacy_html", "x")]) {
      await expect(fn()).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it("status da loja separa comercial de técnico e aponta a tela que resolve", async () => {
    const r = await runReadiness({ DATABASE_URL: "x", NEXT_PUBLIC_SITE_URL: "http://localhost:3000" });
    expect(r.checks.find((c) => c.id === "LEGAL_COMPANY")).toMatchObject({ scope: "comercial", action: { href: "/admin/empresa" } });
    expect(r.checks.find((c) => c.id === "LEGAL_POLICIES")).toMatchObject({ scope: "comercial", action: { href: "/admin/politicas" } });
    expect(r.checks.find((c) => c.id === "AUTH_SECRET")).toMatchObject({ scope: "tecnica" });
    expect(r.checks.find((c) => c.id === "AUTH_SECRET")!.action).toBeUndefined();
    expect(r.checks.every((c) => c.scope === "comercial" || c.scope === "tecnica")).toBe(true);
  });
});

describe("23B — usuários e acessos", () => {
  let novoId = "";
  it("cria usuário com senha provisória forte; hash nunca sai do serviço", async () => {
    const r = await Users.createUser(admin, { name: "Operadora de Estoque", email: "Operadora@Exemplo.com", roles: ["estoque"] });
    novoId = r.userId;
    expect(r.temporaryPassword).toMatch(/^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[^A-Za-z0-9]).{16}$/);
    const u = await db.user.findUniqueOrThrow({ where: { id: novoId } });
    expect(u.email).toBe("operadora@exemplo.com");
    expect(await verify(u.passwordHash, r.temporaryPassword)).toBe(true);
    const lista = await Users.listUsers(admin);
    expect(JSON.stringify(lista)).not.toMatch(/passwordHash|\$argon2/);
    const auditoria = JSON.stringify(await db.auditLog.findMany({ where: { entityId: novoId } }));
    expect(auditoria).not.toContain(r.temporaryPassword);
    expect(auditoria).not.toMatch(/argon2/);
    await expect(Users.createUser(admin, { name: "Outra", email: "operadora@exemplo.com", roles: ["estoque"] })).rejects.toBeInstanceOf(ConflictError);
  });

  it("sem escalada: quem não tem uma permissão não concede papel que a contém", async () => {
    const gerente: SessionUser = { ...estoque, id: novoId, permissions: [...roles.estoque, "users.write"] };
    await expect(Users.setUserRoles(gerente, novoId, ["admin"])).rejects.toThrow(/não pode conceder/);
    await expect(Users.createUser(gerente, { name: "Fin", email: "fin@exemplo.com", roles: ["financeiro"] })).rejects.toThrow(/não pode conceder/);
    await expect(Users.createUser(gerente, { name: "Est", email: "est@exemplo.com", roles: ["estoque"] })).resolves.toBeTruthy();
    await expect(Users.setUserRoles(admin, novoId, ["papel-que-nao-existe"])).rejects.toThrow(/desconhecido/);
    await expect(Users.listUsers(estoque)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("troca de papel e desativação valem na próxima requisição (sessão relê o banco)", async () => {
    // senha provisória: sem permissão nenhuma até a própria pessoa trocar (correção final da 23B)
    expect((await loadSessionUser(novoId))!.permissions).toEqual([]);
    const provisoria = (await Users.resetUserPassword(admin, novoId)).temporaryPassword;
    await Users.changeOwnPassword({ id: novoId }, { currentPassword: provisoria, newPassword: "Senha-Definitiva-2026!", confirmPassword: "Senha-Definitiva-2026!" });
    expect((await loadSessionUser(novoId))!.permissions).not.toContain("orders.read");
    await Users.setUserRoles(admin, novoId, ["atendimento"]);
    expect((await loadSessionUser(novoId))!.permissions).toContain("orders.read");
    await Users.setUserActive(admin, novoId, false);
    expect(await loadSessionUser(novoId)).toBeNull();
    await Users.setUserActive(admin, novoId, true);
    expect(await loadSessionUser(novoId)).not.toBeNull();
  });

  it("protege o último administrador e impede auto-desativação", async () => {
    await expect(Users.setUserActive(admin, adminId, false)).rejects.toThrow(/a si mesmo/);
    await expect(Users.setUserRoles(admin, adminId, ["estoque"])).rejects.toThrow(/último administrador|próprio papel/);
    const segundo = await Users.createUser(admin, { name: "Segundo Admin", email: "admin2@exemplo.com", roles: ["admin"] });
    expect((await loadSessionUser(segundo.userId))!.permissions).toEqual([]);              // provisório não age
    await Users.changeOwnPassword({ id: segundo.userId }, { currentPassword: segundo.temporaryPassword, newPassword: "Admin-Dois-Forte-2026!", confirmPassword: "Admin-Dois-Forte-2026!" });
    const s2 = (await loadSessionUser(segundo.userId))!;
    await Users.setUserActive(s2, adminId, false);                          // outro admin pode desativar
    await expect(Users.setUserActive(admin, segundo.userId, false)).rejects.toThrow();  // mas não sobra nenhum: bloqueado
    await Users.setUserActive(s2, adminId, true);
  });

  it("nova senha provisória invalida a anterior", async () => {
    const resetsAntes = await db.auditLog.count({ where: { entityId: novoId, action: "user.password.reset" } });
    const r = await Users.resetUserPassword(admin, novoId);
    const u = await db.user.findUniqueOrThrow({ where: { id: novoId } });
    expect(await verify(u.passwordHash, r.temporaryPassword)).toBe(true);
    expect(await db.auditLog.count({ where: { entityId: novoId, action: "user.password.reset" } })).toBe(resetsAntes + 1);
    expect((await db.user.findUniqueOrThrow({ where: { id: novoId } })).mustChangePassword).toBe(true);
  });
});

describe("23B — segurança: campos internos vindos do navegador", () => {
  it("salvar produto ignora situação, estoque, código e campos internos enviados no formulário", async () => {
    const p = await P.createProduct(admin, { sku: "TESTE-FORJADO", name: "Produto forjado" });
    await P.updateProduct(admin, p.id, { name: "Nome novo", status: "active", sku: "OUTRO-SKU", kind: "bundle", stockOnHandCached: 9999, stockReservedCached: 5,
      id: "00000000-0000-4000-8000-000000000999", deletedAt: new Date(), unitCostCents: 1 } as never);
    const depois = await db.product.findUniqueOrThrow({ where: { id: p.id } });
    expect(depois).toMatchObject({ name: "Nome novo", status: "draft", sku: "TESTE-FORJADO", kind: "simple", stockOnHandCached: 0, deletedAt: null });
    expect(depois.id).toBe(p.id);
  });
});

describe("23B — regressão do ciclo de pedido (pedido × pagamento × envio)", () => {
  it("enviado exige expedição; entrega manual reflete no envio sem tocar pagamento nem estoque", async () => {
    const { setGatewayForTests, payOrder } = await import("@/modules/payments/payments.service");
    const { setEmailSenderForTests } = await import("@/modules/notifications/notifications.service");
    const { ConsoleEmailSender } = await import("@/integrations/email/console/console-sender");
    const Cart = await import("@/modules/cart/cart.service");
    const { placeOrder } = await import("@/modules/checkout/checkout.service");
    const Orders = await import("@/modules/orders/orders.service");
    const { updateSetting } = await import("@/modules/settings/settings.service");
    setEmailSenderForTests(new ConsoleEmailSender());
    setGatewayForTests({ id: "mercadopago", isConfigured: () => true,
      createPayment: async (i) => ({ externalId: `mp-${i.idempotencyKey}`, status: "approved" }), getPayment: async (e) => ({ externalId: e, status: "approved" }),
      refund: async (e) => ({ externalId: e, refundedCents: 0, status: "refunded" }), listRefunds: async () => [], findPaymentsByReference: async () => [], cancel: async () => {}, verifyWebhook: () => ({ valid: false, externalEventId: null, resourceId: null }) });
    await updateSetting(admin, "checkout.allow_unquoted_shipping", true);
    const prod = await db.product.findFirstOrThrow({ where: { sku: "TESTE-23B" } });
    const offer = await db.productOffer.findFirstOrThrow({ where: { productId: prod.id, packQty: 1 } });
    await adjustStock(admin, { productId: prod.id, kind: "entrada", quantity: 10, reason: "teste de pedido" });
    const t = Cart.newCartToken(); await Cart.addItem(t, null, offer.id, 1);
    const o = await placeOrder(t, null, { name: "Cliente Teste", email: "c@exemplo.com", phone: "11999990000", address: { zip: "01001-000", street: "Rua de Teste", number: "1", district: "Centro", city: "São Paulo", state: "SP" } });
    await payOrder({ orderId: o.orderId, method: "pix" });
    const pagamentoAntes = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } });
    await Orders.changeOrderStatus(admin, o.orderId, "preparing");
    await expect(Orders.changeOrderStatus(admin, o.orderId, "shipped")).rejects.toThrow(/Registre a expedição/);
    await Orders.registerShipment(admin, o.orderId, { provider: "manual", serviceName: "Motoboy", markShipped: true });
    const estoqueAntes = await getStock(prod.id);
    const movsAntes = await db.inventoryMovement.count({ where: { productId: prod.id } });
    await Orders.changeOrderStatus(admin, o.orderId, "delivered");
    const envio = await db.shipment.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect(envio.status).toBe("delivered");
    expect((envio.events as { source: string }[]).at(-1)!.source).toBe("manual");
    const pagamentoDepois = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect(pagamentoDepois.status).toBe(pagamentoAntes.status);                     // entregue não mexe no pagamento
    expect(await getStock(prod.id)).toEqual(estoqueAntes);                         // nem no estoque
    expect(await db.inventoryMovement.count({ where: { productId: prod.id } })).toBe(movsAntes);
    // transição inválida explicada em português, sem enum cru
    await expect(Orders.changeOrderStatus(admin, o.orderId, "preparing")).rejects.toThrow(/Não é possível ir de “Entregue” para “Em preparação”/);
    setGatewayForTests(null); setEmailSenderForTests(null);
  });
});

describe("23B — regressão: texto de pendência e HTML nunca chegam ao cliente", () => {
  it("descrição com marcador não conta no checklist e some da página pública, metatags e JSON-LD", async () => {
    const { getPublicProductPage } = await import("@/modules/catalog/catalog.service");
    const { productJsonLd, productMetadata } = await import("@/modules/seo/seo.service");
    const prod = await db.product.findFirstOrThrow({ where: { sku: "TESTE-23B" } });
    await db.product.update({ where: { id: prod.id }, data: { shortDescription: null, descriptionHtml: "[CONFIGURAR_DESCRICAO]", technicalHtml: "[CONFIRMAR_SPECS]" } });
    expect((await P.publicationChecklist(prod.id)).find((i) => i.key === "description")!.ok).toBe(false);
    const pub = (await getPublicProductPage(prod.slug))!;
    expect(pub.descriptionHtml).toBeNull();
    expect(pub.technicalHtml).toBeNull();
    const saida = JSON.stringify([pub, await productMetadata(pub as never), productJsonLd(pub as never, null, null)]);
    expect(saida).not.toMatch(/\[CONFIGURAR|\[CONFIRMAR/);
  });

  it("descrição com HTML/script vira texto: nada é interpretado como marcação", async () => {
    const { toParagraphs } = await import("@/lib/text");
    expect(toParagraphs("<p>Primeiro</p><p>Segundo<br>linha</p>")).toEqual(["Primeiro", "Segundo\nlinha"]);
    const ataque = toParagraphs('<img src=x onerror="alert(1)"><script>alert(2)</script>Texto real');
    expect(ataque.join(" ")).not.toMatch(/<img|<script|onerror/);
    expect(ataque.join(" ")).toContain("Texto real");
    expect(toParagraphs("[CONFIGURAR_DESCRICAO]")).toEqual([]);
  });
});
