import { sql } from 'drizzle-orm'
import {
    sqliteTable,
    integer,
    text,
    real,
    uniqueIndex,
    primaryKey,
    index
} from 'drizzle-orm/sqlite-core'
import { relations } from 'drizzle-orm'
import { user, organization } from '@/auth-schema'

export const status = sqliteTable('status', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    status: text('status').notNull().unique(),
    color: text('color').default('#6b7280'),
    isActive: integer('is_active').notNull().default(1)
})

export const priority = sqliteTable('priority', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    priority: text('priority').notNull().unique(),
    color: text('color').default('#6b7280'),
    isActive: integer('is_active').notNull().default(1)
})

export const logs = sqliteTable('logs', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    customerId: integer('customer_id')
        .notNull()
        .references(() => customers.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    changes: text('changes'),
    userId: text('user_id').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    )
})

export const logsRelations = relations(logs, ({ one }) => ({
    customer: one(customers, {
        fields: [logs.customerId],
        references: [customers.id]
    }),
    user: one(user, {
        fields: [logs.userId],
        references: [user.id]
    })
}))

export const referrals = sqliteTable(
    'referrals',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        code: text('code').notNull().unique(),
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        name: text('name'),
        createdAt: integer('created_at', { mode: 'timestamp' }).default(
            sql`(unixepoch())`
        )
    },
    (table) => [uniqueIndex('referrals_code_uidx').on(table.code)]
)

export const referralsRelations = relations(referrals, ({ one, many }) => ({
    user: one(user, {
        fields: [referrals.userId],
        references: [user.id]
    }),
    customers: many(customers)
}))

export const tags = sqliteTable('tags', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tag: text('tag').notNull().unique(),
    color: text('color').default('#6b7280'),
    isActive: integer('is_active').notNull().default(1)
})

export const tagsRelations = relations(tags, ({ many }) => ({
    customerTags: many(customerTags)
}))

export const customerTags = sqliteTable(
    'customer_tags',
    {
        customerId: integer('customer_id')
            .notNull()
            .references(() => customers.id, { onDelete: 'cascade' }),
        tagId: integer('tag_id')
            .notNull()
            .references(() => tags.id, { onDelete: 'cascade' })
    },
    (table) => [primaryKey({ columns: [table.customerId, table.tagId] })]
)

export const customerTagsRelations = relations(customerTags, ({ one }) => ({
    customer: one(customers, {
        fields: [customerTags.customerId],
        references: [customers.id]
    }),
    tag: one(tags, {
        fields: [customerTags.tagId],
        references: [tags.id]
    })
}))

export const customerNotes = sqliteTable('customer_notes', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    customerId: integer('customer_id')
        .notNull()
        .references(() => customers.id, { onDelete: 'cascade' }),
    note: text('note').notNull(),
    userId: text('user_id').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    )
})

export const customerNotesRelations = relations(customerNotes, ({ one }) => ({
    customer: one(customers, {
        fields: [customerNotes.customerId],
        references: [customers.id]
    }),
    user: one(user, {
        fields: [customerNotes.userId],
        references: [user.id]
    })
}))

export const customerTasks = sqliteTable('customer_tasks', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    customerId: integer('customer_id')
        .notNull()
        .references(() => customers.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    dueDate: integer('due_date', { mode: 'timestamp' }),
    urgency: text('urgency', { enum: ['low', 'medium', 'high'] })
        .notNull()
        .default('medium'),
    isCompleted: integer('is_completed', { mode: 'boolean' })
        .notNull()
        .default(false),
    completedAt: integer('completed_at', { mode: 'timestamp' }),
    userId: text('user_id').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    )
})

export const customerTasksRelations = relations(customerTasks, ({ one }) => ({
    customer: one(customers, {
        fields: [customerTasks.customerId],
        references: [customers.id]
    }),
    user: one(user, {
        fields: [customerTasks.userId],
        references: [user.id]
    })
}))

