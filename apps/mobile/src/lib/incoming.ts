/** Native: the file another app shared with us, and a way to read its bytes. */
import { File } from 'expo-file-system';
import { useIncomingShare } from 'expo-sharing';

export function useSharedFileUri(): { uri: string | null; resolving: boolean } {
  const { resolvedSharedPayloads, isResolving } = useIncomingShare();
  const first = resolvedSharedPayloads?.find((p) => p.contentUri) ?? null;
  return { uri: first?.contentUri ?? null, resolving: isResolving };
}

export async function readFileBytes(uri: string): Promise<Uint8Array> {
  return new File(uri).bytes();
}
