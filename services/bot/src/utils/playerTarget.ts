import { ApiError, getErrorMessage } from "../services/errorHandler"

// <@123> do Discord ou {@user:123}, a forma como a menção chega à IA.
const MENTION = /^(?:<@!?(\d+)>|\{?@user:(\d+)\}?)$/

function mentionedId(username: string): string | undefined {
    const match = username.trim().match(MENTION)
    return match?.[1] ?? match?.[2]
}

/** O que enviar à API para achar o jogador: o nick, o Discord ID mencionado ou, sem nenhum, quem falou. */
export function resolvePlayer(username: string | null, authorId: string): string {
    if (!username?.trim()) return authorId

    return mentionedId(username) ?? username.trim().replace(/^@/, '')
}

export function playerErrorMessage(error: unknown, username: string | null): string {
    if (!(error instanceof ApiError) || error.status !== 404) return getErrorMessage(error)

    if (!username?.trim()) return 'Seu Discord não está vinculado a uma conta do Fubika. Use `/osu-link` para vincular!'
    if (mentionedId(username)) return 'Esse usuário não vinculou o Discord a uma conta do Fubika!'

    return `Player \`${username}\` não encontrado!`
}
