'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
    ArrowLeft,
    Copy,
    Loader2,
    MessageCircle,
    Pencil,
    Trash2,
    UserRound
} from 'lucide-react'
import { useParams, useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import * as z from 'zod'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog'
import {
    Field,
    FieldError,
    FieldGroup,
    FieldLabel
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
    SelectItem,
    SelectGroup,
    SelectContent,
    Select,
    SelectTrigger,
    SelectValue
} from '@/components/ui/select'
import { TagPill, TagSelect, type TagOption } from '@/components/tags'
import { CustomerNotesTasks } from '@/components/customer/notes-tasks'
import { EventCard } from '@/components/events/events-card'
import { QuotationCard } from '@/components/cotizaciones/card'
import { CustomerPaymentSummary } from '@/components/customer/payment-summary'
import { useSession } from '@/hooks/use-session'
import { GlobeLoader } from '@/components/ui/globe-loader'
import { COUNTRY_OPTIONS } from '@/lib/countries'

interface CustomerDetail {
    id: number
    name: string
    phone: string
    email: string
    travelTime: string
    city: string | null
    budget: string | null
    educationLevel: string | null
    country: string | null
    statusId: number
    priorityId: number
    assignedTo: string
    referralId: number | null
    createdAt: string | null
    updatedAt: string | null
    statusName: string | null
    statusIsActive: number | null
    statusColor: string | null
    priorityName: string | null
    priorityIsActive: number | null
    priorityColor: string | null
    assignedUserName: string | null
    assignedUserEmail: string | null
    assignedUserImage: string | null
    tags: TagOption[]
}

interface SelectOption {
    color?: string
    id: number | string
    name: string
}

interface LogEntry {
    id: number
    action: string
    changes: string | null
    createdAt: string | null
    userName: string | null
    userEmail: string | null
    referralCode: string | null
}

const travelTimeLabels: Record<string, string> = {
    '0-3': 'Lo antes posible',
    '3-6': 'En 3-6 meses',
    '6-12': 'En 6-12 meses',
    '12-18': 'En 12-18 meses',
    '0': 'Solo explorando'
}

const customerSchema = z.object({
    city: z.string().trim().max(250, 'Máximo 250 caracteres').optional(),
    budget: z.string().trim().max(250, 'Máximo 250 caracteres').optional(),
    educationLevel: z.string().trim().max(250, 'Máximo 250 caracteres').optional(),
    name: z.string().min(1, 'El nombre es obligatorio'),
    email: z.string().email('Email inválido'),
    phone: z.string().min(1, 'El teléfono es obligatorio'),
    travelTime: z.string().min(1, 'El tiempo de viaje es obligatorio'),
    country: z.string().optional(),
    statusId: z.string().min(1),
    priorityId: z.string().min(1),
    assignedTo: z.string().optional(),
    referralId: z.string().optional()
})

type CustomerFormValues = z.infer<typeof customerSchema>

function formatAction(action: string) {
    const map: Record<string, string> = {
        created: 'Cliente creado',
        updated: 'Cliente actualizado',
        lead_created: 'Lead recibido',
        lead_updated: 'Lead reenviado',
        bulk_updated: 'Actualización masiva'
    }
    return map[action] || action
}

const FIELD_LABELS: Record<string, string> = {
    name: 'Nombre',
    email: 'Email',
    phone: 'Teléfono',
    travelTime: 'Tiempo de viaje',
    travel_time: 'Tiempo de viaje',
    country: 'País',
    city: 'Ciudad',
    budget: 'Presupuesto',
    educationLevel: 'Nivel educativo',
    statusId: 'Estado',
    statusChangedAt: 'Fecha de cambio de estado',
    status_changed_at: 'Fecha de cambio de estado',
    priorityId: 'Prioridad',
    assignedTo: 'Asignado a',
    referralId: 'Referido',
    referralCode: 'Código de referido',
    tags: 'Etiquetas'
}

function formatHistoryDate(value: string | number | null | undefined): string {
    if (value === null || value === undefined || value === '') return 'Ninguno'
    const isDateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    const numericValue = typeof value === 'number'
        ? value
        : /^\d+$/.test(value) ? Number(value) : null
    const date = numericValue !== null
        ? new Date(numericValue < 1e12 ? numericValue * 1000 : numericValue)
        : new Date(isDateOnly ? `${value}T00:00:00Z` : value)
    if (Number.isNaN(date.getTime())) return String(value)
    return date.toLocaleDateString('es-CR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: isDateOnly ? 'UTC' : 'America/Costa_Rica'
    })
}

