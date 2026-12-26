import axios from "axios"
import { AttachmentBuilder } from "discord.js"
import { IPlayer } from "../../interfaces/interfaces.export"

const FILE_NAME = 'profile.png'

/**
 * Baixa a foto do jogador para anexar ao embed. Se ela não vier, o embed sai sem
 * foto: passar a URL direto ao discord.js faria a resposta inteira falhar.
 */
export default async function avatarAttachment(player: IPlayer): Promise<{ thumbnail: string | null, files: AttachmentBuilder[] }> {
    try {
        const response = await axios.get(player.pfp, { responseType: 'arraybuffer', timeout: 5000 })

        return {
            thumbnail: `attachment://${FILE_NAME}`,
            files: [new AttachmentBuilder(Buffer.from(response.data), { name: FILE_NAME })]
        }
    } catch (error) {
        console.warn(`[Avatar] Não foi possível baixar ${player.pfp}:`, error instanceof Error ? error.message : error)
        return { thumbnail: null, files: [] }
    }
}
