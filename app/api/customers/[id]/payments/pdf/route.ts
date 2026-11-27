import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { asc, eq } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { canAccessLeads } from '@/lib/organization-access'
import { db } from '@/db'
import { customers, customerPaymentPlans, customerPayments } from '@/db/schema'
import { user } from '@/auth-schema'
import { snapshotCompany } from '@/lib/cotizaciones/quotation'
import { buildPaymentPdf } from '@/lib/payment-pdf'

export const runtime = 'nodejs'
export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params
    const customerId = Number(id)
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session)
        return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    if (
        !Number.isSafeInteger(customerId) ||
        customerId <= 0 ||
        !(await canAccessLeads(session, 'customer', [customerId]))
    )
        return NextResponse.json(
            { error: 'Cliente no encontrado' },
            { status: 404 }
        )
    try {
        const [plans, payments, company, advisors] = await Promise.all([
            db
                .select()
                .from(customerPaymentPlans)
                .where(eq(customerPaymentPlans.customerId, customerId))
                .limit(1),
            db
                .select()
                .from(customerPayments)
                .where(eq(customerPayments.customerId, customerId))
                .orderBy(
                    asc(customerPayments.paidOn),
                    asc(customerPayments.id)
                ),
            snapshotCompany(),
            db
                .select({ name: user.name, email: user.email })
                .from(customers)
                .leftJoin(user, eq(customers.assignedTo, user.id))
                .where(eq(customers.id, customerId))
                .limit(1)
        ])
        const plan = plans[0]
        if (!plan)
            return NextResponse.json(
                { error: 'El cliente aún no tiene un plan de pagos' },
                { status: 404 }
            )
        const buffer = await buildPaymentPdf({
            plan,
            payments,
            company,
            advisor: {
                name: company.advisorName || advisors[0]?.name || null,
                email: company.advisorEmail || advisors[0]?.email || null,
                phone: company.advisorPhone || null
            }
        })
        return new Response(new Uint8Array(buffer), {
            headers: {
                'Content-Type': 'application/pdf',
                'Content-Disposition': `attachment; filename="Plan-de-pagos-${plan.id}.pdf"`,
                'Cache-Control': 'no-store'
            }
        })
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        console.error(
            '[payments/pdf]',
            detail
                .replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, '[logo]')
                .slice(0, 1000)
        )
        return NextResponse.json(
            {
                error: 'No se pudo generar el PDF de pagos. Revisa los datos de empresa y el plan e intenta de nuevo.'
            },
            { status: 500 }
        )
    }
}
