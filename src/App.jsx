import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  Banknote,
  BriefcaseBusiness,
  CalendarDays,
  Car,
  ChartNoAxesCombined,
  CheckCircle2,
  CircleDollarSign,
  Download,
  Flag,
  HeartPulse,
  Home,
  IndianRupee,
  KeyRound,
  Lock,
  Moon,
  MoreHorizontal,
  PiggyBank,
  Plus,
  ReceiptText,
  Repeat2,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Sun,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Trophy,
  Utensils,
  Wallet,
  X,
} from 'lucide-react'
import { supabase, supabaseConfigured } from './supabaseClient'
import { fetchPinStatus, fetchWallet, migrateWallet, saveWallet, setPin, verifyPin } from './walletApi'
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

const STORAGE_KEY = 'aldrins_wallet_data'

const expenseCategories = ['Food', 'Rent', 'Transport', 'Shopping', 'Health', 'Other']
const incomeCategories = ['Salary', 'Freelance', 'Other']

const defaultBudgets = {
  Food: 12000,
  Rent: 22000,
  Transport: 6000,
  Shopping: 10000,
  Health: 5000,
  Other: 7000,
}

const categoryConfig = {
  Food: { icon: Utensils, color: '#2dd4bf', bg: 'bg-teal-400/15', text: 'text-teal-200' },
  Rent: { icon: Home, color: '#a78bfa', bg: 'bg-violet-400/15', text: 'text-violet-200' },
  Transport: { icon: Car, color: '#60a5fa', bg: 'bg-blue-400/15', text: 'text-blue-200' },
  Shopping: { icon: ShoppingBag, color: '#f472b6', bg: 'bg-pink-400/15', text: 'text-pink-200' },
  Health: { icon: HeartPulse, color: '#fb7185', bg: 'bg-rose-400/15', text: 'text-rose-200' },
  Salary: { icon: Banknote, color: '#34d399', bg: 'bg-emerald-400/15', text: 'text-emerald-200' },
  Freelance: { icon: BriefcaseBusiness, color: '#fbbf24', bg: 'bg-amber-400/15', text: 'text-amber-200' },
  Other: { icon: MoreHorizontal, color: '#94a3b8', bg: 'bg-slate-400/15', text: 'text-slate-200' },
}

const monthKey = (date = new Date()) => date.toISOString().slice(0, 7)
const todayKey = () => new Date().toISOString().slice(0, 10)
const thisMonthKey = monthKey()
const lastMonthKey = monthKey(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1))

const formatMoney = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0)

