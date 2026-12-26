import prisma from "../../utils/prisma";
import { sendIngameMessage } from "../../utils/redis";
import { CheckDiscordLink, CreateDiscordLink } from "./discord.schema";
import crypto from "crypto";
import { Errors } from "../../utils/errorHandler";
import { DISCORD_LINK_CODE_TTL_MINUTES } from "../../config/constants";

const oldestValidCodeDate = () => new Date(Date.now() - DISCORD_LINK_CODE_TTL_MINUTES * 60_000);

export const startLinkProcess = async (input: CreateDiscordLink) => {
    const user = await prisma.users.findFirst({
        where: { safe_name: input.osu_name.trim().toLowerCase().replace(/ /g, '_') }
    });

    if (!user) {
        throw Errors.NotFound("Usuário não encontrado.");
    }

    if (user.discord_id) {
        throw Errors.Conflict("Esta conta já possui um Discord vinculado.");
    }

    const alreadyLinked = await prisma.users.findUnique({
        where: { discord_id: input.discord_id },
        select: { name: true }
    });

    if (alreadyLinked) {
        throw Errors.Conflict(`Seu Discord já está vinculado à conta ${alreadyLinked.name}.`);
    }

    const code = crypto.randomBytes(3).toString('hex').toUpperCase();

    await prisma.$transaction([
        prisma.verification_codes.deleteMany({
            where: {
                OR: [
                    { discord_id: input.discord_id },
                    { created_at: { lt: oldestValidCodeDate() } }
                ]
            }
        }),

        prisma.verification_codes.create({
            data: {
                osu_id: user.id,
                discord_id: input.discord_id,
                code: code
            }
        })
    ]);

    await sendIngameMessage(user.id, `Seu código de verificação é: ${code} (vale por ${DISCORD_LINK_CODE_TTL_MINUTES} minutos)`);

    return { 
        success: true, 
        message: "Código enviado no chat do jogo (F9)." 
    };
}

export const finishLinkProcess = async (input: CheckDiscordLink) => {
    const code = await prisma.verification_codes.findFirst({
        where: {
            code: input.code,
            discord_id: input.discord_id,
            created_at: { gte: oldestValidCodeDate() }
        }
    });

    if (!code) {
        throw Errors.BadRequest("O código inserido é inválido ou expirou.");
    }

    await prisma.$transaction([
        prisma.users.update({
            where: { id: code.osu_id },
            data: { discord_id: code.discord_id }
        }),
        prisma.verification_codes.delete({
            where: { id: code.id }
        })
    ]);

    return {
        success: true,
        message: "Conta vinculada com sucesso"
    };
}
