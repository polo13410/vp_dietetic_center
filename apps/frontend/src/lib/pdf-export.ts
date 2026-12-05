import { pdf } from '@react-pdf/renderer';
import type { PatientExportDto } from '@vp/types';
import { createElement } from 'react';

import { PatientPdfDocument } from '../components/patients/PatientPdfDocument';

import api from './api';
import { saveFile } from './download';

/** The whole file of a patient as a PDF (her right of access), from GET /patients/:id/export. */
export async function exportPatientPdf(patientId: string) {
  const { data } = await api.get<PatientExportDto>(`/patients/${patientId}/export`);
  const doc = createElement(PatientPdfDocument, { data });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blob = await pdf(doc as any).toBlob();
  saveFile(blob, `dossier-${data.lastName}-${data.firstName}.pdf`);
}
