import { getPlayer, getRecentScores } from "../apiCalls"
import { LIMITS } from "../../constants"
import { playerErrorMessage, resolvePlayer } from "../../utils/playerTarget"

export interface RecentResult {
    success: boolean
    player?: any
    score?: any
    index?: number | null
    hasScores?: boolean
    error?: string
}

export async function executeRecent(username: string | null, userId: string, index: number | null): Promise<RecentResult> {
    try {
        if (index !== null && (!Number.isInteger(index) || index < 1 || index > LIMITS.recentScores)) {
            return {
                success: false,
                error: `Insira um index entre 1 e ${LIMITS.recentScores}!`
            }
        }

        const target = resolvePlayer(username, userId)
        const [player, scores] = await Promise.all([
            getPlayer(target),
            // Sem o limite a API devolve só 5 scores.
            getRecentScores(target, index ?? 1)
        ])

        const hasScores = !!scores && scores.length > 0

        if (!hasScores) {
            return {
                success: true,
                player,
                hasScores: false,
                index: index ?? 1
            }
        }

        const selectedIndex = index ?? 1
        const score = scores[selectedIndex - 1]

        if (!score && index !== null) {
            return {
                success: true,
                player,
                hasScores: false,
                index: selectedIndex
            }
        }

        return {
            success: true,
            player,
            score,
            index: selectedIndex,
            hasScores: true
        }
    } catch (error) {
        return {
            success: false,
            error: playerErrorMessage(error, username)
        }
    }
}
