import React, { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { WrapperComponent } from '../../components/components.export'
import { errorMessage, listAccounts, type AccountPage, type AccountStatus } from '../../services/admin'
import Avatar from './avatar'
import type { Notice } from './notice'
import style from './style.module.css'

const FILTERS: { id: AccountStatus; label: string }[] = [
    { id: 'all', label: 'Todas' },
    { id: 'active', label: 'Ativas' },
    { id: 'banned', label: 'Banidas' },
    { id: 'admin', label: 'Admins' },
]

const SEARCH_DELAY_MS = 350

const AdminAccounts: React.FC = () => {
    // Busca, filtro e página ficam na URL: voltar de uma conta mantém a lista.
    const [params, setParams] = useSearchParams()
    const search = params.get('busca') ?? ''
    const status = FILTERS.find((f) => f.id === params.get('filtro'))?.id ?? 'all'
    const page = Math.max(1, Math.floor(Number(params.get('pagina'))) || 1)

    // Aviso deixado pela tela da conta depois de uma exclusão.
    const notice = (useLocation().state as { notice?: Notice } | null)?.notice

    const [typed, setTyped] = useState(search)
    const [result, setResult] = useState<AccountPage | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [attempt, setAttempt] = useState(0)

    const changeParams = (changes: Record<string, string>) => {
        setParams((current) => {
            const next = new URLSearchParams(current)
            Object.entries(changes).forEach(([key, value]) => {
                if (value) next.set(key, value)
                else next.delete(key)
            })
            return next
        }, { replace: true })
    }

    useEffect(() => {
        const term = typed.trim()
        if (term === search) return

        const timer = window.setTimeout(() => {
            setParams((current) => {
                const next = new URLSearchParams(current)
                if (term) next.set('busca', term)
                else next.delete('busca')
                next.delete('pagina')
                return next
            }, { replace: true })
        }, SEARCH_DELAY_MS)

        return () => window.clearTimeout(timer)
    }, [typed, search, setParams])

    useEffect(() => {
        const controller = new AbortController()

        const load = async () => {
            setLoading(true)
            setError('')
            try {
                setResult(await listAccounts({ search, status, page }, controller.signal))
            } catch (err) {
                if (controller.signal.aborted) return
                setError(errorMessage(err, 'Não foi possível carregar as contas.'))
            } finally {
                if (!controller.signal.aborted) setLoading(false)
            }
        }

        load()
        return () => controller.abort()
    }, [search, status, page, attempt])

    const pages = Math.max(1, result?.pages ?? 1)
    const accounts = result?.accounts ?? []

    const goToPage = (next: number) => changeParams({ pagina: next > 1 ? String(next) : '' })

    return (
        <WrapperComponent>
            <div className={style.pageWrapper}>
                <div className={style.container}>
                    <div className={style.filters} role="group" aria-label="Situação da conta">
                        {FILTERS.map((option) => (
                            <button
                                key={option.id}
                                type="button"
                                aria-pressed={status === option.id}
                                className={`${style.filterBtn} ${status === option.id ? style.activeFilter : ''}`}
                                onClick={() => changeParams({ filtro: option.id === 'all' ? '' : option.id, pagina: '' })}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>

                    <div className={style.card}>
                        <Link to="/" className={style.backButton} aria-label="Voltar">
                            <img src="/arrow_icon.svg" alt="" />
                        </Link>

                        <h2 className={style.title}>Contas</h2>

                        <div className={style.toolbar}>
                            <input
                                type="search"
                                className={style.input}
                                placeholder="Buscar por nome, e-mail ou ID"
                                aria-label="Buscar contas"
                                value={typed}
                                onChange={(e) => setTyped(e.target.value)}
                            />
                            <span className={style.muted} aria-live="polite">
                                {result && !error
                                    ? `${result.total.toLocaleString('pt-BR')} ${result.total === 1 ? 'conta' : 'contas'}`
                                    : ''}
                            </span>
                        </div>

                        {notice && <p role="status" className={style[notice.kind]}>{notice.text}</p>}

                        {error ? (
                            <div className={style.message} role="alert">
                                <p>{error}</p>
                                <button type="button" className={style.secondaryBtn} onClick={() => setAttempt((n) => n + 1)}>
                                    Tentar de novo
                                </button>
                            </div>
                        ) : !result ? (
                            <p className={style.message}>Carregando contas...</p>
                        ) : accounts.length === 0 ? (
                            <p className={style.message}>Nenhuma conta encontrada.</p>
                        ) : (
                            <ul className={style.rows} aria-busy={loading}>
                                {accounts.map((account) => (
                                    <li key={account.id}>
                                        <Link
                                            to={`/admin/contas/${account.id}`}
                                            state={{ list: params.toString() }}
                                            className={style.row}
                                        >
                                            <span className={style.rowId}>#{account.id}</span>
                                            <Avatar userId={account.id} className={style.rowAvatar} />
                                            <span className={style.rowIdentity}>
                                                <span className={style.rowName}>{account.name}</span>
                                                <span className={style.rowEmail}>{account.email}</span>
                                            </span>
                                            <span className={style.rowBadges}>
                                                {account.is_admin && <span className={style.badgeAdmin}>{account.is_owner ? 'Dono' : 'Admin'}</span>}
                                                {account.online && <span className={style.badgeActive}>Online</span>}
                                                {account.banned && <span className={style.badgeBanned}>Banida</span>}
                                            </span>
                                            <span className={style.rowActivity}>
                                                <span className={style.rowLabel}>Último acesso</span>
                                                <span>{account.last_activity}</span>
                                            </span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        )}

                        <nav className={style.pagination} aria-label="Páginas">
                            <button
                                type="button"
                                className={style.arrow}
                                aria-label="Página anterior"
                                disabled={page <= 1}
                                onClick={() => goToPage(Math.min(page - 1, pages))}
                            >
                                <img src="/arrow_pagination.svg" alt="" />
                            </button>
                            <span className={style.muted}>Página {page} de {pages}</span>
                            <button
                                type="button"
                                className={style.arrow}
                                aria-label="Próxima página"
                                disabled={page >= pages}
                                onClick={() => goToPage(page + 1)}
                            >
                                <img src="/arrow_pagination.svg" alt="" className={style.flipped} />
                            </button>
                        </nav>
                    </div>
                </div>
            </div>
        </WrapperComponent>
    )
}

export default AdminAccounts
