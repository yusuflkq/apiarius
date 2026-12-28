/**
 * The Org tab's chart in cells: where each agent's card sits and the
 * straight lines that join them. It is the web deck's tree
 * (web/org.mjs `layoutOrg`), fitted to a pane 68 to 84 columns wide:
 *
 * - the Orchestrator at the top, its agents below, nested agents under their parent;
 * - a parent's children wrap into rows when one row is wider than the pane,
 *   the leaves first, and the trunk runs down a gap, never through a card;
 * - a chart still too wide starts at the Orchestrator, and the person pans.
 *
 * Pure: no `$`, nothing of the engine's. The surface module (./org.client.tsx)
 * draws it on the drawing thread; the deck's views make its props, and size
 * its Client, with `orgPropsOf`.
 */

export type OrgStatus = 'starting' | 'running' | 'waiting' | 'done' | 'failed' | 'idle'

/** One agent as the Client's props carry it (the web state's agent, cut down to what a card shows). */
export type OrgAgent = {
  id: string
  label: string
  type: string
  /** Short: 'opus-5.5'. */
  model: string
  /** Already formatted ('48k'), '' for none. */
  tokens: string
  status: OrgStatus
  /** The one line: its current step, last action or result. */
  now: string
  /** null for a root: the Orchestrator, or an agent whose parent is not in the list. */
  parent: string | null
}

/**
 * The Client's props, as `orgPropsOf` makes them: the agents, the one
 * selected, and the region the deck's views gave the Client.
 */
export type OrgProps = {
  agents: OrgAgent[]
  selected: string | null
  /**
   * The rows the Client's region takes (its `height`): what the chart draws
   * to. Never `surface.rows`, which on the desktop is how tall the instance
   * last drew (1 on a fresh mount), not how tall its region is.
   */
  rows?: number
  /** The columns the views laid the chart out in to size those rows: the chart lays out in them too. */
  columns?: number
  /** Agents left out of `agents` (past MAX_AGENTS), shown as "+N more". */
  more?: number
}

/** A card's cells across and down: a round border around four lines (name, type, model and tokens, now). */
export const CARD_W = 25
export const CARD_H = 6
/** The widest a card grows in a pane with room to spare (the pane's own chart: `orgLayoutOf`'s `cardW`); odd, as CARD_W is. */
export const CARD_W_MOST = 37
/** Cells between sibling subtrees: the trunk runs down the middle one of a wrapped row's gap. */
export const GAP_X = 3
/** Rows between a card and the row of cards under it: the stem, then the bus. */
export const GAP_Y = 2
/** Cells between two separate trees (the Orchestrator's and a peer's). */
export const ROOT_GAP = 6
/** The most cards drawn; the rest show as "+N more". */
export const MAX_AGENTS = 60
/** The most rows the deck's views give the Client. */
export const MAX_ROWS = 40
/** The most characters a string of an agent's props keeps: more than a card shows, so the props stay small. */
export const PROP_TEXT = 48
/**
 * The most elements one drawing of the chart holds, its strings counted as
 * the desktop counts them: the desktop draws nothing of a tree of 2000 or
 * more. A card past it is left out and counted in "+N more".
 */
export const MAX_NODES = 1200
/**
 * What each part of a drawing costs in that count: the frame (the region,
 * the chart and the note), a card, a card clipped at the chart's bottom edge,
 * a line of the connectors (its cells, and its ink in them).
 */
export const NODES = { frame: 4, card: 12, cutCard: 13, line: 2 } as const
/** Columns inside a card's border and its one cell of padding each side. */
export const CARD_TEXT = CARD_W - 4

/** A card's centre column, from its left edge (a card's width is odd: a true centre). */
const halfOf = (cardW: number) => (cardW - 1) / 2

/** How lively a connector is: 2 leads to a running agent, 1 to a waiting one, 0 otherwise. */
export type OrgHeat = 0 | 1 | 2

