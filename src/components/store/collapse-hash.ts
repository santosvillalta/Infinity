/**
 * Id de destino de um endereço com `#` (r264 B-1). O endereço vem de fora (link, e-mail, digitação): `#%` ou `#100%` fazem
 * `decodeURIComponent` estourar com "URIError". Endereço malformado = nenhum destino (a página abre normal, sem abrir nada).
 */
export function hashTargetId(hash: string): string | null {
  try {
    const id = decodeURIComponent(hash.replace(/^#/, ""));
    return id || null;
  } catch {
    return null;
  }
}
