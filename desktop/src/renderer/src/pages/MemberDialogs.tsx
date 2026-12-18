import { isValid, parseISO } from 'date-fns'
import { useState } from 'react'
import {
  ARCHER_CATEGORIES, GENDERS, PAYMENT_MODES, type Member, type MemberInput, type Settings,
} from '@shared/types'
import { computeExpiryDate, computeRenewalDate, DATE_RE, formatDate, parseAmount, today } from '@shared/utils'
import { call } from '../api'
import { attempt, Button, Dialog, Field, SelectInput } from '../ui'

const isDate = (value: string) => DATE_RE.test(value) && isValid(parseISO(value))

type MemberForm = Omit<MemberInput, 'fee'> & { fee: string }

function initialValues(member: Member | undefined, settings: Settings): MemberForm {
  if (member) {
    return {
      name: member.name,
      gender: member.gender ?? '',
      birth_date: member.birth_date ?? '',
      category: member.category ?? '',
      contact: member.contact ?? '',
      address: member.address ?? '',
      date_joined: member.date_joined,
      fee: String(member.fee),
      expiry_date: member.expiry_date,
      notes: member.notes ?? '',
    }
  }
  const joined = today()
  return {
    name: '', gender: '', birth_date: '', category: '', contact: '', address: '', notes: '',
    date_joined: joined,
    fee: String(settings.default_fee),
    expiry_date: computeExpiryDate(joined, settings.default_duration_months),
  }
}

// Add or edit a member. Adding one with a fee also records the fee in Funds.
export function MemberDialog({ member, settings, onClose }: { member?: Member; settings: Settings; onClose: () => void }) {
  const [values, setValues] = useState(() => initialValues(member, settings))
  const [expiryTouched, setExpiryTouched] = useState(Boolean(member))
  const [showErrors, setShowErrors] = useState(false)

  const set = (key: keyof MemberForm) => (value: string) => setValues(current => {
    const next = { ...current, [key]: value }
    // A new member's expiry follows the join date until it is changed by hand
    if (key === 'date_joined' && !expiryTouched && isDate(value)) {
      next.expiry_date = computeExpiryDate(value, settings.default_duration_months)
    }
    return next
  })

  const fee = parseAmount(values.fee)
  const errors = {
    name: values.name.trim() ? undefined : 'Enter a name',
    date_joined: isDate(values.date_joined) ? undefined : 'Pick a date',
    expiry_date: isDate(values.expiry_date) ? undefined : 'Pick a date',
    birth_date: !values.birth_date || isDate(values.birth_date) ? undefined : 'Pick a date',
    fee: fee === null ? 'Enter an amount of 0 or more' : undefined,
  }
  const shown = (key: keyof typeof errors) => (showErrors ? errors[key] : undefined)

  const save = () => {
    if (Object.values(errors).some(Boolean) || fee === null) {
      setShowErrors(true)
      return
    }
    const input: MemberInput = { ...values, fee }
    void attempt(
      () => (member ? call('updateMember', { id: member.id, input }) : call('createMember', input)),
      member ? 'Member saved' : `${input.name.trim()} added`,
    ).then(ok => ok && onClose())
  }

  const text = (key: keyof MemberForm, type = 'text') => (
    <input className="input" type={type} value={values[key]} onChange={event => set(key)(event.target.value)} />
  )

  return (
    <Dialog
      title={member ? 'Edit Member' : 'Add Member'}
      onClose={onClose}
      onSubmit={save}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></>}
    >
      <div className="form-grid">
        <Field label="Name" required error={shown('name')} wide>{text('name')}</Field>
        <Field label="Category">
          <SelectInput value={values.category} onChange={set('category')} options={ARCHER_CATEGORIES} placeholder="Not set" />
        </Field>
        <Field label="Gender">
          <SelectInput value={values.gender} onChange={set('gender')} options={GENDERS} placeholder="Not set" />
        </Field>
        <Field label="Date of birth" error={shown('birth_date')}>{text('birth_date', 'date')}</Field>
        <Field label="Phone / email">{text('contact')}</Field>
        <Field label="Address" wide>{text('address')}</Field>
        <Field label="Date joined" required error={shown('date_joined')}>{text('date_joined', 'date')}</Field>
        <Field label="Expiry date" required error={shown('expiry_date')}
          hint={member ? undefined : `${settings.default_duration_months} months from joining`}>
          <input className="input" type="date" value={values.expiry_date} onChange={(event) => {
            setExpiryTouched(true)
            set('expiry_date')(event.target.value)
          }} />
        </Field>
        <Field label="Membership fee (₱)" required error={shown('fee')}
          hint={member ? 'Changing this does not add a payment.' : 'Recorded in Funds when more than 0.'}>
          {text('fee', 'number')}
        </Field>
        <Field label="Notes" wide>
          <textarea className="input" value={values.notes} onChange={event => set('notes')(event.target.value)} />
        </Field>
      </div>
    </Dialog>
  )
}

// Extends a membership and records the payment, like the phone's Renew screen
export function RenewDialog({ member, settings, onClose }: { member: Member; settings: Settings; onClose: () => void }) {
  const [expiryDate, setExpiryDate] = useState(() => computeRenewalDate(member.expiry_date, settings.default_duration_months))
  const [amountText, setAmountText] = useState(String(member.fee))
  const [paymentDate, setPaymentDate] = useState(today)
  const [paymentMode, setPaymentMode] = useState<string>(PAYMENT_MODES[0])
  const amount = parseAmount(amountText)
  const valid = amount !== null && isDate(expiryDate) && isDate(paymentDate)

  const save = () => {
    if (!valid || amount === null) return
    void attempt(
      () => call('renewMember', {
        id: member.id,
        renewal: { expiry_date: expiryDate, amount, date: paymentDate, payment_mode: paymentMode },
      }),
      `${member.name} renewed to ${formatDate(expiryDate)}`,
    ).then(ok => ok && onClose())
  }

  return (
    <Dialog
      title={`Renew ${member.name}`}
      onClose={onClose}
      onSubmit={save}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" icon="refresh" disabled={!valid}>Renew</Button></>}
    >
      <p className="muted" style={{ margin: 0 }}>Currently expires {formatDate(member.expiry_date)}.</p>
      <div className="form-grid">
        <Field label="New expiry date" required>
          <input className="input" type="date" value={expiryDate} onChange={event => setExpiryDate(event.target.value)} />
        </Field>
        <Field label="Amount paid (₱)" required error={amount === null ? 'Enter an amount of 0 or more' : undefined}>
          <input className="input" type="number" value={amountText} onChange={event => setAmountText(event.target.value)} />
        </Field>
        <Field label="Payment date" required>
          <input className="input" type="date" value={paymentDate} onChange={event => setPaymentDate(event.target.value)} />
        </Field>
        <Field label="Payment mode">
          <SelectInput value={paymentMode} onChange={setPaymentMode} options={PAYMENT_MODES} />
        </Field>
      </div>
    </Dialog>
  )
}