export type OrgCard = {
  agent: OrgAgent
  /** The card's top-left cell in the chart. */
  x: number
  y: number
  /** 0 for a root. */
  depth: number
}

/**
 * One straight line of the connectors, in one colour. Down (`down`): in the
 * middle of column `x`, from the top edge of row `y` over `length` rows.
 * Across: along the top edge of row `y`, from the middle of column `x` to the
 * middle of the column `length` further right.
 */
export type OrgLine = { x: number; y: number; length: number; down: boolean; heat: OrgHeat }

export type OrgLayout = {
  /** The chart's cells across and down. */
  width: number
  height: number
  /** In tree order: a parent before its children. */
  cards: OrgCard[]
  /** The cells across each card takes: CARD_W, or as wide as `orgLayoutOf` was asked for. */
  cardW: number
  /** The connectors, the livelier ones last, so a surface that draws them in order draws those on top. */
  lines: OrgLine[]
  /** Agents past MAX_AGENTS, left out. */
  hidden: number
  /** The Orchestrator's centre column (the first root's): where a chart wider than its region starts. */
  focus: number
}

/** Where the chart sits in a Client's region, and what the line under it says. */
export type OrgView = {
  /** Where the chart's cell (0, 0) lands in the region. */
  x: number
  y: number
  /** The region's columns, and the rows the chart shows in (the note's row left out). */
  columns: number
  rows: number
  /** The pan as clamped: what the input handlers keep. */
  panX: number
  panY: number
  /** The dim line under the chart ('+3 more', how to pan), '' for none. */
  note: string
}

// ------------------------------------------------------------- the agents

const STATUSES: readonly OrgStatus[] = ['starting', 'running', 'waiting', 'done', 'failed', 'idle']

const str = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '')

/**
 * The agents as the chart reads them: each an object with a non-empty string
 * id, the first of an id kept, every field a string and an unknown status
 * idle. Props come from another thread as plain data: nothing is trusted.
 */
export function orgAgentsOf(raw: unknown): OrgAgent[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: OrgAgent[] = []
  for (const item of raw as unknown[]) {
    if (!item || typeof item !== 'object') continue
    const a = item as Record<string, unknown>
    const id = str(a.id)
    if (!id || seen.has(id)) continue
    seen.add(id)
    const status = STATUSES.includes(a.status as OrgStatus) ? (a.status as OrgStatus) : 'idle'
    const parent = str(a.parent)
    out.push({ id, label: str(a.label), type: str(a.type), model: str(a.model), tokens: str(a.tokens), status, now: str(a.now), parent: parent || null })
  }
  return out
}

type Tree = { roots: OrgAgent[]; kids: Map<string, OrgAgent[]>; hidden: number }

/**
 * The tree the chart draws: roots first (the Orchestrator, `main`, before
 * the rest), each agent under its parent, in the order given. Walked breadth
 * first, so a cut at MAX_AGENTS keeps the upper levels whole and every kept
 * agent's parent. An agent caught in a parent cycle starts a tree of its own.
 */
