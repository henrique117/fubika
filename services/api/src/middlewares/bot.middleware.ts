import { FastifyReply, FastifyRequest } from "fastify";
import { Errors } from "../utils/errorHandler";

/** Restringe a rota ao bot do Discord. Usar depois de `authenticate`. */
export async function authorizeBot(req: FastifyRequest, _res: FastifyReply) {
    if (!req.user.isBot) {
        throw Errors.Forbidden("Acesso negado. Apenas o bot do Discord pode realizar esta ação.");
    }
}
