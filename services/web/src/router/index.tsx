import { createBrowserRouter, Outlet, RouterProvider } from 'react-router-dom'
import { AdminAccountPage, AdminAccountsPage, BeatmapPage, ForgotPassPage, GlobalRankingPage, HomePage, HowToConnectPage, LoginPage, NotFoundPage, RedefinePassPage, RegisterPage, ProfilePage, ProfileTopPlays } from '../pages/pages.export'
import AdminRoute from './admin'
import PrivateRoute from './private'

const ProtectedLayout = () => {
    return (
        <PrivateRoute>
            <Outlet />
        </PrivateRoute>
    )
}

const AdminLayout = () => {
    return (
        <AdminRoute>
            <Outlet />
        </AdminRoute>
    )
}

const router = createBrowserRouter([
    {
        path: '/',
        element: <HomePage />
    },
    {
        path: '/login',
        element: <LoginPage />
    },
    {
        path: '/register',
        element: <RegisterPage />
    },
    {
        path: '/forgotpass',
        element: <ForgotPassPage />
    },
    {
        path: '/redefinepass',
        element: <RedefinePassPage />
    },
    {
        path: '/howtoconnect',
        element: <HowToConnectPage />
    },
    {
        path: '/profile/:id',
        element: <ProfilePage />,
    },

    {
        path: '/profile/:id/top-plays',
        element: <ProfileTopPlays />
    },
    {
        element: <ProtectedLayout />,
        children: [
            {
                path: '/ranking',
                element: <GlobalRankingPage />
            },
            {
                path: '/beatmap/:id',
                element: <BeatmapPage />
            },
        ]
    },
    {
        element: <AdminLayout />,
        children: [
            {
                path: '/admin',
                element: <AdminAccountsPage />
            },
            {
                path: '/admin/contas/:id',
                element: <AdminAccountPage />
            },
        ]
    },
    {
        path: '*',
        element: <NotFoundPage />
    }
])

const AppRouter: React.FC = () => {
    return <RouterProvider router={router} />
}

export default AppRouter
