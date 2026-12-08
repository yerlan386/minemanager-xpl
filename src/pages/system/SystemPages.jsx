import { Link } from 'react-router-dom'
import { Compass, ShieldOff } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'

export function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="w-16 h-16 rounded-2xl bg-gray-100 flex items-center justify-center mb-4">
        <Compass size={32} className="text-gray-500" />
      </div>
      <h1 className="text-xl font-bold text-navy mb-1">Page not found</h1>
      <p className="text-sm text-gray-600 mb-6 max-w-xs">This address does not match any screen in the app.</p>
      <Link to="/" className="btn-primary">Back to Dashboard</Link>
    </div>
  )
}

export function NoAccess({ inactive = false }) {
  const { logout } = useAuth()
  return (
    <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
      <div className="w-16 h-16 rounded-2xl bg-red-50 flex items-center justify-center mb-4">
        <ShieldOff size={32} className="text-red-600" />
      </div>
      <h1 className="text-xl font-bold text-navy mb-1">{inactive ? 'Account switched off' : 'No access'}</h1>
      <p className="text-sm text-gray-600 mb-6 max-w-xs">
        {inactive ? 'This account has no active role. Ask the Manager to switch it on.'
                  : 'Your role cannot open this screen. Ask the Manager if you need it.'}
      </p>
      {inactive ? <button onClick={logout} className="btn-primary">Sign out</button>
                : <Link to="/" className="btn-primary">Back to Dashboard</Link>}
    </div>
  )
}
