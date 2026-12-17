import { handleLeadPost } from '@/lib/lead-handler';

export const runtime = 'nodejs';

/** Homepage, /contact, and /links all post here. */
export async function POST(req: Request) {
  return handleLeadPost(req);
}