const formatDate = (date) =>
  new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${date}T00:00:00`))

const emptyFilters = { query: '', category: 'All', start: '', end: '' }

function createInitialData() {
  return {
    version: 2,
    transactions: [],
    budgets: defaultBudgets,
    goals: [],
    netWorthItems: [],
    theme: 'dark',
    insightsSeed: 1,
  }
}

function loadLocalWalletData() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return null
    const parsed = JSON.parse(stored)
    if (Array.isArray(parsed)) {
      return applyRecurringAtLoad({ ...createInitialData(), transactions: parsed })
    }
    return applyRecurringAtLoad({
      ...createInitialData(),
      ...parsed,
      budgets: { ...defaultBudgets, ...(parsed.budgets || {}) },
      transactions: parsed.transactions || [],
      goals: parsed.goals || [],
      netWorthItems: parsed.netWorthItems || [],
    })
  } catch {
    localStorage.removeItem(STORAGE_KEY)
    return null
  }
}

function normalizeWalletData(data = {}) {
  return applyRecurringAtLoad({
    ...createInitialData(),
    ...data,
    budgets: { ...defaultBudgets, ...(data.budgets || {}) },
    transactions: data.transactions || [],
    goals: data.goals || [],
    netWorthItems: data.netWorthItems || [],
  })
}

function App() {
  const [walletData, setWalletData] = useState(createInitialData)
  const [authChecking, setAuthChecking] = useState(true)
  const [walletLoading, setWalletLoading] = useState(false)
  const [session, setSession] = useState(null)
  const [hasPin, setHasPin] = useState(false)
  const [localMigrationData, setLocalMigrationData] = useState(null)
  const [syncError, setSyncError] = useState('')
  const [unlocked, setUnlocked] = useState(false)
  const [pinMode, setPinMode] = useState('set')
  const [isTransactionModalOpen, setIsTransactionModalOpen] = useState(false)
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [filters, setFilters] = useState(emptyFilters)
  const [selectedDate, setSelectedDate] = useState(todayKey())
  const [toast, setToast] = useState(null)
  const [confetti, setConfetti] = useState(false)
  const [installPrompt, setInstallPrompt] = useState(null)
  const [showInstallPrompt, setShowInstallPrompt] = useState(false)

  const { transactions, budgets, goals, netWorthItems, theme, insightsSeed } = walletData
  const accessToken = session?.access_token

  const showToast = (message, tone = 'info') => {
    setToast({ id: crypto.randomUUID(), message, tone })
  }

  const updateWallet = (updater) => {
    setWalletData((current) => {
      const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater }
      if (accessToken) {
        saveWallet(accessToken, next).catch((error) => {
          setSyncError(error.message)
          showToast(`Cloud sync failed: ${error.message}`, 'danger')
        })
      }
      return next
    })
  }

  const loadCloudWallet = async (token) => {
    setWalletLoading(true)
    setSyncError('')
    try {
      const [remoteWallet, pinStatus] = await Promise.all([fetchWallet(token), fetchPinStatus(token)])
      setWalletData(normalizeWalletData(remoteWallet))
      setHasPin(pinStatus.hasPin)
      setPinMode(pinStatus.hasPin ? 'unlock' : 'set')
      setUnlocked(!pinStatus.hasPin)
      const localData = loadLocalWalletData()
      if (localData) {
        setLocalMigrationData(localData)
      }
    } catch (error) {
      setSyncError(error.message)
      showToast(`Could not load cloud data: ${error.message}`, 'danger')
    } finally {
      setWalletLoading(false)
    }
  }

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    if (!supabaseConfigured) {
      queueMicrotask(() => setAuthChecking(false))
      return undefined
    }

    let mounted = true
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      setSession(data.session)
      setAuthChecking(false)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setUnlocked(false)
      setAuthChecking(false)
    })
    return () => {
      mounted = false
      listener.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!accessToken) return
    queueMicrotask(() => loadCloudWallet(accessToken))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken])

  useEffect(() => {
    if (!accessToken || !hasPin || !unlocked) return undefined
    let timer
    const resetTimer = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        setUnlocked(false)
        setPinMode('unlock')
        showToast('Aldrin\'s Wallet auto-locked after 5 minutes.')
      }, 5 * 60 * 1000)
    }
    const events = ['mousemove', 'keydown', 'click', 'touchstart']
    events.forEach((event) => window.addEventListener(event, resetTimer))
    resetTimer()
    return () => {
      window.clearTimeout(timer)
      events.forEach((event) => window.removeEventListener(event, resetTimer))
    }
  }, [accessToken, hasPin, unlocked])

  useEffect(() => {
    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
      window.setTimeout(() => setShowInstallPrompt(true), 4200)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
  }, [])

  const sortedTransactions = useMemo(
    () => [...transactions].sort((a, b) => new Date(b.date) - new Date(a.date)),
    [transactions],
  )

  const filteredTransactions = useMemo(() => {
    const query = filters.query.trim().toLowerCase()
    return sortedTransactions.filter((item) => {
      const matchesText =
        !query ||
        item.category.toLowerCase().includes(query) ||
        item.type.toLowerCase().includes(query) ||
        (item.note || '').toLowerCase().includes(query)
      const matchesCategory = filters.category === 'All' || item.category === filters.category
      const matchesStart = !filters.start || item.date >= filters.start
      const matchesEnd = !filters.end || item.date <= filters.end
      return matchesText && matchesCategory && matchesStart && matchesEnd
    })
  }, [filters, sortedTransactions])

  const totals = useMemo(() => calculateTotals(transactions), [transactions])
  const netWorth = useMemo(() => calculateNetWorth(netWorthItems), [netWorthItems])
  const forecastBalance = useMemo(() => calculateForecastBalance(transactions), [transactions])
  const savingsRate = useMemo(() => calculateSavingsRates(transactions), [transactions])

  const categoryData = useMemo(() => {
    const grouped = expenseCategories
      .map((category) => ({
        name: category,
        value: sumTransactions(transactions, { type: 'expense', category }),
        color: categoryConfig[category].color,
      }))
      .filter((item) => item.value > 0)
    return grouped.length ? grouped : [{ name: 'No expenses', value: 1, color: '#334155' }]
  }, [transactions])

  const monthlyData = useMemo(() => {
    const now = new Date()
    return Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1)
      const key = monthKey(date)
      const label = date.toLocaleString('en-IN', { month: 'short' })
      return {
        month: label,
        Income: sumTransactions(transactions, { type: 'income', month: key }),
        Expenses: sumTransactions(transactions, { type: 'expense', month: key }),
      }
    })
  }, [transactions])

  const budgetRows = useMemo(
    () =>
      expenseCategories.map((category) => {
        const used = sumTransactions(transactions, { type: 'expense', category, month: thisMonthKey })
        const limit = Number(budgets[category]) || 0
        const percent = limit ? Math.round((used / limit) * 100) : 0
        return { category, used, limit, percent }
      }),
    [budgets, transactions],
  )

  const smartInsights = useMemo(
    () => buildSmartInsights(transactions, totals, savingsRate, insightsSeed),
    [insightsSeed, savingsRate, totals, transactions],
  )

  const report = useMemo(() => buildReport(transactions), [transactions])
  const calendarDays = useMemo(() => buildCalendarDays(transactions), [transactions])
  const selectedDayTransactions = useMemo(
    () => sortedTransactions.filter((item) => item.date === selectedDate),
    [selectedDate, sortedTransactions],
  )

  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(() => setToast(null), 3600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const addTransaction = (transaction) => {
    const nextTransaction = {
      id: crypto.randomUUID(),
      ...transaction,
      amount: Number(transaction.amount),
      recurring: transaction.recurringFrequency !== 'none',
      recurringFrequency: transaction.recurringFrequency === 'none' ? '' : transaction.recurringFrequency,
      lastGeneratedDate: transaction.recurringFrequency === 'none' ? '' : transaction.date,
    }

    const previousCategorySpend = sumTransactions(transactions, {
      type: 'expense',
      category: nextTransaction.category,
      month: thisMonthKey,
    })

    updateWallet((current) => ({ ...current, transactions: [nextTransaction, ...current.transactions] }))
    setIsTransactionModalOpen(false)
    showToast('Transaction added to Aldrin\'s Wallet.')

    if (nextTransaction.type === 'expense') {
      const limit = Number(budgets[nextTransaction.category]) || 0
      const previousRatio = limit ? previousCategorySpend / limit : 0
      const nextRatio = limit ? (previousCategorySpend + nextTransaction.amount) / limit : 0
      if (limit && previousRatio < 0.8 && nextRatio >= 0.8) {
        showToast(`${nextTransaction.category} is now at ${Math.round(nextRatio * 100)}% of its monthly budget.`, nextRatio > 1 ? 'danger' : 'warning')
      }
    }
  }

  const deleteTransaction = (transaction) => {
    const confirmed = window.confirm(`Delete ${formatMoney(transaction.amount)} ${transaction.category.toLowerCase()} transaction?`)
    if (!confirmed) return
    setDeletingId(transaction.id)
    window.setTimeout(() => {
      updateWallet((current) => ({
        ...current,
        transactions: current.transactions.filter((item) => item.id !== transaction.id),
      }))
      setDeletingId(null)
      showToast('Transaction deleted.')
    }, 220)
  }

  const updateBudget = (category, value) => {
    const used = sumTransactions(transactions, { type: 'expense', category, month: thisMonthKey })
    const oldLimit = Number(budgets[category]) || 0
    const newLimit = Number(value) || 0
    const oldRatio = oldLimit ? used / oldLimit : 0
    const newRatio = newLimit ? used / newLimit : 0
    updateWallet((current) => ({
      ...current,
      budgets: { ...current.budgets, [category]: newLimit },
    }))
    if (newLimit && oldRatio < 0.8 && newRatio >= 0.8) {
      showToast(`${category} is now at ${Math.round(newRatio * 100)}% of its monthly budget.`, newRatio > 1 ? 'danger' : 'warning')
    }
  }

  const addGoal = (goal) => {
    updateWallet((current) => ({
      ...current,
      goals: [{ id: crypto.randomUUID(), completed: false, ...goal, target: Number(goal.target) }, ...current.goals],
    }))
    setIsGoalModalOpen(false)
    showToast('Savings goal created.')
  }

  const completeGoal = (goalId) => {
    updateWallet((current) => ({
      ...current,
      goals: current.goals.map((goal) => (goal.id === goalId ? { ...goal, completed: true } : goal)),
    }))
    setConfetti(true)
    showToast('Goal completed. Nicely done.', 'success')
    window.setTimeout(() => setConfetti(false), 1800)
  }

  const addNetWorthItem = (item) => {
    updateWallet((current) => ({
      ...current,
      netWorthItems: [{ id: crypto.randomUUID(), ...item, amount: Number(item.amount) }, ...current.netWorthItems],
    }))
    showToast(`${item.type === 'asset' ? 'Asset' : 'Liability'} added.`)
  }

  const removeNetWorthItem = (id) => {
    updateWallet((current) => ({
      ...current,
      netWorthItems: current.netWorthItems.filter((item) => item.id !== id),
    }))
  }

  const changeTheme = () => {
    updateWallet((current) => ({ ...current, theme: current.theme === 'dark' ? 'light' : 'dark' }))
  }

  const exportCsv = () => {
    const rows = [
      ['date', 'type', 'category', 'amount', 'note'],
      ...sortedTransactions.map((item) => [item.date, item.type, item.category, item.amount, item.note || '']),
    ]
    const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `aldrins-wallet-transactions-${todayKey()}.csv`
    link.click()
    URL.revokeObjectURL(url)
    showToast('CSV export downloaded.')
  }

  const installApp = async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    setShowInstallPrompt(false)
    setInstallPrompt(null)
  }

  const handlePinSuccess = async (pin) => {
    if (pinMode === 'set') {
      await setPin(accessToken, pin)
      setHasPin(true)
      setUnlocked(true)
      setPinMode('unlock')
      showToast('PIN lock is active.')
      return
    }
    const result = await verifyPin(accessToken, pin)
    if (!result.verified) {
      throw new Error('That PIN does not match.')
    }
    setUnlocked(true)
  }

  const changePin = async (pin) => {
    await setPin(accessToken, pin)
    setHasPin(true)
    setSettingsOpen(false)
    setUnlocked(true)
    showToast('PIN changed.')
  }

  const migrateLocalData = async () => {
    if (!localMigrationData || !accessToken) return
    setWalletLoading(true)
    try {
      const migrated = normalizeWalletData(localMigrationData)
      const remoteWallet = await migrateWallet(accessToken, migrated)
      setWalletData(normalizeWalletData(remoteWallet))
      localStorage.removeItem(STORAGE_KEY)
      setLocalMigrationData(null)
      showToast('Local wallet data migrated to Supabase.', 'success')
    } catch (error) {
      showToast(`Migration failed: ${error.message}`, 'danger')
    } finally {
      setWalletLoading(false)
    }
  }

  const signOut = async () => {
    await supabase.auth.signOut()
    setSession(null)
    setUnlocked(false)
    setWalletData(createInitialData())
  }

  if (authChecking || walletLoading) return <LoadingScreen copy={authChecking ? 'Checking secure session' : 'Syncing your cloud wallet'} />

  if (!supabaseConfigured) return <ConfigMissingScreen />

  if (!session) return <AuthScreen />

  if (!unlocked) {
    return <PinScreen mode={pinMode} onSuccess={handlePinSuccess} />
  }

  return (
    <main className="min-h-screen px-4 py-5 text-[var(--text-main)] sm:px-6 lg:px-10">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 pb-24">
        <Header
          theme={theme}
          onThemeToggle={changeTheme}
          onSettings={() => setSettingsOpen(true)}
          onExport={exportCsv}
          userEmail={session.user.email}
        />

        {syncError ? (
          <div className="rounded-3xl border border-rose-300/30 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-200">
            {syncError}
          </div>
        ) : null}

        {localMigrationData ? (
          <MigrationBanner onMigrate={migrateLocalData} onDismiss={() => setLocalMigrationData(null)} />
        ) : null}

        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          <SummaryCard
            icon={Wallet}
            label="Total Balance"
            value={formatMoney(totals.balance)}
            trend={`Forecast ${formatMoney(forecastBalance)}`}
            accent="from-teal-300 to-cyan-400"
            delay="0ms"
            className="xl:col-span-2"
          />
          <SummaryCard
            icon={ArrowUpRight}
            label="Total Income"
            value={formatMoney(totals.income)}
            trend={`${formatMoney(totals.monthIncome)} this month`}
            accent="from-emerald-300 to-teal-400"
            delay="80ms"
          />
          <SummaryCard
            icon={PiggyBank}
            label="Savings Rate"
            value={`${savingsRate.current}%`}
            trend={`${savingsRate.delta >= 0 ? 'Up' : 'Down'} ${Math.abs(savingsRate.delta)}% vs last month`}
            accent={savingsRate.delta >= 0 ? 'from-lime-300 to-teal-400' : 'from-amber-300 to-rose-400'}
            delay="160ms"
          />
          <SummaryCard
            icon={ShieldCheck}
            label="Net Worth"
            value={formatMoney(netWorth.total)}
            trend={`${formatMoney(netWorth.assets)} assets`}
            accent="from-violet-300 to-fuchsia-400"
            delay="240ms"
          />
        </section>

        <section className="grid gap-5 lg:grid-cols-[0.85fr_1.15fr]">
          <GlassPanel title="Spending mix" icon={ChartNoAxesCombined} className="min-h-[360px]">
            <div className="flex h-[282px] items-center justify-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={categoryData} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={4}>
                    {categoryData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value) => formatMoney(value)} contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {categoryData.map((item) => (
                <MiniMetric key={item.name} color={item.color} label={item.name} value={item.name === 'No expenses' ? 'None yet' : formatMoney(item.value)} />
              ))}
            </div>
          </GlassPanel>

          <GlassPanel title="Income vs expenses" icon={CalendarDays} className="min-h-[360px]">
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyData} barGap={8}>
                  <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
                  <YAxis hide />
                  <Tooltip formatter={(value) => formatMoney(value)} contentStyle={tooltipStyle} cursor={{ fill: 'rgba(125,125,125,0.08)' }} />
                  <Bar dataKey="Income" fill="#2dd4bf" radius={[10, 10, 4, 4]} />
                  <Bar dataKey="Expenses" fill="#a78bfa" radius={[10, 10, 4, 4]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex gap-3 text-sm text-[var(--text-soft)]">
              <LegendDot color="#2dd4bf" label="Income" />
              <LegendDot color="#a78bfa" label="Expenses" />
            </div>
          </GlassPanel>
        </section>

        <section className="grid gap-5 xl:grid-cols-[1fr_1fr]">
          <BudgetPanel rows={budgetRows} onBudgetChange={updateBudget} />
          <GoalsPanel goals={goals} balance={totals.balance} onAdd={() => setIsGoalModalOpen(true)} onComplete={completeGoal} />
        </section>

        <section className="grid gap-5 xl:grid-cols-[0.95fr_1.05fr]">
          <NetWorthPanel items={netWorthItems} netWorth={netWorth} onAdd={addNetWorthItem} onRemove={removeNetWorthItem} />
          <CalendarPanel days={calendarDays} selectedDate={selectedDate} onSelect={setSelectedDate} transactions={selectedDayTransactions} />
        </section>

        <section className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
          <GlassPanel title="Recent transactions" icon={ReceiptText}>
            <TransactionFilters filters={filters} onChange={setFilters} onExport={exportCsv} />
            {filteredTransactions.length ? (
              <div className="soft-scrollbar mt-4 max-h-[620px] overflow-y-auto pr-1">
                <div className="space-y-3">
                  {filteredTransactions.map((transaction) => (
                    <TransactionRow
                      key={transaction.id}
                      transaction={transaction}
                      isDeleting={deletingId === transaction.id}
                      onDelete={() => deleteTransaction(transaction)}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <EmptyState title="No transactions match" copy="Adjust the search or date range to bring your records back into view." onAdd={() => setFilters(emptyFilters)} action="Clear filters" />
            )}
          </GlassPanel>

          <GlassPanel title="Smart insights" icon={Sparkles}>
            <div className="mb-4 flex justify-end">
              <button type="button" onClick={() => updateWallet((current) => ({ ...current, insightsSeed: current.insightsSeed + 1 }))} className="pill-button">
                <Sparkles size={16} />
                Refresh Insights
              </button>
            </div>
            <div className="space-y-3">
              {smartInsights.map((insight, index) => (
                <InsightCard key={`${insight}-${index}`} insight={insight} index={index} />
              ))}
            </div>
            <button type="button" onClick={() => setReportOpen(true)} className="mt-4 w-full rounded-2xl bg-gradient-to-r from-teal-300 to-violet-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-xl shadow-teal-500/20 transition hover:-translate-y-0.5 focus:outline-none focus:ring-4 focus:ring-teal-300/25">
              Open monthly report card
            </button>
          </GlassPanel>
        </section>
      </div>

      <button
        type="button"
        onClick={() => setIsTransactionModalOpen(true)}
        aria-label="Add transaction"
        className="fixed bottom-6 right-6 z-30 flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-teal-300 via-cyan-300 to-violet-400 text-slate-950 shadow-2xl shadow-cyan-500/30 transition hover:-translate-y-1 hover:scale-105 focus:outline-none focus:ring-4 focus:ring-cyan-300/35"
      >
        <Plus size={30} strokeWidth={2.6} />
      </button>

      {isTransactionModalOpen && <AddTransactionModal onClose={() => setIsTransactionModalOpen(false)} onAdd={addTransaction} />}
      {isGoalModalOpen && <GoalModal onClose={() => setIsGoalModalOpen(false)} onAdd={addGoal} />}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} onChangePin={changePin} onSignOut={signOut} />}
      {reportOpen && <ReportModal report={report} onClose={() => setReportOpen(false)} />}
      {showInstallPrompt && installPrompt ? <InstallPrompt onInstall={installApp} onDismiss={() => setShowInstallPrompt(false)} /> : null}
      {toast && <Toast toast={toast} />}
      {confetti && <Confetti />}
    </main>
  )
}

function LoadingScreen({ copy = 'Preparing your money cockpit' }) {
  return (
    <div className="grid min-h-screen place-items-center px-6 text-[var(--text-main)]">
      <div className="animate-card-in text-center">
        <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-[2rem] border border-white/15 bg-white/10 shadow-2xl shadow-teal-500/20 backdrop-blur-2xl">
          <Wallet className="text-teal-200" size={38} />
        </div>
        <h1 className="text-3xl font-bold sm:text-4xl">Aldrin's Wallet</h1>
        <p className="mt-3 text-sm font-medium text-[var(--text-soft)]">{copy}</p>
      </div>
    </div>
  )
}

function ConfigMissingScreen() {
  return (
    <main className="grid min-h-screen place-items-center px-4 text-[var(--text-main)]">
      <div className="glass-card max-w-lg rounded-[2rem] p-6 text-center">
        <ShieldCheck className="mx-auto mb-4 text-teal-200" size={42} />
        <h1 className="text-2xl font-extrabold">Supabase is not configured yet</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--text-soft)]">
          Add your Supabase values to `.env` using `.env.example`, then restart the app.
        </p>
      </div>
    </main>
  )
}

function AuthScreen() {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    setMessage('')
    const action =
      mode === 'login'
        ? supabase.auth.signInWithPassword({ email, password })
        : supabase.auth.signUp({ email, password })
    const { error: authError } = await action
    setLoading(false)
    if (authError) {
      setError(authError.message)
      return
    }
    if (mode === 'signup') setMessage('Check your email if confirmation is enabled, then sign in.')
  }

  const googleSignIn = async () => {
    setError('')
    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    })
    if (authError) setError(authError.message)
  }

  return (
    <main className="grid min-h-screen place-items-center px-4 text-[var(--text-main)]">
      <form onSubmit={submit} className="glass-card animate-slide-up w-full max-w-md rounded-[2rem] p-6">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-teal-300/15 text-teal-200">
            <Wallet size={30} />
          </div>
          <h1 className="text-3xl font-extrabold">Aldrin's Wallet</h1>
          <p className="mt-2 text-sm text-[var(--text-soft)]">{mode === 'login' ? 'Sign in to your secure cloud wallet.' : 'Create your secure cloud wallet.'}</p>
        </div>
        <div className="space-y-4">
          <InputField label="Email" type="email" value={email} onChange={setEmail} placeholder="you@example.com" />
          <InputField label="Password" type="password" value={password} onChange={setPassword} placeholder="Minimum 6 characters" />
        </div>
        {error ? <p className="mt-4 text-sm font-semibold text-rose-300">{error}</p> : null}
        {message ? <p className="mt-4 text-sm font-semibold text-teal-200">{message}</p> : null}
        <button type="submit" disabled={loading} className="mt-5 w-full rounded-2xl bg-gradient-to-r from-teal-300 to-violet-400 px-5 py-3 font-bold text-slate-950 transition hover:-translate-y-0.5 disabled:cursor-wait disabled:opacity-70">
          {loading ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
        <button type="button" onClick={googleSignIn} className="pill-button mt-3 w-full">
          Continue with Google
        </button>
        <button type="button" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')} className="mt-5 w-full text-sm font-bold text-teal-300">
          {mode === 'login' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
        </button>
      </form>
    </main>
  )
}

function PinScreen({ mode, onSuccess }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (!/^\d{4}$/.test(pin)) {
      setError('Enter a 4-digit PIN.')
      return
    }
    setLoading(true)
    try {
      await onSuccess(pin)
    } catch (submitError) {
      setError(submitError.message)
      setPin('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center px-4 text-[var(--text-main)]">
      <form onSubmit={submit} className="glass-card animate-slide-up w-full max-w-sm rounded-[2rem] p-6 text-center">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl bg-teal-300/15 text-teal-200">
          {mode === 'set' ? <KeyRound size={30} /> : <Lock size={30} />}
        </div>
        <h1 className="text-2xl font-extrabold">{mode === 'set' ? 'Set your wallet PIN' : 'Unlock Aldrin\'s Wallet'}</h1>
        <p className="mt-2 text-sm text-[var(--text-soft)]">{mode === 'set' ? 'Create a 4-digit PIN for this browser.' : 'Enter your 4-digit PIN to continue.'}</p>
        <input
          autoFocus
          inputMode="numeric"
          maxLength={4}
          value={pin}
          onChange={(event) => {
            setError('')
            setPin(event.target.value.replace(/\D/g, '').slice(0, 4))
          }}
          className="mt-6 w-full rounded-2xl border border-[var(--card-border)] bg-[var(--field-bg)] px-5 py-4 text-center text-3xl font-bold text-[var(--text-main)] outline-none transition focus:border-teal-300/60 focus:ring-4 focus:ring-teal-300/15"
          placeholder="0000"
          type="password"
        />
        {error && <p className="mt-3 text-sm font-semibold text-rose-300">{error}</p>}
        <button type="submit" disabled={loading} className="mt-5 w-full rounded-2xl bg-gradient-to-r from-teal-300 to-violet-400 px-5 py-3 font-bold text-slate-950 transition hover:-translate-y-0.5 focus:outline-none focus:ring-4 focus:ring-teal-300/25 disabled:cursor-wait disabled:opacity-70">
          {loading ? 'Checking...' : mode === 'set' ? 'Protect wallet' : 'Unlock'}
        </button>
      </form>
    </main>
  )
}

function Header({ theme, onThemeToggle, onSettings, onExport, userEmail }) {
  const currentDate = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date())

  return (
    <header className="flex flex-col justify-between gap-4 py-4 lg:flex-row lg:items-center">
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-3xl bg-gradient-to-br from-teal-300/25 to-violet-400/25 text-teal-200 ring-1 ring-white/15">
          <Wallet size={25} />
        </div>
        <div>
          <p className="text-sm font-medium text-teal-300">Premium finance tracker</p>
          <h1 className="text-2xl font-extrabold text-[var(--text-main)] sm:text-3xl">Aldrin's Wallet</h1>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="rounded-full border border-[var(--card-border)] bg-[var(--card-tint)] px-4 py-2 text-sm font-medium text-[var(--text-soft)] backdrop-blur">
          {userEmail || currentDate}
        </div>
        <button type="button" onClick={onExport} className="icon-button" aria-label="Export CSV" title="Export CSV">
          <Download size={18} />
        </button>
        <button type="button" onClick={onThemeToggle} className="icon-button" aria-label="Toggle theme" title="Toggle theme">
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button type="button" onClick={onSettings} className="icon-button" aria-label="Settings" title="Settings">
          <Settings size={18} />
        </button>
      </div>
    </header>
  )
}

function SummaryCard({ icon: Icon, label, value, trend, accent, delay, className = '' }) {
  return (
    <article className={`glass-card animate-card-in rounded-[2rem] p-5 transition hover:-translate-y-1 hover:border-white/25 ${className}`} style={{ animationDelay: delay }}>
      <div className="mb-6 flex items-center justify-between gap-3">
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${accent} text-slate-950 shadow-lg`}>
          <Icon size={23} />
        </div>
        <span className="rounded-full border border-[var(--card-border)] bg-[var(--card-tint)] px-3 py-1 text-xs font-semibold text-[var(--text-soft)]">{trend}</span>
      </div>
      <p className="text-sm font-medium text-[var(--text-muted)]">{label}</p>
      <p className="mt-2 text-3xl font-extrabold text-[var(--text-main)]">{value}</p>
    </article>
  )
}

