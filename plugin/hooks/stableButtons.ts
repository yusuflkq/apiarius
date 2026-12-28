/**
 * Buttons that keep their press handle from one drawing to the next.
 *
 * Every `<Button>` built gets a new press handle, and the engine lets the old
 * ones go once the new drawing is in. While agents work the pane is drawn
 * anew many times a minute, so a click could name a handle already let go:
 * nothing ran, and the person clicked again. (./renderMemo hands back the
 * whole tree when nothing on screen changed; this is for when something did.)
 *
 * A Button drawn with the same key and the same look as in the site's last
 * drawing is that drawing's element again, handle and all; its press runs the
 * newest drawing's `onPress`. One left out of a drawing is forgotten, since
 * its handle goes with that drawing.
 */
type Press = (...args: never[]) => unknown
type Kept = { look: string; element: unknown; latest: { press: Press } }

export type StableButtons = {
  /** `Button` as `site`'s next drawing builds with it: call once for each drawing. */
  of: <B>(site: string, Button: B) => B
}

/** A Button's props but its `onPress`, as one string; null when they hold another function, which no string tells apart. */
function lookOf(props: Record<string, unknown>): string | null {
  let isPlain = true
  try {
    const look = JSON.stringify(props, (_key, value: unknown) => {
      if (typeof value === 'function') isPlain = false
      return value
    })
    return isPlain ? look : null
  } catch {
    return null
  }
}

export function newStableButtons(): StableButtons {
  const sites = new Map<string, Map<string, Kept>>()
  return {
    of<B>(site: string, Button: B): B {
      const last = sites.get(site) ?? new Map<string, Kept>()
      const next = new Map<string, Kept>()
      sites.set(site, next)
      const build = Button as unknown as (props: Record<string, unknown>) => unknown
      const stable = (props: Record<string, unknown>) => {
        const { onPress, ...rest } = props
        const look = typeof rest.key === 'string' && typeof onPress === 'function' ? lookOf(rest) : null
        // a key drawn twice: the second is built as it comes
        if (look === null || next.has(rest.key as string)) return build(props)
        const key = rest.key as string
        const press = onPress as Press
        const kept = last.get(key)
        if (kept?.look === look) {
          kept.latest.press = press
          next.set(key, kept)
          return kept.element
        }
        const latest = { press }
        const element = build({ ...rest, onPress: (...args: never[]) => latest.press(...args) })
        next.set(key, { look, element, latest })
        return element
      }
      return stable as unknown as B
    },
  }
}
