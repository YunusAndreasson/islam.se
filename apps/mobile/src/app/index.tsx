import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { useIntro } from '@/lib/intro-context';

// Hydration distinguishes a fresh opening on the map from a returning reader.
export default function Index() {
  const router = useRouter();
  const { shortcut } = useLocalSearchParams<{ shortcut?: string }>();
  const { status } = useIntro();
  useFocusEffect(() => {
    if (status === 'unknown') return;
    router.dismissTo(typeof shortcut === 'string'
      ? { pathname: '/bonetider', params: { shortcut } }
      : '/bonetider');
  });
  return null;
}
