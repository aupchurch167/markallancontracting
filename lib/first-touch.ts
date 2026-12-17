import {
  ATTR_COOKIE_NAME,
  ATTR_STORAGE_KEY,
  FIRST_TOUCH_STORAGE_KEY,
  emptyAttribution,
  readCookieValue,
  resolveStoredAttribution,
  touchRecord,
  type Attribution,
  type TouchRecord,
} from './lead-attribution';

/**
 * 90-day first-party attribution. The cookie is the source of truth
 * (`mac_attr`; Max-Age=7776000; Path=/; SameSite=Lax; Secure on HTTPS) and
 * localStorage mirrors it until that same 90-day window has passed. An older
 * mirror is removed and is not written back into a cookie. First-touch
 * landing page, referrer, and first_touch_at are kept. A later visit with a
 * fresh click ID or UTM updates those active values and last_touch_at.
 */
export function captureFirstTouch(): TouchRecord {
  if (typeof window === 'undefined') return touchRecord(emptyAttribution());

  let localRaw: string | null = null;
  let legacyRaw: string | null = null;
  try {
    localRaw = localStorage.getItem(ATTR_STORAGE_KEY);
  } catch {
    /* private mode */
  }
  try {
    legacyRaw = sessionStorage.getItem(FIRST_TOUCH_STORAGE_KEY);
  } catch {
    /* private mode */
  }

  const resolved = resolveStoredAttribution({
    cookieRaw: readCookieValue(document.cookie, ATTR_COOKIE_NAME),
    localRaw,
    legacySessionRaw: legacyRaw,
    search: window.location.search,
    pageUrl: window.location.href,
    referrer: document.referrer,
    nowIso: new Date().toISOString(),
    secure: window.location.protocol === 'https:',
  });

  try {
    document.cookie = resolved.cookie;
  } catch {
    /* the localStorage mirror still holds the touch */
  }
  if (resolved.discardedLocal) {
    try {
      localStorage.removeItem(ATTR_STORAGE_KEY);
    } catch {
      /* private mode */
    }
  }
  try {
    localStorage.setItem(ATTR_STORAGE_KEY, resolved.storageJson);
  } catch {
    /* cookie may still have been set */
  }
  try {
    sessionStorage.removeItem(FIRST_TOUCH_STORAGE_KEY);
  } catch {
    /* legacy key is only a migration source */
  }
  return touchRecord(resolved.attribution);
}

/** Touch stored for this browser, plus the page the form is actually sent from. */
export function attributionForSubmit(): Attribution {
  const touch = captureFirstTouch();
  return {
    ...emptyAttribution(),
    ...touch,
    submitted_from: typeof window === 'undefined' ? '' : window.location.href,
  };
}
