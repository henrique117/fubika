import { FastifyInstance } from "fastify";
import { authenticate } from "../../middlewares/auth.middleware";
import { authorizeAdmin } from "../../middlewares/admin.middleware";
import { requireSession } from "../../middlewares/session.middleware";
import {
    AccountParams,
    accountParamsSchema,
    DeleteAccountInput,
    deleteAccountSchema,
    ListAccountsInput,
    listAccountsSchema,
    SetAdminInput,
    setAdminSchema,
    SetBanInput,
    setBanSchema,
    SetPasswordInput,
    setPasswordSchema,
    UpdateAccountInput,
    updateAccountSchema,
} from "./accounts.schema";
import {
    handleDeleteAccount,
    handleDeleteAvatar,
    handleGetAccount,
    handleListAccounts,
    handleSetAdmin,
    handleSetAvatar,
    handleSetBan,
    handleSetPassword,
    handleUnlinkDiscord,
    handleUpdateAccount,
} from "./accounts.controller";

/** Gestão de contas da página /admin do site. */
const accountsRoutes = async (server: FastifyInstance) => {
    // No plugin inteiro, para que uma rota nova já nasça protegida.
    server.addHook("onRequest", requireSession);
    server.addHook("onRequest", authenticate);
    server.addHook("onRequest", authorizeAdmin);

    const params = accountParamsSchema;

    server.get<{ Querystring: ListAccountsInput }>("/", {
        schema: { querystring: listAccountsSchema }
    }, handleListAccounts);

    server.get<{ Params: AccountParams }>("/:id", { schema: { params } }, handleGetAccount);

    server.patch<{ Params: AccountParams; Body: UpdateAccountInput }>("/:id", {
        schema: { params, body: updateAccountSchema }
    }, handleUpdateAccount);

    server.delete<{ Params: AccountParams; Body: DeleteAccountInput }>("/:id", {
        schema: { params, body: deleteAccountSchema }
    }, handleDeleteAccount);

    server.put<{ Params: AccountParams; Body: SetPasswordInput }>("/:id/password", {
        schema: { params, body: setPasswordSchema }
    }, handleSetPassword);

    server.put<{ Params: AccountParams }>("/:id/avatar", { schema: { params } }, handleSetAvatar);

    server.delete<{ Params: AccountParams }>("/:id/avatar", { schema: { params } }, handleDeleteAvatar);

    server.delete<{ Params: AccountParams }>("/:id/discord", { schema: { params } }, handleUnlinkDiscord);

    server.put<{ Params: AccountParams; Body: SetBanInput }>("/:id/ban", {
        schema: { params, body: setBanSchema }
    }, handleSetBan);

    server.put<{ Params: AccountParams; Body: SetAdminInput }>("/:id/admin", {
        schema: { params, body: setAdminSchema }
    }, handleSetAdmin);
};

export default accountsRoutes;
