import { createHash, timingSafeEqual } from "crypto";
import { env } from "../config/env";

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * Diz se a chave recebida é a chave de serviço do bot do Discord (API_KEY).
 *
 * Só o bot pode afirmar "este pedido vem do Discord ID X", porque é ele quem
 * recebe a identidade do próprio Discord. Nenhuma outra credencial tem esse poder.
 */
export const isBotServiceKey = (key: string): boolean => {
    if (!env.botApiKey) return false;

    // O hash iguala os tamanhos, exigência do timingSafeEqual.
    return timingSafeEqual(digest(key), digest(env.botApiKey));
};
