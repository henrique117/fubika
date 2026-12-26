import osuApiClient from "./axiosClient"
import getApiErrorMessage from "./errorHandler"
import { IBeatmap, IPlayer, IScore } from "../interfaces/interfaces.export"
import FormData from "form-data"

export async function getPlayer(id: string): Promise<IPlayer> {

    try {
        const response = await osuApiClient.get(`user/${encodeURIComponent(id)}`)

        return response.data

    } catch (error) {
        const message = getApiErrorMessage(error)

        console.log("Erro no getPlayer:", message)
        throw new Error(message)
    }
}

export async function getRecentScores(id: string): Promise<Array<IScore>> {

    try {
        const response = await osuApiClient.get(`user/${encodeURIComponent(id)}/recent`)

        return response.data

    } catch (error) {
        const message = getApiErrorMessage(error)

        console.log("Erro no getRecentScore:", message)
        throw new Error(message)
    }
}

export async function getBeatmap(id: string): Promise<IBeatmap> {

    try {
        const response = await osuApiClient.get(`beatmap/${encodeURIComponent(id)}`)

        return response.data

    } catch (error) {
        const message = getApiErrorMessage(error)

        console.log("Erro no getBeatmap:", message)
        throw new Error(message)
    }
}

export async function getGlobalRanking(mode: number): Promise<Array<IPlayer>> {

    try {
        const response = await osuApiClient.get(`ranking/global?mode=${mode}`)

        return response.data

    } catch (error) {
        const message = getApiErrorMessage(error)

        console.log("Erro no getGlobalRanking:", message)
        throw new Error(message)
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
        const message = getApiErrorMessage(error)

        console.log("Erro no CreateLink:", message)
        throw new Error(message)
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
        const message = getApiErrorMessage(error)

        console.log("Erro no CheckLink:", message)
        throw new Error(message)
    }
}

export async function postCreateInvite(id: string) {

    try {
        const response = await osuApiClient.post(`invite/create`, { id: id })

        return response.data

    } catch (error) {
        const message = getApiErrorMessage(error)

        console.log("Erro no CreateInvite:", message)
        throw new Error(message)
    }
}

export async function postChangeAvatar(id: string, buffer: Buffer) {

    try {
        const form: FormData = new FormData()
        form.append('discord_id', id)
        form.append('avatar', buffer, { filename: `avatar_${id}.png` })

        const response = await osuApiClient.post(`user/avatar`, form, {
            timeout: 10000,
            headers: { ...form.getHeaders() }
        })

        return response.data

    } catch (error) {
        const message = getApiErrorMessage(error)

        console.log("Erro no postChangeAvatar:", message)
        throw new Error(message)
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
        const message = getApiErrorMessage(error)

        console.log("Erro no postGenerateApiKey:", message)
        throw new Error(message)
    }
}
