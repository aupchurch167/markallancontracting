import { handleLeadPost } from '@/lib/lead-handler';

export const runtime = 'nodejs';

/** Same intake as POST /api/leads. Older /links clients omit form_source. */
export async function POST(req: Request) {
  return handleLeadPost(req, { defaultFormSource: 'links' });
}