function GlassPanel({ title, icon: Icon, children, className = '' }) {
  return (
    <section className={`glass-card animate-card-in rounded-[2rem] p-5 ${className}`}>
      <div className="mb-5 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--text-main)]">{title}</h2>
          <div className="mt-1 h-1 w-10 rounded-full bg-gradient-to-r from-teal-300 to-violet-400" />
        </div>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--card-tint)] text-teal-300 ring-1 ring-[var(--card-border)]">
          <Icon size={19} />
        </div>
      </div>
      {children}
    </section>
  )
}

function BudgetPanel({ rows, onBudgetChange }) {
  return (
    <GlassPanel title="Monthly budget limits" icon={Flag}>
      <div className="space-y-3">
        {rows.map((row) => {
          const status = row.percent > 100 ? 'danger' : row.percent >= 80 ? 'warning' : 'good'
          return (
            <div key={row.category} className="rounded-3xl border border-[var(--card-border)] bg-[var(--card-tint)] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-[var(--text-main)]">{row.category}</p>
                  <p className="text-sm text-[var(--text-soft)]">{formatMoney(row.used)} of {formatMoney(row.limit)}</p>
                </div>
                <input
                  aria-label={`${row.category} budget`}
                  min="0"
                  type="number"
                  value={row.limit}
                  onChange={(event) => onBudgetChange(row.category, event.target.value)}
                  className="w-32 rounded-2xl border border-[var(--card-border)] bg-[var(--field-bg)] px-3 py-2 text-sm font-semibold text-[var(--text-main)] outline-none focus:border-teal-300/60 focus:ring-4 focus:ring-teal-300/10"
                />
              </div>
              <ProgressBar percent={row.percent} tone={status} />
            </div>
          )
        })}
      </div>
    </GlassPanel>
  )
}

