window.__ModuleLoader__.load({
  id: 'dsh-token-optimizer',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// lib/client.js
var client_exports = {};
__export(client_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(client_exports);
var React2 = __toESM(require("react"), 1);

// lib/settings-page.js
var React = __toESM(require("react"), 1);

// lib/settings.js
var SETTINGS_ENTRY_ID = "dsh-token-optimizer";
var DEFAULT_THRESHOLD_RATIO = 0.625;
var DEFAULT_RETAIN_RATIO = 0.16;
function recordOf(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
}
function hasStoredThreshold(user) {
  const record = recordOf(user);
  return record !== void 0 && Object.hasOwn(record, "thresholdRatio");
}
function compactionValue(value) {
  const field = recordOf(value)?.compaction;
  return typeof field === "boolean" ? field : true;
}
function thresholdValue(value, fallback = DEFAULT_THRESHOLD_RATIO) {
  const field = recordOf(value)?.thresholdRatio;
  return typeof field === "number" && Number.isFinite(field) && field > 0 && field <= 1 ? field : fallback;
}
function thresholdError(text) {
  const trimmed = text.trim();
  if (trimmed === "")
    return "\u8BF7\u8F93\u5165 0 \u5230 1 \u4E4B\u95F4\u7684\u6570\u5B57";
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0 || value > 1)
    return "\u9608\u503C\u5FC5\u987B\u5927\u4E8E 0 \u4E14\u4E0D\u8D85\u8FC7 1";
  return void 0;
}
function parseThreshold(text) {
  const trimmed = text.trim();
  if (trimmed === "")
    return void 0;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 && value <= 1 ? value : void 0;
}
function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : void 0;
}
function retentionChoice(record, fallback) {
  const retainTokens = finiteNumber(record.retainTokens);
  if (retainTokens !== void 0)
    return { retainTokens };
  const retainRatio = finiteNumber(record.retainRatio);
  return retainRatio === void 0 ? fallback : { retainRatio };
}
function retentionThresholdError(settings, threshold) {
  const root = recordOf(settings);
  if (root === void 0)
    return void 0;
  const rootRetainTail = typeof root.retainTail === "boolean" ? root.retainTail : false;
  const rootRetention = retentionChoice(root, { retainRatio: DEFAULT_RETAIN_RATIO });
  if (rootRetainTail && rootRetention.retainRatio !== void 0 && rootRetention.retainRatio >= threshold) {
    return `\u5F53\u524D\u9AD8\u7EA7\u914D\u7F6E\u542F\u7528\u4E86\u4FDD\u7559\u5C3E\u90E8\uFF08retainTail\uFF09\uFF0C\u4FDD\u7559\u6BD4\u4F8B retainRatio\uFF08${rootRetention.retainRatio}\uFF09\u5FC5\u987B\u4F4E\u4E8E\u89E6\u53D1\u9608\u503C\uFF08${threshold}\uFF09\u3002\u8BF7\u63D0\u9AD8\u9608\u503C\uFF0C\u6216\u5148\u5728\u9AD8\u7EA7\u914D\u7F6E\u4E2D\u5173\u95ED retainTail\u3002`;
  }
  const policies = Array.isArray(root.modelPolicies) ? root.modelPolicies : [];
  for (const item of policies) {
    const policy = recordOf(item);
    if (policy === void 0)
      continue;
    const retainTail = typeof policy.retainTail === "boolean" ? policy.retainTail : rootRetainTail;
    if (!retainTail)
      continue;
    const policyThreshold = finiteNumber(policy.thresholdRatio) ?? threshold;
    const retention = retentionChoice(policy, rootRetention);
    if (retention.retainRatio === void 0 || retention.retainRatio < policyThreshold)
      continue;
    const provider = typeof policy.provider === "string" && policy.provider !== "" ? policy.provider : "\u672A\u77E5 provider";
    const model = typeof policy.model === "string" && policy.model !== "" ? policy.model : "\u672A\u77E5\u6A21\u578B";
    return `\u6A21\u578B\u7B56\u7565 ${provider}/${model} \u7684\u4FDD\u7559\u5C3E\u90E8\u6BD4\u4F8B retainRatio\uFF08${retention.retainRatio}\uFF09\u5FC5\u987B\u4F4E\u4E8E\u5176\u751F\u6548\u9608\u503C\uFF08${policyThreshold}\uFF09\u3002\u8BF7\u63D0\u9AD8\u9608\u503C\uFF0C\u6216\u8C03\u6574\u8BE5\u6A21\u578B\u7B56\u7565\u7684 retainTail / retainRatio / thresholdRatio\u3002`;
  }
  return void 0;
}
function draftFrom(value) {
  return {
    compaction: compactionValue(value),
    thresholdText: String(thresholdValue(value)),
    resetThreshold: false
  };
}
function planSettingsChanges(draft, current, user, base) {
  const ops = [];
  if (draft.compaction !== compactionValue(current)) {
    ops.push({ op: "set", path: ["compaction"], value: draft.compaction });
  }
  let error;
  let effectiveThreshold = thresholdValue(current);
  if (draft.resetThreshold) {
    effectiveThreshold = thresholdValue(base);
    if (hasStoredThreshold(user))
      ops.push({ op: "unset", path: ["thresholdRatio"] });
  } else {
    error = thresholdError(draft.thresholdText);
    if (error === void 0) {
      const next = parseThreshold(draft.thresholdText);
      if (next !== void 0)
        effectiveThreshold = next;
      if (next !== void 0 && next !== thresholdValue(current)) {
        ops.push({ op: "set", path: ["thresholdRatio"], value: next });
      }
    }
  }
  const retentionError = draft.compaction && error === void 0 ? retentionThresholdError(current, effectiveThreshold) : void 0;
  return {
    ops,
    invalid: error !== void 0 || retentionError !== void 0,
    dirty: ops.length > 0 || error !== void 0 || retentionError !== void 0,
    ...error === void 0 ? {} : { thresholdError: error },
    ...retentionError === void 0 ? {} : { retentionError }
  };
}

// lib/settings-page.js
var SETTINGS_CSS = `
.dsh-to-settings { display: flex; flex-direction: column; font-size: 13px; color: var(--dsw-alias-label-primary); }
.dsh-to-settings * { box-sizing: border-box; }
.dsh-to-field { display: flex; flex-direction: column; gap: 6px; padding: 12px 0; }
.dsh-to-field:first-of-type { padding-top: 0; }
.dsh-to-field + .dsh-to-field { border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-to-head { display: flex; align-items: center; gap: 8px; min-height: 24px; }
.dsh-to-label { flex: 1; min-width: 0; font-size: 13px; font-weight: 500; line-height: 1.5; color: var(--dsw-alias-label-primary); }
.dsh-to-badges { display: inline-flex; align-items: center; gap: 8px; flex: none; }
.dsh-to-badge { padding: 0 7px; border-radius: 999px; background: var(--dsw-alias-bg-layer-4); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.5; }
.dsh-to-reset { border: none; background: none; padding: 0; font: inherit; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dsh-to-reset:hover:not(:disabled) { color: var(--dsw-alias-label-primary); }
.dsh-to-reset:disabled { opacity: 0.5; cursor: default; }
.dsh-to-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.dsh-to-error { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); }
.dsh-to-input { width: 100%; height: 34px; padding: 0 12px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); font: inherit; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.dsh-to-input:focus-visible { outline: none; border-color: var(--dsw-alias-state-business-primary); }
.dsh-to-input:disabled { color: var(--dsw-alias-label-tertiary); cursor: default; }
.dsh-to-input[aria-invalid='true'] { border-color: var(--dsw-alias-state-error-primary); }
.dsh-to-switch { position: relative; flex: 0 0 auto; width: 36px; height: 20px; padding: 2px; border: 0; border-radius: 999px; background: var(--dsw-alias-border-l3); cursor: pointer; }
.dsh-to-switch[aria-checked='true'] { background: var(--dsw-alias-brand-primary); }
.dsh-to-switch:disabled { cursor: default; opacity: 0.5; }
.dsh-to-thumb { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-switch-thumb); transition: transform 120ms ease; }
.dsh-to-switch[aria-checked='true'] .dsh-to-thumb { background: var(--dsw-alias-label-primary-foreground); transform: translateX(16px); }
.dsh-to-footer { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-top: 16px; }
.dsh-to-status { flex: 1; min-width: 0; margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.dsh-to-save-error { margin: 12px 0 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-error); }
.dsh-to-save-note { margin: 12px 0 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.dsh-to-save { appearance: none; border: 1px solid transparent; border-radius: var(--dsw-radius-md); padding: 5px 14px; font: inherit; font-size: 13px; line-height: 1.5; cursor: pointer; background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-layer-3); }
.dsh-to-save:disabled { opacity: 0.4; cursor: default; }
.dsh-to-discard { appearance: none; border: 1px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); padding: 5px 12px; font: inherit; font-size: 13px; line-height: 1.5; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dsh-to-discard:disabled { opacity: 0.4; cursor: default; }
.dsh-to-reset:focus-visible, .dsh-to-save:focus-visible, .dsh-to-discard:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }
.dsh-to-switch:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .dsh-to-thumb { transition: none; } }
`;
function statusLine(text, role = "status") {
  return React.createElement("p", { className: "dsh-to-status", role }, text);
}
function SettingsPage(props) {
  const { form } = props;
  const subscribe = React.useCallback((listener) => form.subscribe(listener), [form]);
  const getSnapshot = React.useCallback(() => form.getSnapshot(), [form]);
  const snapshot = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [draft, setDraft] = React.useState(null);
  const [saving, setSaving] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [saved, setSaved] = React.useState(false);
  const baseline = React.useRef(void 0);
  const current = snapshot.value;
  const ready = snapshot.status === "ready" && current !== void 0;
  const writable = snapshot.writable;
  const activeDraft = draft ?? draftFrom(current);
  const plan = planSettingsChanges(activeDraft, current, snapshot.user, snapshot.base);
  const thresholdInvalid = plan.thresholdError !== void 0;
  const baseThreshold = thresholdValue(snapshot.base);
  const currentThreshold = thresholdValue(current);
  const parsedDraftThreshold = activeDraft.resetThreshold ? void 0 : parseThreshold(activeDraft.thresholdText);
  const thresholdWillOverride = currentThreshold !== baseThreshold && !activeDraft.resetThreshold;
  const draftThresholdDiffers = parsedDraftThreshold === void 0 ? activeDraft.thresholdText.trim() !== String(baseThreshold) : parsedDraftThreshold !== baseThreshold;
  const showReset = writable && !activeDraft.resetThreshold && (draft === null ? currentThreshold !== baseThreshold : draftThresholdDiffers);
  const editing = draft !== null;
  const blocked = !writable || saving;
  const beginEdit = (patch) => {
    setFailed(false);
    setSaved(false);
    if (draft === null) {
      baseline.current = snapshot.revision;
      setDraft({ ...draftFrom(current), ...patch });
    } else {
      setDraft({ ...draft, ...patch });
    }
  };
  const discard = () => {
    setDraft(null);
    baseline.current = void 0;
    setFailed(false);
    setSaved(false);
  };
  const save = () => {
    if (blocked || !plan.dirty || plan.invalid || plan.ops.length === 0)
      return;
    setSaving(true);
    setFailed(false);
    setSaved(false);
    void (async () => {
      try {
        const accepted = await form.mutate(plan.ops, baseline.current);
        if (accepted) {
          setDraft(null);
          baseline.current = void 0;
          setSaved(true);
        } else {
          baseline.current = form.getSnapshot().revision;
          setFailed(true);
        }
      } catch {
        baseline.current = form.getSnapshot().revision;
        setFailed(true);
      } finally {
        setSaving(false);
      }
    })();
  };
  if (props.view === "summary") {
    return React.createElement("span", null, "\u63D0\u524D\u538B\u7F29\u5F00\u5173\u4E0E\u89E6\u53D1\u9608\u503C");
  }
  if (!ready) {
    return React.createElement("div", { className: "dsh-to-settings" }, React.createElement("style", null, SETTINGS_CSS), snapshot.status === "unavailable" ? statusLine("\u8BBE\u7F6E\u6682\u4E0D\u53EF\u7528\u3002") : statusLine("\u6B63\u5728\u8BFB\u53D6\u8BBE\u7F6E\u2026"));
  }
  const switchDisabled = blocked;
  const inputDisabled = blocked;
  return React.createElement("div", { className: "dsh-to-settings", "data-dsh-token-optimizer": "settings" }, React.createElement("style", null, SETTINGS_CSS), !writable ? statusLine("\u5F53\u524D profile \u7684\u914D\u7F6E\u4E0D\u53EF\u5199\u3002") : null, React.createElement("div", { className: "dsh-to-field", "data-settings-field": "compaction" }, React.createElement("div", { className: "dsh-to-head" }, React.createElement("span", { className: "dsh-to-label", id: "dsh-to-compaction-label" }, "\u4E0A\u4E0B\u6587\u63D0\u524D\u538B\u7F29"), React.createElement("button", {
    type: "button",
    role: "switch",
    className: "dsh-to-switch",
    "aria-checked": activeDraft.compaction,
    "aria-labelledby": "dsh-to-compaction-label",
    "aria-describedby": "dsh-to-compaction-hint",
    disabled: switchDisabled,
    onClick: () => beginEdit({ compaction: !activeDraft.compaction })
  }, React.createElement("span", { className: "dsh-to-thumb" }))), React.createElement("p", { className: "dsh-to-hint", id: "dsh-to-compaction-hint" }, "\u5F00\u542F\u540E\uFF0C\u672C\u63D2\u4EF6\u5728\u4E0A\u4E0B\u6587\u8FBE\u5230\u9608\u503C\u65F6\u63D0\u524D\u538B\u7F29\u3002\u5173\u95ED\u53EA\u505C\u7528\u672C\u63D2\u4EF6\u7684\u63D0\u524D\u538B\u7F29\uFF0C\u5DE5\u5177\u7ED3\u679C\u538B\u7F29\u3001Spill \u4E0E retrieve_spill \u4ECD\u7167\u5E38\u5DE5\u4F5C\uFF1BDSH \u81EA\u5E26\u7684 90% \u515C\u5E95\u538B\u7F29\u4ECD\u4F1A\u751F\u6548\u3002")), React.createElement("div", { className: "dsh-to-field", "data-settings-field": "threshold" }, React.createElement("div", { className: "dsh-to-head" }, React.createElement("label", { className: "dsh-to-label", htmlFor: "dsh-to-threshold" }, "\u89E6\u53D1\u9608\u503C"), React.createElement("span", { className: "dsh-to-badges" }, thresholdWillOverride ? React.createElement("span", { className: "dsh-to-badge" }, "\u5DF2\u8986\u76D6") : null, showReset ? React.createElement("button", {
    type: "button",
    className: "dsh-to-reset",
    disabled: blocked,
    onClick: () => beginEdit({ thresholdText: String(baseThreshold), resetThreshold: true })
  }, "\u6062\u590D\u9ED8\u8BA4") : null)), React.createElement("input", {
    id: "dsh-to-threshold",
    type: "number",
    inputMode: "decimal",
    step: "any",
    max: "1",
    className: "dsh-to-input",
    value: activeDraft.thresholdText,
    disabled: inputDisabled,
    "aria-invalid": thresholdInvalid,
    "aria-describedby": thresholdInvalid ? "dsh-to-threshold-error" : "dsh-to-threshold-hint",
    onChange: (event) => {
      beginEdit({ thresholdText: event.target.value, resetThreshold: false });
    }
  }), thresholdInvalid ? React.createElement("p", { className: "dsh-to-error", id: "dsh-to-threshold-error", role: "alert" }, plan.thresholdError) : null, React.createElement("p", { className: "dsh-to-hint", id: "dsh-to-threshold-hint" }, "\u4E0A\u4E0B\u6587\u5360\u7528\u8FBE\u5230\u8BE5\u6BD4\u4F8B\u65F6\u63D0\u524D\u538B\u7F29\u3002\u9ED8\u8BA4 0.625\uFF0862.5%\uFF09\uFF0C\u6709\u6548\u8303\u56F4 (0, 1]\uFF1B\u8BBE\u7F6E\u8FC7\u9AD8\u53EF\u80FD\u53D7\u6A21\u578B\u4E0A\u4E0B\u6587\u7A97\u53E3\u548C headroom \u9650\u5236\u3002")), plan.retentionError !== void 0 ? React.createElement("p", { className: "dsh-to-save-error", role: "alert" }, plan.retentionError) : null, failed ? React.createElement("p", { className: "dsh-to-save-error", role: "alert" }, "\u4FDD\u5B58\u5931\u8D25\uFF1A\u8BBE\u7F6E\u672A\u5199\u5165\uFF0C\u8BF7\u91CD\u8BD5\u3002") : null, saved ? React.createElement("p", { className: "dsh-to-save-note", role: "status" }, "\u5DF2\u4FDD\u5B58") : null, React.createElement("div", { className: "dsh-to-footer" }, React.createElement("button", {
    type: "button",
    className: "dsh-to-save",
    disabled: blocked || !plan.dirty || plan.invalid || plan.ops.length === 0,
    onClick: save
  }, saving ? "\u4FDD\u5B58\u4E2D\u2026" : "\u4FDD\u5B58"), editing && plan.dirty ? React.createElement("button", { type: "button", className: "dsh-to-discard", disabled: saving, onClick: discard }, "\u653E\u5F03\u4FEE\u6539") : null));
}

// lib/client.js
var inject = ["slots"];
function integer(value) {
  return Math.max(0, Math.round(value)).toLocaleString();
}
function Metric({ label, value, title }) {
  const accessible = title === void 0 ? `${label}\uFF1A${value}` : `${label}\uFF1A${value}\u3002${title}`;
  return React2.createElement("span", {
    ...title === void 0 ? {} : { title },
    "aria-label": accessible,
    style: {
      display: "inline-flex",
      alignItems: "baseline",
      gap: 4,
      whiteSpace: "nowrap"
    }
  }, React2.createElement("span", { style: { color: "var(--dsw-alias-label-tertiary)", fontSize: 11 } }, label), React2.createElement("strong", { style: { color: "var(--dsw-alias-label-secondary)", fontSize: 11, fontWeight: 600 } }, value));
}
function TokenOptimizerDashboard(props) {
  const projected = props.useProjection("tokenOptimizer");
  const values = {
    optimizer: projected ?? {
      originalChars: 0,
      retainedChars: 0,
      savedChars: 0,
      savedTokens: 0,
      compressedResults: 0,
      spilledResults: 0,
      compactionCount: 0,
      compactedTokens: 0
    },
    fallback: projected === void 0
  };
  const savedTokens = values.optimizer.savedTokens + values.optimizer.compactedTokens;
  const suffix = values.fallback ? " (\u7B49\u5F85\u4F1A\u8BDD\u6295\u5F71)" : "";
  return React2.createElement("div", {
    "data-dsh-token-optimizer": "dashboard",
    title: "Token \u8282\u7701\u3001\u538B\u7F29\u4E0E Spill \u7EDF\u8BA1",
    style: {
      boxSizing: "border-box",
      flex: "1 1 0",
      minWidth: 0,
      maxWidth: "var(--dsh-composer-card-max-width)",
      padding: "0 4px",
      display: "flex",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: "4px 12px",
      lineHeight: "18px"
    }
  }, React2.createElement(Metric, {
    label: "Token \u8282\u7701",
    value: `~${integer(savedTokens)}${suffix}`,
    title: `\u5408\u8BA1\u8282\u7701\uFF08\u4F30\u7B97\uFF09\uFF1A\u5DE5\u5177\u7ED3\u679C\u538B\u7F29 ~${integer(values.optimizer.savedTokens)} + \u4E0A\u4E0B\u6587\u538B\u7F29 ${integer(values.optimizer.compactedTokens)}\u3002`
  }), React2.createElement(Metric, {
    label: "\u538B\u7F29",
    value: `${integer(values.optimizer.compressedResults)} \u6B21`,
    title: "\u7ECF\u8FC7\u6709\u635F\u538B\u7F29\u7684\u5DE5\u5177\u7ED3\u679C\u6570\uFF0C\u5305\u542B Spill\u3002"
  }), values.optimizer.spilledResults > 0 ? React2.createElement(Metric, {
    label: "Spill",
    value: `${integer(values.optimizer.spilledResults)} \u6B21`,
    title: "\u8FDB\u5165\u5927\u7ED3\u679C\u9884\u89C8\u5E76\u5199\u5165\u53EF\u6062\u590D\u5F52\u6863\u7684\u6B21\u6570\u3002"
  }) : null);
}
function registerSettingsPage(ctx) {
  ctx.inject(["configForms", "slots"], (settingsCtx) => {
    const configForms = settingsCtx.configForms;
    const slots = settingsCtx.slots;
    const form = configForms.get(SETTINGS_ENTRY_ID);
    settingsCtx.effect(() => configForms.whileServed([SETTINGS_ENTRY_ID], () => slots.inject("plugins.bundle.config", () => slots.register({ name: "plugins.bundle.config", key: SETTINGS_ENTRY_ID }, (slotProps) => React2.createElement(SettingsPage, { view: slotProps.view, form })))), "dsh-token-optimizer: compaction settings page");
  });
}
function apply(ctx) {
  ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
    name: "conversation.composer.dock",
    id: "dsh-token-optimizer",
    order: 20
  }, TokenOptimizerDashboard));
  registerSettingsPage(ctx);
}

    return module.exports;
  },
});
