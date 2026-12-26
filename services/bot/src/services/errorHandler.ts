import axios from "axios"

/** Falha numa chamada à API do Fubika. A mensagem já pode ser mostrada a quem usou o comando. */
export class ApiError extends Error {
    // undefined = a API nem respondeu.
    readonly status: number | undefined

    constructor(message: string, status?: number) {
        super(message)
        this.name = 'ApiError'
        this.status = status
    }
}

export function toApiError(error: unknown): ApiError {

    if (axios.isAxiosError(error)) {

        if (error.response) {
            const { status, data } = error.response

            // A credencial recusada é a do bot, não a de quem usou o comando.
            if (status === 401) {
                console.error('[API] A API recusou a chave do bot. Confira se API_KEY é a mesma no bot e na API.')
                return new ApiError('O bot está sem acesso à API do Fubika. Avise um administrador do servidor.', status)
            }

            // A API manda a explicação em `message`; `error` é só o nome do status ("Not Found").
            return new ApiError(data?.message || data?.error || `Erro do servidor (Status ${status})`, status)
        }

        if (error.request) { // Sem resposta
            return new ApiError("Não foi possível conectar ao servidor (Timeout ou erro de rede).")
        }
    }

    return new ApiError(getErrorMessage(error))
}

export function getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}
