import { AttachmentBuilder } from 'discord.js'
import {
    userProfileTool,
    executeUserProfileTool
} from './userProfile.tool'
import {
    leaderboardTool,
    executeLeaderboardTool
} from './leaderboard.tool'
import {
    rankingTool,
    executeRankingTool
} from './ranking.tool'
import {
    recentTool,
    executeRecentTool
} from './recentScores.tool'
import {
    topScoresTool,
    executeTopScoresTool
} from './topScores.tool'
import {
    compareTool,
    executeCompareTool
} from './compareScores.tool'
import {
    helpTool,
    executeHelpTool
} from './help.tool'




export const allTools = [
    userProfileTool,
    leaderboardTool,
    rankingTool,
    recentTool,
    topScoresTool,
    compareTool,
    helpTool,
]




type ToolExecutor = (userId: string, params: any) => Promise<ToolResult>

export interface ToolResult {
    success: boolean
    embed?: any
    embeds?: any[]
    files?: AttachmentBuilder[]
    message?: string
    error?: string
}

const toolExecutors: Record<string, ToolExecutor> = {
    user_profile: executeUserProfileTool,
    leaderboard: executeLeaderboardTool,
    ranking: executeRankingTool,
    recent_scores: executeRecentTool,
    top_scores: executeTopScoresTool,
    compare_scores: executeCompareTool,
    help: executeHelpTool,
}

export async function executeTool(
    toolName: string,
    params: any,
    userId: string
): Promise<ToolResult> {
    const executor = toolExecutors[toolName]

    if (!executor) {
        return {
            success: false,
            error: `Tool desconhecida: ${toolName}`
        }
    }

    // Sem argumentos o modelo pode mandar null no lugar de {}.
    return await executor(userId, params ?? {})
}
