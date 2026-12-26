import { postChangeAvatar } from "../apiCalls"
import axios from "axios"
import { getErrorMessage } from "../errorHandler"
import { LIMITS } from "../../constants"

export interface ChangeAvatarResult {
    success: boolean
    error?: string
}

export async function executeChangeAvatar(userId: string, imageUrl: string, contentType: string): Promise<ChangeAvatarResult> {

    let image: Buffer
    try {
        const response = await axios.get(imageUrl, {
            responseType: 'arraybuffer',
            timeout: 10000,
            maxContentLength: LIMITS.avatarBytes
        })
        image = Buffer.from(response.data)
    } catch (error) {
        console.error('[Avatar] Falha ao baixar a imagem do Discord:', getErrorMessage(error))
        return {
            success: false,
            error: 'Não consegui baixar a imagem do Discord. Tente novamente!'
        }
    }

    try {
        await postChangeAvatar(userId, image, contentType)
        return { success: true }
    } catch (error) {
        return {
            success: false,
            error: `Falha ao atualizar avatar: **${getErrorMessage(error)}**`
        }
    }
}
