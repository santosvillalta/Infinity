/**
 * Homologação real do Mercado Pago (R-06; `docs/07-lancamento/GUIA_MERCADO_PAGO_PRODUCAO.md`):
 *  - o nginx da fase 0 deixa SÓ o POST do webhook do Mercado Pago fora da senha de porta (`scripts/deploy/05-proxy.sh`);
 *  - `scripts/deploy/pagamento.sh` (`infinity-pagamento`) liga o modo homologação ou o modo produção (`producao`, depois de
 *    K1/K6) e desliga o pagamento; `abertura` diz se o site pode abrir (sem senha de porta) — sem editar o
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
const REAL_FLOCK = HAS_FLOCK ? spawnSync("bash", ["-c", "command -v flock"], { encoding: "utf8" }).stdout.trim() : "";
const GERAR_SITE = path.join(ROOT, "docs/evidence/mercadopago-homologacao/gerar.sh");   // o site do 05-proxy.sh, como na prova

// valores FALSOS, só para provar que nunca aparecem na tela nem no registro
const TOKEN = "APP_USR-0000-token-falso-de-teste-9999";
const SEGREDO = "segredo-falso-do-webhook-1234567890";
const CHAVE_PUB = "APP_USR-chave-publica-falsa-0000";
const BASE_ENV: Record<string, string> = {
  NODE_ENV: "production", APP_ENV: "", DATABASE_URL: "postgresql://infinity:senha-banco-falsa@db:5432/infinity_store",
  CHECKOUT_PRO_ENABLED: "false", PAYMENT_DIRECT_CHARGE_ENABLED: "false", MP_EXPECTED_ENVIRONMENT: "", MP_EXPECTED_ACCOUNT_ID: "123456789",
  MP_PUBLIC_KEY: CHAVE_PUB, MP_ACCESS_TOKEN: TOKEN, MP_WEBHOOK_SECRET: SEGREDO, MP_HOMOLOGATED_AT: "", RESEND_API_KEY: "re_falsa",
};
// docker FALSO: `up -d` copia o arquivo para a "loja rodando"; `exec -T app printenv` lê dela (as 4 chaves sem segredo)
const FAKE_DOCKER = String.raw`#!/usr/bin/env bash
echo "$*" >> "$FAKE_DIR/docker.calls"
case "$*" in
  # a prontidão: a linha do Checkout Pro vem de FAKE_READINESS quando FAKE_READINESS_SET (sem chaves: o String.raw interpolaria)
  *"ops:readiness"*) if [ -n "$FAKE_READINESS_SET" ]; then echo "$FAKE_READINESS"; else echo "✔ READY   Checkout Pro (Mercado Pago) [R-06] — ligado em production (conta 123456789)"; fi
    echo "✖ BLOCKED Homologação real do Mercado Pago [R-06] — não registrada"; echo "Resultado: BLOCKED FOR PRODUCTION"; exit 0;;
  *"up -d"*) [ -z "$FAKE_UP_RC" ] || exit "$FAKE_UP_RC"; touch "$FAKE_DIR/subiu"
    # FAKE_UP_RELIGA: no reinício, outra sessão regrava a homologação no arquivo (e a loja sobe assim)
    [ -z "$FAKE_UP_RELIGA" ] || cp "$FAKE_DIR/ligado.env" "$APP_DIR/.env.production"
    [ -n "$FAKE_UP_SEM_EFEITO" ] || cp "$APP_DIR/.env.production" "$FAKE_DIR/rodando"; exit 0;;
  *"ps -a --format"*) [ -z "$FAKE_PS_RC" ] || exit "$FAKE_PS_RC"; echo "$FAKE_PS_STATE"; exit 0;;
  # FAKE_EXEC_RC: a leitura da loja rodando falha ATÉ um reinício (depois dele a loja responde)
  *"exec -T app printenv"*) [ -z "$FAKE_EXEC_RC" ] || [ -e "$FAKE_DIR/subiu" ] || exit "$FAKE_EXEC_RC"
    for n in CHECKOUT_PRO_ENABLED MP_EXPECTED_ENVIRONMENT APP_ENV PAYMENT_DIRECT_CHARGE_ENABLED; do
      sed -n "s/^$n='\(.*\)'$/\1/p" "$FAKE_DIR/rodando"; done; exit 0;;
esac
exit 0
`;
const SITE_FECHADO = 'server {\n  location / {\n    auth_basic "Infinity - acesso restrito";\n  }\n}\n';
const SITE_ABERTO = "server {\n  # auth_basic \"Infinity - acesso restrito\";\n  location / {\n    auth_basic off;\n  }\n}\n";
const envText = (v: Record<string, string>, extra = "") => `# gerado pelo teste\n${Object.entries(v).map(([k, x]) => `${k}='${x}'`).join("\n")}\n${extra}`;

let dir: string, base: string, app: string, bin: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "deploy-pagamento-"));
  base = path.join(dir, "opt"); app = path.join(base, "app"); bin = path.join(dir, "bin");
  mkdirSync(app, { recursive: true }); mkdirSync(bin, { recursive: true }); mkdirSync(path.join(base, "alertas"), { recursive: true });
  writeFileSync(path.join(app, ".env.production"), envText(BASE_ENV), { mode: 0o600 });
  writeFileSync(path.join(dir, "nginx-site"), SITE_FECHADO);
  writeFileSync(path.join(dir, "rodando"), envFile());                       // a "loja rodando" começa igual ao arquivo
  const fakes: [string, string][] = [
    ["docker", FAKE_DOCKER],
    ["curl", "#!/usr/bin/env bash\necho x >> \"$FAKE_DIR/curl.calls\"\nexit \"${FAKE_HEALTH_RC:-0}\"\n"],
    // `id -u` FALSO SEMPRE: 1000 (o usuário infinity) — o runner do CI roda como root e a trava contra sudo recusaria tudo;
    // só com FAKE_ROOT devolve 0 (simula `sudo infinity-pagamento …`). O resto vai para o `id` de verdade
    ["id", "#!/usr/bin/env bash\nif [ \"$1\" = \"-u\" ]; then if [ -n \"$FAKE_ROOT\" ]; then echo 0; else echo 1000; fi; exit 0; fi\nexec /usr/bin/id \"$@\"\n"],
  ];
  // flock: o de verdade quando existe (Linux/CI), com um gancho FAKE_FLOCK_HOOK que roda ANTES de pegar a trava — simula outra
  // sessão mexendo no arquivo enquanto esta esperava a palavra; no Git Bash do Windows, um falso que sempre deixa passar
  fakes.push(["flock", HAS_FLOCK
    ? `#!/usr/bin/env bash\n[ -z "$FAKE_FLOCK_HOOK" ] || bash -c "$FAKE_FLOCK_HOOK"\nexec ${REAL_FLOCK} "$@"\n`
    : "#!/usr/bin/env bash\n[ -z \"$FAKE_FLOCK_HOOK\" ] || bash -c \"$FAKE_FLOCK_HOOK\"\nexit 0\n"]);
  for (const [name, body] of fakes) { writeFileSync(path.join(bin, name), body); chmodSync(path.join(bin, name), 0o755); }
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const envFile = () => readFileSync(path.join(app, ".env.production"), "utf8");
const setEnv = (v: Partial<Record<string, string>>, extra = "") => writeFileSync(path.join(app, ".env.production"), envText({ ...BASE_ENV, ...v } as Record<string, string>, extra));
const calls = () => (existsSync(path.join(dir, "docker.calls")) ? readFileSync(path.join(dir, "docker.calls"), "utf8") : "");
const registro = () => (existsSync(path.join(base, "pagamento.log")) ? readFileSync(path.join(base, "pagamento.log"), "utf8") : "");
const env = (e: Record<string, string> = {}) => ({ ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, INFINITY_HOME: base, APP_DIR: app,
  FAKE_DIR: dir, NGINX_SITE: path.join(dir, "nginx-site"), HEALTH_INTERVALO: "0", HEALTH_TENTATIVAS: "2", ...e });
const alertaHom = () => existsSync(path.join(base, "alertas/ALERTA-pagamento-homologacao"));
const alertaProd = () => existsSync(path.join(base, "alertas/ALERTA-pagamento-producao-teste"));
const LIGADO = { CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "homologation", APP_ENV: "homologation" };
/** Estado "homologação ligada e loja rodando assim" (como depois de um `homologacao` que deu certo). */
function ligado() {
  setEnv(LIGADO);
  writeFileSync(path.join(dir, "rodando"), envFile());
  writeFileSync(path.join(base, "alertas/ALERTA-pagamento-homologacao"), "x");
}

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

  it("nenhuma outra porta aberta: `auth_basic off` só em robots.txt, /api/health, /email/*.png e o webhook", () => {
    const ativas = site.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
    expect(ativas.match(/auth_basic off;/g)?.length).toBe(4);
    expect(site).toContain('location / {\n    auth_basic "Infinity - acesso restrito";');
  });
});

