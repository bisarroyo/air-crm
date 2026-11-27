import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { and, desc, eq } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { canAccessLeads } from '@/lib/organization-access'
import { db } from '@/db'
import { customerPaymentPlans, customerPayments, quotations } from '@/db/schema'
import {
    calculatePaymentSchedule,
    isDateOnly,
    validatePaymentPlan,
    validateInitialPayment,
    type PaymentPlanInput
} from '@/lib/payments'

type Context = { params: Promise<{ id: string }> }
async function authorize(context: Context) {
    const customerId = Number((await context.params).id)
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session)
        return {
            error: NextResponse.json(
                { error: 'No autorizado' },
                { status: 401 }
            )
        }
    if (!(await canAccessLeads(session, 'customer', [customerId])))
        return {
            error: NextResponse.json(
                { error: 'Cliente no encontrado en la organización activa' },
                { status: 404 }
            )
        }
    return { customerId, session }
}
export async function GET(_request: Request, context: Context) {
    const access = await authorize(context)
    if (access.error) return access.error
    const { customerId } = access
    const [plans, payments, approvedQuotations] = await Promise.all([
        db
            .select()
            .from(customerPaymentPlans)
            .where(eq(customerPaymentPlans.customerId, customerId)),
        db
            .select()
            .from(customerPayments)
            .where(eq(customerPayments.customerId, customerId))
            .orderBy(desc(customerPayments.paidOn), desc(customerPayments.id)),
        db
            .select()
            .from(quotations)
            .where(
                and(
                    eq(quotations.customerId, customerId),
                    eq(quotations.status, 'approved')
                )
            )
            .orderBy(desc(quotations.createdAt))
    ])
    const plan = plans[0] || null
    return NextResponse.json({
        plan,
        payments,
        summary: plan ? calculatePaymentSchedule(plan, payments) : null,
        quotations: approvedQuotations.map((row) => {
            let estimatedTravelDate = ''
            try {
                estimatedTravelDate =
                    JSON.parse(row.data || '{}').estimatedTravelDate || ''
            } catch {
                /* Legacy quotation without JSON. */
            }
            return {
                id: row.id,
                number: row.number,
                totalCents: row.totalCents,
                currency: row.currency,
                estimatedTravelDate
            }
        })
    })
}
export async function PUT(request: Request, context: Context) {
    const access = await authorize(context)
    if (access.error) return access.error
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object')
        return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 })
    const input: PaymentPlanInput = {
        totalCents: body.totalCents,
        currency: body.currency,
        estimatedTravelDate: body.estimatedTravelDate,
        startDate: body.startDate,
        paymentDay: body.paymentDay,
        quotationId: body.quotationId ?? null,
        distributionMode: body.distributionMode ?? 'equal',
        installmentAmountCents:
            body.distributionMode === 'fixed'
                ? body.installmentAmountCents
                : null
    }
    if (input.quotationId !== null) {
        if (!Number.isSafeInteger(input.quotationId))
            return NextResponse.json(
                { error: 'Cotización no válida' },
                { status: 400 }
            )
        const [quotation] = await db
            .select()
            .from(quotations)
            .where(
                and(
                    eq(quotations.id, input.quotationId!),
                    eq(quotations.customerId, access.customerId),
                    eq(quotations.status, 'approved')
                )
            )
        if (
            !quotation ||
            quotation.totalCents !== input.totalCents ||
            quotation.currency !== input.currency
        )
            return NextResponse.json(
                {
                    error: 'El monto y la moneda deben coincidir con la cotización aprobada'
                },
                { status: 400 }
            )
        if (!input.estimatedTravelDate) {
            try {
                const travelDate = JSON.parse(
                    quotation.data || '{}'
                )?.estimatedTravelDate
                if (isDateOnly(travelDate))
                    input.estimatedTravelDate = travelDate
            } catch {
                /* A quotation without a date requires manual entry. */
            }
        }
    }
    const error = validatePaymentPlan(input)
    if (error) return NextResponse.json({ error }, { status: 400 })
    if (body.initialPayment !== undefined) {
        const paymentError = validateInitialPayment(body.initialPayment)
        if (paymentError)
            return NextResponse.json({ error: paymentError }, { status: 400 })
    }
    const currencyConflict = await db.transaction(async (tx) => {
        const payments = await tx
            .select()
            .from(customerPayments)
            .where(eq(customerPayments.customerId, access.customerId))
        if (payments.some((payment) => payment.currency !== input.currency))
            return true
        const [existingPlan] = await tx
            .select()
            .from(customerPaymentPlans)
            .where(eq(customerPaymentPlans.customerId, access.customerId))
            .limit(1)
        const earliestPayment = [...payments].sort(
            (a, b) => a.paidOn.localeCompare(b.paidOn) || a.id - b.id
        )[0]
        let initialPaymentId =
            existingPlan?.initialPaymentId ??
            (existingPlan && body.initialPayment !== undefined
                ? (earliestPayment?.id ?? null)
                : null)
        if (body.initialPayment !== undefined) {
            const payment = body.initialPayment
            const paymentValues = {
                amountCents: payment.amountCents,
                currency: input.currency,
                paidOn: payment.paidOn,
                method: payment.method || null,
                reference: payment.reference || null,
                notes: payment.notes || null
            }
            if (initialPaymentId !== null) {
                await tx
                    .update(customerPayments)
                    .set(paymentValues)
                    .where(
                        and(
                            eq(customerPayments.id, initialPaymentId),
                            eq(customerPayments.customerId, access.customerId)
                        )
                    )
            } else {
                const [created] = await tx
                    .insert(customerPayments)
                    .values({
                        ...paymentValues,
                        customerId: access.customerId,
                        installmentDate: null,
                        scheduledAmountCents: null,
                        recordedBy: access.session.user.id
                    })
                    .returning({ id: customerPayments.id })
                initialPaymentId = created.id
            }
        }
        await tx
            .insert(customerPaymentPlans)
            .values({
                ...input,
                customerId: access.customerId,
                initialPaymentId
            })
            .onConflictDoUpdate({
                target: customerPaymentPlans.customerId,
                set: { ...input, initialPaymentId, updatedAt: new Date() }
            })
        return false
    })
    if (currencyConflict)
        return NextResponse.json(
            {
                error: 'No se puede cambiar la moneda cuando existen pagos registrados'
            },
            { status: 409 }
        )
    return NextResponse.json({ ok: true })
}
export async function POST(request: Request, context: Context) {
    const access = await authorize(context)
    if (access.error) return access.error
    const body = await request.json().catch(() => null)
    if (
        !body ||
        typeof body !== 'object' ||
        !Number.isSafeInteger(body.amountCents) ||
        body.amountCents <= 0 ||
        body.amountCents > 100_000_000_000 ||
        !isDateOnly(body.paidOn) ||
        body.paidOn >
            new Date().toLocaleDateString('en-CA', {
                timeZone: 'America/Costa_Rica'
            })
    )
        return NextResponse.json(
            {
                error: 'Ingresa un monto positivo y una fecha de pago válida que no sea futura'
            },
            { status: 400 }
        )
    for (const field of ['method', 'reference', 'notes']) {
        if (
            body[field] !== undefined &&
            (typeof body[field] !== 'string' || body[field].length > 2000)
        )
            return NextResponse.json(
                { error: 'Los detalles del pago no son válidos' },
                { status: 400 }
            )
    }
    const [plan] = await db
        .select()
        .from(customerPaymentPlans)
        .where(eq(customerPaymentPlans.customerId, access.customerId))
    if (!plan)
        return NextResponse.json(
            { error: 'Primero configura el plan de pagos' },
            { status: 400 }
        )
    const payments = await db
        .select()
        .from(customerPayments)
        .where(eq(customerPayments.customerId, access.customerId))
    const installmentDate = body.installmentDate || null
    const installment = calculatePaymentSchedule(
        plan,
        payments
    ).installments.find((row) => row.dueDate === installmentDate)
    if (installmentDate && !installment)
        return NextResponse.json(
            { error: 'La cuota cambió. Actualiza el plan e intenta de nuevo' },
            { status: 409 }
        )
    const [payment] = await db
        .insert(customerPayments)
        .values({
            customerId: access.customerId,
            amountCents: body.amountCents,
            currency: plan.currency,
            paidOn: body.paidOn,
            installmentDate,
            scheduledAmountCents: installment?.amountCents ?? null,
            method: body.method || null,
            reference: body.reference || null,
            notes: body.notes || null,
            recordedBy: access.session.user.id
        })
        .returning()
    return NextResponse.json(payment, { status: 201 })
}
export async function DELETE(request: Request, context: Context) {
    const access = await authorize(context)
    if (access.error) return access.error
    const id = Number(new URL(request.url).searchParams.get('paymentId'))
    if (!Number.isSafeInteger(id) || id <= 0)
        return NextResponse.json({ error: 'Pago no válido' }, { status: 400 })
    const [deleted] = await db
        .delete(customerPayments)
        .where(
            and(
                eq(customerPayments.customerId, access.customerId),
                eq(customerPayments.id, id)
            )
        )
        .returning()
    if (!deleted)
        return NextResponse.json(
            { error: 'Pago no encontrado' },
            { status: 404 }
        )
    return NextResponse.json({ ok: true })
}
