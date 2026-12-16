"use client";
import { useMemo } from "react";
import { BarElement, CategoryScale, Chart as ChartJS, Filler, Legend, LineElement, LinearScale, PointElement, Tooltip, type ChartOptions } from "chart.js";
import { Bar, Line } from "react-chartjs-2";
import { useChartTheme } from "@/components/charts/Charts";

ChartJS.register(CategoryScale, LinearScale, BarElement, LineElement, PointElement, Filler, Tooltip, Legend);

/** Series slots in fixed order (validated palette): 1 = active/primary, 2 = idle, 3 = break. Never cycled. */
export type Slot = 1 | 2 | 3;
type Series = { label: string; data: (number | null)[]; slot: Slot };

const baseTooltip = (t: NonNullable<ReturnType<typeof useChartTheme>>) => ({
  backgroundColor: t.tooltip, titleColor: t.tooltipFg, bodyColor: t.tooltipFg, footerColor: t.tooltipFg, padding: 10, cornerRadius: 8,
  titleFont: { family: t.font }, bodyFont: { family: t.font }, footerFont: { family: t.font, weight: "normal" as const }, usePointStyle: true, boxPadding: 4
});

/** Stacked bars (e.g. active / idle / break hours per day). `format` renders a value for tooltips and the axis. */
export function StackedBars({ labels, series, format, height = 280, ariaLabel }: { labels: string[]; series: Series[]; format: (v: number) => string; height?: number; ariaLabel: string }) {
  const t = useChartTheme();
  const color = (s: Slot) => (t ? [t.c1, t.c2, t.c3][s - 1] : "");
  const data = useMemo(() => ({
    labels,
    datasets: t ? series.map((s, i) => ({
      label: s.label, data: s.data, backgroundColor: color(s.slot), stack: "s", maxBarThickness: 30,
      // 2px surface edge between stacked segments; only the top segment gets rounded corners.
      borderColor: t.surface, borderWidth: i ? { top: 0, bottom: 2, left: 0, right: 0 } : 0, borderSkipped: false as const,
      borderRadius: i === series.length - 1 ? { topLeft: 4, topRight: 4, bottomLeft: 0, bottomRight: 0 } : 0
    })) : []
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [labels, series, t]);
  const options = useMemo<ChartOptions<"bar">>(() => !t ? {} : ({
    responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: series.length > 1, position: "top", align: "end", labels: { color: t.fg, usePointStyle: true, pointStyle: "circle", boxWidth: 8, boxHeight: 8, font: { family: t.font, size: 12 } } },
      tooltip: { ...baseTooltip(t), callbacks: {
        label: ctx => ` ${ctx.dataset.label}: ${format(ctx.parsed.y || 0)}`,
        footer: items => series.length > 1 ? `Total: ${format(items.reduce((a, i) => a + (i.parsed.y || 0), 0))}` : ""
      } }
    },
    scales: {
      x: { stacked: true, grid: { display: false }, border: { color: t.line }, ticks: { color: t.muted, font: { family: t.font, size: 11 }, maxRotation: 0, autoSkipPadding: 8 } },
      y: { stacked: true, beginAtZero: true, grid: { color: t.line }, border: { display: false }, ticks: { color: t.muted, font: { family: t.font, size: 11 }, maxTicksLimit: 6, callback: v => format(Number(v)) } }
    }
  }), [t, series.length, format]);
  if (!t) return <div style={{ height }} />;
  return <div style={{ height }}><Bar data={data} options={options} role="img" aria-label={ariaLabel} /></div>;
}

/** Trend lines (e.g. attendance % and active share), optional dashed target. */
export function TrendLines({ labels, series, format, max, target, height = 260, ariaLabel }:
  { labels: string[]; series: Series[]; format: (v: number) => string; max?: number; target?: { value: number; label: string }; height?: number; ariaLabel: string }) {
  const t = useChartTheme();
  const data = useMemo(() => ({
    labels,
    datasets: t ? [
      ...series.map(s => {
        const c = [t.c1, t.c2, t.c3][s.slot - 1];
        return { label: s.label, data: s.data, borderColor: c, backgroundColor: c, borderWidth: 2, tension: 0.3, spanGaps: true,
          pointRadius: labels.length > 20 ? 0 : 4, pointHoverRadius: 5, pointBorderColor: t.surface, pointBorderWidth: 2 };
      }),
      ...(target ? [{ label: target.label, data: labels.map(() => target.value), borderColor: t.muted, borderDash: [4, 4], borderWidth: 1, pointRadius: 0, pointHoverRadius: 0, fill: false }] : [])
    ] : []
  }), [labels, series, target, t]);
  const options = useMemo<ChartOptions<"line">>(() => !t ? {} : ({
    responsive: true, maintainAspectRatio: false, animation: { duration: 250 }, interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { position: "top", align: "end", labels: { color: t.fg, usePointStyle: true, pointStyle: "circle", boxWidth: 8, boxHeight: 8, font: { family: t.font, size: 12 } } },
      tooltip: { ...baseTooltip(t), callbacks: { label: ctx => ctx.parsed.y == null ? ` ${ctx.dataset.label}: —` : ` ${ctx.dataset.label}: ${format(ctx.parsed.y)}` } }
    },
    scales: {
      x: { grid: { display: false }, border: { color: t.line }, ticks: { color: t.muted, font: { family: t.font, size: 11 }, maxRotation: 0, autoSkipPadding: 10 } },
      y: { beginAtZero: true, ...(max ? { max } : {}), grid: { color: t.line }, border: { display: false }, ticks: { color: t.muted, font: { family: t.font, size: 11 }, maxTicksLimit: 6, callback: v => format(Number(v)) } }
    }
  }), [t, format, max]);
  if (!t) return <div style={{ height }} />;
  return <div style={{ height }}><Line data={data} options={options} role="img" aria-label={ariaLabel} /></div>;
}
