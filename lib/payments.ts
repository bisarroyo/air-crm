export interface PaymentPlanInput {
    totalCents: number
    currency: string
    estimatedTravelDate: string
    startDate: string
    paymentDay: number
    quotationId?: number | null
    distributionMode?: 'equal' | 'fixed'
    installmentAmountCents?: number | null
    initialPaymentId?: number | null
}
export interface InitialPaymentInput {
    amountCents: number
    paidOn: string
    method?: string
    reference?: string
    notes?: string
}
export interface SavePaymentPlanInput extends PaymentPlanInput {
    initialPayment?: InitialPaymentInput
}
export function validateInitialPayment(
    payment: InitialPaymentInput
): string | null {
    if (
        !payment ||
        typeof payment !== 'object' ||
        !Number.isSafeInteger(payment.amountCents) ||
        payment.amountCents <= 0 ||
        payment.amountCents > 100_000_000_000
    )
        return 'El primer pago debe tener un monto positivo y válido'
    const today = new Date().toLocaleDateString('en-CA', {
        timeZone: 'America/Costa_Rica'
    })
    if (!isDateOnly(payment.paidOn) || payment.paidOn > today)
        return 'La fecha del primer pago debe ser válida y no puede ser futura'
    for (const field of ['method', 'reference', 'notes'] as const) {
        if (
            payment[field] !== undefined &&
            (typeof payment[field] !== 'string' || payment[field].length > 2000)
        )
            return 'Los detalles del primer pago no son válidos'
    }
    return null
}
export interface RecordedPayment {
    amountCents: number
    paidOn: string
    installmentDate: string | null
    scheduledAmountCents?: number | null
}
export function isDateOnly(value: unknown): value is string {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
        return false
    const date = new Date(`${value}T00:00:00Z`)
    return (
        Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0, 10) === value
    )
}
/** Fecha límite compartida por la interfaz, la API y el PDF: un mes antes del viaje. */
export function paymentPlanEndDate(estimatedTravelDate: string): string {
    if (!isDateOnly(estimatedTravelDate)) return ''
    const travel = new Date(`${estimatedTravelDate}T00:00:00Z`)
    const end = new Date(travel)
    end.setUTCDate(1)
    end.setUTCMonth(end.getUTCMonth() - 1)
    const lastDay = new Date(
        Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)
    ).getUTCDate()
    end.setUTCDate(Math.min(travel.getUTCDate(), lastDay))
    return end.toISOString().slice(0, 10)
}
export function validatePaymentPlan(
    plan: PaymentPlanInput,
    { allowLateStart = false }: { allowLateStart?: boolean } = {}
): string | null {
    if (
        !Number.isSafeInteger(plan.totalCents) ||
        plan.totalCents <= 0 ||
        plan.totalCents > 100_000_000_000
    )
        return 'El monto total debe ser positivo y tener como máximo dos decimales'
    if (
        plan.distributionMode !== undefined &&
        !['equal', 'fixed'].includes(plan.distributionMode)
    )
        return 'Selecciona una modalidad de cuotas válida'
    if (
        plan.distributionMode === 'fixed' &&
        (!Number.isSafeInteger(plan.installmentAmountCents) ||
            (plan.installmentAmountCents ?? 0) <= 0 ||
            (plan.installmentAmountCents ?? 0) > 100_000_000_000)
    )
        return 'Ingresa un monto mensual fijo positivo y válido'
    if (!['EUR', 'USD', 'CRC'].includes(plan.currency))
        return 'Moneda no válida'
    if (!isDateOnly(plan.startDate) || !isDateOnly(plan.estimatedTravelDate))
        return 'Ingresa fechas válidas'
    if (plan.startDate > plan.estimatedTravelDate)
        return 'El inicio de pagos debe ser anterior o igual al viaje'
    if (
        !allowLateStart &&
        plan.startDate > paymentPlanEndDate(plan.estimatedTravelDate)
    )
        return 'El inicio de pagos debe ser anterior o igual a la fecha límite, un mes antes del viaje'
    if (
        Number(plan.estimatedTravelDate.slice(0, 4)) -
            Number(plan.startDate.slice(0, 4)) >
        30
    )
        return 'El plan puede abarcar como máximo 30 años'
    if (
        !Number.isInteger(plan.paymentDay) ||
        plan.paymentDay < 1 ||
        plan.paymentDay > 31
    )
        return 'El día mensual debe estar entre 1 y 31'
    return null
}
export function paymentDates(plan: PaymentPlanInput): string[] {
    // Older saved plans may start after the new cutoff; keep their balance visible.
    const error = validatePaymentPlan(plan, { allowLateStart: true })
    if (error) throw new Error(error)
    const start = new Date(`${plan.startDate}T00:00:00Z`)
    const endDate = paymentPlanEndDate(plan.estimatedTravelDate)
    const end = new Date(`${endDate}T00:00:00Z`)
    const dates: string[] = []
    for (
        let year = start.getUTCFullYear(), month = start.getUTCMonth();
        year < end.getUTCFullYear() ||
        (year === end.getUTCFullYear() && month <= end.getUTCMonth());
        month++
    ) {
        if (month === 12) {
            year++
            month = 0
        }
        if (
            year > end.getUTCFullYear() ||
            (year === end.getUTCFullYear() && month > end.getUTCMonth())
        )
            break
        const day = Math.min(
            plan.paymentDay,
            new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
        )
        const date = new Date(Date.UTC(year, month, day))
            .toISOString()
            .slice(0, 10)
        if (date >= plan.startDate && date <= endDate) dates.push(date)
    }
    return dates.length ? dates : [endDate]
}
export function calculatePaymentSchedule(
    plan: PaymentPlanInput,
    payments: RecordedPayment[]
) {
    const paidCents = payments.reduce(
        (sum, payment) => sum + payment.amountCents,
        0
    )
    const balanceCents = Math.max(0, plan.totalCents - paidCents)
    const settled = new Set(
        payments.flatMap((payment) =>
            payment.installmentDate ? [payment.installmentDate] : []
        )
    )
    const dates = paymentDates(plan).filter((date) => !settled.has(date))
    if (!dates.length && balanceCents > 0)
        dates.push(paymentPlanEndDate(plan.estimatedTravelDate))
    const base = dates.length ? Math.floor(balanceCents / dates.length) : 0
    const remainder = dates.length ? balanceCents % dates.length : 0
    let remainingCents = balanceCents
    const installments = dates
        .map((dueDate, index) => {
            const amountCents =
                plan.distributionMode === 'fixed'
                    ? index === dates.length - 1
                        ? remainingCents
                        : Math.min(plan.installmentAmountCents!, remainingCents)
                    : base + (index < remainder ? 1 : 0)
            remainingCents -= amountCents
            return { dueDate, amountCents }
        })
        .filter((installment) => installment.amountCents > 0)
    return {
        paidCents,
        balanceCents,
        creditCents: Math.max(0, paidCents - plan.totalCents),
        installments
    }
}