function treeOf(agents: readonly OrgAgent[]): Tree {
  const byId = new Map(agents.map(a => [a.id, a]))
  const children = new Map<string, OrgAgent[]>()
  const tops: OrgAgent[] = []
  for (const a of agents) {
    const p = a.parent !== null && a.parent !== a.id && byId.has(a.parent) ? a.parent : null
    if (p === null) tops.push(a)
    else (children.get(p) ?? children.set(p, []).get(p)!).push(a)
  }
  tops.sort((x, y) => Number(y.id === 'main') - Number(x.id === 'main'))

  const seen = new Set<string>()
  const order: OrgAgent[] = []
  const roots: OrgAgent[] = []
  const kids = new Map<string, OrgAgent[]>()
  const walk = (start: readonly OrgAgent[]) => {
    const queue: OrgAgent[] = []
    for (const r of start) {
      if (seen.has(r.id)) continue
      seen.add(r.id)
      roots.push(r)
      order.push(r)
      queue.push(r)
    }
    for (let i = 0; i < queue.length; i++) {
      const a = queue[i]!
      for (const k of children.get(a.id) ?? []) {
        if (seen.has(k.id)) continue
        seen.add(k.id)
        order.push(k)
        queue.push(k)
        const list = kids.get(a.id)
        if (list) list.push(k)
        else kids.set(a.id, [k])
      }
    }
  }
  walk(tops)
  for (const a of agents) if (!seen.has(a.id)) walk([a])

  if (order.length <= MAX_AGENTS) return { roots, kids, hidden: 0 }
  const kept = new Set(order.slice(0, MAX_AGENTS).map(a => a.id))
  for (const [id, list] of kids) kids.set(id, list.filter(k => kept.has(k.id)))
  return { roots: roots.filter(r => kept.has(r.id)), kids, hidden: order.length - kept.size }
}

// ------------------------------------------------------------- the layout

/** A subtree's bounding box: its size, and its root card's centre column from its left edge. */
type Measure = { w: number; h: number; cx: number; rows: Row[] }

/** A row of a parent's children: its left edge from the parent's centre column, its top from the parent's top. */
type Row = { kids: OrgAgent[]; start: number; top: number }

/**
 * The rows a wrapped level takes, `k` cards at most to a row: as even as the
 * count allows, any longer rows last (so the trunk passes the shorter ones),
 * and never a lone card in a row the trunk must pass.
 */
function groupsOf(order: readonly OrgAgent[], k: number): OrgAgent[][] {
  const n = order.length
  const count = Math.ceil(n / k)
  if (count <= 1) return [order.slice()]
  const base = Math.floor(n / count)
  const sizes: number[] = []
  if (base >= 2) {
    const extra = n % count
    for (let i = 0; i < count; i++) sizes.push(base + (i >= count - extra ? 1 : 0))
  } else {
    const per = Math.ceil(n / count)
    for (let left = n; left > 0; left -= per) sizes.push(Math.min(per, left))
  }
  const groups: OrgAgent[][] = []
  let at = 0
  for (const size of sizes) {
    groups.push(order.slice(at, at + size))
    at += size
  }
  return groups
}

/**
 * How far a row the trunk passes must move left so the trunk (column 0, the
 * parent's centre) runs down the middle of its nearest gap: never through a
 * card or a subtree. A lone box (not one `groupsOf` makes) goes right of it.
 */
function trunkShift(start: number, widths: readonly number[]): number {
  if (widths.length < 2) return start - (Math.floor(GAP_X / 2) + 1)
  let x = start
  let best: number | null = null
  for (let i = 0; i < widths.length - 1; i++) {
    x += widths[i]!
    const mid = x + Math.floor(GAP_X / 2)
    if (best === null || Math.abs(mid) < Math.abs(best)) best = mid
    x += GAP_X
  }
  return best ?? 0
}

/** A level laid out as these rows: each centred under the parent (a lone card right under it), the trunk kept clear. */
function rowsOf(groups: readonly OrgAgent[][], boxes: ReadonlyMap<string, Measure>, cardW: number, isColumn = false): Measure {
  let lo = -halfOf(cardW)
  let hi = halfOf(cardW)
  let y = CARD_H + GAP_Y
  const rows: Row[] = []
  groups.forEach((list, ri) => {
    const widths = list.map(k => boxes.get(k.id)!.w)
    const span = widths.reduce((sum, w) => sum + w, 0) + GAP_X * (list.length - 1)
    let start = list.length === 1 ? -boxes.get(list[0]!.id)!.cx : -Math.floor(span / 2)
    // a column of lone subtrees stands right of the trunk, its last too, so it is no wider than its widest
    if (ri < groups.length - 1 || isColumn) start -= trunkShift(start, widths)
    rows.push({ kids: list, start, top: y })
    lo = Math.min(lo, start)
    hi = Math.max(hi, start + span - 1)
    y += Math.max(...list.map(k => boxes.get(k.id)!.h)) + GAP_Y
  })
  return { w: hi - lo + 1, h: y - GAP_Y, cx: -lo, rows }
}

