/**
 * VÍDEOS NA PÁGINA DO PRODUTO — limites. Desenho: docs/03-funcionalidades/VIDEO_NO_PRODUTO.md. O arquivo é validado pelas MESMAS regras dos
 * vídeos da tela Projetos (`portfolioLimits`: MP4/H.264 limpo, até 20 MB e 60 s; capa até 2 MB): uma fonte de verdade só. Os CHECKs da migration
 * `20261222120000_product_videos` repetem os tetos de tamanho e duração (2ª barreira); mudar um aqui muda lá também, com migration nova.
 */
import { portfolioLimits as P } from "./portfolio";

const MB = 1024 * 1024;

/** Objeto mutável só para os testes trocarem o teto total; o código nunca altera. */
export const productVideoLimits = {
  videoMaxBytes: P.videoMaxBytes,
  videoMaxMs: P.videoMaxMs,
  posterMaxBytes: P.posterMaxBytes,
  /** quantos vídeos por produto (a galeria fica leve e o celular de quem vê não baixa uma fila deles) */
  maxPerProduct: 3,
  /** soma de TODOS os vídeos e capas de todos os produtos — disco do servidor e backup (R-04) */
  totalMaxBytes: 1024 * MB,
  /** descrição do vídeo (leitor de tela): curta */
  altMax: 160,
  /** corpo do envio: 1 vídeo + capa + folga do multipart; abaixo dos 30 MB do nginx (scripts/deploy/05-proxy.sh) */
  requestMaxBytes: P.requestMaxBytes,
  /** envios por pessoa do painel (instância única — ver lib/rate-limit) */
  uploadRate: { max: 30, windowMs: 10 * 60_000 },
};
