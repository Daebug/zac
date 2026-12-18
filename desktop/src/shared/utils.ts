import { addMonths, differenceInDays, differenceInYears, format, parseISO } from 'date-fns'
import type { MemberStatus, Transaction } from './types'

// Same rules as the phone app's src/lib/utils.ts
const DATE_FORMAT = 'yyyy-MM-dd'
const currencyFormatter = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })

export const MAX_AMOUNT = 99_999_999.99
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export const today = () => format(new Date(), DATE_FORMAT)
export const nowIso = () => new Date().toISOString()

export function daysUntil(dateStr: string): number {
  return differenceInDays(parseISO(dateStr), new Date())
}

export function getMemberStatus(expiryDate: string, warningDays: number): MemberStatus {
  const diff = daysUntil(expiryDate)
  if (diff < 0) return 'expired'
  if (diff <= warningDays) return 'expiring_soon'
  return 'active'
}

export function computeExpiryDate(fromDate: string, durationMonths: number): string {
  return format(addMonths(parseISO(fromDate), durationMonths), DATE_FORMAT)
}

// A renewal extends from the current expiry while it is still valid, otherwise from today
export function computeRenewalDate(expiryDate: string, durationMonths: number): string {
  return computeExpiryDate(daysUntil(expiryDate) < 0 ? today() : expiryDate, durationMonths)
}

export const formatCurrency = (amount: number) => currencyFormatter.format(amount)
export const formatDate = (dateStr: string) => format(parseISO(dateStr), 'MMM d, yyyy')
export const formatDateTime = (isoStr: string) => format(parseISO(isoStr), 'MMM d, yyyy h:mm a')

export function calcAge(birthDate: string | null): number | null {
  return birthDate ? differenceInYears(new Date(), parseISO(birthDate)) : null
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

// Parses a money field; null unless it is a number from `min` up to MAX_AMOUNT
export function parseAmount(text: string, min = 0): number | null {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < min || value > MAX_AMOUNT) return null
  return Math.round(value * 100) / 100
}

export function summarize(list: Transaction[]) {
  let income = 0
  let expenses = 0
  for (const { type, amount } of list) {
    if (type === 'income') income += amount
    else expenses += amount
  }
  return { income, expenses, balance: income - expenses }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong'
}
