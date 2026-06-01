async function requestJson(path, options = {}) {
  const { token, ...rest } = options
  const response = await fetch(path, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(rest.headers || {}),
    },
  })

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data.error || 'Something went wrong.')
  }
  return data
}

export const fetchWallet = (token) => requestJson('/api/wallet', { token })

export const saveWallet = (token, walletData) =>
  requestJson('/api/wallet', {
    token,
    method: 'PUT',
    body: JSON.stringify(walletData),
  })

export const migrateWallet = (token, walletData) =>
  requestJson('/api/wallet', {
    token,
    method: 'POST',
    body: JSON.stringify(walletData),
  })

export const fetchPinStatus = (token) => requestJson('/api/pin', { token })

export const setPin = (token, pin) =>
  requestJson('/api/pin', {
    token,
    method: 'POST',
    body: JSON.stringify({ pin }),
  })

export const verifyPin = (token, pin) =>
  requestJson('/api/pin', {
    token,
    method: 'PUT',
    body: JSON.stringify({ pin }),
  })