function GoalsPanel({ goals, balance, onAdd, onComplete }) {
  return (
    <GlassPanel title="Savings goals" icon={Target}>
      <button type="button" onClick={onAdd} className="pill-button mb-4">
        <Plus size={16} />
        New goal
      </button>
      {goals.length ? (
        <div className="space-y-3">
          {goals.map((goal) => {
            const progress = Math.min(100, Math.round((Math.max(balance, 0) / goal.target) * 100))
            const ready = progress >= 100 && !goal.completed
            return (
              <div key={goal.id} className="rounded-3xl border border-[var(--card-border)] bg-[var(--card-tint)] p-4 transition hover:-translate-y-0.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-[var(--text-main)]">{goal.name}</p>
                    <p className="mt-1 text-sm text-[var(--text-soft)]">Target {formatMoney(goal.target)}{goal.deadline ? ` by ${formatDate(goal.deadline)}` : ''}</p>
                  </div>
                  {goal.completed ? <span className="rounded-full bg-emerald-400/15 px-3 py-1 text-xs font-bold text-emerald-300">Complete</span> : null}
                </div>
                <div className="mt-4">
                  <ProgressBar percent={progress} tone={ready || goal.completed ? 'good' : 'neutral'} />
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <p className="text-sm font-semibold text-[var(--text-soft)]">{progress}% funded</p>
                  {ready ? (
                    <button type="button" onClick={() => onComplete(goal.id)} className="rounded-full bg-teal-300 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:-translate-y-0.5">
                      Celebrate
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <EmptyState title="No goals yet" copy="Create a goal and track it against your current wallet balance." onAdd={onAdd} action="Add goal" />
      )}
    </GlassPanel>
  )
}

function NetWorthPanel({ items, netWorth, onAdd, onRemove }) {
  const [form, setForm] = useState({ type: 'asset', name: '', amount: '' })

  const submit = (event) => {
    event.preventDefault()
    if (!form.name.trim() || !Number(form.amount)) return
    onAdd({ ...form, name: form.name.trim() })
    setForm({ type: 'asset', name: '', amount: '' })
  }

  return (
    <GlassPanel title="Net worth tracker" icon={ShieldCheck}>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <MiniMetric label="Assets" value={formatMoney(netWorth.assets)} color="#2dd4bf" />
        <MiniMetric label="Liabilities" value={formatMoney(netWorth.liabilities)} color="#fb7185" />
        <MiniMetric label="Net worth" value={formatMoney(netWorth.total)} color="#a78bfa" />
      </div>
      <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[0.75fr_1fr_0.8fr_auto]">
        <select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })} className="field">
          <option value="asset">Asset</option>
          <option value="liability">Liability</option>
        </select>
        <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="field" placeholder="Savings, loan..." />
        <input value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} className="field" type="number" min="1" placeholder="Amount" />
        <button type="submit" className="icon-button" aria-label="Add net worth item"><Plus size={18} /></button>
      </form>
      <div className="mt-4 space-y-2">
        {items.map((item) => (
          <div key={item.id} className="flex items-center justify-between rounded-2xl border border-[var(--card-border)] bg-[var(--card-tint)] px-3 py-2">
            <div>
              <p className="font-semibold text-[var(--text-main)]">{item.name}</p>
              <p className={item.type === 'asset' ? 'text-sm text-emerald-300' : 'text-sm text-rose-300'}>{item.type}</p>
            </div>
            <div className="flex items-center gap-2">
              <p className="font-bold">{formatMoney(item.amount)}</p>
              <button type="button" onClick={() => onRemove(item.id)} className="icon-button-sm" aria-label="Remove item"><Trash2 size={15} /></button>
            </div>
          </div>
        ))}
      </div>
    </GlassPanel>
  )
}

function CalendarPanel({ days, selectedDate, onSelect, transactions }) {
  return (
    <GlassPanel title="Calendar view" icon={CalendarDays}>
      <div className="mb-3 grid grid-cols-7 gap-2 text-center text-xs font-bold text-[var(--text-muted)]">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day}>{day}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-2">
        {days.map((day) => (
          <button
            type="button"
            key={day.key}
            onClick={() => day.date && onSelect(day.date)}
            disabled={!day.date}
            className={`aspect-square rounded-2xl border text-sm font-bold transition focus:outline-none focus:ring-4 focus:ring-teal-300/15 ${
              day.date === selectedDate ? 'border-teal-300 bg-teal-300/20 text-teal-100' : 'border-[var(--card-border)] bg-[var(--card-tint)] text-[var(--text-main)] hover:-translate-y-0.5'
            } ${day.expense ? 'ring-1 ring-rose-400/45' : ''} ${day.income ? 'shadow-[inset_0_-3px_0_rgba(52,211,153,0.8)]' : ''}`}
          >
            {day.day}
          </button>
        ))}
      </div>
      <div className="mt-4 rounded-3xl border border-[var(--card-border)] bg-[var(--card-tint)] p-4">
        <p className="mb-3 text-sm font-bold text-[var(--text-main)]">{formatDate(selectedDate)}</p>
        {transactions.length ? (
          <div className="space-y-2">
            {transactions.map((item) => <CompactTransaction key={item.id} transaction={item} />)}
          </div>
        ) : (
          <p className="text-sm text-[var(--text-soft)]">No transactions on this day.</p>
        )}
      </div>
    </GlassPanel>
  )
}

function TransactionFilters({ filters, onChange, onExport }) {
  return (
    <div className="grid gap-2 lg:grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr_auto]">
      <label className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={17} />
        <input value={filters.query} onChange={(event) => onChange({ ...filters, query: event.target.value })} className="field w-full pl-10" placeholder="Search note, category..." />
      </label>
      <select value={filters.category} onChange={(event) => onChange({ ...filters, category: event.target.value })} className="field">
        {['All', ...expenseCategories, ...incomeCategories].map((category) => <option key={category}>{category}</option>)}
      </select>
      <input type="date" value={filters.start} onChange={(event) => onChange({ ...filters, start: event.target.value })} className="field" />
      <input type="date" value={filters.end} onChange={(event) => onChange({ ...filters, end: event.target.value })} className="field" />
      <button type="button" onClick={onExport} className="icon-button" aria-label="Export CSV"><Download size={18} /></button>
    </div>
  )
}

function TransactionRow({ transaction, isDeleting, onDelete }) {
  const config = categoryConfig[transaction.category] ?? categoryConfig.Other
  const Icon = config.icon
  const isIncome = transaction.type === 'income'

  return (
    <div className={`animate-card-in group grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-3xl border border-[var(--card-border)] bg-[var(--card-tint)] p-3 transition duration-200 hover:-translate-y-0.5 hover:border-teal-300/30 ${isDeleting ? 'scale-[0.98] opacity-0' : 'opacity-100'}`}>
      <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${config.bg} ${config.text}`}>
        <Icon size={21} />
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate font-semibold text-[var(--text-main)]">{transaction.note || transaction.category}</p>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${config.bg} ${config.text}`}>{transaction.category}</span>
          {transaction.recurring ? <span className="inline-flex items-center gap-1 rounded-full bg-cyan-400/15 px-2.5 py-1 text-xs font-bold text-cyan-200"><Repeat2 size={12} />Recurring</span> : null}
        </div>
        <p className="mt-1 text-sm text-[var(--text-soft)]">{formatDate(transaction.date)}</p>
      </div>
      <div className="flex items-center gap-3">
        <p className={`text-right text-base font-bold ${isIncome ? 'text-emerald-300' : 'text-[var(--text-main)]'}`}>
          {isIncome ? '+' : '-'}{formatMoney(transaction.amount)}
        </p>
        <button type="button" onClick={onDelete} aria-label="Delete transaction" className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] opacity-100 transition hover:bg-rose-400/15 hover:text-rose-300 focus:outline-none focus:ring-4 focus:ring-rose-300/20 sm:opacity-0 sm:group-hover:opacity-100">
          <Trash2 size={17} />
        </button>
      </div>
    </div>
  )
}