export const customerEvents = sqliteTable('customer_events', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    customerId: integer('customer_id')
        .notNull()
        .references(() => customers.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['videollamada', 'charla', 'presencial'] })
        .notNull()
        .default('charla'),
    purpose: text('purpose', { enum: ['asesoria', 'seguimiento', 'segunda_llamada', 'revision_documentos', 'otro'] }),
    title: text('title'),
    scheduledAt: integer('scheduled_at', { mode: 'timestamp' }),
    status: text('status', { enum: ['pending', 'attended', 'no_show', 'canceled'] })
        .notNull()
        .default('pending'),
    meetingLink: text('meeting_link'),
    userId: text('user_id').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    )
})

export const customerEventsRelations = relations(customerEvents, ({ one }) => ({
    customer: one(customers, {
        fields: [customerEvents.customerId],
        references: [customers.id]
    }),
    user: one(user, {
        fields: [customerEvents.userId],
        references: [user.id]
    })
}))

export const quotationSettings = sqliteTable('quotation_settings', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    companyName: text('company_name').notNull().default('S Travel Costa Rica'),
    logo: text('logo'),
    phone: text('phone'),
    whatsapp: text('whatsapp'),
    email: text('email'),
    website: text('website'),
    facebook: text('facebook'),
    instagram: text('instagram'),
    address: text('address'),
    terms: text('terms'),
    advisorName: text('advisor_name'),
    advisorEmail: text('advisor_email'),
    advisorPhone: text('advisor_phone'),
    currency: text('currency').notNull().default('EUR'),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
})

export const quotationPrograms = sqliteTable('quotation_programs', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    description: text('description'),
    includes: text('includes'),
    isActive: integer('is_active').notNull().default(1),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
})

export const quotationSchools = sqliteTable('quotation_schools', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    description: text('description'),
    logo: text('logo'),
    website: text('website'),
    isActive: integer('is_active').notNull().default(1),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
})

export const quotationSchedules = sqliteTable('quotation_schedules', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    isActive: integer('is_active').notNull().default(1),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
})

export const quotationCourses = sqliteTable('quotation_courses', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    programId: integer('program_id').references(() => quotationPrograms.id),
    schoolId: integer('school_id').references(() => quotationSchools.id),
    name: text('name').notNull(),
    description: text('description'),
    weeks: real('weeks').notNull().default(1),
    scheduleId: integer('schedule_id').references(() => quotationSchedules.id),
    hoursPerWeek: real('hours_per_week').notNull().default(15),
    priceCents: integer('price_cents').notNull().default(0),
    currency: text('currency').notNull().default('EUR'),
    isActive: integer('is_active').notNull().default(1),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
})

export const quotationAccommodations = sqliteTable(
    'quotation_accommodations',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        name: text('name').notNull(),
        type: text('type').notNull().default('Residencia estudiantil'),
        description: text('description'),
        pricePerWeekCents: integer('price_per_week_cents').notNull().default(0),
        currency: text('currency').notNull().default('EUR'),
        minWeeks: real('min_weeks'),
        maxWeeks: real('max_weeks'),
        isActive: integer('is_active').notNull().default(1),
        createdAt: integer('created_at', { mode: 'timestamp' }).default(
            sql`(unixepoch())`
        ),
        updatedAt: integer('updated_at', { mode: 'timestamp' })
            .default(sql`(unixepoch())`)
            .$onUpdate(() => new Date())
    }
)

export const quotationExtras = sqliteTable('quotation_extras', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    description: text('description'),
    priceCents: integer('price_cents').notNull().default(0),
    currency: text('currency').notNull().default('EUR'),
    priceType: text('price_type', { enum: ['fixed', 'variable'] })
        .notNull()
        .default('fixed'),
    application: text('application'),
    isActive: integer('is_active').notNull().default(1),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
})

export const quotationSchoolIncludes = sqliteTable('quotation_school_includes', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    description: text('description'),
    isActive: integer('is_active').notNull().default(1),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
})

export const quotationSchoolIncludeSchools = sqliteTable(
    'quotation_school_include_schools',
    {
        includeId: integer('include_id')
            .notNull()
            .references(() => quotationSchoolIncludes.id, {
                onDelete: 'cascade'
            }),
        schoolId: integer('school_id')
            .notNull()
            .references(() => quotationSchools.id, {
                onDelete: 'cascade'
            })
    },
    (table) => [primaryKey({ columns: [table.includeId, table.schoolId] })]
)

