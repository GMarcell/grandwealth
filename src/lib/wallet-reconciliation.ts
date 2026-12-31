export const WALLET_ADJUSTMENT_EPSILON = 0.000001

export interface ReconciliationPreview {
  recordedBalance: number
  realBalance: number
  difference: number
  hasDifference: boolean
  canConfirm: boolean
  archived: boolean
}

export function buildReconciliationPreview(input: {
  recordedBalance: number
  realBalance: number
  archived?: boolean
}): ReconciliationPreview {
  const difference = input.realBalance - input.recordedBalance
  const hasDifference = Math.abs(difference) > WALLET_ADJUSTMENT_EPSILON
  const archived = input.archived ?? false
  return {
    recordedBalance: input.recordedBalance,
    realBalance: input.realBalance,
    difference,
    hasDifference,
    canConfirm: hasDifference && !archived,
    archived,
  }
}

export function balancesMatch(a: number, b: number): boolean {
  return Math.abs(a - b) <= WALLET_ADJUSTMENT_EPSILON
}
