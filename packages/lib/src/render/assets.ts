const pendingAssets = new WeakMap<HTMLElement, Set<Promise<unknown>>>()

/** Registers a promise the container's next render depends on. */
export function needAsset(container: HTMLElement, promise: Promise<unknown>): void {
  const pending = pendingAssets.get(container) ?? new Set()
  pending.add(promise)
  pendingAssets.set(container, pending)
  // The renderer reads failures from the asset store, not from this promise.
  promise.catch(() => {})
}

/** Resolves when every needed promise for the container has settled (never rejects). True if anything was pending. */
export async function settleAssets(container: HTMLElement): Promise<boolean> {
  const pending = pendingAssets.get(container)
  const batch = [...pending ?? []]
  await Promise.allSettled(batch)
  // Removed only once settled, so that concurrent callers all wait for the batch.
  batch.forEach(promise => pending?.delete(promise))
  return batch.length > 0
}