function resolveValue(
    key: string,
    value: string | number | null | undefined,
    statuses: SelectOption[],
    priorities: SelectOption[],
    users: SelectOption[],
    referrals: Record<string, string>
): string {
    if (value === null || value === undefined || value === '') return 'Ninguno'
    if (key === 'statusChangedAt' || key === 'status_changed_at') {
        return formatHistoryDate(value)
    }
    if (key === 'statusId') {
        return statuses.find((s) => s.id === value)?.name || String(value)
    }
    if (key === 'priorityId') {
        return priorities.find((p) => p.id === value)?.name || String(value)
    }
    if (key === 'assignedTo') {
        return users.find((u) => u.id === value)?.name || String(value)
    }
    if (key === 'referralId' || key === 'referralCode') {
        return referrals[String(value)] || `#${value}`
    }
    if (key === 'travelTime' || key === 'travel_time') {
        return travelTimeLabels[String(value)] || String(value)
    }
    return String(value)
}

function formatChanges(
    changes: string,
    statuses: SelectOption[],
    priorities: SelectOption[],
    users: SelectOption[],
    referrals: Record<string, string>
) {
    const data = JSON.parse(changes) as Record<
        string,
        | {
              from: string | number | null | undefined
              to: string | number | null | undefined
          }
        | string
        | number
        | null
        | undefined
    >
    return Object.entries(data).map(([key, rawValue]) => {
        const label = FIELD_LABELS[key] || key

        const isChangeFormat =
            rawValue !== null &&
            typeof rawValue === 'object' &&
            'from' in rawValue &&
            'to' in rawValue

        if (isChangeFormat) {
            const changeValue = rawValue as {
                from: string | number | null | undefined
                to: string | number | null | undefined
            }
            const { from, to } = changeValue
            const fromDisplay = resolveValue(
                key,
                from,
                statuses,
                priorities,
                users,
                referrals
            )
            const toDisplay = resolveValue(
                key,
                to,
                statuses,
                priorities,
                users,
                referrals
            )
            return { label, value: `${fromDisplay} → ${toDisplay}` }
        }

        return {
            label,
            value: resolveValue(
                key,
                rawValue,
                statuses,
                priorities,
                users,
                referrals
            )
        }
    })
}

function ColorDot({ color }: { color: string }) {
    return (
        <span
            className='inline-block h-3 w-3 shrink-0 rounded-full'
            style={{ backgroundColor: color || '#6b7280' }}
        />
    )
}

