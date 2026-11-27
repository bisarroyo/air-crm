require('./load.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const ts = require('typescript')
const calculations = require('../../lib/payments.ts')
function setup({
    session = { user: { id: 'staff' } },
    allowed = true,
    reads = [],
    database,
    schema
} = {}) {
    const writes = []
    const chain = (result) => {
        const query = {
            then: (resolve, reject) =>
                Promise.resolve(result).then(resolve, reject)
        }
        for (const method of [
            'from',
            'where',
            'limit',
            'orderBy',
            'returning',
            'onConflictDoUpdate'
        ])
            query[method] = () => query
        return query
    }
    const db = database || {
        transaction: async (callback) => callback(db),
        update: (table) => ({
            set: (values) => ({
                where: () => {
                    writes.push({ updated: table, values })
                    return chain([{ id: 1, ...values }])
                }
            })
        }),
        select: () => chain(reads.shift() || []),
        insert: (table) => ({
            values: (values) => {
                writes.push({ table, values })
                return chain([{ id: 1, ...values }])
            }
        }),
        delete: (table) => {
            writes.push({ deleted: table })
            return chain([{ id: 1 }])
        }
    }
    const tables =
        schema ||
        Object.fromEntries(
            ['customerPaymentPlans', 'customerPayments', 'quotations'].map(
                (name) => [
                    name,
                    new Proxy(
                        { name },
                        {
                            get: (target, key) =>
                                target[key] || `${name}.${String(key)}`
                        }
                    )
                ]
            )
        )
    const filename = path.resolve(
        __dirname,
        '../../app/api/customers/[id]/payments/route.ts'
    )
    const instance = new Module(filename, module)
    instance.filename = filename
    instance.paths = module.paths
    instance.require = (id) => {
        if (id === 'next/server')
            return {
                NextResponse: {
                    json: (body, options = {}) => Response.json(body, options)
                }
            }
        if (id === 'next/headers') return { headers: async () => new Headers() }
        if (id === '@/lib/auth')
            return { auth: { api: { getSession: async () => session } } }
        if (id === '@/lib/organization-access')
            return { canAccessLeads: async () => allowed }
        if (id === '@/db') return { db }
        if (id === '@/db/schema') return tables
        if (id === '@/lib/payments') return calculations
        if (id === 'drizzle-orm' && database) return module.require(id)
        if (id === 'drizzle-orm')
            return {
                eq: (...args) => args,
                and: (...args) => args,
                desc: (value) => value
            }
        return module.require(id)
    }
    instance._compile(
        ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2020
            }
        }).outputText,
        filename
    )
    return { api: instance.exports, writes }
}
const context = { params: Promise.resolve({ id: '42' }) }
const request = (body) =>
    new Request('http://localhost/api/customers/42/payments', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' }
    })
const plan = {
    totalCents: 10000,
    currency: 'EUR',
    startDate: '2026-01-01',
    estimatedTravelDate: '2026-04-30',
    paymentDay: 30,
    quotationId: null
}
test('all payment operations require a session and organization access before reading or writing', async () => {
    for (const method of ['GET', 'PUT', 'POST', 'DELETE'])
        for (const fixture of [
            { session: null, expected: 401 },
            { allowed: false, expected: 404 }
        ]) {
            const { api, writes } = setup(fixture)
            const response = await api[method](request({}), context)
            assert.equal(response.status, fixture.expected)
            assert.equal(writes.length, 0)
        }
})
test('payment plan rejects malformed money and mismatched approved quotation before writing', async () => {
    for (const [body, reads] of [
        [{ ...plan, totalCents: 0 }, []],
        [
            { ...plan, quotationId: 8 },
            [[{ totalCents: 20000, currency: 'EUR' }]]
        ]
    ]) {
        const { api, writes } = setup({ reads })
        assert.equal((await api.PUT(request(body), context)).status, 400)
        assert.equal(writes.length, 0)
    }
})
test('currency cannot change after payments exist', async () => {
    const { api, writes } = setup({ reads: [[{ currency: 'USD' }]] })
    assert.equal((await api.PUT(request(plan), context)).status, 409)
    assert.equal(writes.length, 0)
})
test('partial installment stores its actual amount, planned amount and authorized recorder', async () => {
    const { api, writes } = setup({ reads: [[plan], []] })
    const response = await api.POST(
        request({
            amountCents: 1500,
            paidOn: '2026-01-30',
            installmentDate: '2026-01-30',
            method: 'Transferencia',
            reference: 'REC-10'
        }),
        context
    )
    assert.equal(response.status, 201)
    assert.equal(writes.length, 1)
    assert.deepEqual(
        { ...writes[0].values },
        {
            customerId: 42,
            amountCents: 1500,
            currency: 'EUR',
            paidOn: '2026-01-30',
            installmentDate: '2026-01-30',
            scheduledAmountCents: 3334,
            method: 'Transferencia',
            reference: 'REC-10',
            notes: null,
            recordedBy: 'staff'
        }
    )
})
test('invalid amount, future date, missing plan and stale installment never write payments', async () => {
    for (const [body, reads, expected] of [
        [{ amountCents: -1, paidOn: '2026-01-01' }, [], 400],
        [{ amountCents: 1.1, paidOn: '2026-01-01' }, [], 400],
        [{ amountCents: 100, paidOn: '2099-01-01' }, [], 400],
        [{ amountCents: 100, paidOn: '2026-01-01' }, [[]], 400],
        [
            {
                amountCents: 100,
                paidOn: '2026-01-01',
                installmentDate: '2026-01-30'
            },
            [
                [plan],
                [
                    {
                        amountCents: 1500,
                        paidOn: '2026-01-01',
                        installmentDate: '2026-01-30'
                    }
                ]
            ],
            409
        ]
    ]) {
        const { api, writes } = setup({ reads })
        assert.equal((await api.POST(request(body), context)).status, expected)
        assert.equal(writes.length, 0)
    }
})