export const quotationDiscounts = sqliteTable('quotation_discounts', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    type: text('type', { enum: ['percent', 'fixed'] })
        .notNull()
        .default('fixed'),
    value: real('value').notNull().default(0),
    currency: text('currency').notNull().default('EUR'),
    startsAt: integer('starts_at', { mode: 'timestamp' }),
    endsAt: integer('ends_at', { mode: 'timestamp' }),
    isActive: integer('is_active').notNull().default(1),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
})

export const quotations = sqliteTable('quotations', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    number: text('number').notNull().unique(),
    customerId: integer('customer_id')
        .notNull()
        .references(() => customers.id, { onDelete: 'cascade' }),
    status: text('status', {
        enum: ['draft', 'sent', 'accepted', 'approved', 'rejected', 'expired', 'canceled']
    })
        .notNull()
        .default('draft'),
    currency: text('currency').notNull().default('EUR'),
    issueDate: integer('issue_date', { mode: 'timestamp' }),
    validUntil: integer('valid_until', { mode: 'timestamp' }),
    advisorId: text('advisor_id').references(() => user.id),
    advisorName: text('advisor_name'),
    advisorEmail: text('advisor_email'),
    clientName: text('client_name').notNull(),
    clientPhone: text('client_phone'),
    clientEmail: text('client_email'),
    clientCountry: text('client_country'),
    programId: integer('program_id'),
    programName: text('program_name'),
    courseId: integer('course_id'),
    schoolId: integer('school_id'),
    schoolName: text('school_name'),
    courseName: text('course_name'),
    scheduleName: text('schedule_name'),
    weeks: real('weeks'),
    hoursPerWeek: real('hours_per_week'),
    coursePriceCents: integer('course_price_cents'),
    accommodationIncluded: integer('accommodation_included', {
        mode: 'boolean'
    })
        .notNull()
        .default(false),
    accommodationId: integer('accommodation_id'),
    accommodationName: text('accommodation_name'),
    accommodationType: text('accommodation_type'),
    accommodationWeeks: real('accommodation_weeks'),
    accommodationPricePerWeekCents: integer(
        'accommodation_price_per_week_cents'
    ),
    courseTotalCents: integer('course_total_cents').notNull().default(0),
    accommodationTotalCents: integer('accommodation_total_cents')
        .notNull()
        .default(0),
    extrasTotalCents: integer('extras_total_cents').notNull().default(0),
    subtotalCents: integer('subtotal_cents').notNull().default(0),
    discountTotalCents: integer('discount_total_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull().default(0),
    data: text('data'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
})

export const quotationItems = sqliteTable('quotation_items', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    quotationId: integer('quotation_id')
        .notNull()
        .references(() => quotations.id, { onDelete: 'cascade' }),
    kind: text('kind', {
        enum: ['course', 'accommodation', 'extra', 'discount']
    }).notNull(),
    label: text('label').notNull(),
    description: text('description'),
    quantity: real('quantity'),
    unitPriceCents: integer('unit_price_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull().default(0),
    currency: text('currency').notNull().default('EUR'),
    sortOrder: integer('sort_order').notNull().default(0),
    sourceType: text('source_type'),
    sourceId: integer('source_id'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    )
})

export const quotationRelations = relations(quotations, ({ one, many }) => ({
    customer: one(customers, {
        fields: [quotations.customerId],
        references: [customers.id]
    }),
    advisor: one(user, {
        fields: [quotations.advisorId],
        references: [user.id]
    }),
    items: many(quotationItems)
}))

export const quotationItemsRelations = relations(
    quotationItems,
    ({ one }) => ({
        quotation: one(quotations, {
            fields: [quotationItems.quotationId],
            references: [quotations.id]
        })
    })
)

export const customers = sqliteTable('customers', {
    // Legacy records remain unassigned until their owner is explicitly confirmed.
    organizationId: text('organization_id').references(() => organization.id),
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    email: text('email').notNull(),
    travelTime: text('travel_time').notNull(),
    country: text('country'),
    city: text('city'),
    budget: text('budget'),
    educationLevel: text('education_level'),
    statusId: integer('status_id')
        .references(() => status.id)
        .notNull()
        .default(1),
    priorityId: integer('priority_id')
        .references(() => priority.id)
        .notNull()
        .default(1),
    referralId: integer('referral_id').references(() => referrals.id),
    assignedTo: text('assigned_to')
        .references(() => user.id)
        .notNull()
        .default('0vd84cJDrYloFlFJRdErhuztO9J9jwaI'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    // No default: Turso rejects ADD COLUMN with a non-constant default,
    // so insert paths set this explicitly.
    statusChangedAt: integer('status_changed_at', { mode: 'timestamp' }),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
}, (table) => [index('customers_organization_idx').on(table.organizationId, table.id)])

export const customersRelations = relations(customers, ({ one, many }) => ({
    referral: one(referrals, {
        fields: [customers.referralId],
        references: [referrals.id]
    }),
    logs: many(logs),
    customerTags: many(customerTags),
    notes: many(customerNotes),
    tasks: many(customerTasks),
    events: many(customerEvents),
    quotations: many(quotations),
    emailRecipients: many(emailCampaignRecipients)
}))

export const EMAIL_CAMPAIGN_STATUSES = [
    'draft',
    'sending',
    'completed'
] as const
export type EmailCampaignStatus =
    (typeof EMAIL_CAMPAIGN_STATUSES)[number]

export const EMAIL_RECIPIENT_STATUSES = [
    'pending',
    'sent',
    'failed',
    'skipped'
] as const
export type EmailRecipientStatus =
    (typeof EMAIL_RECIPIENT_STATUSES)[number]

export const emailCampaigns = sqliteTable('email_campaigns', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    subject: text('subject').notNull(),
    bodyHtml: text('body_html').notNull(),
    // 'visual' = armado con el editor; 'html' = HTML pegado a mano.
    mode: text('mode').notNull().default('visual'),
    bcc: text('bcc'),
    status: text('status', { enum: EMAIL_CAMPAIGN_STATUSES })
        .notNull()
        .default('draft'),
    createdBy: text('created_by').references(() => user.id),
    recipientCount: integer('recipient_count').notNull().default(0),
    sentCount: integer('sent_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    skippedCount: integer('skipped_count').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    startedAt: integer('started_at', { mode: 'timestamp' }),
    completedAt: integer('completed_at', { mode: 'timestamp' })
})

export const emailCampaignRecipients = sqliteTable(
    'email_campaign_recipients',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        campaignId: integer('campaign_id')
            .notNull()
            .references(() => emailCampaigns.id, { onDelete: 'cascade' }),
        customerId: integer('customer_id').references(() => customers.id, {
            onDelete: 'set null'
        }),
        name: text('name').notNull(),
        email: text('email'),
        status: text('status', { enum: EMAIL_RECIPIENT_STATUSES })
            .notNull()
            .default('pending'),
        error: text('error'),
        sentAt: integer('sent_at', { mode: 'timestamp' })
    },
    (table) => [
        uniqueIndex('email_recipients_campaign_uidx').on(
            table.campaignId,
            table.customerId
        ),
        index('email_recipients_campaign_status_idx').on(
            table.campaignId,
            table.status
        )
    ]
)

/**
 * Plantillas de correo guardadas por el usuario. Se organizan en categorías
 * (Seguimiento, Promoción, Cotización, Relación) para elegirla rápido al armar
 * una campaña. Todas son compartidas en la organización.
 */
export const EMAIL_TEMPLATE_CATEGORIES = [
    'Seguimiento',
    'Promoción',
    'Cotización',
    'Relación'
] as const
export type EmailTemplateCategory =
    (typeof EMAIL_TEMPLATE_CATEGORIES)[number]

export const emailTemplates = sqliteTable('email_templates', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    description: text('description'),
    category: text('category', { enum: EMAIL_TEMPLATE_CATEGORIES })
        .notNull()
        .default('Seguimiento'),
    subject: text('subject').notNull(),
    bodyHtml: text('body_html').notNull(),
    createdBy: text('created_by').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    )
})

