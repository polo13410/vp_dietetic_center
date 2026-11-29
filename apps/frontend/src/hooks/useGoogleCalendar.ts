import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GoogleCalendarBackfillResult, GoogleCalendarOption, GoogleCalendarStatusDto } from '@vp/types';

import api from '../lib/api';

/** Her Google Calendar (lot 17): where her appointments are added. */
export const GOOGLE_CALENDAR = ['me', 'google-calendar'] as const;

/** Create, change and delete events: no access to the rest of her Google account. */
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
/** The names of her calendars, to pick the one her appointments go to. */
export const CALENDAR_LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';

export function useGoogleCalendar(enabled = true) {
  return useQuery<GoogleCalendarStatusDto>({
    queryKey: GOOGLE_CALENDAR,
    queryFn: async () => (await api.get<GoogleCalendarStatusDto>('/me/google-calendar')).data,
    enabled,
  });
}

/** Her calendars where appointments can go, her main one first. */
export function useGoogleCalendars(enabled: boolean) {
  return useQuery<GoogleCalendarOption[]>({
    queryKey: [...GOOGLE_CALENDAR, 'calendars'],
    queryFn: async () => (await api.get<GoogleCalendarOption[]>('/me/google-calendar/calendars')).data,
    enabled,
    staleTime: 5 * 60 * 1000,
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
    async (changes: { inviteByDefault?: boolean; calendarId?: string }) =>
      (await api.patch<GoogleCalendarStatusDto>('/me/google-calendar', changes)).data,
  );
}

export function useDisconnectGoogleCalendar() {
  return useCalendarMutation(async () => (await api.delete<GoogleCalendarStatusDto>('/me/google-calendar')).data);
}

/** Her upcoming appointments into the calendar, without any e-mail to the patients. */
export function useBackfillGoogleCalendar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await api.post<GoogleCalendarBackfillResult>('/me/google-calendar/backfill')).data,
    // Their sync status changed
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['appointments'] }),
  });
}
