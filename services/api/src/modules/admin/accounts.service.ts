import type { MultipartFile } from "@fastify/multipart";
import { Prisma, users } from "@prisma/client";
import prisma from "../../utils/prisma";
import { Errors } from "../../utils/errorHandler";
import { hashPassword } from "../../utils/hash";
import { getRestrictedPrivs } from "../../utils/restrictedPrivs";
import { publishAccountChange } from "../../utils/redis";
import { getLastActivity, removeAvatar, saveAvatar, toSafeName } from "../user/user.service";
import { env } from "../../config/env";
import {
    ADMIN_ACCOUNTS_PAGE_SIZE,
    MIN_PUBLIC_USER_ID,
    ONLINE_THRESHOLD_SECONDS,
    PRIV,
    SERVER_OWNER_ID,
} from "../../config/constants";
import {
    DeleteAccountInput,
    ListAccountsInput,
    SetAdminInput,
    SetBanInput,
    SetPasswordInput,
    UpdateAccountInput,
} from "./accounts.schema";

type Account = Pick<users, "id" | "discord_id" | "is_admin">;

export const isOwner = (user: Account): boolean =>
    user.is_admin
    && (user.id === SERVER_OWNER_ID || (!!env.ownerDiscordId && user.discord_id === env.ownerDiscordId));

const accountSelect = {
    id: true,
    name: true,
    email: true,
    country: true,
    priv: true,
    is_admin: true,
    discord_id: true,
    creation_time: true,
    latest_activity: true,
} satisfies Prisma.usersSelect;

type AccountRow = Prisma.usersGetPayload<{ select: typeof accountSelect }>;

/** Quem pode o quê. A página só esconde botões; quem decide é a API. */
const permissionsFor = (requester: Account, target: Account) => {
    const requesterIsOwner = isOwner(requester);
    const isSelf = requester.id === target.id;
    const canEdit = target.id >= MIN_PUBLIC_USER_ID && (requesterIsOwner || isSelf || !target.is_admin);
    const canRemove = canEdit && !isSelf && !isOwner(target);

    return {
        edit: canEdit,
        ban: canRemove,
        delete: canRemove,
        set_admin: canRemove && requesterIsOwner,
    };
};

const toAccount = (row: AccountRow, requester: Account) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    country: row.country,
    discord_id: row.discord_id,
    is_admin: row.is_admin,
    is_owner: isOwner(row),
    banned: (row.priv & PRIV.NORMAL) === 0,
    online: Date.now() / 1000 - row.latest_activity < ONLINE_THRESHOLD_SECONDS,
    last_activity: getLastActivity(row.latest_activity),
    created_at: new Date(row.creation_time * 1000).toISOString(),
    can: permissionsFor(requester, row),
});

const getRequester = async (id: number) => {
    const requester = await prisma.users.findUnique({ where: { id }, select: accountSelect });
    if (!requester) throw Errors.Unauthorized();
    return requester;
};

const authorize = async (
    requesterId: number,
    targetId: number,
    action: keyof ReturnType<typeof permissionsFor>
) => {
    const requester = await getRequester(requesterId);
    const target = await prisma.users.findUnique({ where: { id: targetId } });

    if (!target) throw Errors.NotFound("Conta não encontrada.");

    if (!permissionsFor(requester, target)[action]) {
        throw Errors.Forbidden("Você não tem permissão para fazer isso com esta conta.");
    }

    return target;
};

const logAction = (
    tx: Prisma.TransactionClient,
    from: number,
    to: number,
    action: string,
    msg: string
) => tx.logs.create({ data: { from, to, action, msg } });

const isUniqueViolation = (err: unknown) =>
    err instanceof Error && (err as Prisma.PrismaClientKnownRequestError).code === "P2002";

