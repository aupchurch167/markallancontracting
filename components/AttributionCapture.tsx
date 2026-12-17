'use client';

import { useEffect } from 'react';
import { captureFirstTouch } from '@/lib/first-touch';

/**
 * Records campaign parameters into the 90-day first-party cookie on each full
 * page load. Later client navigations keep that snapshot until a new click ID
 * or UTM arrives. Renders nothing.
 */
export function AttributionCapture() {
  useEffect(() => {
    captureFirstTouch();
  }, []);
  return null;
}
