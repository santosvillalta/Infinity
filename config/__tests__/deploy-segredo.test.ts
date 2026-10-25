/**
 * `scripts/deploy/definir-segredo.sh` (`infinity-segredo NOME`) — lista FECHADA de nomes, entrada escondida, nunca mostra o valor.
 * Melhor Envio (docs/07-lancamento/GUIA_MELHOR_ENVIO.md): o token (`ME_CLIENT_SECRET`) e a chave `ME_SANDBOX` passam a ser
 * aceitos; `ME_SANDBOX` só aceita `true` ou `false` (literal), como o `BACKUP_TARGET` só aceita `s3`/`gdrive`.
 * Casos com terminal usam o `script` (util-linux: CI Linux e contêiner); sem ele (Git Bash do Windows) são pulados.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(__dirname, "../../scripts/deploy/definir-segredo.sh");
const HAS_SCRIPT = process.platform !== "win32" && spawnSync("bash", ["-c", "command -v script"]).status === 0;
const TOKEN = "eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.token-falso-do-melhor-envio.assinatura";
const BASE = "NODE_ENV='production'\nAPP_ENV=''\nRESEND_API_KEY=''\n";

let dir: string, app: string, bin: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "deploy-segredo-"));
  app = path.join(dir, "app"); bin = path.join(dir, "bin");
  mkdirSync(app, { recursive: true }); mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(app, ".env.production"), BASE, { mode: 0o600 });
  writeFileSync(path.join(bin, "docker"), "#!/usr/bin/env bash\necho \"$*\" >> \"$FAKE_DIR/docker.calls\"\nexit 0\n"); chmodSync(path.join(bin, "docker"), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const envFile = () => readFileSync(path.join(app, ".env.production"), "utf8");
const env = () => ({ ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, APP_DIR: app, FAKE_DIR: dir });
function run(args: string[]) {
  const r = spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8", timeout: 30_000, env: env(), input: "" });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
/**
 * Com terminal (pty do `script`): digita o valor DEPOIS da pergunta (como uma pessoa — com o eco já desligado pelo `read -s`;
 * mandar tudo de uma vez faria o terminal ecoar o valor antes do `read`) e responde "n" ao reinício.
 */
function runTty(nome: string, valor: string) {
  const r = spawnSync("bash", ["-c", `(sleep 1; printf '%s\\n' "$VALOR"; sleep 0.5; printf 'n\\n') | script -qec "bash '${SCRIPT}' ${nome}" /dev/null`],
    { encoding: "utf8", timeout: 30_000, env: { ...env(), VALOR: valor } });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

describe("definir-segredo.sh — lista fechada", () => {
  it("nome fora da lista ⇒ código 2 e a lista inclui ME_CLIENT_SECRET e ME_SANDBOX (e não as chaves de ligar o pagamento)", () => {
    const r = run(["NAO_EXISTE"]);
    expect(r.code).toBe(2);
    expect(r.out).toContain("ME_CLIENT_SECRET");
    expect(r.out).toContain("ME_SANDBOX");
    for (const n of ["CHECKOUT_PRO_ENABLED", "MP_EXPECTED_ENVIRONMENT", "APP_ENV", "PAYMENT_DIRECT_CHARGE_ENABLED", "ME_CLIENT_ID"]) expect(r.out).not.toContain(` ${n}\n`);
    expect(envFile()).toBe(BASE);
  });

  it.runIf(!!process.env.CI)("CI: o `script` (util-linux) existe para os casos com terminal", () => { expect(HAS_SCRIPT).toBe(true); });

  describe.skipIf(!HAS_SCRIPT)("com terminal", () => {
    it("ME_CLIENT_SECRET: grava a linha, mostra só o tamanho, nunca o valor", () => {
      const r = runTty("ME_CLIENT_SECRET", TOKEN);
      expect(r.code, r.out).toBe(0);
      expect(envFile()).toContain(`ME_CLIENT_SECRET='${TOKEN}'`);
      expect(r.out).toContain(`ME_CLIENT_SECRET definido (${TOKEN.length} caracteres)`);
      expect(r.out).not.toContain(TOKEN);
      expect(envFile().startsWith(BASE)).toBe(true);                          // o resto do arquivo fica igual
    });

    it("ME_SANDBOX: aceita false e true literais (troca a linha, não duplica)", () => {
      expect(runTty("ME_SANDBOX", "false").code).toBe(0);
      expect(envFile()).toContain("ME_SANDBOX='false'");
      expect(runTty("ME_SANDBOX", "true").code).toBe(0);
      expect(envFile().match(/^ME_SANDBOX=/gm)).toHaveLength(1);
      expect(envFile()).toContain("ME_SANDBOX='true'");
    });

    for (const ruim of ["False", "FALSE", "nao", "0", "off", "falso"]) {
      it(`ME_SANDBOX='${ruim}' ⇒ recusa, nada muda (o app só entende true/false)`, () => {
        const r = runTty("ME_SANDBOX", ruim);
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain("ME_SANDBOX só aceita true ou false");
        expect(envFile()).toBe(BASE);
      });
    }
  });
});
