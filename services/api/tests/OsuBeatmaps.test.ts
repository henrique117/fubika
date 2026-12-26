import { describe, it, expect, vi } from 'vitest'

vi.mock('../src/utils/axios', () => ({ default: { get: vi.fn() } }))

import osuApiClient from '../src/utils/axios'
import { fetchOsuBeatmaps } from '../src/utils/osuBeatmaps'

const idsDaUrl = (url: string) => [...url.matchAll(/ids\[\]=(\d+)/g)].map(m => Number(m[1]))

describe('fetchOsuBeatmaps', () => {
    it('agrupa 200 mapas em 4 requisições, sem repetir ids', async () => {
        vi.mocked(osuApiClient.get).mockImplementation((async (url: string) =>
            ({ data: { beatmaps: idsDaUrl(url).map(id => ({ id })) } })) as any)

        const ids = Array.from({ length: 200 }, (_, i) => i + 1)
        const mapas = await fetchOsuBeatmaps([...ids, 1, 2])

        expect(osuApiClient.get).toHaveBeenCalledTimes(4)
        expect(mapas.size).toBe(200)
    })

    it('um lote que falha não derruba os outros', async () => {
        vi.mocked(osuApiClient.get).mockImplementation((async (url: string) => {
            const ids = idsDaUrl(url)
            if (ids.includes(1)) throw new Error('fora do ar')
            return { data: { beatmaps: ids.map(id => ({ id })) } }
        }) as any)

        const mapas = await fetchOsuBeatmaps(Array.from({ length: 60 }, (_, i) => i + 1))

        expect([...mapas.keys()]).toEqual([51, 52, 53, 54, 55, 56, 57, 58, 59, 60])
    })

    it('sem mapas não chama o osu!', async () => {
        expect((await fetchOsuBeatmaps([])).size).toBe(0)
        expect(osuApiClient.get).not.toHaveBeenCalled()
    })
})
