import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Loader2, Plus } from 'lucide-react'
import { useState } from 'react'
import {
    DEFAULT_EVENT_TYPE,
    DEFAULT_EVENT_PURPOSE,
    eventSchedulingDefaults,
    EVENT_PURPOSE_OPTIONS,
    type EventPurpose
} from '@/lib/events'
import { toast } from 'sonner'

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { TimePicker } from '@/components/ui/time-picker'
import {
    type CustomerEvent,
    type EventType,
    normalizeMeetingLink
} from './shared'

const EVENT_TYPE_OPTIONS: Array<{ value: EventType; label: string }> = [
    { value: 'videollamada', label: 'Videollamada' },
    { value: 'charla', label: 'Charla' },
    { value: 'presencial', label: 'Cita presencial' }
]

export function CreateEventButton({
    customerId,
    className,
    apiBase
}: {
    customerId: number
    className?: string
    apiBase?: string
}) {
    const [open, setOpen] = useState(false)
    return (
        <>
            <Button
                size='sm'
                onClick={() => setOpen(true)}
                className={className}
            >
                <Plus size={14} /> Agregar evento
            </Button>
            <CreateEventDialog
                customerId={customerId}
                apiBase={apiBase}
                open={open}
                onOpenChange={setOpen}
            />
        </>
    )
}

