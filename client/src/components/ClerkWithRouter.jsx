import { ClerkProvider } from '@clerk/react'
import { useNavigate } from 'react-router-dom'

const ClerkWithRouter = ({ children, publishableKey }) => {
  const navigate = useNavigate()

  return (
    <ClerkProvider
      publishableKey={publishableKey}
      afterSignOutUrl="/login"
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
    >
      {children}
    </ClerkProvider>
  )
}

export default ClerkWithRouter
