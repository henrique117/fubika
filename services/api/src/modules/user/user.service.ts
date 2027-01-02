import { Prisma, maps } from "@prisma/client";
import IPlayer from "../../interfaces/player.interface";
import IScore from "../../interfaces/score.interface";
import IBeatmap from "../../interfaces/beatmap.interface";
import { OsuBeatmap } from "../../interfaces/osuApi.interface";
import { ProfileScoreRow } from "../../interfaces/scoreRow.interface";
import { getModString } from "../../utils/getModString";
import { hashPassword, verifyPassword } from "../../utils/hash";
import prisma from "../../utils/prisma";
import osuApiClient from "../../utils/axios";
import { fetchOsuBeatmaps } from "../../utils/osuBeatmaps";
import { checkInvite, useInvite } from "../invite/invite.service";
import { CreateUserInput, DeleteUserInput, LoginUserInput, PostPfpInput, ScoreQueryInput, ScoreQueryModeInput } from "./user.schema";
import { ptBR } from "date-fns/locale";
import { formatDistance } from "date-fns";
import { calculateLevel } from "../../utils/level";
import path from "path";
import { randomUUID } from "crypto";
import type { MultipartFile } from "@fastify/multipart";
import { pipeline } from "stream/promises";
import fs from "fs";
import { AppError, Errors } from "../../utils/errorHandler";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";
import { publishAccountChange } from "../../utils/redis";
import { getRestrictedPrivs } from "../../utils/restrictedPrivs";
import {
    PRIV,
    GAME_MODES,
    MIN_PUBLIC_USER_ID,
    ONLINE_THRESHOLD_SECONDS,
} from "../../config/constants";

export const toSafeName = (name: string): string => {
    return name.trim().toLowerCase().replace(/ /g, "_");
};

export const getLastActivity = (unixTimestamp: number): string => {
    const now = Math.floor(Date.now() / 1000);
    const diff = now - unixTimestamp;

    if (diff < ONLINE_THRESHOLD_SECONDS) {
        return "Online";
    }

    const date = new Date(unixTimestamp * 1000);

    return formatDistance(date, new Date(), {
        addSuffix: true,
        locale: ptBR,
    });
};

const mapOsuApiDataToBeatmap = (data: OsuBeatmap): Omit<IBeatmap, "scores"> => {
    return {
        artist: data.artist || data.beatmapset?.artist || "Artista desconhecido",
        beatmap_id: data.id,
        beatmapset_id: data.beatmapset_id,
        beatmap_md5: data.checksum,
        title: data.beatmapset?.title || "Sem título",
        mode: data.mode,
        mode_int: data.mode_int,
        status: data.status,
        total_length: data.total_length,
        author_id: data.user_id,
        author_name: data.beatmapset?.creator || "Desconhecido",
        cover: data.beatmapset?.covers?.cover || "",
        thumbnail: data.beatmapset?.covers?.["list@2x"] || "",
        diff: data.version,
        star_rating: data.difficulty_rating,
        bpm: data.bpm,
        od: data.accuracy,
        ar: data.ar,
        cs: data.cs,
        hp: data.drain,
        max_combo: data.max_combo ?? 0,
        count_circles: data.count_circles,
        count_sliders: data.count_sliders,
        passcount: data.passcount,
        playcount: data.playcount,
    };
};

// Status dos mapas no banco do bancho, com os nomes que o osu! usa.
const MAP_STATUS_NAMES: Record<number, string> = {
    0: "pending", 2: "ranked", 3: "approved", 4: "qualified", 5: "loved",
};

const MODE_NAMES = ["osu", "taiko", "fruits", "mania"];

const mapLocalMapToBeatmap = (map: maps): Omit<IBeatmap, "scores"> => {
    const covers = `https://assets.ppy.sh/beatmaps/${map.set_id}/covers`;

    return {
        artist: map.artist,
        beatmap_id: map.id,
        beatmapset_id: map.set_id,
        beatmap_md5: map.md5,
        title: map.title,
        mode: MODE_NAMES[map.mode] ?? "osu",
        mode_int: map.mode,
        status: MAP_STATUS_NAMES[map.status] ?? "unknown",
        total_length: map.total_length,
        author_id: 0,
        author_name: map.creator,
        cover: `${covers}/cover.jpg`,
        thumbnail: `${covers}/list@2x.jpg`,
        diff: map.version,
        star_rating: map.diff,
        bpm: map.bpm,
        od: map.od,
        ar: map.ar,
        cs: map.cs,
        hp: map.hp,
        max_combo: map.max_combo,
        count_circles: 0,
        count_sliders: 0,
        passcount: map.passes,
        playcount: map.plays,
    };
};

