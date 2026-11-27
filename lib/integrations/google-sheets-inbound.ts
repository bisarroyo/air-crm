import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import { member } from '@/auth-schema'
import { customers, googleSheetsInboundReceipts, logs, priority, referrals, status } from '@/db/schema'

export const SHEETS_ASSIGNEE = '0vd84cJDrYloFlFJRdErhuztO9J9jwaI'
export class InboundError extends Error {
    constructor(message: string, public statusCode = 400) { super(message) }
}

export function validWebhookToken(header: string | null, secret: string): boolean {
    if (!secret || !header?.startsWith('Bearer ')) return false
    const hash = (value: string) => createHash('sha256').update(value).digest()
    return timingSafeEqual(hash(header.slice(7)), hash(secret))
}

export function normalizeSheetsPhone(value: string): string {
    const digits = value.replace(/^p:/i, '').replace(/[^0-9]/g, '')
    if (digits.length === 13 && digits.startsWith('00506')) return digits.slice(5)
    return digits.length === 11 && digits.startsWith('506') ? digits.slice(3) : digits
}
const required = (label: string, max = 250) => z.string().trim().min(1, `${label} es obligatorio`).max(max)
export const sheetsInboundSchema = z.object({
    eventId: z.string().uuid(),
    lead_status: z.literal('CREATED'),
    correo_electrónico: required('Correo', 254).pipe(z.email()).transform(value => value.toLowerCase()),
    nombre_completo: required('Nombre'),
    número_de_teléfono: required('Teléfono', 40)
        .refine(value => /^(?:p:)?\+?[0-9\s().-]+$/i.test(value), 'Teléfono inválido')
        .transform(normalizeSheetsPhone)
        .refine(value => /^[0-9]{8,15}$/.test(value), 'El teléfono debe tener entre 8 y 15 dígitos'),
    ciudad: required('Ciudad'),
    nivel_de_formación: required('Nivel de formación')
})

/** One write transaction serializes identity lookup, customer mutation and receipt.
 * Retries return the stored result, even if the customer's status later changed. */
export async function receiveSheetsLead(organizationId: string, input: unknown) {
    const parsed = sheetsInboundSchema.safeParse(input)
    if (!parsed.success) throw new InboundError(parsed.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; '))
    const lead = parsed.data
    const fingerprint = createHash('sha256').update(JSON.stringify(lead)).digest('hex')
    return db.transaction(async tx => {
        const receiptWhere = and(eq(googleSheetsInboundReceipts.organizationId, organizationId), eq(googleSheetsInboundReceipts.eventId, lead.eventId))
        const [receipt] = await tx.select().from(googleSheetsInboundReceipts).where(receiptWhere)
        if (receipt) {
            if (receipt.fingerprint !== fingerprint) throw new InboundError('El eventId ya fue usado con otros datos. Revisá la fila antes de generar otro ID.', 409)
            return { ok: true, eventId: lead.eventId, customerId: receipt.customerId, action: receipt.action, duplicate: true }
        }
        const [owner] = await tx.select({ id: member.id }).from(member).where(and(eq(member.organizationId, organizationId), eq(member.userId, SHEETS_ASSIGNEE))).limit(1)
        const [newStatus] = await tx.select({ id: status.id }).from(status).where(and(sql`lower(trim(${status.status})) = 'nuevo'`, eq(status.isActive, 1))).limit(1)
        const priorities = await tx.select({ id: priority.id }).from(priority).where(and(inArray(priority.id, [1, 3]), eq(priority.isActive, 1)))
        const [referral] = await tx.select({ id: referrals.id }).from(referrals).where(eq(referrals.id, 7))
        if (!owner || !newStatus || priorities.length !== 2 || !referral) {
            throw new InboundError('Configuración incompleta: verificar organización, membresía del asesor, estado Nuevo activo, prioridades 1 y 3 activas y referido 7.', 503)
        }
        // SQLite has no built-in regexp_replace. Strip supported phone formatting,
        // then compare CR local, +506 and 00506 spellings of the same number.
        const digits = sql`replace(replace(replace(replace(replace(replace(replace(replace(lower(${customers.phone}), 'p:', ''), '+', ''), ' ', ''), '-', ''), '(', ''), ')', ''), '.', ''), char(9), '')`
        const phone = sql`case when length(${digits}) = 13 and substr(${digits}, 1, 5) = '00506' then substr(${digits}, 6) when length(${digits}) = 11 and substr(${digits}, 1, 3) = '506' then substr(${digits}, 4) else ${digits} end`
        const matches = await tx.select({ id: customers.id, statusId: customers.statusId, priorityId: customers.priorityId, assignedTo: customers.assignedTo }).from(customers)
            .where(and(eq(customers.organizationId, organizationId), or(sql`lower(trim(${customers.email})) = ${lead.correo_electrónico}`, sql`${phone} = ${lead.número_de_teléfono}`))).limit(2)
        if (matches.length > 1) throw new InboundError('El correo o teléfono coinciden con varios clientes; resolver el duplicado en el CRM.', 409)
        const existing = matches[0]
        const now = new Date()
        const values = {
            name: lead.nombre_completo, email: lead.correo_electrónico, phone: lead.número_de_teléfono,
            city: lead.ciudad, educationLevel: lead.nivel_de_formación,
            country: 'Costa Rica', travelTime: '0', referralId: 7, assignedTo: SHEETS_ASSIGNEE,
            statusId: newStatus.id, priorityId: existing ? 3 : 1, updatedAt: now,
            ...(!existing || existing.statusId !== newStatus.id ? { statusChangedAt: now } : {})
        }
        const [customer] = existing
            ? await tx.update(customers).set(values).where(and(eq(customers.id, existing.id), eq(customers.organizationId, organizationId))).returning({ id: customers.id })
            : await tx.insert(customers).values({ ...values, organizationId }).returning({ id: customers.id })
        const action = existing ? 'recontacted' : 'created'
        await tx.insert(logs).values({ customerId: customer.id, userId: SHEETS_ASSIGNEE, action: existing ? 'customer_updated' : 'customer_created', changes: JSON.stringify({ source: 'google_sheets_webhook', eventId: lead.eventId, action, previous: existing ?? null, statusId: newStatus.id, priorityId: values.priorityId, assignedTo: SHEETS_ASSIGNEE }) })
        await tx.insert(googleSheetsInboundReceipts).values({ organizationId, eventId: lead.eventId, fingerprint, customerId: customer.id, action })
        return { ok: true, eventId: lead.eventId, customerId: customer.id, action, duplicate: false }
    }, { behavior: 'immediate' })
}
