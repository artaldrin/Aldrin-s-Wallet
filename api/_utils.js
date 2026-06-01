import { createClient } from '@supabase/supabase-js'
import CryptoJS from 'crypto-js'
import bcrypt from 'bcryptjs'

const encryptedFields = new Set(['amount', 'note', 'limit_amount', 'target_amount', 'current_amount', 'value'])

export function requireEnv() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  const key = process.env.ENCRYPTION_KEY
  if (!url || !anon || !key) {
    throw new Error('Missing Supabase or encryption environment variables.')
  }
  return { url, anon, key }
}

export function createAuthedSupabase(req) {
  const { url, anon } = requireEnv()
  const token = req.headers.authorization?.replace('Bearer ', '')
  if (!token) throw new Error('Missing authorization token.')
  return createClient(url, anon, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  })
}

export function encryptValue(value) {
  if (value === null || value === undefined) return null
  const { key } = requireEnv()
  return CryptoJS.AES.encrypt(JSON.stringify(value), key).toString()
}

export function decryptValue(value) {
  if (value === null || value === undefined || value === '') return value
  const { key } = requireEnv()
  const bytes = CryptoJS.AES.decrypt(value, key)
  return JSON.parse(bytes.toString(CryptoJS.enc.Utf8))
}

export function encryptRecord(record) {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, encryptedFields.has(key) ? encryptValue(value) : value]),
  )
}

export function decryptRecord(record) {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, encryptedFields.has(key) ? decryptValue(value) : value]),
  )
}

export async function getUser(supabase) {
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) throw new Error('Unauthorized.')
  return data.user
}

export async function hashPin(pin) {
  return bcrypt.hash(pin, 12)
}

export async function comparePin(pin, hash) {
  return bcrypt.compare(pin, hash)
}

export function send(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}