const mapProfileScore = (
    row: ProfileScoreRow,
    osuBeatmap: OsuBeatmap | undefined,
    localMap: maps | undefined
): Omit<IScore, "player"> => {
    let beatmapData: Omit<IBeatmap, "scores">;

    if (osuBeatmap) {
        beatmapData = {
            ...mapOsuApiDataToBeatmap(osuBeatmap),
            beatmap_md5: osuBeatmap.checksum ?? row.map_md5,
            max_combo: osuBeatmap.max_combo ?? localMap?.max_combo ?? 0,
        };
    } else if (localMap) {
        beatmapData = mapLocalMapToBeatmap(localMap);
    } else {
        beatmapData = {
            artist: row.artist || "Artista Desconhecido",
            beatmap_id: row.map_id || 0,
            beatmapset_id: row.map_set_id || 0,
            beatmap_md5: row.map_md5,
            title: "Mapa não encontrado",
            mode: "osu",
            mode_int: 0,
            status: "unknown",
            total_length: 0,
            author_id: 0,
            author_name: "Desconhecido",
            cover: "",
            thumbnail: "",
            diff: "Unknown",
            star_rating: 0,
            bpm: 0,
            od: 0,
            ar: 0,
            cs: 0,
            hp: 0,
            max_combo: 0,
            count_circles: 0,
            count_sliders: 0,
            passcount: 0,
            playcount: 0,
        };
    }

    return {
        id: Number(row.score_id),
        score: Number(row.score_val),
        pp: row.score_pp || 0,
        acc: row.score_acc,
        max_combo: row.max_combo,
        mods_int: row.mods,
        mods: getModString(row.mods),
        n300: row.n300,
        n100: row.n100,
        n50: row.n50,
        nmiss: row.nmiss,
        grade: row.grade,
        perfect: Boolean(row.perfect),
        play_time: row.play_time,

        beatmap: beatmapData,
    };
};

const mapProfileScores = async (rows: ProfileScoreRow[]) => {
    const osuBeatmaps = await fetchOsuBeatmaps(rows.map((row) => row.map_id));

    // O osu! não devolve mapas apagados, e pode estar fora do ar: o que faltar vem
    // do nosso banco.
    const incompleteIds = rows
        .map((row) => row.map_id)
        .filter((id) => osuBeatmaps.get(id)?.max_combo == null);
    const localMaps = incompleteIds.length
        ? await prisma.maps.findMany({ where: { id: { in: incompleteIds } } })
        : [];
    const localMapsById = new Map(localMaps.map((map) => [map.id, map]));

    return rows.map((row) =>
        mapProfileScore(row, osuBeatmaps.get(row.map_id), localMapsById.get(row.map_id))
    );
};

export const getPlayerPlaycount = async (player_id: number): Promise<number> => {
    const playcount = await prisma.scores.count({
        where: { userid: player_id },
    });
    return playcount;
};

export const createUser = async (input: CreateUserInput) => {
    const { password, name, email, key } = input;
    const isValidKey = await checkInvite(key);

    if (!isValidKey) {
        throw Errors.BadRequest("O código de convite é inválido ou já foi utilizado.");
    }

    const safeName = toSafeName(name);
    const hash = await hashPassword(password);

    // Tudo ou nada: se o convite não puder ser consumido, a conta não é criada.
    const user = await prisma.$transaction(async (tx) => {
        const created = await tx.users.create({
            data: {
                name: name,
                email: email,
                pw_bcrypt: hash,
                safe_name: safeName,
                country: "br",
                priv: PRIV.NORMAL,
                creation_time: Math.floor(Date.now() / 1000),
                latest_activity: Math.floor(Date.now() / 1000),
            },
            select: { id: true, name: true, safe_name: true, email: true },
        });

        await useInvite({ code: key, id: created.id }, tx);
        await createUserStats(created.id, tx);

        return created;
    });

    return { user };
};

