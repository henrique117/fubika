import Redis from "ioredis";
import { Errors } from "./errorHandler";
import { env } from "../config/env";
import { logger } from "./logger";

const redis = new Redis(env.redis.url, {
    maxRetriesPerRequest: 3,
    retryStrategy: (times) => {
        return Math.min(times * 50, 2000);
    },
});

redis.on("error", (err) => logger.error({ err: err.message }, "[Redis] Erro de ligação"));
redis.on("connect", () => logger.info("[Redis] Conectado com sucesso."));

export const sendIngameMessage = async (userId: number, message: string) => {
    try {
        const payload = JSON.stringify({
            target_id: userId,
            msg: message,
        });

        await redis.publish("api:notification", payload);

        logger.info(`[Redis] Mensagem enviada para o utilizador ${userId}.`);
    } catch (err) {
        logger.error({ err }, `[Redis] Falha ao publicar mensagem para ID ${userId}`);

        throw Errors.Internal("Não foi possível comunicar com o servidor do jogo via Redis.");
    }
};

export type AccountChange = "name" | "avatar" | "password" | "privileges" | "deleted";

/**
 * Avisa o bancho, que guarda a conta de quem está online em memória e cuida dos
 * rankings no Redis. Ele relê a conta no MySQL, então publique só depois do commit.
 * Não lança erro: a essa altura a mudança já está gravada.
 */
export const publishAccountChange = async (userId: number, ...changes: AccountChange[]): Promise<boolean> => {
    try {
        const listeners = await redis.publish("api:account", JSON.stringify({ user_id: userId, changes }));

        // O Redis não guarda o evento: sem ninguém ouvindo, ele se perde.
        if (listeners === 0) {
            logger.warn(`[Redis] O bancho não está ouvindo: conta ${userId} mudou (${changes.join(", ")}) sem ele saber.`);
        }

        return listeners > 0;
    } catch (err) {
        logger.error({ err }, `[Redis] Falha ao avisar o jogo sobre a conta ${userId}`);
        return false;
    }
};

export default redis;