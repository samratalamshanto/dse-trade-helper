import { respond } from '@/lib/http';
import { monthCategoryChanges } from '@/lib/scorecard-store';

export const dynamic = 'force-dynamic';

export function GET() {
  return respond('category changes', async () => ({ changes: monthCategoryChanges() }));
}
