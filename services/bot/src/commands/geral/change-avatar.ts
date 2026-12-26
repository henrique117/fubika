import { executeChangeAvatar } from "../../services/logic/changeAvatar.logic"
import { SlashCommandBuilder, ChatInputCommandInteraction, Attachment, MessageFlags } from "discord.js"
import { defaultEmbedBuilder, changeAvatarEmbedBuilder } from "../../utils/utils.export"
import { LIMITS } from "../../constants"

export default {
    data: new SlashCommandBuilder()
        .setName('change-avatar')
        .setDescription('Atualiza a sua foto de perfil no servidor de osu!')
        .addAttachmentOption(option =>
            option.setName('imagem')
                .setDescription('A nova imagem para o seu perfil (PNG/JPG)')
                .setRequired(true)
        ),

    isAdmin: false,
    isDestructive: false,

    async execute(interaction: ChatInputCommandInteraction): Promise<void> {
        await interaction.deferReply({ flags: [MessageFlags.Ephemeral] })

        const attachment = interaction.options.getAttachment('imagem') as Attachment

        if (!attachment.contentType?.startsWith('image/')) {
            const embed = await defaultEmbedBuilder('O arquivo enviado não é uma imagem válida!')
            await interaction.editReply({ embeds: [embed] })
            return
        }

        if (attachment.size > LIMITS.avatarBytes) {
            const embed = await defaultEmbedBuilder(`A imagem é muito grande! O limite é de **2MB**. (A sua tem ${(attachment.size / 1_000_000).toFixed(2)}MB)`)
            await interaction.editReply({ embeds: [embed] })
            return
        }

        const result = await executeChangeAvatar(interaction.user.id, attachment.url, attachment.contentType)

        if (!result.success) {
            const embed = await defaultEmbedBuilder(result.error || 'Erro ao atualizar avatar')
            await interaction.editReply({ embeds: [embed] })
            return
        }

        const successEmbed = await changeAvatarEmbedBuilder(attachment)
        await interaction.editReply({ embeds: [successEmbed] })
    },
}