export default function CustomerDetailPage() {
    const { id } = useParams<{ id: string }>()
    const router = useRouter()
    const queryClient = useQueryClient()
    const { session } = useSession()
    const isAdmin = session?.user.role === 'admin'

    const [modalOpen, setModalOpen] = useState(false)
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
    const [deleteConfirmText, setDeleteConfirmText] = useState('')
    const [selectedTagIds, setSelectedTagIds] = useState<number[]>([])

    const form = useForm<CustomerFormValues>({
        resolver: zodResolver(customerSchema),
        defaultValues: {
            name: '',
            email: '',
            phone: '',
            travelTime: '',
            city: '',
            budget: '',
            educationLevel: '',
            country: '',
            statusId: '1',
            priorityId: '1',
            assignedTo: '',
            referralId: ''
        }
    })

    const { data: customer, isLoading } = useQuery<CustomerDetail>({
        queryKey: ['customer', id],
        queryFn: async () => {
            const res = await fetch(`/api/customers/${id}`)
            if (!res.ok) {
                if (res.status === 404) {
                    toast.error('Cliente no encontrado')
                    router.push('/leads')
                }
                throw new Error('No se pudo cargar')
            }
            return res.json()
        }
    })

    const { data: statuses = [] } = useQuery({
        queryKey: ['statuses'],
        queryFn: () => fetch('/api/status').then((r) => r.json()),
        select: (data: Array<{ id: number; status: string; color: string }>) =>
            data.map((s) => ({ id: s.id, name: s.status, color: s.color || '#6b7280' }))
    }) as { data: SelectOption[] | undefined }

    const { data: priorities = [] } = useQuery({
        queryKey: ['priorities'],
        queryFn: () => fetch('/api/priority').then((r) => r.json()),
        select: (
            data: Array<{ id: number; priority: string; color: string }>
        ) => data.map((p) => ({ id: p.id, name: p.priority, color: p.color || '#6b7280' }))
    }) as { data: SelectOption[] | undefined }

    const { data: users = [] } = useQuery({
        queryKey: ['users'],
        queryFn: () => fetch('/api/users').then((r) => r.json()),
        select: (
            data: Array<{ id: string; name: string | null; email: string }>
        ) =>
            data.map((u) => ({
                id: u.id,
                name: u.name || u.email
            })),
        enabled: isAdmin
    }) as { data: SelectOption[] | undefined }

    const { data: referralOptions = [] } = useQuery({
        queryKey: ['referrals'],
        queryFn: () => fetch('/api/referrals').then((r) => r.json()),
        select: (data: Array<{ id: number; code: string }>) =>
            data.map((r) => ({
                id: r.id,
                name: r.code
            })),
        enabled: isAdmin
    }) as { data: SelectOption[] | undefined }

    const referralItems = useMemo(
        () =>
            referralOptions.reduce<Record<string, string>>((acc, r) => {
                acc[String(r.id)] = r.name
                return acc
            }, {}),
        [referralOptions]
    )

    const { data: tagOptions = [] } = useQuery({
        queryKey: ['tags'],
        queryFn: () => fetch('/api/tags').then((r) => r.json()),
        select: (
            data: Array<{
                id: number
                tag: string
                color: string
                isActive: number
            }>
        ) =>
            data
                .filter((t) => t.isActive)
                .map((t) => ({
                    id: t.id,
                    name: t.tag,
                    color: t.color || '#6b7280',
                    isActive: t.isActive
                }))
    }) as { data: TagOption[] | undefined }

    const { data: logData } = useQuery<{
        logs: LogEntry[]
        referralNames: Record<string, string>
    }>({
        queryKey: ['logs', id],
        queryFn: async () => {
            const res = await fetch(`/api/customers/${id}/logs`)
            if (!res.ok) throw new Error('No se pudo cargar el historial')
            return res.json()
        }
    })

    const logs = useMemo(() => logData?.logs ?? [], [logData])

    const historyReferralNames = useMemo(
        () => ({ ...logData?.referralNames, ...referralItems }),
        [logData, referralItems]
    )

    const updateMutation = useMutation({
        mutationFn: async (data: CustomerFormValues) => {
            const res = await fetch(`/api/customers/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...data,
                    statusId: Number(data.statusId),
                    priorityId: Number(data.priorityId),
                    referralId: data.referralId
                        ? Number(data.referralId)
                        : null,
                    tagIds: selectedTagIds
                })
            })
            if (!res.ok) {
                const err = await res.json()
                throw new Error(err.error || 'No se pudo actualizar')
            }
            return res.json()
        },
        onSuccess: () => {
            toast.success('Cliente actualizado')
            setModalOpen(false)
            queryClient.invalidateQueries({ queryKey: ['customer', id] })
            queryClient.invalidateQueries({ queryKey: ['customers'] })
            queryClient.invalidateQueries({ queryKey: ['logs', id] })
        },
        onError: (error: Error) => toast.error(error.message)
    })

    const classificationMutation = useMutation({
        mutationFn: async (data: Partial<Pick<CustomerDetail, 'statusId' | 'priorityId'>>) => {
            const res = await fetch(`/api/customers/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            })
            if (!res.ok) {
                const error = await res.json()
                throw new Error(error.error || 'No se pudo actualizar la clasificación')
            }
        },
        onSuccess: async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ['customer', id] }),
                queryClient.invalidateQueries({ queryKey: ['customers'] }),
                queryClient.invalidateQueries({ queryKey: ['logs', id] })
            ])
            toast.success('Clasificación actualizada')
        },
        onError: (error: Error) => toast.error(error.message)
    })

    const deleteMutation = useMutation({
        mutationFn: async () => {
            const res = await fetch(`/api/customers/${id}`, {
                method: 'DELETE'
            })
            if (!res.ok) {
                const err = await res.json()
                throw new Error(err.error || 'No se pudo eliminar')
            }
            return res.json()
        },
        onSuccess: () => {
            toast.success('Cliente eliminado')
            queryClient.invalidateQueries({ queryKey: ['customers'] })
            router.push('/leads')
        },
        onError: (error: Error) => toast.error(error.message)
    })

    const handleBack = () => {
        if (typeof window !== 'undefined' && window.history.length > 1) {
            router.back()
        } else {
            router.push('/leads')
        }
    }

    const openEdit = () => {
        if (!customer) return
        form.reset({
            name: customer.name,
            email: customer.email,
            phone: customer.phone,
            travelTime: customer.travelTime,
            city: customer.city || '',
            budget: customer.budget || '',
            educationLevel: customer.educationLevel || '',
            country: customer.country || '',
            statusId: String(customer.statusId),
            priorityId: String(customer.priorityId),
            assignedTo: customer.assignedTo || '',
            referralId: customer.referralId ? String(customer.referralId) : ''
        })
        setSelectedTagIds(
            customer.tags.filter((t) => t.isActive).map((t) => t.id)
        )
        setModalOpen(true)
    }

    const onSubmit = (data: CustomerFormValues) => updateMutation.mutate(data)

    const handleDelete = () => {
        if (deleteConfirmText !== 'confirm') return
        deleteMutation.mutate()
        setDeleteDialogOpen(false)
        setDeleteConfirmText('')
    }

    if (isLoading) {
        return <GlobeLoader fullScreen={false} className='py-32' />
    }

    if (!customer) return null

    return (
        <div className='container mx-auto p-6'>
            <div className='mb-6 flex items-center gap-4'>
                <Button
                    variant='ghost'
                    size='icon-sm'
                    aria-label='Volver'
                    onClick={handleBack}>
                    <ArrowLeft size={16} />
                </Button>
                <div className='flex-1'>
                    <div className='flex items-center gap-2'>
                        <h1 className='text-xl font-medium'>{customer.name}</h1>
                        <Button
                            type='button'
                            variant='ghost'
                            size='icon-sm'
                            aria-label='Copiar nombre'
                            title='Copiar nombre'
                            onClick={async () => {
                                try {
                                    await navigator.clipboard.writeText(customer.name)
                                    toast.success('Nombre copiado al portapapeles')
                                } catch {
                                    toast.error('No se pudo copiar el nombre')
                                }
                            }}>
                            <Copy size={14} />
                        </Button>
                    </div>
                    <p className='text-sm text-muted-foreground'>
                        Cliente #{customer.id}
                    </p>
                </div>
                <div className='flex gap-2'>
                    <Button size='sm' onClick={openEdit}>
                        <Pencil size={14} /> Editar
                    </Button>
                    {isAdmin && (
                        <Button
                            size='sm'
                            variant='destructive'
                            onClick={() => setDeleteDialogOpen(true)}
                            disabled={deleteMutation.isPending}>
                            {deleteMutation.isPending ? (
                                <Loader2 size={14} className='animate-spin' />
                            ) : (
                                <Trash2 size={14} />
                            )}
                            Eliminar
                        </Button>
                    )}
                </div>
            </div>

            <div className='grid gap-6 md:grid-cols-2'>
                <Card>
                    <CardHeader>
                        <CardTitle>Información de contacto</CardTitle>
                    </CardHeader>
                    <CardContent className='grid gap-3'>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
                                Email
                            </p>
                            <button
                                type='button'
                                title='Copiar email'
                                className='cursor-pointer text-left text-sm hover:underline'
                                onClick={async () => {
                                    try {
                                        await navigator.clipboard.writeText(
                                            customer.email
                                        )
                                        toast.success(
                                            'Email copiado al portapapeles'
                                        )
                                    } catch {
                                        toast.error(
                                            'No se pudo copiar el email'
                                        )
                                    }
                                }}>
                                {customer.email}
                            </button>
                        </div>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
                                Teléfono
                            </p>
                            <div className='flex items-center gap-2'>
                                <button
                                    type='button'
                                    title='Copiar teléfono'
                                    className='cursor-pointer text-left text-sm hover:underline'
                                    onClick={async () => {
                                        try {
                                            await navigator.clipboard.writeText(
                                                customer.phone
                                            )
                                            toast.success(
                                                'Teléfono copiado al portapapeles'
                                            )
                                        } catch {
                                            toast.error(
                                                'No se pudo copiar el teléfono'
                                            )
                                        }
                                    }}>
                                    {customer.phone}
                                </button>
                                <a
                                    href={`https://web.whatsapp.com/send/?phone=${customer.phone.replace(/\D/g, '')}&text&type=phone_number&app_absent=0`}
                                    target='_blank'
                                    rel='noopener noreferrer'
                                    className='inline-flex items-center gap-1 rounded-md bg-green-600 px-2 py-0.5 text-xs font-medium text-white hover:bg-green-700 transition-colors'>
                                    <MessageCircle size={12} />
                                    WhatsApp
                                </a>
                            </div>
                        </div>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
                                Tiempo de viaje
                            </p>
                            <p className='text-sm'>
                                {travelTimeLabels[customer.travelTime] ||
                                    customer.travelTime}
                            </p>
                        </div>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
                                País
                            </p>
                            <p className='text-sm'>
                                {customer.country || 'No especificado'}
                            </p>
                        </div>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>Ciudad</p>
                            <p className='break-words text-sm'>{customer.city || 'No especificado'}</p>
                        </div>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>Presupuesto</p>
                            <p className='break-words text-sm'>{customer.budget || 'No especificado'}</p>
                        </div>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>Nivel educativo</p>
                            <p className='break-words text-sm'>{customer.educationLevel || 'No especificado'}</p>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>Clasificación</CardTitle>
                    </CardHeader>
                    <CardContent className='grid gap-3'>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
                                Estado
                            </p>
                            <Select
                                value={String(customer.statusId)}
                                disabled={classificationMutation.isPending || statuses.length === 0}
                                onValueChange={(value) => {
                                    if (value && Number(value) !== customer.statusId) {
                                        classificationMutation.mutate({ statusId: Number(value) })
                                    }
                                }}>
                                <SelectTrigger aria-label='Cambiar estado' className='mt-1 w-full text-foreground'>
                                    <SelectValue>
                                        <span className='flex items-center gap-2'>
                                            <ColorDot color={customer.statusColor || '#6b7280'} />
                                            {customer.statusName || 'Desconocido'}
                                        </span>
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectGroup>
                                        {statuses.map((option) => (
                                            <SelectItem key={option.id} value={String(option.id)} className='text-foreground'>
                                                <span className='flex items-center gap-2'>
                                                    <ColorDot color={option.color || '#6b7280'} />
                                                    {option.name}
                                                </span>
                                            </SelectItem>
                                        ))}
                                    </SelectGroup>
                                </SelectContent>
                            </Select>
                        </div>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
                                Prioridad
                            </p>
                            <Select
                                value={String(customer.priorityId)}
                                disabled={classificationMutation.isPending || priorities.length === 0}
                                onValueChange={(value) => {
                                    if (value && Number(value) !== customer.priorityId) {
                                        classificationMutation.mutate({ priorityId: Number(value) })
                                    }
                                }}>
                                <SelectTrigger aria-label='Cambiar prioridad' className='mt-1 w-full text-foreground'>
                                    <SelectValue>
                                        <span className='flex items-center gap-2'>
                                            <ColorDot color={customer.priorityColor || '#6b7280'} />
                                            {customer.priorityName || 'Desconocido'}
                                        </span>
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectGroup>
                                        {priorities.map((option) => (
                                            <SelectItem key={option.id} value={String(option.id)} className='text-foreground'>
                                                <span className='flex items-center gap-2'>
                                                    <ColorDot color={option.color || '#6b7280'} />
                                                    {option.name}
                                                </span>
                                            </SelectItem>
                                        ))}
                                    </SelectGroup>
                                </SelectContent>
                            </Select>
                        </div>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
                                Asignado a
                            </p>
                            <div className='mt-1 flex items-center gap-2 text-sm'>
                                <UserRound
                                    size={14}
                                    className='text-muted-foreground'
                                />
                                {customer.assignedUserName ||
                                    customer.assignedUserEmail ||
                                    'Sin asignar'}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>Historial</CardTitle>
                    </CardHeader>
                    <CardContent className='grid gap-3'>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
                                Creado
                            </p>
                            <p className='text-sm'>
                                {customer.createdAt
                                    ? new Date(
                                          customer.createdAt
                                      ).toLocaleString('es', {
                                          dateStyle: 'long',
                                          timeStyle: 'short'
                                      })
                                    : '—'}
                            </p>
                        </div>
                        <div>
                            <p className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
                                Última actualización
                            </p>
                            <p className='text-sm'>
                                {customer.updatedAt
                                    ? new Date(
                                          customer.updatedAt
                                      ).toLocaleString('es', {
                                          dateStyle: 'long',
                                          timeStyle: 'short'
                                      })
                                    : '—'}
                            </p>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>Etiquetas</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className='flex flex-wrap gap-1.5'>
                            {customer.tags.filter((t) => t.isActive).length >
                            0 ? (
                                customer.tags
                                    .filter((t) => t.isActive)
                                    .map((t) => <TagPill key={t.id} tag={t} />)
                            ) : (
                                <span className='text-sm text-muted-foreground'>
                                    Ninguno
                                </span>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>

            <div className='grid gap-6 md:grid-cols-2'>
                <div className='md:col-span-2 mt-6'>
                    <QuotationCard customerId={customer.id} />
                </div>
                <div className='md:col-span-2'>
                    <CustomerPaymentSummary customerId={customer.id} />
                </div>
                <div className='md:col-span-2'>
                    <CustomerNotesTasks customerId={customer.id} />
                </div>
                <div className='md:col-span-2'>
                    <EventCard customerId={customer.id} />
                </div>
            </div>

            <div className='mt-6'>
                <Card>
                    <CardHeader>
                        <CardTitle>Historial de actividad</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {logs.length === 0 ? (
                            <p className='py-4 text-center text-sm text-muted-foreground'>
                                Todavía no hay actividad registrada.
                            </p>
                        ) : (
                            <div className='space-y-0'>
                                {logs.map((log, i) => (
                                    <div
                                        key={log.id}
                                        className='relative flex gap-4 pb-6 last:pb-0'>
                                        {i < logs.length - 1 && (
                                            <div className='absolute left-[7px] top-3 h-full w-px bg-border' />
                                        )}
                                        <div className='flex shrink-0 items-start pt-0.5'>
                                            <div className='h-[15px] w-[15px] rounded-full border-2 border-primary bg-background' />
                                        </div>
                                        <div className='flex-1 space-y-1'>
                                            <div className='flex flex-wrap items-center gap-2 text-sm'>
                                                <span className='font-medium capitalize'>
                                                    {formatAction(log.action)}
                                                </span>
                                                <span className='text-xs text-muted-foreground'>
                                                    {log.userName ||
                                                    log.userEmail
                                                        ? `por ${log.userName || log.userEmail}`
                                                        : 'por Anónimo'}
                                                </span>
                                                {log.referralCode && (
                                                    <span className='rounded bg-primary/10 px-1.5 py-0.5 font-mono text-xs font-medium text-primary'>
                                                        {log.referralCode}
                                                    </span>
                                                )}
                                                <span className='text-xs text-muted-foreground'>
                                                    {log.createdAt
                                                        ? formatHistoryDate(log.createdAt)
                                                        : ''}
                                                </span>
                                            </div>
                                            {log.changes && (
                                                <div className='flex flex-wrap gap-x-4 gap-y-1 rounded-md bg-muted/50 p-2 text-xs'>
                                                    {formatChanges(
                                                        log.changes,
                                                        statuses,
                                                        priorities,
                                                        users,
                                                        historyReferralNames
                                                    ).map(
                                                        ({ label, value }) => (
                                                            <span key={label}>
                                                                <span className='font-medium text-foreground'>
                                                                    {label}:
                                                                </span>{' '}
                                                                <span className='text-muted-foreground'>
                                                                    {value}
                                                                </span>
                                                            </span>
                                                        )
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            <Dialog open={modalOpen} onOpenChange={setModalOpen}>
                <DialogContent className='max-h-[90vh] sm:max-w-3xl overflow-y-auto'>
                    <DialogHeader>
                        <DialogTitle>Editar cliente</DialogTitle>
                        <DialogDescription>
                            Actualizá los datos del cliente.
                        </DialogDescription>
                    </DialogHeader>
                    <form
                        onSubmit={form.handleSubmit(onSubmit)}
                        className='grid gap-4'>
                        <FieldGroup className='grid grid-cols-1 items-start gap-4 sm:grid-cols-2'>
                            <Controller
                                name='name'
                                control={form.control}
                                render={({ field, fieldState }) => (
                                    <Field data-invalid={fieldState.invalid}>
                                        <FieldLabel htmlFor='edit-name'>
                                            Nombre
                                        </FieldLabel>
                                        <Input
                                            {...field}
                                            id='edit-name'
                                            placeholder='Nombre completo'
                                            aria-invalid={fieldState.invalid}
                                        />
                                        {fieldState.invalid && (
                                            <FieldError
                                                errors={[fieldState.error]}
                                            />
                                        )}
                                    </Field>
                                )}
                            />
                            <Controller
                                name='email'
                                control={form.control}
                                render={({ field, fieldState }) => (
                                    <Field data-invalid={fieldState.invalid}>
                                        <FieldLabel htmlFor='edit-email'>
                                            Email
                                        </FieldLabel>
                                        <Input
                                            {...field}
                                            id='edit-email'
                                            type='email'
                                            placeholder='customer@example.com'
                                            aria-invalid={fieldState.invalid}
                                        />
                                        {fieldState.invalid && (
                                            <FieldError
                                                errors={[fieldState.error]}
                                            />
                                        )}
                                    </Field>
                                )}
                            />
                            <Controller
                                name='phone'
                                control={form.control}
                                render={({ field, fieldState }) => (
                                    <Field data-invalid={fieldState.invalid}>
                                        <FieldLabel htmlFor='edit-phone'>
                                            Teléfono
                                        </FieldLabel>
                                        <Input
                                            {...field}
                                            id='edit-phone'
                                            type='tel'
                                            placeholder='+1 (555) 000-0000'
                                            aria-invalid={fieldState.invalid}
                                        />
                                        {fieldState.invalid && (
                                            <FieldError
                                                errors={[fieldState.error]}
                                            />
                                        )}
                                    </Field>
                                )}
                            />
                            <Controller
                                name='travelTime'
                                control={form.control}
                                render={({ field, fieldState }) => (
                                    <Field data-invalid={fieldState.invalid}>
                                        <FieldLabel htmlFor='edit-travelTime'>
                                            Tiempo de viaje
                                        </FieldLabel>
                                        <Select
                                            value={
                                                travelTimeLabels[field.value] ||
                                                field.value
                                            }
                                            onValueChange={field.onChange}>
                                            <SelectTrigger
                                                id='edit-travelTime'
                                                aria-invalid={
                                                    fieldState.invalid
                                                }>
                                                <SelectValue placeholder='Seleccionar...' />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    <SelectItem value='0-3'>
                                                        Lo antes posible
                                                    </SelectItem>
                                                    <SelectItem value='3-6'>
                                                        En 3-6 meses
                                                    </SelectItem>
                                                    <SelectItem value='6-12'>
                                                        En 6-12 meses
                                                    </SelectItem>
                                                    <SelectItem value='12-18'>
                                                        En 12-18 meses
                                                    </SelectItem>
                                                    <SelectItem value='0'>
                                                        Solo explorando
                                                    </SelectItem>
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                        {fieldState.invalid && (
                                            <FieldError
                                                errors={[fieldState.error]}
                                            />
                                        )}
                                    </Field>
                                )}
                            />
                            <Controller
                                name='country'
                                control={form.control}
                                render={({ field }) => (
                                    <Field>
                                        <FieldLabel htmlFor='edit-country'>
                                            País
                                        </FieldLabel>
                                        <Select
                                            value={field.value || ''}
                                            onValueChange={field.onChange}>
                                            <SelectTrigger id='edit-country'>
                                                <SelectValue placeholder='No especificado' />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    {COUNTRY_OPTIONS.map(
                                                        (country) => (
                                                            <SelectItem
                                                                key={country}
                                                                value={country}>
                                                                {country}
                                                            </SelectItem>
                                                        )
                                                    )}
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </Field>
                                )}
                            />
                            <Controller
                                name='city'
                                control={form.control}
                                render={({ field, fieldState }) => (
                                    <Field data-invalid={fieldState.invalid}>
                                        <FieldLabel htmlFor='customer-city'>
                                            Ciudad (opcional)
                                        </FieldLabel>
                                        <Input
                                            {...field}
                                            value={field.value ?? ''}
                                            id='customer-city'
                                            placeholder='Ej. San José'
                                            maxLength={250}
                                            aria-invalid={fieldState.invalid}
                                        />
                                        {fieldState.invalid && (
                                            <FieldError errors={[fieldState.error]} />
                                        )}
                                    </Field>
                                )}
                            />
                            <Controller
                                name='budget'
                                control={form.control}
                                render={({ field, fieldState }) => (
                                    <Field data-invalid={fieldState.invalid}>
                                        <FieldLabel htmlFor='customer-budget'>
                                            Presupuesto (opcional)
                                        </FieldLabel>
                                        <Input
                                            {...field}
                                            value={field.value ?? ''}
                                            id='customer-budget'
                                            placeholder='Ej. 5.000 USD'
                                            maxLength={250}
                                            aria-invalid={fieldState.invalid}
                                        />
                                        {fieldState.invalid && (
                                            <FieldError errors={[fieldState.error]} />
                                        )}
                                    </Field>
                                )}
                            />
                            <Controller
                                name='educationLevel'
                                control={form.control}
                                render={({ field, fieldState }) => (
                                    <Field data-invalid={fieldState.invalid}>
                                        <FieldLabel htmlFor='customer-educationLevel'>
                                            Nivel educativo (opcional)
                                        </FieldLabel>
                                        <Input
                                            {...field}
                                            value={field.value ?? ''}
                                            id='customer-educationLevel'
                                            placeholder='Ej. Bachillerato universitario'
                                            maxLength={250}
                                            aria-invalid={fieldState.invalid}
                                        />
                                        {fieldState.invalid && (
                                            <FieldError errors={[fieldState.error]} />
                                        )}
                                    </Field>
                                )}
                            />
                            <Controller
                                name='statusId'
                                control={form.control}
                                render={({ field }) => (
                                    <Field>
                                        <FieldLabel htmlFor='edit-statusId'>
                                            Estado
                                        </FieldLabel>
                                        <Select
                                            value={
                                                statuses.find(
                                                    (s) =>
                                                        s.id ===
                                                        Number(field.value)
                                                )?.name || ''
                                            }
                                            onValueChange={field.onChange}>
                                            <SelectTrigger id='edit-statusId'>
                                                <SelectValue placeholder='Seleccionar...' />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    {statuses.map((s) => (
                                                        <SelectItem
                                                            key={s.id}
                                                            value={String(
                                                                s.id
                                                            )}>
                                                            {s.name}
                                                        </SelectItem>
                                                    ))}
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </Field>
                                )}
                            />
                            <Controller
                                name='priorityId'
                                control={form.control}
                                render={({ field }) => (
                                    <Field>
                                        <FieldLabel htmlFor='edit-priorityId'>
                                            Prioridad
                                        </FieldLabel>
                                        <Select
                                            value={
                                                priorities.find(
                                                    (p) =>
                                                        p.id ===
                                                        Number(field.value)
                                                )?.name || ''
                                            }
                                            onValueChange={field.onChange}>
                                            <SelectTrigger id='edit-priorityId'>
                                                <SelectValue placeholder='Seleccionar...' />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    {priorities.map((p) => (
                                                        <SelectItem
                                                            key={p.id}
                                                            value={String(
                                                                p.id
                                                            )}>
                                                            {p.name}
                                                        </SelectItem>
                                                    ))}
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </Field>
                                )}
                            />
                            {isAdmin && (
                                <Controller
                                    name='assignedTo'
                                    control={form.control}
                                    render={({ field }) => (
                                        <Field>
                                            <FieldLabel htmlFor='edit-assignedTo'>
                                                Asignado a
                                            </FieldLabel>
                                            <Select
                                                value={
                                                    users.find(
                                                        (u) =>
                                                            u.id === field.value
                                                    )?.name || ''
                                                }
                                                onValueChange={field.onChange}>
                                                <SelectTrigger id='edit-assignedTo'>
                                                    <SelectValue placeholder='Seleccionar...' />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectGroup>
                                                        {users.map((u) => (
                                                            <SelectItem
                                                                key={u.id}
                                                                value={u.id}>
                                                                {u.name}
                                                            </SelectItem>
                                                        ))}
                                                    </SelectGroup>
                                                </SelectContent>
                                            </Select>
                                        </Field>
                                    )}
                                />
                            )}
                            {isAdmin && (
                                <Controller
                                    name='referralId'
                                    control={form.control}
                                    render={({ field }) => (
                                        <Field>
                                            <FieldLabel htmlFor='edit-referralId'>
                                                Código de referido
                                            </FieldLabel>
                                            <Select
                                                value={field.value}
                                                items={referralItems}
                                                onValueChange={field.onChange}>
                                                <SelectTrigger id='edit-referralId'>
                                                    <SelectValue placeholder='Seleccionar...' />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectGroup>
                                                        <SelectItem value=''>
                                                            Ninguno
                                                        </SelectItem>
                                                        {referralOptions.map(
                                                            (r) => (
                                                                <SelectItem
                                                                    key={r.id}
                                                                    value={String(
                                                                        r.id
                                                                    )}>
                                                                    {r.name}
                                                                </SelectItem>
                                                            )
                                                        )}
                                                    </SelectGroup>
                                                </SelectContent>
                                            </Select>
                                        </Field>
                                    )}
                                />
                            )}
                            <Field className='sm:col-span-2'>
                                <FieldLabel>Etiquetas</FieldLabel>
                                <TagSelect
                                    options={tagOptions}
                                    selected={selectedTagIds}
                                    onToggle={(id) =>
                                        setSelectedTagIds((prev) =>
                                            prev.includes(id)
                                                ? prev.filter((i) => i !== id)
                                                : [...prev, id]
                                        )
                                    }
                                />
                            </Field>
                        </FieldGroup>
                        <div className='flex justify-end gap-2 pt-2'>
                            <Button
                                type='button'
                                variant='ghost'
                                onClick={() => setModalOpen(false)}>
                                Cancelar
                            </Button>
                            <Button
                                type='submit'
                                disabled={updateMutation.isPending}>
                                {updateMutation.isPending ? (
                                    <Loader2
                                        size={16}
                                        className='animate-spin'
                                    />
                                ) : (
                                    'Actualizar cliente'
                                )}
                            </Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                <DialogContent className='sm:max-w-md'>
                    <DialogHeader>
                        <DialogTitle className='text-destructive'>
                            Eliminar cliente
                        </DialogTitle>
                        <DialogDescription>
                            Esta acción no se puede deshacer. Se eliminará
            permanentemente <strong>{customer?.name}</strong> y todos sus
            datos asociados.
                        </DialogDescription>
                    </DialogHeader>
                    <div className='mb-4'>
                        <label className='mb-1 block text-sm font-medium'>
                            Escribí{' '}
                            <span className='font-mono font-bold text-destructive'>
                                confirm
                            </span>{' '}
                            para continuar
                        </label>
                        <Input
                            value={deleteConfirmText}
                            onChange={(e) =>
                                setDeleteConfirmText(e.target.value)
                            }
                            placeholder='confirm'
                            className='h-9'
                        />
                    </div>
                    <div className='flex justify-end gap-2'>
                        <Button
                            type='button'
                            variant='ghost'
                            className='cursor-pointer'
                            onClick={() => {
                                setDeleteDialogOpen(false)
                                setDeleteConfirmText('')
                            }}>
                            Cancelar
                        </Button>
                        <Button
                            variant='destructive'
                            disabled={
                                deleteConfirmText !== 'confirm' ||
                                deleteMutation.isPending
                            }
                            onClick={handleDelete}>
                            {deleteMutation.isPending ? (
                                <Loader2 size={16} className='animate-spin' />
                            ) : (
                                'Eliminar'
                            )}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    )
}
