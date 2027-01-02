export interface Notice {
    kind: 'success' | 'warning' | 'error'
    text: string
}

/** Uma mudança pode ficar salva sem que o servidor do jogo tenha sido avisado. */
export const resultNotice = (result: { message: string; game_synced: boolean }): Notice =>
    result.game_synced
        ? { kind: 'success', text: result.message }
        : {
            kind: 'warning',
            text: `${result.message} O servidor do jogo não foi avisado, então a mudança pode demorar a aparecer para quem está jogando.`,
        }
