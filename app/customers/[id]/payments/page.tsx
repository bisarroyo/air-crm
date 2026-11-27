import Link from 'next/link'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { ArrowLeft } from 'lucide-react'
import { auth } from '@/lib/auth'
import { canAccessLeads } from '@/lib/organization-access'
import { db } from '@/db'
import { customers } from '@/db/schema'
import { CustomerPayments } from '@/components/customer/payments'
import { buttonVariants } from '@/components/ui/button'

export default async function CustomerPaymentsPage({
    params
}: {
    params: Promise<{ id: string }>
}) {
    const { id } = await params
    const customerId = Number(id)
    if (!Number.isSafeInteger(customerId) || customerId <= 0) notFound()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) redirect('/signin')
    if (!(await canAccessLeads(session, 'customer', [customerId]))) notFound()
    const [customer] = await db
        .select({ name: customers.name })
        .from(customers)
        .where(eq(customers.id, customerId))
        .limit(1)
    if (!customer) notFound()
    return (
        <div className="container mx-auto space-y-6 p-6">
            <div className="flex items-center gap-3">
                <Link
                    href={`/customers/${customerId}`}
                    className={buttonVariants({
                        variant: 'ghost',
                        size: 'icon-sm'
                    })}
                    aria-label="Volver al cliente"
                >
                    <ArrowLeft size={18} />
                </Link>
                <div>
                    <h1 className="text-xl font-medium">
                        Pagos de {customer.name}
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Plan, cuotas e historial de pagos.
                    </p>
                </div>
            </div>
            <CustomerPayments customerId={customerId} />
        </div>
    )
}
