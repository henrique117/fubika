import React, { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ConfirmDialogComponent, WrapperComponent } from '../../../components/components.export'
import {
    deleteAccount, errorMessage, getAccount, removeAvatar, resetPassword, setAdmin,
    setBanned, unlinkDiscord, updateAccount, uploadAvatar, type AccountResult, type AdminAccount,
} from '../../../services/admin'
import Avatar from '../avatar'
import { formatDate } from '../format'
import { prepareAvatar } from '../image'
import { resultNotice, type Notice } from '../notice'
import style from '../style.module.css'

type Confirmation = 'ban' | 'unban' | 'promote' | 'demote' | 'removeAvatar' | 'unlinkDiscord' | 'delete'

const MIN_PASSWORD_LENGTH = 6

const AdminAccountPage: React.FC = () => {
    const accountId = Number(useParams<{ id: string }>().id)
    // A key zera formulários e avisos ao ir de uma conta para outra.
    return <AccountEditor key={accountId} accountId={accountId} />
}

const AccountEditor: React.FC<{ accountId: number }> = ({ accountId }) => {
    const navigate = useNavigate()
    const location = useLocation()

    const [account, setAccount] = useState<AdminAccount | null>(null)
    const [loadError, setLoadError] = useState('')
    const [notice, setNotice] = useState<Notice | null>(null)
    const [busy, setBusy] = useState(false)

    const [name, setName] = useState('')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')

    const fileInput = useRef<HTMLInputElement>(null)
    const [file, setFile] = useState<File | null>(null)
    const [preview, setPreview] = useState('')
    const [avatarVersion, setAvatarVersion] = useState(() => Date.now())

    const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
    const [banReason, setBanReason] = useState('')
    const [confirmError, setConfirmError] = useState('')

    const listSearch = (location.state as { list?: string } | null)?.list
    const listPath = listSearch ? `/admin?${listSearch}` : '/admin'

    const showAccount = (data: AdminAccount) => {
        setAccount(data)
        setName(data.name)
        setEmail(data.email)
    }

    useEffect(() => {
        const controller = new AbortController()

        const load = async () => {
            try {
                showAccount(await getAccount(accountId, controller.signal))
            } catch (err) {
                if (controller.signal.aborted) return
                setLoadError(errorMessage(err, 'Não foi possível carregar a conta.'))
            }
        }

        load()
        return () => controller.abort()
    }, [accountId])

    useEffect(() => {
        if (!preview) return
        return () => URL.revokeObjectURL(preview)
    }, [preview])

    const chooseFile = (chosen: File | null) => {
        setFile(chosen)
        setPreview(chosen ? URL.createObjectURL(chosen) : '')
        if (!chosen && fileInput.current) fileInput.current.value = ''
    }

    const run = async (action: () => Promise<AccountResult>, failure: string) => {
        setBusy(true)
        setNotice(null)
        try {
            const result = await action()
            showAccount(result.account)
            setNotice(resultNotice(result))
        } catch (err) {
            setNotice({ kind: 'error', text: errorMessage(err, failure) })
        } finally {
            setBusy(false)
        }
    }

    if (!account) {
        return (
            <WrapperComponent>
                <div className={style.pageWrapper}>
                    <div className={style.container}>
                        <div className={style.card}>
                            <Link to={listPath} className={style.backButton} aria-label="Voltar para as contas">
                                <img src="/arrow_icon.svg" alt="" />
                            </Link>
                            <h2 className={style.title}>Conta</h2>
                            <p className={style.message} role={loadError ? 'alert' : undefined}>
                                {loadError || 'Carregando conta...'}
                            </p>
                        </div>
                    </div>
                </div>
            </WrapperComponent>
        )
    }

    const { can } = account
    const changes = {
        ...(name.trim() !== account.name && { name: name.trim() }),
        ...(email.trim() !== account.email && { email: email.trim() }),
    }
    const hasChanges = Object.keys(changes).length > 0

    const handleProfile = (e: React.FormEvent) => {
        e.preventDefault()
        run(() => updateAccount(account.id, changes), 'Não foi possível salvar os dados.')
    }

    const handleAvatar = (e: React.FormEvent) => {
        e.preventDefault()
        if (!file) return
        run(async () => {
            const result = await uploadAvatar(account.id, await prepareAvatar(file))
            chooseFile(null)
            setAvatarVersion(Date.now())
            return result
        }, 'Não foi possível trocar a foto.')
    }

    const handlePassword = (e: React.FormEvent) => {
        e.preventDefault()
        run(async () => {
            const result = await resetPassword(account.id, password)
            setPassword('')
            return result
        }, 'Não foi possível redefinir a senha.')
    }

    const confirmations: Record<Confirmation, {
        title: string
        body: string
        label: string
        danger?: boolean
        action: () => Promise<AccountResult | void>
    }> = {
        ban: {
            title: 'Banir conta',
            body: `${account.name} não vai mais conseguir entrar no site nem no jogo. Você pode desfazer depois.`,
            label: 'Banir',
            danger: true,
            action: () => setBanned(account.id, true, banReason.trim()),
        },
        unban: {
            title: 'Desbanir conta',
            body: `${account.name} volta a poder entrar no site e no jogo.`,
            label: 'Desbanir',
            action: () => setBanned(account.id, false),
        },
        promote: {
            title: 'Tornar admin',
            body: `${account.name} vai poder editar, banir e excluir contas.`,
            label: 'Tornar admin',
            action: () => setAdmin(account.id, true),
        },
        demote: {
            title: 'Remover admin',
            body: `${account.name} perde o acesso a esta página.`,
            label: 'Remover admin',
            danger: true,
            action: () => setAdmin(account.id, false),
        },
        removeAvatar: {
            title: 'Remover foto',
            body: `A foto de ${account.name} volta para a imagem padrão.`,
            label: 'Remover foto',
            danger: true,
            action: async () => {
                const result = await removeAvatar(account.id)
                setAvatarVersion(Date.now())
                return result
            },
        },
        unlinkDiscord: {
            title: 'Desvincular Discord',
            body: `O bot deixa de reconhecer ${account.name} até a conta ser vinculada de novo.`,
            label: 'Desvincular',
            danger: true,
            action: () => unlinkDiscord(account.id),
        },
        delete: {
            title: 'Excluir conta',
            body: 'A conta e as pontuações dela são apagadas. Não dá para desfazer.',
            label: 'Excluir conta',
            danger: true,
            action: async () => {
                const result = await deleteAccount(account.id, account.name)
                navigate(listPath, { replace: true, state: { notice: resultNotice(result) } })
            },
        },
    }

    const openConfirmation = (kind: Confirmation) => {
        setNotice(null)
        setConfirmError('')
        setBanReason('')
        setConfirmation(kind)
    }

    const handleConfirm = async () => {
        if (!confirmation) return

        setBusy(true)
        setConfirmError('')
        try {
            const result = await confirmations[confirmation].action()
            if (result) {
                showAccount(result.account)
                setNotice(resultNotice(result))
            }
            setConfirmation(null)
        } catch (err) {
            setConfirmError(errorMessage(err, 'Não foi possível concluir. Tente de novo.'))
        } finally {
            setBusy(false)
        }
    }

    return (
        <WrapperComponent>
            <div className={style.pageWrapper}>
                <div className={style.container}>
                    <div className={style.card}>
                        <Link to={listPath} className={style.backButton} aria-label="Voltar para as contas">
                            <img src="/arrow_icon.svg" alt="" />
                        </Link>

                        <div className={style.accountHeader}>
                            {preview
                                ? <img src={preview} alt="Prévia da nova foto" className={style.accountAvatar} />
                                : <Avatar userId={account.id} version={avatarVersion} className={style.accountAvatar} />}
                            <div className={style.accountInfo}>
                                <h2 className={style.accountName}>{account.name}</h2>
                                <div className={style.rowBadges}>
                                    {account.is_admin && <span className={style.badgeAdmin}>{account.is_owner ? 'Dono' : 'Admin'}</span>}
                                    <span className={account.banned ? style.badgeBanned : style.badgeActive}>
                                        {account.banned ? 'Banida' : 'Ativa'}
                                    </span>
                                </div>
                                <Link to={`/profile/${account.id}`} className={style.textLink}>Ver perfil público</Link>
                            </div>
                            <dl className={style.facts}>
                                <div><dt>ID</dt><dd>{account.id}</dd></div>
                                <div><dt>Criada em</dt><dd>{formatDate(account.created_at)}</dd></div>
                                <div><dt>Último acesso</dt><dd>{account.online ? 'Online agora' : account.last_activity}</dd></div>
                                <div><dt>Discord</dt><dd>{account.discord_id ?? 'Não vinculado'}</dd></div>
                            </dl>
                        </div>

                        <div aria-live="polite">
                            {notice && <p className={style[notice.kind]}>{notice.text}</p>}
                        </div>

                        {!can.edit && (
                            <p className={style.warning}>Você não tem permissão para editar esta conta.</p>
                        )}

                        <div className={style.sections}>
                            {can.edit && (<>
                            <form className={style.section} onSubmit={handleProfile}>
                                <h2 className={style.sectionTitle}>Dados da conta</h2>
                                <div className={style.field}>
                                    <label htmlFor="account-name">Nome de usuário</label>
                                    <input
                                        id="account-name"
                                        className={style.input}
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        minLength={3}
                                        maxLength={15}
                                        required
                                        autoComplete="off"
                                    />
                                </div>
                                <div className={style.field}>
                                    <label htmlFor="account-email">E-mail</label>
                                    <input
                                        id="account-email"
                                        type="email"
                                        className={style.input}
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        required
                                        autoComplete="off"
                                    />
                                </div>
                                <button type="submit" className={style.primaryBtn} disabled={busy || !hasChanges}>
                                    Salvar dados
                                </button>
                            </form>

                            <form className={style.section} onSubmit={handleAvatar}>
                                <h2 className={style.sectionTitle}>Foto de perfil</h2>
                                <input
                                    ref={fileInput}
                                    id="account-avatar"
                                    type="file"
                                    accept="image/*"
                                    className={style.fileInput}
                                    onChange={(e) => chooseFile(e.target.files?.[0] ?? null)}
                                />
                                <label htmlFor="account-avatar" className={style.fileLabel}>
                                    {file ? file.name : 'Escolher imagem'}
                                </label>
                                <div className={style.buttonRow}>
                                    <button type="submit" className={style.primaryBtn} disabled={busy || !file}>
                                        Trocar foto
                                    </button>
                                    {file ? (
                                        <button type="button" className={style.secondaryBtn} disabled={busy} onClick={() => chooseFile(null)}>
                                            Cancelar
                                        </button>
                                    ) : (
                                        <button type="button" className={style.secondaryBtn} disabled={busy} onClick={() => openConfirmation('removeAvatar')}>
                                            Remover foto
                                        </button>
                                    )}
                                </div>
                            </form>

                            <form className={style.section} onSubmit={handlePassword}>
                                <h2 className={style.sectionTitle}>Senha</h2>
                                <div className={style.field}>
                                    <label htmlFor="account-password">Nova senha</label>
                                    <input
                                        id="account-password"
                                        type="password"
                                        className={style.input}
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        minLength={MIN_PASSWORD_LENGTH}
                                        maxLength={100}
                                        required
                                        autoComplete="new-password"
                                    />
                                </div>
                                <button
                                    type="submit"
                                    className={style.primaryBtn}
                                    disabled={busy || password.length < MIN_PASSWORD_LENGTH}
                                >
                                    Redefinir senha
                                </button>
                            </form>
                            </>)}

                            <section className={style.section}>
                                <h2 className={style.sectionTitle}>Acesso</h2>
                                <div className={style.buttonColumn}>
                                    {account.discord_id && can.edit && (
                                        <button type="button" className={style.secondaryBtn} disabled={busy} onClick={() => openConfirmation('unlinkDiscord')}>
                                            Desvincular Discord
                                        </button>
                                    )}
                                    {can.set_admin && (
                                        <button
                                            type="button"
                                            className={style.secondaryBtn}
                                            disabled={busy}
                                            onClick={() => openConfirmation(account.is_admin ? 'demote' : 'promote')}
                                        >
                                            {account.is_admin ? 'Remover admin' : 'Tornar admin'}
                                        </button>
                                    )}
                                    {can.ban && (
                                        <button
                                            type="button"
                                            className={style.secondaryBtn}
                                            disabled={busy}
                                            onClick={() => openConfirmation(account.banned ? 'unban' : 'ban')}
                                        >
                                            {account.banned ? 'Desbanir conta' : 'Banir conta'}
                                        </button>
                                    )}
                                    {can.delete && (
                                        <button type="button" className={style.dangerBtn} disabled={busy} onClick={() => openConfirmation('delete')}>
                                            Excluir conta
                                        </button>
                                    )}
                                </div>
                                {!can.ban && !can.delete && (
                                    <p className={style.muted}>Você não pode banir nem excluir esta conta.</p>
                                )}
                            </section>
                        </div>
                    </div>
                </div>
            </div>

            {confirmation && (
                <ConfirmDialogComponent
                    title={confirmations[confirmation].title}
                    confirmLabel={confirmations[confirmation].label}
                    danger={confirmations[confirmation].danger}
                    requiredText={confirmation === 'delete' ? account.name : undefined}
                    busy={busy}
                    error={confirmError}
                    onConfirm={handleConfirm}
                    onCancel={() => setConfirmation(null)}
                >
                    <p>{confirmations[confirmation].body}</p>
                    {confirmation === 'ban' && (
                        <div className={style.reason}>
                            <label htmlFor="ban-reason">Motivo (opcional)</label>
                            <input
                                id="ban-reason"
                                className={style.input}
                                value={banReason}
                                maxLength={500}
                                onChange={(e) => setBanReason(e.target.value)}
                                autoComplete="off"
                            />
                        </div>
                    )}
                </ConfirmDialogComponent>
            )}
        </WrapperComponent>
    )
}

export default AdminAccountPage
