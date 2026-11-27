require('./load.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const {
    paymentDates,
    paymentPlanEndDate,
    calculatePaymentSchedule,
    validatePaymentPlan,
    isDateOnly
} = require('../../lib/payments.ts')
const plan = {
    totalCents: 10001,
    currency: 'EUR',
    startDate: '2028-01-01',
    estimatedTravelDate: '2028-04-30',
    paymentDay: 30
}
test('monthly dates clamp to leap February and stay inside start/cutoff dates', () => {
    assert.deepEqual(paymentDates(plan), [
        '2028-01-30',
        '2028-02-29',
        '2028-03-30'
    ])
    assert.deepEqual(
        paymentDates({
            ...plan,
            startDate: '2027-01-31',
            estimatedTravelDate: '2027-03-15'
        }),
        ['2027-02-15']
    )
    assert.deepEqual(
        paymentDates({
            ...plan,
            startDate: '2028-03-01',
            estimatedTravelDate: '2028-04-15'
        }),
        ['2028-03-15']
    )
    assert.deepEqual(
        paymentDates({
            ...plan,
            startDate: '2027-12-01',
            estimatedTravelDate: '2028-03-31'
        }),
        ['2027-12-30', '2028-01-30', '2028-02-29']
    )
})
test('integer cents distribute exactly and a smaller or larger actual installment redistributes the rest', () => {
    const original = calculatePaymentSchedule(plan, [])
    assert.deepEqual(
        original.installments.map((row) => row.amountCents),
        [3334, 3334, 3333]
    )
    for (const paid of [2000, 4000]) {
        const result = calculatePaymentSchedule(plan, [
            {
                amountCents: paid,
                installmentDate: '2028-01-30',
                paidOn: '2028-01-30'
            }
        ])
        assert.equal(result.installments.length, 2)
        assert.equal(
            result.installments.reduce(
                (sum, row) => sum + row.amountCents,
                paid
            ),
            10001
        )
        assert.equal(result.balanceCents, 10001 - paid)
    }
})
test('free payments reduce every remaining installment and final underpayment retains a collection date', () => {
    const extra = calculatePaymentSchedule(plan, [
        { amountCents: 1001, installmentDate: null, paidOn: '2028-01-20' }
    ])
    assert.deepEqual(
        extra.installments.map((row) => row.amountCents),
        [3000, 3000, 3000]
    )
    const final = calculatePaymentSchedule(
        plan,
        paymentDates(plan).map((date) => ({
            amountCents: 1000,
            installmentDate: date,
            paidOn: date
        }))
    )
    assert.deepEqual(final.installments, [
        { dueDate: '2028-03-30', amountCents: 7001 }
    ])
})
test('full settlement and overpayment show zero pending installments with credit', () => {
    const result = calculatePaymentSchedule(plan, [
        { amountCents: 11000, installmentDate: null, paidOn: '2028-01-01' }
    ])
    assert.equal(result.creditCents, 999)
    assert.equal(result.balanceCents, 0)
    assert.deepEqual(result.installments, [])
})
test('rejects impossible dates, backwards ranges, noninteger cents and out-of-range monthly days', () => {
    assert.equal(isDateOnly('2027-02-29'), false)
    assert.equal(isDateOnly('2028-02-29'), true)
    assert.equal(isDateOnly('2028-02-31'), false)
    for (const change of [
        { totalCents: 1.5 },
        { totalCents: -1 },
        { startDate: '2029-01-01' },
        { paymentDay: 0 },
        { paymentDay: 32 },
        { currency: 'INVALID' }
    ])
        assert.ok(validatePaymentPlan({ ...plan, ...change }))
})

test('tiny remaining balances never create zero-amount payable installments', () => {
    const result = calculatePaymentSchedule({ ...plan, totalCents: 2 }, [])
    assert.deepEqual(
        result.installments.map((row) => row.amountCents),
        [1, 1]
    )
    assert.equal(
        result.installments.reduce((sum, row) => sum + row.amountCents, 0),
        2
    )
})

