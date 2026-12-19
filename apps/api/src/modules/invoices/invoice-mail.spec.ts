import { BadGatewayException, BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { InvoiceRecipient, InvoiceType } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { gaxiosError } from '../../test/gaxios-error';
import { createMockUser, mockAccess, mockPrisma } from '../../test/setup';

import { buildInvoiceMime, InvoiceMailService } from './invoice-mail';

const pdf = Buffer.from('%PDF-1.4 la facture');
const decode = (raw: string) => Buffer.from(raw, 'base64url').toString('utf8');

describe('buildInvoiceMime', () => {
  const raw = buildInvoiceMime({
    from: 'valerie@gmail.com',
    to: 'helene@example.fr',
    subject: 'Facture n° 2026-0001 — Hélène',
    body: 'Bonjour Hélène,\n\nVeuillez trouver ci-joint la facture.',
    filename: 'facture-2026-0001.pdf',
    pdf,
  });
  const mime = decode(raw);

  it('addresses the patient from her Gmail', () => {
    expect(mime).toMatch(/^From: valerie@gmail\.com\r$/m);
    expect(mime).toMatch(/^To: helene@example\.fr\r$/m);
  });

  it('keeps an accented subject readable', () => {
    const encoded = mime.match(/^Subject: =\?UTF-8\?B\?(.+)\?=\r$/m)?.[1];
    expect(Buffer.from(encoded!, 'base64').toString('utf8')).toBe('Facture n° 2026-0001 — Hélène');
  });

  it('sends the message as UTF-8 text', () => {
    const text = mime.match(/Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([^\r]+)/)?.[1];
    expect(Buffer.from(text!, 'base64').toString('utf8')).toBe('Bonjour Hélène,\n\nVeuillez trouver ci-joint la facture.');
  });

  it('attaches the PDF under its name', () => {
    expect(mime).toContain('Content-Type: application/pdf; name="facture-2026-0001.pdf"');
    expect(mime).toContain('Content-Disposition: attachment; filename="facture-2026-0001.pdf"');
    const attached = mime.match(/filename="facture-2026-0001\.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/)?.[1];
    expect(Buffer.from(attached!.replace(/\r\n/g, ''), 'base64').equals(pdf)).toBe(true);
  });
});

describe('InvoiceMailService', () => {
  const user = createMockUser();
  const gmail = { request: vi.fn() };
  const mail = { authorizedClient: vi.fn(), markRevoked: vi.fn() };
  const invoice = {
    id: 'inv-1',
    practitionerId: user.id,
    patientId: 'patient-1',
    type: InvoiceType.INVOICE,
    recipient: InvoiceRecipient.PATIENT,
    number: '2026-0001',
    patient: { email: 'helene@example.fr' },
  };
  const message = { subject: 'Facture n° 2026-0001', body: 'Bonjour Hélène,' };
  let service: InvoiceMailService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new InvoiceMailService(mockPrisma as any, mockAccess as any, mail as any);
    mockAccess.assertOwner.mockImplementation(() => undefined);
    mockPrisma.invoice.findUnique.mockResolvedValue(invoice);
    mockPrisma.invoice.update.mockImplementation(({ data }: any) => ({ id: 'inv-1', patientId: 'patient-1', ...data }));
    mail.authorizedClient.mockResolvedValue({ client: gmail, googleEmail: 'valerie@gmail.com' });
    gmail.request.mockResolvedValue({ data: { id: 'msg-1' } });
  });

  it('sends it from her Gmail to the address of the file, then marks it sent', async () => {
    const sent = await service.send(user, 'inv-1', message, pdf);
    const call = gmail.request.mock.calls[0][0];
    expect(call).toMatchObject({ url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', method: 'POST' });
    expect(decode(call.data.raw)).toMatch(/^To: helene@example\.fr\r$/m);
    expect(mockPrisma.invoice.update).toHaveBeenCalledWith({ where: { id: 'inv-1' }, data: { sentAt: expect.any(Date) } });
    expect(sent.sentAt).toBeInstanceOf(Date);
  });

  it('needs the e-mail of the patient, on a patient still there', async () => {
    mockPrisma.invoice.findUnique.mockResolvedValueOnce({ ...invoice, patient: { email: null } });
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toThrow("Ajoutez l'e-mail du patient");
    mockPrisma.invoice.findUnique.mockResolvedValueOnce({ ...invoice, patientId: null, patient: null });
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toBeInstanceOf(BadRequestException);
    expect(gmail.request).not.toHaveBeenCalled();
  });

  it('refuses an address that is not one e-mail (imported files)', async () => {
    for (const email of ['a@x.fr\nBcc: b@y.fr', 'a@x.fr; b@y.fr', 'a@x.fr (fille)']) {
      mockPrisma.invoice.findUnique.mockResolvedValueOnce({ ...invoice, patient: { email } });
      await expect(service.send(user, 'inv-1', message, pdf)).rejects.toThrow("Corrigez l'e-mail du patient");
    }
    expect(gmail.request).not.toHaveBeenCalled();
  });

  it('says Gmail refused the sending, not a server error', async () => {
    gmail.request.mockRejectedValueOnce(Object.assign(new Error('Gmail API has not been used'), { response: { status: 403 } }));
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toBeInstanceOf(BadGatewayException);
    expect(mockPrisma.invoice.update).not.toHaveBeenCalled();
  });

  it('does not send a payer invoice', async () => {
    mockPrisma.invoice.findUnique.mockResolvedValueOnce({ ...invoice, recipient: InvoiceRecipient.PAYER });
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses an unknown invoice, or another practitioner’s', async () => {
    mockPrisma.invoice.findUnique.mockResolvedValueOnce(null);
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toBeInstanceOf(NotFoundException);
    mockAccess.assertOwner.mockImplementationOnce(() => {
      throw new ForbiddenException();
    });
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toBeInstanceOf(ForbiddenException);
    expect(gmail.request).not.toHaveBeenCalled();
  });

  it('asks to connect Gmail first', async () => {
    mail.authorizedClient.mockResolvedValueOnce(null);
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toThrow('Connectez Gmail dans les réglages');
  });

  it('asks to connect again when Google withdrew the access', async () => {
    const again = 'Gmail a été déconnecté chez Google : reconnectez-le dans les réglages';
    mail.authorizedClient.mockResolvedValueOnce('revoked');
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toThrow(again);

    gmail.request.mockRejectedValueOnce(Object.assign(new Error('invalid_grant'), { response: { data: { error: 'invalid_grant' } } }));
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toThrow(again);
    expect(mail.markRevoked).toHaveBeenCalledWith(user.id);
    expect(mockPrisma.invoice.update).not.toHaveBeenCalled();
  });

  it('reads a withdrawn access from a real gaxios error, a 401 included', async () => {
    const again = 'Gmail a été déconnecté chez Google : reconnectez-le dans les réglages';
    gmail.request.mockRejectedValueOnce(await gaxiosError(400, { error: 'invalid_grant' }));
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toThrow(again);
    gmail.request.mockRejectedValueOnce(await gaxiosError(401));
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toThrow(again);
    gmail.request.mockRejectedValueOnce(await gaxiosError(403));
    await expect(service.send(user, 'inv-1', message, pdf)).rejects.toThrow("Gmail n'a pas accepté l'envoi");
  });

  it('refuses what is not a PDF, a subject on several lines and over-long texts', async () => {
    await expect(service.send(user, 'inv-1', message, Buffer.from('<html>'))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.send(user, 'inv-1', { ...message, subject: 'a\r\nBcc: x@y.z' }, pdf)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.send(user, 'inv-1', { ...message, subject: 'a'.repeat(201) }, pdf)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.send(user, 'inv-1', { ...message, body: 'a'.repeat(5001) }, pdf)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(gmail.request).not.toHaveBeenCalled();
  });
});
