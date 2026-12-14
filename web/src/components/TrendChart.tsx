import { useState } from "react"
import type { TrendPoint } from "../types"

type TrendChartProps = {
  data: TrendPoint[]
  days: 7 | 30
}

export function TrendChart({ data, days }: TrendChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  if (data.length === 0) {
    return (
      <div className="empty-state" style={{ padding: 24 }}>
        <p className="empty-title">暂无趋势数据</p>
        <p className="empty-desc" style={{ marginBottom: 0 }}>
          产生续火执行记录后，这里将按北京时间展示每日送达统计。
        </p>
      </div>
    )
  }

  const maxTotal = Math.max(
    1,
    ...data.map(d => d.success + d.failed + d.unknown + d.skipped + d.cancelled),
  )

  const width = Math.max(560, data.length * (days === 30 ? 22 : 68))
  const height = 210
  const padLeft = 36
  const padRight = 12
  const padTop = 16
  const padBottom = 32
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom
  const slotW = plotW / data.length
  const barW = Math.max(8, Math.min(28, slotW * 0.56))

  const activePoint = hoverIdx !== null ? data[hoverIdx] : data[data.length - 1]

  return (
    <div>
      {activePoint ? (
        <div
          className="banner banner-info tabular"
          style={{ marginBottom: 12, padding: "10px 14px", fontSize: 13 }}
        >
          <div>
            <strong>{activePoint.day}</strong> · 确认{" "}
            <strong style={{ color: "var(--ok)" }}>{activePoint.success}</strong> · 失败{" "}
            <strong style={{ color: "var(--danger)" }}>{activePoint.failed}</strong> · 未确认{" "}
            <strong style={{ color: "var(--warn)" }}>{activePoint.unknown}</strong> · 跳过{" "}
            {activePoint.skipped} · 取消 {activePoint.cancelled}
          </div>
          <div>
            确认率：
            <strong>
              {activePoint.successRate === null
                ? "无有效发送"
                : `${Math.round(activePoint.successRate * 100)}%`}
            </strong>
          </div>
        </div>
      ) : null}

      <div className="chart-box">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height={height}
          role="img"
          aria-label={`近 ${days} 天续火结果柱状图`}
          style={{ minWidth: days === 30 ? 640 : 420, display: "block" }}
        >
          {[0, 0.5, 1].map(ratio => {
            const y = padTop + plotH * (1 - ratio)
            const val = Math.round(maxTotal * ratio)
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="var(--border)"
                  strokeDasharray={ratio === 0 ? undefined : "3 3"}
                />
                <text
                  x={padLeft - 6}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--ink-muted)"
                  fontSize="11"
                >
                  {val}
                </text>
              </g>
            )
          })}

          {data.map((d, i) => {
            const cx = padLeft + i * slotW + slotW / 2
            const x = cx - barW / 2
            const segs = [
              { key: "success", val: d.success, color: "var(--ok)" },
              { key: "unknown", val: d.unknown, color: "var(--warn)" },
              { key: "failed", val: d.failed, color: "var(--danger)" },
              { key: "other", val: d.skipped + d.cancelled, color: "var(--border-strong)" },
            ]
            let yCursor = padTop + plotH
            const showLabel = days === 7 || i % 5 === 0 || i === data.length - 1

            return (
              <g
                key={d.day}
                onMouseEnter={() => setHoverIdx(i)}
                onFocus={() => setHoverIdx(i)}
                tabIndex={0}
                style={{ cursor: "pointer" }}
              >
                <rect
                  x={padLeft + i * slotW}
                  y={padTop}
                  width={slotW}
                  height={plotH}
                  fill={hoverIdx === i ? "var(--accent-soft)" : "transparent"}
                  rx={4}
                />
                {segs.map(seg => {
                  if (seg.val <= 0) return null
                  const h = (seg.val / maxTotal) * plotH
                  yCursor -= h
                  return (
                    <rect
                      key={seg.key}
                      x={x}
                      y={yCursor}
                      width={barW}
                      height={Math.max(1.5, h)}
                      fill={seg.color}
                      rx={2}
                    />
                  )
                })}
                {showLabel ? (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    fill="var(--ink-muted)"
                    fontSize="11"
                  >
                    {d.day.slice(5)}
                  </text>
                ) : null}
              </g>
            )
          })}
        </svg>
      </div>

      <div className="chart-legend">
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: "var(--ok)" }} />
          已获确认
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: "var(--warn)" }} />
          未确认回执
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: "var(--danger)" }} />
          发送失败
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: "var(--border-strong)" }} />
          跳过 / 取消
        </span>
      </div>
    </div>
  )
}
