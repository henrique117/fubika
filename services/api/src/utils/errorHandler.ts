import { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import z from "zod";

export class AppError extends Error {
    public readonly statusCode: number;

    constructor(message: string, statusCode = 400) {
        super(message);
        this.statusCode = statusCode;
        Object.setPrototypeOf(this, AppError.prototype);
    }
}

export const Errors = {
    BadRequest: (msg: string) => new AppError(msg, 400),
    Unauthorized: (msg = "Não autorizado") => new AppError(msg, 401),
    Forbidden: (msg = "Acesso negado") => new AppError(msg, 403),
    NotFound: (msg = "Recurso não encontrado") => new AppError(msg, 404),
    Conflict: (msg: string) => new AppError(msg, 409),
    Internal: (msg = "Erro interno no servidor") => new AppError(msg, 500),
};

export const globalErrorHandler = (
    error: FastifyError,
    request: FastifyRequest,
    reply: FastifyReply
) => {
    if (error instanceof z.ZodError) {
        return reply.status(400).send({
            error: "Validation Error",
            message: "Dados de entrada inválidos.",
            details: error.flatten().fieldErrors,
        });
    }

    if (error instanceof AppError) {
        if (error.statusCode === 500) {
            request.log.error({
                err: error,
                msg: `[500 Internal] ${error.message}`,
                route: request.url,
                method: request.method,
                stack: error.stack,
            });
        }
        return reply.status(error.statusCode).send({
            error: getStatusName(error.statusCode),
            message: error.message,
        });
    }

    if (error.code?.startsWith("P")) {
        request.log.error({
            err: error,
            msg: `[Prisma Error ${error.code}] ${error.message}`,
            route: request.url,
            method: request.method,
            stack: error.stack,
        });
        return reply.status(500).send({
            error: "Database Error",
            message: "Ocorreu um erro na persistência dos dados.",
        });
    }

    // Erros 4xx do próprio Fastify e dos plugins: validação, limite de acessos,
    // corpo grande demais. São do cliente, não do servidor.
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
        return reply.status(error.statusCode).send({
            error: error.validation ? "Validation Error" : getStatusName(error.statusCode),
            message:
                error.statusCode === 429
                    ? "Muitas requisições. Aguarde um pouco e tente novamente."
                    : error.message,
        });
    }

    request.log.error({
        err: error,
        msg: `[500 Unhandled] ${error?.message ?? "Erro desconhecido"}`,
        route: request.url,
        method: request.method,
        stack: error?.stack,
    });
    return reply.status(500).send({
        error: "Internal Server Error",
        message: "Algo correu muito mal. O administrador foi avisado.",
    });
};

function getStatusName(code: number): string {
    const map: Record<number, string> = {
        400: "Bad Request",
        401: "Unauthorized",
        403: "Forbidden",
        404: "Not Found",
        409: "Conflict",
        413: "Payload Too Large",
        429: "Too Many Requests",
        500: "Internal Server Error",
    };
    return map[code] || "Error";
}
