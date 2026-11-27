'use client'

import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from '@/components/ui/select'
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle
} from '@/components/ui/card'
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog'
import {
    calculatePaymentSchedule,
    paymentPlanEndDate,
    validatePaymentPlan,
    validateInitialPayment,
    type SavePaymentPlanInput,
    type PaymentPlanInput,
    type RecordedPayment
} from '@/lib/payments'

interface Payment extends RecordedPayment {
    id: number
    currency: string
    method: string | null
    reference: string | null
    notes: string | null
}
interface Quotation {
    id: number
    number: string
    totalCents: number
    currency: string
    estimatedTravelDate: string
}
interface PaymentData {
    plan: PaymentPlanInput | null
    payments: Payment[]
    summary: ReturnType<typeof calculatePaymentSchedule> | null
    quotations: Quotation[]
}
const today = () =>
    new Date().toLocaleDateString('en-CA', { timeZone: 'America/Costa_Rica' })
const money = (cents: number, currency: string) =>
    new Intl.NumberFormat('es-CR', { style: 'currency', currency }).format(
        cents / 100
    )
const date = (value: string) =>
    new Intl.DateTimeFormat('es-CR', {
        dateStyle: 'medium',
        timeZone: 'UTC'
    }).format(new Date(`${value}T00:00:00Z`))
async function fetchJson(url: string, init?: RequestInit) {
    const response = await fetch(url, init)
    const body = await response.json().catch(() => null)
    if (!response.ok)
        throw new Error(body?.error || 'No se pudo completar la operación')
    return body
}

const PAYMENT_METHODS = ['Transferencia', 'Efectivo', 'SINPE'] as const

