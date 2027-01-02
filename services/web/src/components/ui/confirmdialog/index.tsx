import React, { useEffect, useId, useRef, useState } from 'react'
import style from './style.module.css'

interface ConfirmDialogProps {
    title: string
    children: React.ReactNode
    confirmLabel: string
    danger?: boolean
    busy?: boolean
    error?: string
    /** Quando presente, o botão só libera depois de digitar este texto. */
    requiredText?: string
    onConfirm: () => void
    onCancel: () => void
}

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
    title, children, confirmLabel, danger = false, busy = false, error, requiredText, onConfirm, onCancel,
}) => {
    const ref = useRef<HTMLDialogElement>(null)
    const titleId = useId()
    const inputId = useId()
    const [typed, setTyped] = useState('')

    useEffect(() => {
        const dialog = ref.current
        dialog?.showModal()
        return () => dialog?.close()
    }, [])

    const blocked = busy || (requiredText !== undefined && typed !== requiredText)

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        if (!blocked) onConfirm()
    }

    return (
        <dialog
            ref={ref}
            className={style.dialog}
            aria-labelledby={titleId}
            onCancel={(e) => {
                e.preventDefault()
                if (!busy) onCancel()
            }}
        >
            <form onSubmit={handleSubmit} className={style.content}>
                <h2 id={titleId} className={style.title}>{title}</h2>
                <div className={style.body}>{children}</div>

                {requiredText !== undefined && (
                    <div className={style.field}>
                        <label htmlFor={inputId}>Digite <strong>{requiredText}</strong> para confirmar</label>
                        <input
                            id={inputId}
                            className={style.input}
                            value={typed}
                            onChange={(e) => setTyped(e.target.value)}
                            autoComplete="off"
                            spellCheck={false}
                        />
                    </div>
                )}

                {error && <p role="alert" className={style.error}>{error}</p>}

                <div className={style.actions}>
                    <button type="button" className={style.cancel} onClick={onCancel} disabled={busy}>
                        Cancelar
                    </button>
                    <button type="submit" className={danger ? style.danger : style.confirm} disabled={blocked}>
                        {busy ? 'Aguarde...' : confirmLabel}
                    </button>
                </div>
            </form>
        </dialog>
    )
}

export default ConfirmDialog
