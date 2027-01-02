import React from 'react'
import { useAuth } from '../contexts/auth'
import { NotFoundPage } from '../pages/pages.export'
import PrivateRoute from './private'

/**
 * Só decide o que mostrar: quem protege os dados é a API, que confere a
 * permissão em cada chamada.
 */
const AdminOnly: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user } = useAuth()
    return user?.is_admin ? <>{children}</> : <NotFoundPage />
}

const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <PrivateRoute>
        <AdminOnly>{children}</AdminOnly>
    </PrivateRoute>
)

export default AdminRoute
