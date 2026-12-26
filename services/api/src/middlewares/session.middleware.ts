import { FastifyReply, FastifyRequest } from "fastify";
import { Errors } from "../utils/errorHandler";

/**
 * Só aceita quem entrou com nome e senha. Chaves de API circulam em ferramentas de
 * terceiros, e uma chave de leitura de um admin não pode listar os e-mails do servidor.
 */
export async function requireSession(req: FastifyRequest, _res: FastifyReply) {
    if (req.headers["x-api-key"]) {
        throw Errors.Forbidden("Esta rota não aceita API Key. Entre pelo site.");
    }
}