export const loginUser = async (input: LoginUserInput): Promise<IPlayer & { is_admin: boolean }> => {
    const { name, password } = input;
    const safeName = toSafeName(name);

    const user = await prisma.users.findUnique({
        where: { safe_name: safeName },
    });

    if (!user) {
        throw Errors.Unauthorized("Usuário ou senha inválidos.");
    }

    const isPasswordValid = await verifyPassword(password, user.pw_bcrypt);
    if (!isPasswordValid) {
        throw Errors.Unauthorized("Usuário ou senha inválidos.");
    }

    if ((user.priv & PRIV.NORMAL) === 0) {
        throw Errors.Forbidden("Esta conta está restrita ou banida.");
    }

    return { ...await getUserStats({ id: user.id }, 0), is_admin: user.is_admin };
};

export const isAdmin = async (id: number): Promise<boolean> => {
    const user = await prisma.users.findUnique({ where: { id }, select: { is_admin: true } });
    return user?.is_admin ?? false;
};

export const createUserStats = async (
    playerId: number,
    tx: Prisma.TransactionClient = prisma
): Promise<void> => {
    const statsData = GAME_MODES.map((mode) => ({
        id: playerId,
        mode: mode,
        tscore: 0, rscore: 0, pp: 0, acc: 0.0, plays: 0, playtime: 0, max_combo: 0,
        total_hits: 0, replay_views: 0, xh_count: 0, x_count: 0, sh_count: 0, s_count: 0, a_count: 0,
    }));

    await tx.stats.createMany({ data: statsData });
};

type UserFilter = { id: number } | { discord_id: string } | { safe_name: string };

export const getUserStats = async (filter: UserFilter, mode: number = 0): Promise<IPlayer> => {

    const user = await prisma.users.findUnique({
        where: filter as Prisma.usersWhereUniqueInput,
    });

    if (!user) throw Errors.NotFound("Usuário não encontrado.");
    if (user.id < MIN_PUBLIC_USER_ID) throw Errors.NotFound("Perfil indisponível.");

    const playerId = user.id;

    const stats = await prisma.stats.findUnique({
        where: {
            id_mode: { id: playerId, mode: mode },
        },
    });

    const userStats = stats || {
        pp: 0, acc: 0, tscore: 0n, rscore: 0n,
        max_combo: 0, playtime: 0,
        x_count: 0, xh_count: 0, s_count: 0, sh_count: 0, a_count: 0,
    };

    const rank = await prisma.stats.count({
        where: {
            mode: mode,
            pp: { gt: userStats.pp },
            user: { priv: { notIn: await getRestrictedPrivs() } },
        },
    }) + 1;

    const topScoresRaw = await prisma.$queryRaw<ProfileScoreRow[]>`
        SELECT
            s.id as score_id,
            s.score as score_val,
            s.pp as score_pp,
            s.acc as score_acc,
            s.max_combo, s.mods,
            s.n300, s.n100, s.n50, s.nmiss, s.grade, s.perfect,
            s.play_time, s.map_md5, s.mode, s.status,

            m.id as map_id,
            m.set_id as map_set_id,
            m.status

        FROM scores s
        INNER JOIN maps m ON s.map_md5 = m.md5
        WHERE
            s.userid = ${playerId}
            AND s.mode = ${mode}
            AND s.status = 2
            AND s.pp > 0
            AND m.status = 2
        ORDER BY s.pp DESC
        LIMIT 200;
    `;

    const totalScoreNumber = Number(userStats.tscore);

    const populatedScores = await mapProfileScores(topScoresRaw);

    return {
        id: user.id,
        name: user.name,
        safe_name: user.safe_name,
        pfp: `https://a.${env.domain}/${user.id}`,
        banner: `https://assets.ppy.sh/user-profile-covers/${user.id}.jpg`,

        rank: rank,
        pp: userStats.pp,
        acc: userStats.acc,

        playtime: userStats.playtime,
        playcount: await getPlayerPlaycount(user.id),
        max_combo: userStats.max_combo,
        total_score: totalScoreNumber,
        ranked_score: Number(userStats.rscore),

        level: calculateLevel(totalScoreNumber),

        ss_count: userStats.x_count,
        ssh_count: userStats.xh_count,
        s_count: userStats.s_count,
        sh_count: userStats.sh_count,
        a_count: userStats.a_count,

        last_activity: getLastActivity(user.latest_activity),

        top_200: populatedScores,
    };
};

