import { FastifyReply, FastifyRequest } from "fastify";
import { Errors } from "../../utils/errorHandler";
import { AVATAR_MIME_TYPES } from "../../config/constants";
import {
    AccountParams,
    DeleteAccountInput,
    ListAccountsInput,
    SetAdminInput,
    SetBanInput,
    SetPasswordInput,
    UpdateAccountInput,
} from "./accounts.schema";
import {
    deleteAccount,
    deleteAccountAvatar,
    getAccount,
    listAccounts,
    setAccountAdmin,
    setAccountAvatar,
    setAccountBan,
    setAccountPassword,
    unlinkAccountDiscord,
    updateAccount,
} from "./accounts.service";

type AccountRequest<Body = unknown> = FastifyRequest<{ Params: AccountParams; Body: Body }>;
type AccountParamsRequest = FastifyRequest<{ Params: AccountParams }>;

export const handleListAccounts = async (
    req: FastifyRequest<{ Querystring: ListAccountsInput }>,
    res: FastifyReply
) => res.send(await listAccounts(req.user.id, req.query));

export const handleGetAccount = async (req: AccountParamsRequest, res: FastifyReply) =>
    res.send(await getAccount(req.user.id, req.params.id));

export const handleUpdateAccount = async (req: AccountRequest<UpdateAccountInput>, res: FastifyReply) =>
    res.send(await updateAccount(req.user.id, req.params.id, req.body));

export const handleSetPassword = async (req: AccountRequest<SetPasswordInput>, res: FastifyReply) =>
    res.send(await setAccountPassword(req.user.id, req.params.id, req.body));

export const handleSetAvatar = async (req: AccountParamsRequest, res: FastifyReply) => {
    const file = await req.file();

    if (!file) throw Errors.BadRequest("Nenhum arquivo enviado.");
    if (!AVATAR_MIME_TYPES.includes(file.mimetype)) {
        throw Errors.BadRequest("A foto deve ser PNG, JPG, GIF ou WebP.");
    }

    return res.send(await setAccountAvatar(req.user.id, req.params.id, file));
};

export const handleDeleteAvatar = async (req: AccountParamsRequest, res: FastifyReply) =>
    res.send(await deleteAccountAvatar(req.user.id, req.params.id));

export const handleUnlinkDiscord = async (req: AccountParamsRequest, res: FastifyReply) =>
    res.send(await unlinkAccountDiscord(req.user.id, req.params.id));

export const handleSetBan = async (req: AccountRequest<SetBanInput>, res: FastifyReply) =>
    res.send(await setAccountBan(req.user.id, req.params.id, req.body));

export const handleSetAdmin = async (req: AccountRequest<SetAdminInput>, res: FastifyReply) =>
    res.send(await setAccountAdmin(req.user.id, req.params.id, req.body));

export const handleDeleteAccount = async (req: AccountRequest<DeleteAccountInput>, res: FastifyReply) =>
    res.send(await deleteAccount(req.user.id, req.params.id, req.body));
