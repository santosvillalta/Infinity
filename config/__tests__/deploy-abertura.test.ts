/**
 * Abertura ao público (fase 3, IMPLANTACAO_SERVIDOR.md §10): `scripts/deploy/nginx-fase.sh` ajusta o site GERADO pelo
 * `05-proxy.sh` (Authenticated Origin Pulls com CA própria da zona; `--aberto` tira a FASE 0) e `aop-certificado.sh` cria a
 * CA e o certificado de cliente que o dono sobe no Cloudflare. O site vem do PRÓPRIO 05-proxy.sh (gerar.sh da prova do nginx).
 * Precisa de bash e openssl (CI Linux e contêiner); sem eles (Git Bash do Windows sem openssl) os casos são pulados.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const D = (s: string) => path.join(ROOT, "scripts/deploy", s);
const GERAR = path.join(ROOT, "docs/evidence/mercadopago-homologacao/gerar.sh");
const TEM = process.platform !== "win32" && spawnSync("bash", ["-c", "command -v openssl"]).status === 0;

let dir: string, site: string, ca: string;
const sh = (args: string[], env: Record<string, string> = {}) => {
  const r = spawnSync("bash", args, { encoding: "utf8", timeout: 60_000, env: { ...process.env, ...env } });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const fase = (...a: string[]) => sh([D("nginx-fase.sh"), site, ...a]);
const locationRaiz = (t: string) => t.slice(t.indexOf("\n  location / {"), t.indexOf("\n  }", t.indexOf("\n  location / {")));

beforeEach(() => {
  if (!TEM) return;
  dir = mkdtempSync(path.join(tmpdir(), "deploy-abertura-"));
  expect(sh([GERAR, D("05-proxy.sh"), path.join(dir, "nginx")]).code).toBe(0);
  site = path.join(dir, "nginx/conf.d/site.conf");
  ca = path.join(dir, "ca.pem");
  spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=t", "-keyout", path.join(dir, "ca.key"), "-out", ca]);
});
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!TEM)("nginx-fase.sh — fase do site gerado pelo 05-proxy.sh", () => {
  it("o site gerado nasce FECHADO (fase 0): senha de porta no location /, X-Robots-Tag e robots.txt fixo, sem AOP", () => {
    const t = readFileSync(site, "utf8");
    expect(locationRaiz(t)).toContain("auth_basic \"Infinity - acesso restrito\"");
    expect(t).toContain("X-Robots-Tag");
    expect(t).not.toContain("ssl_verify_client");
  });
  it("--aop: liga o Authenticated Origin Pulls (uma vez, com a CA dada) e o site continua FECHADO", () => {
    const r = fase("--aop", ca);
    expect(r.code, r.out).toBe(0);
    const t = readFileSync(site, "utf8");
    expect(t.match(/ssl_verify_client on;/g)).toHaveLength(1);
    expect(t).toContain(`ssl_client_certificate ${ca};`);
    expect(locationRaiz(t)).toContain("auth_basic \"Infinity - acesso restrito\"");
    expect(t).toContain("X-Robots-Tag");
  });
  it("--aberto --aop: tira a senha do location /, o X-Robots-Tag e o robots.txt fixo; mantém AOP, webhook só POST e o resto", () => {
    const r = fase("--aop", ca, "--aberto");
    expect(r.code, r.out).toBe(0);
    const t = readFileSync(site, "utf8");
    expect(locationRaiz(t)).not.toContain("auth_basic");
    expect(t).not.toContain("X-Robots-Tag");
    expect(t).not.toContain("location = /robots.txt");
    expect(t).toContain("ssl_verify_client on;");
    expect(t).toContain("limit_except POST { deny all; }");                 // webhook do MP intacto
    expect(t).toContain("ssl_reject_handshake on;");                        // host desconhecido continua fechado
  });
  for (const [caso, args] of [
    ["--aberto sem AOP", ["--aberto"]],
    ["CA inexistente", ["--aop", "/nao/existe.pem", "--aberto"]],
    ["CA que não é certificado", ["--aop", "__SITE__"]],
    ["opção desconhecida", ["--abrir"]],
    ["certificado que NÃO é CA (ex.: o origin.pem copiado por engano)", ["--aop", "__FOLHA__"]],
  ] as const) {
    it(`recusa (${caso}) ⇒ código ≠ 0 e o site fica INTACTO`, () => {
      const antes = readFileSync(site, "utf8");
      const folha = path.join(dir, "folha.pem");
      if (args.includes("__FOLHA__" as never)) spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=folha", "-addext", "basicConstraints=critical,CA:FALSE",
        "-keyout", path.join(dir, "folha.key"), "-out", folha]);
      const r = fase(...args.map((a) => (a === "__SITE__" ? site : a === "__FOLHA__" ? folha : a)));
      expect(r.code, r.out).not.toBe(0);
      expect(readFileSync(site, "utf8")).toBe(antes);
    });
  }
  it("AOP aplicado duas vezes no mesmo arquivo ⇒ recusa a segunda (o 05-proxy.sh sempre parte do site recém-gerado)", () => {
    expect(fase("--aop", ca).code).toBe(0);
    const antes = readFileSync(site, "utf8");
    expect(fase("--aop", ca).code).toBe(1);
    expect(readFileSync(site, "utf8")).toBe(antes);
  });
  it("o site ABERTO passa na conferência de abertura do pagamento só com o pagamento DESLIGADO (pagamento.sh abertura)", () => {
    expect(fase("--aop", ca, "--aberto").code).toBe(0);
    const base = path.join(dir, "opt"); mkdirSync(path.join(base, "app"), { recursive: true }); mkdirSync(path.join(base, "alertas"));
    const env = (v: string) => writeFileSync(path.join(base, "app/.env.production"),
      `CHECKOUT_PRO_ENABLED='${v}'\nMP_EXPECTED_ENVIRONMENT='production'\nAPP_ENV=''\nPAYMENT_DIRECT_CHARGE_ENABLED='false'\nMP_HOMOLOGATED_AT=''\n`);
    env("false");
    expect(sh([D("pagamento.sh"), "abertura", site], { INFINITY_HOME: base, APP_DIR: path.join(base, "app") }).code).toBe(0);
    env("true");                                                            // produção SEM a data ⇒ recusa
    expect(sh([D("pagamento.sh"), "abertura", site], { INFINITY_HOME: base, APP_DIR: path.join(base, "app") }).code).toBe(1);
  });
});

describe.skipIf(!TEM)("aop-certificado.sh — CA própria da zona + certificado de cliente para o Cloudflare", () => {
  it("grava SÓ a CA (644); certificado e CHAVE do cliente só na tela; o certificado confere com a CA", () => {
    const bin = path.join(dir, "bin"); mkdirSync(bin);
    writeFileSync(path.join(bin, "id"), "#!/usr/bin/env bash\n[ \"$1\" = \"-u\" ] && { echo 0; exit 0; }\nexec /usr/bin/id \"$@\"\n"); chmodSync(path.join(bin, "id"), 0o755);
    const out = path.join(dir, "ssl");
    const r = sh([D("aop-certificado.sh")], { PATH: `${bin}${path.delimiter}${process.env.PATH}`, AOP_DIR: out, AOP_SEM_TERMINAL: "1" });
    expect(r.code, r.out).toBe(0);
    expect(readdirSync(out)).toEqual(["aop-ca.pem"]);
    expect(statSync(path.join(out, "aop-ca.pem")).mode & 0o777).toBe(0o644);
    const cert = r.out.slice(r.out.indexOf("===== CERTIFICADO"), r.out.indexOf("===== CHAVE"));
    // montado por partes: o arquivo não pode conter o padrão literal de chave privada (scripts/ops/export.sh aborta)
    expect(r.out).toContain(["-----BEGIN", "PRIVATE KEY-----"].join(" "));
    const pem = cert.slice(cert.indexOf("-----BEGIN CERTIFICATE-----"));
    writeFileSync(path.join(dir, "cli.pem"), pem);
    expect(spawnSync("openssl", ["verify", "-CAfile", path.join(out, "aop-ca.pem"), path.join(dir, "cli.pem")]).status).toBe(0);
    expect(existsSync(path.join(out, "cliente.key"))).toBe(false);
  });
  it("sem root ⇒ recusa; com root mas sem terminal ⇒ recusa (a chave só aparece na tela do dono) — revisão do #155 (M-3)", () => {
    const bin = path.join(dir, "bin2"); mkdirSync(bin);
    const id = (u: number) => { writeFileSync(path.join(bin, "id"), `#!/usr/bin/env bash\n[ "$1" = "-u" ] && { echo ${u}; exit 0; }\nexec /usr/bin/id "$@"\n`); chmodSync(path.join(bin, "id"), 0o755); };
    const P = { PATH: `${bin}${path.delimiter}${process.env.PATH}`, AOP_DIR: path.join(dir, "x") };
    id(1000);
    const a = sh([D("aop-certificado.sh")], P);
    expect(a.code).toBe(1); expect(a.out).toContain("sudo");
    id(0);
    const b = sh([D("aop-certificado.sh")], P);
    expect(b.code).toBe(1); expect(b.out).toContain("terminal");
    expect(existsSync(path.join(dir, "x"))).toBe(false);
  });
});

describe("05-proxy.sh — chama a fase do site e a conferência do pagamento ANTES do nginx -t", () => {
  const proxy = readFileSync(D("05-proxy.sh"), "utf8");
  it("--aberto exige a CA do AOP antes de mexer em qualquer arquivo; a fase vem antes da conferência do pagamento e do nginx -t", () => {
    const exige = proxy.indexOf('[ -z "$ABRIR" ] || [ -r "$AOP_CA" ]');
    const faseI = proxy.indexOf('bash "$DIR/nginx-fase.sh" /etc/nginx/sites-available/infinity "${FASE[@]}"');
    const pag = proxy.indexOf('pagamento.sh" abertura /etc/nginx/sites-available/infinity');
    expect(exige).toBeGreaterThan(-1); expect(faseI).toBeGreaterThan(-1);
    expect(exige).toBeLessThan(proxy.indexOf("cat > /etc/nginx/conf.d/00-infinity-base.conf"));
    expect(faseI).toBeLessThan(pag);
    expect(pag).toBeLessThan(proxy.indexOf("if ! nginx -t; then"));
  });
  it("revisão do #155: argumento a mais recusa; sem rede usa a lista do Cloudflare já aplicada; confere pelo Cloudflare DEPOIS do reload e volta atrás", () => {
    expect(proxy).toContain('[ "$#" -le 2 ] || { echo "uso: $0 <dominio> [--aberto]"; exit 1; }');
    expect(proxy).toMatch(/bash "\$DIR\/cloudflare-ips\.sh" \\\n\s+\|\| \{ \[ -s \/etc\/nginx\/snippets\/cloudflare-real-ip\.conf \]/);
    const reload = proxy.indexOf("systemctl reload nginx\n");
    const conf = proxy.indexOf('curl -fsS --max-time 10 -o /dev/null "https://$DOMINIO/api/health"');
    expect(conf).toBeGreaterThan(reload);
    expect(proxy.slice(conf, conf + 1600)).toMatch(/cp -p "\$ANT/);
  });
  it("revisão do #155 (N-1): numa rodada que FECHA, a volta pós-reload NUNCA restaura um site anterior ABERTO (fechar não reabre)", () => {
    const conf = proxy.indexOf('curl -fsS --max-time 10 -o /dev/null "https://$DOMINIO/api/health"');
    const guarda = proxy.indexOf('if [ -z "$ABRIR" ] && ! awk', conf);
    const volta = proxy.indexOf('cp -p "$ANT/$(basename "$f")" "$f"', conf);
    expect(guarda).toBeGreaterThan(conf);
    expect(guarda).toBeLessThan(volta);                                     // a guarda vem ANTES de copiar o anterior
    expect(proxy.slice(guarda, volta)).toMatch(/auth_basic\[\[:space:\]\]\+"[\s\S]*"\$ANT\/infinity"[\s\S]*exit 1/);
    // a mesma regra do awk, aplicada a um site aberto e a um fechado do PRÓPRIO 05-proxy.sh
    if (!TEM) return;
    const regra = proxy.slice(proxy.indexOf("awk '", guarda) + 5, proxy.indexOf("' \"$ANT/infinity\"", guarda));
    const fechado = sh(["-c", `awk '${regra}' "$1"`, "x", site]).code;
    expect(fechado).toBe(0);
    expect(fase("--aop", ca, "--aberto").code).toBe(0);
    expect(sh(["-c", `awk '${regra}' "$1"`, "x", site]).code).toBe(1);   // aberto ⇒ a guarda NÃO restaura
  });
  it("os dois scripts novos são instalados e conferidos pelo instalar-comandos.sh", () => {
    expect(readFileSync(D("instalar-comandos.sh"), "utf8")).toMatch(/nginx-fase\.sh aop-certificado\.sh\)/);
  });
});