function CompactTransaction({ transaction }) {
  return (
    <div className="flex items-center justify-between rounded-2xl bg-[var(--field-bg)] px-3 py-2 text-sm">
      <span className="font-semibold text-[var(--text-main)]">{transaction.note || transaction.category}</span>
      <span className={transaction.type === 'income' ? 'font-bold text-emerald-300' : 'font-bold text-rose-300'}>
        {transaction.type === 'income' ? '+' : '-'}{formatMoney(transaction.amount)}
      </span>
    </div>
  )
}

function AddTransactionModal({ onClose, onAdd }) {
  const [form, setForm] = useState({
    amount: '',
    type: 'expense',
    category: 'Food',
    date: todayKey(),
    note: '',
    recurringFrequency: 'none',
  })
  const categories = form.type === 'income' ? incomeCategories : expenseCategories

  const updateField = (field, value) => {
    setForm((current) => {
      const next = { ...current, [field]: value }
      if (field === 'type') next.category = value === 'income' ? 'Salary' : 'Food'
      return next
    })
  }

  const submit = (event) => {
    event.preventDefault()
    const amount = Number(form.amount)
    if (!amount || amount <= 0) return
    onAdd({ ...form, amount, note: form.note.trim() })
  }

  return (
    <ModalShell onClose={onClose}>
      <form onSubmit={submit} className="glass-card animate-slide-up w-full max-w-xl rounded-[2rem] p-5 shadow-2xl">
        <ModalHeader title="Add transaction" copy="A clean record today, a calmer month tomorrow." onClose={onClose} />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className="field-label">Amount</span>
            <div className="flex items-center rounded-2xl border border-[var(--card-border)] bg-[var(--field-bg)] px-4 focus-within:border-teal-300/60 focus-within:ring-4 focus-within:ring-teal-300/10">
              <IndianRupee size={18} className="text-[var(--text-muted)]" />
              <input required min="1" step="1" type="number" value={form.amount} onChange={(event) => updateField('amount', event.target.value)} className="w-full bg-transparent px-3 py-3 text-[var(--text-main)] outline-none placeholder:text-[var(--text-muted)]" placeholder="4500" />
            </div>
          </label>
          <SelectField label="Type" value={form.type} onChange={(value) => updateField('type', value)} options={['expense', 'income']} />
          <SelectField label="Category" value={form.category} onChange={(value) => updateField('category', value)} options={categories} />
          <InputField label="Date" type="date" value={form.date} onChange={(value) => updateField('date', value)} />
          <InputField label="Note" value={form.note} onChange={(value) => updateField('note', value)} placeholder="Optional" />
          <label className="sm:col-span-2">
            <span className="field-label">Recurring</span>
            <select value={form.recurringFrequency} onChange={(event) => updateField('recurringFrequency', event.target.value)} className="field w-full">
              <option value="none">Not recurring</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </label>
        </div>
        <button type="submit" className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-teal-300 to-violet-400 px-5 py-3 font-bold text-slate-950 shadow-xl shadow-teal-500/20 transition hover:-translate-y-0.5 focus:outline-none focus:ring-4 focus:ring-teal-300/25">
          <CircleDollarSign size={20} />
          Add to wallet
        </button>
      </form>
    </ModalShell>
  )
}

