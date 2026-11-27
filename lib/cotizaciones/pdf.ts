import pdfMake from 'pdfmake'
import vfsFonts from 'pdfmake/build/vfs_fonts'
import {
    formatMoneyCompact,
    availabilityLabel,
    formatDateLong,
    quotationIncludes,
    validityLabel,
    splitEvenly,
    accommodationSummary,
    companyContactRows,
    type QuotationData,
    type Currency
} from './shared'
import { computeDiscountLines, computeTotals } from './pricing'

const PRIMARY = '#0F766E'
const PRIMARY_DARK = '#134E4A'
const TEXT = '#111827'
const MUTED = '#6B7280'
const BORDER = '#E5E7EB'
const LIGHT = '#F0FDFA'
const DANGER = '#DC2626'

interface PdfRow {
    label: string
    value: string
    bold?: boolean
    fill?: boolean
    accent?: boolean
    danger?: boolean
    detail?: string
}

function initPdfMake() {
    const instance = pdfMake as unknown as {
        virtualfs: {
            writeFileSync(
                filename: string,
                content: string,
                options?: string
            ): void
        }
        setFonts: (fonts: Record<string, unknown>) => void
    }

    const files = [
        'Roboto-Regular.ttf',
        'Roboto-Medium.ttf',
        'Roboto-Italic.ttf',
        'Roboto-MediumItalic.ttf'
    ] as const

    for (const file of files) {
        const content = vfsFonts
            ? (vfsFonts as Record<string, string>)[file]
            : undefined
        if (typeof content === 'string') {
            try {
                instance.virtualfs.writeFileSync(file, content, 'base64')
            } catch {
                /* font may already be registered */
            }
        }
    }

    instance.setFonts({
        Roboto: {
            normal: 'Roboto-Regular.ttf',
            bold: 'Roboto-Medium.ttf',
            italics: 'Roboto-Italic.ttf',
            bolditalics: 'Roboto-MediumItalic.ttf'
        }
    })
}

let initialized = false

export async function buildQuotationPdf(
    data: QuotationData,
    number: string
): Promise<Buffer> {
    return buildPdfDocument(buildDocDefinition(data, number))
}

export async function buildPdfDocument(definition: Record<string, unknown>): Promise<Buffer> {
    if (!initialized) {
        initPdfMake()
        initialized = true
    }

    const doc = pdfMake.createPdf(definition)
    return doc.getBuffer()
}

function money(amount: number, currency: Currency): string {
    return formatMoneyCompact(amount, currency)
}

interface Node {
    [key: string]: unknown
    text?: string
    stack?: unknown[]
    columns?: unknown[]
    table?: unknown
    image?: string
    canvas?: unknown[]
}

function sectionLabel(text: string): Node {
    return {
        text: text.toUpperCase(),
        headlineLevel: 1,
        fontSize: 10,
        bold: true,
        color: PRIMARY_DARK,
        letterSpacing: 1,
        margin: [0, 0, 0, 4]
    }
}

function labelValueTable(rows: Array<[string, string]>): Node {
    return {
        layout: {
            hLineWidth: () => 0,
            vLineWidth: () => 0,
            paddingLeft: () => 0,
            paddingRight: () => 4,
            paddingTop: () => 1,
            paddingBottom: () => 1
        },
        table: {
            widths: ['22%', '78%'],
            body: rows.map(([label, value]) => [
                { text: label, color: MUTED, fontSize: 9 },
                { text: value || '—', fontSize: 9.5, color: TEXT }
            ])
        }
    }
}

const noBorderLayout = {
    hLineWidth: () => 0,
    vLineWidth: () => 0,
    paddingLeft: () => 0,
    paddingRight: () => 0,
    paddingTop: () => 0,
    paddingBottom: () => 0
}

