# Shim da evidência do A-10 (roda DENTRO do worktree do SHA anterior): a função de teste que fixa o canal de estorno não
# existe antes do A-10. A chamada vira opcional para que as asserções de COMPORTAMENTO rodem contra o código antigo.
import pathlib
p = pathlib.Path("tests/db/checkout-pro-a10.test.ts")
s = p.read_text()
s = s.replace("Refunds.setCheckoutProRefundChannelForTests(", "(Refunds as unknown as { setCheckoutProRefundChannelForTests?: (c: unknown) => void }).setCheckoutProRefundChannelForTests?.(")
p.write_text(s)