function GoalModal({ onClose, onAdd }) {
  const [form, setForm] = useState({ name: '', target: '', deadline: '' })
  const submit = (event) => {
    event.preventDefault()
    if (!form.name.trim() || !Number(form.target)) return
    onAdd({ ...form, name: form.name.trim() })
  }
  return (
    <ModalShell onClose={onClose}>
      <form onSubmit={submit} className="glass-card animate-slide-up w-full max-w-lg rounded-[2rem] p-5 shadow-2xl">
        <ModalHeader title="New savings goal" copy="Give your future money a destination." onClose={onClose} />
        <div className="grid gap-4">
          <InputField label="Goal name" value={form.name} onChange={(value) => setForm({ ...form, name: value })} placeholder="Emergency fund" />
          <InputField label="Target amount" type="number" value={form.target} onChange={(value) => setForm({ ...form, target: value })} placeholder="250000" />
          <InputField label="Deadline" type="date" value={form.deadline} onChange={(value) => setForm({ ...form, deadline: value })} />
        </div>
        <button type="submit" className="mt-5 w-full rounded-2xl bg-gradient-to-r from-teal-300 to-violet-400 px-5 py-3 font-bold text-slate-950">Create goal</button>
      </form>
    </ModalShell>
  )
}

function SettingsModal({ onClose, onChangePin, onSignOut }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const submit = async (event) => {
    event.preventDefault()
    if (!/^\d{4}$/.test(pin)) {
      setError('Use exactly 4 digits.')
      return
    }
    setLoading(true)
    try {
      await onChangePin(pin)
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setLoading(false)
    }
  }
  return (
    <ModalShell onClose={onClose}>
      <form onSubmit={submit} className="glass-card animate-slide-up w-full max-w-md rounded-[2rem] p-5 shadow-2xl">
        <ModalHeader title="Settings" copy="Update your local wallet protection." onClose={onClose} />
        <InputField label="New 4-digit PIN" value={pin} onChange={(value) => { setPin(value.replace(/\D/g, '').slice(0, 4)); setError('') }} placeholder="0000" type="password" />
        {error && <p className="mt-3 text-sm font-semibold text-rose-300">{error}</p>}
        <button type="submit" disabled={loading} className="mt-5 w-full rounded-2xl bg-gradient-to-r from-teal-300 to-violet-400 px-5 py-3 font-bold text-slate-950 disabled:cursor-wait disabled:opacity-70">
          {loading ? 'Saving...' : 'Change PIN'}
        </button>
        <button type="button" onClick={onSignOut} className="mt-3 w-full rounded-2xl border border-rose-300/25 bg-rose-400/10 px-5 py-3 font-bold text-rose-200 transition hover:bg-rose-400/15">
          Sign out
        </button>
      </form>
    </ModalShell>
  )
}