export const emailCampaignRelations = relations(
    emailCampaigns,
    ({ one, many }) => ({
        author: one(user, {
            fields: [emailCampaigns.createdBy],
            references: [user.id]
        }),
        recipients: many(emailCampaignRecipients)
    })
)

export const emailTemplatesRelations = relations(emailTemplates, ({ one }) => ({
    author: one(user, {
        fields: [emailTemplates.createdBy],
        references: [user.id]
    })
}))

export const emailCampaignRecipientsRelations = relations(
    emailCampaignRecipients,
    ({ one }) => ({
        campaign: one(emailCampaigns, {
            fields: [emailCampaignRecipients.campaignId],
            references: [emailCampaigns.id]
        }),
        customer: one(customers, {
            fields: [emailCampaignRecipients.customerId],
            references: [customers.id]
        })
    })
)

/* -------------------------------------------------------------------------- */
/*                                   Travel                                   */
/* -------------------------------------------------------------------------- */

export const travelStatuses = sqliteTable('travel_statuses', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    status: text('status').notNull().unique(),
    color: text('color').default('#6b7280'),
    isActive: integer('is_active').notNull().default(1)
})

export const travelTags = sqliteTable('travel_tags', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tag: text('tag').notNull().unique(),
    color: text('color').default('#6b7280'),
    isActive: integer('is_active').notNull().default(1)
})

