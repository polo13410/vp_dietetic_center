import { randomBytes } from 'crypto';

import { BadGatewayException, BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InvoiceRecipient, InvoiceType } from '@prisma/client';
import { isEmail } from 'class-validator';

import { AccessUser, PatientAccessService } from '../../common/access/patient-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MailConnectionService } from '../google-calendar/mail-connection.service';

const GMAIL_SEND = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
export const MAX_SUBJECT = 200;
export const MAX_BODY = 5000;
const RECONNECT = 'Gmail a été déconnecté chez Google : reconnectez-le dans les réglages';

/** Base64 cut in lines of 76 characters, as mail wants it */
const base64Lines = (data: Buffer) => data.toString('base64').replace(/.{76}/g, '$&\r\n');
/** A header value outside ASCII (RFC 2047) */
const encodedWord = (text: string) => `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;

/** The whole message, base64url, as Gmail's `messages.send` takes it: her text, then the PDF. */
export function buildInvoiceMime({
  from,
  to,
  subject,
  body,
  filename,
  pdf,
}: {
  from: string;
  to: string;
  subject: string;
  body: string;
  filename: string;
  pdf: Buffer;
}): string {
  const boundary = `facture-${randomBytes(12).toString('hex')}`;
  const mime = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodedWord(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(Buffer.from(body, 'utf8')),
    `--${boundary}`,
    `Content-Type: application/pdf; name="${filename}"`,
    `Content-Disposition: attachment; filename="${filename}"`,
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(pdf),
    `--${boundary}--`,
    '',
  ].join('\r\n');
  return Buffer.from(mime, 'utf8').toString('base64url');
}

/** The refresh token no longer works: she withdrew the access, or changed her password. */
function isRevoked(error: unknown): boolean {
  const e = error as { message?: string; status?: number; response?: { status?: number; data?: { error?: string } } };
  return (
    e?.response?.data?.error === 'invalid_grant' ||
    !!e?.message?.includes('invalid_grant') ||
    (e?.response?.status ?? e?.status) === 401
  );
}

/**
 * Sends a patient invoice from her Gmail, the PDF (made in her browser) attached. The address is
 * the one of the patient's file, never one sent by the browser.
 */
@Injectable()
export class InvoiceMailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly mail: MailConnectionService,
  ) {}

  async send(user: AccessUser, id: string, { subject, body }: { subject: string; body: string }, pdf: Buffer) {
    if (!pdf?.subarray(0, 4).equals(Buffer.from('%PDF'))) throw new BadRequestException("La pièce jointe n'est pas un PDF.");
    if (!subject.trim() || /[\r\n]/.test(subject) || subject.length > MAX_SUBJECT) {
      throw new BadRequestException(`L'objet tient sur une ligne, ${MAX_SUBJECT} caractères au plus.`);
    }
    if (body.length > MAX_BODY) throw new BadRequestException(`Le message fait ${MAX_BODY} caractères au plus.`);

    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      select: {
        id: true,
        practitionerId: true,
        patientId: true,
        type: true,
        recipient: true,
        number: true,
        patient: { select: { email: true } },
      },
    });
    if (!invoice) throw new NotFoundException('Facture introuvable');
    this.access.assertOwner(user, invoice.practitionerId);
    if (invoice.recipient !== InvoiceRecipient.PATIENT) {
      throw new BadRequestException("Les factures d'organisme ne s'envoient pas depuis l'application.");
    }
    const to = invoice.patient?.email?.trim();
    if (!to) throw new BadRequestException("Ajoutez l'e-mail du patient dans son dossier.");
    // Imported files keep any text here: one address only, never a line break in the headers
    if (!isEmail(to)) throw new BadRequestException("Corrigez l'e-mail du patient dans son dossier : une seule adresse.");

    const gmail = await this.mail.authorizedClient(user.id);
    if (gmail === 'revoked') throw new BadRequestException(RECONNECT);
    if (!gmail) throw new BadRequestException("Connectez Gmail dans les réglages pour envoyer vos factures.");

    const kind = invoice.type === InvoiceType.CREDIT_NOTE ? 'avoir' : 'facture';
    const raw = buildInvoiceMime({
      from: gmail.googleEmail,
      to,
      subject,
      body,
      filename: `${kind}-${invoice.number}.pdf`,
      pdf,
    });
    try {
      await gmail.client.request({ url: GMAIL_SEND, method: 'POST', data: { raw } });
    } catch (error) {
      // Gmail API off, quota, Google unreachable: said as such, not as a server error
      if (!isRevoked(error)) throw new BadGatewayException("Gmail n'a pas accepté l'envoi. Réessayez plus tard.");
      await this.mail.markRevoked(user.id);
      throw new BadRequestException(RECONNECT);
    }
    return this.prisma.invoice.update({ where: { id }, data: { sentAt: new Date() } });
  }
}
