const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' })

export const formatDate = (iso: string): string => {
    const date = new Date(iso)
    return Number.isNaN(date.getTime()) ? '—' : dateFormat.format(date)
}
