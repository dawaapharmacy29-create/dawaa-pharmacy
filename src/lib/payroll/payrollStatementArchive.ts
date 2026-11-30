import { zipSync } from 'fflate';
import { buildEmployeePayrollStatementPdf } from './employeePayrollStatementPdf';

export async function downloadPayrollStatementArchive(
  staff: ReadonlyArray<{ staff_id: string; name: string }>,
  cycle: string,
  onProgress: (completed: number) => void,
) {
  const files: Record<string, Uint8Array> = Object.create(null);
  const failures: string[] = [];
  let completed = 0;
  for (const employee of staff) {
    try {
      const { pdf, fileName } = await buildEmployeePayrollStatementPdf(employee.staff_id, cycle);
      files[fileName] = new Uint8Array(pdf.output('arraybuffer'));
      completed += 1;
    } catch {
      failures.push(employee.name);
    }
    onProgress(completed + failures.length);
  }
  if (failures.length) return failures;

  // The PDFs already compress their images. ZIP stores them without recompression.
  const archive = zipSync(files, { level: 0 });
  const url = URL.createObjectURL(new Blob([archive], { type: 'application/zip' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `كشوف-رواتب-${cycle}.zip`;
  try {
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  return failures;
}
