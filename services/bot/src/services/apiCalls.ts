import osuApiClient from "./axiosClient"
import { toApiError } from "./errorHandler"
import { profileUrl } from "../constants"
import { IBeatmap, IPlayer, IScore } from "../interfaces/interfaces.export"
import FormData from "form-data"

export async function getPlayer(id: string): Promise<IPlayer> {

    try {
        const response = await osuApiClient.get(`user/${encodeURIComponent(id)}`)

        return { ...response.data, url: profileUrl(response.data.id) }

    } catch (error) {
        const apiError = toApiError(error)

        console.log("Erro no getPlayer:", apiError.message)
        throw apiError
    }
}

export async function getRecentScores(id: string, limit: number): Promise<Array<IScore>> {

    try {
        const response = await osuApiClient.get(`user/${encodeURIComponent(id)}/recent`, { params: { limit } })

        return response.data

    } catch (error) {
        const apiError = toApiError(error)

        console.log("Erro no getRecentScore:", apiError.message)
        throw apiError
    }
}

export async function getBeatmap(id: string): Promise<IBeatmap> {

    try {
        const response = await osuApiClient.get(`beatmap/${encodeURIComponent(id)}`)

        return response.data

    } catch (error) {
        const apiError = toApiError(error)

        console.log("Erro no getBeatmap:", apiError.message)
        throw apiError
    }
}

export async function getGlobalRanking(mode: number): Promise<Array<IPlayer>> {

    try {
        const response = await osuApiClient.get(`ranking/global?mode=${mode}`)

        return response.data

    } catch (error) {
        const apiError = toApiError(error)

        console.log("Erro no getGlobalRanking:", apiError.message)
        throw apiError
    }
}

export async function postCreateLink(id: string, name: string) {

    try {
        const response = await osuApiClient.post(`discord/createlink`, {
            discord_id: id,
            osu_name: name
        })

        return response.data

    } catch (error) {
        const apiError = toApiError(error)

        console.log("Erro no CreateLink:", apiError.message)
        throw apiError
    }
}

export async function postCheckLink(id: string, code: string) {

    try {
        const response = await osuApiClient.post(`discord/checklink`, {
            discord_id: id,
            code: code
        })

        return response.data

    } catch (error) {
        const apiError = toApiError(error)

        console.log("Erro no CheckLink:", apiError.message)
        throw apiError
    }
}

export async function postCreateInvite(id: string) {

    try {
        const response = await osuApiClient.post(`invite/create`, { id: id })

        return response.data

    } catch (error) {
        const apiError = toApiError(error)

        console.log("Erro no CreateInvite:", apiError.message)
        throw apiError
    }
}

export async function postChangeAvatar(id: string, buffer: Buffer, contentType: string) {

    try {
        const form: FormData = new FormData()
        form.append('discord_id', id)
        form.append('avatar', buffer, { filename: `avatar_${id}.png`, contentType })

        const response = await osuApiClient.post(`user/avatar`, form, {
            headers: { ...form.getHeaders() }
        })

        return response.data

    } catch (error) {
        const apiError = toApiError(error)

        console.log("Erro no postChangeAvatar:", apiError.message)
        throw apiError
    }
}

export async function postGenerateApiKey(id: string, application_name: string) {

    try {
        const response = await osuApiClient.post(`key`, {
            id_req: id,
            id_target: id,
            name: application_name
        })

        return response.data

    } catch (error) {
        const apiError = toApiError(error)

        console.log("Erro no postGenerateApiKey:", apiError.message)
        throw apiError
    }
}
