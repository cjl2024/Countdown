/**
 * BackgroundGlow —— 首页/全局背景的 3 个缓慢径向渐变光斑。
 * 纯 CSS transform + opacity 动画（周期 24–30s），pointer-events: none，位于内容与玻璃之后；
 * 系统 prefers-reduced-motion 或设置 reduceMotion 时停止位移动画（见 glass-tokens.css）。
 */
export function BackgroundGlow() {
  return (
    <div className="bg-glow" aria-hidden="true">
      <span className="bg-glow__blob bg-glow__blob--a" />
      <span className="bg-glow__blob bg-glow__blob--b" />
      <span className="bg-glow__blob bg-glow__blob--c" />
    </div>
  )
}

export default BackgroundGlow
