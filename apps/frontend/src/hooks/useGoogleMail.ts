import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GoogleMailStatusDto } from '@vp/types';

import api from '../lib/api';

/** Her Gmail, to send her invoices from her own address. */
export const GOOGLE_MAIL = ['me', 'google-mail'] as const;

/** Sending mail as her, nothing else: not reading her mailbox. */
export const MAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

export function useGoogleMail(enabled = true) {
  return useQuery<GoogleMailStatusDto>({
    queryKey: GOOGLE_MAIL,
    queryFn: async () => (await api.get<GoogleMailStatusDto>('/me/google-mail')).data,
    enabled,
  });
}

/** Each change answers with the new state, shown at once. */
function useMailMutation<T>(request: (arg: T) => Promise<GoogleMailStatusDto>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (status) => queryClient.setQueryData(GOOGLE_MAIL, status),
  });
}

/** The one-time code of Google's consent popup, exchanged by the API for a lasting access. */
export function useConnectGoogleMail() {
  return useMailMutation(
    async (code: string) => (await api.post<GoogleMailStatusDto>('/me/google-mail/connect', { code })).data,
  );
}

export function useDisconnectGoogleMail() {
  return useMailMutation(async () => (await api.delete<GoogleMailStatusDto>('/me/google-mail')).data);
}
