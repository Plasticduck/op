// A point on the page in an SVG view's own units (feet here), or null when the view
// isn't laid out.
export function toFeet(svg: SVGSVGElement | null, clientX: number, clientY: number): { x: number; y: number } | null {
  const m = svg?.getScreenCTM()
  if (!m) return null
  const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse())
  return { x: p.x, y: p.y }
}

export function isOver(svg: SVGSVGElement | null, clientX: number, clientY: number): boolean {
  const r = svg?.getBoundingClientRect()
  return !!r && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom
}
