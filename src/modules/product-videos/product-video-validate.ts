/**
 * VÍDEO DE PRODUTO — validação PURA, antes de qualquer gravação. É a MESMA da tela Projetos (`validatePortfolioFile`: tipo pelo CONTEÚDO,
 * MP4/H.264 limpo — sem som, sem metadados —, até 20 MB e 60 s, capa obrigatória tratada como foto): uma regra só, sem cópia.
 * Aqui só se recusa o que não é vídeo: foto de produto tem a própria rota (5 MB, `sanitizeImage`) e a própria tabela.
 */
import { InvalidPortfolioFileError, validatePortfolioFile } from "@/modules/portfolio/media-validate";

export type ProductVideoUpload = Extract<ReturnType<typeof validatePortfolioFile>, { kind: "video" }>;

export function validateProductVideo(f: { bytes: Buffer; name?: string | null; declaredType?: string | null; poster?: Buffer | null }): ProductVideoUpload {
  const u = validatePortfolioFile(f);
  if (u.kind !== "video") throw new InvalidPortfolioFileError("Aqui só entra vídeo MP4. Para foto do produto, use a área de fotos, logo acima.");
  return u;
}