function PaymentMethodSelect({
    id,
    value,
    onChange
}: {
    id: string
    value: string
    onChange: (value: string) => void
}) {
    return (
        <Select
            value={value}
            onValueChange={(next) => {
                if (next) onChange(next)
            }}
        >
            <SelectTrigger id={id} className="h-9 w-full">
                <SelectValue>{value || 'Selecciona un método'}</SelectValue>
            </SelectTrigger>
            <SelectContent>
                {value &&
                    !PAYMENT_METHODS.some((method) => method === value) && (
                        <SelectItem value={value}>
                            {value} (registrado)
                        </SelectItem>
                    )}
                {PAYMENT_METHODS.map((method) => (
                    <SelectItem key={method} value={method}>
                        {method}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    )
}

function PlanForm({
    plan,
    quotations,
    payments,
    saving,
    onSave
}: {
    plan: PaymentPlanInput | null
    quotations: Quotation[]
    payments: Payment[]
    saving: boolean
    onSave: (plan: SavePaymentPlanInput) => void
}) {
    const [values, setValues] = useState<PaymentPlanInput>(
        plan || {
            totalCents: 0,
            currency: 'EUR',
            startDate: today(),
            estimatedTravelDate: '',
            paymentDay: 30,
            quotationId: null
        }
    )
    const [amount, setAmount] = useState(
        plan ? String(plan.totalCents / 100) : ''
    )
    const firstPayment =
        payments.find((payment) => payment.id === plan?.initialPaymentId) ||
        (plan
            ? [...payments].sort(
                  (a, b) => a.paidOn.localeCompare(b.paidOn) || a.id - b.id
              )[0]
            : undefined)
    const [includeFirstPayment, setIncludeFirstPayment] =
        useState(!!firstPayment)
    const [firstAmount, setFirstAmount] = useState(
        firstPayment ? String(firstPayment.amountCents / 100) : ''
    )
    const [firstPaidOn, setFirstPaidOn] = useState(
        firstPayment?.paidOn || today()
    )
    const [firstMethod, setFirstMethod] = useState(
        firstPayment?.method || 'Transferencia'
    )
    const [firstReference, setFirstReference] = useState(
        firstPayment?.reference || ''
    )
    const [monthlyAmount, setMonthlyAmount] = useState(
        plan?.installmentAmountCents
            ? String(plan.installmentAmountCents / 100)
            : ''
    )
    const input: SavePaymentPlanInput = {
        ...values,
        totalCents: Math.round(Number(amount) * 100),
        distributionMode: values.distributionMode || 'equal',
        installmentAmountCents:
            values.distributionMode === 'fixed'
                ? Math.round(Number(monthlyAmount) * 100)
                : null,
        ...(includeFirstPayment
            ? {
                  initialPayment: {
                      amountCents: Math.round(Number(firstAmount) * 100),
                      paidOn: firstPaidOn,
                      method: firstMethod,
                      reference: firstReference,
                      notes: firstPayment?.notes || undefined
                  }
              }
            : {})
    }
    const inputError =
        validatePaymentPlan(input) ||
        (input.initialPayment
            ? validateInitialPayment(input.initialPayment)
            : null)
    const preview = !inputError
        ? calculatePaymentSchedule(input, [
              ...payments.filter((payment) => payment.id !== firstPayment?.id),
              ...(input.initialPayment
                  ? [
                        {
                            ...input.initialPayment,
                            installmentDate:
                                firstPayment?.installmentDate ?? null
                        }
                    ]
                  : [])
          ])
        : null
    const change = <K extends keyof PaymentPlanInput>(
        key: K,
        value: PaymentPlanInput[K]
    ) => setValues((previous) => ({ ...previous, [key]: value }))
    const selectedQuotation = quotations.find(
        (row) => row.id === values.quotationId
    )
    return (
        <form
            className="space-y-4 [&_label]:whitespace-nowrap"
            onSubmit={(event) => {
                event.preventDefault()
                if (inputError) {
                    toast.error(inputError)
                    return
                }
                onSave(input)
            }}
        >
            <div className="space-y-2">
                <Label htmlFor="payment-quotation">Origen del monto</Label>
                <Select
                    value={
                        values.quotationId
                            ? String(values.quotationId)
                            : 'custom'
                    }
                    onValueChange={(value) => {
                        const quotation = quotations.find(
                            (row) => String(row.id) === value
                        )
                        if (!quotation) {
                            change('quotationId', null)
                            return
                        }
                        setValues((previous) => ({
                            ...previous,
                            quotationId: quotation.id,
                            totalCents: quotation.totalCents,
                            currency: quotation.currency,
                            estimatedTravelDate:
                                quotation.estimatedTravelDate ||
                                previous.estimatedTravelDate
                        }))
                        setAmount(String(quotation.totalCents / 100))
                    }}
                >
                    <SelectTrigger
                        id="payment-quotation"
                        className="h-9 w-full min-w-0"
                    >
                        <SelectValue>
                            {values.quotationId
                                ? selectedQuotation
                                    ? `${selectedQuotation.number} · ${money(selectedQuotation.totalCents, selectedQuotation.currency)} · Aprobada`
                                    : 'Cotización aprobada'
                                : 'Monto personalizado'}
                        </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="custom">
                            Monto personalizado
                        </SelectItem>
                        {quotations.map((row) => (
                            <SelectItem key={row.id} value={String(row.id)}>
                                {row.number} ·{' '}
                                {money(row.totalCents, row.currency)} · Aprobada
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                    {quotations.length
                        ? 'Al elegir una cotización aprobada se cargan su monto, moneda y fecha de viaje, si está definida.'
                        : 'Este cliente aún no tiene cotizaciones aprobadas. Puedes ingresar un monto personalizado.'}
                </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                    <Label htmlFor="payment-total">Monto total</Label>
                    <Input
                        id="payment-total"
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={amount}
                        disabled={!!values.quotationId}
                        onChange={(event) => setAmount(event.target.value)}
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="payment-currency">Moneda</Label>
                    <select
                        id="payment-currency"
                        className="h-9 w-full rounded-md border bg-background px-3"
                        value={values.currency}
                        disabled={!!values.quotationId}
                        onChange={(event) =>
                            change('currency', event.target.value)
                        }
                    >
                        {['EUR', 'USD', 'CRC'].map((currency) => (
                            <option key={currency}>{currency}</option>
                        ))}
                    </select>
                </div>
                <div className="space-y-2">
                    <Label htmlFor="payment-start">Inicio de pagos</Label>
                    <Input
                        id="payment-start"
                        type="date"
                        required
                        max={
                            paymentPlanEndDate(values.estimatedTravelDate) ||
                            undefined
                        }
                        value={values.startDate}
                        onChange={(event) =>
                            change('startDate', event.target.value)
                        }
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="payment-travel">
                        Fecha estimada de viaje
                    </Label>
                    <Input
                        id="payment-travel"
                        type="date"
                        required
                        min={values.startDate}
                        value={values.estimatedTravelDate}
                        onChange={(event) =>
                            change('estimatedTravelDate', event.target.value)
                        }
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="payment-day">Día de pago de cada mes</Label>
                    <Input
                        id="payment-day"
                        type="number"
                        min="1"
                        max="31"
                        required
                        value={values.paymentDay}
                        onChange={(event) =>
                            change('paymentDay', Number(event.target.value))
                        }
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="payment-end">Fecha límite de pago</Label>
                    <Input
                        id="payment-end"
                        type="date"
                        readOnly
                        value={paymentPlanEndDate(values.estimatedTravelDate)}
                    />
                </div>
            </div>
            <section className="space-y-4 rounded-lg border p-4">
                <h3 className="font-medium">Distribución de cuotas</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                        <Label htmlFor="payment-distribution">Modalidad</Label>
                        <Select
                            value={values.distributionMode || 'equal'}
                            onValueChange={(value) => {
                                if (value === 'equal' || value === 'fixed')
                                    change('distributionMode', value)
                            }}
                        >
                            <SelectTrigger
                                id="payment-distribution"
                                className="w-full"
                            >
                                <SelectValue>
                                    {values.distributionMode === 'fixed'
                                        ? 'Monto mensual fijo'
                                        : 'Dividir entre todos los meses'}
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="equal">
                                    Dividir entre todos los meses
                                </SelectItem>
                                <SelectItem value="fixed">
                                    Monto mensual fijo
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    {values.distributionMode === 'fixed' && (
                        <div className="space-y-2">
                            <Label htmlFor="payment-monthly-amount">
                                Monto mensual ({values.currency})
                            </Label>
                            <Input
                                id="payment-monthly-amount"
                                type="number"
                                step="0.01"
                                min="0.01"
                                required
                                value={monthlyAmount}
                                onChange={(event) =>
                                    setMonthlyAmount(event.target.value)
                                }
                            />
                        </div>
                    )}
                </div>
                <p className="text-xs text-muted-foreground">
                    {values.distributionMode === 'fixed'
                        ? 'Se cobra este monto cada mes y el último mes se cobra todo el restante. Si el saldo se liquida antes, las cuotas terminan al liquidarlo.'
                        : 'El saldo, descontando todos los pagos realizados, se divide entre las cuotas pendientes.'}
                </p>
            </section>
            <section className="space-y-4 rounded-lg border p-4">
                <div className="flex items-center gap-2">
                    <input
                        id="payment-include-first"
                        type="checkbox"
                        checked={includeFirstPayment}
                        disabled={!!firstPayment}
                        onChange={(event) =>
                            setIncludeFirstPayment(event.target.checked)
                        }
                        className="size-4"
                    />
                    <Label htmlFor="payment-include-first">
                        {firstPayment
                            ? 'Editar primer pago realizado'
                            : 'Registrar primer pago realizado'}
                    </Label>
                </div>
                {includeFirstPayment && (
                    <>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="payment-first-amount">
                                    Monto pagado ({values.currency})
                                </Label>
                                <Input
                                    id="payment-first-amount"
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    required
                                    value={firstAmount}
                                    onChange={(event) =>
                                        setFirstAmount(event.target.value)
                                    }
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="payment-first-date">
                                    Fecha del primer pago
                                </Label>
                                <Input
                                    id="payment-first-date"
                                    type="date"
                                    max={today()}
                                    required
                                    value={firstPaidOn}
                                    onChange={(event) =>
                                        setFirstPaidOn(event.target.value)
                                    }
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="payment-first-method">
                                    Método de pago
                                </Label>
                                <PaymentMethodSelect
                                    id="payment-first-method"
                                    value={firstMethod}
                                    onChange={setFirstMethod}
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="payment-first-reference">
                                    Referencia
                                </Label>
                                <Input
                                    id="payment-first-reference"
                                    maxLength={2000}
                                    value={firstReference}
                                    onChange={(event) =>
                                        setFirstReference(event.target.value)
                                    }
                                />
                            </div>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            Se guarda en el historial y se descuenta del saldo.{' '}
                            {firstPayment
                                ? 'Al guardar se actualiza el mismo pago. Para eliminarlo, usa el historial de pagos.'
                                : 'Las cuotas mensuales comienzan en la fecha de inicio del plan.'}
                        </p>
                    </>
                )}
            </section>
            {preview && (
                <section className="space-y-2 rounded-lg bg-muted/40 p-4">
                    <h3 className="font-medium">Resumen del plan</h3>
                    <p className="text-sm">
                        Saldo a distribuir:{' '}
                        <strong>
                            {money(preview.balanceCents, values.currency)}
                        </strong>{' '}
                        · {preview.installments.length} cuotas pendientes
                    </p>
                    {!!preview.installments.length && (
                        <p className="text-sm">
                            Primera cuota:{' '}
                            {money(
                                preview.installments[0].amountCents,
                                values.currency
                            )}{' '}
                            · Última cuota:{' '}
                            {money(
                                preview.installments.at(-1)!.amountCents,
                                values.currency
                            )}{' '}
                            ({date(preview.installments.at(-1)!.dueDate)})
                        </p>
                    )}
                    {preview.creditCents > 0 && (
                        <p className="text-sm">
                            Saldo a favor:{' '}
                            {money(preview.creditCents, values.currency)}
                        </p>
                    )}
                </section>
            )}
            <p className="text-xs text-muted-foreground">
                Si el mes no tiene el día elegido, se utiliza su último día. Las
                cuotas finalizan como máximo un mes antes del viaje. Si no cabe
                una fecha mensual, el saldo vence en esa fecha límite. Los pagos
                registrados se conservan al modificar el plan.
            </p>
            <Button type="submit" disabled={saving}>
                {saving ? 'Guardando…' : 'Guardar plan'}
            </Button>
        </form>
    )
}

export function CustomerPayments({ customerId }: { customerId: number }) {
    const queryClient = useQueryClient()
    const endpoint = `/api/customers/${customerId}/payments`
    const query = useQuery<PaymentData>({
        queryKey: ['customer-payments', customerId],
        queryFn: () => fetchJson(endpoint)
    })
    const [planOpen, setPlanOpen] = useState(false)
    const [paymentOpen, setPaymentOpen] = useState(false)
    const [installmentDate, setInstallmentDate] = useState('')
    const [amount, setAmount] = useState('')
    const [paidOn, setPaidOn] = useState(today)
    const [method, setMethod] = useState('Transferencia')
    const [reference, setReference] = useState('')
    const [notes, setNotes] = useState('')
    const [deleteId, setDeleteId] = useState<number | null>(null)
    const refresh = () =>
        queryClient.invalidateQueries({
            queryKey: ['customer-payments', customerId]
        })
    const pdf = useMutation({
        mutationFn: async () => {
            const response = await fetch(`${endpoint}/pdf`)
            if (!response.ok) {
                const body = await response.json().catch(() => null)
                throw new Error(body?.error || 'No se pudo generar el PDF')
            }
            const url = URL.createObjectURL(await response.blob())
            const link = document.createElement('a')
            link.href = url
            link.download = `Plan-de-pagos-${customerId}.pdf`
            document.body.appendChild(link)
            link.click()
            link.remove()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
        },
        onError: (error: Error) => toast.error(error.message)
    })
    const savePlan = useMutation({
        mutationFn: (plan: SavePaymentPlanInput) =>
            fetchJson(endpoint, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(plan)
            }),
        onSuccess: () => {
            setPlanOpen(false)
            void refresh()
            toast.success('Plan de pagos guardado')
        },
        onError: (error: Error) => toast.error(error.message)
    })
    const savePayment = useMutation({
        mutationFn: () =>
            fetchJson(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    amountCents: Math.round(Number(amount) * 100),
                    paidOn,
                    installmentDate: installmentDate || null,
                    method,
                    reference,
                    notes
                })
            }),
        onSuccess: () => {
            setPaymentOpen(false)
            void refresh()
            toast.success('Pago registrado y saldo redistribuido')
        },
        onError: (error: Error) => toast.error(error.message)
    })
    const deletePayment = useMutation({
        mutationFn: (id: number) =>
            fetchJson(`${endpoint}?paymentId=${id}`, { method: 'DELETE' }),
        onSuccess: () => {
            setDeleteId(null)
            void refresh()
            toast.success('Pago eliminado y saldo recalculado')
        },
        onError: (error: Error) => toast.error(error.message)
    })
    const openPayment = (dueDate = '', cents?: number) => {
        setInstallmentDate(dueDate)
        setAmount(cents === undefined ? '' : String(cents / 100))
        setPaidOn(today())
        setMethod('Transferencia')
        setReference('')
        setNotes('')
        setPaymentOpen(true)
    }
    const data = query.data
    const plan = data?.plan
    const summary = data?.summary
    return (
        <Card>
            <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle>Pagos</CardTitle>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                void query.refetch()
                                setPlanOpen(true)
                            }}
                            disabled={!data}
                        >
                            {plan ? 'Editar plan' : 'Crear plan'}
                        </Button>
                        {plan && (
                            <Button
                                size="sm"
                                variant="outline"
                                disabled={pdf.isPending}
                                onClick={() => pdf.mutate()}
                            >
                                {pdf.isPending ? (
                                    <Loader2
                                        size={14}
                                        className="animate-spin"
                                    />
                                ) : (
                                    <Download size={14} />
                                )}{' '}
                                Generar PDF
                            </Button>
                        )}
                        {plan && (
                            <Button size="sm" onClick={() => openPayment()}>
                                Registrar abono
                            </Button>
                        )}
                    </div>
                </div>
                <CardDescription>
                    Plan mensual e historial de pagos del cliente.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
                {query.isPending && (
                    <p className="text-sm text-muted-foreground">
                        Cargando pagos…
                    </p>
                )}
                {query.isError && (
                    <div role="alert" className="text-sm text-destructive">
                        {query.error.message}{' '}
                        <Button
                            variant="link"
                            onClick={() => void query.refetch()}
                        >
                            Reintentar
                        </Button>
                    </div>
                )}
                {data && !plan && (
                    <p className="text-sm text-muted-foreground">
                        Crea un plan a partir de una cotización aprobada o
                        ingresa el monto total del viaje.
                    </p>
                )}
                {plan && summary && (
                    <>
                        <div className="grid gap-3 sm:grid-cols-3">
                            {[
                                ['Total', plan.totalCents],
                                ['Pagado', summary.paidCents],
                                ['Saldo pendiente', summary.balanceCents]
                            ].map(([label, cents]) => (
                                <div
                                    key={label}
                                    className="rounded-lg border p-3"
                                >
                                    <p className="text-xs text-muted-foreground">
                                        {label}
                                    </p>
                                    <p className="text-lg font-semibold">
                                        {money(Number(cents), plan.currency)}
                                    </p>
                                </div>
                            ))}
                        </div>
                        <p className="text-sm text-muted-foreground">
                            Viaje: {date(plan.estimatedTravelDate)} · Inicio:{' '}
                            {date(plan.startDate)} · Día mensual:{' '}
                            {plan.paymentDay} ·{' '}
                            {plan.distributionMode === 'fixed'
                                ? `Cuota fija: ${money(plan.installmentAmountCents || 0, plan.currency)} y restante al final`
                                : 'Cuotas iguales'}{' '}
                            · Fecha límite:{' '}
                            {date(paymentPlanEndDate(plan.estimatedTravelDate))}
                        </p>
                        {summary.creditCents > 0 && (
                            <p className="text-sm font-medium">
                                Saldo a favor:{' '}
                                {money(summary.creditCents, plan.currency)}
                            </p>
                        )}
                        <div>
                            <h3 className="mb-2 text-sm font-medium">
                                Próximas cuotas
                            </h3>
                            <p className="mb-3 text-xs text-muted-foreground">
                                Puedes registrar el monto sugerido u otro. Al
                                registrar una cuota, su fecha se cierra y la
                                diferencia se distribuye entre las cuotas
                                restantes. Un abono libre reduce todas las
                                cuotas pendientes.
                            </p>
                            {!summary.installments.length ? (
                                <p className="text-sm text-emerald-700">
                                    Plan pagado por completo.
                                </p>
                            ) : (
                                <div className="w-full overflow-x-auto">
                                    <table className="w-full text-left text-sm">
                                        <thead>
                                            <tr className="border-b text-muted-foreground">
                                                <th className="py-2">Fecha</th>
                                                <th>Monto</th>
                                                <th>
                                                    <span className="sr-only">
                                                        Acciones
                                                    </span>
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {summary.installments.map(
                                                (row, index) => (
                                                    <tr
                                                        key={`${row.dueDate}-${index}`}
                                                        className="border-b last:border-0"
                                                    >
                                                        <td className="py-2">
                                                            {date(row.dueDate)}
                                                            {row.dueDate <
                                                                today() && (
                                                                <span className="ml-2 text-xs text-destructive">
                                                                    Vencida
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td>
                                                            {money(
                                                                row.amountCents,
                                                                plan.currency
                                                            )}
                                                        </td>
                                                        <td className="text-right">
                                                            <Button
                                                                variant="outline"
                                                                size="sm"
                                                                onClick={() =>
                                                                    openPayment(
                                                                        row.dueDate,
                                                                        row.amountCents
                                                                    )
                                                                }
                                                            >
                                                                Registrar pago
                                                            </Button>
                                                        </td>
                                                    </tr>
                                                )
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </>
                )}
                {!!data?.payments.length && (
                    <div>
                        <h3 className="mb-2 text-sm font-medium">
                            Historial de pagos
                        </h3>
                        <div className="space-y-2">
                            {data.payments.map((payment) => (
                                <div
                                    key={payment.id}
                                    className="flex items-start justify-between gap-2 rounded-lg border p-3"
                                >
                                    <div className="min-w-0 space-y-1">
                                        <p className="font-medium">
                                            {money(
                                                payment.amountCents,
                                                payment.currency
                                            )}{' '}
                                            <span className="text-xs font-normal text-muted-foreground">
                                                · {date(payment.paidOn)}
                                            </span>
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {payment.installmentDate
                                                ? `Cuota del ${date(payment.installmentDate)}${payment.scheduledAmountCents != null ? ` · Sugerido: ${money(payment.scheduledAmountCents, payment.currency)}` : ''}`
                                                : 'Abono libre'}
                                        </p>
                                        {(payment.method ||
                                            payment.reference) && (
                                            <p className="break-words text-xs">
                                                {[
                                                    payment.method,
                                                    payment.reference
                                                ]
                                                    .filter(Boolean)
                                                    .join(' · ')}
                                            </p>
                                        )}
                                        {payment.notes && (
                                            <p className="whitespace-pre-wrap break-words text-xs">
                                                {payment.notes}
                                            </p>
                                        )}
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => setDeleteId(payment.id)}
                                    >
                                        Eliminar
                                    </Button>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </CardContent>
            <Dialog open={planOpen} onOpenChange={setPlanOpen}>
                <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-2xl sm:p-6">
                    <DialogHeader>
                        <DialogTitle>
                            {plan
                                ? 'Editar plan de pagos'
                                : 'Crear plan de pagos'}
                        </DialogTitle>
                    </DialogHeader>
                    {data && (
                        <PlanForm
                            key={`${planOpen}`}
                            plan={plan || null}
                            quotations={data.quotations}
                            payments={data.payments}
                            saving={savePlan.isPending}
                            onSave={(values) => savePlan.mutate(values)}
                        />
                    )}
                </DialogContent>
            </Dialog>
            <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
                <DialogContent className="max-h-[90vh] overflow-auto">
                    <DialogHeader>
                        <DialogTitle>
                            {installmentDate
                                ? `Pago de cuota del ${date(installmentDate)}`
                                : 'Registrar abono'}
                        </DialogTitle>
                    </DialogHeader>
                    <form
                        className="space-y-4"
                        onSubmit={(event) => {
                            event.preventDefault()
                            savePayment.mutate()
                        }}
                    >
                        <div className="space-y-2">
                            <Label htmlFor="paid-amount">
                                Monto pagado ({plan?.currency})
                            </Label>
                            <Input
                                id="paid-amount"
                                type="number"
                                step="0.01"
                                min="0.01"
                                required
                                value={amount}
                                onChange={(event) =>
                                    setAmount(event.target.value)
                                }
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="paid-on">Fecha del pago</Label>
                            <Input
                                id="paid-on"
                                type="date"
                                required
                                max={today()}
                                value={paidOn}
                                onChange={(event) =>
                                    setPaidOn(event.target.value)
                                }
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="paid-method">Método de pago</Label>
                            <PaymentMethodSelect
                                id="paid-method"
                                value={method}
                                onChange={setMethod}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="paid-reference">
                                Referencia o comprobante
                            </Label>
                            <Input
                                id="paid-reference"
                                maxLength={2000}
                                value={reference}
                                onChange={(event) =>
                                    setReference(event.target.value)
                                }
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="paid-notes">Notas</Label>
                            <Input
                                id="paid-notes"
                                maxLength={2000}
                                value={notes}
                                onChange={(event) =>
                                    setNotes(event.target.value)
                                }
                            />
                        </div>
                        <Button type="submit" disabled={savePayment.isPending}>
                            {savePayment.isPending
                                ? 'Registrando…'
                                : 'Registrar pago'}
                        </Button>
                    </form>
                </DialogContent>
            </Dialog>
            <Dialog
                open={deleteId !== null}
                onOpenChange={(open) => {
                    if (!open) setDeleteId(null)
                }}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Eliminar pago</DialogTitle>
                    </DialogHeader>
                    <p className="text-sm">
                        El pago se quitará del historial y su monto volverá al
                        saldo pendiente.
                    </p>
                    <div className="flex justify-end gap-2">
                        <Button
                            variant="outline"
                            onClick={() => setDeleteId(null)}
                        >
                            Cancelar
                        </Button>
                        <Button
                            variant="destructive"
                            disabled={deletePayment.isPending}
                            onClick={() => {
                                if (deleteId !== null)
                                    deletePayment.mutate(deleteId)
                            }}
                        >
                            Eliminar pago
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </Card>
    )
}