function ReportModal({ report, onClose }) {
  return (
    <ModalShell onClose={onClose}>
      <div className="glass-card animate-slide-up w-full max-w-2xl rounded-[2rem] p-5 shadow-2xl">
        <ModalHeader title="Monthly report card" copy="A stylish pulse check for this month." onClose={onClose} />
        <div className="grid gap-3 sm:grid-cols-2">
          <ReportTile icon={Trophy} label="Top spending category" value={report.topCategory} detail={formatMoney(report.topCategoryAmount)} />
          <ReportTile icon={TrendingDown} label="Biggest expense" value={report.biggestExpenseLabel} detail={formatMoney(report.biggestExpenseAmount)} />
          <ReportTile icon={PiggyBank} label="Total saved" value={formatMoney(report.totalSaved)} detail={`${report.savedDelta >= 0 ? '+' : '-'}${formatMoney(Math.abs(report.savedDelta))} vs last month`} />
          <ReportTile icon={TrendingUp} label="Savings rate" value={`${report.savingsRate}%`} detail={`${report.rateDelta >= 0 ? 'Up' : 'Down'} ${Math.abs(report.rateDelta)}% vs last month`} />
        </div>
      </div>
    </ModalShell>
  )
}

function ModalShell({ children }) {
  return (
    <div className="animate-fade-in fixed inset-0 z-40 flex items-end justify-center bg-slate-950/70 px-4 pb-4 backdrop-blur-sm sm:items-center sm:pb-0">
      {children}
    </div>
  )
}

function ModalHeader({ title, copy, onClose }) {
  return (
    <div className="mb-5 flex items-center justify-between gap-4">
      <div>
        <h2 className="text-xl font-bold text-[var(--text-main)]">{title}</h2>
        <p className="mt-1 text-sm text-[var(--text-soft)]">{copy}</p>
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="icon-button">
        <X size={20} />
      </button>
    </div>
  )
}

function InputField({ label, value, onChange, type = 'text', placeholder = '' }) {
  return (
    <label>
      <span className="field-label">{label}</span>
      <input required={label !== 'Deadline' && label !== 'Note'} type={type} value={value} onChange={(event) => onChange(event.target.value)} className="field w-full" placeholder={placeholder} />
    </label>
  )
}

function SelectField({ label, value, onChange, options }) {
  return (
    <label>
      <span className="field-label">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className="field w-full">
        {options.map((option) => <option key={option} value={option}>{option[0].toUpperCase() + option.slice(1)}</option>)}
      </select>
    </label>
  )
}

function EmptyState({ title, copy, onAdd, action }) {
  return (
    <div className="rounded-3xl border border-dashed border-[var(--card-border)] bg-[var(--card-tint)] p-8 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-3xl bg-teal-300/15 text-teal-200">
        <ReceiptText size={24} />
      </div>
      <p className="text-lg font-bold text-[var(--text-main)]">{title}</p>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[var(--text-soft)]">{copy}</p>
      <button type="button" onClick={onAdd} className="pill-button mt-5">{action}</button>
    </div>
  )
}

function MigrationBanner({ onMigrate, onDismiss }) {
  return (
    <div className="glass-card animate-card-in rounded-[2rem] p-5">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <p className="text-lg font-extrabold text-[var(--text-main)]">Move your local wallet to Supabase?</p>
          <p className="mt-1 text-sm leading-6 text-[var(--text-soft)]">
            Existing browser data was found. Migrate it to encrypted cloud storage, then the local copy will be cleared.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onMigrate} className="rounded-full bg-teal-300 px-4 py-2 text-sm font-bold text-slate-950 transition hover:-translate-y-0.5">
            Migrate
          </button>
          <button type="button" onClick={onDismiss} className="pill-button">
            Not now
          </button>
        </div>
      </div>
    </div>
  )
}

function InsightCard({ insight, index }) {
  return (
    <div className="animate-card-in rounded-3xl border border-[var(--card-border)] bg-[var(--card-tint)] p-4 text-sm leading-6 text-[var(--text-soft)] transition hover:border-teal-300/30" style={{ animationDelay: `${index * 90}ms` }}>
      <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-2xl bg-teal-300/15 text-teal-200">
        <CheckCircle2 size={18} />
      </div>
      {insight}
    </div>
  )
}

function MiniMetric({ color, label, value }) {
  return (
    <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--card-tint)] px-3 py-2">
      <div className="flex items-center gap-2 text-sm text-[var(--text-soft)]">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
        {label}
      </div>
      <p className="mt-1 text-sm font-semibold text-[var(--text-main)]">{value}</p>
    </div>
  )
}

function ReportTile({ icon: Icon, label, value, detail }) {
  return (
    <div className="rounded-3xl border border-[var(--card-border)] bg-[var(--card-tint)] p-5">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-300/15 text-teal-200">
        <Icon size={21} />
      </div>
      <p className="text-sm text-[var(--text-muted)]">{label}</p>
      <p className="mt-1 text-xl font-extrabold text-[var(--text-main)]">{value}</p>
      <p className="mt-2 text-sm font-semibold text-[var(--text-soft)]">{detail}</p>
    </div>
  )
}

function ProgressBar({ percent, tone = 'neutral' }) {
  const width = Math.min(100, Math.max(0, percent))
  const color = tone === 'danger' ? 'bg-rose-400' : tone === 'warning' ? 'bg-amber-300' : tone === 'good' ? 'bg-teal-300' : 'bg-violet-300'
  return (
    <div>
      <div className="h-3 overflow-hidden rounded-full bg-[var(--field-bg)]">
        <div className={`h-full rounded-full ${color} transition-all duration-500`} style={{ width: `${width}%` }} />
      </div>
      <p className="mt-1 text-right text-xs font-bold text-[var(--text-muted)]">{percent}%</p>
    </div>
  )
}

function Toast({ toast }) {
  const tone = toast.tone === 'danger' ? 'border-rose-300/40 text-rose-100' : toast.tone === 'warning' ? 'border-amber-300/40 text-amber-100' : 'border-teal-300/40 text-teal-100'
  return (
    <div className={`animate-slide-up fixed right-4 top-4 z-50 max-w-sm rounded-3xl border bg-slate-950/90 px-4 py-3 text-sm font-semibold shadow-2xl backdrop-blur ${tone}`}>
      {toast.message}
    </div>
  )
}

function InstallPrompt({ onInstall, onDismiss }) {
  return (
    <div className="glass-card animate-slide-up fixed bottom-24 left-4 z-40 max-w-sm rounded-[2rem] p-4 shadow-2xl">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-teal-300/15 text-teal-200">
          <Download size={20} />
        </div>
        <div>
          <p className="font-bold text-[var(--text-main)]">Install Aldrin's Wallet</p>
          <p className="mt-1 text-sm leading-5 text-[var(--text-soft)]">Add it to your home screen for a fast, app-like experience.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={onInstall} className="rounded-full bg-teal-300 px-4 py-2 text-sm font-bold text-slate-950 transition hover:-translate-y-0.5">
              Install
            </button>
            <button type="button" onClick={onDismiss} className="pill-button px-4 py-2">
              Later
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Confetti() {
  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {Array.from({ length: 26 }, (_, index) => (
        <span key={index} className="confetti-piece" style={{ left: `${(index * 37) % 100}%`, animationDelay: `${index * 35}ms`, background: index % 3 === 0 ? '#2dd4bf' : index % 3 === 1 ? '#a78bfa' : '#fbbf24' }} />
      ))}
    </div>
  )
}

function LegendDot({ color, label }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-3 w-3 rounded-full" style={{ background: color }} />
      {label}
    </span>
  )
}

