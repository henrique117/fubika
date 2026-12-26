import { FastifyReply, FastifyRequest } from "fastify";
import prisma from "../utils/prisma";
import { Errors } from "../utils/errorHandler";
import { logger } from "../utils/logger";

export async function authorizeDiscordOwnership(req: FastifyRequest, _res: FastifyReply) {
    const userAuth = req.user as { id: number };

    let requestedDiscordId: string | undefined;

    const params = req.params as { discord_id?: string };
    const body = req.body as { discord_id?: string } | undefined;

    if (params?.discord_id) {
        requestedDiscordId = params.discord_id;
    } else if (body?.discord_id) {
        requestedDiscordId = body.discord_id;
    }

    if (!requestedDiscordId) return;

    await assertDiscordOwnership(userAuth.id, requestedDiscordId);
}

/**
 * Para rotas multipart, chamar direto do controller: o corpo só pode ser lido uma
 * vez, então o middleware não tem como conferir o campo antes da rota.
 */
export async function assertDiscordOwnership(userId: number, discordId: string) {
    const validMatch = await prisma.users.findFirst({
        where: {
            id: userId,
            discord_id: discordId,
        },
    });

    if (!validMatch) {
        logger.warn(
            `[Segurança] Tentativa de acesso indevido: User ID ${userId} -> Discord ID ${discordId}`
        );
        throw Errors.Forbidden("Acesso negado. Este Discord ID não pertence à sua conta.");
    }
}
