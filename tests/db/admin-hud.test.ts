/**
 * Etapa 23A — riscos introduzidos pela nova HUD: enum cru vazando para a tela, navegação
 * escondendo/mostrando item errado e o mapa de permissão por rota ficando incompleto.
 */
import { describe, expect, it } from "vitest";
import { adminNav, adminMenu, visibleNav, permissionForAdminPath, routePermissions, menuItemForPath } from "@config/admin-menu";
import { roles, type Permission } from "@config/roles";
import { allLabelDicts, labelFor, orderStatusLabels, productStatusLabels, quoteStatusLabels } from "@config/labels";
import { OrderStatus, ProductStatus, QuoteStatus, PaymentStatus, PaymentMethod, ShipmentStatus, ImportStatus, ImportRowStatus } from "@/generated/prisma/enums";
import { readdirSync } from "node:fs";

const has = (perms: readonly Permission[]) => (p: Permission) => perms.includes(p);

describe("Etapa 23A — rótulos em português", () => {
  it("todo valor dos enums do domínio tem rótulo humano (nenhum enum cru na tela)", () => {
    const casos: [Record<string, unknown>, Record<string, { label: string }>, string][] = [
      [OrderStatus, orderStatusLabels, "OrderStatus"], [ProductStatus, productStatusLabels, "ProductStatus"], [QuoteStatus, quoteStatusLabels, "QuoteStatus"],
      [PaymentStatus, allLabelDicts.paymentStatusLabels, "PaymentStatus"], [PaymentMethod, allLabelDicts.paymentMethodLabels, "PaymentMethod"],
      [ShipmentStatus, allLabelDicts.shipmentStatusLabels, "ShipmentStatus"], [ImportStatus, allLabelDicts.importStatusLabels, "ImportStatus"],
      [ImportRowStatus, allLabelDicts.importRowStatusLabels, "ImportRowStatus"],
    ];
    for (const [enumObj, dict, nome] of casos) {
      for (const valor of Object.values(enumObj) as string[]) {
        expect(dict[valor], `${nome}.${valor} sem rótulo em config/labels.ts`).toBeDefined();
        expect(dict[valor].label).not.toMatch(/_/);            // nada de "awaiting_payment"
        expect(dict[valor].label).not.toBe(valor);
      }
    }
  });

  it("valor desconhecido vira texto legível, nunca o enum cru com underline", () => {
    expect(labelFor(orderStatusLabels, "algum_estado_novo").label).toBe("Algum estado novo");
    expect(labelFor(orderStatusLabels, null).label).toBe("—");
  });

  it("toda situação carrega tom E texto (acessibilidade: nunca só cor)", () => {
    for (const dict of Object.values(allLabelDicts)) {
      for (const [valor, def] of Object.entries(dict)) {
        expect(def.label.trim().length, valor).toBeGreaterThan(0);
        expect(["neutral", "info", "success", "warning", "danger"]).toContain(def.tone);
      }
    }
  });
});

