import { marketPulse } from '@/lib/market-pulse';
import { respond } from '@/lib/http';

export const dynamic = 'force-dynamic';

export function GET() {
  return respond('market', marketPulse);
}