test('approved quotations expose their amount, currency and travel date to the plan form', async () => {
    const { api } = setup({
        reads: [
            [],
            [],
            [
                {
                    id: 8,
                    number: 'COT-8',
                    totalCents: 10000,
                    currency: 'EUR',
                    data: JSON.stringify({ estimatedTravelDate: '2027-04-30' })
                }
            ]
        ]
    })
    const response = await api.GET(request({}), context)
    assert.equal(response.status, 200)
    assert.deepEqual((await response.json()).quotations, [
        {
            id: 8,
            number: 'COT-8',
            totalCents: 10000,
            currency: 'EUR',
            estimatedTravelDate: '2027-04-30'
        }
    ])
})
test('saving a plan inherits the approved quotation travel date when none was provided', async () => {
    const { api, writes } = setup({
        reads: [
            [
                {
                    totalCents: 10000,
                    currency: 'EUR',
                    data: JSON.stringify({ estimatedTravelDate: '2026-04-30' })
                }
            ],
            []
        ]
    })
    const response = await api.PUT(
        request({ ...plan, quotationId: 8, estimatedTravelDate: '' }),
        context
    )
    assert.equal(response.status, 200)
    assert.equal(writes[0].values.estimatedTravelDate, '2026-04-30')
    assert.equal(writes[0].values.quotationId, 8)
})
test('a plan cannot begin during the final month before departure', async () => {
    const { api, writes } = setup()
    const response = await api.PUT(
        request({ ...plan, startDate: '2026-04-01' }),
        context
    )
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, /un mes antes/)
    assert.equal(writes.length, 0)
})

test('initial payments and fixed installments validate before any database write', async () => {
    for (const change of [
        { distributionMode: 'fixed', installmentAmountCents: 0 },
        { distributionMode: 'fixed', installmentAmountCents: 1.5 },
        { distributionMode: 'unknown' },
        { initialPayment: { amountCents: 0, paidOn: '2026-01-01' } },
        { initialPayment: { amountCents: 100, paidOn: '2099-01-01' } },
        { initialPayment: null }
    ]) {
        const { api, writes } = setup()
        const response = await api.PUT(request({ ...plan, ...change }), context)
        assert.equal(response.status, 400)
        assert.equal(writes.length, 0)
    }
})

