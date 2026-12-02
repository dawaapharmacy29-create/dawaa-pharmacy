import { zipSync } from 'fflate';
import {
  buildEmployeePayrollStatementPdf,
  createStatementRenderer,
  fetchEmployeePayrollStatementData,
} from './employeePayrollStatementPdf';

type Employee = { staff_id: string; name: string };
type Prefetch = ReturnType<typeof fetchEmployeePayrollStatementData>;

/**
 * Every employee's statement PDF in one ZIP. One drawing frame serves the whole archive, the next employees'
 * statements are read from the server while the current one is drawn, and a slow answer is tried again
 * (fetchEmployeePayrollStatementData). Employees that still fail are left out and named; the others download.
 */
export async function downloadPayrollStatementArchive(
  staff: ReadonlyArray<Employee>,
  cycle: string,
  onProgress: (completed: number) => void
) {
  const files: Record<string, Uint8Array> = Object.create(null);
  const failures: string[] = [];
  const read = (employee: Employee): Prefetch => {
    const request = fetchEmployeePayrollStatementData(employee.staff_id, cycle);
    request.catch(() => undefined);
    return request;
  };
  const renderer = await createStatementRenderer();
  try {
    // Two reads ahead: drawing a statement (~1 s) is faster than the server answers (1.5–3.5 s), and the payroll
    // request coordinator runs at most two heavy reads at a time anyway.
    const reads = new Map<number, Prefetch>();
    const ensure = (i: number) => {
      if (i < staff.length && !reads.has(i)) reads.set(i, read(staff[i]));
    };
    for (let index = 0; index < staff.length; index += 1) {
      const employee = staff[index];
      ensure(index);
      ensure(index + 1);
      ensure(index + 2);
      const current = reads.get(index) as Prefetch;
      reads.delete(index);
      try {
        const { pdf, fileName } = await buildEmployeePayrollStatementPdf(employee.staff_id, cycle, {
          prefetched: await current,
          renderer,
        });
        // Two employees with the same name keep both files.
        let name = fileName;
        for (let n = 2; files[name]; n += 1) name = fileName.replace(/\.pdf$/,' (' + n + ').pdf');
        files[name] = new Uint8Array(pdf.output('arraybuffer'));
      } catch {
        failures.push(employee.name);
      }
      onProgress(index + 1);
    }
  } finally {
    renderer.dispose();
  }
  if (!Object.keys(files).length) return failures;

  // The PDFs already compress their images. ZIP stores them without recompression.
  const archive = zipSync(files, { level: 0 });
  const url = URL.createObjectURL(new Blob([archive], { type: 'application/zip' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `كشوف مرتبات ${cycle}.zip`;
  try {
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  return failures;
}
