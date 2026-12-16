"use client";
import { useMemo } from "react";
import { BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Tooltip, type ChartOptions } from "chart.js";
import { Bar } from "react-chartjs-2";
import { cssVar, useTheme } from "@/lib/theme";
import { fmtDur } from "@/lib/format";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

/**
 * Chart colours come from theme tokens (--chart-1/2, validated for each theme's surface), so the
 * charts re-colour when the light/dark toggle changes. Canvas can't read CSS variables, hence cssVar().
 */
export function useChartTheme() {
  const theme = useTheme();
  return useMemo(() => {
    if (typeof window === "undefined") return null;
    return {
      theme, c1: cssVar("--chart-1"), c2: cssVar("--chart-2"), c3: cssVar("--chart-3"), surface: cssVar("--surface"), line: cssVar("--line"),
      fg: cssVar("--fg"), muted: cssVar("--subtle"), tooltip: cssVar("--tooltip"), tooltipFg: cssVar("--tooltip-fg"),
      font: getComputedStyle(document.body).fontFamily
    };
  }, [theme]);
}

const toMin = (s: number) => Math.round(s / 6) / 10;

type Point = { label: string; active: number; idle: number };

/** Stacked active/idle minutes per hour (single day) or per day (range). */
export function ActivityChart({ series, hourly, height = 288 }: { series: Point[]; hourly: boolean; height?: number }) {
  const t = useChartTheme();
  const data = useMemo(() => ({
    labels: series.map(s => s.label),
    datasets: t ? [
      { label: "Active", data: series.map(s => toMin(s.active)), backgroundColor: t.c1, stack: "s", maxBarThickness: 28, borderRadius: 0 },
      // 2px surface-coloured bottom edge on the upper segment separates the two stacked fills.
      { label: "Idle", data: series.map(s => toMin(s.idle)), backgroundColor: t.c2, stack: "s", maxBarThickness: 28,
        borderColor: t.surface, borderWidth: { top: 0, bottom: 2, left: 0, right: 0 }, borderSkipped: false as const,
        borderRadius: { topLeft: 4, topRight: 4, bottomLeft: 0, bottomRight: 0 } }
    ] : []
  }), [series, t]);

  const options = useMemo<ChartOptions<"bar">>(() => !t ? {} : ({
    responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { position: "top", align: "end", labels: { color: t.fg, usePointStyle: true, pointStyle: "circle", boxWidth: 8, boxHeight: 8, font: { family: t.font, size: 12 } } },
      tooltip: {
        backgroundColor: t.tooltip, titleColor: t.tooltipFg, bodyColor: t.tooltipFg, footerColor: t.tooltipFg, padding: 10, cornerRadius: 8,
        titleFont: { family: t.font }, bodyFont: { family: t.font }, footerFont: { family: t.font, weight: "normal" }, usePointStyle: true, boxPadding: 4,
        callbacks: {
          title: items => hourly ? `${items[0].label} – ${String((Number(items[0].label.slice(0, 2)) + 1) % 24).padStart(2, "0")}:00` : items[0].label,
          label: ctx => ` ${ctx.dataset.label}: ${fmtDur((ctx.parsed.y || 0) * 60)}`,
          footer: items => `Total: ${fmtDur(items.reduce((a, i) => a + (i.parsed.y || 0), 0) * 60)}`
        }
      }
    },
    scales: {
      x: { stacked: true, grid: { display: false }, border: { color: t.line },
        ticks: { color: t.muted, font: { family: t.font, size: 11 }, maxRotation: 0, autoSkip: !hourly, ...(hourly ? { callback: (_v, i) => (i % 3 === 0 ? series[i]?.label : "") } : {}) } },
      y: { stacked: true, beginAtZero: true, grid: { color: t.line }, border: { display: false },
        ticks: { color: t.muted, font: { family: t.font, size: 11 }, callback: v => `${v}m`, maxTicksLimit: 6 } }
    }
  }), [t, hourly, series]);

  if (!t) return <div style={{ height }} />;
  return <div style={{ height }}><Bar data={data} options={options} aria-label="Active and idle minutes" role="img" /></div>;
}

/** Horizontal bars: active time today per employee (one series, so one colour and no legend). */
export function TeamChart({ rows }: { rows: { name: string; activeSeconds: number }[] }) {
  const t = useChartTheme();
  const sorted = useMemo(() => [...rows].sort((a, b) => b.activeSeconds - a.activeSeconds).slice(0, 12), [rows]);
  const data = useMemo(() => ({
    labels: sorted.map(r => r.name),
    datasets: t ? [{ label: "Active today", data: sorted.map(r => toMin(r.activeSeconds) / 60), backgroundColor: t.c1, borderRadius: 4, borderSkipped: "start" as const, maxBarThickness: 18 }] : []
  }), [sorted, t]);
  const options = useMemo<ChartOptions<"bar">>(() => !t ? {} : ({
    indexAxis: "y", responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
    plugins: {
      legend: { display: false },
      tooltip: { backgroundColor: t.tooltip, titleColor: t.tooltipFg, bodyColor: t.tooltipFg, padding: 10, cornerRadius: 8, displayColors: false,
        titleFont: { family: t.font }, bodyFont: { family: t.font },
        callbacks: { label: ctx => `Active: ${fmtDur((ctx.parsed.x || 0) * 3600)}` } }
    },
    scales: {
      x: { beginAtZero: true, grid: { color: t.line }, border: { display: false }, ticks: { color: t.muted, font: { family: t.font, size: 11 }, callback: v => `${v}h`, maxTicksLimit: 6 } },
      y: { grid: { display: false }, border: { color: t.line }, ticks: { color: t.fg, font: { family: t.font, size: 12 } } }
    }
  }), [t]);
  if (!t) return <div className="h-64" />;
  return <div style={{ height: Math.max(160, sorted.length * 34 + 40) }}><Bar data={data} options={options} aria-label="Active time today per employee" role="img" /></div>;
}
