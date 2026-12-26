import { FastifyReply, FastifyRequest } from "fastify";
import { checkApiKey } from "../modules/apikey/apikey.service";
import { Errors } from "../utils/errorHandler";
import prisma from "../utils/prisma";
import { isBotServiceKey } from "../utils/serviceKey";
import { PRIV } from "../config/constants";

const READ_METHODS = ["GET", "HEAD"];

const assertNotBanned = (priv: number) => {
    if ((priv & PRIV.NORMAL) === 0) {
        throw Errors.Forbidden("Esta conta está restrita ou banida.");
    }
};

export async function authenticate(req: FastifyRequest, _res: FastifyReply) {
    const apiKey = req.headers["x-api-key"];

    if (typeof apiKey === "string" && apiKey) {
        if (isBotServiceKey(apiKey)) {
            // O bot não é um jogador: o id 0 não existe na tabela users.
            req.user = { id: 0, name: "bot", priv: 0, isBot: true };
            return;
        }

        const tokenData = await checkApiKey(apiKey);

        if (!tokenData) {
            throw Errors.Unauthorized("API Key inválida.");
        }

        assertNotBanned(tokenData.user.priv);

        if (!tokenData.can_write && !READ_METHODS.includes(req.method)) {
            throw Errors.Forbidden("Esta API Key permite apenas leitura.");
        }

        req.user = {
            id: tokenData.user.id,
            name: tokenData.user.name,
            priv: tokenData.user.priv,
            isBot: false,
        };

        return;
    }

    let userId: number;

    try {
        userId = (await req.jwtVerify<{ id: number }>()).id;
    } catch {
        throw Errors.Unauthorized("Token inválido ou não fornecido.");
    }

    // O token vale por dias; o banimento e a exclusão da conta valem na hora.
    const user = await prisma.users.findUnique({
        where: { id: userId },
        select: { id: true, name: true, priv: true },
    });

    if (!user) {
        throw Errors.Unauthorized("Token inválido ou não fornecido.");
    }

    assertNotBanned(user.priv);

    req.user = { ...user, isBot: false };
}
