import z from "zod";

// Discord IDs não cabem com precisão em um number do JavaScript: só texto.
const discordIdSchema = (error: string) => z.string({ error }).regex(/^\d{1,20}$/, error);

export const createApikeySchema = z.object({
    // Só vale quando quem chama é o bot; nos demais casos conta a conta autenticada.
    id_req: discordIdSchema("O Discord ID do requerente deve ser um texto numérico").optional(),
    
    id_target: discordIdSchema("O Discord ID de destino é obrigatório e deve ser um texto numérico"),
    
    name: z.string({ 
        error: "Nome para a key é obrigatório e deve ser um texto" 
    }).min(3, "O nome deve ter pelo menos 3 caracteres")
});

export type CreateApikeyInput = z.infer<typeof createApikeySchema>;