describe("Etapa 23A — navegação", () => {
  it("só mostra itens implementados e permitidos; admin vê todos os grupos", () => {
    const nav = visibleNav(has(roles.admin));
    const itens = nav.flatMap((g) => g.items);
    expect(itens.every((i) => i.implemented !== false)).toBe(true);
    expect(itens.map((i) => i.href)).toContain("/admin/status");
    expect(itens.map((i) => i.href)).toContain("/admin/clientes");       // R-223: Lista de clientes, só da Administração
    expect(visibleNav(has(roles.atendimento)).flatMap((g) => g.items).map((i) => i.href)).not.toContain("/admin/clientes"); // Atendimento não vê
    expect(itens.map((i) => i.href)).toEqual(expect.arrayContaining(["/admin/usuarios", "/admin/empresa", "/admin/politicas"])); // 23B
    expect(nav.map((g) => g.group)).toEqual(["Início", "Pedidos", "Orçamentos", "Mensagens", "Produtos", "Estoque", "Promoções", "Clientes", "Relatórios", "Páginas do site", "Configurações"]); // o menu em 11 entradas com abas (PAINEL_MENU.md)
  });

  it("cada papel vê só o que pode: estoque não enxerga financeiro nem canais", () => {
    const nav = visibleNav(has(roles.estoque));
    const hrefs = nav.flatMap((g) => g.items).map((i) => i.href);
    expect(hrefs).toContain("/admin/estoque");
    expect(hrefs).toContain("/admin/produtos");
    for (const proibido of ["/admin/financeiro", "/admin/importacao", "/admin/integracoes", "/admin/pedidos", "/admin/orcamentos", "/admin/status", "/admin/frete"]) {
      expect(hrefs, proibido).not.toContain(proibido);
    }
    const atendimento = visibleNav(has(roles.atendimento)).flatMap((g) => g.items).map((i) => i.href);
    expect(atendimento).toEqual(expect.arrayContaining(["/admin/pedidos", "/admin/orcamentos"]));
    expect(atendimento).not.toContain("/admin/custos");
    // sem nenhuma permissão sobra só a visão geral (raiz do painel é livre para quem tem sessão)
    expect(visibleNav(() => false).flatMap((g) => g.items).map((i) => i.href)).toEqual(["/admin"]);
    expect(visibleNav(() => false).every((g) => g.items.length > 0)).toBe(true); // nenhum grupo vazio
  });

  it("toda página do painel tem permissão declarada — esconder do menu não é autorização", () => {
    const dir = "src/app/(admin)/admin";
    const rotas = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("[")).map((d) => `/admin/${d.name}`);
    const ISENTAS = ["/admin/login", "/admin/trocar-senha", "/admin/seguranca"];
    for (const rota of rotas) {
      // login é público; trocar-senha exige só identidade (o usuário provisório não tem nenhuma permissão por definição);
      // seguranca (B1 — R-02) também: quem ainda não ativou o 2FA obrigatório fica SEM permissões e precisa chegar à ativação
      if (ISENTAS.includes(rota)) continue;
      expect(permissionForAdminPath(rota), `${rota} sem permissão no mapa de rotas`).toBeTruthy();
      expect(permissionForAdminPath(`${rota}/algum-id`), `${rota}/:id sem permissão`).toBeTruthy();
    }
    // /admin/marcas saiu do menu (fica dentro de Categorias) mas continua protegida
    expect(adminMenu.map((i) => i.href)).not.toContain("/admin/marcas");
    expect(permissionForAdminPath("/admin/marcas")).toBe("products.read");
    // toda pasta não isenta tem a sua linha no mapa (o mapa pode ter mais: /admin/marcas e /admin/indicadores ficam fora do menu)
    expect(routePermissions.length).toBeGreaterThanOrEqual(rotas.filter((r) => !ISENTAS.includes(r)).length);
  });

  it("rota casa com o item mais específico e a raiz do painel é livre para quem tem sessão", () => {
    expect(menuItemForPath("/admin/pedidos/123")?.href).toBe("/admin/pedidos");
    expect(permissionForAdminPath("/admin")).toBeUndefined();
    expect(adminNav.flatMap((g) => g.items).filter((i) => i.href === "/admin")[0].permission).toBeNull();
  });
});

describe("r278 MÉDIA 1 — a rota de teste de erro do painel tem a permissão mais restrita e não entra no menu", () => {
  it("/admin/dev-forcar-erro: users.write (só o Administrador) e fora do menu", () => {
    expect(permissionForAdminPath("/admin/dev-forcar-erro")).toBe("users.write");
    expect(adminMenu.map((i) => i.href)).not.toContain("/admin/dev-forcar-erro");
    expect(visibleNav(() => true).flatMap((g) => g.items).map((i) => i.href)).not.toContain("/admin/dev-forcar-erro");
  });
});
