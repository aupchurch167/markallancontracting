import { handleLeadPost } from '@/lib/lead-handler';

export const runtime = 'nodejs';

/**
 * Same intake as POST /api/leads, with form_source defaulting to contact.
 * A cached page that still posts only the lead-source gate gets the old
 * validation response so its mailto fallback can finish.
 */
export async function POST(req: Request) {
  return handleLeadPost(req, { defaultFormSource: 'contact', legacyGate: true });
}
