import { Link } from 'react-router-dom';
import HeldInvoicesTab from '@/components/customerService/HeldInvoicesTab';
import { cairoDay } from '@/lib/customerServiceTasks/morningFiles';

// «الفواتير المعلقة» صفحة لوحدها في قايمة صاحب الصيدلية (2026-12-11)؛ نفس تبويب مهام خدمة العملاء.
export default function HeldInvoices() {
  return (
    <div dir="rtl" className="space-y-3 pb-4">
      <p className="dawaa-caption text-xs font-bold">
        بتتملي لوحدها من ملف المبيعات.{' '}
        <Link to="/customer-service-tasks?tab=files" className="underline">
          ارفع الملف من «مراجعة الصبح»
        </Link>{' '}
        (آخر ١٠ أيام، كل فرع لوحده).
      </p>
      <HeldInvoicesTab today={cairoDay(new Date().toISOString())!} />
    </div>
  );
}