export const listAccounts = async (requesterId: number, input: ListAccountsInput) => {
    const requester = await getRequester(requesterId);
    const { search, status, page } = input;
    const where: Prisma.usersWhereInput = { id: { gte: MIN_PUBLIC_USER_ID } };

    if (search) {
        where.OR = [
            { name: { contains: search } },
            { safe_name: { contains: toSafeName(search) } },
            { email: { contains: search } },
            { discord_id: search },
        ];
        if (/^\d{1,9}$/.test(search)) where.OR.push({ id: Number(search) });
    }

    if (status === "admin") where.is_admin = true;
    if (status === "banned") where.priv = { in: await getRestrictedPrivs() };
    if (status === "active") where.priv = { notIn: await getRestrictedPrivs() };

    const [total, rows] = await Promise.all([
        prisma.users.count({ where }),
        prisma.users.findMany({
            where,
            select: accountSelect,
            orderBy: { id: "asc" },
            take: ADMIN_ACCOUNTS_PAGE_SIZE,
            skip: (page - 1) * ADMIN_ACCOUNTS_PAGE_SIZE,
        }),
    ]);

    return {
        total,
        page,
        pages: Math.max(1, Math.ceil(total / ADMIN_ACCOUNTS_PAGE_SIZE)),
        accounts: rows.map((row) => toAccount(row, requester)),
    };
};

export const getAccount = async (requesterId: number, id: number) => {
    const [requester, account] = await Promise.all([
        getRequester(requesterId),
        prisma.users.findUnique({ where: { id }, select: accountSelect }),
    ]);

    if (!account || id < MIN_PUBLIC_USER_ID) throw Errors.NotFound("Conta não encontrada.");

    return toAccount(account, requester);
};

/** `game_synced: false` avisa que o banco mudou, mas o servidor do jogo não respondeu. */
const done = async (requesterId: number, id: number, message: string, game_synced = true) => ({
    message,
    game_synced,
    account: await getAccount(requesterId, id),
});

export const updateAccount = async (requesterId: number, id: number, input: UpdateAccountInput) => {
    const target = await authorize(requesterId, id, "edit");

    const name = input.name?.trim();
    const data: Prisma.usersUpdateInput = {};
    const changes: string[] = [];

    if (name !== undefined && name !== target.name) {
        if (name.length < 3) {
            throw Errors.BadRequest("O nome de usuário deve ter pelo menos 3 caracteres.");
        }
        data.name = name;
        data.safe_name = toSafeName(name);
        changes.push(`nome: ${target.name} -> ${name}`);
    }

    if (input.email !== undefined && input.email !== target.email) {
        data.email = input.email;
        changes.push("e-mail alterado");
    }

    if (changes.length === 0) return done(requesterId, id, "Nada mudou.");

    try {
        await prisma.$transaction(async (tx) => {
            await tx.users.update({ where: { id }, data });
            await logAction(tx, requesterId, id, "web_edit", changes.join("; "));
        });
    } catch (err) {
        if (isUniqueViolation(err)) {
            throw Errors.Conflict("Este nome ou e-mail já pertence a outra conta.");
        }
        throw err;
    }

    const synced = data.name === undefined || await publishAccountChange(id, "name");

    return done(requesterId, id, "Conta atualizada.", synced);
};

export const setAccountPassword = async (requesterId: number, id: number, input: SetPasswordInput) => {
    await authorize(requesterId, id, "edit");
    const pw_bcrypt = await hashPassword(input.password);

    await prisma.$transaction(async (tx) => {
        await tx.users.update({ where: { id }, data: { pw_bcrypt } });
        await logAction(tx, requesterId, id, "web_password", "senha redefinida");
    });

    return done(requesterId, id, "Senha redefinida.", await publishAccountChange(id, "password"));
};

export const setAccountAvatar = async (requesterId: number, id: number, file: MultipartFile) => {
    await authorize(requesterId, id, "edit");
    await saveAvatar(id, file);
    await logAction(prisma, requesterId, id, "web_avatar", "foto trocada");
    return done(requesterId, id, "Foto atualizada.", await publishAccountChange(id, "avatar"));
};