/** How far right of its parent's left edge a column's subtree starts: the parent's centre, then two cells past the trunk. */
const columnIndentOf = (cardW: number) => halfOf(cardW) + Math.floor(GAP_X / 2) + 1

/**
 * Measures each subtree bottom up. A level wider than `budget` wraps into the
 * fewest rows that fit (its leaves first, the agents with subtrees last, so
 * the trunk stays short); when none fits, the narrowest, and the person pans.
 *
 * With `lone`, for a pane that cannot pan: a level that fits in no rows of
 * two or more goes one subtree a row, a column right of the trunk; and each
 * level below is measured in the room such a column leaves it
 * (columnIndentOf less a level), so the whole fits where it can.
 */
function measureAll(tree: Tree, budget: number, cardW: number, lone = false): Map<string, Measure> {
  const boxes = new Map<string, Measure>()
  const least = lone ? 1 : 2
  const measure = (a: OrgAgent, room: number) => {
    const kids = tree.kids.get(a.id) ?? []
    for (const k of kids) measure(k, lone ? Math.max(cardW, room - columnIndentOf(cardW)) : room)
    if (kids.length === 0) {
      boxes.set(a.id, { w: cardW, h: CARD_H, cx: halfOf(cardW), rows: [] })
      return
    }
    let best = rowsOf([kids], boxes, cardW)
    if (best.w > room && kids.length > least) {
      const isDeep = (k: OrgAgent) => (tree.kids.get(k.id) ?? []).length > 0
      const order = [...kids.filter(k => !isDeep(k)), ...kids.filter(isDeep)]
      let narrowest = best
      let fits = false
      for (let k = kids.length - 1; k >= least && !fits; k--) {
        const option = rowsOf(groupsOf(order, k), boxes, cardW, k === 1)
        if (option.w <= room) {
          best = option
          fits = true
        } else if (option.w < narrowest.w) narrowest = option
      }
      if (!fits) best = narrowest
    }
    boxes.set(a.id, best)
  }
  for (const r of tree.roots) measure(r, budget)
  return boxes
}

const heatOf = (status: OrgStatus): OrgHeat => (status === 'running' || status === 'starting' ? 2 : status === 'waiting' ? 1 : 0)

/** A stretch along one line, from `from` to `to`. */
type Span = { from: number; to: number }

/** The connectors as they are laid: every edge's stretches, by their direction, colour and line, joined where they meet. */
class Wires {
  readonly spans = new Map<string, { down: boolean; heat: OrgHeat; at: number; spans: Span[] }>()

  add(down: boolean, heat: OrgHeat, at: number, from: number, to: number) {
    if (from === to) return
    const key = `${down} ${heat} ${at}`
    const line = this.spans.get(key) ?? { down, heat, at, spans: [] }
    line.spans.push({ from: Math.min(from, to), to: Math.max(from, to) })
    this.spans.set(key, line)
  }

  /**
   * One parent to one child: down from under the parent (`top`) in its centre
   * column `px` to the bus, along it to the child's centre column `kx`, and
   * down to the child's top edge (`kid`). The bus runs along the middle of the
   * gap over the child.
   */
  edge(px: number, top: number, kx: number, kid: number, heat: OrgHeat) {
    const bus = kid - GAP_Y / 2
    this.add(true, heat, px, top, bus)
    this.add(false, heat, bus, px, kx)
    this.add(true, heat, kx, bus, kid)
  }

