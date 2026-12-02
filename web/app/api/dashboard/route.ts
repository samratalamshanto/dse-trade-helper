import { dashboard } from '@/lib/service';
import { respond } from '@/lib/http';
import { recentCategoryChanges } from '@/lib/scorecard-store';

export const dynamic = 'force-dynamic';

export function GET() {
  return respond('dashboard', async () => ({ ...await dashboard(), categoryChanges: recentCategoryChanges() }));
}