function costTable(rows: PdfRow[], headerRows = 1): Node {
    return {
        table: {
            widths: ['*', 90],
            headerRows,
            dontBreakRows: true,
            body: rows.map((row) =>
                row.detail
                    ? [
                          {
                              text: row.detail,
                              colSpan: 2,
                              fontSize: 7.5,
                              color: MUTED,
                              margin: [0, 0, 0, 1]
                          },
                          {}
                      ]
                    : [
                          {
                              text: row.label,
                              fontSize: row.accent ? 12 : 9.5,
                              bold: row.bold || row.accent,
                              color: row.accent ? '#FFFFFF' : TEXT,
                              fillColor: row.accent
                                  ? PRIMARY
                                  : row.fill
                                    ? LIGHT
                                    : undefined,
                              margin: [0, 1, 0, 1]
                          },
                          {
                              text: row.value,
                              fontSize: row.accent ? 12 : 9.5,
                              bold: row.bold || row.accent,
                              color: row.accent
                                  ? '#FFFFFF'
                                  : row.danger
                                    ? DANGER
                                    : TEXT,
                              fillColor: row.accent
                                  ? PRIMARY
                                  : row.fill
                                    ? LIGHT
                                    : undefined,
                              alignment: 'right',
                              margin: [0, 1, 0, 1]
                          }
                      ]
            )
        },
        layout: {
            hLineWidth: () => 0.6,
            vLineWidth: (i: number) => (i === 0 || i === 2 ? 0.6 : 0),
            hLineColor: () => BORDER,
            vLineColor: () => BORDER,
            paddingTop: () => 3,
            paddingBottom: () => 3,
            paddingLeft: () => 5,
            paddingRight: () => 5
        }
    }
}

const ACCOMMODATION_WIDTHS = ['*', 58, 88, 88]
const ACCOMMODATION_ALIGN = ['left', 'center', 'right', 'right'] as const

function accommodationBox(
    rows: Array<{ label: string; value: string }>
): Node {
    return {
        table: {
            widths: ACCOMMODATION_WIDTHS,
            body: [
                rows.map((row) => ({
                    text: row.label,
                    fontSize: 8.5,
                    bold: true,
                    color: MUTED,
                    fillColor: LIGHT
                })),
                rows.map((row, index) => ({
                    text: row.value,
                    fontSize: index === rows.length - 1 ? 10.5 : 9.5,
                    bold: index === rows.length - 1,
                    color: TEXT,
                    alignment: ACCOMMODATION_ALIGN[index] ?? 'left'
                }))
            ]
        },
        layout: {
            hLineWidth: () => 0.6,
            vLineWidth: () => 0.6,
            hLineColor: () => BORDER,
            vLineColor: () => BORDER,
            paddingTop: () => 4,
            paddingBottom: () => 4,
            paddingLeft: () => 5,
            paddingRight: () => 5
        }
    }
}

/** Lista con viñetas repartida en columnas parejas (misma regla que la vista previa). */
function bulletColumns(items: string[]): Node {
    const columns = splitEvenly(items, 2)

    return {
        columns: columns.map((column) => ({
            width: '*',
            stack: column.map((item) => ({
                text: `•  ${item}`,
                fontSize: 9.5,
                color: TEXT,
                margin: [0, 1, 0, 1]
            }))
        })),
        columnGap: 12
    }
}

/** Filas label/value repartidas en columnas parejas. */
function labelValueColumns(rows: Array<{ label: string; value: string }>): Node {
    const columns = splitEvenly(rows, 2)

    return {
        columns: columns.map((column) => ({
            width: '*',
            stack: [labelValueTable(column.map((row) => [row.label, row.value]))]
        })),
        columnGap: 12
    }
}

