import { comparePin, createAuthedSupabase, getUser, hashPin, send } from './_utils.js'

export default async function handler(req, res) {
  try {
    const supabase = createAuthedSupabase(req)
    const user = await getUser(supabase)

    if (req.method === 'GET') {
      const row = await getSecurityRow(supabase, user.id)
      return send(res, 200, { hasPin: Boolean(row?.pin_hash) })
    }

    if (req.method === 'POST') {
      const pin = validatePin(req.body?.pin)
      const pin_hash = await hashPin(pin)
      const { error } = await supabase.from('user_security').upsert({ user_id: user.id, pin_hash })
      if (error) throw error
      return send(res, 200, { hasPin: true })
    }

    if (req.method === 'PUT') {
      const pin = validatePin(req.body?.pin)
      const row = await getSecurityRow(supabase, user.id)
      if (!row?.pin_hash) return send(res, 200, { verified: false, hasPin: false })
      return send(res, 200, { verified: await comparePin(pin, row.pin_hash), hasPin: true })
    }

    return send(res, 405, { error: 'Method not allowed.' })
  } catch (error) {
    return send(res, 400, { error: error.message })
  }
}

async function getSecurityRow(supabase, userId) {
  const { data, error } = await supabase.from('user_security').select('*').eq('user_id', userId).maybeSingle()
  if (error) throw error
  return data
}

function validatePin(pin) {
  if (!/^\d{4}$/.test(pin || '')) throw new Error('PIN must be exactly 4 digits.')
  return pin
}
