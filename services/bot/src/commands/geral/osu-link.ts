import { executeOsuLinkInitiate } from "../../services/logic/osuLink.logic"
import { postCheckLink } from "../../services/apiCalls"
import { SlashCommandBuilder, ChatInputCommandInteraction, MessageFlags, Message, Collection, GuildMember, TextChannel } from "discord.js"
import { defaultEmbedBuilder, sendDm } from "../../utils/utils.export"
import { GUILD_CONFIG } from "../../constants"
import { ApiError, getErrorMessage } from "../../services/errorHandler"

export default {
    data: new SlashCommandBuilder()
        .setName('osu-link')
        .setDescription('Vincula seu discord a uma conta do servidor')
        .addStringOption(option =>
            option.setName('nick')
                .setDescription('Nick do Fubika')
                .setRequired(true)
        ),

    isAdmin: false,
    isDestructive: false,

    async execute(interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })

        try {

            const insertedNick = interaction.options.getString('nick', true)
            const result = await executeOsuLinkInitiate(interaction.user.id, insertedNick)

            if (!result.success) {
                await interaction.followUp({
                    ephemeral: true,
                    content: result.error || 'Erro ao iniciar vinculação'
                })
                return
            }

            const dmChannel = await interaction.user.createDM()

            if (!await sendDm(interaction.user, { content: '**Insira seu código:**' })) {
                const closedDmEmbed = await defaultEmbedBuilder('Não consegui te enviar DM. Libere as mensagens diretas deste servidor e use o comando novamente!')
                await interaction.followUp({ ephemeral: true, embeds: [closedDmEmbed] })
                return
            }

            const followUpEmbed = await defaultEmbedBuilder(result.message + '\nEnvie-o em minha DM para concluir a vinculação!')

            await interaction.followUp({
                ephemeral: true,
                embeds: [followUpEmbed]
            })

            
            let tries = 0
            const maxTries = 3
            let sucess = false
            let loadingMsg: Message | null = null

            while (tries < maxTries && !sucess) {

                try {
                    const filter = (m: Message) => m.author.id === interaction.user.id
                    const collected = await dmChannel.awaitMessages({
                        filter,
                        max: 1,
                        time: 60_000,
                        errors: ['time']
                    })

                    const userMessage = collected.first()
                    if (!userMessage) return

                    const userInput = userMessage.content.trim()

                    loadingMsg = await dmChannel.send('🔄 Verificando código...')

                    await postCheckLink(interaction.user.id, userInput)

                    sucess = true
                    await loadingMsg.delete()
                    await dmChannel.send('✅ **Conta vinculada com sucesso!**')

                } catch (error) {
                    tries++

                    if (loadingMsg)
                        await loadingMsg.delete().catch(() => { })

                    // awaitMessages rejeita com a Collection vazia quando o tempo acaba.
                    if (error instanceof Collection) {
                        await dmChannel.send('⏰ **Tempo esgotado**\nUse o comando no servidor novamente.')
                        return
                    }

                    // Só o 400 é código errado: nos outros casos, digitar de novo não resolve.
                    if (!(error instanceof ApiError) || error.status !== 400) {
                        await dmChannel.send(`❌ **Não foi possível concluir a vinculação:** ${getErrorMessage(error)}\nUse o comando no servidor novamente.`)
                        return
                    }

                    if (tries === maxTries) {
                        await dmChannel.send('❌ **Código incorreto.** Você excedeu o número máximo de tentativas!\nUse o comando no servidor novamente.')
                        return
                    }

                    await dmChannel.send(`⚠️ ${error.message} (Tentativa ${tries}/${maxTries})\n\nTente novamente:`)
                }
            }

            // Lógica para dar cargo verificado e notificar #verificados
            if (sucess) {
                // A conta já está vinculada: uma falha daqui em diante só vai para o log.
                try {
                    const guild = await interaction.client.guilds.fetch(GUILD_CONFIG.guild_id)
                    const member = await guild.members.fetch(interaction.user.id) as GuildMember
                    const channel = await interaction.client.channels.fetch(GUILD_CONFIG.channels.fubas_logs) as TextChannel

                    if (member)
                        await member.roles.add(GUILD_CONFIG.roles.verificado)

                    if (channel) {
                        await channel.send({
                            content: `${member} verificou com \`${insertedNick}\``,
                        })
                    }

                } catch (error) {
                    console.error("[osu-link] Erro ao processar cargo/log de verificação:", error)
                }
            }

        } catch (error) {
            const embed = await defaultEmbedBuilder(getErrorMessage(error))

            await interaction.followUp({
                ephemeral: true,
                embeds: [embed]
            })
        }
    }
}
