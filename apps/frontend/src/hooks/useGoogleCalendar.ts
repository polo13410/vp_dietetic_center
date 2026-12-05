import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CalendarResendResult, GoogleCalendarStatusDto, GoogleCalendarSyncResult } from '@vp/types';

import api from '../lib/api';

/** Her Google Calendar (lot 17): where her appointments are added. */
export const GOOGLE_CALENDAR = ['me', 'google-calendar'] as const;

/** Events of the calendars she owns, her main one included: not the calendars shared with her, nor the rest of her Google account. A connection made before with the wider `calendar.events` keeps working. */
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned';

/**
 * The event colours of Google Calendar, as her calendar names them (`colorId` of an event). The
 * hex values are Google's, so the swatches look like what she sees in her calendar.
 */
export const GOOGLE_EVENT_COLORS = [
  { id: '1', name: 'Lavande', hex: '#7986cb' },
  { id: '2', name: 'Sauge', hex: '#33b679' },
  { id: '3', name: 'Raisin', hex: '#8e24aa' },
  { id: '4', name: 'Flamant rose', hex: '#e67c73' },
  { id: '5', name: 'Banane', hex: '#f6bf26' },
  { id: '6', name: 'Mandarine', hex: '#f4511e' },
  { id: '7', name: 'Paon', hex: '#039be5' },
  { id: '8', name: 'Graphite', hex: '#616161' },
  { id: '9', name: 'Myrtille', hex: '#3f51b5' },
  { id: '10', name: 'Basilic', hex: '#0b8043' },
  { id: '11', name: 'Tomate', hex: '#d50000' },
] as const;

export function useGoogleCalendar(enabled = true) {
  return useQuery<GoogleCalendarStatusDto>({
    queryKey: GOOGLE_CALENDAR,
    queryFn: async () => (await api.get<GoogleCalendarStatusDto>('/me/google-calendar')).data,
    enabled,
  });
}

/** Each change answers with the new state, shown at once. */
function useCalendarMutation<T>(request: (arg: T) => Promise<GoogleCalendarStatusDto>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (status) => queryClient.setQueryData(GOOGLE_CALENDAR, status),
  });
}

/** The one-time code of Google's consent popup, exchanged by the API for a lasting access. */
export function useConnectGoogleCalendar() {
  return useCalendarMutation(
    async (code: string) => (await api.post<GoogleCalendarStatusDto>('/me/google-calendar/connect', { code })).data,
  );
}

export function useUpdateGoogleCalendar() {
  return useCalendarMutation(
    async (changes: { inviteByDefault?: boolean; colorId?: string | null }) =>
      (await api.patch<GoogleCalendarStatusDto>('/me/google-calendar', changes)).data,
  );
}

export function useDisconnectGoogleCalendar() {
  return useCalendarMutation(async () => (await api.delete<GoogleCalendarStatusDto>('/me/google-calendar')).data);
}

/** Their sync status changed: the lists, the open appointment and the pending count */
function invalidateSync(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ['appointments'] });
  queryClient.invalidateQueries({ queryKey: ['appointment'] });
  queryClient.invalidateQueries({ queryKey: GOOGLE_CALENDAR });
}

/**
 * What is not in her calendar yet goes there now: her pending appointments, and her upcoming ones
 * booked before she connected, without e-mail for those. No job does it in the background: she
 * asks for it.
 */
export function useResyncGoogleCalendar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post<GoogleCalendarSyncResult>('/me/google-calendar/sync')).data,
    onSuccess: () => invalidateSync(queryClient),
  });
}

/** One appointment Google did not take, sent again. */
export function useResendToGoogleCalendar(appointmentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await api.post<CalendarResendResult>(`/appointments/${appointmentId}/calendar-sync`)).data,
    onSuccess: () => invalidateSync(queryClient),
  });
}
