import { buildPdfDocument } from './cotizaciones/pdf'
import { type QuotationCompany } from './cotizaciones/shared'
import {
    calculatePaymentSchedule,
    paymentDates,
    paymentPlanEndDate,
    type PaymentPlanInput,
    type RecordedPayment
} from './payments'

export interface PaymentReportPayment extends RecordedPayment {
    id?: number
    method?: string | null
    reference?: string | null
}
export interface PaymentReportInput {
    plan: PaymentPlanInput & { id?: number }
    payments: PaymentReportPayment[]
    company: QuotationCompany
    advisor: { name: string | null; email: string | null; phone: string | null }
    generatedAt?: Date
}
const ACCENT = '#0F766E'
const TEXT = '#111827'
const MUTED = '#64748B'
const LIGHT = '#F0FDFA'
const money = (cents: number, currency: string) =>
    new Intl.NumberFormat('es-CR', { style: 'currency', currency }).format(
        cents / 100
    )
const date = (value: string) =>
    new Date(`${value}T00:00:00Z`).toLocaleDateString('es-CR', {
        timeZone: 'UTC',
        dateStyle: 'medium'
    })
type PdfNode = Record<string, unknown>
const cell = (text: string, extra: PdfNode = {}): PdfNode => ({
    text,
    margin: [0, 4, 0, 4],
    ...extra
})
const section = (text: string): PdfNode => ({
    text,
    fontSize: 12,
    bold: true,
    color: ACCENT,
    margin: [0, 16, 0, 7],
    headlineLevel: 1
})
function contacts(rows: Array<[string, string | null | undefined]>): PdfNode {
    return {
        table: {
            widths: [65, '*'],
            body: rows.map(([label, value]) => [
                { text: label, color: MUTED, fontSize: 8.5 },
                { text: value || '-', fontSize: 9 }
            ])
        },
        layout: {
            hLineWidth: () => 0,
            vLineWidth: () => 0,
            paddingLeft: () => 0,
            paddingRight: () => 6,
            paddingTop: () => 2,
            paddingBottom: () => 2
        }
    }
}
function table(
    headers: string[],
    widths: Array<string | number>,
    rows: PdfNode[][]
): PdfNode {
    return {
        table: {
            headerRows: 1,
            widths,
            body: [
                headers.map((text) =>
                    cell(text, { bold: true, fillColor: LIGHT, color: ACCENT })
                ),
                ...rows
            ]
        },
        layout: {
            hLineWidth: () => 0.5,
            vLineWidth: () => 0,
            hLineColor: () => '#E2E8F0',
            paddingLeft: () => 6,
            paddingRight: () => 6,
            paddingTop: () => 2,
            paddingBottom: () => 2
        },
        fontSize: 9
    }
}

export function completePaymentCalendar(
    plan: PaymentPlanInput,
    payments: RecordedPayment[]
) {
    const summary = calculatePaymentSchedule(plan, payments)
    const pending = new Map(
        summary.installments.map((row) => [row.dueDate, row.amountCents])
    )
    const paid = new Map<string, number>()
    for (const payment of payments)
        if (payment.installmentDate)
            paid.set(
                payment.installmentDate,
                (paid.get(payment.installmentDate) || 0) + payment.amountCents
            )
    const dates = [
        ...new Set([...paymentDates(plan), ...pending.keys(), ...paid.keys()])
    ].sort()
    return dates.map((dueDate) => ({
        dueDate,
        paidCents: paid.get(dueDate) || 0,
        pendingCents: pending.get(dueDate) || 0
    }))
}