export const getUserRecent = async (filter: UserFilter, input: ScoreQueryInput) => {
    const { mode, limit } = input;

    const user = await prisma.users.findUnique({ where: filter as Prisma.usersWhereUniqueInput });

    if (!user) throw Errors.NotFound("Usuário não encontrado.");
    if (user.id < MIN_PUBLIC_USER_ID) throw Errors.NotFound("Perfil indisponível.");

    const recentScoresRaw = await prisma.$queryRaw<ProfileScoreRow[]>`
        SELECT
            s.id as score_id,
            s.score as score_val,
            s.pp as score_pp,
            s.acc as score_acc,
            s.max_combo, s.mods,
            s.n300, s.n100, s.n50, s.nmiss, s.grade, s.perfect,
            s.play_time, s.map_md5, s.mode, s.status,

            m.id as map_id,
            m.set_id as map_set_id,
            m.title as map_title,
            m.version as map_version,
            m.creator as map_creator,
            m.diff as map_diff,
            m.status as map_status

        FROM scores s
        INNER JOIN maps m ON s.map_md5 = m.md5
        WHERE
            s.userid = ${user.id}
            AND s.mode = ${mode}
        ORDER BY s.play_time DESC
        LIMIT ${limit};
    `;

    const populatedScores = await mapProfileScores(recentScoresRaw);

    return populatedScores;
};


export const getUserRankHistory = async (filter: UserFilter, mode: number, days: number) => {
    const user = await prisma.users.findUnique({ where: filter as Prisma.usersWhereUniqueInput });

    if (!user) throw Errors.NotFound("Usuário não encontrado.");
    if (user.id < MIN_PUBLIC_USER_ID) throw Errors.NotFound("Perfil indisponível.");

    const dateLimit = new Date();
    dateLimit.setDate(dateLimit.getDate() - days);

    const history = await prisma.user_rank_history.findMany({
        where: {
            user_id: user.id,
            mode: mode,
            date: { gte: dateLimit },
        },
        orderBy: { date: "asc" },
        select: {
            date: true,
            rank: true,
            pp: true,
        },
    });

    return history;
};

export const getUserBestOnMap = async (filter: UserFilter, bmap_id: number, input: ScoreQueryModeInput) => {
    const { mode } = input;

    const user = await prisma.users.findUnique({ where: filter as Prisma.usersWhereUniqueInput });
    if (!user) throw Errors.NotFound("Usuário não encontrado.");

    let mapMd5 = "";

    const localMap = await prisma.maps.findFirst({
        where: { id: bmap_id },
        select: { md5: true },
    });

    if (localMap) {
        mapMd5 = localMap.md5;
    } else {
        try {
            const response = await osuApiClient.get<OsuBeatmap>(`/beatmaps/${bmap_id}`);
            if (response.data?.checksum) {
                mapMd5 = response.data.checksum;
            }
        } catch {
            logger.error("Erro ao buscar MD5 do mapa na API (silenciado para fallback).");
        }
    }

    if (!mapMd5) {
        return null;
    }

    const bestScoreRaw = await prisma.$queryRaw<ProfileScoreRow[]>`
        SELECT
            s.id as score_id,
            s.score as score_val,
            s.pp as score_pp,
            s.acc as score_acc,
            s.max_combo, s.mods,
            s.n300, s.n100, s.n50, s.nmiss, s.grade, s.perfect,
            s.play_time, s.map_md5, s.mode, s.status,

            ${bmap_id} as map_id,

            m.set_id as map_set_id,
            m.title as map_title,
            m.version as map_version,
            m.creator as map_creator,
            m.diff as map_diff,
            m.status as map_status,
            m.total_length as map_total_length,
            m.bpm as map_bpm,
            m.cs as map_cs, m.ar as map_ar, m.od as map_od, m.hp as map_hp,
            m.max_combo as map_max_combo

        FROM scores s
        LEFT JOIN maps m ON s.map_md5 = m.md5
        WHERE
            s.userid = ${user.id}
            AND s.map_md5 = ${mapMd5}
            AND s.mode = ${mode}
            AND s.status = 2
        ORDER BY s.pp DESC, s.score DESC
        LIMIT 1;
    `;

    if (!bestScoreRaw || bestScoreRaw.length === 0) {
        return null;
    }

    const [scoreWithoutPlayer] = await mapProfileScores(bestScoreRaw);

    return {
        ...scoreWithoutPlayer,
        player: {
            id: user.id,
            name: user.name,
            safe_name: user.safe_name,
            pfp: `https://a.${env.domain}/${user.id}`,
            rank: 0, pp: 0, acc: 0, a_count: 0, s_count: 0, ss_count: 0, sh_count: 0, ssh_count: 0,
            total_score: 0, ranked_score: 0, max_combo: 0, playtime: 0,
        },
    };
};


