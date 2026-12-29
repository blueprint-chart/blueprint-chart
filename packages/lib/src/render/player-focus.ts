const PLAYER_SELECTOR = '[data-scene-player]'

export function findFocusedControl(container: HTMLElement): HTMLElement | null {
  const { activeElement } = container.getRootNode() as Document | ShadowRoot
  const player = activeElement?.closest(PLAYER_SELECTOR)
  if (!player || !container.contains(player)) {
    return null
  }
  return activeElement as HTMLElement
}

/** Focuses a control of the player, or the first enabled one when a step has disabled it. */
export function restoreFocus(control: HTMLElement): void {
  const player = control.closest(PLAYER_SELECTOR)
  const fallback = player?.querySelector<HTMLElement>('button:not(:disabled)')
  const target = control.matches(':disabled') ? fallback : control
  target?.focus({ preventScroll: true })
}

/**
 * Call it before a redraw to keep the focus on the scene player, which its owner
 * puts back in the new footer after the redraw and before the next frame.
 */
export function keepPlayerFocus(container: HTMLElement): void {
  const control = findFocusedControl(container)
  if (!control) {
    return
  }
  const observer = new MutationObserver(() => {
    if (container.contains(control)) {
      restoreFocus(control)
    }
  })
  observer.observe(container, { childList: true, subtree: true })
  requestAnimationFrame(() => observer.disconnect())
}
