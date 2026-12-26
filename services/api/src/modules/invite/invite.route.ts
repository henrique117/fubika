import { FastifyInstance } from "fastify";
import { handleInviteCreate } from "./invite.controller";
import { authenticate } from "../../middlewares/auth.middleware";
import { createInviteSchema, CreateInviteInput } from "./invite.schema";

const inviteRoutes = async (server: FastifyInstance) => {
    
    server.post<{ Body: CreateInviteInput }>('/create', {
        schema: {
            body: createInviteSchema
        },
        preHandler: [
            authenticate
        ]
    }, handleInviteCreate);

};

export default inviteRoutes;