function EventForm({
    customerId,
    event,
    onDone,
    apiBase
}: {
    customerId: number
    event?: CustomerEvent
    onDone: () => void
    apiBase?: string
}) {
    const queryClient = useQueryClient()
    const base = apiBase ?? `/api/customers/${customerId}`

    const initialParts = eventSchedulingDefaults(
        event ? event.scheduledAt : undefined
    )

    const [type, setType] = useState<EventType>(
        event?.type ?? DEFAULT_EVENT_TYPE
    )
    const [purpose, setPurpose] = useState<EventPurpose | ''>(
        event ? (event.purpose ?? '') : DEFAULT_EVENT_PURPOSE
    )
    const [title, setTitle] = useState(event?.title ?? '')
    const [scheduledDate, setScheduledDate] = useState(initialParts.date)
    const [scheduledTime, setScheduledTime] = useState(initialParts.time)
    const [meetingLink, setMeetingLink] = useState(event?.meetingLink ?? '')
    const isEditing = event != null

    function buildScheduledAt() {
        if (!scheduledDate || !scheduledTime) return null
        const dateTime = new Date(`${scheduledDate}T${scheduledTime}`)
        if (Number.isNaN(dateTime.getTime())) return null
        return dateTime.toISOString()
    }

    const mutation = useMutation({
        mutationFn: async () => {
            const payload = {
                type,
                purpose: purpose || null,
                title,
                scheduledAt: buildScheduledAt(),
                meetingLink: normalizeMeetingLink(meetingLink)
            }
            const res = await fetch(
                event ? `${base}/events/${event.id}` : `${base}/events`,
                {
                    method: event ? 'PATCH' : 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                }
            )
            if (!res.ok) {
                const err = await res.json()
                throw new Error(err.error || 'No se pudo guardar el evento')
            }
            return res.json()
        },
        onMutate: async () => {
            await queryClient.cancelQueries({
                queryKey: ['events', apiBase ?? customerId]
            })
            const previous = queryClient.getQueryData<CustomerEvent[]>([
                'events',
                apiBase ?? customerId
            ])
            const scheduledAt = buildScheduledAt()
            if (event) {
                queryClient.setQueryData<CustomerEvent[]>(
                    ['events', apiBase ?? customerId],
                    (old) =>
                        old?.map((e) =>
                            e.id === event.id
                                ? {
                                      ...e,
                                      type,
                                      purpose: purpose || null,
                                      title,
                                      scheduledAt,
                                      meetingLink:
                                          normalizeMeetingLink(meetingLink) ||
                                          null
                                  }
                                : e
                        ) ?? []
                )
            } else {
                const optimisticEvent: CustomerEvent = {
                    id: -Date.now(),
                    type,
                    purpose: purpose || null,
                    title,
                    scheduledAt,
                    status: 'pending',
                    meetingLink: normalizeMeetingLink(meetingLink) || null,
                    createdAt: new Date().toISOString(),
                    userId: null,
                    userName: null,
                    userEmail: null
                }
                queryClient.setQueryData<CustomerEvent[]>(
                    ['events', apiBase ?? customerId],
                    (old) => [optimisticEvent, ...(old ?? [])]
                )
            }
            return { previous }
        },
        onSuccess: () => {
            toast.success(isEditing ? 'Evento actualizado' : 'Evento creado')
            onDone()
        },
        onError: (error: Error, _variables, context) => {
            if (context?.previous) {
                queryClient.setQueryData(
                    ['events', apiBase ?? customerId],
                    context.previous
                )
            }
            toast.error(error.message)
        },
        onSettled: () => {
            queryClient.invalidateQueries({
                queryKey: ['events', apiBase ?? customerId]
            })
        }
    })

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault()
                mutation.mutate()
            }}
            className='grid gap-4'
        >
            <FieldGroup>
                <Field>
                    <FieldLabel>Tipo de evento</FieldLabel>
                    <Select
                        value={type}
                        onValueChange={(v) => setType(v as EventType)}
                        items={EVENT_TYPE_OPTIONS}
                    >
                        <SelectTrigger className='w-full'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectGroup>
                                <SelectItem value='videollamada'>
                                    Videollamada
                                </SelectItem>
                                <SelectItem value='charla'>Charla</SelectItem>
                                <SelectItem value='presencial'>
                                    Cita presencial
                                </SelectItem>
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                </Field>
                <Field>
                    <FieldLabel>Motivo del evento</FieldLabel>
                    <Select
                        value={purpose}
                        onValueChange={(value) =>
                            setPurpose(value as EventPurpose | '')
                        }
                        items={[
                            ...(event && !event.purpose
                                ? [{ value: '', label: 'Sin clasificación' }]
                                : []),
                            ...EVENT_PURPOSE_OPTIONS
                        ]}
                    >
                        <SelectTrigger
                            className='w-full'
                            aria-label='Motivo del evento'
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectGroup>
                                {event && !event.purpose && (
                                    <SelectItem value=''>
                                        Sin clasificación
                                    </SelectItem>
                                )}
                                {EVENT_PURPOSE_OPTIONS.map((option) => (
                                    <SelectItem
                                        key={option.value}
                                        value={option.value}
                                    >
                                        {option.label}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                </Field>
                <Field>
                    <FieldLabel>Título (opcional)</FieldLabel>
                    <Input
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder={
                            purpose === 'otro'
                                ? 'Describe el motivo del evento'
                                : 'Ej. Llamada inicial de asesoría'
                        }
                    />
                </Field>
                <Field>
                    <FieldLabel>Fecha y hora</FieldLabel>
                    <div className='grid grid-cols-2 gap-2'>
                        <DatePicker
                            value={scheduledDate}
                            onChange={setScheduledDate}
                            placeholder='Fecha'
                            aria-label='Fecha del evento'
                            className='w-full'
                        />
                        <TimePicker
                            value={scheduledTime}
                            onChange={setScheduledTime}
                            placeholder='Hora'
                            aria-label='Hora del evento'
                            interval={15}
                            className='w-full'
                        />
                    </div>
                </Field>
                {type === 'videollamada' && (
                    <Field>
                        <FieldLabel>Enlace de la videollamada</FieldLabel>
                        <Input
                            type='text'
                            inputMode='url'
                            autoCapitalize='none'
                            autoCorrect='off'
                            spellCheck={false}
                            value={meetingLink}
                            onChange={(e) => setMeetingLink(e.target.value)}
                            placeholder='meet.google.com/wck-pzwx-ejj'
                        />
                    </Field>
                )}
            </FieldGroup>
            <div className='flex justify-end gap-2 pt-2'>
                <Button type='button' variant='ghost' onClick={onDone}>
                    Cancelar
                </Button>
                <Button type='submit' disabled={mutation.isPending}>
                    {mutation.isPending ? (
                        <Loader2 size={16} className='animate-spin' />
                    ) : isEditing ? (
                        'Guardar cambios'
                    ) : (
                        'Crear evento'
                    )}
                </Button>
            </div>
        </form>
    )
}

export function CreateEventDialog({
    customerId,
    open,
    onOpenChange,
    apiBase
}: {
    customerId: number
    open: boolean
    onOpenChange: (open: boolean) => void
    apiBase?: string
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className='max-h-[90vh] overflow-y-auto sm:max-w-md'>
                <DialogHeader>
                    <DialogTitle className='flex items-center gap-2'>
                        <CalendarClock
                            size={16}
                            className='text-muted-foreground'
                        />
                        Nuevo evento
                    </DialogTitle>
                    <DialogDescription>
                        Programa una videollamada, charla o cita presencial.
                    </DialogDescription>
                </DialogHeader>
                <EventForm
                    key={String(open)}
                    customerId={customerId}
                    apiBase={apiBase}
                    onDone={() => onOpenChange(false)}
                />
            </DialogContent>
        </Dialog>
    )
}

export function EditEventDialog({
    customerId,
    event,
    open,
    onOpenChange,
    apiBase
}: {
    customerId: number
    event: CustomerEvent
    open: boolean
    onOpenChange: (open: boolean) => void
    apiBase?: string
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className='max-h-[90vh] overflow-y-auto sm:max-w-md'>
                <DialogHeader>
                    <DialogTitle className='flex items-center gap-2'>
                        <CalendarClock
                            size={16}
                            className='text-muted-foreground'
                        />
                        Editar evento
                    </DialogTitle>
                    <DialogDescription>
                        Actualiza los detalles del evento.
                    </DialogDescription>
                </DialogHeader>
                <EventForm
                    key={String(open)}
                    customerId={customerId}
                    event={event}
                    apiBase={apiBase}
                    onDone={() => onOpenChange(false)}
                />
            </DialogContent>
        </Dialog>
    )
}