  /** The lines, each as long as its stretches reach unbroken, by heat (the grey ones first), then across before down. */
  lines(): OrgLine[] {
    const out: OrgLine[] = []
    for (const { down, heat, at, spans } of this.spans.values()) {
      spans.sort((a, b) => a.from - b.from)
      let last: Span | null = null
      const keep = ({ from, to }: Span) => out.push({ x: down ? at : from, y: down ? from : at, length: to - from, down, heat })
      for (const span of spans) {
        if (last && span.from <= last.to) {
          last.to = Math.max(last.to, span.to)
          continue
        }
        if (last) keep(last)
        last = { ...span }
      }
      if (last) keep(last)
    }
    return out.sort((a, b) => a.heat - b.heat || Number(a.down) - Number(b.down) || a.y - b.y || a.x - b.x)
  }
}

/**
 * The chart for these agents in a region `columns` wide: card positions and
 * connector lines, in cells, the chart's own top-left at (0, 0).
 *
 * `columns` is the wrapping budget; 0 or less wraps nothing. `lone` lets a
 * level that fits no other way go one subtree a row (the pane's own chart,
 * which cannot pan); the Client's chart keeps rows of two and pans. `cardW`
 * (odd) lays out wider cards than CARD_W.
 */
export function orgLayoutOf(agents: readonly OrgAgent[], columns: number, opts: { lone?: boolean; cardW?: number } = {}): OrgLayout {
  const cardW = opts.cardW ?? CARD_W
  const tree = treeOf(orgAgentsOf(agents))
  const budget = columns > 0 ? columns : Number.POSITIVE_INFINITY
  const boxes = measureAll(tree, budget, cardW, opts.lone === true)
  const cards: OrgCard[] = []
  const wires = new Wires()

  const place = (a: OrgAgent, left: number, top: number, depth: number) => {
    const m = boxes.get(a.id)!
    const cx = left + m.cx
    cards.push({ agent: a, x: cx - halfOf(cardW), y: top, depth })
    for (const row of m.rows) {
      let x = cx + row.start
      for (const k of row.kids) {
        const km = boxes.get(k.id)!
        wires.edge(cx, top + CARD_H, x + km.cx, top + row.top, heatOf(k.status))
        place(k, x, top + row.top, depth + 1)
        x += km.w + GAP_X
      }
    }
  }

  let left = 0
  let height = 0
  for (const r of tree.roots) {
    const m = boxes.get(r.id)!
    place(r, left, 0, 0)
    left += m.w + ROOT_GAP
    height = Math.max(height, m.h)
  }
  const first = cards[0]
  return {
    width: tree.roots.length > 0 ? left - ROOT_GAP : 0,
    height,
    cards,
    cardW,
    lines: wires.lines(),
    hidden: tree.hidden,
    focus: first ? first.x + halfOf(cardW) : 0,
  }
}

/** The size a laid out chart asks of its region (orgSizeOf), `more` agents left out before it was laid out. */
export function orgSizeOfLayout(layout: OrgLayout, columns: number, more = 0): { columns: number; rows: number } {
  const across = columns > 0 ? columns : Math.max(1, layout.width)
  const hasNote = layout.hidden + more > 0 || layout.width > across
  return { columns: across, rows: Math.max(1, layout.height + (hasNote ? 1 : 0)) }
}

/**
 * The size the chart needs, to size its Client with: all of `columns` (the
 * chart centres itself in them, and pans when it is wider), and the rows its
 * cards take, one more for the line under them when it has one ("+3 more",
 * how to pan). The deck's views cap the rows at MAX_ROWS; the chart pans
 * down to the rest.
 */
export function orgSizeOf(agents: readonly OrgAgent[], columns: number): { columns: number; rows: number } {
  return orgSizeOfLayout(orgLayoutOf(agents, columns), columns)
}

/** One line of at most PROP_TEXT characters: what the props keep of a string. */
function clip(text: string): string {
  const line = oneLine(text)
  const chars = Array.from(line)
  return chars.length <= PROP_TEXT ? line : chars.slice(0, PROP_TEXT).join('')
}

