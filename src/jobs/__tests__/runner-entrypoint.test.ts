/**
 * CI do PR #61 (run 38206193212): `tests/db/payment-reminder.test.ts` caiu por "Hook timed out in 60000ms". Causa: o runner do
 * CI fica em `/actions-runner/...` e a trava do `src/jobs/runner.ts` (`/runner/.test(process.argv[1])`) via "runner" NO CAMINHO
 * do vitest — o WORKER INTEIRO subia dentro do processo de teste que importava o arquivo, rodando jobs no banco de teste ao
 * mesmo tempo que o teste (e segurando a limpeza do `afterAll`). Só o processo iniciado PELO próprio arquivo pode subir o worker.
 */
import { describe, expect, it } from "vitest";
import { isEntrypoint } from "../entrypoint";

const CI_VITEST = "/actions-runner/_work/Infinity/Infinity/node_modules/vitest/vitest.mjs";

describe("trava de entrada dos jobs", () => {
  it("só o nome EXATO do arquivo conta — pasta com 'runner' no nome (runner do CI) não", () => {
    expect(isEntrypoint(CI_VITEST, "runner")).toBe(false);
    expect(isEntrypoint("/home/actions-runner/app/src/jobs/expire-reservations.ts", "runner")).toBe(false);
    expect(isEntrypoint(undefined, "runner")).toBe(false);
    for (const ok of ["/app/src/jobs/runner.ts", "C:\\Infinity\\src\\jobs\\runner.ts", "src/jobs/runner.ts", "/app/dist/jobs/runner.js", "/app/dist/jobs/runner.mjs"])
      expect(isEntrypoint(ok, "runner"), ok).toBe(true);
    expect(isEntrypoint("/app/src/jobs/payment-reminders.ts", "payment-reminders")).toBe(true);
    expect(isEntrypoint("/actions-runner/_work/x/src/jobs/payment-reminders-old.ts", "payment-reminders")).toBe(false);
  });
});