async function realDatabase() {
    const { createClient } = require('@libsql/client')
    const { drizzle } = require('drizzle-orm/libsql')
    const { sqliteTable, integer, text } = require('drizzle-orm/sqlite-core')
    const client = createClient({ url: ':memory:' })
    await client.executeMultiple(
        "PRAGMA foreign_keys=ON; CREATE TABLE customers(id INTEGER PRIMARY KEY); CREATE TABLE user(id TEXT PRIMARY KEY); CREATE TABLE quotations(id INTEGER PRIMARY KEY,customer_id INTEGER,number TEXT,status TEXT,total_cents INTEGER,currency TEXT,data TEXT,created_at INTEGER); INSERT INTO customers VALUES(42); INSERT INTO user VALUES('staff');"
    )
    for (const file of [
        '0025_heavy_lily_hollister.sql',
        '0027_payment_plan_installments.sql'
    ]) {
        await client.executeMultiple(
            fs.readFileSync(path.resolve('drizzle', file), 'utf8')
        )
    }
    const schema = {
        customerPaymentPlans: sqliteTable('customer_payment_plans', {
            id: integer('id').primaryKey(),
            customerId: integer('customer_id'),
            quotationId: integer('quotation_id'),
            totalCents: integer('total_cents'),
            currency: text('currency'),
            estimatedTravelDate: text('estimated_travel_date'),
            startDate: text('start_date'),
            paymentDay: integer('payment_day'),
            distributionMode: text('distribution_mode'),
            installmentAmountCents: integer('installment_amount_cents'),
            initialPaymentId: integer('initial_payment_id'),
            updatedAt: integer('updated_at', { mode: 'timestamp' })
        }),
        customerPayments: sqliteTable('customer_payments', {
            id: integer('id').primaryKey(),
            customerId: integer('customer_id'),
            amountCents: integer('amount_cents'),
            currency: text('currency'),
            paidOn: text('paid_on'),
            installmentDate: text('installment_date'),
            scheduledAmountCents: integer('scheduled_amount_cents'),
            method: text('method'),
            reference: text('reference'),
            notes: text('notes'),
            recordedBy: text('recorded_by'),
            createdAt: integer('created_at')
        }),
        quotations: sqliteTable('quotations', {
            id: integer('id').primaryKey(),
            customerId: integer('customer_id'),
            number: text('number'),
            status: text('status'),
            totalCents: integer('total_cents'),
            currency: text('currency'),
            data: text('data'),
            createdAt: integer('created_at')
        })
    }
    return { client, api: setup({ database: drizzle(client), schema }).api }
}
test('real SQLite saves plan and first payment atomically, updates it on retries and preserves later payments', async () => {
    const { client, api } = await realDatabase()
    try {
        const input = {
            ...plan,
            distributionMode: 'fixed',
            installmentAmountCents: 2000,
            initialPayment: {
                amountCents: 1000,
                paidOn: '2025-12-01',
                method: 'Transferencia'
            }
        }
        assert.equal((await api.PUT(request(input), context)).status, 200)
        assert.equal((await api.PUT(request(input), context)).status, 200)
        let result = await client.execute('SELECT * FROM customer_payments')
        assert.equal(result.rows.length, 1)
        assert.equal(result.rows[0].amount_cents, 1000)
        assert.equal(
            (
                await api.POST(
                    request({ amountCents: 500, paidOn: '2025-12-02' }),
                    context
                )
            ).status,
            201
        )
        input.initialPayment.amountCents = 1500
        assert.equal((await api.PUT(request(input), context)).status, 200)
        result = await client.execute(
            'SELECT * FROM customer_payments ORDER BY id'
        )
        assert.deepEqual(
            result.rows.map((row) => row.amount_cents),
            [1500, 500]
        )
        const response = await api.GET(request({}), context)
        const body = await response.json()
        assert.equal(body.summary.paidCents, 2000)
        assert.deepEqual(
            body.summary.installments.map((row) => row.amountCents),
            [2000, 2000, 4000]
        )
        assert.equal(body.plan.distributionMode, 'fixed')
        assert.equal(body.plan.initialPaymentId, result.rows[0].id)
        const deleted = await api.DELETE(
            new Request(
                `http://localhost/payments?paymentId=${body.plan.initialPaymentId}`
            ),
            context
        )
        assert.equal(deleted.status, 200)
        assert.equal(
            (
                await client.execute(
                    'SELECT initial_payment_id FROM customer_payment_plans'
                )
            ).rows[0].initial_payment_id,
            null
        )
    } finally {
        client.close()
    }
})
test('real SQLite rolls back the initial payment when the plan fails to save', async () => {
    const { client, api } = await realDatabase()
    try {
        await client.executeMultiple(
            "CREATE TRIGGER reject_plan BEFORE INSERT ON customer_payment_plans BEGIN SELECT RAISE(ABORT, 'test save failure'); END;"
        )
        await assert.rejects(
            api.PUT(
                request({
                    ...plan,
                    initialPayment: { amountCents: 1000, paidOn: '2025-12-01' }
                }),
                context
            ),
            (error) => /test save failure/.test(String(error.cause?.message))
        )
        assert.equal(
            (
                await client.execute(
                    'SELECT COUNT(*) AS count FROM customer_payments'
                )
            ).rows[0].count,
            0
        )
        assert.equal(
            (
                await client.execute(
                    'SELECT COUNT(*) AS count FROM customer_payment_plans'
                )
            ).rows[0].count,
            0
        )
    } finally {
        client.close()
    }
})
test('editing a legacy plan reuses its earliest payment instead of duplicating it', async () => {
    const { client, api } = await realDatabase()
    try {
        assert.equal((await api.PUT(request(plan), context)).status, 200)
        assert.equal(
            (
                await api.POST(
                    request({ amountCents: 500, paidOn: '2025-12-01' }),
                    context
                )
            ).status,
            201
        )
        assert.equal(
            (
                await api.PUT(
                    request({
                        ...plan,
                        initialPayment: {
                            amountCents: 700,
                            paidOn: '2025-12-01'
                        }
                    }),
                    context
                )
            ).status,
            200
        )
        const rows = (await client.execute('SELECT * FROM customer_payments'))
            .rows
        assert.equal(rows.length, 1)
        assert.equal(rows[0].amount_cents, 700)
        assert.equal(
            (
                await client.execute(
                    'SELECT initial_payment_id FROM customer_payment_plans'
                )
            ).rows[0].initial_payment_id,
            rows[0].id
        )
    } finally {
        client.close()
    }
})
