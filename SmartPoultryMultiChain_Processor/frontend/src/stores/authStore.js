import { create } from 'zustand'

function safeParseUser() {
    try {
        return JSON.parse(localStorage.getItem('user') || 'null')
    } catch {
        localStorage.removeItem('user')
        return null
    }
}

const useAuthStore = create((set) => ({
    user: safeParseUser(),
    token: localStorage.getItem('token') || null,
    isAuthenticated: !!localStorage.getItem('token'),

    login: (user, token) => {
        localStorage.setItem('user', JSON.stringify(user))
        localStorage.setItem('token', token)
        set({ user, token, isAuthenticated: true })
    },

    logout: () => {
        localStorage.removeItem('user')
        localStorage.removeItem('token')
        set({ user: null, token: null, isAuthenticated: false })
    },

    updateUser: (user) => {
        localStorage.setItem('user', JSON.stringify(user))
        set({ user })
    },
}))

export default useAuthStore
