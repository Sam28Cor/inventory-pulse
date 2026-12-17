import { LoginForm } from '@/components/auth/login-form'

export default function LoginPage() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="bg-card rounded-xl shadow-md px-8 py-10 space-y-6">
          <div className="space-y-1">
            <h1 className="font-display text-3xl tracking-tight leading-none">Inventory-pulse</h1>
            <p className="text-sm text-muted-foreground">
              Sign in to view today&apos;s inventory priorities.
            </p>
          </div>

          <LoginForm />
        </div>

        <p className="mt-6 text-xs text-muted-foreground/70 text-center">
          Demo access only. Contact the administrator for credentials.
        </p>
      </div>
    </div>
  )
}
