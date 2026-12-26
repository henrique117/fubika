import { FastifyInstance } from "fastify";
import { handleApikeyCreate } from "./apikey.controller";
import { authenticate } from "../../middlewares/auth.middleware";
import { createApikeySchema, CreateApikeyInput } from "./apikey.schema";

const apikeyRoutes = async (server: FastifyInstance) => {
    server.post<{ Body: CreateApikeyInput }>('/', {
        schema: {
            body: createApikeySchema
        },
        preHandler: [
            authenticate
        ]
    }, handleApikeyCreate);
};

export default apikeyRoutes;