/**
 * The Client's props for these agents in a region `columns` wide (the deck's
 * views hand them over, and give the Client `rows` as its height):
 *
 * - the agents the chart draws, the first MAX_AGENTS breadth first, the rest
 *   counted in `more`; each string one line of PROP_TEXT at most, so the
 *   props stay small however many agents run or however much they say;
 * - the rows the chart takes (orgSizeOf, the note's row counted), MAX_ROWS at most;
 * - the columns it was laid out in, which the chart lays out in too, so the
 *   rows it draws are the rows it was given.
 */
export function orgPropsOf(agents: readonly OrgAgent[], selected: string | null, columns: number): Required<OrgProps> {
  const all = orgAgentsOf(agents)
  const tree = treeOf(all)
  const kept = new Set(tree.roots.map(r => r.id))
  for (const list of tree.kids.values()) for (const k of list) kept.add(k.id)
  const shown = all
    .filter(a => kept.has(a.id))
    .map(a => ({ ...a, label: clip(a.label), type: clip(a.type), model: clip(a.model), tokens: clip(a.tokens), now: clip(a.now) }))
  const across = columns > 0 ? Math.floor(columns) : 0
  const rows = Math.min(MAX_ROWS, orgSizeOfLayout(orgLayoutOf(shown, across), across, tree.hidden).rows)
  return { agents: shown, selected, rows, columns: across, more: tree.hidden }
}

// --------------------------------------------------------------- the view

const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value))

/**
 * Where the chart sits in a region `columns` by `rows`, panned by `pan`
 * from where it starts:
 *
 * - centred across when it fits;
 * - wider than the region, the Orchestrator centred, no room left past either edge;
 * - from its top row.
 *
 * An axis the chart fits on does not pan. The pan comes back clamped, so a
 * drag past an edge stops there. `more`: agents left out before the layout,
 * counted in the note's "+N more" with the layout's own.
 */
export function orgViewOf(layout: OrgLayout, columns: number, rows: number, pan: { x: number; y: number } = { x: 0, y: 0 }, more = 0): OrgView {
  const hidden = layout.hidden + Math.max(0, more)
  const isWide = layout.width > columns
  const hasNote = hidden > 0 || isWide || layout.height > rows
  const chartRows = Math.max(0, rows - (hasNote ? 1 : 0))
  const isTall = layout.height > chartRows

  let x = Math.floor((columns - layout.width) / 2)
  let panX = 0
  if (isWide) {
    const start = clamp(Math.floor(columns / 2) - layout.focus, columns - layout.width, 0)
    x = clamp(start + Math.round(pan.x || 0), columns - layout.width, 0)
    panX = x - start
  }
  let y = 0
  let panY = 0
  if (isTall) {
    y = clamp(Math.round(pan.y || 0), chartRows - layout.height, 0)
    panY = y
  }

  const notes: string[] = []
  if (hidden > 0) notes.push(`+${hidden} more`)
  if (isWide || isTall) notes.push('drag or arrow keys to pan, Home centres')
  return { x, y, columns, rows: chartRows, panX, panY, note: notes.join(' · ') }
}

/** The card under a region cell, its agent's id, or null: a click's hit-test. */
export function orgCardAt(layout: OrgLayout, view: OrgView, x: number, y: number): string | null {
  if (x < 0 || y < 0 || x >= view.columns || y >= view.rows) return null
  const cx = x - view.x
  const cy = y - view.y
  for (const card of layout.cards) {
    if (cx >= card.x && cx < card.x + layout.cardW && cy >= card.y && cy < card.y + CARD_H) return card.agent.id
  }
  return null
}

