import { useRouter } from 'expo-router';

/** Direct links can open a sheet without a previous route. */
export function useCloseRoute() {
  const router = useRouter();
  return () => router.canGoBack() ? router.back() : router.replace('/bonetider');
}