test('payment deadline subtracts a calendar month and clamps short months and year boundaries', () => {
    for (const [travel, cutoff] of [
        ['2028-03-31', '2028-02-29'],
        ['2027-03-31', '2027-02-28'],
        ['2028-01-15', '2027-12-15'],
        ['2028-05-31', '2028-04-30']
    ])
        assert.equal(paymentPlanEndDate(travel), cutoff)
    assert.equal(paymentPlanEndDate(''), '')
    assert.equal(paymentPlanEndDate('2027-02-29'), '')
})
test('no installment or final underpayment is due after the deadline', () => {
    for (const travel of ['2028-03-31', '2027-03-15', '2028-01-15']) {
        const input = {
            ...plan,
            startDate: '2027-01-01',
            estimatedTravelDate: travel
        }
        const cutoff = paymentPlanEndDate(travel)
        const dates = paymentDates(input)
        assert.ok(dates.every((day) => day <= cutoff))
        const payments = dates.map((day) => ({
            paidOn: day,
            installmentDate: day,
            amountCents: 1
        }))
        const result = calculatePaymentSchedule(input, payments)
        assert.equal(result.installments.at(-1).dueDate, cutoff)
    }
})
test('new plans reject starts after the cutoff while historical plans still show their balance', () => {
    const input = { ...plan, startDate: '2028-04-01' }
    assert.match(validatePaymentPlan(input), /un mes antes/)
    assert.deepEqual(calculatePaymentSchedule(input, []).installments, [
        { dueDate: '2028-03-30', amountCents: 10001 }
    ])
})

test('fixed installments reserve the remaining balance for the final month', () => {
    const input = {
        ...plan,
        distributionMode: 'fixed',
        installmentAmountCents: 2000
    }
    assert.deepEqual(
        calculatePaymentSchedule(input, []).installments.map(
            (row) => row.amountCents
        ),
        [2000, 2000, 6001]
    )
    const paid = [
        { amountCents: 1000, paidOn: '2027-12-01', installmentDate: null }
    ]
    assert.deepEqual(
        calculatePaymentSchedule(input, paid).installments.map(
            (row) => row.amountCents
        ),
        [2000, 2000, 5001]
    )
    paid.push({
        amountCents: 2500,
        paidOn: '2028-01-30',
        installmentDate: '2028-01-30'
    })
    assert.deepEqual(
        calculatePaymentSchedule(input, paid).installments.map(
            (row) => row.amountCents
        ),
        [2000, 4501]
    )
})
test('fixed installments stop when paid off and a single final month receives all remaining cents', () => {
    const input = {
        ...plan,
        distributionMode: 'fixed',
        installmentAmountCents: 7000
    }
    assert.deepEqual(
        calculatePaymentSchedule(input, []).installments.map(
            (row) => row.amountCents
        ),
        [7000, 3001]
    )
    assert.deepEqual(
        calculatePaymentSchedule(
            { ...input, startDate: '2028-03-01' },
            []
        ).installments.map((row) => row.amountCents),
        [10001]
    )
    assert.deepEqual(
        calculatePaymentSchedule(input, [
            { amountCents: 20000, paidOn: '2028-01-01', installmentDate: null }
        ]).installments,
        []
    )
})
test('invalid fixed amounts are rejected while historical plans retain equal distribution', () => {
    for (const amount of [undefined, null, 0, -1, 1.5, Infinity]) {
        assert.ok(
            validatePaymentPlan({
                ...plan,
                distributionMode: 'fixed',
                installmentAmountCents: amount
            })
        )
    }
    assert.ok(validatePaymentPlan({ ...plan, distributionMode: 'unknown' }))
    assert.equal(validatePaymentPlan(plan), null)
    const result = calculatePaymentSchedule(plan, [
        { amountCents: 1001, paidOn: '2027-12-01', installmentDate: null }
    ])
    assert.deepEqual(
        result.installments.map((row) => row.amountCents),
        [3000, 3000, 3000]
    )
})
