import { getBeatmap, getPlayer } from "../apiCalls"
import { getErrorMessage } from "../errorHandler"
import { beatmapErrorMessage, extractBeatmapId, INVALID_BEATMAP } from "../../utils/beatmapTarget"
import { playerErrorMessage, resolvePlayer } from "../../utils/playerTarget"

export interface CompareResult {
    success: boolean
    beatmap?: any
    player?: any
    error?: string
}

export async function executeCompare(beatmapId: string | null, username: string | null, userId: string): Promise<CompareResult> {
    try {
        if (!beatmapId) {
            return {
                success: false,
                error: 'Beatmap ID is required'
            }
        }

        const id = extractBeatmapId(beatmapId)
        if (!id) {
            return {
                success: false,
                error: INVALID_BEATMAP
            }
        }

        // Cada chamada explica o próprio erro: um 404 pode ser do player ou do mapa.
        const [player, beatmap] = await Promise.all([
            getPlayer(resolvePlayer(username, userId)).catch(error => {
                throw new Error(playerErrorMessage(error, username))
            }),
            getBeatmap(id).catch(error => {
                throw new Error(beatmapErrorMessage(error))
            })
        ])

        return {
            success: true,
            beatmap,
            player
        }
    } catch (error) {
        return {
            success: false,
            error: getErrorMessage(error)
        }
    }
}