export const travelLeads = sqliteTable('travel_leads', {
    // Legacy records remain unassigned until their owner is explicitly confirmed.
    organizationId: text('organization_id').references(() => organization.id),
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    phone: text('phone').notNull().default(''),
    email: text('email').notNull().default(''),
    metaInboxUrl: text('meta_inbox_url'),
    statusId: integer('status_id')
        .references(() => travelStatuses.id)
        .notNull()
        .default(1),
    // Rango estimado en el que el cliente puede viajar. Se guarda como fecha
    // local (YYYY-MM-DD) para no desplazarse por zona horaria.
    travelDateFrom: text('travel_date_from'),
    travelDateTo: text('travel_date_to'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    ),
    statusChangedAt: integer('status_changed_at', { mode: 'timestamp' }),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
        .default(sql`(unixepoch())`)
        .$onUpdate(() => new Date())
}, (table) => [index('travel_leads_organization_idx').on(table.organizationId, table.id)])

export const travelLeadTags = sqliteTable(
    'travel_lead_tags',
    {
        leadId: integer('lead_id')
            .notNull()
            .references(() => travelLeads.id, { onDelete: 'cascade' }),
        tagId: integer('tag_id')
            .notNull()
            .references(() => travelTags.id, { onDelete: 'cascade' })
    },
    (table) => [
        primaryKey({ columns: [table.leadId, table.tagId] }),
        index('travel_lead_tags_tag_idx').on(table.tagId)
    ]
)

export const travelLeadNotes = sqliteTable('travel_lead_notes', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    leadId: integer('lead_id')
        .notNull()
        .references(() => travelLeads.id, { onDelete: 'cascade' }),
    note: text('note').notNull(),
    userId: text('user_id').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    )
})

export const travelLeadEvents = sqliteTable('travel_lead_events', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    leadId: integer('lead_id')
        .notNull()
        .references(() => travelLeads.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['videollamada', 'charla', 'presencial'] })
        .notNull()
        .default('charla'),
    purpose: text('purpose', { enum: ['asesoria', 'seguimiento', 'segunda_llamada', 'revision_documentos', 'otro'] }),
    title: text('title'),
    scheduledAt: integer('scheduled_at', { mode: 'timestamp' }),
    status: text('status', { enum: ['pending', 'attended', 'no_show', 'canceled'] })
        .notNull()
        .default('pending'),
    meetingLink: text('meeting_link'),
    userId: text('user_id').references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(
        sql`(unixepoch())`
    )
})

