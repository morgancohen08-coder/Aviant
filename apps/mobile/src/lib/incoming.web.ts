/** Web: files arrive through the upload button instead; nothing is shared in. */
export function useSharedFileUri(): { uri: string | null; resolving: boolean } {
  return { uri: null, resolving: false };
}

export async function readFileBytes(uri: string): Promise<Uint8Array> {
  return new Uint8Array(await (await fetch(uri)).arrayBuffer());
}
