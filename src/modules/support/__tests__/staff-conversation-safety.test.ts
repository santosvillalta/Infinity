/**
 * M-3 da revisão do PR #62 ("golpe em nome da Infinity"): o texto da equipe aparece numa página legítima da loja, então toda
 * página de conversa com a loja mostra um aviso FIXO de segurança — o mesmo texto, de uma fonte só.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as model from "../support-model";
import { ADMIN_ACTIONS } from "@config/admin-actions";

const PAGES = [
  "src/components/store/account/entity-conversation.tsx",            // bloco na página do pedido e na consulta do orçamento
  "src/app/(storefront)/minha-conta/suporte/[numero]/page.tsx",       // conversa pela conta (Atendimento)
];

describe("aviso fixo de segurança na conversa com a loja", () => {
  it("o texto diz que a Infinity nunca pede senha, código ou pagamento por aqui", () => {
    const note = (model as Record<string, unknown>).STAFF_CONVERSATION_SAFETY_NOTE;
    expect(typeof note).toBe("string");
    expect(note).toMatch(/nunca pede senha/i);
    expect(note).toMatch(/código/i);
    expect(note).toMatch(/pagamento/i);
  });

  it("M-1 da revisão do PR #79: o aviso diz que o estorno volta pelo mesmo meio e que a Infinity NUNCA cobra taxa nem pede Pix, depósito ou dados bancários", () => {
    const note = String((model as Record<string, unknown>).STAFF_CONVERSATION_SAFETY_NOTE);
    expect(note).toMatch(/mesmo meio de pagamento/i);
    expect(note).toMatch(/nunca cobra taxa/i);
    expect(note).toMatch(/Pix/);
    expect(note).toMatch(/dep[óo]sito/i);
    expect(note).toMatch(/dados banc[áa]rios/i);
    expect(note).toMatch(/estornar|estorno/i);
    expect(note.length, "aviso curto o bastante para ler no celular").toBeLessThan(420);
  });

  it("I-3 da revisão do PR #79: o painel de impacto de 'Falar com o cliente' cita também a solicitação de pós-venda", () => {
    const d = (ADMIN_ACTIONS as Record<string, { customer: string; operation: string }>)["support.staff_message"]!;
    expect(d.customer).toMatch(/solicitação de pós-venda/i);
    expect(d.operation).toMatch(/solicitação/i);
  });

  it.each(PAGES)("%s mostra o aviso (fonte única, não um texto copiado)", (file) => {
    const src = readFileSync(file, "utf8");
    expect(src).toContain("STAFF_CONVERSATION_SAFETY_NOTE");
    expect(src).toContain('data-testid="conversa-seguranca"');
  });
});
