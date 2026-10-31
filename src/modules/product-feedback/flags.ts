/** Interruptores da loja (desenho §12): desligados por padrão; o dono liga no painel. Só leitura de `settings`. */
import { getSetting } from "@/modules/settings/settings.service";
import { PRODUCT_QUESTIONS_SETTING, PRODUCT_REVIEWS_SETTING } from "@config/product-feedback";

export async function productQuestionsEnabled(): Promise<boolean> { return (await getSetting<unknown>(PRODUCT_QUESTIONS_SETTING, false)) === true; }
export async function productReviewsEnabled(): Promise<boolean> { return (await getSetting<unknown>(PRODUCT_REVIEWS_SETTING, false)) === true; }
