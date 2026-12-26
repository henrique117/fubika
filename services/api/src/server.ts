import Fastify from "fastify";
import fastifyJwt from "@fastify/jwt";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import prisma from "./utils/prisma";

import {
    userRoutes,
    inviteRoutes,
    discordRoutes,
    beatmapRoutes,
    rankingRoutes,
    apikeyRoutes,
    adminRoutes,
    accountsRoutes,
} from "./modules/barrel";

import { globalErrorHandler } from "./utils/errorHandler";
import { initCronJobs } from "./modules/cron/maintenance.service";
import { validatorCompiler, serializerCompiler } from "fastify-type-provider-zod";
import { env, checkJwtSecret } from "./config/env";
import { logger } from "./utils/logger";
import { isBotServiceKey } from "./utils/serviceKey";

(BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function (this: bigint) {
    return Number(this);
};

const API_PREFIX = "api/v1";

export const server = Fastify({
    loggerInstance: logger,
    connectionTimeout: env.server.connectionTimeoutMs,
    keepAliveTimeout: env.server.keepAliveTimeoutMs,
    requestTimeout: env.server.requestTimeoutMs,
    // O Caddy fala com a API pela rede privada do Docker e reescreve o
    // X-Forwarded-For. Só ele é confiável: um cabeçalho vindo de um IP público é
    // ignorado. Sem isto, todos os visitantes dividem o mesmo limite de acessos.
    trustProxy: "loopback, uniquelocal",
});

server.setValidatorCompiler(validatorCompiler);
server.setSerializerCompiler(serializerCompiler);

async function main() {
    server.setErrorHandler(globalErrorHandler);

    const jwtSecretWarning = checkJwtSecret(env.jwtSecret, env.isProduction);
    if (jwtSecretWarning) logger.warn(`[Segurança] ${jwtSecretWarning}`);

    if (!env.botApiKey) {
        logger.warn("[Segurança] API_KEY não definida: convites, chaves e vínculos pelo bot serão recusados.");
    }

    await server.register(helmet, { contentSecurityPolicy: false });

    await server.register(cors, {
        origin: true,
        methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "x-api-key"],
    });

    await server.register(rateLimit, {
        max: (req) => {
            const apiKey = req.headers["x-api-key"];
            const isBot = typeof apiKey === "string" && isBotServiceKey(apiKey);
            return isBot ? env.rateLimit.botMax : env.rateLimit.max;
        },
        timeWindow: env.rateLimit.windowMs,
    });

    await server.register(fastifyJwt, {
        secret: env.jwtSecret,
    });

    await server.register(multipart, {
        limits: {
            fieldNameSize: 100,
            fieldSize: 100,
            fields: 10,
            fileSize: env.upload.maxFileSizeBytes,
            files: 1,
        },
    });

    server.get("/ping", async () => {
        const start = performance.now();
        await prisma.$queryRaw`SELECT 1`;
        const end = performance.now();

        return {
            status: "alive",
            database: "connected",
            latency_db_ms: Math.round(end - start),
        };
    });

    await server.register(userRoutes, { prefix: `${API_PREFIX}/user` });
    await server.register(inviteRoutes, { prefix: `${API_PREFIX}/invite` });
    await server.register(discordRoutes, { prefix: `${API_PREFIX}/discord` });
    await server.register(beatmapRoutes, { prefix: `${API_PREFIX}/beatmap` });
    await server.register(rankingRoutes, { prefix: `${API_PREFIX}/ranking` });
    await server.register(apikeyRoutes, { prefix: `${API_PREFIX}/key` });
    await server.register(adminRoutes, { prefix: `${API_PREFIX}/admin` });
    await server.register(accountsRoutes, { prefix: `${API_PREFIX}/admin/accounts` });

    initCronJobs();

    try {
        await server.listen({ port: env.port, host: env.host });

        logger.info(`🚀 Fubika API online em http://${env.host}:${env.port}`);
    } catch (err) {
        server.log.error(err);
        process.exit(1);
    }
}

main().catch((err) => {
    logger.fatal({ err }, "Falha ao iniciar a API");
    process.exit(1);
});
