import { REGEX } from "../constants"
import { ApiError, getErrorMessage } from "../services/errorHandler"

export const INVALID_BEATMAP = 'Link ou ID de beatmap inválido! Use o link de uma dificuldade ou o ID dela.'

/** Tira o ID da dificuldade de um link do osu!, de um link do Fubika ou do próprio ID. */
export function extractBeatmapId(input: string): string | null {
    const text = input.trim()

    if (REGEX.rawId.test(text)) return text

    return text.match(REGEX.osuUrl)?.[1] ?? text.match(REGEX.fubikaUrl)?.[1] ?? null
}

export function beatmapErrorMessage(error: unknown): string {
    return error instanceof ApiError && error.status === 404
        ? 'Beatmap não encontrado!'
        : getErrorMessage(error)
}
