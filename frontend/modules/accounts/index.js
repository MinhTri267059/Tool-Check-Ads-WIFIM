/**
 * Route Module: /accounts — Ads Account Pool, Project <-> Account mapping, connection test, and Cookie/EAAG renewal.
 */

import { testAccountConnection } from "../../core/api.js";
import {
  openAddAccountModal,
  openAddProjectModal,
  openRenewCookieModal,
  showToast
} from "../../core/modals.js";
import { store } from "../../core/store.js";
import { renderAccountsView } from "./view.js";

let mountedEl = null;
let routeCtx = null;
let unsubscribe = null;
let clickHandler = null;
let changeHandler = null;
const testingAccountIds = new Set();

function render() {
  if (!mountedEl) return;
  const state = store.getState();
  mountedEl.innerHTML = renderAccountsView({
    accounts: state.accounts || [],
    projects: state.projects || [],
    testingAccountIds
  });
}

async function handleTestAccountConnection(accId) {
  const state = store.getState();
  const acc = (state.accounts || []).find((a) => a.id === accId);
  if (!acc || testingAccountIds.has(accId)) return;

  testingAccountIds.add(accId);
  render();

  try {
    const data = await testAccountConnection({
      accountId: acc.id,
      authMethod: acc.authMethod,
      credential: acc.rawCredential || acc.cookiePreview || "",
      accessToken: acc.accessToken || ""
    });

    store.setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) =>
        a.id === accId
          ? {
              ...a,
              status: data.ok ? "active" : "expired",
              health: data.ok ? "healthy" : "cookie_expired",
              accessToken: data.refreshedToken || a.accessToken,
              lastChecked: data.verifiedAt || "Vừa xong"
            }
          : a
      )
    }));
    store.persist();
    showToast(
      data.message || `Đã kiểm tra phiên tài khoản ${acc.name}.`,
      data.ok ? "ok" : "warn"
    );
  } catch (err) {
    showToast(
      `Không thể kiểm tra kết nối tài khoản ${acc.name}: ${err?.message || "Lỗi kết nối"}.`,
      "err"
    );
  } finally {
    testingAccountIds.delete(accId);
    render();
  }
}

function handleDeleteAccount(accId) {
  const state = store.getState();
  const linkedProjects = (state.projects || []).filter((p) => p.accountId === accId);
  if (linkedProjects.length > 0) {
    const names = linkedProjects.map((p) => p.name).join(", ");
    showToast(
      `Không thể xóa: tài khoản đang nối với dự án "${names}". Hãy đổi tài khoản hoặc xóa dự án trước.`,
      "warn"
    );
    return;
  }

  const target = (state.accounts || []).find((a) => a.id === accId);
  store.setState((prev) => ({
    ...prev,
    accounts: prev.accounts.filter((a) => a.id !== accId)
  }));
  store.persist();
  showToast(`Đã xóa tài khoản Ads "${target ? target.name : accId}" khỏi kho quản lý.`, "ok");
}

function handleDeleteProject(projId) {
  const proj = store.getProjectById(projId);
  store.setState((prev) => ({
    ...prev,
    projects: prev.projects.filter((p) => p.id !== projId)
  }));
  store.persist();
  showToast(`Đã xóa dự án "${proj ? proj.name : projId}".`, "ok");
}

function handleChangeProjectAccount(projId, newAccountId) {
  const state = store.getState();
  const proj = (state.projects || []).find((p) => p.id === projId);
  const acc = (state.accounts || []).find((a) => a.id === newAccountId);
  if (!proj || !newAccountId) return;

  store.setState((prev) => ({
    ...prev,
    projects: prev.projects.map((p) => (p.id === projId ? { ...p, accountId: newAccountId } : p))
  }));
  store.persist();
  showToast(`Đã nối dự án ${proj.name} với tài khoản ${acc ? acc.name : newAccountId}.`, "ok");
}

export default {
  id: "accounts",
  cssUrl: "/frontend/modules/accounts/style.css",

  mount(outletEl, ctx) {
    mountedEl = outletEl;
    routeCtx = ctx;

    render();
    unsubscribe = store.subscribe(() => render());

    clickHandler = (e) => {
      const btn = e.target.closest("[data-acc-action]");
      if (!btn || btn.tagName === "SELECT") return;
      const action = btn.getAttribute("data-acc-action");
      const accId = btn.getAttribute("data-account-id") || "";
      const projId = btn.getAttribute("data-project-id") || "";

      switch (action) {
        case "open-add-account":
          openAddAccountModal();
          break;
        case "open-add-project":
          openAddProjectModal();
          break;
        case "create-project-with-account":
          openAddProjectModal(accId);
          break;
        case "test-connection":
          handleTestAccountConnection(accId);
          break;
        case "renew-cookie":
          openRenewCookieModal(accId);
          break;
        case "delete-account":
          handleDeleteAccount(accId);
          break;
        case "delete-project":
          handleDeleteProject(projId);
          break;
        case "open-project":
          if (projId) {
            store.setCurrentProjectId(projId);
            routeCtx?.navigate?.(`/projects/${encodeURIComponent(projId)}`);
          }
          break;
        case "open-reports":
          if (projId) {
            store.setCurrentProjectId(projId);
            routeCtx?.navigate?.(`/reports?projectId=${encodeURIComponent(projId)}`);
          }
          break;
        default:
          break;
      }
    };

    changeHandler = (e) => {
      const sel = e.target.closest('select[data-acc-action="change-project-account"]');
      if (!sel) return;
      const projId = sel.getAttribute("data-project-id") || "";
      handleChangeProjectAccount(projId, sel.value);
    };

    outletEl.addEventListener("click", clickHandler);
    outletEl.addEventListener("change", changeHandler);
  },

  unmount() {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    if (mountedEl && clickHandler) {
      mountedEl.removeEventListener("click", clickHandler);
    }
    if (mountedEl && changeHandler) {
      mountedEl.removeEventListener("change", changeHandler);
    }
    mountedEl = null;
    routeCtx = null;
    clickHandler = null;
    changeHandler = null;
  }
};
