import { getPlayer } from "../apiCalls"
import { LIMITS } from "../../constants"
import { playerErrorMessage, resolvePlayer } from "../../utils/playerTarget"

export interface TopScoresResult {
    success: boolean
    player?: any
    index?: number | null
    hasScoreAtIndex?: boolean
    error?: string
}

export async function executeTopScores(username: string | null, userId: string, index: number | null): Promise<TopScoresResult> {
    try {
        if (index !== null && (!Number.isInteger(index) || index < 1 || index > LIMITS.topScores)) {
            return {
                success: false,
                error: `Insira um index entre 1 e ${LIMITS.topScores}!`
            }
        }

        const player = await getPlayer(resolvePlayer(username, userId))

        if (index !== null && !player.top_200) {
            return {
                success: false,
                error: "Scores data are missing"
            }
        }

        if (index !== null) {
            const score = player.top_200?.[index - 1]
            return {
                success: true,
                player,
                index,
                hasScoreAtIndex: !!score
            }
        }

        return {
            success: true,
            player,
            index: null,
            hasScoreAtIndex: !!player.top_200
        }
    } catch (error) {
        return {
            success: false,
            error: playerErrorMessage(error, username)
        }
    }
}
