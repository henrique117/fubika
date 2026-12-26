import React from 'react'
import { avatarUrl } from '../../config'

interface AvatarProps {
    userId: number
    className?: string
    /** Muda a cada troca de foto para o navegador não mostrar a antiga. */
    version?: number
}

const Avatar: React.FC<AvatarProps> = ({ userId, className, version }) => {
    const fallback = avatarUrl()

    return (
        <img
            src={version ? `${avatarUrl(userId)}?v=${version}` : avatarUrl(userId)}
            alt=""
            className={className}
            onError={(e) => {
                if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback
            }}
        />
    )
}

export default Avatar