export function buildPaymentDocDefinition(
    input: PaymentReportInput
): Record<string, unknown> {
    const { plan, payments, company, advisor } = input
    const generatedAt = input.generatedAt || new Date()
    const today = generatedAt.toLocaleDateString('en-CA', {
        timeZone: 'America/Costa_Rica'
    })
    const summary = calculatePaymentSchedule(plan, payments)
    const calendar = completePaymentCalendar(plan, payments)
    const orderedPayments = [...payments].sort(
        (a, b) => a.paidOn.localeCompare(b.paidOn) || (a.id || 0) - (b.id || 0)
    )
    const content: PdfNode[] = [
        {
            columns: [
                {
                    width: '*',
                    stack: [
                        ...(/^data:image\/(png|jpeg);base64,/.test(
                            company.logo || ''
                        )
                            ? [
                                  {
                                      image: company.logo,
                                      fit: [145, 58],
                                      margin: [0, 0, 0, 7]
                                  }
                              ]
                            : []),
                        {
                            text: company.companyName,
                            bold: true,
                            fontSize: 16,
                            color: ACCENT
                        }
                    ]
                },
                {
                    width: 210,
                    alignment: 'right',
                    stack: [
                        {
                            text: 'ESTADO DE PAGOS',
                            fontSize: 19,
                            bold: true,
                            color: ACCENT
                        },
                        {
                            text: `Plan N.º ${plan.id ?? '-'}`,
                            margin: [0, 5, 0, 2],
                            fontSize: 10
                        },
                        {
                            text: `Emitido: ${generatedAt.toLocaleDateString('es-CR', { timeZone: 'America/Costa_Rica', dateStyle: 'medium' })}`,
                            fontSize: 9,
                            color: MUTED
                        }
                    ]
                }
            ],
            columnGap: 16,
            margin: [0, 0, 0, 13]
        },
        {
            canvas: [
                {
                    type: 'line',
                    x1: 0,
                    y1: 0,
                    x2: 515,
                    y2: 0,
                    lineWidth: 2,
                    lineColor: ACCENT
                }
            ],
            margin: [0, 0, 0, 10]
        },
        {
            columns: [
                {
                    width: '*',
                    stack: [
                        {
                            text: 'EMPRESA',
                            fontSize: 10,
                            bold: true,
                            color: ACCENT,
                            margin: [0, 0, 0, 5]
                        },
                        contacts([
                            ['Dirección', company.address],
                            ['Correo', company.email],
                            ['Teléfono', company.phone],
                            ['WhatsApp', company.whatsapp],
                            ['Sitio web', company.website],
                            ['Facebook', company.facebook],
                            ['Instagram', company.instagram]
                        ])
                    ]
                },
                {
                    width: '*',
                    stack: [
                        {
                            text: 'ASESOR',
                            fontSize: 10,
                            bold: true,
                            color: ACCENT,
                            margin: [0, 0, 0, 5]
                        },
                        contacts([
                            ['Nombre', advisor.name],
                            ['Correo', advisor.email],
                            ['Teléfono', advisor.phone]
                        ])
                    ]
                }
            ],
            columnGap: 20
        },
        section('Resumen financiero'),
        {
            table: {
                widths: ['*', '*', '*'],
                body: [
                    [
                        ['TOTAL DEL PLAN', plan.totalCents],
                        ['PAGADO', summary.paidCents],
                        ['SALDO PENDIENTE', summary.balanceCents]
                    ].map(([label, amount]) => ({
                        stack: [
                            { text: label, fontSize: 8, color: MUTED },
                            {
                                text: money(Number(amount), plan.currency),
                                fontSize: 15,
                                bold: true,
                                color: ACCENT,
                                margin: [0, 4, 0, 0]
                            }
                        ],
                        fillColor: LIGHT,
                        margin: [4, 8, 4, 8]
                    }))
                ]
            },
            layout: 'noBorders',
            margin: [0, 0, 0, 9]
        },
        ...(summary.creditCents > 0
            ? [
                  {
                      text: `Saldo a favor: ${money(summary.creditCents, plan.currency)}`,
                      color: ACCENT,
                      bold: true,
                      margin: [0, 0, 0, 7]
                  }
              ]
            : []),
        contacts([
            ['Inicio de pagos', date(plan.startDate)],
            ['Viaje estimado', date(plan.estimatedTravelDate)],
            [
                'Fecha límite',
                date(paymentPlanEndDate(plan.estimatedTravelDate))
            ],
            ['Día mensual', String(plan.paymentDay)],
            [
                'Modalidad',
                plan.distributionMode === 'fixed'
                    ? `Monto fijo de ${money(plan.installmentAmountCents || 0, plan.currency)} y restante en la última cuota`
                    : 'Saldo dividido entre las cuotas pendientes'
            ]
        ]),
        section('Pagos realizados'),
        ...(orderedPayments.length
            ? [
                  table(
                      [
                          'Fecha de pago',
                          'Concepto / método',
                          'Referencia',
                          'Monto pagado'
                      ],
                      [74, 132, '*', 92],
                      orderedPayments.map((payment) => [
                          cell(date(payment.paidOn)),
                          cell(
                              `${payment.id === plan.initialPaymentId ? 'Primer pago' : payment.installmentDate ? `Cuota ${date(payment.installmentDate)}` : 'Abono libre'}${payment.method ? `\n${payment.method}` : ''}`
                          ),
                          cell(payment.reference || '-'),
                          cell(money(payment.amountCents, plan.currency), {
                              alignment: 'right'
                          })
                      ])
                  )
              ]
            : [
                  {
                      text: 'No hay pagos registrados.',
                      color: MUTED,
                      fontSize: 9
                  }
              ]),
        section('Plan completo de cuotas'),
        {
            text: 'El primer pago y los abonos libres reducen el saldo global. Se detallan arriba; los pagos de cuotas se asocian a su fecha en este calendario.',
            fontSize: 8.5,
            color: MUTED,
            margin: [0, 0, 0, 7]
        },
        table(
            ['N.º', 'Fecha de cuota', 'Pagado en cuota', 'Por pagar', 'Estado'],
            [24, 88, 98, 98, '*'],
            calendar.map((row, index) => [
                cell(String(index + 1)),
                cell(date(row.dueDate)),
                cell(money(row.paidCents, plan.currency), {
                    alignment: 'right'
                }),
                cell(money(row.pendingCents, plan.currency), {
                    alignment: 'right'
                }),
                cell(
                    row.pendingCents > 0
                        ? row.dueDate < today
                            ? 'Vencida'
                            : 'Pendiente'
                        : row.paidCents > 0
                          ? 'Registrada'
                          : 'Sin saldo',
                    {
                        color:
                            row.pendingCents > 0 && row.dueDate < today
                                ? '#B91C1C'
                                : TEXT
                    }
                )
            ])
        ),
        {
            text: 'Las cuotas finalizan como máximo un mes antes del viaje. Los pagos por montos diferentes recalculan el saldo pendiente según la modalidad del plan.',
            fontSize: 8.5,
            color: MUTED,
            margin: [0, 10, 0, 0]
        }
    ]
    return {
        pageSize: 'A4',
        pageMargins: [40, 38, 40, 44],
        defaultStyle: { font: 'Roboto', fontSize: 9, color: TEXT },
        info: {
            title: 'Estado de pagos y plan completo',
            author: company.companyName
        },
        content,
        footer: (currentPage: number, pageCount: number) => ({
            columns: [
                { text: company.companyName, color: MUTED },
                {
                    text: `${currentPage} / ${pageCount}`,
                    alignment: 'right',
                    color: MUTED
                }
            ],
            fontSize: 8,
            margin: [40, 15, 40, 0]
        })
    }
}
export function buildPaymentPdf(input: PaymentReportInput): Promise<Buffer> {
    return buildPdfDocument(buildPaymentDocDefinition(input))
}
