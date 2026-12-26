import { getBeatmap } from "../apiCalls"
import { beatmapErrorMessage, extractBeatmapId, INVALID_BEATMAP } from "../../utils/beatmapTarget"

export interface LeaderboardResult {
    success: boolean
    beatmap?: any
    error?: string
}

export async function executeLeaderboard(beatmapId: string | null): Promise<LeaderboardResult> {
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

        const beatmap = await getBeatmap(id)
        return {
            success: true,
            beatmap
        }
    } catch (error) {
        return {
            success: false,
            error: beatmapErrorMessage(error)
        }
    }
}
