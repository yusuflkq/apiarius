/**
 * Org's chart on a desktop, in the pane's own elements, so each card shows
 * the agent's avatar (a Client draws the terminal's elements alone, and no
 * Svg): each agent a bordered card where ./orgLayout lays it out, in cells
 * across and rows down, over the lines that join them; the Orchestrator at the
 * top, each agent under the one that started it, a parent's children
 * wrapped into rows where one row would be wider than the pane.
 *
 * - A card (CARD_H rows; CARD_W cells, or up to CARD_W_MOST where the pane
 *   holds wider ones in no more rows): the agent's avatar (the deck's avatar library,
 *   its status dot at its foot; moving, in a frame the Desktop keeps, while
 *   the agent starts, runs or waits on you; still otherwise), its name (a
 *   plain Button keyed `agent:<id>`, W.agentKeyOf, that opens its page), its
 *   type, its model and tokens, and its one line (its call in flight, else
 *   what it handed back). Its edge in its status's hue while it runs, waits
 *   on you or failed, brighter for the agent whose page was opened last;
 *   under the pointer, a tint. A veil (./parts) over the whole card opens
 *   the page too, so a click on its avatar, or anywhere on it, does as a
 *   click on its name: a Button takes no image, and the avatar is one.
 * - The connectors: each line a Box that is its border alone
 *   (`orgLineBoxOf`), sized in the cells the cards are placed in, so it meets the cards' centres whatever
 *   the face. Under the cards, in the hue of what they lead to: blue to an
 *   agent at work, amber to one waiting on you.
 * - Centred by the pane's own layout: `kit.columns` counts the pane in cells
 *   wider than the ones a desktop lays Boxes out in, so half of what is left
 *   of it would stand the chart left of the middle.
 * - Bounded: the chart is the pane's width at most and as tall as it needs
 *   (the pane scrolls), and CHART_MOST elements at most, strings counted as
 *   the Desktop counts them. A chart wider than the pane (a tree too broad
 *   to wrap) or larger has no plan here (`orgChartPlanOf` is null): Org
 *   draws the chart's Client instead, which pans.
 *
 * Pure: Kit, the state and DashActions come from the hooks module.
 */
import type { RenderElement } from 'claude-code'

import { MAIN } from '../../model'
import { agentKeyOf, type V2AgentRow, type WebStateV2 } from '../../web'
import type { DashActions, Kit } from '../types'
import { agentRowsOf } from './dashModel'
import { AVATAR, advanceOf, avatar, isMoving as isMovingFace, svgOf, type Face } from './look'
import { CARD_H, CARD_W, CARD_W_MOST, orgLayoutOf, orgLineBoxOf, type OrgAgent, type OrgHeat, type OrgLayout, type OrgStatus } from './orgLayout'
import { P } from './palette'
import { cellsForPx, plainSlack, veil } from './parts'
import { cutCells } from './text'

/**
 * What each part of the chart costs in the Desktop's count of elements
 * (strings count): the frame, a card (its box, its head row, the avatar's
 * box and image, the name's box and Button, three Text lines and their
 * strings, and the veil over it: two Boxes and a Button), a connector line.
 */
export const CHART_NODES = { frame: 2, card: 15, line: 2 } as const

/** The most elements the chart takes: the rest of the pane (the header, the tabs, Org's head) keeps it well under the Desktop's 2000. */
export const CHART_MOST = 1500

/** A card's edge: grey at rest, its status's hue while it runs, waits on you or failed; brighter for the agent whose page was opened last. */
const EDGE: Readonly<Record<OrgStatus, string>> = { starting: P.run, running: P.run, waiting: P.wait, failed: P.fail, done: P.border, idle: P.border }
const EDGE_SELECTED: Readonly<Record<OrgStatus, string>> = { starting: '#93c5fd', running: '#93c5fd', waiting: '#fcd34d', failed: '#fca5a5', done: '#d4d4d4', idle: '#d4d4d4' }
/** Under the pointer: a tint behind the card, and a grey edge lifted. */
const HOVER_FILL = '#262626'

/** The connectors by heat: dim grey, amber toward an agent waiting on you, blue toward one at work (the web deck's edges). */
const WIRE: Readonly<Record<OrgHeat, string>> = { 0: '#4a4a4a', 1: '#7a5418', 2: '#2f5aa3' }

/** The most avatars that move at once, in the layout's order: each is a frame of its own, and a document of its own in the drawing's characters. The rest stand still. */
export const MOST_MOVING = 24

/** How a chart is drawn here: the layout, and the elements it takes. */
export type OrgChartPlan = { layout: OrgLayout; nodes: number }

/** `base` with the widest cards that still fit `columns` in no more rows; `base` itself where none do. */
function widened(agents: readonly OrgAgent[], columns: number, lone: boolean, base: OrgLayout): OrgLayout {
  for (let cardW = CARD_W_MOST; cardW > CARD_W; cardW -= 2) {
    const wide = orgLayoutOf(agents, columns, { lone, cardW })
    if (wide.width <= columns && wide.height <= base.height) return wide
  }
  return base
}

/**
 * How `agents` are drawn as a chart on this surface, or null where it is
 * not: on a surface other than the desktop (the terminal, VS Code and the
 * mobile app list them as a tree), with no agents, where the layout is wider
 * than the pane even wrapped, or where it would pass CHART_MOST elements.
 */
