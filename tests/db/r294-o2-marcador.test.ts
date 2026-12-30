/**
 * R-241 B-2, O2 da r294 (avisos de pagamento): o marcador da instalação ESTRAGADO (texto qualquer, número, vazio) não pode derrubar a
 * rede de segurança para sempre. Antes: o valor ilegível virava "agora" a CADA rodada sem ser regravado, então o corte da varredura
 * andava junto com o relógio e nenhum pedido confirmado voltava a ser olhado. Agora: o marcador é trocado pelo horário atual UMA vez
 * (e o log diz isso, sem valor nem dado pessoal); as rodadas seguintes usam o horário gravado.
 * Banco `_test`, serviço real. Ver docs/03-funcionalidades/AVISOS_FILA_DE_ENVIO.md.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "./setup";
import { ORDER_NOTICE_SINCE_SETTING, installMarker } from "@/modules/notifications/order-notices";

const put = (value: unknown) => db.setting.upsert({ where: { key: ORDER_NOTICE_SINCE_SETTING }, create: { key: ORDER_NOTICE_SINCE_SETTING, value: value as never, type: "string", group: "notifications", label: "x" }, update: { value: value as never } });
const stored = async () => (await db.setting.findUnique({ where: { key: ORDER_NOTICE_SINCE_SETTING }, select: { value: true } }))?.value;
const t0 = new Date("2026-11-10T12:00:00.000Z"), t1 = new Date("2026-11-10T12:05:00.000Z"), t2 = new Date("2026-11-10T12:10:00.000Z");

describe("marcador da instalação estragado (O2 da r294)", () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { warn = vi.spyOn(console, "warn").mockImplementation(() => undefined); });
  afterEach(async () => { warn.mockRestore(); await db.setting.deleteMany({ where: { key: ORDER_NOTICE_SINCE_SETTING } }); });
  afterAll(async () => { await db.setting.deleteMany({ where: { key: ORDER_NOTICE_SINCE_SETTING } }); });

  for (const bad of ["lixo-nao-e-data", "", 12345, null, { a: 1 }]) {
    it(`valor ${JSON.stringify(bad)}: vira o horário atual UMA vez; a rodada seguinte NÃO anda junto com o relógio`, async () => {
      await put(bad as never);
      expect((await installMarker(t0)).toISOString()).toBe(t0.toISOString());
      expect(await stored()).toBe(t0.toISOString());                                              // regravado (antes ficava o lixo)
      expect((await installMarker(t1)).toISOString()).toBe(t0.toISOString());                     // antes: devolvia t1, o corte andava com o relógio
      expect((await installMarker(t2)).toISOString()).toBe(t0.toISOString());
      expect(warn).toHaveBeenCalledTimes(1);                                                      // avisa uma vez, nas rodadas seguintes o valor já é bom
      if (typeof bad === "string" && bad.length > 0) expect(String(warn.mock.calls[0]![0])).not.toContain(bad);   // sem o valor no log
    });
  }
  it("marcador bom: não muda, não avisa; ausente: grava agora (como antes)", async () => {
    await put(t0.toISOString());
    expect((await installMarker(t2)).toISOString()).toBe(t0.toISOString());
    expect(warn).not.toHaveBeenCalled();
    await db.setting.deleteMany({ where: { key: ORDER_NOTICE_SINCE_SETTING } });
    expect((await installMarker(t1)).toISOString()).toBe(t1.toISOString());
    expect(await stored()).toBe(t1.toISOString());
    expect(warn).not.toHaveBeenCalled();
  });
});
