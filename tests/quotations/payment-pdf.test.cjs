/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS PDF tests. */
require('./load.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const {
    buildPaymentDocDefinition,
    buildPaymentPdf,
    completePaymentCalendar
} = require('../../lib/payment-pdf.ts')
const { calculatePaymentSchedule } = require('../../lib/payments.ts')
function fixture() {
    return {
        plan: {
            id: 17,
            totalCents: 100000,
            currency: 'EUR',
            startDate: '2026-01-01',
            estimatedTravelDate: '2026-06-30',
            paymentDay: 30,
            initialPaymentId: 1
        },
        company: {
            companyName: 'S Travel Costa Rica',
            logo: null,
            address: 'San José, Costa Rica',
            email: 'empresa@example.com',
            phone: '+506 2200 0000',
            whatsapp: '+506 8800 0000',
            website: 'https://stravel.example',
            facebook: 'facebook.com/stravel',
            instagram: '@stravel',
            currency: 'EUR'
        },
        advisor: {
            name: 'Asesora de prueba',
            email: 'asesora@example.com',
            phone: '+506 8700 0000'
        },
        generatedAt: new Date('2026-03-15T18:00:00Z'),
        payments: [
            {
                id: 1,
                amountCents: 10000,
                paidOn: '2026-01-10',
                installmentDate: null,
                method: 'Transferencia',
                reference: 'REC-001'
            },
            {
                id: 2,
                amountCents: 20000,
                paidOn: '2026-01-30',
                installmentDate: '2026-01-30',
                method: 'Tarjeta',
                reference: 'REC-002'
            }
        ]
    }
}
function texts(node, result = []) {
    if (!node || typeof node !== 'object') return result
    if (typeof node.text === 'string') result.push(node.text)
    for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach((item) => texts(item, result))
        else if (value && typeof value === 'object') texts(value, result)
    }
    return result
}
test('payment PDF contains company/advisor contacts, actual payments and a complete calendar without client contact fields', () => {
    const data = fixture()
    const output = texts(buildPaymentDocDefinition(data))
    for (const expected of [
        data.company.companyName,
        data.company.address,
        data.company.email,
        data.company.phone,
        data.company.whatsapp,
        data.company.website,
        data.company.facebook,
        data.company.instagram,
        data.advisor.name,
        data.advisor.email,
        data.advisor.phone,
        'Pagos realizados',
        'Plan completo de cuotas',
        'REC-001',
        'REC-002'
    ])
        assert.ok(output.includes(expected), expected)
    assert.ok(!output.includes('Datos del cliente'))
    const calendar = completePaymentCalendar(data.plan, data.payments)
    assert.equal(calendar.length, 5)
    assert.equal(calendar[0].paidCents, 20000)
    assert.equal(calendar[0].pendingCents, 0)
    assert.equal(
        calendar.reduce((sum, row) => sum + row.pendingCents, 0),
        70000
    )
    assert.equal(
        calculatePaymentSchedule(data.plan, data.payments).paidCents,
        30000
    )
})
test('calendar retains legacy paid dates and the final residual without duplicating date rows', () => {
    const data = fixture()
    data.plan.distributionMode = 'fixed'
    data.plan.installmentAmountCents = 10000
    const rows = completePaymentCalendar(data.plan, data.payments)
    assert.equal(rows.at(-1).pendingCents, 40000)
    data.payments.push({
        id: 3,
        amountCents: 5000,
        paidOn: '2025-12-30',
        installmentDate: '2025-12-30'
    })
    const legacy = completePaymentCalendar(data.plan, data.payments)
    assert.equal(legacy[0].dueDate, '2025-12-30')
    assert.equal(legacy[0].paidCents, 5000)
    assert.equal(new Set(legacy.map((row) => row.dueDate)).size, legacy.length)
})
test('PDF exports normal, empty, paid and multipage plans as real PDF bytes', async () => {
    for (const variant of ['standard', 'empty', 'paid', 'long', 'logo']) {
        const data = fixture()
        if (variant === 'logo') data.company.logo = 'data:image/png;base64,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'
        if (variant === 'empty') data.payments = []
        if (variant === 'paid')
            data.payments = [
                {
                    id: 1,
                    paidOn: '2026-01-01',
                    amountCents: 100000,
                    installmentDate: null
                }
            ]
        if (variant === 'long') {
            data.plan.estimatedTravelDate = '2029-03-31'
            data.payments = Array.from({ length: 45 }, (_, index) => ({
                id: index + 1,
                paidOn: `2026-01-${String((index % 28) + 1).padStart(2, '0')}`,
                amountCents: 100,
                installmentDate: null,
                method: 'Transferencia bancaria',
                reference: `REFERENCIA-${index + 1}-Detalle de transferencia para comprobar ajuste de texto largo`
            }))
        }
        const buffer = await buildPaymentPdf(data)
        assert.equal(buffer.subarray(0, 5).toString(), '%PDF-')
        if (process.env.PAYMENT_PDF_OUTPUT) {
            fs.mkdirSync(process.env.PAYMENT_PDF_OUTPUT, { recursive: true })
            fs.writeFileSync(
                `${process.env.PAYMENT_PDF_OUTPUT}/${variant}.pdf`,
                buffer
            )
        }
    }
})
