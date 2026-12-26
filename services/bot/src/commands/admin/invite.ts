import { executeSendInvite } from "../../services/logic/sendInvite.logic"
import { SlashCommandBuilder, ChatInputCommandInteraction, MessageFlags } from "discord.js"
import { defaultEmbedBuilder, sendDm } from "../../utils/utils.export"
import { getErrorMessage } from "../../services/errorHandler"

export default {
    data: new SlashCommandBuilder()
        .setName('invite')
        .setDescription('Cria um código de invite para o server do Fubika')
        .addUserOption(option => 
            option.setName('user')
            .setDescription('Usuário que receberá o invite')
            .setRequired(false)
        ),

    isAdmin: true,
    isDestructive: false,

    async execute(interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
        
        try{
            const result = await executeSendInvite(interaction.user.id)

            if (!result.success) {
                await interaction.followUp(result.error || 'Erro ao gerar invite')
                return
            }

            const inviteEmbed = await defaultEmbedBuilder(`▸**Chave de acesso:** ||**${result.code}**||`)
            
            const targetUser = interaction.options.getUser('user') ?? interaction.user
            const isSelf = targetUser.id === interaction.user.id

            // O convite já foi criado: sem DM aberta, ele volta para o admin em vez de se perder.
            if (!await sendDm(targetUser, { embeds: [inviteEmbed] })) {
                inviteEmbed.setFooter({
                    text: isSelf
                        ? 'Sua DM está fechada, então o código veio por aqui.'
                        : `Não consegui enviar DM para ${targetUser.tag}. Repasse o código!`
                })
                await interaction.followUp({ ephemeral: true, embeds: [inviteEmbed] })
                return
            }

            const followUpEmbed = await defaultEmbedBuilder(isSelf
                ? 'O código foi enviado para a sua DM!'
                : `O código foi enviado para a DM de \`${targetUser.tag}\`!`)

            await interaction.followUp({
                ephemeral: true,
                embeds: [followUpEmbed]
            })

        }catch(error){

            await interaction.followUp(getErrorMessage(error))
        }
    }
}
