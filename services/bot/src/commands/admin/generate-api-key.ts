import { executeGenerateApiKey } from "../../services/logic/generateApiKey.logic"
import { SlashCommandBuilder, ChatInputCommandInteraction, MessageFlags } from "discord.js"
import { defaultEmbedBuilder, sendDm } from "../../utils/utils.export"
import { getErrorMessage } from "../../services/errorHandler"

export default {
    data: new SlashCommandBuilder()
        .setName('generate-api-key')
        .setDescription('Gera uma chave para a api do server do Fubika')
        .addStringOption(option => 
            option.setName('application-name')
            .setDescription('Nome da aplicação')
            .setMinLength(3)
            .setRequired(true)
        ),

    isAdmin: true,
    isDestructive: false,

    async execute(interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
        
        try{
            const application_name = interaction.options.getString('application-name', true)
            const result = await executeGenerateApiKey(interaction.user.id, application_name)

            if (!result.success) {
                await interaction.followUp(result.error || 'Erro ao gerar API key')
                return
            }

            const dmEmbed = await defaultEmbedBuilder(`▸**Api key:** ||**${result.key}**||`)
            dmEmbed.setFooter({ text: 'Não compartilhe ela com outras pessoas!'})

            // A chave já foi criada: sem DM aberta, ela sai aqui mesmo, só para quem pediu.
            if (!await sendDm(interaction.user, { embeds: [dmEmbed] })) {
                await interaction.followUp({ ephemeral: true, embeds: [dmEmbed] })
                return
            }

            const followUpEmbed = await defaultEmbedBuilder('A api key gerada foi enviada para sua DM!')
            await interaction.followUp({
                ephemeral: true,
                embeds: [followUpEmbed]
            })

        }catch(error){
            await interaction.followUp(getErrorMessage(error))
        }
    }
}
