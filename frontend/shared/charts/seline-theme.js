/**
 * Seline Editorial Analytics theme and dual PDF palettes for Apache ECharts (SVG renderer).
 * Strict local typography ("Be Vietnam Pro") and zero AI-slop gradients/rainbows.
 */

export const CHART_FONT_FAMILY =
  '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export const SELINE_PALETTE = [
  "#1c1917", // Soot (primary metric / spend)
  "#3ba6f1", // Cyan Signal (results / messages / focus)
  "#78716c", // Warm Gray (neutral / comparison)
  "#0f766e", // Calm Signal OK
  "#b45309", // Calm Signal Warn
  "#be123c", // Calm Signal Error
  "#d6d3d1"  // Stone Muted (other / remainder)
];

export const CLASSIC_PDF_PALETTE = [
  "#1c1917", // Soot (spend)
  "#1a9e52", // WIFIM Classic Green (messages / efficiency)
  "#147a3e", // WIFIM Dark Green
  "#52796f", // Muted Sage
  "#b45309", // Amber Warn
  "#d6d3d1"  // Stone Muted
];

export const SELINE_COLORS = {
  soot: "#1c1917",
  cyan: "#3ba6f1",
  cyanEdge: "#3398e1",
  skyWash: "#c1e1f7",
  warmGray: "#78716c",
  ashGray: "#a8a29e",
  stoneBorder: "#e8e6e5",
  stoneMuted: "#d6d3d1",
  stoneCanvas: "#fafaf9",
  ink: "#0c0a09",
  white: "#ffffff",
  ok: "#0f766e",
  warn: "#b45309",
  err: "#be123c"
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
        lineStyle: { color: "#e8e6e5", width: 1 },
        ...(ax.axisLine || {})
      },
      axisTick: {
        show: false,
        ...(ax.axisTick || {})
      },
      axisLabel: {
        fontFamily: CHART_FONT_FAMILY,
        color: "#78716c",
        fontSize: 11,
        ...(ax.axisLabel || {})
      },
      nameTextStyle: {
        fontFamily: CHART_FONT_FAMILY,
        color: "#78716c",
        fontSize: 11,
        ...(ax.nameTextStyle || {})
      },
      splitLine: {
        show: ax.splitLine?.show ?? defaultSplitShow,
        lineStyle: {
          color: "#e8e6e5",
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
      color: "#0c0a09",
      fontSize: 12,
      ...(src.textStyle || {})
    }
  };

  if (src.title) {
    const normalizeTitle = (t) => ({
      ...t,
      textStyle: {
        fontFamily: CHART_FONT_FAMILY,
        color: "#0c0a09",
        ...(t.textStyle || {})
      },
      subtextStyle: {
        fontFamily: CHART_FONT_FAMILY,
        color: "#78716c",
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
          color: "#78716c",
          fontSize: 12,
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
        borderColor: "#e8e6e5",
        borderWidth: 1,
        padding: [8, 12],
        extraCssText:
          "box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06); border-radius: 8px; font-variant-numeric: tabular-nums;",
        ...src.tooltip,
        textStyle: {
          fontFamily: CHART_FONT_FAMILY,
          color: "#0c0a09",
          fontSize: 12.5,
          ...(src.tooltip.textStyle || {})
        }
      };
    }
  } else {
    themed.tooltip = {
      trigger: "axis",
      confine: true,
      backgroundColor: "#ffffff",
      borderColor: "#e8e6e5",
      borderWidth: 1,
      padding: [8, 12],
      extraCssText:
        "box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06); border-radius: 8px; font-variant-numeric: tabular-nums;",
      textStyle: {
        fontFamily: CHART_FONT_FAMILY,
        color: "#0c0a09",
        fontSize: 12.5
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
