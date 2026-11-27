'use client'

import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight } from 'lucide-react'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
    calculatePaymentSchedule,
    paymentPlanEndDate,
    type PaymentPlanInput
} from '@/lib/payments'

interface PaymentOverview {
    plan: PaymentPlanInput | null
    summary: ReturnType<typeof calculatePaymentSchedule> | null
}
const money = (cents: number, currency: string) =>
    new Intl.NumberFormat('es-CR', { style: 'currency', currency }).format(
        cents / 100
    )
const date = (value: string) =>
    new Date(`${value}T00:00:00Z`).toLocaleDateString('es-CR', {
        timeZone: 'UTC',
        dateStyle: 'medium'
    })

export function CustomerPaymentSummary({ customerId }: { customerId: number }) {
    const query = useQuery<PaymentOverview>({
        queryKey: ['customer-payments', customerId],
        queryFn: async () => {
            const response = await fetch(
                `/api/customers/${customerId}/payments`
            )
            const body = await response.json().catch(() => null)
            if (!response.ok || !body)
                throw new Error(
                    body?.error || 'No se pudo cargar el plan de pagos'
                )
            return body
        }
    })
    if (query.isPending)
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Plan de pagos</CardTitle>
                </CardHeader>
                <CardContent>
                    <p className="text-sm text-muted-foreground">
                        Cargando plan…
                    </p>
                </CardContent>
            </Card>
        )
    if (query.isError)
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Plan de pagos</CardTitle>
                </CardHeader>
                <CardContent>
                    <p role="alert" className="text-sm text-destructive">
                        {query.error.message}
                    </p>
                    <Button variant="link" onClick={() => void query.refetch()}>
                        Reintentar
                    </Button>
                </CardContent>
            </Card>
        )
    const { plan, summary } = query.data
    const next = summary?.installments[0]
    return (
        <Link
            href={`/customers/${customerId}/payments`}
            className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Ver detalle del plan y pagos del cliente"
        >
            <Card className="transition-colors group-hover:border-primary/40 group-hover:bg-muted/20">
                <CardHeader>
                    <div className="flex items-center justify-between gap-3">
                        <CardTitle>Plan de pagos</CardTitle>
                        <ArrowUpRight
                            size={18}
                            className="text-muted-foreground"
                        />
                    </div>
                </CardHeader>
                <CardContent className="space-y-4">
                    {plan && summary ? (
                        <>
                            <div className="grid gap-4 sm:grid-cols-3">
                                {[
                                    ['Total', plan.totalCents],
                                    ['Pagado', summary.paidCents],
                                    ['Saldo pendiente', summary.balanceCents]
                                ].map(([label, cents]) => (
                                    <div key={label}>
                                        <p className="text-xs text-muted-foreground">
                                            {label}
                                        </p>
                                        <p className="text-lg font-semibold">
                                            {money(
                                                Number(cents),
                                                plan.currency
                                            )}
                                        </p>
                                    </div>
                                ))}
                            </div>
                            <p className="text-sm text-muted-foreground">
                                {next
                                    ? `Próxima cuota: ${money(next.amountCents, plan.currency)} · ${date(next.dueDate)}`
                                    : 'Plan pagado por completo.'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                                Fecha límite:{' '}
                                {date(
                                    paymentPlanEndDate(plan.estimatedTravelDate)
                                )}{' '}
                                · Viaje: {date(plan.estimatedTravelDate)}
                            </p>
                            {summary.creditCents > 0 && (
                                <p className="text-sm">
                                    Saldo a favor:{' '}
                                    {money(summary.creditCents, plan.currency)}
                                </p>
                            )}
                        </>
                    ) : (
                        <p className="text-sm text-muted-foreground">
                            Este cliente aún no tiene un plan de pagos. Crea uno
                            desde la página de pagos.
                        </p>
                    )}
                    <span className="inline-flex items-center gap-1 text-sm font-medium text-primary">
                        {plan ? 'Ver plan e historial' : 'Crear plan de pagos'}{' '}
                        <ArrowUpRight size={14} />
                    </span>
                </CardContent>
            </Card>
        </Link>
    )
}
