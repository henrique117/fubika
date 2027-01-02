import { isAxiosError } from 'axios'
import { api } from './api'

export type AccountStatus = 'all' | 'active' | 'banned' | 'admin'

export interface AdminAccount {
    id: number
    name: string
    email: string
    country: string
    discord_id: string | null
    is_admin: boolean
    is_owner: boolean
    banned: boolean
    online: boolean
    /** Texto já formatado pela API. */
    last_activity: string
    created_at: string
    /** O que quem está logado pode fazer com esta conta. */
    can: {
        edit: boolean
        ban: boolean
        delete: boolean
        set_admin: boolean
    }
}

export interface AccountPage {
    accounts: AdminAccount[]
    total: number
    page: number
    pages: number
}

export interface AccountQuery {
    search: string
    status: AccountStatus
    page: number
}

export interface AccountResult {
    message: string
    /** false: a mudança foi salva, mas o servidor do jogo não foi avisado. */
    game_synced: boolean
    account: AdminAccount
}

export type DeletionResult = Omit<AccountResult, 'account'>

const BASE = '/admin/accounts'

export const listAccounts = async (query: AccountQuery, signal?: AbortSignal): Promise<AccountPage> => {
    const response = await api.get<AccountPage>(BASE, {
        params: { ...query, search: query.search || undefined },
        signal,
    })
    return response.data
}

export const getAccount = async (id: number, signal?: AbortSignal): Promise<AdminAccount> =>
    (await api.get<AdminAccount>(`${BASE}/${id}`, { signal })).data

export const updateAccount = async (id: number, changes: { name?: string; email?: string }): Promise<AccountResult> =>
    (await api.patch<AccountResult>(`${BASE}/${id}`, changes)).data

export const resetPassword = async (id: number, password: string): Promise<AccountResult> =>
    (await api.put<AccountResult>(`${BASE}/${id}/password`, { password })).data

export const uploadAvatar = async (id: number, image: File): Promise<AccountResult> => {
    const form = new FormData()
    form.append('avatar', image)
    return (await api.put<AccountResult>(`${BASE}/${id}/avatar`, form)).data
}

export const removeAvatar = async (id: number): Promise<AccountResult> =>
    (await api.delete<AccountResult>(`${BASE}/${id}/avatar`)).data

export const unlinkDiscord = async (id: number): Promise<AccountResult> =>
    (await api.delete<AccountResult>(`${BASE}/${id}/discord`)).data

export const setBanned = async (id: number, banned: boolean, reason?: string): Promise<AccountResult> =>
    (await api.put<AccountResult>(`${BASE}/${id}/ban`, { banned, reason: reason || undefined })).data

export const setAdmin = async (id: number, isAdmin: boolean): Promise<AccountResult> =>
    (await api.put<AccountResult>(`${BASE}/${id}/admin`, { is_admin: isAdmin })).data

export const deleteAccount = async (id: number, confirmName: string): Promise<DeletionResult> =>
    (await api.delete<DeletionResult>(`${BASE}/${id}`, { data: { confirm_name: confirmName } })).data

export const errorMessage = (error: unknown, fallback: string): string => {
    if (!isAxiosError(error)) return error instanceof Error ? error.message : fallback
    if (!error.response) return 'Não foi possível falar com o servidor. Verifique sua conexão.'

    const message = (error.response.data as { message?: string } | undefined)?.message
    // A validação da API vem como "body/name O nome..., body/name O nome...".
    return message?.replace(/(^|, )(?:body|params|querystring)(?:\/\S+)? /g, (_, start) => (start ? ' ' : '')) || fallback
}