export const travelStatusesRelations = relations(travelStatuses, ({ many }) => ({
    leads: many(travelLeads)
}))

export const travelTagsRelations = relations(travelTags, ({ many }) => ({
    leadTags: many(travelLeadTags)
}))

export const travelLeadTagsRelations = relations(
    travelLeadTags,
    ({ one }) => ({
        lead: one(travelLeads, {
            fields: [travelLeadTags.leadId],
            references: [travelLeads.id]
        }),
        tag: one(travelTags, {
            fields: [travelLeadTags.tagId],
            references: [travelTags.id]
        })
    })
)

export const travelLeadsRelations = relations(travelLeads, ({ one, many }) => ({
    status: one(travelStatuses, {
        fields: [travelLeads.statusId],
        references: [travelStatuses.id]
    }),
    tags: many(travelLeadTags),
    notes: many(travelLeadNotes),
    events: many(travelLeadEvents)
}))

export const travelLeadNotesRelations = relations(
    travelLeadNotes,
    ({ one }) => ({
        lead: one(travelLeads, {
            fields: [travelLeadNotes.leadId],
            references: [travelLeads.id]
        }),
        user: one(user, {
            fields: [travelLeadNotes.userId],
            references: [user.id]
        })
    })
)

export const travelLeadEventsRelations = relations(
    travelLeadEvents,
    ({ one }) => ({
        lead: one(travelLeads, {
            fields: [travelLeadEvents.leadId],
            references: [travelLeads.id]
        }),
        user: one(user, {
            fields: [travelLeadEvents.userId],
            references: [user.id]
        })
    })
)

/* -------------------------------------------------------------------------- */
/*                         Google Sheets integration                          */
/* -------------------------------------------------------------------------- */

export const googleSheetsIntegrations = sqliteTable(
    'google_sheets_integrations',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        organizationId: text('organization_id').notNull(),
        name: text('name').notNull().default('Integración'),
        enabled: integer('enabled', { mode: 'boolean' })
            .notNull()
            .default(false),
        webAppUrl: text('web_app_url').notNull().default(''),
        // AES-256-GCM payload. The plain secret is never stored or returned.
        secretEncrypted: text('secret_encrypted'),
        maxAttempts: integer('max_attempts').notNull().default(8),
        // Each integration can export only one or both kinds of leads.
        syncCustomers: integer('sync_customers', { mode: 'boolean' })
            .notNull()
            .default(true),
        syncTravel: integer('sync_travel', { mode: 'boolean' })
            .notNull()
            .default(true),
        // JSON array of status IDs. NULL/empty means every status is exported.
        customerStatusIds: text('customer_status_ids'),
        travelStatusIds: text('travel_status_ids'),
        // JSON array of lead fields to export. NULL/empty means all fields.
        fields: text('fields'),
        customerCursor: integer('customer_cursor'),
        travelCursor: integer('travel_cursor'),
        lastSuccessAt: integer('last_success_at', { mode: 'timestamp' }),
        lastError: text('last_error'),
        lastTestedAt: integer('last_tested_at', { mode: 'timestamp' }),
        createdAt: integer('created_at', { mode: 'timestamp' }).default(
            sql`(unixepoch())`
        ),
        updatedAt: integer('updated_at', { mode: 'timestamp' })
            .default(sql`(unixepoch())`)
            .$onUpdate(() => new Date())
    },
    (table) => [
        index('google_sheets_integrations_org_idx').on(table.organizationId)
    ]
)

