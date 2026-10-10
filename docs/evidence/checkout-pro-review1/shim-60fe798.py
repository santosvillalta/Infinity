# Shim do SHA 60fe798: SÓ o ponto de pausa de teste do A3, no MESMO lugar do novo (depois da transação que grava a
# observação, antes de aplicar a situação). Nenhum comportamento de produção muda (sem barreira = no-op).
p = "src/modules/payments/checkout-charges.service.ts"
s = open(p, encoding="utf8").read()
anchor = '  });\n  if (r.verdict === "linked" && r.paymentId) {\n    if (tr.kind === "status") {'
assert s.count(anchor) == 1
s = s.replace(anchor, '  });\n  await chargeBarrier?.("registered");\n' + anchor[len('  });\n'):])
anchor2 = 'export type RegisterResult'
assert s.count(anchor2) == 1
s = s.replace(anchor2, 'let chargeBarrier: ((stage: string) => Promise<void>) | null = null;\nexport function setChargeBarrierForTests(f: typeof chargeBarrier) { chargeBarrier = f; }\n' + anchor2)
open(p, "w", encoding="utf8").write(s)
