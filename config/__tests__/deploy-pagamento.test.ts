/**
 * Homologação real do Mercado Pago (R-06; `docs/07-lancamento/GUIA_MERCADO_PAGO_PRODUCAO.md`):
 *  - o nginx da fase 0 deixa SÓ o POST do webhook do Mercado Pago fora da senha de porta (`scripts/deploy/05-proxy.sh`);
 *  - `scripts/deploy/pagamento.sh` (`infinity-pagamento`) liga o modo homologação e desliga o pagamento sem editar o
 *    `.env.production` à mão — com um `docker` FALSO no PATH (nunca o de verdade). Falha FECHADA: linha fora do formato,
 *    segredo faltando, ambiente de produção, homologação já registrada, `APP_ENV` estranho, sem terminal ou palavra errada
 *    ⇒ nada muda. `desligar` só põe `CHECKOUT_PRO_ENABLED='false'`: o token e o ambiente esperado ficam, para a loja
 *    continuar acompanhando o pagamento que já estava em andamento.
 * Os casos com terminal usam o `script` (util-linux: CI Linux e contêiner); sem ele (Git Bash do Windows) eles são pulados.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const SCRIPT = path.join(ROOT, "scripts/deploy/pagamento.sh");
const PROXY = path.join(ROOT, "scripts/deploy/05-proxy.sh");
const HAS_SCRIPT = process.platform !== "win32" && spawnSync("bash", ["-c", "command -v script"]).status === 0;
const HAS_FLOCK = spawnSync("bash", ["-c", "command -v flock"]).status === 0;

// valores FALSOS, só para provar que nunca aparecem na tela nem no registro
const TOKEN = "APP_USR-0000-token-falso-de-teste-9999";
const SEGREDO = "segredo-falso-do-webhook-1234567890";
const CHAVE_PUB = "APP_USR-chave-publica-falsa-0000";
const BASE_ENV: Record<string, string> = {
  NODE_ENV: "production", APP_ENV: "", DATABASE_URL: "postgresql://infinity:senha-banco-falsa@db:5432/infinity_store",
  CHECKOUT_PRO_ENABLED: "false", PAYMENT_DIRECT_CHARGE_ENABLED: "false", MP_EXPECTED_ENVIRONMENT: "", MP_EXPECTED_ACCOUNT_ID: "123456789",
  MP_PUBLIC_KEY: CHAVE_PUB, MP_ACCESS_TOKEN: TOKEN, MP_WEBHOOK_SECRET: SEGREDO, MP_HOMOLOGATED_AT: "", RESEND_API_KEY: "re_falsa",
};
const envText = (v: Record<string, string>, extra = "") => `# gerado pelo teste\n${Object.entries(v).map(([k, x]) => `${k}='${x}'`).join("\n")}\n${extra}`;

let dir: string, base: string, app: string, bin: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "deploy-pagamento-"));
  base = path.join(dir, "opt"); app = path.join(base, "app"); bin = path.join(dir, "bin");
  mkdirSync(app, { recursive: true }); mkdirSync(bin, { recursive: true }); mkdirSync(path.join(base, "alertas"), { recursive: true });
  writeFileSync(path.join(app, ".env.production"), envText(BASE_ENV), { mode: 0o600 });
  const fakes: [string, string][] = [
    ["docker", "#!/usr/bin/env bash\necho \"$*\" >> \"$FAKE_DIR/docker.calls\"\nexit \"${FAKE_UP_RC:-0}\"\n"],
    ["curl", "#!/usr/bin/env bash\necho x >> \"$FAKE_DIR/curl.calls\"\nexit \"${FAKE_HEALTH_RC:-0}\"\n"],
  ];
  if (!HAS_FLOCK) fakes.push(["flock", "#!/usr/bin/env bash\nexit 0\n"]);
  for (const [name, body] of fakes) { writeFileSync(path.join(bin, name), body); chmodSync(path.join(bin, name), 0o755); }
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const envFile = () => readFileSync(path.join(app, ".env.production"), "utf8");
const setEnv = (v: Partial<Record<string, string>>, extra = "") => writeFileSync(path.join(app, ".env.production"), envText({ ...BASE_ENV, ...v } as Record<string, string>, extra));
const calls = () => (existsSync(path.join(dir, "docker.calls")) ? readFileSync(path.join(dir, "docker.calls"), "utf8") : "");
const registro = () => (existsSync(path.join(base, "pagamento.log")) ? readFileSync(path.join(base, "pagamento.log"), "utf8") : "");
const env = (e: Record<string, string> = {}) => ({ ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, INFINITY_HOME: base, APP_DIR: app,
  FAKE_DIR: dir, HEALTH_INTERVALO: "0", HEALTH_TENTATIVAS: "2", ...e });

/** Sem terminal (stdin é um pipe). */
function run(args: string[], e: Record<string, string> = {}, input = "") {
  const r = spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8", timeout: 30_000, env: env(e), input });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
/** Com terminal de verdade (pty do `script`), digitando `input`. */
function runTty(args: string[], input: string, e: Record<string, string> = {}) {
  const cmd = ["bash", SCRIPT, ...args].map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" ");
  const r = spawnSync("script", ["-qec", cmd, "/dev/null"], { encoding: "utf8", timeout: 30_000, env: env(e), input });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

describe("05-proxy.sh — só o webhook do Mercado Pago sai da senha de porta", () => {
  const proxy = readFileSync(PROXY, "utf8");
  // o bloco do site de produção (heredoc do sites-available/infinity)
  const site = proxy.slice(proxy.indexOf("cat > /etc/nginx/sites-available/infinity"), proxy.indexOf("cat > /etc/nginx/snippets/infinity-proxy-headers.conf"));

  it("o bloco do webhook está LIGADO (não comentado): só POST, sem senha, URI fixa, corpo pequeno, com limite", () => {
    const i = site.indexOf("\n  location = /api/webhooks/mercadopago {");
    expect(i, "bloco do webhook ausente ou comentado no 05-proxy.sh").toBeGreaterThan(-1);
    const bloco = site.slice(i, site.indexOf("\n  }", i));
    expect(bloco).toContain("auth_basic off;");
    expect(bloco).toContain("limit_except POST { deny all; }");
    expect(bloco).toContain("limit_req zone=infinity_geral");
    expect(bloco).toContain("client_max_body_size 64k;");
    expect(bloco).toContain("include snippets/infinity-proxy-headers.conf;");
    expect(bloco).toContain("proxy_pass http://127.0.0.1:3000/api/webhooks/mercadopago\\$is_args\\$args;");
    expect(site).not.toMatch(/#\s*location = \/api\/webhooks\/mercadopago/);
  });

  it("o texto do site (heredoc SEM aspas, rodado como root) não tem crase nem $( — o bash os executaria", () => {
    // achado nesta prova: o comentário do #112 tinha crases e o 05-proxy.sh rodava `\z` e `$` como comandos
    const linhas = site.split("\n").filter((l) => l.includes("`") || l.includes("$("));
    expect(linhas, linhas.join("\n")).toEqual([]);
  });

  it("nenhuma outra porta aberta: `auth_basic off` só em robots.txt, /api/health, /email/*.png e o webhook", () => {
    const ativas = site.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
    expect(ativas.match(/auth_basic off;/g)?.length).toBe(4);
    expect(site).toContain('location / {\n    auth_basic "Infinity - acesso restrito";');
  });
});

describe("pagamento.sh — infinity-pagamento (liga/desliga o Checkout Pro)", () => {
  it("ação desconhecida ⇒ código 2, nada muda", () => {
    const antes = envFile();
    for (const a of [[], ["producao"], ["ligar"], ["homologacao;rm"], ["HOMOLOGACAO"]]) {
      const r = run(a);
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("infinity-pagamento estado | homologacao | desligar");
    }
    expect(envFile()).toBe(antes); expect(calls()).toBe("");
  });

  it("estado: mostra o modo e só 'definido'/'VAZIO' para os segredos — nunca o valor", () => {
    const r = run(["estado"]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("DESLIGADO");
    expect(r.out).toContain("MP_ACCESS_TOKEN: definido");
    expect(r.out).not.toContain(TOKEN); expect(r.out).not.toContain(SEGREDO); expect(r.out).not.toContain(CHAVE_PUB);
    expect(r.out).not.toContain("senha-banco-falsa");
    setEnv({ MP_WEBHOOK_SECRET: "" });
    expect(run(["estado"]).out).toContain("MP_WEBHOOK_SECRET: VAZIO");
  });

  for (const [caso, mudanca, extra] of [
    ["linha ausente", { APP_ENV: undefined }, ""],
    ["linha repetida", {}, "CHECKOUT_PRO_ENABLED='true'\n"],
    ["forma YAML que o compose também lê", {}, "APP_ENV: 'staging-demo'\n"],
    ["export", {}, "export MP_EXPECTED_ENVIRONMENT=production\n"],
    ["sem aspas simples", { CHECKOUT_PRO_ENABLED: undefined }, "CHECKOUT_PRO_ENABLED=true\n"],
  ] as const) {
    it(`linha fora do formato (${caso}) ⇒ recusa, nada muda`, () => {
      const v = { ...BASE_ENV, ...mudanca } as Record<string, string | undefined>;
      writeFileSync(path.join(app, ".env.production"), envText(Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) as Record<string, string>, extra));
      const antes = envFile();
      const r = run(["estado"]);
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("não está no formato esperado");
      expect(envFile()).toBe(antes);
    });
  }

  it("sem terminal ⇒ recusa (a palavra de confirmação tem de ser digitada), nada muda", () => {
    const antes = envFile();
    for (const a of ["homologacao", "desligar"]) {
      const r = run([a], {}, "HOMOLOGAR\nDESLIGAR\n");
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("rode num terminal");
    }
    expect(envFile()).toBe(antes); expect(calls()).toBe(""); expect(registro()).toBe("");
  });

  describe.skipIf(!HAS_SCRIPT)("com terminal", () => {
    it("homologacao com HOMOLOGAR ⇒ liga as três chaves, preserva o resto, registra sem segredo e reinicia app/worker/backup", () => {
      const antes = envFile();
      const r = runTty(["homologacao"], "HOMOLOGAR\n");
      expect(r.code, r.out).toBe(0);
      const depois = envFile();
      expect(depois).toContain("CHECKOUT_PRO_ENABLED='true'");
      expect(depois).toContain("MP_EXPECTED_ENVIRONMENT='homologation'");
      expect(depois).toContain("APP_ENV='homologation'");
      // todas as outras linhas iguais (segredos intactos)
      const resto = (t: string) => t.split("\n").filter((l) => !/^(CHECKOUT_PRO_ENABLED|MP_EXPECTED_ENVIRONMENT|APP_ENV)=/.test(l));
      expect(resto(depois)).toEqual(resto(antes));
      expect(statSync(path.join(app, ".env.production")).mode & 0o777).toBe(0o600);
      expect(calls()).toContain("compose --env-file .env.production -f docker-compose.prod.yml up -d --no-build app worker backup");
      expect(registro()).toMatch(/homologacao/);
      for (const s of [TOKEN, SEGREDO, CHAVE_PUB]) { expect(registro()).not.toContain(s); expect(r.out).not.toContain(s); }
      expect(r.out).toContain("HOMOLOGAÇÃO");
    });

    it("palavra errada (sim, homologar minúsculo, vazio) ⇒ nada muda", () => {
      const antes = envFile();
      for (const w of ["sim\n", "homologar\n", "\n"]) {
        const r = runTty(["homologacao"], w);
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain("nada mudou");
      }
      expect(envFile()).toBe(antes); expect(calls()).toBe(""); expect(registro()).toBe("");
    });

    for (const [caso, mudanca, msg] of [
      ["token vazio", { MP_ACCESS_TOKEN: "" }, "MP_ACCESS_TOKEN"],
      ["segredo do webhook vazio", { MP_WEBHOOK_SECRET: "" }, "MP_WEBHOOK_SECRET"],
      ["conta esperada vazia", { MP_EXPECTED_ACCOUNT_ID: "" }, "MP_EXPECTED_ACCOUNT_ID"],
      ["conta esperada não numérica", { MP_EXPECTED_ACCOUNT_ID: "APP_USR-123" }, "MP_EXPECTED_ACCOUNT_ID"],
      ["já em produção", { MP_EXPECTED_ENVIRONMENT: "production", CHECKOUT_PRO_ENABLED: "true" }, "produção"],
      ["homologação já registrada", { MP_HOMOLOGATED_AT: "2026-10-25" }, "MP_HOMOLOGATED_AT"],
      ["APP_ENV estranho", { APP_ENV: "staging-demo" }, "APP_ENV"],
    ] as const) {
      it(`homologacao recusada (${caso}) ⇒ nada muda, nem pergunta a palavra`, () => {
        setEnv(mudanca);
        const antes = envFile();
        const r = runTty(["homologacao"], "HOMOLOGAR\n");
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain(msg);
        expect(r.out).not.toContain("digite HOMOLOGAR");
        expect(envFile()).toBe(antes); expect(calls()).toBe("");
      });
    }

    it("homologacao com atualização incompleta (ALERTA) ⇒ recusa antes de mexer", () => {
      writeFileSync(path.join(base, "alertas/ALERTA-deploy-incompleto"), "x");
      const antes = envFile();
      const r = runTty(["homologacao"], "HOMOLOGAR\n");
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("atualização que NÃO terminou");
      expect(envFile()).toBe(antes); expect(calls()).toBe("");
    });

    it("loja não volta depois do reinício ⇒ código 1 e manda desligar", () => {
      const r = runTty(["homologacao"], "HOMOLOGAR\n", { FAKE_HEALTH_RC: "7" });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("infinity-pagamento desligar");
    });

    it("desligar com DESLIGAR ⇒ só CHECKOUT_PRO_ENABLED='false'; token, conta e ambiente ficam (acompanha o que está em andamento)", () => {
      setEnv({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "homologation", APP_ENV: "homologation" });
      const antes = envFile();
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(0);
      const depois = envFile();
      expect(depois).toContain("CHECKOUT_PRO_ENABLED='false'");
      expect(depois.replace("CHECKOUT_PRO_ENABLED='false'", "CHECKOUT_PRO_ENABLED='true'")).toBe(antes);
      expect(calls()).toContain("up -d --no-build app worker backup");
      expect(registro()).toMatch(/desligar/);
      expect(r.out).toContain("DESLIGADO");
    });

    it("desligar com a palavra errada ⇒ nada muda", () => {
      setEnv({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "homologation", APP_ENV: "homologation" });
      const antes = envFile();
      const r = runTty(["desligar"], "sim\n");
      expect(r.code, r.out).toBe(1);
      expect(envFile()).toBe(antes); expect(calls()).toBe("");
    });

    it("desligar com atualização incompleta ⇒ grava, NÃO reinicia e avisa que só vale no reinício", () => {
      setEnv({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "homologation", APP_ENV: "homologation" });
      writeFileSync(path.join(base, "alertas/ALERTA-deploy-incompleto"), "x");
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(1);
      expect(envFile()).toContain("CHECKOUT_PRO_ENABLED='false'");
      expect(calls()).toBe("");
      expect(r.out).toContain("só vale quando a loja reiniciar");
    });

    it("já desligado ⇒ nada muda, sem reinício", () => {
      const antes = envFile();
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(0);
      expect(r.out).toContain("já está desligado");
      expect(envFile()).toBe(antes); expect(calls()).toBe("");
    });
  });
});
