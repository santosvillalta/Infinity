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
    // Mercado Livre E1-a (MERCADO_LIVRE_INTEGRACAO.md §13.3): a chave do app e o número da conta da loja
    for (const n of ["ML_CLIENT_ID", "ML_CLIENT_SECRET", "ML_EXPECTED_USER_ID"]) expect(r.out).toContain(n);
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

    // R-04 §13 (backup no Google Drive): os comandos do PC mostram "NOME=valor"; colar a linha inteira ou o valor errado só falharia de madrugada
    const PUB = `infbk1pub:${"A".repeat(43)}`;
    for (const [nome, ruim, msg] of [
      ["BACKUP_PUBLIC_KEY", `BACKUP_PUBLIC_KEY=${PUB}`, "cole só o valor"],
      ["BACKUP_GDRIVE_REFRESH_TOKEN", "BACKUP_GDRIVE_REFRESH_TOKEN=1//0token-falso", "cole só o valor"],
      ["BACKUP_PUBLIC_KEY", "infbk1pub:curta", "começa com infbk1pub:"],
      // montado por partes (como no #155): o literal inteiro casa com o padrão de credencial do export.sh, que aborta
      ["BACKUP_PUBLIC_KEY", ["-----BEGIN", "PRIVATE KEY-----"].join(" "), "começa com infbk1pub:"],
      ["BACKUP_GDRIVE_FOLDER_ID", "https://drive.google.com/drive/folders/abc123", "sem endereço"],
      ["BACKUP_GDRIVE_CLIENT_ID", "GOCSPX-isto-e-a-chave-secreta", "googleusercontent"],
    ] as const) {
      it(`${nome}='${ruim.slice(0, 30)}…' ⇒ recusa, nada muda`, () => {
        const r = runTty(nome, ruim);
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain(msg);
        expect(envFile()).toBe(BASE);
      });
    }
    it("valores certos do backup no Drive são gravados", () => {
      for (const [nome, ok] of [["BACKUP_PUBLIC_KEY", PUB], ["BACKUP_GDRIVE_FOLDER_ID", "1AbC_dEf-123"], ["BACKUP_GDRIVE_CLIENT_ID", "123-abc.apps.googleusercontent.com"]] as const) {
        const r = runTty(nome, ok);
        expect(r.code, r.out).toBe(0);
        expect(envFile()).toContain(`${nome}='${ok}'`);
      }
    });

    it("ML_EXPECTED_USER_ID e ML_CLIENT_ID: só dígitos (a conta e o App ID); ML_CLIENT_SECRET aceita texto", () => {
      expect(runTty("ML_EXPECTED_USER_ID", "123456789").code).toBe(0);
      expect(envFile()).toContain("ML_EXPECTED_USER_ID='123456789'");
      for (const ruim of ["INFINITYLED", "123 456", "ML_EXPECTED_USER_ID=123", "12a"]) {
        const r = runTty("ML_EXPECTED_USER_ID", ruim);
        expect(r.code, r.out).toBe(1);
        expect(r.out).toMatch(/só o número|cole só o valor/);
      }
      expect(runTty("ML_CLIENT_ID", "abc").code).toBe(1);
      expect(runTty("ML_CLIENT_SECRET", TOKEN).code).toBe(0);
      expect(envFile().match(/^ML_EXPECTED_USER_ID=/gm)).toHaveLength(1);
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
