import { organizationAccess } from '@/lib/organization-access'
import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { customers, logs, customerTags } from '@/db/schema'
import {
    buildImportContext,
    parseImportRows,
    validateImportRow
} from '@/lib/leads-import-validate'
import {
    mergeDefaults,
    type ImportDefaults,
    type NormalizedLeadRow
} from '@/lib/leads-import'
import { getTagNamesByIds, resolveExistingTagIds } from '@/lib/tags'
import {
    enqueueLeadSyncs,
    scheduleGoogleSheetsProcessing
} from '@/lib/integrations/google-sheets'

export const maxDuration = 30

export async function POST(request: Request) {
    const session = await auth.api.getSession({
        headers: await headers()
    })
    if (!session) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const organizationId = await organizationAccess(session)
    if (!organizationId) {
        return NextResponse.json({ error: 'Seleccioná una organización de la que seas miembro' }, { status: 403 })
    }

    const body = await request.json().catch(() => null)
    const leads = parseImportRows(body || {})

    if (!leads) {
        return NextResponse.json(
            { error: 'A leads array (1 to 500 rows) is required' },
            { status: 400 }
        )
    }

    const defaults: ImportDefaults = {
        statusId: body?.defaultStatusId,
        priorityId: body?.defaultPriorityId,
        referralId: body?.defaultReferralId,
        assignedTo: body?.defaultAssignedTo,
        city: body?.defaultCity,
        budget: body?.defaultBudget,
        educationLevel: body?.defaultEducationLevel,
        country: body?.defaultCountry
    }
    const mergedLeads = mergeDefaults(leads, defaults)

    const batchTagIds = await resolveExistingTagIds(body?.tagIds)
    const batchTagNames = batchTagIds.length
        ? [...(await getTagNamesByIds(batchTagIds)).values()]
        : []

    const ctx = await buildImportContext(
        session.user.id,
        session.user.role,
        organizationId
    )

    const seenEmails = new Map<string, number>()
    const validRows: NormalizedLeadRow[] = []
    const outcomes: {
        index: number
        row: number
        status: 'imported' | 'skipped'
        reason?: string
    }[] = []

    for (let i = 0; i < mergedLeads.length; i++) {
        const result = validateImportRow(mergedLeads[i], ctx, i + 1)
        const lead = result.lead

        if (lead) {
            const email = lead.email
            if (ctx.existingEmails.has(email)) {
                result.errors.push(
                    'Ya existe un cliente con este email'
                )
            }
            const firstRow = seenEmails.get(email)
            if (firstRow !== undefined) {
                result.errors.push(
                    `Email duplicado dentro del archivo (fila ${firstRow})`
                )
            } else {
                seenEmails.set(email, lead.row)
            }
            result.valid = result.errors.length === 0
        }

        if (result.valid && lead) {
            validRows.push(lead)
            outcomes.push({
                index: i,
                row: lead.row,
                status: 'imported'
            })
        } else {
            outcomes.push({
                index: i,
                row: lead?.row ?? i + 1,
                status: 'skipped',
                reason: result.errors[0] || 'Fila inválida'
            })
        }
    }

    let importedCount = 0
    const importedIds: number[] = []
    if (validRows.length > 0) {
        try {
            await db.transaction(async (tx) => {
                for (const lead of validRows) {
                    const [inserted] = await tx
                        .insert(customers)
                        .values({
                organizationId,
                            name: lead.name,
                            email: lead.email,
                            phone: lead.phone,
                            travelTime: lead.travelTime,
                            country: lead.country ?? null,
                            city: lead.city ?? null,
                            budget: lead.budget ?? null,
                            educationLevel: lead.educationLevel ?? null,
                            statusId: lead.statusId ?? 1,
                            priorityId: lead.priorityId ?? 1,
                            referralId: lead.referralId ?? null,
                            assignedTo: lead.assignedTo || session.user.id,
                            statusChangedAt: new Date()
                        })
                        .returning({ id: customers.id })

                    if (batchTagIds.length > 0) {
                        await tx.insert(customerTags).values(
                            batchTagIds.map((tagId) => ({
                                customerId: inserted.id,
                                tagId
                            }))
                        )
                    }

                    await tx.insert(logs).values({
                        customerId: inserted.id,
                        action: 'lead_imported',
                        changes: JSON.stringify({
                            name: lead.name,
                            email: lead.email,
                            phone: lead.phone,
                            travelTime: lead.travelTime,
                            country: lead.country ?? null,
                            city: lead.city ?? null,
                            budget: lead.budget ?? null,
                            educationLevel: lead.educationLevel ?? null,
                            statusId: lead.statusId ?? 1,
                            priorityId: lead.priorityId ?? 1,
                            referralId: lead.referralId ?? null,
                            assignedTo: lead.assignedTo || session.user.id,
                            ...(batchTagNames.length > 0
                                ? { tags: batchTagNames }
                                : {})
                        }),
                        userId: session.user.id
                    })

                    importedCount++
                    importedIds.push(inserted.id)
                }
            })
        } catch (error: unknown) {
            const message =
                error instanceof Error
                    ? error.message
                    : 'No se pudieron importar los leads'
            return NextResponse.json({ error: message }, { status: 500 })
        }
    }

    if (
        importedIds.length > 0 &&
        (await enqueueLeadSyncs(
            organizationId,
            'customer',
            importedIds
        ))
    ) {
        scheduleGoogleSheetsProcessing(organizationId, {
            limit: 25,
            timeBudgetMs: 20_000
        })
    }

    return NextResponse.json({
        imported: importedCount,
        skipped: outcomes.length - importedCount,
        outcomes
    })
}