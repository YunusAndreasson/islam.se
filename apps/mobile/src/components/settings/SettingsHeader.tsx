import { Stack } from 'expo-router';

import { ModalHeader } from '@/components/ui/ModalHeader';

export function SettingsHeader({ title, root = false }: { title: string; root?: boolean }) {
  return root ? <ModalHeader title={title} /> : <Stack.Screen options={{ title }} />;
}