/** The cards any cell of which shows in the view. */
export function orgCardsIn(layout: OrgLayout, view: OrgView): OrgCard[] {
  return layout.cards.filter(card => {
    const x = view.x + card.x
    const y = view.y + card.y
    return x + layout.cardW > 0 && x < view.columns && y + CARD_H > 0 && y < view.rows
  })
}

/** The part of a line that shows in the view, in region cells, or null when none does. */
export function orgLineIn(line: OrgLine, view: OrgView): OrgLine | null {
  const x = view.x + line.x
  const y = view.y + line.y
  const [across, down] = line.down ? [0, line.length] : [line.length, 0]
  if (line.down ? x < 0 || x >= view.columns : y < 0 || y >= view.rows) return null
  const left = Math.max(0, x)
  const top = Math.max(0, y)
  const length = line.down ? Math.min(view.rows, y + down) - top : Math.min(view.columns - 1, x + across) - left
  return length > 0 ? { x: left, y: top, length, down: line.down, heat: line.heat } : null
}

/** How far past its ends a line across reaches, in cells, both ends together: about the thickness of the lines down it meets, so corners close. */
const REACH = 0.2

/** The Box a line's ink is: nothing in it and no padding, so it is its border alone. */
export type OrgInk = { width: number; height: number; borderStyle: 'single'; paddingX: 0; paddingY: 0; flexShrink: 0 }

/**
 * The two Boxes a line is drawn with, in place of box-drawing glyphs: a
 * desktop draws those in its proportional face, narrower than a cell and
 * shorter than a row, so a line of them breaks up and misses its corners.
 *
 * `cells` is the whole cells the line runs through, placed as a card is;
 * `ink`, centred in them, the line itself. Centred, not placed part of a cell
 * in: a Client's Box placed so is put at its parent's edge by an app that
 * places whole cells only. The ink is a Box of no width (or no height), so
 * its borders meet, two pixels thick: a border is whole pixels wherever it
 * falls, where a filled Box part of a cell thick is drawn thinner or thicker
 * by its place.
 */
export function orgLineBoxOf(line: OrgLine): { cells: { left: number; top: number; width: number; height: number }; ink: OrgInk } {
  const ink = { borderStyle: 'single', paddingX: 0, paddingY: 0, flexShrink: 0 } as const
  if (line.down) return { cells: { left: line.x, top: line.y, width: 1, height: line.length }, ink: { ...ink, width: 0, height: line.length } }
  return { cells: { left: line.x, top: line.y, width: line.length + 1, height: 0 }, ink: { ...ink, width: line.length + REACH, height: 0 } }
}

// -------------------------------------------------------------- the cards

const STATUS_WORD: Record<OrgStatus, string> = {
  starting: 'Starting',
  running: 'Running',
  waiting: 'Waiting',
  done: 'Done',
  failed: 'Failed',
  idle: 'Idle',
}

/** Control characters and runs of white space, each run one space on a card. */
const BREAKS = /[\u0000-\u001f\u007f-\u009f\s]+/g

/** One line: control characters and white space as single spaces, trimmed. */
const oneLine = (text: string) => text.replace(BREAKS, ' ').trim()

/** At most `max` characters, the last an ellipsis when it was cut. */
function cut(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length <= max ? text : `${chars.slice(0, Math.max(0, max - 1)).join('')}…`
}

/**
 * A card's four lines, each cut to fit inside its border: the name (after
 * the status dot and a space), the type, model · tokens, and the now line
 * (its status when it has none).
 */
export function orgCardLinesOf(agent: OrgAgent): { name: string; type: string; meta: string; now: string } {
  return {
    name: cut(oneLine(agent.label) || agent.id, CARD_TEXT - 2),
    type: cut(oneLine(agent.type), CARD_TEXT),
    meta: cut([oneLine(agent.model) || '—', oneLine(agent.tokens)].filter(Boolean).join(' · '), CARD_TEXT),
    now: cut(oneLine(agent.now) || STATUS_WORD[agent.status], CARD_TEXT),
  }
}
