/**
 * History API clean-URL router with dynamic params (:id), query parsing, and module CSS/lifecycle management.
 */

function normalizePathname(rawPathname) {
  let p = String(rawPathname || "/").trim();
  if (!p.startsWith("/")) p = `/${p}`;
  if (p.length > 1) {
    p = p.replace(/\/+$/, "");
  }
  if (p === "/" || p === "") {
    return "/dashboard";
  }
  return p;
}

export function parseUrl(rawUrl) {
  const input = String(rawUrl || "/").trim();
  let pathPart = input;
  let searchPart = "";

  if (/^https?:\/\//i.test(input)) {
    try {
      const u = new URL(input);
      pathPart = u.pathname;
      searchPart = u.search;
    } catch (_) {
      pathPart = "/";
    }
  } else {
    const qIdx = input.indexOf("?");
    if (qIdx >= 0) {
      pathPart = input.slice(0, qIdx);
      searchPart = input.slice(qIdx);
    }
    const hIdx = pathPart.indexOf("#");
    if (hIdx >= 0) {
      pathPart = pathPart.slice(0, hIdx);
    }
  }

  const pathname = normalizePathname(pathPart);
  const query = {};
  if (searchPart) {
    const sp = new URLSearchParams(searchPart.startsWith("?") ? searchPart.slice(1) : searchPart);
    for (const [k, v] of sp.entries()) {
      query[k] = v;
    }
  }
  return { pathname, query };
}

export function matchRoutePattern(pattern, pathname) {
  const normPattern = normalizePathname(pattern);
  const normPath = normalizePathname(pathname);

  const patParts = normPattern.split("/").filter(Boolean);
  const pathParts = normPath.split("/").filter(Boolean);

  if (patParts.length !== pathParts.length) {
    return null;
  }

  const params = {};
  for (let i = 0; i < patParts.length; i++) {
    const patSeg = patParts[i];
    const pathSeg = pathParts[i];
    if (patSeg.startsWith(":")) {
      const key = patSeg.slice(1);
      params[key] = decodeURIComponent(pathSeg);
    } else if (patSeg !== pathSeg) {
      return null;
    }
  }
  return params;
}

function ensureModuleCss(cssUrl) {
  if (!cssUrl || typeof document === "undefined") return;
  const existing = document.querySelector(`link[data-module-css="${cssUrl}"]`);
  if (existing) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = cssUrl;
  link.setAttribute("data-module-css", cssUrl);
  document.head.appendChild(link);
}

export function createRouter({ routes = [], outletEl, onRouteChange } = {}) {
  let currentRoute = null;
  let currentModule = null;
  let popHandler = null;
  let navToken = 0;

  function resolveRoute(pathname) {
    for (const r of routes) {
      const params = matchRoutePattern(r.pattern, pathname);
      if (params !== null) {
        return { route: r, params };
      }
    }
    return null;
  }

  async function mountUrl(rawUrl) {
    const token = ++navToken;
    const { pathname, query } = parseUrl(rawUrl);
    let matched = resolveRoute(pathname);
    if (!matched && routes.length > 0) {
      matched = { route: routes[0], params: {} };
    }
    if (!matched) return null;

    const { route, params } = matched;
    const nextModule = route.module || (typeof route.load === "function" ? await route.load() : null);
    if (token !== navToken) return null;

    if (currentModule && typeof currentModule.unmount === "function") {
      try {
        currentModule.unmount();
      } catch (err) {
        console.error("Module unmount error:", err);
      }
    }

    if (nextModule?.cssUrl) {
      ensureModuleCss(nextModule.cssUrl);
    }

    if (outletEl) {
      outletEl.innerHTML = "";
    }

    const ctx = {
      pattern: route.pattern,
      pathname,
      params,
      query,
      navigate
    };

    currentModule = nextModule;
    currentRoute = {
      pattern: route.pattern,
      pathname,
      params,
      query,
      moduleId: nextModule?.id || ""
    };

    if (nextModule && typeof nextModule.mount === "function") {
      await nextModule.mount(outletEl, ctx);
    }

    if (typeof onRouteChange === "function") {
      onRouteChange(currentRoute);
    }
    return currentRoute;
  }

  async function navigate(url, { replace = false } = {}) {
    const { pathname, query } = parseUrl(url);
    const qs = new URLSearchParams(query).toString();
    const normalizedUrl = qs ? `${pathname}?${qs}` : pathname;

    if (typeof window !== "undefined" && window.history) {
      if (replace) {
        window.history.replaceState({}, "", normalizedUrl);
      } else {
        const currentFull = `${window.location.pathname}${window.location.search}`;
        if (currentFull !== normalizedUrl) {
          window.history.pushState({}, "", normalizedUrl);
        }
      }
    }
    return mountUrl(normalizedUrl);
  }

  function start() {
    if (typeof window !== "undefined") {
      if (popHandler) {
        window.removeEventListener("popstate", popHandler);
      }
      popHandler = () => {
        mountUrl(`${window.location.pathname}${window.location.search}`);
      };
      window.addEventListener("popstate", popHandler);

      const initialUrl = `${window.location.pathname}${window.location.search}`;
      const replaceRoot = window.location.pathname === "/";
      return navigate(initialUrl, { replace: replaceRoot });
    }
    return mountUrl("/dashboard");
  }

  function getCurrentRoute() {
    return currentRoute ? { ...currentRoute } : null;
  }

  return {
    navigate,
    start,
    getCurrentRoute
  };
}
