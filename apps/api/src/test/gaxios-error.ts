import { gaxios } from 'google-auth-library';

/**
 * The error a failed Google call really throws: gaxios itself makes it from a fake answer, so a
 * test using it fails if the shape our helpers read (`response.status`, `response.data.error`) changes.
 */
export function gaxiosError(status: number, body: object = {}): Promise<Error> {
  return new gaxios.Gaxios()
    .request({
      url: 'https://www.googleapis.com/test',
      retry: false,
      fetchImplementation: async () =>
        new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
    })
    .then(
      () => {
        throw new Error(`gaxios accepted a ${status}`);
      },
      (error: Error) => {
        if (!(error instanceof gaxios.GaxiosError)) throw error;
        return error;
      },
    );
}
