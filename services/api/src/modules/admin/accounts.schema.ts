import z from "zod";
import { createUserInputSchema } from "../user/user.schema";

export const accountParamsSchema = z.object({
    id: z.coerce.number().int().positive()
});

export type AccountParams = z.infer<typeof accountParamsSchema>;

export const listAccountsSchema = z.object({
    search: z.string().trim().max(254).default(""),
    status: z.enum(["all", "active", "banned", "admin"]).default("all"),
    page: z.coerce.number().int().min(1).default(1)
});

export type ListAccountsInput = z.infer<typeof listAccountsSchema>;

// Mesmas regras do cadastro: um nome aceito aqui é um nome com que se consegue logar.
export const updateAccountSchema = z.object({
    name: createUserInputSchema.shape.name.optional(),
    email: createUserInputSchema.shape.email.optional()
}).refine((data) => data.name !== undefined || data.email !== undefined, "Nada para alterar.");

export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;

export const setPasswordSchema = z.object({
    password: createUserInputSchema.shape.password
});

export type SetPasswordInput = z.infer<typeof setPasswordSchema>;

export const setBanSchema = z.object({
    banned: z.boolean(),
    reason: z.string().trim().max(500).default("")
});

export type SetBanInput = z.infer<typeof setBanSchema>;

export const setAdminSchema = z.object({
    is_admin: z.boolean()
});

export type SetAdminInput = z.infer<typeof setAdminSchema>;

export const deleteAccountSchema = z.object({
    confirm_name: z.string()
});

export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
