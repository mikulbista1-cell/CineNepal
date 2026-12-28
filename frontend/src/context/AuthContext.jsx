import { createContext, useContext, useEffect, useState } from 'react'
import { SESSION_EXPIRED } from '../utils/api.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('user')
    return saved ? JSON.parse(saved) : null
  })

  const [token, setToken] = useState(() => localStorage.getItem('token') || null)

  function login(userData, jwtToken) {
    setUser(userData)
    localStorage.setItem('user', JSON.stringify(userData))
    if (jwtToken) {
      setToken(jwtToken)
      localStorage.setItem('token', jwtToken)
    }
  }

  function logout() {
    setUser(null)
    setToken(null)
    localStorage.removeItem('user')
    localStorage.removeItem('token')
  }

  // The server rejected our token (expired or no longer valid): log out so the
  // user is asked to log in again instead of seeing errors on every page
  useEffect(() => {
    window.addEventListener(SESSION_EXPIRED, logout)
    return () => window.removeEventListener(SESSION_EXPIRED, logout)
  }, [])

  return (
    <AuthContext.Provider value={{ user, token, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
