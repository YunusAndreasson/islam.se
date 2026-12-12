import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { useIntro } from '@/lib/intro-context';

// Hydration distinguishes a fresh opening on the map from a returning reader.
export default function Index() {
  const router = useRouter();
  const { preview } = useLocalSearchParams<{ preview?: string }>();
  const { status } = useIntro();
  useFocusEffect(() => {
    if (status === 'unknown') return;
    router.dismissTo(typeof preview === 'string'
      ? { pathname: '/bonetider', params: { preview } }
      : '/bonetider');
  });
  return null;
}
