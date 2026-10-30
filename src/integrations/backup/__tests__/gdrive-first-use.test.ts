/**
 * R-04 §13 — primeiro uso real do Google Drive (Arquiteto 14), escrito ANTES da correção:
 *  - G-1: com `drive.file` o app só enxerga o que ELE criou — a pasta do backup tem de ser criada pelo comando de autorização
 *    (pasta criada à mão no site do Drive = 404 em todo envio);
 *  - G-2: o segredo do cliente OAuth não pode depender de `$env:` no PowerShell (vai para o histórico): sem a variável, perguntar.
 */
import { describe, expect, it } from "vitest";
import * as A from "../gdrive/gdrive-auth";
import { DRIVE_FILE_SCOPE } from "../gdrive/gdrive-backup-destination";

const FILE = DRIVE_FILE_SCOPE;
const base = { clientId: "c", clientSecret: "s", code: "codigo", codeVerifier: "verificador", redirectUri: "http://127.0.0.1:53682" };

describe("G-1 — a troca do código devolve também o token de acesso (para criar a pasta)", () => {
  it("devolve refresh + access; escopo diferente de drive.file continua recusado", async () => {
    const http = (scope: string, extra: object = {}) => (async () => new Response(JSON.stringify({ refresh_token: "novo-refresh", access_token: "acesso", scope, ...extra }), { status: 200 })) as unknown as typeof fetch;
    expect(await A.exchangeCodeForTokens({ ...base, http: http(FILE) })).toEqual({ refreshToken: "novo-refresh", accessToken: "acesso" });
    await expect(A.exchangeCodeForTokens({ ...base, http: http("https://www.googleapis.com/auth/drive") })).rejects.toThrow(/escopo/i);
    await expect(A.exchangeCodeForTokens({ ...base, http: http(FILE, { access_token: undefined }) })).rejects.toThrow(/acesso/i);
  });
});

describe("G-1 — createBackupFolder: a pasta é criada PELO APP (senão o drive.file não a enxerga)", () => {
  it("cria uma pasta (mimeType de pasta), com o token de acesso, e devolve o id", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const http = (async (url: string, init: RequestInit = {}) => { calls.push({ url, init }); return new Response(JSON.stringify({ id: "Pasta_Criada-123", mimeType: "application/vnd.google-apps.folder" }), { status: 200 }); }) as unknown as typeof fetch;
    expect(await A.createBackupFolder({ accessToken: "acesso", http })).toBe("Pasta_Criada-123");
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.url.startsWith("https://www.googleapis.com/drive/v3/files")).toBe(true);
    expect(c.init.method).toBe("POST");
    expect((c.init.headers as Record<string, string>).Authorization).toBe("Bearer acesso");
    const body = JSON.parse(String(c.init.body)) as { name: string; mimeType: string };
    expect(body.mimeType).toBe("application/vnd.google-apps.folder");
    expect(body.name).toMatch(/Infinity/);
  });
  it("resposta sem id válido ou erro do Google → falha clara, sem vazar o token", async () => {
    const bad = (status: number, j: object) => (async () => new Response(JSON.stringify(j), { status })) as unknown as typeof fetch;
    for (const http of [bad(200, { id: "../x" }), bad(200, {}), bad(403, { error: { message: "Google Drive API has not been used in project" } })]) {
      const err = await A.createBackupFolder({ accessToken: "TOKEN-NAO-PODE-VAZAR", http }).catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect(String(err)).not.toMatch(/NAO-PODE-VAZAR/);
    }
    const off = await A.createBackupFolder({ accessToken: "t", http: bad(403, { error: { message: "Google Drive API has not been used in project 1 before or it is disabled" } }) }).catch((e: Error) => e);
    expect(String(off)).toMatch(/API do Google Drive/);
  });
});

describe("G-2 — credenciais do cliente OAuth sem passar pelo histórico do PowerShell", () => {
  const never = async () => { throw new Error("não devia perguntar"); };
  it("com as variáveis: usa as variáveis e não pergunta", async () => {
    expect(await A.oauthClientFrom({ BACKUP_GDRIVE_CLIENT_ID: " id ", BACKUP_GDRIVE_CLIENT_SECRET: " seg " }, { interactive: true, ask: never, askSecret: never })).toEqual({ clientId: "id", clientSecret: "seg" });
  });
  it("sem as variáveis e com terminal: pergunta o ID (visível) e o segredo (sem eco)", async () => {
    const asked: string[] = [];
    const r = await A.oauthClientFrom({}, { interactive: true, ask: async (q) => { asked.push(`ask:${q}`); return " meu-id.apps.googleusercontent.com "; }, askSecret: async (q) => { asked.push(`secret:${q}`); return " GOCSPX-seg "; } });
    expect(r).toEqual({ clientId: "meu-id.apps.googleusercontent.com", clientSecret: "GOCSPX-seg" });
    expect(asked[0]).toMatch(/^ask:.*ID do cliente/i);
    expect(asked[1]).toMatch(/^secret:.*segredo|^secret:.*chave secreta/i);
  });
  it("sem as variáveis e sem terminal (ou resposta vazia): recusa com o que falta", async () => {
    expect(await A.oauthClientFrom({}, { interactive: false, ask: never, askSecret: never })).toEqual({ error: expect.stringMatching(/BACKUP_GDRIVE_CLIENT_ID/) });
    expect(await A.oauthClientFrom({}, { interactive: true, ask: async () => "id", askSecret: async () => "  " })).toEqual({ error: expect.stringMatching(/vazi/i) });
  });
});
