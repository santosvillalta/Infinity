/**
 * R-232 — desenho da imagem de prévia do link (1200×630, JPEG). O WhatsApp do celular corta o QUADRADO DO MEIO (630×630) e reduz a cerca
 * de 110 px: tudo que importa fica ali. Desenho "B" (dono, 30/12): 1) com fotos, só as fotos, sem nome, quantidade ou preço (até 4; com
 * mais, três e "+N"); a marca de um lado e a frase do outro são enfeite para quem vê a imagem inteira. Reservas (dono, 29/12): 2) sem
 * nenhuma foto, cartão da marca com nomes e quantidades; 3) imagem pronta e fixa da loja. Nunca preço, total, cliente ou nome interno.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { storeBrandFiles, storeDefaults } from "@config/store";
import { uploadRoot } from "@/integrations/storage/local/local-storage";
import { localProductPhotoRel } from "@/modules/photo-variants/photo-url";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
export const CARD_TYPE = "image/jpeg";
/** Desenho atual: imagem guardada com outra marca na versão é refeita (e o endereço muda, senão o WhatsApp continua com a antiga). */
export const CARD_LAYOUT = "v2-";
const FEATURED = 3;                                  // linhas do cartão de nomes
const SQUARE_LEFT = (CARD_WIDTH - CARD_HEIGHT) / 2;  // o quadrado do meio
const EDGE = 8, GAP = 14, HALF = 300, FULL = 2 * HALF + GAP;
const brandFile = (file: string) => path.join(process.cwd(), "public", file);

export type CardKind = "fotos" | "nomes" | "loja";
/** `amount` = o total físico já por extenso ("4 unidades", "1 unidade", "5 metros"), como a loja escreve. */
export type CardItem = { name: string; amount: string; imageUrl: string | null };

// O que a fonte embutida do gerador de imagens tem (latim básico e Latin-1, mais alguns sinais). Fora disto ele iria BUSCAR a fonte na
// internet, sem prazo: o sinal é trocado por um equivalente ou omitido.
const IN_FONT = /^[\x20-\x7e\xa0-\xff\u0131\u0152\u0153\u02bb\u02bc\u02c6\u02da\u02dc\u2013\u2014\u2018-\u201a\u201c-\u201e\u2022\u2026\u2032\u2033\u2039\u203a\u2044\u20ac\u2122\u2212]$/;
const SWAP: Record<string, string> = { "Ω": "ohm", "→": "->", "←": "<-", "↔": "<->", "≤": "<=", "≥": ">=" };

export function printable(text: string): string {
  const out = Array.from(text.normalize("NFC"), (c) => {
    if (/\s/.test(c)) return " ";
    if (IN_FONT.test(c)) return c;
    const plain = c.normalize("NFKD")[0]!;                    // Ω (ohm) → Ω; ő → o
    return SWAP[c] ?? SWAP[plain] ?? (IN_FONT.test(plain) ? plain : "");
  }).join("").replace(/ +/g, " ").trim();
  return out || "Produto";
}

