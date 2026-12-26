import { FastifyRequest } from "fastify";
import prisma from "./prisma";
import { Errors } from "./errorHandler";
import { PRIV } from "../config/constants";

/**
 * Descobre quem está fazendo o pedido a partir da credencial.
 *
 * `discordId` só é levado em conta quando a credencial é a do bot, que age em
 * nome de quem usou o comando. Para qualquer outra credencial ele é ignorado e
 * vale a conta autenticada.
 */
export const resolveRequester = async (
    auth: FastifyRequest["user"],
    discordId?: string | number
) => {
    if (auth.isBot && (typeof discordId !== "string" || !discordId)) {
        throw Errors.BadRequest("O bot precisa informar o Discord ID de quem fez o pedido.");
    }

    const requester = await prisma.users.findUnique({
        where: auth.isBot ? { discord_id: discordId as string } : { id: auth.id },
        select: { id: true, priv: true, is_admin: true, is_dev: true },
    });

    if (!requester || (requester.priv & PRIV.NORMAL) === 0) {
        throw Errors.Forbidden("Acesso negado. Conta não encontrada, restrita ou banida.");
    }

    return requester;
};
