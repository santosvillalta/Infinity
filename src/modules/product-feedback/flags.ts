/** Interruptores da loja (desenho §12): desligados por padrão; o dono liga no painel. Só leitura de `settings`. */
import { cache } from "react";
import { getSetting } from "@/modules/settings/settings.service";
import { PRODUCT_QUESTIONS_SETTING, PRODUCT_REVIEWS_SETTING } from "@config/product-feedback";

// B-7 da revisão do #171: a página do produto lê cada interruptor várias vezes (resumo, lista, dados do Google) — `cache` faz UMA leitura por
// requisição no servidor. Fora da renderização (job, teste, ação) não guarda nada: lê de novo a cada chamada.
export const productQuestionsEnabled = cache(async (): Promise<boolean> => (await getSetting<unknown>(PRODUCT_QUESTIONS_SETTING, false)) === true);
export const productReviewsEnabled = cache(async (): Promise<boolean> => (await getSetting<unknown>(PRODUCT_REVIEWS_SETTING, false)) === true);
