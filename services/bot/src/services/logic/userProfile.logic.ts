import { getPlayer } from "../apiCalls"
import { playerErrorMessage, resolvePlayer } from "../../utils/playerTarget"

export interface UserProfileResult {
    success: boolean
    player?: any
    error?: string
}

export async function executeUserProfile(username: string | null, userId: string): Promise<UserProfileResult> {
    try {
        const player = await getPlayer(resolvePlayer(username, userId))
        return {
            success: true,
            player
        }
    } catch (error) {
        return {
            success: false,
            error: playerErrorMessage(error, username)
        }
    }
}
