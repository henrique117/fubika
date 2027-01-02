import prisma from "../../utils/prisma";
import { Errors } from "../../utils/errorHandler";
import { TargetUserInput } from "./admin.schema";
import { env } from "../../config/env";
import { PRIV } from "../../config/constants";
import { publishAccountChange } from "../../utils/redis";
import { isOwner } from "./accounts.service";

export const banPlayer = async (requesterId: number, input: TargetUserInput) => {
    const target = await prisma.users.findUnique({
        where: { id: input.target_id }
    });

    if (!target) {
        throw Errors.NotFound("Usuário não encontrado.");
    }

    if (target.id === 1 || target.id === 3) {
        throw Errors.Forbidden("Ação negada: Não podes banir o sistema ou o dono do servidor.");
    }

    // Mesma regra da página de admin: só o dono mexe em outro admin.
    if (target.is_admin) {
        const requester = await prisma.users.findUnique({ where: { id: requesterId } });
        if (!requester || !isOwner(requester)) {
            throw Errors.Forbidden("Apenas o dono do servidor pode banir outro administrador.");
        }
    }

    await prisma.users.update({
        where: { id: target.id },
        data: { priv: target.priv & ~PRIV.NORMAL }
    });

    await publishAccountChange(target.id, "privileges");

    return { 
        success: true, 
        message: `O jogador ${target.name} foi banido com sucesso.` 
    };
};

export const giveAdminPrivileges = async (requesterId: number, input: TargetUserInput) => {
    const requester = await prisma.users.findUnique({
        where: { id: requesterId }
    });

    const ownerDiscordId = env.ownerDiscordId;

    if (!requester || requester.discord_id !== ownerDiscordId) {
        throw Errors.Forbidden("Acesso negado: Apenas o dono do servidor (via Discord) pode promover admins.");
    }

    const target = await prisma.users.findUnique({
        where: { id: input.target_id }
    });

    if (!target) {
        throw Errors.NotFound("Usuário alvo não encontrado.");
    }

    await prisma.users.update({
        where: { id: target.id },
        data: {
            priv: PRIV.ADMIN,
            is_admin: true,
            is_dev: true
        }
    });

    await publishAccountChange(target.id, "privileges");

    return { 
        success: true, 
        message: `Sucesso! O jogador ${target.name} agora é um Administrador.` 
    };
};
