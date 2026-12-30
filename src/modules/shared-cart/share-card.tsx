/**
 * R-232 — desenho da imagem de prévia do link (1200×630, JPEG). Nome curto e quantidade; SEM preço, total, nome do cliente ou nome
 * interno. Reservas aprovadas pelo dono (29/12): 1) com fotos (tenta a foto duas vezes; sem ela, entra outro produto com foto boa);
 * 2) sem nenhuma foto, cartão da marca com nomes e quantidades; 3) imagem pronta e fixa da loja.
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
const FEATURED = 3;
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

/** Foto do armazenamento local, reduzida, como `data:` (o gerador não lê WebP nem endereço relativo). Falhou nas duas tentativas: null. */
async function photoData(url: string | null, size: number): Promise<string | null> {
  const rel = localProductPhotoRel(url);
  if (!rel) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await sharp(await readFile(path.join(uploadRoot(), rel)), { limitInputPixels: 50_000_000 })
        .rotate().resize(size, size, { fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer();
      return `data:image/jpeg;base64,${out.toString("base64")}`;
    } catch { /* tenta de novo */ }
  }
  return null;
}

let symbol: Promise<string | null> | null = null;
/** o ∞ da marca (arquivo do site, próprio para fundo escuro) */
function symbolData() {
  return (symbol ??= readFile(brandFile(storeBrandFiles.symbolOnDark))
    .then((svg) => sharp(svg, { density: 300 }).resize({ height: 72 }).png().toBuffer())
    .then((png) => `data:image/png;base64,${png.toString("base64")}`)
    .catch(() => null));
}

async function toJpeg(node: React.ReactElement) {
  const png = Buffer.from(await new ImageResponse(node, { width: CARD_WIDTH, height: CARD_HEIGHT }).arrayBuffer());
  return sharp(png).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
}

const frame = { width: "100%", height: "100%", display: "flex", flexDirection: "column", backgroundColor: "#0e0e14", color: "#ffffff", padding: 44 } as const;
const Header = ({ mark }: { mark: string | null }) => (
  <div style={{ display: "flex", flexDirection: "column" }}>
    <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
      {mark && <img src={mark} height={44} alt="" />}
      <div style={{ display: "flex", fontSize: 34 }}>{storeDefaults.name}</div>
    </div>
    <div style={{ display: "flex", fontSize: 46, marginTop: 18 }}>Separamos estes produtos para você</div>
  </div>
);
const More = ({ n }: { n: number }) => (n > 0 ? <div style={{ display: "flex", justifyContent: "center", fontSize: 30 }}>{moreText(n)}</div> : <div style={{ display: "flex" }} />);

/** 1) com fotos; `null` = nenhum produto do link tem foto boa. */
export async function renderPhotoCard(items: CardItem[]): Promise<Buffer | null> {
  const featured: { item: CardItem; photo: string }[] = [];
  for (const item of items) {
    const photo = await photoData(item.imageUrl, 240);
    if (photo) featured.push({ item, photo });
    if (featured.length === FEATURED) break;
  }
  if (!featured.length) return null;
  const big = featured.length < 3;
  // a área do meio tem ~360 px de altura: o cartão (foto + 2 linhas de nome + quantidade) precisa caber nela
  const side = big ? 200 : 180;
  return toJpeg(
    <div style={frame}>
      <Header mark={await symbolData()} />
      <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "center", gap: 28, marginTop: 8, marginBottom: 8 }}>
        {featured.map(({ item, photo }, n) => (
          <div key={n} style={{ display: "flex", flexDirection: "column", alignItems: "center", backgroundColor: "#ffffff", color: "#16161d",
            borderRadius: 24, padding: 16, width: big ? 440 : 340 }}>
            <img src={photo} width={side} height={side} alt="" />
            <div style={{ display: "flex", fontSize: 24, marginTop: 8, textAlign: "center", justifyContent: "center" }}>{shortName(printable(item.name), 44)}</div>
            <div style={{ display: "flex", fontSize: 32, marginTop: 4 }}>{printable(item.amount)}</div>
          </div>
        ))}
      </div>
      <More n={items.length - featured.length} />
    </div>,
  );
}

/** 2) sem fotos: cartão da marca com nomes e quantidades. */
export async function renderNamesCard(items: CardItem[]): Promise<Buffer> {
  const shown = items.slice(0, FEATURED);
  return toJpeg(
    <div style={frame}>
      <Header mark={await symbolData()} />
      <div style={{ display: "flex", flex: 1, flexDirection: "column", justifyContent: "center", gap: 20 }}>
        {shown.map((item, n) => (
          <div key={n} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", backgroundColor: "#ffffff", color: "#16161d", borderRadius: 20, padding: "22px 32px" }}>
            <div style={{ display: "flex", fontSize: 30 }}>{shortName(printable(item.name), 46)}</div>
            <div style={{ display: "flex", fontSize: 32 }}>{printable(item.amount)}</div>
          </div>
        ))}
      </div>
      <More n={items.length - shown.length} />
    </div>,
  );
}

/** 3) desenho da imagem fixa (`storeBrandFiles.sharedCartReserve`, gerada uma vez e guardada no projeto). */
export async function renderReserveArt(): Promise<Buffer> {
  const mark = await symbolData();
  return toJpeg(
    <div style={{ ...frame, alignItems: "center", justifyContent: "center" }}>
      {mark && <img src={mark} height={120} alt="" />}
      <div style={{ display: "flex", fontSize: 56, marginTop: 36 }}>{storeDefaults.name}</div>
      <div style={{ display: "flex", fontSize: 44, marginTop: 24 }}>Separamos estes produtos para você</div>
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
