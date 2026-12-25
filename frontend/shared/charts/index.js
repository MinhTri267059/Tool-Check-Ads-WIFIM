/**
 * Unified Apache ECharts SVG adapter for both interactive browser charts and synchronous SSR PDF SVGs.
 */

import * as echarts from "../../vendor/echarts.esm.min.js";
import { applyBaseChartTheme } from "./seline-theme.js";

/**
 * Mount an interactive ECharts SVG instance into a DOM container with automatic ResizeObserver cleanup.
 */
export function mountChart(containerEl, option, { onClick, palette = "seline" } = {}) {
  if (!containerEl) {
    return {
      instance: null,
      update() {},
      dispose() {}
    };
  }

  const instance = echarts.init(containerEl, null, { renderer: "svg" });
  const themed = applyBaseChartTheme(option, palette === "classic" ? "classic" : "seline");
  instance.setOption(themed, true);

  if (typeof onClick === "function") {
    instance.on("click", onClick);
  }

  let resizeObserver = null;
  let winResizeHandler = null;

  const safeResize = () => {
    try {
      if (!instance.isDisposed()) {
        instance.resize();
      }
    } catch (_) {
      // Ignore resize after teardown
    }
  };

  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(() => safeResize());
    resizeObserver.observe(containerEl);
  } else if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    winResizeHandler = () => safeResize();
    window.addEventListener("resize", winResizeHandler);
  }

  return {
    instance,
    update(newOpt, opts = {}) {
      if (instance.isDisposed()) return;
      const nextPalette = opts.palette || palette;
      const nextThemed = applyBaseChartTheme(
        newOpt,
        nextPalette === "classic" ? "classic" : "seline"
      );
      instance.setOption(nextThemed, true);
    },
    dispose() {
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (winResizeHandler && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
        window.removeEventListener("resize", winResizeHandler);
        winResizeHandler = null;
      }
      if (!instance.isDisposed()) {
        instance.dispose();
      }
    }
  };
}

/**
 * Synchronously render an ECharts option to a pure vector <svg> string via SSR mode (for PDF A4 / Batch ZIP / Node).
 */
export function renderChartSvg(option, { width = 520, height = 220, palette = "modern" } = {}) {
  const paletteKey = palette === "classic" ? "classic" : "seline";
  const chart = echarts.init(null, null, {
    renderer: "svg",
    ssr: true,
    width: Math.max(120, Number(width) || 520),
    height: Math.max(100, Number(height) || 220)
  });

  try {
    const themed = applyBaseChartTheme(option, paletteKey);
    chart.setOption({
      animation: false,
      ...themed
    });
    return chart.renderToSVGString();
  } finally {
    if (!chart.isDisposed()) {
      chart.dispose();
    }
  }
}
