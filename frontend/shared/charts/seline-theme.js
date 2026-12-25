/**
 * Seline Editorial Analytics theme and dual PDF palettes for Apache ECharts (SVG renderer).
 * Strict local typography ("Be Vietnam Pro") and zero AI-slop gradients/rainbows.
 */

export const CHART_FONT_FAMILY =
  '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export const SELINE_PALETTE = [
  "#2563eb", // Royal Blue (primary metric / spend)
  "#10b981", // Emerald (results / messages / focus)
  "#6366f1", // Indigo (secondary / comparison)
  "#0ea5e9", // Sky Blue (CTR / engagement)
  "#f59e0b", // Amber Warn
  "#f43f5e", // Rose Error
  "#94a3b8"  // Slate Muted (other / remainder)
];

export const CLASSIC_PDF_PALETTE = [
  "#1e293b", // Slate 800 (spend)
  "#1a9e52", // WIFIM Classic Green (messages / efficiency)
  "#147a3e", // WIFIM Dark Green
  "#52796f", // Muted Sage
  "#d97706", // Amber Warn
  "#cbd5e1"  // Slate Muted
];

export const SELINE_COLORS = {
  soot: "#2563eb",
  cyan: "#0ea5e9",
  cyanEdge: "#0284c7",
  skyWash: "#dbeafe",
  warmGray: "#475569",
  ashGray: "#94a3b8",
  stoneBorder: "#e2e8f0",
  stoneMuted: "#cbd5e1",
  stoneCanvas: "#f8fafc",
  ink: "#1e293b",
  white: "#ffffff",
  ok: "#059669",
  warn: "#d97706",
  err: "#e11d48",
  indigo: "#6366f1"
};

export const CLASSIC_PDF_COLORS = {
  soot: "#1c1917",
  primary: "#1a9e52",
  dark: "#147a3e",
  stripe: "#e8f5ee",
  sage: "#52796f",
  warn: "#b45309",
  muted: "#d6d3d1"
};

export function getPaletteByKey(paletteKey = "seline") {
  return paletteKey === "classic" ? CLASSIC_PDF_PALETTE : SELINE_PALETTE;
}

function normalizeAxis(axis, isYAxis = false) {
  if (!axis) return axis;
  const applyOne = (ax) => {
    const isCategory = ax.type === "category";
    const defaultSplitShow = !isCategory && isYAxis;
    return {
      ...ax,
      axisLine: {
        show: isCategory,
        lineStyle: { color: "#e2e8f0", width: 1 },
        ...(ax.axisLine || {})
      },
      axisTick: {
        show: false,
        ...(ax.axisTick || {})
      },
      axisLabel: {
        fontFamily: CHART_FONT_FAMILY,
        color: "#475569",
        fontSize: 12,
        ...(ax.axisLabel || {})
      },
      nameTextStyle: {
        fontFamily: CHART_FONT_FAMILY,
        color: "#475569",
        fontSize: 12,
        ...(ax.nameTextStyle || {})
      },
      splitLine: {
        show: ax.splitLine?.show ?? defaultSplitShow,
        lineStyle: {
          color: "#e2e8f0",
          type: "dashed",
          width: 1,
          ...(ax.splitLine?.lineStyle || {})
        },
        ...(ax.splitLine || {})
      }
    };
  };
  return Array.isArray(axis) ? axis.map(applyOne) : applyOne(axis);
}

function applyFontToSeries(series) {
  if (!Array.isArray(series)) return series;
  return series.map((s) => {
    if (!s || typeof s !== "object") return s;
    const next = { ...s };
    if (next.label) {
      next.label = {
        fontFamily: CHART_FONT_FAMILY,
        ...next.label
      };
    }
    return next;
  });
}

/**
 * Applies Seline (or Classic WIFIM PDF) visual theme to an ECharts option object without mutating it.
 */
export function applyBaseChartTheme(option = {}, paletteKey = "seline") {
  const palette = getPaletteByKey(paletteKey);
  const src = option || {};

  const themed = {
    ...src,
    color: Array.isArray(src.color) && src.color.length > 0 ? [...src.color] : [...palette],
    backgroundColor: src.backgroundColor ?? "transparent",
    textStyle: {
      fontFamily: CHART_FONT_FAMILY,
      color: "#1e293b",
      fontSize: 13,
      ...(src.textStyle || {})
    }
  };

  if (src.title) {
    const normalizeTitle = (t) => ({
      ...t,
      textStyle: {
        fontFamily: CHART_FONT_FAMILY,
        color: "#1e293b",
        ...(t.textStyle || {})
      },
      subtextStyle: {
        fontFamily: CHART_FONT_FAMILY,
        color: "#475569",
        ...(t.subtextStyle || {})
      }
    });
    themed.title = Array.isArray(src.title)
      ? src.title.map(normalizeTitle)
      : normalizeTitle(src.title);
  }

  if (src.legend !== undefined) {
    if (src.legend && typeof src.legend === "object") {
      themed.legend = {
        itemWidth: 10,
        itemHeight: 10,
        itemGap: 14,
        ...src.legend,
        textStyle: {
          fontFamily: CHART_FONT_FAMILY,
          color: "#334155",
          fontSize: 13,
          ...(src.legend.textStyle || {})
        }
      };
    }
  }

  if (src.tooltip !== undefined) {
    if (src.tooltip && typeof src.tooltip === "object") {
      themed.tooltip = {
        confine: true,
        backgroundColor: "#ffffff",
        borderColor: "#e2e8f0",
        borderWidth: 1,
        padding: [8, 12],
        extraCssText:
          "box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06); border-radius: 8px; font-variant-numeric: tabular-nums;",
        ...src.tooltip,
        textStyle: {
          fontFamily: CHART_FONT_FAMILY,
          color: "#1e293b",
          fontSize: 13,
          ...(src.tooltip.textStyle || {})
        }
      };
    }
  } else {
    themed.tooltip = {
      trigger: "axis",
      confine: true,
      backgroundColor: "#ffffff",
      borderColor: "#e2e8f0",
      borderWidth: 1,
      padding: [8, 12],
      extraCssText:
        "box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06); border-radius: 8px; font-variant-numeric: tabular-nums;",
      textStyle: {
        fontFamily: CHART_FONT_FAMILY,
        color: "#1e293b",
        fontSize: 13
      }
    };
  }

  if (src.xAxis) {
    themed.xAxis = normalizeAxis(src.xAxis, false);
  }
  if (src.yAxis) {
    themed.yAxis = normalizeAxis(src.yAxis, true);
  }
  if (src.series) {
    themed.series = applyFontToSeries(src.series);
  }

  return themed;
}
