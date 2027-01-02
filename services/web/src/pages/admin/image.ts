/** Limite da API para a foto de perfil. */
const MAX_BYTES = 2_000_000
const MAX_SIDE = 512

const READY_TYPES = ['image/png', 'image/jpeg']

/**
 * Deixa a imagem dentro do que a API aceita. Fotos de celular passam de 2 MB, e
 * formatos como WebP viram PNG. GIF vai como está, para não perder a animação.
 */
export const prepareAvatar = async (file: File): Promise<File> => {
    if (file.type === 'image/gif') {
        if (file.size > MAX_BYTES) throw new Error('O GIF é muito grande. O limite é de 2 MB.')
        return file
    }

    if (READY_TYPES.includes(file.type) && file.size <= MAX_BYTES) return file

    const bitmap = await createImageBitmap(file).catch(() => {
        throw new Error('Não foi possível ler esta imagem. Tente um arquivo PNG ou JPG.')
    })

    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()

    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9))
    if (!blob) throw new Error('Não foi possível reduzir esta imagem.')

    return new File([blob], type === 'image/jpeg' ? 'avatar.jpg' : 'avatar.png', { type })
}