function sumTransactions(transactions, filters = {}) {
  return transactions
    .filter((item) => {
      if (filters.type && item.type !== filters.type) return false
      if (filters.category && item.category !== filters.category) return false
      if (filters.month && !item.date.startsWith(filters.month)) return false
      return true
    })
    .reduce((sum, item) => sum + Number(item.amount), 0)
}

function calculateTotals(transactions) {
  const income = sumTransactions(transactions, { type: 'income' })
  const expenses = sumTransactions(transactions, { type: 'expense' })
  const monthIncome = sumTransactions(transactions, { type: 'income', month: thisMonthKey })
  const monthExpenses = sumTransactions(transactions, { type: 'expense', month: thisMonthKey })
  return { balance: income - expenses, income, expenses, monthIncome, monthExpenses }
}

function calculateSavingsRates(transactions) {
  const currentIncome = sumTransactions(transactions, { type: 'income', month: thisMonthKey })
  const currentExpenses = sumTransactions(transactions, { type: 'expense', month: thisMonthKey })
  const lastIncome = sumTransactions(transactions, { type: 'income', month: lastMonthKey })
  const lastExpenses = sumTransactions(transactions, { type: 'expense', month: lastMonthKey })
  const current = currentIncome ? Math.round(((currentIncome - currentExpenses) / currentIncome) * 100) : 0
  const previous = lastIncome ? Math.round(((lastIncome - lastExpenses) / lastIncome) * 100) : 0
  return { current, previous, delta: current - previous }
}

function calculateForecastBalance(transactions) {
  const totals = calculateTotals(transactions)
  const now = new Date()
  const day = Math.max(1, now.getDate())
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const projectedMonthlyExpenses = totals.monthExpenses ? Math.round((totals.monthExpenses / day) * daysInMonth) : 0
  return totals.balance - Math.max(0, projectedMonthlyExpenses - totals.monthExpenses)
}

function calculateNetWorth(items) {
  const assets = items.filter((item) => item.type === 'asset').reduce((sum, item) => sum + Number(item.amount), 0)
  const liabilities = items.filter((item) => item.type === 'liability').reduce((sum, item) => sum + Number(item.amount), 0)
  return { assets, liabilities, total: assets - liabilities }
}

function buildSmartInsights(transactions, totals, savingsRate, seed) {
  if (!transactions.length) return ['Add your first transaction to unlock smart, local insights.']
  const monthExpensesByCategory = expenseCategories
    .map((category) => ({
      category,
      value: sumTransactions(transactions, { type: 'expense', category, month: thisMonthKey }),
    }))
    .sort((a, b) => b.value - a.value)
  const top = monthExpensesByCategory[0]
  const biggest = transactions
    .filter((item) => item.type === 'expense' && item.date.startsWith(thisMonthKey))
    .sort((a, b) => b.amount - a.amount)[0]
  const forecast = calculateForecastBalance(transactions)
  const food = monthExpensesByCategory.find((item) => item.category === 'Food')
  const foodShare = totals.monthIncome && food?.value ? Math.round((food.value / totals.monthIncome) * 100) : 0
  const options = [
    top?.value ? `Your top spending category this month is ${top.category} at ${formatMoney(top.value)}.` : 'No expenses have been logged this month yet.',
    food?.value ? `Food is ${foodShare}% of this month's income. A common target is around 20%.` : 'Food spending is quiet this month.',
    `Your savings rate is ${savingsRate.current}%, ${savingsRate.delta >= 0 ? 'up' : 'down'} ${Math.abs(savingsRate.delta)}% from last month.`,
    biggest ? `Your biggest expense this month was ${biggest.category} at ${formatMoney(biggest.amount)}.` : 'No single large expense stands out this month.',
    `At this pace, your end-of-month balance is projected around ${formatMoney(forecast)}.`,
  ]
  return rotate(options, seed).slice(0, 5)
}

function buildReport(transactions) {
  const categoryRows = expenseCategories
    .map((category) => ({ category, value: sumTransactions(transactions, { type: 'expense', category, month: thisMonthKey }) }))
    .sort((a, b) => b.value - a.value)
  const biggestExpense = transactions
    .filter((item) => item.type === 'expense' && item.date.startsWith(thisMonthKey))
    .sort((a, b) => b.amount - a.amount)[0]
  const currentIncome = sumTransactions(transactions, { type: 'income', month: thisMonthKey })
  const currentExpenses = sumTransactions(transactions, { type: 'expense', month: thisMonthKey })
  const lastIncome = sumTransactions(transactions, { type: 'income', month: lastMonthKey })
  const lastExpenses = sumTransactions(transactions, { type: 'expense', month: lastMonthKey })
  const totalSaved = currentIncome - currentExpenses
  const lastSaved = lastIncome - lastExpenses
  const rates = calculateSavingsRates(transactions)
  return {
    topCategory: categoryRows[0]?.value ? categoryRows[0].category : 'None yet',
    topCategoryAmount: categoryRows[0]?.value || 0,
    biggestExpenseLabel: biggestExpense ? biggestExpense.category : 'None yet',
    biggestExpenseAmount: biggestExpense?.amount || 0,
    totalSaved,
    savedDelta: totalSaved - lastSaved,
    savingsRate: rates.current,
    rateDelta: rates.delta,
  }
}

function buildCalendarDays(transactions) {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth(), 1)
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const blanks = Array.from({ length: first.getDay() }, (_, index) => ({ key: `blank-${index}`, day: '', date: '' }))
  const days = Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1
    const date = `${thisMonthKey}-${String(day).padStart(2, '0')}`
    const dayTransactions = transactions.filter((item) => item.date === date)
    return {
      key: date,
      day,
      date,
      income: dayTransactions.some((item) => item.type === 'income'),
      expense: dayTransactions.some((item) => item.type === 'expense'),
    }
  })
  return [...blanks, ...days]
}

function generateRecurringTransactions(transactions) {
  const today = todayKey()
  const generated = []
  const updated = transactions.map((item) => {
    if (!item.recurring || !item.recurringFrequency) return item
    let cursor = addInterval(item.lastGeneratedDate || item.date, item.recurringFrequency)
    let latest = item.lastGeneratedDate || item.date
    let count = 0
    while (cursor <= today && count < 24) {
      generated.push({
        ...item,
        id: crypto.randomUUID(),
        date: cursor,
        note: item.note ? `${item.note} (auto)` : `${item.category} (auto)`,
        recurringParentId: item.recurringParentId || item.id,
        lastGeneratedDate: cursor,
      })
      latest = cursor
      cursor = addInterval(cursor, item.recurringFrequency)
      count += 1
    }
    return latest === (item.lastGeneratedDate || item.date) ? item : { ...item, lastGeneratedDate: latest }
  })
  return { nextTransactions: [...generated, ...updated], count: generated.length }
}

function applyRecurringAtLoad(data) {
  const { nextTransactions } = generateRecurringTransactions(data.transactions || [])
  return { ...data, transactions: nextTransactions }
}

function addInterval(dateString, frequency) {
  const date = new Date(`${dateString}T00:00:00`)
  if (frequency === 'weekly') date.setDate(date.getDate() + 7)
  if (frequency === 'monthly') date.setMonth(date.getMonth() + 1)
  return date.toISOString().slice(0, 10)
}

function csvCell(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`
}

function rotate(items, seed) {
  const offset = seed % items.length
  return [...items.slice(offset), ...items.slice(0, offset)]
}

const tooltipStyle = {
  background: 'rgba(15, 23, 42, 0.94)',
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: '18px',
  color: '#f8fafc',
  boxShadow: '0 20px 50px rgba(0,0,0,0.35)',
}

export default App
