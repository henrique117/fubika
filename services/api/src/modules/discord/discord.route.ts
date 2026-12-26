import { FastifyInstance } from "fastify";
import { handleCheckDiscordLink, handleCreateDiscordLink } from "./discord.controller";
import { authenticate } from "../../middlewares/auth.middleware";
import { authorizeBot } from "../../middlewares/bot.middleware";
import { checkDiscordLinkSchema, createDiscordLinkSchema, CheckDiscordLink, CreateDiscordLink } from "./discord.schema";

const discordRoutes = async (server: FastifyInstance) => {
    server.post<{ Body: CreateDiscordLink }>('/createlink', {
        schema: {
            body: createDiscordLinkSchema
        },
        preHandler: [
            authenticate,
            authorizeBot
        ]
    }, handleCreateDiscordLink);

    server.post<{ Body: CheckDiscordLink }>('/checklink', {
        schema: {
            body: checkDiscordLinkSchema
        },
        preHandler: [
            authenticate,
            authorizeBot
        ]
    }, handleCheckDiscordLink);
}

export default discordRoutes;
