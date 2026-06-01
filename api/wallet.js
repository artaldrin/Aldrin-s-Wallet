import { createAuthedSupabase, decryptRecord, encryptRecord, getUser, send } from './_utils.js'

const tables = ['transactions', 'budgets', 'savings_goals', 'assets', 'liabilities']

export default async function handler(req, res) {
  try {
    const supabase = createAuthedSupabase(req)
    const user = await getUser(supabase)

    if (req.method === 'GET') {
      const wallet = await readWallet(supabase)
      return send(res, 200, wallet)
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      await writeWallet(supabase, user.id, req.body || {})
      const wallet = await readWallet(supabase)
      return send(res, 200, wallet)
    }

    return send(res, 405, { error: 'Method not allowed.' })
  } catch (error) {
    return send(res, 400, { error: error.message })
  }
}

async function readWallet(supabase) {
  const [transactions, budgets, savingsGoals, assets, liabilities] = await Promise.all(
    tables.map((table) => supabase.from(table).select('*').order('created_at', { ascending: false })),
  )
  const error = [transactions, budgets, savingsGoals, assets, liabilities].find((result) => result.error)?.error
  if (error) throw error

  return {
    transactions: transactions.data.map(fromTransaction),
    budgets: Object.fromEntries(
      budgets.data.map((row) => {
        const item = decryptRecord(row)
        return [item.category, Number(item.limit_amount) || 0]
      }),
    ),
    goals: savingsGoals.data.map(fromGoal),
    netWorthItems: [
      ...assets.data.map((row) => ({ ...fromNetWorthItem(row, 'asset') })),
      ...liabilities.data.map((row) => ({ ...fromNetWorthItem(row, 'liability') })),
    ],
  }
}

async function writeWallet(supabase, userId, walletData) {
  for (const table of tables) {
    const { error } = await supabase.from(table).delete().eq('user_id', userId)
    if (error) throw error
  }

  const now = new Date()
  const month = now.getMonth() + 1
  const year = now.getFullYear()

  const insertJobs = []
  const transactionRows = (walletData.transactions || []).map((item) => encryptRecord(toTransaction(item, userId)))
  const budgetRows = Object.entries(walletData.budgets || {}).map(([category, limit]) =>
    encryptRecord({ user_id: userId, category, limit_amount: Number(limit) || 0, month, year }),
  )
  const goalRows = (walletData.goals || []).map((item) => encryptRecord(toGoal(item, userId)))
  const assetRows = (walletData.netWorthItems || [])
    .filter((item) => item.type === 'asset')
    .map((item) => encryptRecord({ user_id: userId, name: item.name, value: Number(item.amount || item.value) || 0, type: item.type }))
  const liabilityRows = (walletData.netWorthItems || [])
    .filter((item) => item.type === 'liability')
    .map((item) => encryptRecord({ user_id: userId, name: item.name, amount: Number(item.amount) || 0, type: item.type }))

  if (transactionRows.length) insertJobs.push(supabase.from('transactions').insert(transactionRows))
  if (budgetRows.length) insertJobs.push(supabase.from('budgets').insert(budgetRows))
  if (goalRows.length) insertJobs.push(supabase.from('savings_goals').insert(goalRows))
  if (assetRows.length) insertJobs.push(supabase.from('assets').insert(assetRows))
  if (liabilityRows.length) insertJobs.push(supabase.from('liabilities').insert(liabilityRows))

  const results = await Promise.all(insertJobs)
  const error = results.find((result) => result.error)?.error
  if (error) throw error
}

function toTransaction(item, userId) {
  return {
    user_id: userId,
    amount: Number(item.amount) || 0,
    type: item.type,
    category: item.category,
    date: item.date,
    note: item.note || '',
    is_recurring: Boolean(item.recurring || item.is_recurring),
    recurrence_interval: item.recurringFrequency || item.recurrence_interval || null,
  }
}

function fromTransaction(row) {
  const item = decryptRecord(row)
  return {
    id: item.id,
    amount: Number(item.amount) || 0,
    type: item.type,
    category: item.category,
    date: item.date,
    note: item.note || '',
    recurring: Boolean(item.is_recurring),
    recurringFrequency: item.recurrence_interval || 'none',
  }
}

function toGoal(item, userId) {
  return {
    user_id: userId,
    name: item.name,
    target_amount: Number(item.target || item.target_amount) || 0,
    current_amount: Number(item.currentAmount || item.current_amount) || 0,
    deadline: item.deadline || null,
    is_complete: Boolean(item.completed || item.is_complete),
  }
}

function fromGoal(row) {
  const item = decryptRecord(row)
  return {
    id: item.id,
    name: item.name,
    target: Number(item.target_amount) || 0,
    currentAmount: Number(item.current_amount) || 0,
    deadline: item.deadline,
    completed: Boolean(item.is_complete),
  }
}

function fromNetWorthItem(row, kind) {
  const item = decryptRecord(row)
  return {
    id: item.id,
    name: item.name,
    amount: Number(kind === 'asset' ? item.value : item.amount) || 0,
    type: kind,
  }
}
