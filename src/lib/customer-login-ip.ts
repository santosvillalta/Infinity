/**
 * LGPD D-12 (Marco Civil art. 15; docs/05-seguranca/R-08_L4_GUARDA_E_REGISTRO.md §5): guardar IP + hora do login de cliente por 6 meses.
 * DESLIGADO por padrão — a política publicada promete avisar ANTES de começar. Lido a cada login (on/true/1 ligam; qualquer outro valor
 * desliga, como `CUSTOMER_GOOGLE_SIGNIN`). Módulo próprio: a prontidão e o login leem daqui (sem ciclo de import).
 */
export const customerLoginIpLogOn = (v = process.env.CUSTOMER_LOGIN_IP_LOG) => ["on", "true", "1"].includes(String(v ?? "").trim().toLowerCase());
