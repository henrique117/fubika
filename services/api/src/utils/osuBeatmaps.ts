import osuApiClient from "./axios";
import { logger } from "./logger";
import { OsuBeatmap, OsuBeatmapsListResponse } from "../interfaces/osuApi.interface";

/** Máximo de mapas que o osu! aceita em um único GET /beatmaps. */
const OSU_BEATMAPS_PER_REQUEST = 50;

/**
 * Busca vários mapas no osu! em lotes, em vez de uma requisição por mapa: os
 * termos da API pedem no máximo 60 por minuto, e um perfil tem até 200 scores.
 *
 * Um lote que falha só deixa os mapas dele de fora do resultado.
 */
export const fetchOsuBeatmaps = async (mapIds: number[]): Promise<Map<number, OsuBeatmap>> => {
    const uniqueIds = [...new Set(mapIds)];
    const chunks: number[][] = [];

    for (let i = 0; i < uniqueIds.length; i += OSU_BEATMAPS_PER_REQUEST) {
        chunks.push(uniqueIds.slice(i, i + OSU_BEATMAPS_PER_REQUEST));
    }

    const results = await Promise.all(
        chunks.map(async (chunk) => {
            try {
                const query = chunk.map((id) => `ids[]=${id}`).join("&");
                const response = await osuApiClient.get<OsuBeatmapsListResponse>(`/beatmaps?${query}`);
                return response.data?.beatmaps ?? [];
            } catch (err) {
                logger.error({ err }, "[osu! API] Falha ao buscar lote de mapas.");
                return [];
            }
        })
    );

    return new Map(results.flat().map((beatmap) => [beatmap.id, beatmap]));
};