export function buildDocDefinition(
    data: QuotationData,
    number: string
): Record<string, unknown> {
    const company = data.company
    const companyName = company.companyName || 'S Travel Costa Rica'
    const currency = data.currency
    const totals = computeTotals(data)
    const advisor = {
        name: data.advisor.name || company.advisorName || '—',
        email: data.advisor.email || company.advisorEmail || '—'
    }

    const headerLogo: Node = company.logo?.startsWith('data:')
        ? { image: company.logo as string, width: 140, fit: [140, 64] }
        : {
              text: companyName,
              bold: true,
              fontSize: 15,
              color: PRIMARY_DARK
          }

    const content: Node[] = []

    content.push({
        table: {
            widths: ['55%', '45%'],
            body: [
                [
                    { stack: [headerLogo], alignment: 'left' },
                    {
                        stack: [
                            {
                                text: 'COTIZACIÓN',
                                fontSize: 22,
                                bold: true,
                                color: PRIMARY,
                                alignment: 'right'
                            },
                            {
                                text: `N.º ${number}`,
                                fontSize: 12,
                                bold: true,
                                color: TEXT,
                                alignment: 'right',
                                margin: [0, 2, 0, 6]
                            },
                            {
                                text: `Fecha de emisión: ${formatDateLong(
                                    data.issueDate
                                )}`,
                                fontSize: 8.5,
                                color: MUTED,
                                alignment: 'right',
                                margin: [0, 1, 0, 0]
                            },
                            {
                                text: validityLabel(data.validUntil),
                                fontSize: 8.5,
                                color: MUTED,
                                alignment: 'right',
                                margin: [0, 1, 0, 0]
                            },
                            ...(data.estimatedTravelDate ? [{
                                text: `Viaje estimado: ${formatDateLong(data.estimatedTravelDate)}`,
                                fontSize: 8.5,
                                color: MUTED,
                                alignment: 'right',
                                margin: [0, 1, 0, 0]
                            }] : [])
                        ],
                        valign: 'middle'
                    }
                ]
            ]
        },
        layout: noBorderLayout,
        margin: [0, 0, 0, 6]
    })

    content.push({
        canvas: [
            {
                type: 'line',
                x1: 0,
                y1: 0,
                x2: 515,
                y2: 0,
                lineWidth: 2,
                lineColor: PRIMARY
            }
        ],
        margin: [0, 0, 0, 8]
    })

    content.push({
        columns: [
            {
                width: '*',
                stack: [
                    sectionLabel('Asesor'),
                    {
                        layout: noBorderLayout,
                        table: {
                            widths: ['30%', '70%'],
                            body: [
                                ['Nombre', advisor.name].map(
                                    (v, i) =>
                                        ({
                                            text: v,
                                            color: i === 0 ? MUTED : TEXT,
                                            fontSize: i === 0 ? 9 : 9.5
                                        })
                                ),
                                ['Email', advisor.email].map(
                                    (v, i) =>
                                        ({
                                            text: v,
                                            color: i === 0 ? MUTED : TEXT,
                                            fontSize: i === 0 ? 9 : 9.5
                                        })
                                ),
                                ['Teléfono', company.phone || '—'].map(
                                    (v, i) =>
                                        ({
                                            text: v,
                                            color: i === 0 ? MUTED : TEXT,
                                            fontSize: i === 0 ? 9 : 9.5
                                        })
                                ),
                                ['WhatsApp', company.whatsapp || '—'].map(
                                    (v, i) =>
                                        ({
                                            text: v,
                                            color: i === 0 ? MUTED : TEXT,
                                            fontSize: i === 0 ? 9 : 9.5
                                        })
                                )
                            ]
                        }
                    }
                ]
            },
            {
                width: '*',
                stack: [
                    sectionLabel('Datos del cliente'),
                    labelValueTable([
                        ['Cliente', data.client.name || '—'],
                        ['Teléfono', data.client.phone || '—'],
                        ['Email', data.client.email || '—'],
                        ['País', data.client.country || '—']
                    ])
                ]
            }
        ],
        columnGap: 16,
        margin: [0, 0, 0, 8]
    })

    if (data.program) {
        content.push({
            stack: [
                sectionLabel('Programa'),
                {
                    text: data.program.name || '—',
                    fontSize: 13,
                    bold: true,
                    color: TEXT,
                    margin: [0, 0, 0, 2]
                }
            ],
            margin: [0, 0, 0, 6]
        })
    }

    if (data.course) {
        content.push({
            stack: [
                labelValueTable([
                    ['Escuela', data.course.schoolName || '—'],
                    ['Curso', data.course.name || '—'],
                    ['Horario', data.course.scheduleName || '—'],
                    [
                        'Duración',
                        `${data.course.weeks} semanas · ${data.course.hoursPerWeek} horas/semana`
                    ]
                ])
            ],
            margin: [0, 0, 0, 7]
        })
    }

    const includes = quotationIncludes(data)

    if (includes.length > 0) {
        content.push({
            stack: [sectionLabel('Incluye'), bulletColumns(includes)],
            margin: [0, 0, 0, 7]
        })
    }

    content.push({
        stack: [
            sectionLabel('Alojamiento'),
            data.accommodation.included
                ? accommodationBox(
                      accommodationSummary(
                          data.accommodation,
                          totals.accommodation,
                          currency
                      )
                  )
                : {
                      text: 'No incluye alojamiento',
                      fontSize: 9.5,
                      color: MUTED
                  }
        ],
        margin: [0, 0, 0, 7]
    })

    content.push({
        stack: [
            sectionLabel('Extras'),
            data.extras.length === 0
                ? { text: 'Sin extras', fontSize: 9.5, color: MUTED }
                : costTable([
                      { label: 'Concepto', value: 'Monto', bold: true, fill: true },
                      ...data.extras.map((extra) => ({
                          label: extra.name,
                          value:
                              extra.price === 0
                                  ? 'Gratis'
                                  : money(extra.price, currency)
                      }))
                  ])
        ],
        margin: [0, 0, 0, 7]
    })

    const discountLines = computeDiscountLines(data)

    if (discountLines.length > 0) {
        const discountRows: PdfRow[] = discountLines.flatMap((discount) => [
            {
                label: discount.type === 'percent' ? `${discount.name} (${discount.value}%)` : discount.name,
                value: `- ${money(discount.amount, currency)}`,
                bold: true,
                danger: true
            },
            ...(discount.endsAt
                ? [
                      {
                          label: '',
                          value: '',
                          detail: availabilityLabel(discount.endsAt)
                      }
                  ]
                : [])
        ])

        content.push({
            stack: [
                sectionLabel('Descuentos aplicados'),
                costTable([
                    {
                        label: 'Concepto',
                        value: 'Monto',
                        bold: true,
                        fill: true
                    },
                    ...discountRows,
                    {
                        label: 'Total descuentos',
                        value: `- ${money(totals.discount, currency)}`,
                        bold: true,
                        fill: true,
                        danger: true
                    }
                ])
            ],
            margin: [0, 0, 0, 7]
        })
    }

    const summary: PdfRow[] = [
        { label: 'Programa', value: money(totals.course, currency) },
        { label: 'Alojamiento', value: money(totals.accommodation, currency) },
        { label: 'Extras', value: money(totals.extras, currency) },
        { label: 'Subtotal', value: money(totals.subtotal, currency), bold: true }
    ]

    if (discountLines.length > 0) {
        summary.push({
            label: 'Descuento',
            value: `- ${money(totals.discount, currency)}`,
            bold: true
        })
    }

    summary.push({
        label: 'TOTAL',
        value: money(totals.total, currency),
        accent: true
    })

    content.push({
        stack: [sectionLabel('Resumen de costos'), costTable(summary, 0)],
        unbreakable: true,
        margin: [0, 0, 0, 8]
    })

    content.push({
        stack: [
            sectionLabel(companyName),
            labelValueColumns(companyContactRows(company))
        ],
        margin: [0, 0, 0, 3]
    })

    const terms =
        company.terms ||
        'La presente cotización tiene una vigencia determinada. Los precios y condiciones están sujetos a las condiciones indicadas en la cotización.'

    content.push({
        canvas: [
            {
                type: 'line',
                x1: 0,
                y1: 0,
                x2: 515,
                y2: 0,
                lineWidth: 0.6,
                lineColor: BORDER
            }
        ],
        margin: [0, 6, 0, 4]
    })

    content.push({
        stack: [
            {
                text: 'TÉRMINOS Y CONDICIONES',
                headlineLevel: 1,
                fontSize: 9,
                bold: true,
                color: PRIMARY_DARK
            },
            {
                text: terms,
                fontSize: 8,
                color: MUTED,
                margin: [0, 3, 0, 0]
            }
        ]
    })

    return {
        pageSize: 'A4',
        pageBreakBefore: (
            node: { headlineLevel?: number },
            container: { getFollowingNodesOnPage(): unknown[] }
        ) => node.headlineLevel === 1 && container.getFollowingNodesOnPage().length === 0,
        pageMargins: [36, 26, 36, 40],
        info: {
            title: `Cotización ${number}`,
            author: companyName
        },
        defaultStyle: {
            font: 'Roboto',
            fontSize: 9.5,
            color: TEXT
        },
        content,
        footer: (currentPage: number, pageCount: number) => ({
            columns: [
                {
                    text: `${companyName}${company.website ? ` · ${company.website}` : ''}`,
                    alignment: 'left',
                    fontSize: 7.5,
                    color: MUTED,
                    margin: [36, 10, 0, 0]
                },
                {
                    text: `Página ${currentPage} de ${pageCount}`,
                    alignment: 'right',
                    fontSize: 7.5,
                    color: MUTED,
                    margin: [0, 10, 36, 0]
                }
            ]
        })
    } as Record<string, unknown>
}