import { useRouter } from 'expo-router';
import { useEffect } from 'react';

/** A link the app doesn't know (mistyped, stale, hand-edited) leaves the reader where
 * they were, or opens the app as usual. Without this, Router shows its own English
 * "Unmatched Route" page with a sitemap. */
export default function NotFound() {
  const router = useRouter();
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);
  return null;
}