export const deleteUser = async (userId: number, input: DeleteUserInput): Promise<void> => {
    const user = await prisma.users.findUnique({ where: { id: userId } });

    if (!user) throw Errors.NotFound("Usuário não encontrado.");

    const isPasswordValid = await verifyPassword(input.password, user.pw_bcrypt);
    if (!isPasswordValid) throw Errors.Unauthorized("Senha incorreta.");

    await prisma.stats.deleteMany({ where: { id: userId } });
    await prisma.scores.deleteMany({ where: { userid: userId } });
    await prisma.users.delete({ where: { id: userId } });

    await publishAccountChange(userId, "deleted");
};

export const getUsersCount = async () => {
    const now = Math.floor(Date.now() / 1000);
    const onlineSince = now - ONLINE_THRESHOLD_SECONDS;

    const notRestricted = { notIn: await getRestrictedPrivs() };

    const usersCount = await prisma.users.count({
        where: {
            priv: notRestricted,
        },
    });

    const onlineCount = await prisma.users.count({
        where: {
            priv: notRestricted,
            latest_activity: {
                gte: onlineSince,
            },
        },
    });

    return {
        total_users: usersCount,
        online_users: onlineCount,
    };
};

const getAvatarDir = () => path.join(process.cwd(), ".data", "avatars");

export const saveAvatar = async (userId: number, image: MultipartFile): Promise<void> => {
    const avatarDir = getAvatarDir();

    if (!fs.existsSync(avatarDir)) {
        fs.mkdirSync(avatarDir, { recursive: true });
    }

    const fileName = `${userId}.png`;
    const avatarPath = path.join(avatarDir, fileName);

    // Grava à parte e só troca no fim: um envio que falha no meio não estraga a
    // foto que o jogador já tem.
    const tempPath = path.join(avatarDir, `.${userId}-${randomUUID()}.tmp`);

    try {
        await pipeline(
            image.file,
            fs.createWriteStream(tempPath)
        );

        if (image.file.truncated) throw new Error("Arquivo acima do limite");

        fs.renameSync(tempPath, avatarPath);

        const now = new Date();
        fs.utimesSync(avatarPath, now, now);
    } catch (err) {
        fs.rmSync(tempPath, { force: true });

        if (image.file.truncated) {
            const limitMb = env.upload.maxFileSizeBytes / 1_000_000;
            throw new AppError(`A imagem é muito grande. O limite é de ${limitMb} MB.`, 413);
        }

        logger.error({ err }, "Erro no processamento do avatar");
        throw Errors.Internal("Falha ao gravar a imagem de perfil no servidor.");
    }
};

/** Sem arquivo próprio, o Caddy serve o avatar padrão. */
export const removeAvatar = (userId: number): void => {
    // Mesmas extensões do try_files do Caddyfile.
    for (const ext of ["png", "jpg", "jpeg", "gif"]) {
        fs.rmSync(path.join(getAvatarDir(), `${userId}.${ext}`), { force: true });
    }
};

export const setUserPfp = async (data: PostPfpInput) => {
    const user = await prisma.users.findFirst({
        where: {
            discord_id: data.discord_id,
        },
    });

    if (!user) {
        throw Errors.NotFound("Usuário não encontrado ou não vinculado.");
    }

    await saveAvatar(user.id, data.avatar);
    await publishAccountChange(user.id, "avatar");

    return {
        id: user.id,
        name: user.name,
        avatar_url: `https://a.${env.domain}/${user.id}?v=${Date.now()}`,
    };
};
