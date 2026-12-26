import { postCreateLink } from "../apiCalls"
import { ApiError, getErrorMessage } from "../errorHandler"

export interface OsuLinkResult {
    success: boolean
    message?: string
    error?: string
}

export async function executeOsuLinkInitiate(userId: string, nick: string): Promise<OsuLinkResult> {
    try {
        const { message } = await postCreateLink(userId, nick.trim())
        return {
            success: true,
            message
        }
    } catch (error) {
        return {
            success: false,
            error: error instanceof ApiError && error.status === 404
                ? `Usuário \`${nick}\` não encontrado!`
                : getErrorMessage(error)
        }
    }
}