describe("pagamento.sh — infinity-pagamento (liga/desliga o Checkout Pro)", () => {
  it("ação desconhecida ⇒ código 2, nada muda", () => {
    const antes = envFile();
    for (const a of [[], ["produção"], ["PRODUCAO"], ["ligar"], ["homologacao;rm"], ["HOMOLOGACAO"]]) {
      const r = run(a);
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("infinity-pagamento estado | homologacao | producao | desligar");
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
    ["espaço em volta do =", { CHECKOUT_PRO_ENABLED: undefined }, "CHECKOUT_PRO_ENABLED = 'false'\n"],
    ["espaço depois da aspa", { CHECKOUT_PRO_ENABLED: undefined }, "CHECKOUT_PRO_ENABLED='false' \n"],
    ["comentário no fim da linha", { CHECKOUT_PRO_ENABLED: undefined }, "CHECKOUT_PRO_ENABLED='false' # desligado\n"],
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

  // no Git Bash (Windows) o $(…) tira o \r e a linha passaria: o caso só vale no Linux (servidor e CI)
  it.skipIf(process.platform === "win32")("linha com CRLF (\\r no fim, arquivo editado no Windows) ⇒ recusa, nada muda", () => {
    writeFileSync(path.join(app, ".env.production"), envText(BASE_ENV).replace("CHECKOUT_PRO_ENABLED='false'\n", "CHECKOUT_PRO_ENABLED='false'\r\n"));
    const antes = envFile();
    const r = run(["estado"]);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("CHECKOUT_PRO_ENABLED do .env.production não está no formato esperado");
    expect(envFile()).toBe(antes);
  });

  it("argumento a mais, vazio ou com espaço ⇒ código 2, nada muda", () => {
    const antes = envFile();
    for (const a of [["estado", "x"], ["desligar", "--forcar"], ["homologacao", ""], ["estado "], [" desligar"], ["desligar homologacao"]]) {
      const r = run(a);
      expect(r.code, `${JSON.stringify(a)}: ${r.out}`).toBe(2);
      expect(r.out).toContain("infinity-pagamento estado | homologacao | producao | desligar");
    }
    expect(envFile()).toBe(antes); expect(calls()).toBe("");
  });

  it("rodado com sudo (root) ⇒ recusa ANTES de tudo: o .env.production ficaria do root e a loja não o leria", () => {
    const antes = envFile();
    for (const a of ["homologacao", "desligar"]) {
      const r = run([a], { FAKE_ROOT: "1" });
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("rode sem sudo");
    }
    expect(envFile()).toBe(antes); expect(calls()).toBe("");
  });

  it("sem terminal ⇒ recusa (a palavra de confirmação tem de ser digitada), nada muda", () => {
    const antes = envFile();
    for (const a of ["homologacao", "desligar"]) {
      const r = run([a], {}, "HOMOLOGAR\nDESLIGAR\n");
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("rode num terminal");
    }
    expect(envFile()).toBe(antes); expect(calls()).toBe(""); expect(registro()).toBe("");
  });

  it("estado compara o arquivo com a loja RODANDO: arquivo trocado sem reinício ⇒ ATENÇÃO", () => {
    writeFileSync(path.join(dir, "rodando"), envText({ ...BASE_ENV, ...LIGADO }));   // a loja ainda roda com a homologação
    const r = run(["estado"]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("No arquivo: DESLIGADO");
    expect(r.out).toContain("ATENÇÃO — na loja RODANDO: HOMOLOGAÇÃO");
    expect(run(["estado"], { FAKE_EXEC_RC: "1" }).out).toContain("não consegui ler a loja rodando");
  });

  it("estado: cobrança direta ligada à mão ⇒ MISTURADO (nunca 'DESLIGADO')", () => {
    setEnv({ PAYMENT_DIRECT_CHARGE_ENABLED: "true" });
    writeFileSync(path.join(dir, "rodando"), envFile());
    const r = run(["estado"]);
    expect(r.out).toContain("MISTURADO (a cobrança direta está ligada");
    expect(r.out).not.toContain("DESLIGADO");
  });

  // no CI (Linux) o `script` tem de existir: senão os casos com terminal seriam pulados em silêncio
  it.runIf(!!process.env.CI)("CI: o `script` (util-linux) existe para os casos com terminal", () => {
    expect(HAS_SCRIPT).toBe(true);
  });

  describe.skipIf(!HAS_SCRIPT)("com terminal", () => {
    it("homologacao com HOMOLOGAR ⇒ liga as três chaves, preserva o resto, ALERTA, registro sem segredo, reinicia app/worker/backup", () => {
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
      expect(alertaHom()).toBe(true);
      expect(registro()).toMatch(/homologacao/);
      for (const s of [TOKEN, SEGREDO, CHAVE_PUB]) { expect(registro()).not.toContain(s); expect(r.out).not.toContain(s); }
      expect(r.out).toContain("No arquivo: HOMOLOGAÇÃO");
      expect(r.out).toContain("Na loja rodando: igual ao arquivo");
    });

    it("palavra errada (sim, homologar minúsculo, vazio) ⇒ nada muda", () => {
      const antes = envFile();
      for (const w of ["sim\n", "homologar\n", "\n"]) {
        const r = runTty(["homologacao"], w);
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain("nada mudou");
      }
      expect(envFile()).toBe(antes); expect(calls()).toBe(""); expect(registro()).toBe(""); expect(alertaHom()).toBe(false);
    });

    for (const [caso, mudanca, msg] of [
      ["token vazio", { MP_ACCESS_TOKEN: "" }, "MP_ACCESS_TOKEN"],
      ["segredo do webhook vazio", { MP_WEBHOOK_SECRET: "" }, "MP_WEBHOOK_SECRET"],
      ["conta esperada vazia", { MP_EXPECTED_ACCOUNT_ID: "" }, "MP_EXPECTED_ACCOUNT_ID"],
      ["conta esperada não numérica", { MP_EXPECTED_ACCOUNT_ID: "APP_USR-123" }, "MP_EXPECTED_ACCOUNT_ID"],
      ["já em produção", { MP_EXPECTED_ENVIRONMENT: "production", CHECKOUT_PRO_ENABLED: "true" }, "produção"],
      ["homologação já registrada", { MP_HOMOLOGATED_AT: "2026-10-25" }, "MP_HOMOLOGATED_AT"],
      ["APP_ENV estranho", { APP_ENV: "staging-demo" }, "APP_ENV"],
      ["cobrança direta ligada", { PAYMENT_DIRECT_CHARGE_ENABLED: "true" }, "PAYMENT_DIRECT_CHARGE_ENABLED"],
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

    for (const [caso, preparar] of [
      ["loja ABERTA (senha de porta comentada/desligada)", () => writeFileSync(path.join(dir, "nginx-site"), SITE_ABERTO)],
      ["site do nginx ilegível", () => rmSync(path.join(dir, "nginx-site"))],
      // a senha tem de estar no `location /` (o resto do site); um auth_basic em OUTRO bloco não fecha a loja
      ["location / aberto e auth_basic em outro bloco", () => writeFileSync(path.join(dir, "nginx-site"),
        'server {\n  location /admin-extra {\n    auth_basic "x";\n  }\n  location / {\n    proxy_pass http://127.0.0.1:3000;\n  }\n}\n')],
      ["um dos location / sem senha", () => writeFileSync(path.join(dir, "nginx-site"),
        `${SITE_FECHADO}server {\n  location / {\n    proxy_pass http://127.0.0.1:3000;\n  }\n}\n`)],
      ["sem nenhum location /", () => writeFileSync(path.join(dir, "nginx-site"), 'server {\n  auth_basic "x";\n  return 444;\n}\n')],
    ] as const) {
      it(`homologacao recusada: ${caso} ⇒ venda real só com a loja fechada`, () => {
        preparar();
        const antes = envFile();
        const r = runTty(["homologacao"], "HOMOLOGAR\n");
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain("senha de porta do site não está ligada");
        expect(envFile()).toBe(antes); expect(calls()).toBe(""); expect(alertaHom()).toBe(false);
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

    it.skipIf(!HAS_FLOCK)("trava ocupada (atualização rodando) ⇒ nada muda; no desligar avisa que o pagamento CONTINUA LIGADO", () => {
      const lock = path.join(base, ".atualizar.lock");
      const segura = (acao: string, palavra: string) => spawnSync("bash", ["-c",
        `flock "${lock}" sleep 20 & s=$!; sleep 1; script -qec "bash '${SCRIPT}' ${acao}" /dev/null; rc=$?; kill $s; exit $rc`],
        { encoding: "utf8", timeout: 60_000, env: env(), input: `${palavra}\n` });
      const antes = envFile();
      const h = segura("homologacao", "HOMOLOGAR");
      expect(h.status, h.stdout).toBe(1);
      expect(h.stdout).toContain("há uma atualização");
      expect(envFile()).toBe(antes);
      ligado(); const ligadoAntes = envFile();
      const d = segura("desligar", "DESLIGAR");
      expect(d.status, d.stdout).toBe(1);
      expect(d.stdout).toContain("o pagamento CONTINUA LIGADO");
      expect(envFile()).toBe(ligadoAntes);
    });

    it("reinício falha (compose up) ⇒ código 1; o arquivo foi trocado e a mensagem diz isso", () => {
      const r = runTty(["homologacao"], "HOMOLOGAR\n", { FAKE_UP_RC: "1" });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("o arquivo FOI trocado, mas a loja não reiniciou");
      expect(envFile()).toContain("CHECKOUT_PRO_ENABLED='true'");
      ligado();
      const d = runTty(["desligar"], "DESLIGAR\n", { FAKE_UP_RC: "1" });
      expect(d.code, d.out).toBe(1);
      expect(d.out).toContain("o pagamento CONTINUA LIGADO");
      expect(alertaHom()).toBe(true);                                         // a loja rodando ainda está em homologação
      expect(run(["estado"]).out).toContain("ATENÇÃO — na loja RODANDO: HOMOLOGAÇÃO");
    });

    it("loja não volta depois do reinício ⇒ código 1 e manda desligar (arquivo já trocado)", () => {
      const r = runTty(["homologacao"], "HOMOLOGAR\n", { FAKE_HEALTH_RC: "7" });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("infinity-pagamento desligar");
      expect(envFile()).toContain("CHECKOUT_PRO_ENABLED='true'");
    });

    it("desligar com DESLIGAR ⇒ flag e cobrança direta 'false', APP_ENV vazio; token, conta e ambiente ficam; ALERTA some", () => {
      ligado();
      const antes = envFile();
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(0);
      const depois = envFile();
      expect(depois).toContain("CHECKOUT_PRO_ENABLED='false'");
      expect(depois).toContain("APP_ENV=''");
      expect(depois).toContain("MP_EXPECTED_ENVIRONMENT='homologation'");     // a observação do que está em andamento usa
      expect(depois.replace("CHECKOUT_PRO_ENABLED='false'", "CHECKOUT_PRO_ENABLED='true'").replace("APP_ENV=''", "APP_ENV='homologation'")).toBe(antes);
      expect(calls()).toContain("up -d --no-build app worker backup");
      expect(alertaHom()).toBe(false);
      expect(registro()).toMatch(/desligar/);
      expect(r.out).toContain("No arquivo: DESLIGADO");
      expect(r.out).toContain("Na loja rodando: igual ao arquivo");
    });

    it("desligar com linha fora do formato ⇒ recusa e diz que o pagamento CONTINUA LIGADO", () => {
      ligado();
      writeFileSync(path.join(app, ".env.production"), `${envFile()}APP_ENV: 'outro'\n`);
      const antes = envFile();
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("o pagamento CONTINUA LIGADO");
      expect(envFile()).toBe(antes); expect(calls()).toBe("");
    });

    it("desligar: reinício 'deu certo' mas a loja rodando não mudou ⇒ código 1, ALERTA fica, avisa", () => {
      ligado();
      const r = runTty(["desligar"], "DESLIGAR\n", { FAKE_UP_SEM_EFEITO: "1" });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("ATENÇÃO — na loja RODANDO: HOMOLOGAÇÃO");
      expect(r.out).toContain("o pagamento CONTINUA LIGADO");
      expect(alertaHom()).toBe(true);
    });

    it("ALERTA que não pode ser gravado ⇒ homologacao recusa ANTES de trocar o arquivo (nunca venda sem aviso)", () => {
      mkdirSync(path.join(base, "alertas/ALERTA-pagamento-homologacao"));        // um diretório no lugar: o printf falha
      const antes = envFile();
      const r = runTty(["homologacao"], "HOMOLOGAR\n");
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("não consegui gravar o ALERTA");
      expect(envFile()).toBe(antes); expect(calls()).toBe("");
    });

    it("arquivo já diz DESLIGADO mas a loja RODANDO não ⇒ desligar não sai com 'já está desligado': reinicia e confere", () => {
      writeFileSync(path.join(dir, "rodando"), envText({ ...BASE_ENV, ...LIGADO }));   // arquivo editado à mão, sem reinício
      const antes = envFile();
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(0);
      expect(r.out).not.toContain("já está desligado");
      expect(r.out).toContain("a loja rodando não");
      expect(calls()).toContain("up -d --no-build app worker backup");
      expect(r.out).toContain("Na loja rodando: igual ao arquivo");
      expect(envFile()).toBe(antes);
    });

    it("desligar também apaga a cobrança direta ligada à mão", () => {
      setEnv({ ...LIGADO, PAYMENT_DIRECT_CHARGE_ENABLED: "true" });
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(0);
      expect(envFile()).toContain("PAYMENT_DIRECT_CHARGE_ENABLED='false'");
    });

    it("desligar com a palavra errada ⇒ nada muda", () => {
      ligado();
      const antes = envFile();
      const r = runTty(["desligar"], "sim\n");
      expect(r.code, r.out).toBe(1);
      expect(envFile()).toBe(antes); expect(calls()).toBe(""); expect(alertaHom()).toBe(true);
    });

    it("desligar com atualização incompleta ⇒ grava, NÃO reinicia, avisa que o pagamento continua ligado até o reinício", () => {
      ligado();
      writeFileSync(path.join(base, "alertas/ALERTA-deploy-incompleto"), "x");
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(1);
      expect(envFile()).toContain("CHECKOUT_PRO_ENABLED='false'");
      expect(calls()).toBe("");
      expect(r.out).toContain("só vale quando a loja reiniciar");
      expect(r.out).toContain("o pagamento CONTINUA LIGADO");
      expect(alertaHom()).toBe(true);
    });

    it("site GERADO pelo 05-proxy.sh: loja fechada ⇒ homologacao liga; com a senha do location / comentada ⇒ recusa", () => {
      const gerado = path.join(dir, "gerado");
      const g = spawnSync("bash", [GERAR_SITE, PROXY, gerado], { encoding: "utf8" });
      expect(g.status, g.stderr).toBe(0);
      const site = path.join(gerado, "conf.d/site.conf");
      const ok = runTty(["homologacao"], "HOMOLOGAR\n", { NGINX_SITE: site });
      expect(ok.code, ok.out).toBe(0);
      expect(envFile()).toContain("APP_ENV='homologation'");
      setEnv({}); writeFileSync(path.join(dir, "rodando"), envFile()); rmSync(path.join(base, "alertas/ALERTA-pagamento-homologacao"));
      writeFileSync(site, readFileSync(site, "utf8").replace('    auth_basic "Infinity - acesso restrito";', '    # auth_basic "Infinity - acesso restrito";'));
      const aberto = runTty(["homologacao"], "HOMOLOGAR\n", { NGINX_SITE: site });
      expect(aberto.code, aberto.out).toBe(1);
      expect(aberto.out).toContain("senha de porta do site não está ligada");
    });

    it("corrida: outra sessão liga a homologação enquanto o desligar espera a palavra ⇒ o desligar REGRAVA sob a trava e desliga de verdade", () => {
      // arquivo já desligado, loja rodando ligada (caminho "só reiniciar"); no flock, outra sessão põe homologação + ALERTA
      writeFileSync(path.join(dir, "rodando"), envText({ ...BASE_ENV, ...LIGADO }));
      writeFileSync(path.join(dir, "ligado.env"), envText({ ...BASE_ENV, ...LIGADO }));
      const gancho = `cp "${path.join(dir, "ligado.env")}" "${path.join(app, ".env.production")}"; echo x > "${path.join(base, "alertas/ALERTA-pagamento-homologacao")}"`;
      const r = runTty(["desligar"], "DESLIGAR\n", { FAKE_FLOCK_HOOK: gancho });
      expect(r.code, r.out).toBe(0);
      expect(envFile()).toContain("CHECKOUT_PRO_ENABLED='false'");
      expect(envFile()).toContain("APP_ENV=''");
      expect(r.out).toContain("No arquivo: DESLIGADO");
      expect(r.out).toContain("Na loja rodando: igual ao arquivo");
      expect(alertaHom()).toBe(false);
    });

    it("ALERTA velho com o arquivo desligado ⇒ desligar regrava, reinicia e só então apaga o ALERTA", () => {
      writeFileSync(path.join(base, "alertas/ALERTA-pagamento-homologacao"), "x");
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(0);
      expect(calls()).toContain("up -d --no-build app worker backup");
      expect(alertaHom()).toBe(false);
      expect(r.out).toContain("Na loja rodando: igual ao arquivo");
    });

    for (const estado of ["exited", "created", ""]) {
      it(`arquivo já desligado, leitura da loja falha e o app está PARADO (${estado || "sem contêiner"}) ⇒ não sobe a loja, código 1`, () => {
        const antes = envFile();
        const r = runTty(["desligar"], "DESLIGAR\n", { FAKE_EXEC_RC: "1", FAKE_PS_STATE: estado });
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain("a loja está PARADA");
        expect(r.out).not.toContain("a loja rodando não:");
        expect(calls()).not.toContain("up -d");
        expect(envFile()).toBe(antes);
      });
    }

    it("arquivo já desligado, leitura da loja falha mas o app está no ar/reiniciando ⇒ regrava DESLIGADO e reinicia", () => {
      for (const estado of ["running", "restarting"]) {
        rmSync(path.join(dir, "subiu"), { force: true }); rmSync(path.join(dir, "docker.calls"), { force: true });
        const r = runTty(["desligar"], "DESLIGAR\n", { FAKE_EXEC_RC: "1", FAKE_PS_STATE: estado });
        expect(r.code, `${estado}: ${r.out}`).toBe(0);
        expect(calls()).toContain("up -d --no-build app worker backup");
        expect(r.out).toContain("Na loja rodando: igual ao arquivo");
      }
    });

    it("arquivo já desligado, leitura da loja E o estado do app falham ⇒ não sobe nada, código 1", () => {
      const r = runTty(["desligar"], "DESLIGAR\n", { FAKE_EXEC_RC: "1", FAKE_PS_RC: "1" });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("não consegui ver a loja");
      expect(calls()).not.toContain("up -d");
    });

    it("desligar: no reinício outra sessão regrava a homologação ⇒ ALERTA MANTIDO, código 1, CONTINUA LIGADO (arquivo relido manda)", () => {
      ligado();
      writeFileSync(path.join(dir, "ligado.env"), envText({ ...BASE_ENV, ...LIGADO }));
      const r = runTty(["desligar"], "DESLIGAR\n", { FAKE_UP_RELIGA: "1" });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("o pagamento CONTINUA LIGADO");
      expect(alertaHom()).toBe(true);
    });

    it("recusas do desligar (sudo, sem terminal, palavra errada) dizem que o pagamento CONTINUA LIGADO", () => {
      ligado();
      expect(run(["desligar"], { FAKE_ROOT: "1" }).out).toContain("o pagamento CONTINUA LIGADO");
      expect(run(["desligar"], {}, "DESLIGAR\n").out).toContain("o pagamento CONTINUA LIGADO");
      expect(runTty(["desligar"], "sim\n").out).toContain("o pagamento CONTINUA LIGADO");
    });

    it("já desligado (arquivo E loja rodando) ⇒ nada muda, sem reinício (só lê a loja rodando)", () => {
      const antes = envFile();
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(0);
      expect(r.out).toContain("já está desligado");
      expect(envFile()).toBe(antes);
      expect(calls()).toContain("exec -T app printenv");
      expect(calls()).not.toContain("up -d");
    });

    // ---------------------------------------------------------------- producao (K1/K6 comprovados — PR #151)
    it("producao sem MP_HOMOLOGATED_AT com PRODUCAO-TESTE ⇒ confere e IMPRIME a prontidão ANTES, liga as três chaves (APP_ENV vazio), preserva o resto, ALERTA de compra-teste, reinicia", () => {
      const antes = envFile();
      const r = runTty(["producao"], "PRODUCAO-TESTE\n");
      expect(r.code, r.out).toBe(0);
      // revisão do #151 (M-2): a prontidão aparece (homologação do R-06 e resultado geral) e a confirmação é de TESTE
      expect(r.out).toContain("Homologação real do Mercado Pago");
      expect(r.out).toContain("Resultado: BLOCKED FOR PRODUCTION");
      expect(r.out).toContain("digite PRODUCAO-TESTE");
      expect(envFile()).not.toContain("APP_ENV='homologation'");
      const depois = envFile();
      expect(depois).toContain("CHECKOUT_PRO_ENABLED='true'");
      expect(depois).toContain("MP_EXPECTED_ENVIRONMENT='production'");
      expect(depois).toContain("APP_ENV=''");
      const resto = (t: string) => t.split("\n").filter((l) => !/^(CHECKOUT_PRO_ENABLED|MP_EXPECTED_ENVIRONMENT|APP_ENV)=/.test(l));
      expect(resto(depois)).toEqual(resto(antes));
      expect(statSync(path.join(app, ".env.production")).mode & 0o777).toBe(0o600);
      // a prontidão roda com a configuração NOVA simulada, antes do reinício
      const c = calls();
      expect(c).toMatch(/run --rm -T -e CHECKOUT_PRO_ENABLED=true -e MP_EXPECTED_ENVIRONMENT=production -e APP_ENV= .*migrate pnpm ops:readiness/);
      expect(c.indexOf("ops:readiness")).toBeLessThan(c.indexOf("up -d"));
      expect(c).toContain("up -d --no-build app worker backup");
      expect(alertaProd()).toBe(true);
      expect(registro()).toMatch(/producao/);
      for (const x of [TOKEN, SEGREDO, CHAVE_PUB]) { expect(registro()).not.toContain(x); expect(r.out).not.toContain(x); }
      expect(r.out).toContain("No arquivo: PRODUÇÃO");
      expect(r.out).toContain("Na loja rodando: igual ao arquivo");
    });

    it("producao: prontidão do Checkout Pro NÃO está READY (ex.: código sem K1/K6) ⇒ recusa, nada muda, nem pergunta a palavra", () => {
      for (const linha of ["✖ BLOCKED Checkout Pro (Mercado Pago) [R-06] — produção bloqueada até comprovar: K1, K6", "", "✔ READY   Outra coisa"]) {
        const antes = envFile();
        const r = runTty(["producao"], "PRODUCAO\n", { FAKE_READINESS: linha, FAKE_READINESS_SET: "1" });
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain("prontidão");
        expect(r.out).not.toContain("digite PRODUCAO");
        expect(envFile()).toBe(antes); expect(calls()).not.toContain("up -d"); expect(alertaProd()).toBe(false);
      }
    });

    for (const [caso, mudanca, msg] of [
      ["homologação ligada", { CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "homologation", APP_ENV: "homologation" }, "desligar"],
      ["token vazio", { MP_ACCESS_TOKEN: "" }, "MP_ACCESS_TOKEN"],
      ["segredo do webhook vazio", { MP_WEBHOOK_SECRET: "" }, "MP_WEBHOOK_SECRET"],
      ["conta esperada não numérica", { MP_EXPECTED_ACCOUNT_ID: "APP_USR-123" }, "MP_EXPECTED_ACCOUNT_ID"],
      ["cobrança direta ligada", { PAYMENT_DIRECT_CHARGE_ENABLED: "true" }, "PAYMENT_DIRECT_CHARGE_ENABLED"],
      ["APP_ENV estranho", { APP_ENV: "staging-demo" }, "APP_ENV"],
      ["ambiente esperado estranho", { MP_EXPECTED_ENVIRONMENT: "sandbox" }, "MP_EXPECTED_ENVIRONMENT"],
    ] as const) {
      it(`producao recusada (${caso}) ⇒ nada muda, nem pergunta a palavra`, () => {
        setEnv(mudanca);
        const antes = envFile();
        const r = runTty(["producao"], "PRODUCAO\n");
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain(msg);
        expect(r.out).not.toContain("digite PRODUCAO");
        expect(envFile()).toBe(antes); expect(calls()).not.toContain("up -d");
        expect(calls()).not.toContain("ops:readiness");
      });
    }

    it("producao SEM MP_HOMOLOGATED_AT e com a loja ABERTA ⇒ recusa (venda real sem homologação registrada só com a loja fechada)", () => {
      writeFileSync(path.join(dir, "nginx-site"), SITE_ABERTO);
      const antes = envFile();
      const r = runTty(["producao"], "PRODUCAO\n");
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("senha de porta");
      expect(envFile()).toBe(antes); expect(calls()).toBe("");
    });

    it("producao COM MP_HOMOLOGATED_AT e a loja aberta ⇒ liga, sem ALERTA de compra-teste", () => {
      setEnv({ MP_HOMOLOGATED_AT: "2026-10-26" });
      writeFileSync(path.join(dir, "rodando"), envFile());
      writeFileSync(path.join(dir, "nginx-site"), SITE_ABERTO);
      const r = runTty(["producao"], "PRODUCAO\n");
      expect(r.code, r.out).toBe(0);
      expect(envFile()).toContain("MP_EXPECTED_ENVIRONMENT='production'");
      expect(alertaProd()).toBe(false);
    });

    it("producao com MP_HOMOLOGATED_AT fora de AAAA-MM-DD ('27/10/2026') e a loja aberta ⇒ recusa, nada muda (conferência do #152, M-4)", () => {
      setEnv({ MP_HOMOLOGATED_AT: "27/10/2026" });
      writeFileSync(path.join(dir, "rodando"), envFile());
      writeFileSync(path.join(dir, "nginx-site"), SITE_ABERTO);
      const antes = envFile();
      const r = runTty(["producao"], "PRODUCAO\n");
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("fora do formato AAAA-MM-DD");
      expect(envFile()).toBe(antes); expect(calls()).toBe("");
    });

    it("producao com a palavra errada (sim, producao minúsculo, PRODUÇÃO, vazio) ⇒ nada muda", () => {
      const antes = envFile();
      // sem MP_HOMOLOGATED_AT a palavra é PRODUCAO-TESTE: "PRODUCAO" sozinho também não serve
      for (const w of ["sim\n", "producao\n", "PRODUÇÃO\n", "PRODUCAO\n", "producao-teste\n", "\n"]) {
        const r = runTty(["producao"], w);
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain("nada mudou");
      }
      expect(envFile()).toBe(antes); expect(calls()).not.toContain("up -d"); expect(registro()).toBe(""); expect(alertaProd()).toBe(false);
    });

    it("producao com atualização incompleta (ALERTA) ⇒ recusa antes de mexer", () => {
      writeFileSync(path.join(base, "alertas/ALERTA-deploy-incompleto"), "x");
      const antes = envFile();
      const r = runTty(["producao"], "PRODUCAO\n");
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("NÃO terminou");
      expect(envFile()).toBe(antes); expect(calls()).not.toContain("up -d");
    });

    it("já em produção (arquivo E loja rodando) ⇒ nada muda", () => {
      setEnv({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", APP_ENV: "" });
      writeFileSync(path.join(dir, "rodando"), envFile());
      const antes = envFile();
      const r = runTty(["producao"], "PRODUCAO\n");
      expect(r.code, r.out).toBe(0);
      expect(r.out).toContain("já está em produção");
      expect(envFile()).toBe(antes); expect(calls()).not.toContain("up -d");
    });

    it("desligar depois da produção ⇒ flag 'false', APP_ENV vazio, ambiente/token/conta FICAM, ALERTA de compra-teste some; homologacao depois RECUSA", () => {
      expect(runTty(["producao"], "PRODUCAO-TESTE\n").code).toBe(0);
      expect(alertaProd()).toBe(true);
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(0);
      const t = envFile();
      expect(t).toContain("CHECKOUT_PRO_ENABLED='false'");
      expect(t).toContain("MP_EXPECTED_ENVIRONMENT='production'");
      expect(t).toContain(`MP_ACCESS_TOKEN='${TOKEN}'`);
      expect(alertaProd()).toBe(false);
      expect(r.out).toContain("No arquivo: DESLIGADO");
      const h = runTty(["homologacao"], "HOMOLOGAR\n");
      expect(h.code, h.out).toBe(1);
      expect(h.out).toContain("produção");
    });

    it("desligar com só o ALERTA de compra-teste sobrando (arquivo e loja desligados) ⇒ regrava, reinicia e apaga o ALERTA", () => {
      writeFileSync(path.join(base, "alertas/ALERTA-pagamento-producao-teste"), "x");
      const r = runTty(["desligar"], "DESLIGAR\n");
      expect(r.code, r.out).toBe(0);
      expect(calls()).toContain("up -d");
      expect(alertaProd()).toBe(false);
    });

    // ---------------------------------------------------------------- revisão do #152
    it("producao: token de TESTE (TEST-…) ⇒ recusa antes da prontidão (M-1)", () => {
      setEnv({ MP_ACCESS_TOKEN: "TEST-0000-token-de-teste" });
      const antes = envFile();
      const r = runTty(["producao"], "PRODUCAO-TESTE\n");
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("APP_USR-");
      expect(r.out).not.toContain("TEST-0000");
      expect(envFile()).toBe(antes); expect(calls()).not.toContain("ops:readiness");
    });

    it("producao: linha READY do Checkout Pro DESLIGADO (o -e não valeu) ou de outra conta ⇒ recusa (M-1)", () => {
      for (const linha of ["✔ READY   Checkout Pro (Mercado Pago) [R-06] — desligado (padrão) — contratos pendentes: K2",
        "✔ READY   Checkout Pro (Mercado Pago) [R-06] — ligado em production (conta 999) — contratos pendentes: K2"]) {
        const antes = envFile();
        const r = runTty(["producao"], "PRODUCAO-TESTE\n", { FAKE_READINESS: linha, FAKE_READINESS_SET: "1" });
        expect(r.code, r.out).toBe(1);
        expect(r.out).toContain("prontidão");
        expect(envFile()).toBe(antes); expect(calls()).not.toContain("up -d");
      }
    });

    it("producao: arquivo diz PRODUÇÃO mas a loja RODANDO não ⇒ não sai com 'já está em produção' (código 1, manda desligar) (M-2)", () => {
      setEnv({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", APP_ENV: "" });   // "rodando" segue desligado
      const r = runTty(["producao"], "PRODUCAO-TESTE\n");
      expect(r.code, r.out).toBe(1);
      expect(r.out).not.toContain("já está em produção — nada mudou");
      expect(r.out).toContain("desligar");
      expect(calls()).not.toContain("up -d");
    });

    it("producao: arquivo em produção COM a cobrança direta ligada ⇒ recusa (MISTURADO), nunca 'já está em produção' (M-2)", () => {
      setEnv({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", APP_ENV: "", PAYMENT_DIRECT_CHARGE_ENABLED: "true" });
      writeFileSync(path.join(dir, "rodando"), envFile());
      const r = runTty(["producao"], "PRODUCAO-TESTE\n");
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("PAYMENT_DIRECT_CHARGE_ENABLED");
    });

    it("producao com ALERTA de homologação sobrando ⇒ recusa e manda desligar até ele sumir (B-3)", () => {
      writeFileSync(path.join(base, "alertas/ALERTA-pagamento-homologacao"), "x");
      const r = runTty(["producao"], "PRODUCAO-TESTE\n");
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("ALERTA-pagamento-homologacao");
      expect(calls()).not.toContain("ops:readiness");
    });

    it("producao: o reinício falha ⇒ código 1, arquivo trocado, ALERTA fica; o desligar recupera (B-5)", () => {
      const r = runTty(["producao"], "PRODUCAO-TESTE\n", { FAKE_UP_RC: "1" });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("FOI trocado");
      expect(envFile()).toContain("MP_EXPECTED_ENVIRONMENT='production'");
      expect(alertaProd()).toBe(true);
      const d = runTty(["desligar"], "DESLIGAR\n");
      expect(d.code, d.out).toBe(0);
      expect(envFile()).toContain("CHECKOUT_PRO_ENABLED='false'");
      expect(alertaProd()).toBe(false);
    });

    it("estado em PRODUÇÃO sem MP_HOMOLOGATED_AT ⇒ avisa que a loja NÃO pode ser aberta (B-6)", () => {
      setEnv({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", APP_ENV: "" });
      writeFileSync(path.join(dir, "rodando"), envFile());
      const r = run(["estado"]);
      expect(r.code, r.out).toBe(0);
      expect(r.out).toContain("No arquivo: PRODUÇÃO");
      expect(r.out).toContain("a loja NÃO pode ser aberta");
    });
  });
});

describe("revisão do #152 (A-1) — abrir a loja (site sem senha de porta) só com o pagamento DESLIGADO ou em PRODUÇÃO registrada, sem ALERTA-pagamento-*", () => {
  const site = (aberto: boolean) => { const p = path.join(dir, "site-novo"); writeFileSync(p, aberto ? SITE_ABERTO : SITE_FECHADO); return p; };
  it("site FECHADO ⇒ sempre pode (nada a conferir), mesmo com ALERTA", () => {
    writeFileSync(path.join(base, "alertas/ALERTA-pagamento-producao-teste"), "x");
    expect(run(["abertura", site(false)]).code).toBe(0);
  });
  it("site ABERTO com o pagamento desligado e sem ALERTA ⇒ pode", () => {
    const r = run(["abertura", site(true)]);
    expect(r.code, r.out).toBe(0);
  });
  for (const [caso, preparar, msg] of [
    ["ALERTA de compra-teste em produção", () => writeFileSync(path.join(base, "alertas/ALERTA-pagamento-producao-teste"), "x"), "ALERTA-pagamento-producao-teste"],
    ["ALERTA de homologação", () => writeFileSync(path.join(base, "alertas/ALERTA-pagamento-homologacao"), "x"), "ALERTA-pagamento-homologacao"],
    ["produção ligada SEM MP_HOMOLOGATED_AT", () => setEnv({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", APP_ENV: "" }), "MP_HOMOLOGATED_AT"],
    ["homologação ligada", () => setEnv(LIGADO), "HOMOLOGAÇÃO"],
    ["arquivo ilegível", () => rmSync(path.join(app, ".env.production")), ".env.production"],
  ] as const) {
    it(`site ABERTO e ${caso} ⇒ RECUSA (código 1)`, () => {
      preparar();
      const r = run(["abertura", site(true)]);
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain(msg);
    });
  }
  // conferência do #152, M-4: a data é gravada À MÃO; qualquer valor não vazio valia como "homologação registrada"
  for (const ruim of ["27/10/2026", "sim", "2026-10-27 ", "x2026-10-27"]) {
    it(`site ABERTO com produção ligada e MP_HOMOLOGATED_AT='${ruim}' (fora de AAAA-MM-DD) ⇒ RECUSA, nunca vale como registrada`, () => {
      setEnv({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", APP_ENV: "", MP_HOMOLOGATED_AT: ruim });
      const r = run(["abertura", site(true)]);
      expect(r.code, r.out).toBe(1);
      expect(r.out).toContain("fora do formato AAAA-MM-DD");
    });
  }
  it("site ABERTO com produção ligada e MP_HOMOLOGATED_AT preenchido, sem ALERTA ⇒ pode", () => {
    setEnv({ CHECKOUT_PRO_ENABLED: "true", MP_EXPECTED_ENVIRONMENT: "production", APP_ENV: "", MP_HOMOLOGATED_AT: "2026-10-27" });
    expect(run(["abertura", site(true)]).code).toBe(0);
  });
  it("abertura sem o arquivo do site, ou com argumento a mais ⇒ código 2", () => {
    expect(run(["abertura"]).code).toBe(2);
    expect(run(["abertura", site(true), "x"]).code).toBe(2);
  });
  it("05-proxy.sh chama a conferência de abertura com o site GERADO antes do nginx -t, e volta os arquivos se ela recusar", () => {
    const proxy = readFileSync(PROXY, "utf8");
    const i = proxy.indexOf('pagamento.sh" abertura /etc/nginx/sites-available/infinity');
    expect(i, "conferência de abertura ausente no 05-proxy.sh").toBeGreaterThan(-1);
    expect(i).toBeLessThan(proxy.indexOf("if ! nginx -t; then"));
    expect(proxy.slice(i, i + 600)).toMatch(/cp -p "\$ANT/);
  });
});
