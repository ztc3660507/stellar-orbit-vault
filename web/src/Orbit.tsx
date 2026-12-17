import { useEffect, useRef } from 'react'

// Orthographic projection of a point cloud and two inclined satellite orbits.
// Front and rear paths are drawn separately so the globe occludes the far side.
function paint(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d')!
  canvas.width = 1080
  canvas.height = 680
  c.scale(2, 2)
  let seed = 139
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const tau = Math.PI * 2
  function line(x: number, y: number, u: number, v: number, color: string, width = 0.7) {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(u, v)
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
  }
  function circle(x: number, y: number, r: number, color: string, stroke = false) {
    c.beginPath()
    c.arc(x, y, r, 0, tau)
    if (stroke) {
      c.strokeStyle = color
      c.lineWidth = 0.7
      c.stroke()
    } else {
      c.fillStyle = color
      c.fill()
    }
  }
  function glow(x: number, y: number, r: number, rgb: string, opacity: number) {
    const g = c.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, 'rgba(' + rgb + ',' + opacity + ')')
    g.addColorStop(0.45, 'rgba(' + rgb + ',' + opacity * 0.25 + ')')
    g.addColorStop(1, 'rgba(' + rgb + ',0)')
    c.fillStyle = g
    c.fillRect(x - r, y - r, r * 2, r * 2)
  }
  const cx = 294,
    cy = 166,
    r = 98
  for (let i = 0; i < 650; i++) {
    const x = random() * 540,
      y = random() * 340
    circle(x, y, random() ** 4 * 0.85 + 0.19, 'rgba(170,229,255,' + (0.2 + random() * 0.65) + ')')
  }
  c.translate(cx, cy)
  glow(0, 0, 210, '0,158,220', 0.32)
  for (let i = -6; i < 6; i++) {
    line(i * 50, -190, i * 50, 190, '#6edaff0c')
    line(-340, i * 50, 290, i * 50, '#6edaff0c')
  }
  for (const [x, y] of [
    [-150, -100],
    [150, 100],
    [200, -100],
    [-200, 50],
    [-100, 150],
    [-50, -150],
  ]) {
    line(x - 3, y, x + 3, y, '#73cfe690')
    line(x, y - 3, x, y + 3, '#73cfe690')
  }
  circle(0, 0, 132, '#69c7ef24', true)
  circle(0, 0, 136, '#69c7ef10', true)
  for (let i = 0; i < 144; i++) {
    const t = (i * tau) / 144,
      d = i % 6 === 0 ? 6 : 2
    line(Math.cos(t) * 134, Math.sin(t) * 134, Math.cos(t) * (134 + d), Math.sin(t) * (134 + d), '#5dcbe663')
  }
  function orbit(angle: number, rx: number, ry: number, color: string, front: boolean) {
    c.beginPath()
    c.ellipse(0, 0, rx, ry, angle, front ? 0 : Math.PI, front ? Math.PI : tau)
    c.lineWidth = front ? 1.1 : 0.8
    c.strokeStyle = color
    c.stroke()
  }
  const tracks = (front: boolean) => {
    orbit(-0.43, 212, 57, front ? '#46eaffcf' : '#48cbe9a8', front)
    orbit(-0.43, 219, 61, '#61edf835', front)
    orbit(0.41, 175, 51, front ? '#ffb642cc' : '#ec971c83', front)
    c.setLineDash([2, 5])
    orbit(-0.91, 162, 61, '#84e5fb61', front)
    c.setLineDash([])
  }
  tracks(false)
  glow(-54, -54, 110, '0,198,255', 0.36)
  const bg = c.createRadialGradient(-33, -35, 8, -22, -24, 127)
  bg.addColorStop(0, '#0a4260')
  bg.addColorStop(0.54, '#072a40')
  bg.addColorStop(0.84, '#041321')
  bg.addColorStop(0.97, '#062336')
  bg.addColorStop(1, '#137897')
  c.beginPath()
  c.arc(0, 0, r, 0, tau)
  c.fillStyle = bg
  c.fill()
  c.save()
  c.rotate(0.28)
  // Latitude, longitude and a shallow axial tilt in camera space.
  function project(a: number, b: number) {
    const x = Math.sin(a) * Math.cos(b),
      y = Math.sin(b),
      z = Math.cos(a) * Math.cos(b)
    return [x * r, (y * 0.962 - z * 0.273) * r, y * 0.273 + z * 0.962]
  }
  for (let i = -12; i <= 12; i++)
    for (let j = 0; j < 2; j++) {
      c.beginPath()
      let visible = false
      for (let k = -90; k <= 90; k++) {
        const [x, y, z] = j
          ? project((i * tau) / 24, (k * tau) / 360)
          : project((k * tau) / 180, (i * tau) / 24)
        if (z < 0 || (!j && Math.abs(i) > 6)) {
          visible = false
          continue
        }
        if (visible) c.lineTo(x, y)
        else c.moveTo(x, y)
        visible = true
      }
      c.strokeStyle = '#63ddff42'
      c.lineWidth = 0.55
      c.stroke()
    }
  for (let i = -78; i <= 78; i++) {
    const b = i * 0.02,
      count = Math.floor(298 * Math.cos(b))
    for (let j = 0; j < count; j++) {
      const a = (tau * j) / count,
        [x, y, z] = project(a, b)
      if (z < 0) continue
      const field =
        Math.sin(a * 5 + Math.cos(b * 7)) +
        Math.cos(b * 8 + a * 3) +
        0.62 * Math.sin(b * 19 - a * 11) +
        0.4 * Math.cos(b * 27 + a * 9) +
        random() * 0.9
      const bright = 0.36 - 0.0026 * (x + y) + 0.3 * (1 - z)
      const strength = field > 0.28 ? 1 : 0.2
      circle(
        x,
        y,
        (0.35 + random() * 0.48) * (0.58 + strength * 0.45),
        'rgba(65,224,255,' + Math.min(0.96, bright * strength) + ')',
      )
    }
  }
  c.restore()
  circle(0, 0, r, '#5feaffcb', true)
  circle(0, 0, r + 2, '#29cefd55', true)
  const edge = c.createLinearGradient(-70, -70, 64, 65)
  edge.addColorStop(0, '#c7fcff')
  edge.addColorStop(0.28, '#21d4ff3b')
  edge.addColorStop(1, '#168ec72a')
  c.beginPath()
  c.arc(0, 0, r - 1, 0, tau)
  c.strokeStyle = edge
  c.lineWidth = 2
  c.stroke()
  tracks(true)
  function satellite(x: number, y: number, color: string, rgb: string) {
    glow(x, y, 22, rgb, 0.88)
    glow(x, y, 9, rgb, 1)
    circle(x, y, 8, color, true)
    circle(x, y, 4, color)
    circle(x, y, 2.4, 'white')
  }
  satellite(173, -91, '#56f5ff', '0,220,255')
  satellite(-147, -32, '#ffb434', '255,159,18')
  satellite(-100, 95, '#36e6fc', '0,207,255')
  glow(-58, -79, 18, '56,209,255', 0.7)
  for (const [x, y] of [
    [-61, -76],
    [95, -124],
    [154, 46],
    [-166, 99],
    [-72, 68],
  ]) {
    glow(x, y, 6, '80,209,255', 0.6)
    circle(x, y, 1.3, '#ceffff')
  }
}
export function Orbit() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    paint(ref.current!)
  }, [])
  return <canvas className="orbit" aria-hidden ref={ref} />
}

export function Lattice() {
  const dots = []
  for (let i = 0; i < 30; i++)
    for (let j = 0; j < 48; j++) {
      const x = j * 5 + i * 2,
        y = 46 + i * 2.2 + 23 * Math.sin(j / 7 + i / 13) + 10 * Math.cos(i / 7 - j / 5)
      dots.push(
        <circle
          key={i * 48 + j}
          cx={x}
          cy={y}
          r={0.7 + Math.sin(i * 0.1) * 0.35}
          opacity={0.3 + 0.6 * Math.cos(j / 8 + i / 14) ** 2}
        />,
      )
    }
  return (
    <svg className="lattice" viewBox="0 0 270 140" fill="currentColor" aria-hidden>
      {dots}
    </svg>
  )
}
