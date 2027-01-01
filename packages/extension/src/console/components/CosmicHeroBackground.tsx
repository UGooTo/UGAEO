import { useEffect, useRef } from 'react'

/**
 * 总控台主视觉的「动态蓝色宇宙」背景
 *
 * 纯 Canvas 2D + 代码动画，不引任何依赖库：
 * - 底色仍由 .uga-hero 的蓝色渐变（深海蓝 → 海洋蓝 → 天蓝）提供，这里只叠加星云、星点与流星；
 * - 鼠标移入 / 移动：星点按景深产生视差偏移，附近星点被「吸」向光标并连成星座线，光标处泛出柔光；
 * - 鼠标移出：自动回落到缓慢漂移的常态动画；
 * - 遵循 prefers-reduced-motion：不开循环动画，只在鼠标移动时重绘静态帧；
 * - devicePixelRatio 适配高清屏，ResizeObserver 跟随容器尺寸变化。
 */
export function CosmicHeroBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const host = canvas?.parentElement
    const ctx = canvas?.getContext('2d')
    if (!canvas || !host || !ctx) return

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

    let width = 0
    let height = 0
    let dpr = 1
    let raf = 0
    let lastFrame = 0

    const pointer = {
      x: 0.5,
      y: 0.5,
      targetX: 0.5,
      targetY: 0.5,
      active: 0,
      targetActive: 0,
    }

    interface Star {
      x: number
      y: number
      depth: number
      radius: number
      phase: number
      speed: number
      drift: number
      hue: number
    }

    interface Meteor {
      x: number
      y: number
      vx: number
      vy: number
      life: number
      maxLife: number
    }

    interface Nebula {
      x: number
      y: number
      r: number
      rgb: string
      alpha: number
      speed: number
      orbitX: number
      orbitY: number
    }

    const stars: Star[] = []
    let meteors: Meteor[] = []
    let nextMeteorAt = 1800

    // 蓝色系星云（与主视觉渐变同一色系：天蓝 / 海洋蓝 / 靛蓝）
    const nebulas: Nebula[] = [
      { x: 0.14, y: 0.28, r: 0.62, rgb: '56,189,248', alpha: 0.34, speed: 0.00016, orbitX: 0.07, orbitY: 0.06 },
      { x: 0.82, y: 0.16, r: 0.7, rgb: '59,130,246', alpha: 0.36, speed: 0.00013, orbitX: 0.08, orbitY: 0.05 },
      { x: 0.64, y: 0.88, r: 0.58, rgb: '14,165,233', alpha: 0.28, speed: 0.00019, orbitX: 0.06, orbitY: 0.07 },
      { x: 0.4, y: 0.52, r: 0.48, rgb: '129,140,248', alpha: 0.16, speed: 0.00011, orbitX: 0.09, orbitY: 0.04 },
    ]

    const buildStars = () => {
      stars.length = 0
      const count = Math.max(48, Math.min(130, Math.round((width * height) / 8200)))
      for (let i = 0; i < count; i++) {
        stars.push({
          x: Math.random(),
          y: Math.random(),
          depth: 0.25 + Math.random() * 0.75,
          radius: 0.45 + Math.random() * 1.45,
          phase: Math.random() * Math.PI * 2,
          speed: 0.3 + Math.random() * 0.9,
          drift: 0.004 + Math.random() * 0.012,
          hue: 192 + Math.random() * 30,
        })
      }
    }

    const spawnMeteor = () => {
      const fromLeft = Math.random() > 0.35
      const startY = Math.random() * height * 0.55
      const speed = 260 + Math.random() * 180
      meteors.push({
        x: fromLeft ? -40 : width + 40,
        y: startY,
        vx: (fromLeft ? 1 : -1) * speed,
        vy: speed * (0.35 + Math.random() * 0.2),
        life: 0,
        maxLife: 900 + Math.random() * 500,
      })
    }

    const resize = () => {
      const rect = host.getBoundingClientRect()
      width = Math.max(1, rect.width)
      height = Math.max(1, rect.height)
      dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      buildStars()
      if (reduceMotion) drawFrame(performance.now(), 0, false)
    }

    const drawFrame = (now: number, dt: number, animate: boolean) => {
      // 鼠标状态缓动
      pointer.x += (pointer.targetX - pointer.x) * Math.min(1, dt * 0.008 + 0.03)
      pointer.y += (pointer.targetY - pointer.y) * Math.min(1, dt * 0.008 + 0.03)
      pointer.active += (pointer.targetActive - pointer.active) * Math.min(1, dt * 0.008 + 0.03)

      ctx.clearRect(0, 0, width, height)

      const px = pointer.x * width
      const py = pointer.y * height
      const pxShift = (pointer.x - 0.5) * 2
      const pyShift = (pointer.y - 0.5) * 2

      // 1) 星云光晕：缓慢绕圈 + 轻微随鼠标偏移 + 呼吸明暗
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      for (const nebula of nebulas) {
        const angle = now * nebula.speed
        const cx = (nebula.x + Math.cos(angle) * nebula.orbitX - pxShift * 0.04) * width
        const cy = (nebula.y + Math.sin(angle * 0.8) * nebula.orbitY - pyShift * 0.035) * height
        const pulse = 0.85 + 0.15 * Math.sin(now * 0.0005 + nebula.x * 12)
        const radius = nebula.r * Math.max(width, height) * pulse
        const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
        gradient.addColorStop(0, `rgba(${nebula.rgb},${(nebula.alpha * pulse).toFixed(3)})`)
        gradient.addColorStop(0.55, `rgba(${nebula.rgb},${(nebula.alpha * 0.28).toFixed(3)})`)
        gradient.addColorStop(1, `rgba(${nebula.rgb},0)`)
        ctx.fillStyle = gradient
        ctx.beginPath()
        ctx.arc(cx, cy, radius, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()

      // 2) 星点：景深视差 + 闪烁 + 光标引力 + 星座连线
      if (animate) {
        for (const star of stars) {
          star.y -= (star.drift * dt * star.depth) / Math.max(height, 240)
          if (star.y < -0.03) {
            star.y = 1.03
            star.x = Math.random()
          }
        }
      }

      const screenPositions: Array<{ sx: number; sy: number; twinkle: number }> = []
      for (const star of stars) {
        let sx = star.x * width + pxShift * star.depth * 26
        let sy = star.y * height + pyShift * star.depth * 18
        let boost = 0

        // 光标附近：轻微吸引 + 提亮
        if (pointer.active > 0.01) {
          const dx = px - sx
          const dy = py - sy
          const dist = Math.hypot(dx, dy)
          const reach = 150
          if (dist < reach && dist > 0.01) {
            const pull = (1 - dist / reach) * pointer.active
            sx += (dx / dist) * pull * 16 * star.depth
            sy += (dy / dist) * pull * 12 * star.depth
            boost = pull
          }
        }

        const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(now * 0.0012 * star.speed + star.phase))
        const alpha = Math.min(1, 0.28 + twinkle * 0.55 + boost * 0.5)
        const radius = star.radius * (0.7 + star.depth * 0.5) * (1 + boost * 0.35)

        ctx.beginPath()
        ctx.fillStyle = `hsla(${star.hue}, 92%, ${74 + boost * 12}%, ${alpha.toFixed(3)})`
        ctx.arc(sx, sy, radius, 0, Math.PI * 2)
        ctx.fill()

        // 较亮的星带一点十字星芒
        if (star.depth > 0.72 && alpha > 0.62) {
          ctx.strokeStyle = `hsla(${star.hue}, 95%, 86%, ${(alpha * 0.45).toFixed(3)})`
          ctx.lineWidth = 0.7
          ctx.beginPath()
          ctx.moveTo(sx - radius * 3.2, sy)
          ctx.lineTo(sx + radius * 3.2, sy)
          ctx.moveTo(sx, sy - radius * 3.2)
          ctx.lineTo(sx, sy + radius * 3.2)
          ctx.stroke()
        }

        screenPositions.push({ sx, sy, twinkle })
      }

      // 光标附近的星座连线 + 柔和光晕
      if (pointer.active > 0.02) {
        const aura = ctx.createRadialGradient(px, py, 0, px, py, 170)
        aura.addColorStop(0, `rgba(125,211,252,${(0.22 * pointer.active).toFixed(3)})`)
        aura.addColorStop(0.45, `rgba(56,189,248,${(0.1 * pointer.active).toFixed(3)})`)
        aura.addColorStop(1, 'rgba(56,189,248,0)')
        ctx.fillStyle = aura
        ctx.beginPath()
        ctx.arc(px, py, 170, 0, Math.PI * 2)
        ctx.fill()

        ctx.save()
        ctx.strokeStyle = `rgba(186,230,253,${(0.26 * pointer.active).toFixed(3)})`
        ctx.lineWidth = 0.8
        for (let i = 0; i < screenPositions.length; i++) {
          const a = screenPositions[i]
          const da = Math.hypot(a.sx - px, a.sy - py)
          if (da > 150) continue
          for (let j = i + 1; j < screenPositions.length; j++) {
            const b = screenPositions[j]
            const db = Math.hypot(b.sx - px, b.sy - py)
            if (db > 150) continue
            const dab = Math.hypot(a.sx - b.sx, a.sy - b.sy)
            if (dab > 95) continue
            const strength = (1 - da / 150) * (1 - db / 150) * (1 - dab / 95)
            ctx.strokeStyle = `rgba(186,230,253,${(0.34 * pointer.active * strength).toFixed(3)})`
            ctx.beginPath()
            ctx.moveTo(a.sx, a.sy)
            ctx.lineTo(b.sx, b.sy)
            ctx.stroke()
          }
        }
        ctx.restore()
      }

      // 3) 流星：偶尔划过，不喧宾夺主
      if (animate && now > nextMeteorAt) {
        spawnMeteor()
        nextMeteorAt = now + 2800 + Math.random() * 4200
      }
      if (meteors.length) {
        const next: Meteor[] = []
        for (const meteor of meteors) {
          meteor.life += dt
          meteor.x += (meteor.vx * dt) / 1000
          meteor.y += (meteor.vy * dt) / 1000
          const progress = meteor.life / meteor.maxLife
          if (progress < 1 && meteor.x > -80 && meteor.x < width + 80 && meteor.y < height + 80) {
            const fade = Math.sin(Math.min(1, progress) * Math.PI)
            const tailX = meteor.x - meteor.vx * 0.16
            const tailY = meteor.y - meteor.vy * 0.16
            const gradient = ctx.createLinearGradient(meteor.x, meteor.y, tailX, tailY)
            gradient.addColorStop(0, `rgba(224,242,254,${(0.85 * fade).toFixed(3)})`)
            gradient.addColorStop(1, 'rgba(125,211,252,0)')
            ctx.strokeStyle = gradient
            ctx.lineWidth = 1.6
            ctx.beginPath()
            ctx.moveTo(meteor.x, meteor.y)
            ctx.lineTo(tailX, tailY)
            ctx.stroke()
            next.push(meteor)
          }
        }
        meteors = next
      }
    }

    const tick = (now: number) => {
      const dt = Math.min(48, Math.max(8, now - lastFrame))
      lastFrame = now
      drawFrame(now, dt, true)
      raf = requestAnimationFrame(tick)
    }

    const onPointerMove = (event: PointerEvent) => {
      const rect = host.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      pointer.targetX = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
      pointer.targetY = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
      pointer.targetActive = 1
      if (reduceMotion) drawFrame(performance.now(), 16, false)
    }

    const onPointerLeave = () => {
      pointer.targetActive = 0
      if (reduceMotion) drawFrame(performance.now(), 16, false)
    }

    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerenter', onPointerMove)
    host.addEventListener('pointerleave', onPointerLeave)

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    observer?.observe(host)
    resize()

    if (!reduceMotion) {
      lastFrame = performance.now()
      raf = requestAnimationFrame(tick)
    }

    return () => {
      cancelAnimationFrame(raf)
      observer?.disconnect()
      host.removeEventListener('pointermove', onPointerMove)
      host.removeEventListener('pointerenter', onPointerMove)
      host.removeEventListener('pointerleave', onPointerLeave)
    }
  }, [])

  return <canvas ref={canvasRef} className="uga-hero-cosmos" aria-hidden="true" />
}