export function orgChartPlanOf(kit: Kit, agents: readonly OrgAgent[]): OrgChartPlan | null {
  if (kit.surface !== 'desktop' || !svgOf(kit) || agents.length === 0) return null
  // rows of two or more where they fit; else a column where a level needs one
  const wrapped = orgLayoutOf(agents, kit.columns)
  const isLone = wrapped.width > kit.columns
  const base = isLone ? orgLayoutOf(agents, kit.columns, { lone: true }) : wrapped
  if (base.cards.length === 0 || base.width > kit.columns) return null
  const layout = widened(agents, kit.columns, isLone, base)
  const nodes = CHART_NODES.frame + layout.cards.length * CHART_NODES.card + layout.lines.length * CHART_NODES.line
  if (nodes > CHART_MOST) return null
  return { layout, nodes }
}

/** The Button keys of a planned chart's names, in the layout's order (the Orchestrator first, then level by level). */
export function orgChartKeysOf(plan: OrgChartPlan): string[] {
  return plan.layout.cards.map(card => agentKeyOf(card.agent.id))
}

/** The chart as planned: its connectors, then its cards over them, in a box the chart's own size, in the middle of the pane. */
export function orgChart(kit: Kit, state: WebStateV2, plan: OrgChartPlan, selected: string | null, actions: DashActions): RenderElement {
  const { Box } = kit
  const rows = new Map(agentRowsOf(state).map(row => [row.id, row]))
  const { layout } = plan
  let moving = 0
  return (
    <Box key="org:middle" flexDirection="row" justifyContent="center">
      <Box key="org:chart" flexDirection="column" width={layout.width} height={layout.height} flexShrink={0}>
        {wiresOf(kit, layout)}
        {layout.cards.map(card => {
          const row = rows.get(card.agent.id)
          const isMoving = isMovingFace({ status: card.agent.status, isStopped: row?.isStopped === true }) && moving < MOST_MOVING
          if (isMoving) moving += 1
          return cardOf(kit, card.agent, row, card.x, card.y, layout.cardW, card.agent.id === selected, isMoving, actions)
        })}
      </Box>
    </Box>
  )
}

/** The connectors, each line a Box centred in the cells it runs through. */
function wiresOf({ Box }: Kit, layout: OrgLayout): RenderElement[] {
  return layout.lines.map(line => {
    const { cells, ink } = orgLineBoxOf(line)
    return (
      <Box position="absolute" {...cells} flexDirection="row" justifyContent="center">
        <Box {...ink} borderColor={WIRE[line.heat]} />
      </Box>
    )
  })
}

/**
 * One card at (`x`, `y`), `width` cells across: the avatar (moving with `isMoving`) and the name,
 * then the type, the model and tokens, and the one line, each cut to the
 * card. `row` is the agent's row in the state, for its avatar; without one
 * the card draws it from what the chart holds.
 */
function cardOf(kit: Kit, agent: OrgAgent, row: V2AgentRow | undefined, x: number, y: number, width: number, isSelected: boolean, isMoving: boolean, actions: DashActions): RenderElement {
  const { Box, Button, Text } = kit
  const adv = advanceOf(kit)
  // the cells its text has across: less its border (a pixel each side) and a cell of padding each side
  const inside = width - 2 - cellsForPx(2)
  const face: Face = row ?? { id: agent.id, title: agent.label || agent.id, kind: agent.id === MAIN ? 'orchestrator' : 'agent', status: agent.status, isStopped: false }
  const name = cutCells(agent.label || agent.id, Math.max(4, inside - cellsForPx(AVATAR.card) - 1 - plainSlack(kit) - 1), adv)
  const fit = (text: string) => cutCells(text, Math.max(4, inside - 0.5), adv)
  const meta = [agent.model || '—', agent.tokens ? `${agent.tokens} tokens` : ''].filter(one => one !== '').join(' · ')
  const said = agent.now || (face.isStopped ? 'stopped' : agent.status)
  const edge = isSelected ? EDGE_SELECTED[agent.status] : EDGE[agent.status]
  const open = () => actions.openAgent(agent.id)
  return (
    <Box
      key={`org:card:${agent.id}`}
      position="absolute"
      left={x}
      top={y}
      width={width}
      height={CARD_H}
      flexDirection="column"
      borderStyle="round"
      borderColor={edge}
      hover={{ backgroundColor: HOVER_FILL, ...(edge === P.border ? { borderColor: P.borderStrong } : {}) }}
      paddingX={1}
      paddingY={0}
      justifyContent="center"
    >
      <Box flexDirection="row" columnGap={1} alignItems="center">
        <Box flexShrink={0}>{avatar(kit, face, AVATAR.card, { dot: true, animated: isMoving })}</Box>
        <Box flexShrink={1} minWidth={0}>
          <Button key={agentKeyOf(agent.id)} label={name} plain onPress={open} />
        </Box>
      </Box>
      <Text color={P.muted} wrap="truncate-end">
        {fit(agent.type) || ' '}
      </Text>
      <Text color={P.muted2} wrap="truncate-end">
        {fit(meta)}
      </Text>
      <Text color={P.fg2} wrap="truncate-end">
        {fit(said)}
      </Text>
      {veil(kit, agentKeyOf(agent.id), open)}
    </Box>
  )
}