export const moreText = (n: number) => (n === 1 ? "e mais 1 produto" : `e mais ${n} produtos`);
const shortName = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** Foto do armazenamento local, com a borda branca aparada (o gerador não lê WebP nem endereço relativo). Falhou nas duas tentativas: null. */
async function loadPhoto(url: string | null): Promise<Buffer | null> {
  const rel = localProductPhotoRel(url);
  if (!rel) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const flat = await sharp(await readFile(path.join(uploadRoot(), rel)), { limitInputPixels: 50_000_000 })
        .rotate().resize(1000, 1000, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).png().toBuffer();
      // foto toda branca não tem o que aparar: fica como está
      return await sharp(flat).trim({ background: "#ffffff", threshold: 12 }).png().toBuffer().catch(() => flat);
    } catch { /* tenta de novo */ }
  }
  return null;
}
/** A foto inteira (sem cortar) no espaço do quadro, como `data:`. */
async function fitted(photo: Buffer, width: number, height: number) {
  const out = await sharp(photo).resize(width, height, { fit: "contain", background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
  return `data:image/jpeg;base64,${out.toString("base64")}`;
}

/** Quantas fotos entram e quantos produtos ficam no "+N" (contando os sem foto boa). */
export function tilePlan(total: number, withPhoto: number): { photos: number; more: number } {
  const photos = total <= 4 && withPhoto === total ? total : Math.min(3, withPhoto);
  return { photos, more: total - photos };
}
/** Os quadros dentro do quadrado do meio: 1 inteiro; 2 lado a lado; 3 = um largo em cima e dois embaixo; 4 em grade. Sem buraco. */
export function tileBoxes(n: number) {
  const x = SQUARE_LEFT + EDGE, y = EDGE;
  const box = (col: number, row: number, width: number, height: number) => ({ left: x + col * (HALF + GAP), top: y + row * (HALF + GAP), width, height });
  if (n <= 1) return [box(0, 0, FULL, FULL)];
  if (n === 2) return [box(0, 0, HALF, FULL), box(1, 0, HALF, FULL)];
  if (n === 3) return [box(0, 0, FULL, HALF), box(0, 1, HALF, HALF), box(1, 1, HALF, HALF)];
  return [box(0, 0, HALF, HALF), box(1, 0, HALF, HALF), box(0, 1, HALF, HALF), box(1, 1, HALF, HALF)];
}

const symbols = new Map<number, Promise<string | null>>();
/** o ∞ da marca (arquivo do site, próprio para fundo escuro) */
function symbolData(height = 72) {
  let found = symbols.get(height);
  if (!found) symbols.set(height, found = readFile(brandFile(storeBrandFiles.symbolOnDark))
    .then((svg) => sharp(svg, { density: 300 }).resize({ height }).png().toBuffer())
    .then((png) => `data:image/png;base64,${png.toString("base64")}`)
    .catch(() => null));
  return found;
}

async function toJpeg(node: React.ReactElement) {
  const png = Buffer.from(await new ImageResponse(node, { width: CARD_WIDTH, height: CARD_HEIGHT }).arrayBuffer());
  return sharp(png).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
}

const frame = { width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", backgroundColor: "#0e0e14", color: "#ffffff" } as const;
const side = { position: "absolute", top: 0, width: SQUARE_LEFT, height: CARD_HEIGHT, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 16, textAlign: "center" } as const;
const line = { display: "flex", justifyContent: "center", textAlign: "center" } as const;
const PADDING = 14;

/** 1) com fotos; `null` = nenhum produto do link tem foto boa. */
export async function renderPhotoCard(items: CardItem[]): Promise<Buffer | null> {
  const wanted = items.length > 4 ? 3 : items.length;
  const photos: Buffer[] = [];
  for (const item of items) {
    if (photos.length === wanted) break;
    const photo = await loadPhoto(item.imageUrl);
    if (photo) photos.push(photo);
  }
  if (!photos.length) return null;
  const plan = tilePlan(items.length, photos.length);
  const boxes = tileBoxes(plan.photos + (plan.more > 0 ? 1 : 0));
  const images = await Promise.all(photos.slice(0, plan.photos).map((p, n) => fitted(p, boxes[n]!.width - 2 * PADDING, boxes[n]!.height - 2 * PADDING)));
  const mark = await symbolData();
  const tile = (n: number) => ({ position: "absolute", ...boxes[n]!, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 24 } as const);
  return toJpeg(
    <div style={{ ...frame, position: "relative" }}>
      <div style={{ ...side, left: 0 }}>
        {mark && <img src={mark} height={60} alt="" />}
        <div style={{ ...line, fontSize: 40, marginTop: 20 }}>{storeDefaults.name}</div>
      </div>
      {images.map((src, n) => (
        <div key={n} style={{ ...tile(n), backgroundColor: "#ffffff" }}>
          <img src={src} width={boxes[n]!.width - 2 * PADDING} height={boxes[n]!.height - 2 * PADDING} alt="" />
        </div>
      ))}
      {plan.more > 0 && <div style={{ ...tile(images.length), backgroundColor: "#26262f", fontSize: 120 }}>{`+${plan.more}`}</div>}
      <div style={{ ...side, left: CARD_WIDTH - SQUARE_LEFT, fontSize: 40 }}>
        <div style={line}>Separamos</div>
        <div style={line}>para você</div>
      </div>
    </div>,
  );
}

/** 2) sem fotos: cartão da marca com nomes e quantidades, tudo no quadrado do meio. */
export async function renderNamesCard(items: CardItem[]): Promise<Buffer> {
  const shown = items.slice(0, FEATURED);
  const rest = items.length - shown.length;
  const mark = await symbolData();
  return toJpeg(
    <div style={frame}>
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        {mark && <img src={mark} height={44} alt="" />}
        <div style={{ display: "flex", fontSize: 36 }}>{storeDefaults.name}</div>
      </div>
      <div style={{ ...line, fontSize: 40, marginTop: 14, marginBottom: 8 }}>Separamos para você</div>
      {shown.map((item, n) => (
        <div key={n} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: FULL, backgroundColor: "#ffffff", color: "#16161d", borderRadius: 20, padding: "14px 20px", marginTop: 12 }}>
          <div style={{ ...line, fontSize: 30 }}>{shortName(printable(item.name), 34)}</div>
          <div style={{ ...line, fontSize: 40 }}>{printable(item.amount)}</div>
        </div>
      ))}
      {rest > 0 && <div style={{ ...line, fontSize: 30, marginTop: 14 }}>{moreText(rest)}</div>}
    </div>,
  );
}

/** 3) desenho da imagem fixa (`storeBrandFiles.sharedCartReserve`, gerada uma vez e guardada no projeto). */
export async function renderReserveArt(): Promise<Buffer> {
  const mark = await symbolData(160);
  return toJpeg(
    <div style={frame}>
      {mark && <img src={mark} height={160} alt="" />}
      <div style={{ ...line, fontSize: 80, marginTop: 40 }}>{storeDefaults.name}</div>
      <div style={{ ...line, fontSize: 60, marginTop: 36 }}>Separamos</div>
      <div style={{ ...line, fontSize: 60 }}>para você</div>
    </div>,
  );
}

/** A imagem fixa: não depende de montar nada. */
export const reserveCard = () => readFile(brandFile(storeBrandFiles.sharedCartReserve));

let neutral: Promise<Buffer> | null = null;
/** Imagem da loja para link vencido, desligado ou inexistente. */
export function neutralCard(): Promise<Buffer> {
  return (neutral ??= readFile(brandFile(storeBrandFiles.shareDefault))
    .then((png) => sharp(png).resize(CARD_WIDTH, CARD_HEIGHT, { fit: "cover" }).flatten({ background: "#0e0e14" }).jpeg({ quality: 82, mozjpeg: true }).toBuffer())
    .catch((e) => { neutral = null; throw e; }));
}
