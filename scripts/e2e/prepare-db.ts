/**
 * Prepara o banco para os E2E (roda antes do Playwright). Só dados de TESTE, marcados como tal:
 * produto de demonstração publicado, tabela de frete de teste e dois usuários (admin e estoque).
 * Nada disso vai para produção — o seed real continua sem preços, estoque ou frete inventados.
 */
import { hash } from "@node-rs/argon2";
import { db } from "@/lib/db";
import { roles } from "@config/roles";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { addImage, setProductStatus, updateProduct } from "@/modules/products/products.service";
import { recordMovement } from "@/modules/inventory/inventory.service";
import { updateSetting } from "@/modules/settings/settings.service";
import { assertNotProduction } from "@/lib/runtime-guard";
import { sealTotpSecret } from "@/modules/auth/admin-mfa.service";
import { E2E_STAFF, E2E_TOTP } from "./accounts";

export const E2E = { adminEmail: E2E_STAFF.admin.email, adminPassword: E2E_STAFF.admin.password, stockEmail: E2E_STAFF.estoque.email, stockPassword: E2E_STAFF.estoque.password };

async function main() {
  assertNotProduction("scripts/e2e/prepare-db.ts");
  const admin = { id: (await db.user.findFirstOrThrow({ where: { email: E2E.adminEmail } })).id, email: "", name: "", roles: ["admin"], permissions: [...roles.admin] } as never;
  const pix = await db.product.findUniqueOrThrow({ where: { sku: "PIX-P39-OUT" } });
  const offers = await db.productOffer.findMany({ where: { productId: pix.id } });
  await db.product.update({ where: { id: pix.id }, data: { needsReview: false, shortDescription: "Pixel para reposição em painéis P3.9 outdoor (dado de teste E2E)." } });
  for (const o of offers) await setChannelPrice(admin, { channelCode: "site", offerId: o.id, regularPriceCents: o.packQty === 100 ? 4975 : o.packQty === 500 ? 18573 : 34935 });
  await addImage(admin, pix.id, { url: "/uploads/demo.jpg", alt: "Pixel P3.9" });
  await updateProduct(admin, pix.id, { weightGrams: 2, heightMm: 5, widthMm: 5, lengthMm: 5 });
  await recordMovement(admin, { productId: pix.id, type: "in_", quantity: 50_000, note: "estoque de teste E2E" });
  await setProductStatus(admin, pix.id, "active");
  await updateSetting(admin, "store.origin_zip", "01001-000");
  await updateSetting(admin, "store.pickup_address", "Endereço de retirada de teste E2E");
  await db.shippingMethod.create({ data: { provider: "internal_table", serviceCode: "table", displayName: "Envio padrão (teste)", config: { rules: [{ zipFrom: "01000000", zipTo: "09999999", maxWeightGrams: 500000, priceCents: 2500, etaDays: 3 }] } } });
  // Arq 49 (tests/e2e/cupom-checkout.spec.ts): cupom de TESTE para aplicar na tela de finalizar — 10%, sem limite por cliente (vale sem conta)
  await db.coupon.create({ data: { code: "E2E-CHECKOUT10", type: "percent", value: 10, isActive: true } });
  // r250 M-2 (tests/e2e/link-parceiro.spec.ts): cupom de TESTE de frete grátis, para a entrega que já é grátis (retirada na loja)
  await db.coupon.create({ data: { code: "E2E-FRETEZERO", type: "free_shipping", value: 0, isActive: true } });
  // dono, 20/12 (maior desconto; mesmo spec): um cupom MENOR e um MAIOR que os 10% da RGBTech
  await db.coupon.create({ data: { code: "E2E-MENOR5", type: "percent", value: 5, isActive: true } });
  await db.coupon.create({ data: { code: "E2E-MAIOR15", type: "percent", value: 15, isActive: true } });
  const estoqueRole = await db.role.findUniqueOrThrow({ where: { code: "estoque" } });
  const u = await db.user.create({ data: { email: E2E.stockEmail, name: "Operador de estoque", passwordHash: await hash(E2E.stockPassword), isActive: true } });
  await db.userRole.create({ data: { userId: u.id, roleId: estoqueRole.id } });
  const atendimentoRole = await db.role.findUniqueOrThrow({ where: { code: "atendimento" } });
  const at = await db.user.create({ data: { email: E2E_STAFF.atendimento.email, name: "Atendimento (teste)", passwordHash: await hash(E2E_STAFF.atendimento.password), isActive: true } });
  await db.userRole.create({ data: { userId: at.id, roleId: atendimentoRole.id } });
  // B1 (R-125): conta da prova de sessão (tests/e2e/admin-sessao.spec.ts troca a senha dela)
  const se = await db.user.create({ data: { email: E2E_STAFF.sessao.email, name: "Prova de sessão (teste)", passwordHash: await hash(E2E_STAFF.sessao.password), isActive: true } });
  await db.userRole.create({ data: { userId: se.id, roleId: atendimentoRole.id } });
  // B1 (R-02): 2FA obrigatório para administrador — o admin de teste já nasce com o 2FA ativo (segredo de TESTE, cifrado com a
  // APP_ENCRYPTION_KEY do mesmo ambiente do servidor); o admin2fa nasce SEM, para o spec da ativação obrigatória
  await db.user.update({ where: { email: E2E.adminEmail }, data: { totpSecret: sealTotpSecret(E2E_TOTP[E2E.adminEmail]), totpEnabledAt: new Date() } });
  // revisão do #69 (P-1): Estoque, Atendimento e a conta da prova de sessão também têm ação crítica → nascem com 2FA de TESTE
  for (const email of [E2E.stockEmail, E2E_STAFF.atendimento.email, E2E_STAFF.sessao.email])
    await db.user.update({ where: { email }, data: { totpSecret: sealTotpSecret(E2E_TOTP[email]), totpEnabledAt: new Date() } });
  const adminRole = await db.role.findUniqueOrThrow({ where: { code: "admin" } });
  const a2 = await db.user.create({ data: { email: E2E_STAFF.admin2fa.email, name: "Administrador sem 2FA (teste)", passwordHash: await hash(E2E_STAFF.admin2fa.password), isActive: true } });
  await db.userRole.create({ data: { userId: a2.id, roleId: adminRole.id } });
  console.log("banco E2E pronto");
  await db.$disconnect();
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