export const deleteAccountAvatar = async (requesterId: number, id: number) => {
    await authorize(requesterId, id, "edit");
    removeAvatar(id);
    await logAction(prisma, requesterId, id, "web_avatar", "foto removida");
    return done(requesterId, id, "Foto removida.", await publishAccountChange(id, "avatar"));
};

export const unlinkAccountDiscord = async (requesterId: number, id: number) => {
    await authorize(requesterId, id, "edit");

    await prisma.$transaction(async (tx) => {
        await tx.users.update({ where: { id }, data: { discord_id: null } });
        await logAction(tx, requesterId, id, "web_discord", "Discord desvinculado");
    });

    return done(requesterId, id, "Discord desvinculado.");
};

export const setAccountBan = async (requesterId: number, id: number, input: SetBanInput) => {
    const target = await authorize(requesterId, id, "ban");
    // Só o bit de conta normal muda: os cargos do jogo voltam com o desbanimento.
    const priv = input.banned
        ? target.priv & ~PRIV.NORMAL
        : target.priv | (target.is_admin ? PRIV.ADMIN : PRIV.NORMAL);

    await prisma.$transaction(async (tx) => {
        await tx.users.update({ where: { id }, data: { priv } });
        // Mesmos nomes de ação que o bancho grava no !restrict e no !unrestrict.
        await logAction(tx, requesterId, id, input.banned ? "restrict" : "unrestrict", input.reason);
    });

    return done(
        requesterId,
        id,
        input.banned ? "Conta banida." : "Banimento removido.",
        await publishAccountChange(id, "privileges")
    );
};

export const setAccountAdmin = async (requesterId: number, id: number, input: SetAdminInput) => {
    const target = await authorize(requesterId, id, "set_admin");

    if ((target.priv & PRIV.NORMAL) === 0) {
        throw Errors.Conflict("Remova o banimento antes de mudar o cargo desta conta.");
    }

    await prisma.$transaction(async (tx) => {
        await tx.users.update({
            where: { id },
            data: {
                priv: input.is_admin ? PRIV.ADMIN : PRIV.NORMAL | PRIV.VERIFIED,
                is_admin: input.is_admin,
                is_dev: input.is_admin,
            },
        });
        await logAction(tx, requesterId, id, "web_admin", input.is_admin ? "virou admin" : "deixou de ser admin");
    });

    return done(
        requesterId,
        id,
        input.is_admin ? "Esta conta agora é admin." : "Esta conta não é mais admin.",
        await publishAccountChange(id, "privileges")
    );
};

export const deleteAccount = async (requesterId: number, id: number, input: DeleteAccountInput) => {
    const target = await authorize(requesterId, id, "delete");

    if (input.confirm_name !== target.name) {
        throw Errors.BadRequest("O nome digitado não confere com o da conta.");
    }

    const clan = await prisma.clans.findUnique({ where: { owner: id }, select: { tag: true } });
    if (clan) {
        throw Errors.Conflict(
            `Esta conta é dona do clã [${clan.tag}]. Desfaça o clã no jogo com !clan disband ${clan.tag} e tente de novo.`
        );
    }

    await prisma.$transaction(async (tx) => {
        // Estas tabelas não têm chave estrangeira para users: o cascade não chega nelas.
        await tx.ratings.deleteMany({ where: { userid: id } });
        await tx.favourites.deleteMany({ where: { userid: id } });
        await tx.ingame_logins.deleteMany({ where: { userid: id } });
        await tx.map_requests.deleteMany({ where: { player_id: id } });
        await tx.stats.deleteMany({ where: { id } });
        await tx.scores.deleteMany({ where: { userid: id } });
        await tx.users.delete({ where: { id } });
        // O registro fica em quem excluiu, porque os da conta somem com ela.
        await logAction(tx, requesterId, requesterId, "web_delete", `excluiu ${target.name} (id ${id})`);
    }, { timeout: 30_000 });

    removeAvatar(id);

    return {
        message: `A conta ${target.name} foi excluída.`,
        game_synced: await publishAccountChange(id, "deleted"),
    };
};
