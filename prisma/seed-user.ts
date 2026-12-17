const EMAIL = 'ops@demo.nine67.com'
const PASSWORD = 'DemoPass123!'

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !serviceKey) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.')
    process.exit(1)
  }

  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': serviceKey,
      'Authorization': `Bearer ${serviceKey}`,
    },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD, email_confirm: true }),
  })

  const json = await res.json() as Record<string, unknown>

  if (!res.ok) {
    const msg = (json.msg ?? json.message ?? JSON.stringify(json)) as string
    if (typeof msg === 'string' && msg.toLowerCase().includes('already')) {
      console.log('User already exists — skipping creation.')
      console.log(`  Email:    ${EMAIL}`)
      console.log(`  Password: ${PASSWORD}`)
      return
    }
    console.error('Failed to create user:', msg)
    process.exit(1)
  }

  console.log('✓ Created demo user')
  console.log(`  Email:    ${EMAIL}`)
  console.log(`  Password: ${PASSWORD}`)
  console.log(`  ID:       ${(json as { id: string }).id}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
