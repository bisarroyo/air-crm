export const DEFAULT_EVENT_TYPE = 'videollamada' as const
export const DEFAULT_EVENT_PURPOSE = 'asesoria' as const
export const DEFAULT_EVENT_TIME = '12:00'

export const EVENT_PURPOSE_OPTIONS = [
    { value: 'asesoria', label: 'Asesoría' },
    { value: 'seguimiento', label: 'Seguimiento' },
    { value: 'segunda_llamada', label: 'Segunda llamada' },
    { value: 'revision_documentos', label: 'Revisión de documentos' },
    { value: 'otro', label: 'Otro' }
] as const

export type EventPurpose = (typeof EVENT_PURPOSE_OPTIONS)[number]['value']

export function isEventPurpose(value: unknown): value is EventPurpose {
    return EVENT_PURPOSE_OPTIONS.some((option) => option.value === value)
}

export function eventPurposeLabel(
    purpose: string | null | undefined
): string | null {
    return (
        EVENT_PURPOSE_OPTIONS.find((option) => option.value === purpose)
            ?.label ?? null
    )
}

/** Only a new event gets today's date and noon; unscheduled historical events stay empty. */
export function eventSchedulingDefaults(
    scheduledAt?: string | null,
    now = new Date()
) {
    const date =
        scheduledAt === undefined
            ? now
            : scheduledAt
              ? new Date(scheduledAt)
              : null
    if (!date || Number.isNaN(date.getTime())) return { date: '', time: '' }
    const pad = (value: number) => String(value).padStart(2, '0')
    return {
        date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
        time:
            scheduledAt === undefined
                ? DEFAULT_EVENT_TIME
                : `${pad(date.getHours())}:${pad(date.getMinutes())}`
    }
}