export const googleSheetsSyncJobs = sqliteTable(
    'google_sheets_sync_jobs',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        organizationId: text('organization_id').notNull(),
        integrationId: integer('integration_id').references(
            () => googleSheetsIntegrations.id,
            { onDelete: 'cascade' }
        ),
        leadSource: text('lead_source', {
            enum: ['customer', 'travel']
        })
            .notNull()
            .default('customer'),
        leadId: integer('lead_id').notNull(),
        operation: text('operation', { enum: ['upsert', 'delete'] })
            .notNull()
            .default('upsert'),
        status: text('status', {
            enum: ['pending', 'processing', 'failed', 'done', 'dead']
        })
            .notNull()
            .default('pending'),
        attempts: integer('attempts').notNull().default(0),
        nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp' })
            .notNull()
            .default(sql`(unixepoch())`),
        lastError: text('last_error'),
        // Monotonic version sent to Apps Script so an out-of-order request
        // cannot overwrite a newer row.
        version: integer('version').notNull().default(0),
        lockedAt: integer('locked_at', { mode: 'timestamp' }),
        leaseToken: text('lease_token'),
        protocol: integer('protocol').notNull().default(2),
        createdAt: integer('created_at', { mode: 'timestamp' }).default(
            sql`(unixepoch())`
        ),
        updatedAt: integer('updated_at', { mode: 'timestamp' })
            .default(sql`(unixepoch())`)
            .$onUpdate(() => new Date())
    },
    (table) => [
        index('google_sheets_sync_jobs_org_status_idx').on(
            table.organizationId,
            table.status,
            table.nextAttemptAt
        ),
        index('google_sheets_sync_jobs_org_lead_idx').on(
            table.organizationId,
            table.leadSource,
            table.leadId
        ),
        index('google_sheets_sync_jobs_integration_status_idx').on(
            table.integrationId,
            table.status,
            table.nextAttemptAt
        )
    ]
)

// Email preferences are separate from company snapshots saved in quotations.
export const emailSenderSettings = sqliteTable('email_sender_settings', {
    id: integer('id').primaryKey(),
    fromName: text('from_name').notNull()
})

export const quotationEmailSettings = sqliteTable('quotation_email_settings', {
    id: integer('id').primaryKey(),
    copyCompany: integer('copy_company', { mode: 'boolean' }).notNull().default(true),
    defaultTemplateId: text('default_template_id'),
    templates: text('templates').notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`).$onUpdate(() => new Date())
})

export const quotationEmailDeliveries = sqliteTable('quotation_email_deliveries', {
    id: text('id').primaryKey(),
    quotationId: integer('quotation_id').notNull().references(() => quotations.id, { onDelete: 'cascade' }),
    sentBy: text('sent_by').notNull().references(() => user.id),
    recipients: text('recipients').notNull(),
    subject: text('subject').notNull(),
    status: text('status', { enum: ['sending', 'sent', 'partial', 'failed'] }).notNull(),
    providerId: text('provider_id'),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`)
})


export const customerPaymentPlans = sqliteTable('customer_payment_plans', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    customerId: integer('customer_id').notNull().unique().references(() => customers.id, { onDelete: 'cascade' }),
    quotationId: integer('quotation_id').references(() => quotations.id, { onDelete: 'set null' }),
    totalCents: integer('total_cents').notNull(),
    currency: text('currency').notNull().default('EUR'),
    estimatedTravelDate: text('estimated_travel_date').notNull(),
    startDate: text('start_date').notNull(),
    paymentDay: integer('payment_day').notNull().default(30),
    distributionMode: text('distribution_mode', { enum: ['equal', 'fixed'] }).notNull().default('equal'),
    installmentAmountCents: integer('installment_amount_cents'),
    initialPaymentId: integer('initial_payment_id').references(() => customerPayments.id, { onDelete: 'set null' }),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`).$onUpdate(() => new Date())
})

export const customerPayments = sqliteTable('customer_payments', {
    id: integer('id').primaryKey({ autoIncrement: true }),
    customerId: integer('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull(),
    paidOn: text('paid_on').notNull(),
    installmentDate: text('installment_date'),
    scheduledAmountCents: integer('scheduled_amount_cents'),
    method: text('method'),
    reference: text('reference'),
    notes: text('notes'),
    recordedBy: text('recorded_by').notNull().references(() => user.id),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`)
}, (table) => [index('customer_payments_customer_idx').on(table.customerId, table.paidOn)])

// Retained after customer deletion so an old Sheets retry cannot recreate it.
export const googleSheetsInboundReceipts = sqliteTable('google_sheets_inbound_receipts', {
    organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    customerId: integer('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`)
}, (table) => [primaryKey({ columns: [table.organizationId, table.eventId] })])
