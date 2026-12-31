/**
 * R-237 P1 (COPIAR_DADOS_ENVIO.md) — varredura de segurança do componente que copia dado pessoal: nada sai do navegador, nada é guardado,
 * e o quadro só aparece nas situações combinadas. Lê o código-fonte (como os demais testes de tela).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(path.resolve(__dirname, "../../../..", p), "utf8");
const panel = read("src/components/admin/shipment-label-panel.tsx");
const page = read("src/app/(admin)/admin/pedidos/[id]/page.tsx");
const rules = read("src/modules/orders/shipment-label-data.ts");

describe("o componente de cópia não manda nem guarda dado pessoal", () => {
  it("'use client' e clipboard no clique", () => {
    expect(panel.startsWith('"use client"')).toBe(true);
    expect(panel).toContain("navigator.clipboard.writeText");
  });
  it.each(["fetch(", "sendBeacon", "XMLHttpRequest", "WebSocket", "console.", "localStorage", "sessionStorage", "document.cookie", "indexedDB", "track(", "analytics", "useRouter", "router.", "searchParams", "?q="])(
    "sem '%s'", (s) => {
      expect(panel).not.toContain(s);
      expect(rules).not.toContain(s);
    });
  it("não importa servidor, banco, ações nem integrações", () => {
    for (const s of ["@/lib/db", "orders.service", "actions", "server-only", "@/integrations", "next/headers"]) expect(panel).not.toContain(s);
  });
  it("'Abrir o Melhor Envio' vai para o site, em outra aba, sem dado na URL", () => {
    expect(panel).toContain('href="https://melhorenvio.com.br"');
    expect(panel).toContain('rel="noopener noreferrer"');
    expect(panel).toContain('target="_blank"');
  });
  it("não diz que o dono pode usar declaração de conteúdo; manda confirmar com o contador", () => {
    expect(panel).toContain("confirme com o seu contador");
    expect(panel).not.toMatch(/pode usar (a )?declara/i);
  });
  it("nunca escreve HTML vindo dos dados", () => {
    expect(panel).not.toContain("dangerouslySetInnerHTML");
  });
  it("avisos de cópia: título 'Pacote — cadastro de hoje' e leitor de tela", () => {
    expect(rules).toContain("Pacote — cadastro de hoje");
    expect(panel).toContain("aria-live");
    expect(panel).toContain("Copiado!");
  });
});

describe("a página do pedido mostra o quadro só quando deve", () => {
  const cond = page.slice(page.indexOf("const volumes"), page.indexOf("const labelData") + 60);
  it("usa o painel dentro da Expedição, com as travas do formulário", () => {
    expect(page).toContain("<ShipmentLabelPanel");
    const exp = page.slice(page.indexOf('<Section title="Expedição"'));
    expect(exp.indexOf("{labelData && <ShipmentLabelPanel")).toBeGreaterThan(0);
    // R-237 P3: a condição passou para `canPrepareShipment` (a mesma do quadro de preço); os casos dela têm teste próprio (shipment-prep.test.ts)
    expect(cond).toMatch(/canWrite && canPrepareShipment\(\{ status: o\.status, pickup: !!pickup \|\| isStorePickupOrder\(o\.shippingSelected\), cancelRequested: hold, stockBlocked \}\)[\s\S]*const labelData = volumes \?/);   // retirada expressa E retirar na loja: sem quadro (r275, BAIXA 1)
  });
  it("não é retirada (a Expedição inteira já some na retirada)", () => {
    expect(page).toMatch(/pickup \? null : <Section title="Expedição"/);
  });
});

describe("o teste de tela dá a permissão da área de transferência ao endereço da PRÓPRIA página (verificação vermelha, run 52576076703)", () => {
  const spec = read("tests/e2e/copiar-dados-envio.spec.ts");
  it("não fixa localhost:3242 nem E2E_BASE_URL: a verificação abre o site em outra porta", () => {
    expect(spec).not.toMatch(/localhost:3242|E2E_BASE_URL/);
    expect(spec).toMatch(/grantPermissions\(\["clipboard-read", "clipboard-write"\], \{ origin: new URL\(baseURL!\)\.origin \}\)/);
    expect(spec).toMatch(/async \(\{ page, context, baseURL \}\)/);
  });
});
