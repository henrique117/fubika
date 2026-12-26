import { randomBytes } from "crypto";
import { CheckInviteInput, CreateInviteInput } from "./invite.schema";
import { FastifyRequest } from "fastify";
import { Prisma } from "@prisma/client";
import prisma from "../../utils/prisma";
import { Errors } from "../../utils/errorHandler";
import { resolveRequester } from "../../utils/requester";

export const createInvite = async (auth: FastifyRequest["user"], input: CreateInviteInput) => {
    const user = await resolveRequester(auth, input.id);

    if (!user.is_admin) {
        throw Errors.Forbidden('Permissão negada: Apenas administradores podem criar convites.');
    }

    let code: string = '';
    let isUnique: boolean = false;

    while (!isUnique) {
        code = randomBytes(7).toString('hex').toUpperCase();

        const existingCode = await prisma.invites.findUnique({
            where: {
                code: code
            }
        });

        if (!existingCode) {
            isUnique = true;
        }
    }

    const expirationDate = new Date();
    expirationDate.setDate(expirationDate.getDate() + 7);

    return await prisma.invites.create({
        data: {
            code: code,
            expires_at: expirationDate,
            created_by_id: user.id
        }
    });
}

export const checkInvite = async (input: string) => {
    const invite = await prisma.invites.findUnique({
        where: { code: input }
    });

    if (!invite || invite.used_by_id || invite.expires_at < new Date()) {
        return false;
    }

    return true;
}

/**
 * Consome o convite. A condição vai no próprio UPDATE para que dois cadastros
 * simultâneos não usem o mesmo convite.
 */
export const useInvite = async (input: CheckInviteInput, tx: Prisma.TransactionClient = prisma) => {
    const { count } = await tx.invites.updateMany({
        where: {
            code: input.code,
            used_by_id: null,
            expires_at: { gte: new Date() }
        },
        data: { used_by_id: input.id }
    });

    if (count !== 1) {
        throw Errors.BadRequest("O código de convite é inválido ou já foi utilizado.");
    }
}
