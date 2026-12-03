/**
 * Fritz!Box Mesh Topology Card  –  v1.1.0
 *
 * A custom Lovelace card that visualises the Fritz!Box mesh network as a
 * hierarchical tree diagram:
 *
 *   ┌──────────┐        Clients
 *   │ Fritz!Box│ ────── ≡ Laptop (WiFi 5 GHz → 867 Mbit/s)
 *   │  7590 AX │ ────── ≡ Desktop (LAN → 1 Gbit/s)
 *   └──────────┘
 *        │
 *    ....│ WiFi
 *   ┌──────────┐        Clients
 *   │ Repeater │ ────── ≡ Phone (WiFi 2.4 GHz → 144 Mbit/s)
 *   └──────────┘
 *
 * Visual conventions:
 *   Solid green line  = LAN connection
 *   Dashed green line = WiFi connection
 *   Reduced opacity   = device is disconnected
 *
 * Card YAML configuration:
 *   type: custom:fritzmesh-card
 *   entity: sensor.fritzmesh_topology   # required – the FritzMeshTopologySensor
 *   title: Fritz!Box Mesh               # optional; omit to use default title,
 *                                       # set to "" to hide the header entirely
 *   hide_offline_nodes: true            # optional; hide repeaters with
 *                                       # disconnected uplinks
 *
 * Data flow:
 *   Home Assistant state machine
 *     → set hass()          (called on every HA state update)
 *       → _render()         (only if topology attributes changed)
 *         → _masterPanel()  (left sticky panel: router icon + device info)
 *         → _masterSection() (direct clients of the master)
 *         → _slaveSection()  (one section per repeater + its clients)
 *         → _clientRow()     (individual device rows with speed/band label)
 */
 
 /**
 * Fritz!Box Mesh Topology Card  –  v1.9.6
 */

const CARD_VERSION = "1.9.6";

console.info("[fritzmesh-card] script executing, version", CARD_VERSION,
  "| already defined:", !!customElements.get("fritzmesh-card"));

const ICON = {
  router: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M20.2 5.9l.8-.8C19.6 3.7 17.9 3 16 3s-3.6.7-4.8 1.8l.8.8C13 4.6
    14.4 4 16 4s3 .6 4.2 1.9zM19.4 6.7c-.9-.9-2.1-1.4-3.4-1.4s-2.5.5-3.4
    1.4l.8.8C14.1 6.8 15 6.4 16 6.4s1.9.4 2.6 1.1l.8-.8zM19
    13h-2V9h-2v4H4c-1.1 0-2 .9-2 2v4c0 1.1.9 2 2 2h15c1.1 0 2-.9
    2-2v-4c0-1.1-.9-2-2-2zm0 6H4v-4h15v4zM6 17.5C6 18.3 5.3 19 4.5
    19S3 18.3 3 17.5 3.7 16 4.5 16 6 16.7 6 17.5z"/>
  </svg>`,

  ap: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 3C6.95 3 3.15 5.85 2 9.7L3.72 10C4.73 6.79 8.1 4.5 12
    4.5c3.9 0 7.27 2.29 8.28 5.5L22 9.7C20.85 5.85 17.05 3 12 3zm0
    4c-2.44 0-4.44 1.46-5.2 3.5L8.6 11c.6-1.39 1.99-2.38 3.4-2.38s2.8.99
    3.4 2.38l1.8-.5C16.44 8.46 14.44 7 12 7zm0 4c-1.1 0-2 .9-2 2s.9 2 2
    2 2-.9 2-2-.9-2-2-2zm0 5c-.55 0-1 .45-1 1v4h2v-4c0-.55-.45-1-1-1z"/>
  </svg>`,

  wifi: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M1 9l2 2c4.97-4.97 13.03-4.97 18 0l2-2C16.93 2.93 7.08 2.93
    1 9zm8 8l3 3 3-3c-1.65-1.66-4.34-1.66-6 0zm-4-4l2 2c2.76-2.76 7.24-2.76
    10 0l2-2C15.14 9.14 8.87 9.14 5 13z"/>
  </svg>`,

  lan: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M8 3H5L2 7l3 4h3l1.5 2H9c-1.1 0-2 .9-2 2v4c0 1.1.9 2 2
    2h6c1.1 0 2-.9 2-2v-4c0-1.1-.9-2-2-2h-1.5L15 11h3l3-4-3-4h-3l-3
    4v.17L10 8.83V8l-2-5zm1 10h6v4H9v-4z"/>
  </svg>`,

  unknown: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M11 18h2v-2h-2v2zm1-16C6.48 2 2 6.48 2 12s4.48 10 10
    10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8
    8-8 8 3.59 8 8-3.59 8-8 8zm0-14c-2.21 0-4 1.79-4 4h2c0-1.1.9-2
    2-2s2 .9 2 2c0 2-3 1.75-3 5h2c0-2.25 3-2.5 3-5 0-2.21-1.79-4-4-4z"/>
  </svg>`,

  transfer: `<svg viewBox="0 0 24 24" fill="currentColor">
    <path d="M7 6h10l-3.5-3.5 1.4-1.4L21.8 8l-6.9 6.9-1.4-1.4L17 10H7V6zm10
    8H7l3.5 3.5-1.4 1.4L2.2 12l6.9-6.9 1.4 1.4L7 10h10v4z"/>
  </svg>`,
};

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const HEX_COLOR_RE = /^#([0-9a-fA-F]{6})$/;

function sanitizeHexColor(value, fallback) {
  const v = String(value ?? "").trim();
  return HEX_COLOR_RE.test(v) ? v : fallback;
}

function hexToRgba(hex, alpha) {
  const clean = sanitizeHexColor(hex, "#000000").slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function sanitizeFontScale(value, fallback = 100) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(80, Math.min(140, Math.round(n)));
}

function fmtSpeed(kbps) {
  if (!kbps || kbps <= 0) return null;
  if (kbps >= 1_000_000) return `${(kbps / 1_000_000).toFixed(1)} Gbit/s`;
  if (kbps >= 1_000)     return `${Math.round(kbps / 1_000)} Mbit/s`;
  return `${kbps} kbit/s`;
}

function getBand(ifaceName) {
  if (!ifaceName) return null;
  const u = ifaceName.toUpperCase();
  if (u.includes("5G"))                          return "5 GHz";
  if (u.includes("2G") || u.startsWith("AP:2"))  return "2,4 GHz";
  if (u.startsWith("LAN") || u.startsWith("ETH")) return "LAN";
  return null;
}

function connLabel(c) {
  if (c.connection_type === "WLAN") {
    const band = getBand(c.interface_name) ?? "WiFi";
    const spd  = fmtSpeed(c.cur_rx_kbps || c.max_rx_kbps);
    return spd ? `${band} → ${spd}` : band;
  }
  const spd = fmtSpeed(c.max_rx_kbps || c.cur_rx_kbps);
  return spd ? `LAN → ${spd}` : "LAN";
}

const clientSort = (a, b) => {
  if (a.connection_state !== b.connection_state)
    return a.connection_state === "CONNECTED" ? -1 : 1;
  return (a.name || a.mac || "").localeCompare(b.name || b.mac || "");
};

class FritzMeshCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config  = null;
    this._hass = null;
    this._lastKey = "";
    this._sizeMode = "";
    this._resizeObserver = null;
  }

  static getStubConfig() {
    return { entity: "sensor.fritz_box_mesh_192_168_178_1_topology" };
  }

  static getConfigElement() {
    return document.createElement("fritzmesh-card-editor");
  }

  connectedCallback() {
    if (!this.shadowRoot.innerHTML) {
      this.shadowRoot.innerHTML = `<style>${STYLES}</style><ha-card></ha-card>`;
    }
    this._ensureResizeObserver();
    this._updateSizeMode(this.clientWidth);
  }

  disconnectedCallback() {
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  setConfig(config) {
    if (!config?.entity) {
      const msg = `fritzmesh-card: \`entity\` is missing or empty. Received config: ${JSON.stringify(config)}`;
      console.error(msg);
      throw new Error(msg);
    }
    const rawNameInfoDisplay = config.name_info_display ?? "mesh_node";
    const nameInfoDisplay = rawNameInfoDisplay === "none" ? "mesh_node" : rawNameInfoDisplay;
    if (!["mesh_node", "connection_state"].includes(nameInfoDisplay)) {
      throw new Error("fritzmesh-card: name_info_display must be 'mesh_node' or 'connection_state'");
    }
    const nodeSort = config.node_sort ?? "default";
    if (!["default", "name", "ip", "mac"].includes(nodeSort)) {
      throw new Error("fritzmesh-card: node_sort must be 'default', 'name', 'ip', or 'mac'");
    }
    const transferMetricMode = config.transfer_metric_mode ?? "aggregate";
    if (!["aggregate", "uplink", "max_single", "average"].includes(transferMetricMode)) {
      throw new Error("fritzmesh-card: transfer_metric_mode must be 'aggregate', 'uplink', 'max_single', or 'average'");
    }
    const hideOfflineNodes = config.hide_offline_nodes === true;
    this._config = {
      ...config,
      url_template: config.url_template ?? "http://{ip}",
      name_info_display: nameInfoDisplay,
      node_sort: nodeSort,
      transfer_metric_mode: transferMetricMode,
      hide_offline_nodes: hideOfflineNodes,
      line_color: sanitizeHexColor(config.line_color, "#4caf50"),
      accent_color: sanitizeHexColor(config.accent_color, "#1976d2"),
      text_dim_color: sanitizeHexColor(config.text_dim_color, "#888888"),
      master_panel_start_color: sanitizeHexColor(config.master_panel_start_color, "#1565c0"),
      master_panel_end_color: sanitizeHexColor(config.master_panel_end_color, "#1e88e5"),
      font_scale: sanitizeFontScale(config.font_scale, 100),
    };

    this._lastKey = "";
    if (this._hass) {
      const state = this._hass?.states?.[this._config.entity];
      this._render(state);
    }
  }

  set hass(hass) {
    if (!this._config) return;
    this._hass = hass;

    const state = hass?.states?.[this._config.entity];
    const key   = JSON.stringify(state?.attributes);
    if (key === this._lastKey) return;

    this._lastKey = key;
    try {
      this._render(state);
    } catch (e) {
      console.error("fritzmesh-card render error:", e);
      this._setHTML("Fritz!Box Mesh Topology", `
        <div class="msg warn">
          ${ICON.unknown}
          <span>Render error: <code>${esc(String(e))}</code></span>
        </div>`);
    }
  }

  getCardSize() {
    const nodes   = this._lastKey ? (JSON.parse(this._lastKey)?.mesh_nodes ?? []) : [];
    const clients = nodes.reduce((s, n) => s + (n.clients?.length ?? 0), 0);
    return Math.max(4, Math.ceil((nodes.length * 3 + clients) / 4));
  }

  getGridOptions() {
    return {
      columns: 9,
      rows: 3,
      min_columns: 4,
      max_columns: 12,
      min_rows: 2,
      max_rows: 8,
    };
  }

  _render(state) {
    const title = this._config.title !== undefined
      ? this._config.title
      : "Fritz!Box Mesh Topology";

    if (!state || state.state === "unavailable") {
      this._setHTML(title, `
        <div class="msg warn">
          ${ICON.unknown}
          Entity <code>${esc(this._config.entity)}</code> is unavailable.
        </div>`);
      return;
    }

    const attrs      = state.attributes ?? {};
    const nodes      = attrs.mesh_nodes ?? [];
    const unassigned = attrs.unassigned_clients ?? [];
    const host       = attrs.host ?? "";

    if (!nodes.length) {
      this._setHTML(title,
        `<div class="msg">No topology data yet — waiting for first coordinator update.</div>`);
      return;
    }

    const master = nodes.find((n) => n.role === "master") ?? nodes[0];
    let slaves = this._sortSlaveNodes(nodes.filter((n) => n !== master));
    if (this._config.hide_offline_nodes) {
      slaves = slaves.filter((node) => this._isNodeOnline(node));
    }
    const slaveTree = this._buildSlaveTree(master, slaves);

    this._setHTML(title, `
      <div class="layout">
        ${this._masterPanel(master, host)}
        <div class="tree">
          ${this._masterSection(master)}
          ${slaveTree}
          ${!this._config.hide_offline_nodes && unassigned.length ? this._unassignedSection(unassigned) : ""}
        </div>
      </div>`);
  }

  _masterPanel(node, host) {
    const nodeRates = this._nodeRateLabel(node);
    return `
      <div class="master-panel">
        <div class="mp-icon">${ICON.router}</div>
        <div class="mp-name">${esc(node?.name ?? "Fritz!Box")}</div>
        ${node?.model    ? `<div class="mp-model">${esc(node.model)}</div>` : ""}
        ${host           ? `<div class="mp-ip">${esc(host)}</div>` : ""}
        ${node?.firmware ? `<div class="mp-fw">FW ${esc(node.firmware)}</div>` : ""}
        ${nodeRates ? `<div class="mp-rate">${ICON.transfer}<span>${esc(nodeRates)}</span></div>` : ""}
        <div class="mp-badge">HEIMNETZ</div>
      </div>`;
  }

  _masterSection(node) {
    const clients = this._sortClients(this._visibleClients([...(node?.clients ?? [])]));
    return `
      <div class="section">
        <div class="section-row">
          <span class="row-label">Clients</span>
        </div>
        <div class="clients">
          ${clients.length
            ? clients.map((c) => this._clientRow(c)).join("")
            : '<div class="no-clients">No direct clients</div>'}
        </div>
      </div>`;
  }

  _slaveSection(node, childSections = "", parentName = "") {
    const clients  = this._sortClients(this._visibleClients([...(node?.clients ?? [])]));
    const nodeRates = this._nodeRateLabel(node);
    const linkType = node.parent_link_type || "LAN";
    const isWifi   = linkType === "WLAN";
    const isSwitch = String(node.role || "").toLowerCase() === "switch";
    const badgeText = isSwitch ? "SWITCH" : (isWifi ? "WIFI REPEATER" : "REPEATER");
    const linkText = parentName
      ? `${isWifi ? "WiFi" : "LAN"} ↳ ${parentName}`
      : (isWifi ? "WiFi" : "LAN");

    return `
      <div class="section">
        <div class="section-row">
          <div class="h-line ${isWifi ? "wifi" : "lan"}"></div>
          <span class="row-label ${isWifi ? "wifi-label" : "lan-label"}">${esc(linkText)}</span>
          <div class="slave-card">
            <div class="sc-icon ${isWifi ? "sc-wifi" : "sc-lan"}">${ICON.ap}</div>
            <div class="sc-info">
              <div class="sc-name">${esc(node.name)}</div>
              ${node.model ? `<div class="sc-model">${esc(node.model)}</div>` : ""}
              ${nodeRates ? `<div class="sc-rate">${ICON.transfer}<span>${esc(nodeRates)}</span></div>` : ""}
              <div class="sc-badge">${badgeText}</div>
            </div>
          </div>
        </div>
        <div class="clients slave-clients">
          ${clients.length
            ? clients.map((c) => this._clientRow(c)).join("")
            : '<div class="no-clients">No clients</div>'}
        </div>
        ${childSections ? `<div class="children">${childSections}</div>` : ""}
      </div>`;
  }

  _buildSlaveTree(master, slaves) {
    const byUid = new Map();
    const childrenByParent = new Map();
    const masterUid = String(master?.uid || "");

    for (const node of slaves) {
      const uid = String(node?.uid || "");
      if (!uid) continue;
      byUid.set(uid, node);
    }

    const pushChild = (parentUid, node) => {
      if (!childrenByParent.has(parentUid)) childrenByParent.set(parentUid, []);
      childrenByParent.get(parentUid).push(node);
    };

    for (const node of slaves) {
      const parentUidRaw = String(node?.parent_uid || "");
      const parentUid = parentUidRaw && byUid.has(parentUidRaw) ? parentUidRaw : masterUid;
      pushChild(parentUid, node);
    }

    for (const [parentUid, nodes] of childrenByParent.entries()) {
      childrenByParent.set(parentUid, this._sortSlaveNodes(nodes));
    }

    const visited = new Set();
    const renderChildren = (parentUid, parentName = "") => {
      const children = childrenByParent.get(parentUid) || [];
      return children.map((node) => {
        const uid = String(node?.uid || "");
        if (!uid || visited.has(uid)) return "";
        visited.add(uid);
        return this._slaveSection(node, renderChildren(uid, node.name || ""), parentName);
      }).join("");
    };

    return renderChildren(masterUid, "");
  }

  _unassignedSection(clients) {
    return `
      <div class="section">
        <div class="section-row">
          <div class="h-line lan"></div>
          <span class="row-label">?</span>
          <div class="slave-card unassigned">
            <div class="sc-icon">${ICON.unknown}</div>
            <div class="sc-info">
              <div class="sc-name">Unassigned</div>
              <div class="sc-badge">UNKNOWN</div>
            </div>
          </div>
        </div>
        <div class="clients">
          ${this._sortClients([...clients]).map((c) => this._clientRow(c)).join("")}
        </div>
      </div>`;
  }

  _clientRow(client) {
    const on    = client.connection_state === "CONNECTED";
    const wifi  = client.connection_type  === "WLAN";
    const label = connLabel(client);
    const name  = client.name || client.mac || "?";
    const ip = client.ip || "";
    const entityId = this._resolveMoreInfoEntityId(client);

    return `
      <div class="client-row${on ? "" : " off"}">
        <div class="cl-line ${wifi ? "wifi" : "lan"}"></div>
        <span class="cl-label">${esc(label)}</span>
        <span class="cl-icon">${wifi ? ICON.wifi : ICON.lan}</span>
        <button
          type="button"
          class="cl-name client-action"
          data-click-source="name"
          data-entity-id="${encodeURIComponent(entityId)}"
          data-ip="${encodeURIComponent(ip)}"
        >${esc(name)}</button>
        ${ip
          ? `<button
              type="button"
              class="cl-ip client-action"
              data-click-source="ip"
              data-entity-id="${encodeURIComponent(entityId)}"
              data-ip="${encodeURIComponent(ip)}"
            >${esc(ip)}</button>`
          : ""
        }
      </div>`;
  }
  _setHTML(title, body) {
    const cfgStyles = this._configStyles();
    this.shadowRoot.innerHTML = `
      <style>${STYLES}${cfgStyles}</style>
      <ha-card>
        ${title ? `<div class="card-header">${esc(title)}</div>` : ""}
        <div class="card-body">${body}</div>
      </ha-card>`;
    this._updateSizeMode(this.clientWidth);
    this._wireClientActions();
  }

  _wireClientActions() {
    const actionEls = this.shadowRoot.querySelectorAll(".client-action");
    actionEls.forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        this._handleClientAction(el);
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          this._handleClientAction(el);
        }
      });
    });
  }

  _handleClientAction(el) {
    const source = el.dataset.clickSource || "name";
    const entityId = decodeURIComponent(el.dataset.entityId || "");
    const ip = decodeURIComponent(el.dataset.ip || "");

    if (source === "ip") {
      this._openClientUrl(ip);
      return;
    }
    this._openMoreInfo(entityId);
  }

  _openMoreInfo(entityId) {
    if (!entityId) {
      console.warn("[fritzmesh-card] no mapped HA entity_id found for more-info click");
      return;
    }
    this.dispatchEvent(new CustomEvent("hass-more-info", {
      bubbles: true,
      composed: true,
      detail: { entityId },
    }));
  }

  _openClientUrl(ip) {
    if (!ip) return;
    const url = this._buildClientUrl(ip);
    if (!url) return;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  _buildClientUrl(ip) {
    const template = this._config?.url_template || "http://{ip}";
    let url = template.includes("{ip}") ? template.replaceAll("{ip}", ip) : `${template}${ip}`;
    if (!/^https?:\/\//i.test(url)) {
      url = `http://${url}`;
    }
    return url;
  }

  _resolveMoreInfoEntityId(client) {
    const mode = this._config?.name_info_display ?? "mesh_node";
    if (mode === "connection_state") {
      return client.ha_entity_connected_id || client.ha_entity_id || "";
    }
    return client.ha_entity_mesh_node_id || client.ha_entity_id || client.ha_entity_connected_id || "";
  }

  _nodeRateLabel(node) {
    if (!node) return "";
    const mode = this._config?.transfer_metric_mode ?? "aggregate";
    const clients = Array.isArray(node.clients) ? node.clients : [];

    let txKbps = 0;
    let rxKbps = 0;
    let labelPrefix = "";

    if (mode === "uplink") {
      txKbps = node.parent_cur_tx_kbps || 0;
      rxKbps = node.parent_cur_rx_kbps || 0;
      labelPrefix = "Uplink ";
    } else if (mode === "max_single") {
      txKbps = clients.reduce((m, c) => Math.max(m, c?.cur_tx_kbps || 0), 0);
      rxKbps = clients.reduce((m, c) => Math.max(m, c?.cur_rx_kbps || 0), 0);
      labelPrefix = "Max ";
    } else if (mode === "average") {
      const count = clients.length || 0;
      if (count > 0) {
        txKbps = Math.round(
          clients.reduce((s, c) => s + Math.max(0, c?.cur_tx_kbps || 0), 0) / count
        );
        rxKbps = Math.round(
          clients.reduce((s, c) => s + Math.max(0, c?.cur_rx_kbps || 0), 0) / count
        );
      }
      labelPrefix = "Avg ";
    } else {
      txKbps = node.clients_cur_tx_kbps_total || node.parent_cur_tx_kbps || 0;
      rxKbps = node.clients_cur_rx_kbps_total || node.parent_cur_rx_kbps || 0;
      labelPrefix = "Agg ";
    }

    const tx = fmtSpeed(txKbps);
    const rx = fmtSpeed(rxKbps);
    if (!tx && !rx) return "";
    if (tx && rx) return `${labelPrefix}TX ${tx} / RX ${rx}`;
    return tx ? `${labelPrefix}TX ${tx}` : `${labelPrefix}RX ${rx}`;
  }

  _sortSlaveNodes(nodes) {
    const mode = this._config?.node_sort ?? "default";
    if (mode === "default") return nodes;
    const sorted = [...nodes];
    if (mode === "name") {
      sorted.sort((a, b) => this._compareName(a?.name, b?.name));
      return sorted;
    }
    if (mode === "mac") {
      sorted.sort((a, b) => this._compareMac(a?.mac, b?.mac) || this._compareName(a?.name, b?.name));
      return sorted;
    }
    if (mode === "ip") {
      sorted.sort((a, b) => this._compareIp(a?.ip, b?.ip) || this._compareMac(a?.mac, b?.mac) || this._compareName(a?.name, b?.name));
      return sorted;
    }
    return nodes;
  }

  _isNodeOnline(node) {
    if (!node) return false;
    if (node.role === "master") return true;
    const linkState = String(node.parent_link_state || "").toUpperCase();
    if (!linkState) return true;
    return linkState === "CONNECTED";
  }

  _visibleClients(clients) {
    if (!this._config?.hide_offline_nodes) return clients;
    return clients.filter((client) => String(client?.connection_state || "").toUpperCase() === "CONNECTED");
  }

  _sortClients(clients) {
    const mode = this._config?.node_sort ?? "default";
    if (mode === "default") {
      return [...clients].sort(clientSort);
    }
    const sorted = [...clients];
    if (mode === "name") {
      sorted.sort((a, b) => this._compareName(a?.name || a?.mac, b?.name || b?.mac));
      return sorted;
    }
    if (mode === "mac") {
      sorted.sort((a, b) => this._compareMac(a?.mac, b?.mac) || this._compareName(a?.name || a?.mac, b?.name || b?.mac));
      return sorted;
    }
    if (mode === "ip") {
      sorted.sort((a, b) => this._compareIp(a?.ip, b?.ip) || this._compareMac(a?.mac, b?.mac) || this._compareName(a?.name || a?.mac, b?.name || b?.mac));
      return sorted;
    }
    return [...clients].sort(clientSort);
  }

  _compareIp(a, b) {
    const pa = this._ipParts(a);
    const pb = this._ipParts(b);
    if (!pa && !pb) return 0;
    if (!pa) return 1;
    if (!pb) return -1;
    for (let i = 0; i < 4; i += 1) {
      if (pa[i] !== pb[i]) return pa[i] - pb[i];
    }
    return 0;
  }

  _compareMac(a, b) {
    const ma = this._macParts(a);
    const mb = this._macParts(b);
    if (!ma && !mb) {
      return this._normString(a).localeCompare(this._normString(b));
    }
    if (!ma) return 1;
    if (!mb) return -1;
    for (let i = 0; i < 6; i += 1) {
      if (ma[i] !== mb[i]) return ma[i] - mb[i];
    }
    return 0;
  }

  _ipParts(ip) {
    const s = String(ip || "").trim().split("/", 1)[0];
    const parts = s.split(".");
    if (parts.length !== 4) return null;
    const out = [];
    for (const p of parts) {
      const n = Number(p);
      if (!Number.isInteger(n) || n < 0 || n > 255) return null;
      out.push(n);
    }
    return out;
  }

  _macParts(mac) {
    const s = String(mac || "").toLowerCase().replace(/[^0-9a-f]/g, "");
    if (s.length !== 12) return null;
    const out = [];
    for (let i = 0; i < 12; i += 2) {
      const n = Number.parseInt(s.slice(i, i + 2), 16);
      if (!Number.isFinite(n)) return null;
      out.push(n);
    }
    return out;
  }

  _compareName(a, b) {
    return this._normString(a).localeCompare(this._normString(b));
  }

  _normString(v) {
    return String(v || "").trim().toLowerCase();
  }

  _configStyles() {
    const lineColor = sanitizeHexColor(this._config?.line_color, "#4caf50");
    const accentColor = sanitizeHexColor(this._config?.accent_color, "#1976d2");
    const textDimColor = sanitizeHexColor(this._config?.text_dim_color, "#888888");
    const masterPanelStart = sanitizeHexColor(this._config?.master_panel_start_color, "#1565c0");
    const masterPanelEnd = sanitizeHexColor(this._config?.master_panel_end_color, "#1e88e5");
    const fontScale = sanitizeFontScale(this._config?.font_scale, 100);
    return `
:host {
  --green: ${lineColor};
  --green-fade: ${hexToRgba(lineColor, 0.18)};
  --blue: ${accentColor};
  --text-dim: ${textDimColor};
  --master-panel-start: ${masterPanelStart};
  --master-panel-end: ${masterPanelEnd};
  --fm-font-scale: ${fontScale}%;
}
`;
  }

  _ensureResizeObserver() {
    if (this._resizeObserver) return;
    this._resizeObserver = new ResizeObserver((entries) => {
      const width = entries?.[0]?.contentRect?.width ?? this.clientWidth;
      this._updateSizeMode(width);
    });
    this._resizeObserver.observe(this);
  }

  _updateSizeMode(width) {
    const mode = width < 520 ? "compact" : width < 760 ? "medium" : "full";
    if (mode === this._sizeMode) return;
    this._sizeMode = mode;
    this.setAttribute("data-size", mode);
  }
}

class FritzMeshCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = {};
    this._hass   = null;
  }

  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  _render() {
    const entities = this._applicableEntities();
    const currentEntity = this._config.entity ?? "";
    const currentTitle = this._config.title ?? "";
    const currentUrlTemplate = this._config.url_template ?? "http://{ip}";
    const currentNameInfoDisplay = this._config.name_info_display ?? "mesh_node";
    const currentNodeSort = this._config.node_sort ?? "default";
    const currentTransferMetricMode = this._config.transfer_metric_mode ?? "aggregate";
    const currentHideOfflineNodes = this._config.hide_offline_nodes === true;
    const currentLineColor = sanitizeHexColor(this._config.line_color, "#4caf50");
    const currentAccentColor = sanitizeHexColor(this._config.accent_color, "#1976d2");
    const currentTextDimColor = sanitizeHexColor(this._config.text_dim_color, "#888888");
    const currentMasterPanelStart = sanitizeHexColor(this._config.master_panel_start_color, "#1565c0");
    const currentMasterPanelEnd = sanitizeHexColor(this._config.master_panel_end_color, "#1e88e5");
    const currentFontScale = sanitizeFontScale(this._config.font_scale, 100);

    this.shadowRoot.innerHTML = `
      <style>
        .card-config { display: flex; flex-direction: column; gap: 12px; padding: 12px 0; }
        label { display: block; font-size: 0.86rem; font-weight: 600; margin-bottom: 6px; }
        select, input { box-sizing: border-box; width: 100%; padding: 8px; border-radius: 6px; border: 1px solid var(--divider-color, #d0d0d0); background: var(--card-background-color, #fff); color: var(--primary-text-color, #111); font: inherit; }
        .hint { margin-top: 4px; font-size: 0.78rem; color: var(--secondary-text-color, #777); }
        .toggle-row { display: flex; align-items: center; gap: 8px; margin-bottom: 0; }
        .toggle-row input[type="checkbox"] { width: auto; margin: 0; padding: 0; }
      </style>
      <div class="card-config">
        <div>
          <label for="entity-select">Topology sensor (required)</label>
          <select id="entity-select">
            <option value="">Select an entity...</option>
            ${entities.map((entityId) => `<option value="${esc(entityId)}" ${entityId === currentEntity ? "selected" : ""}>${esc(entityId)}</option>`).join("")}
          </select>
        </div>
        <div>
          <label for="entity-input">Or enter entity id manually</label>
          <input id="entity-input" type="text" placeholder="sensor.fritz_box_mesh_..._topology" value="${esc(currentEntity)}" />
        </div>
        <div>
          <label for="title-input">Card title (optional)</label>
          <input id="title-input" type="text" placeholder="Fritz!Box Mesh Topology" value="${esc(currentTitle)}" />
        </div>
        <div>
          <label for="name-info-display">Name detail display</label>
          <select id="name-info-display">
            <option value="mesh_node" ${currentNameInfoDisplay === "mesh_node" ? "selected" : ""}>Connected mesh node</option>
            <option value="connection_state" ${currentNameInfoDisplay === "connection_state" ? "selected" : ""}>Connection state</option>
          </select>
        </div>
        <div>
          <label for="node-sort">Node sorting</label>
          <select id="node-sort">
            <option value="default" ${currentNodeSort === "default" ? "selected" : ""}>Default</option>
            <option value="name" ${currentNodeSort === "name" ? "selected" : ""}>By name</option>
            <option value="ip" ${currentNodeSort === "ip" ? "selected" : ""}>By IP</option>
            <option value="mac" ${currentNodeSort === "mac" ? "selected" : ""}>By MAC</option>
          </select>
        </div>
        <div>
          <label for="transfer-metric-mode">Transfer metric mode</label>
          <select id="transfer-metric-mode">
            <option value="aggregate" ${currentTransferMetricMode === "aggregate" ? "selected" : ""}>Aggregate</option>
            <option value="uplink" ${currentTransferMetricMode === "uplink" ? "selected" : ""}>Uplink only</option>
            <option value="max_single" ${currentTransferMetricMode === "max_single" ? "selected" : ""}>Max single client</option>
            <option value="average" ${currentTransferMetricMode === "average" ? "selected" : ""}>Average client</option>
          </select>
        </div>
        <div>
          <label class="toggle-row" for="hide-offline-nodes">
            <input id="hide-offline-nodes" type="checkbox" ${currentHideOfflineNodes ? "checked" : ""} />
            <span>Hide offline nodes</span>
          </label>
        </div>
        <div>
          <label for="url-template">URL template (for IP clicks)</label>
          <input id="url-template" type="text" placeholder="http://{ip}" value="${esc(currentUrlTemplate)}" />
        </div>
        <div>
          <label for="line-color">Line color</label>
          <input id="line-color" type="color" value="${esc(currentLineColor)}" />
        </div>
        <div>
          <label for="accent-color">Accent color</label>
          <input id="accent-color" type="color" value="${esc(currentAccentColor)}" />
        </div>
        <div>
          <label for="text-dim-color">Secondary text color</label>
          <input id="text-dim-color" type="color" value="${esc(currentTextDimColor)}" />
        </div>
        <div>
          <label for="font-scale">Font size scale (%)</label>
          <input id="font-scale" type="number" min="80" max="140" step="1" value="${esc(String(currentFontScale))}" />
        </div>
        <div>
          <label for="master-panel-start-color">Master panel gradient start</label>
          <input id="master-panel-start-color" type="color" value="${esc(currentMasterPanelStart)}" />
        </div>
        <div>
          <label for="master-panel-end-color">Master panel gradient end</label>
          <input id="master-panel-end-color" type="color" value="${esc(currentMasterPanelEnd)}" />
        </div>
      </div>`;

    const bind = (id, fn) => this.shadowRoot.querySelector(id)?.addEventListener("change", fn);
    bind("#entity-select", (e) => { const cfg = { ...this._config }; if (e.target.value) cfg.entity = e.target.value; this._dispatch(cfg); });
    bind("#entity-input", (e) => { const cfg = { ...this._config }; const v = e.target.value?.trim(); if (v) cfg.entity = v; else delete cfg.entity; this._dispatch(cfg); });
    bind("#title-input", (e) => { const cfg = { ...this._config }; if (e.target.value !== "") cfg.title = e.target.value; else delete cfg.title; this._dispatch(cfg); });
    bind("#name-info-display", (e) => this._dispatch({ ...this._config, name_info_display: e.target.value }));
    bind("#node-sort", (e) => this._dispatch({ ...this._config, node_sort: e.target.value }));
    bind("#transfer-metric-mode", (e) => this._dispatch({ ...this._config, transfer_metric_mode: e.target.value }));
    bind("#hide-offline-nodes", (e) => { const cfg = { ...this._config }; if (e.target.checked) cfg.hide_offline_nodes = true; else delete cfg.hide_offline_nodes; this._dispatch(cfg); });
    bind("#url-template", (e) => { const cfg = { ...this._config }; const v = e.target.value?.trim(); if (v) cfg.url_template = v; else delete cfg.url_template; this._dispatch(cfg); });
    bind("#line-color", (e) => this._dispatch({ ...this._config, line_color: sanitizeHexColor(e.target.value, "#4caf50") }));
    bind("#accent-color", (e) => this._dispatch({ ...this._config, accent_color: sanitizeHexColor(e.target.value, "#1976d2") }));
    bind("#text-dim-color", (e) => this._dispatch({ ...this._config, text_dim_color: sanitizeHexColor(e.target.value, "#888888") }));
    bind("#font-scale", (e) => this._dispatch({ ...this._config, font_scale: sanitizeFontScale(e.target.value, 100) }));
    bind("#master-panel-start-color", (e) => this._dispatch({ ...this._config, master_panel_start_color: sanitizeHexColor(e.target.value, "#1565c0") }));
    bind("#master-panel-end-color", (e) => this._dispatch({ ...this._config, master_panel_end_color: sanitizeHexColor(e.target.value, "#1e88e5") }));
  }

  _dispatch(config) {
    this._config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }

  _isApplicableEntity(entityId) {
    if (!entityId || !entityId.startsWith("sensor.")) return false;
    const attrs = this._hass?.states?.[entityId]?.attributes ?? {};
    if (Array.isArray(attrs.mesh_nodes) || Array.isArray(attrs.unassigned_clients)) return true;
    return entityId.endsWith("_topology");
  }

  _applicableEntities() {
    if (!this._hass?.states) return [];
    return Object.keys(this._hass.states).filter((id) => this._isApplicableEntity(id)).sort((a, b) => a.localeCompare(b));
  }
}

const STYLES = `
:host {
  display: block;
  height: 100%;
  min-height: 0;
  font-size: var(--fm-font-scale, 100%);
  --green:      #4caf50;
  --green-fade: rgba(76,175,80,.18);
  --blue-dark:  #1565c0;
  --blue:       #1976d2;
  --text-dim:   var(--secondary-text-color, #888);
  --card-bg:    var(--card-background-color, #fff);
  --divider:    var(--divider-color, #e0e0e0);
  --sec-bg:     var(--secondary-background-color, #f5f5f5);
}
ha-card { overflow: hidden; height: 100%; min-height: 0; display: flex; flex-direction: column; }
.card-header { padding: 14px 16px 10px; font-size: 1.05em; font-weight: 700; color: var(--primary-text-color); border-bottom: 1px solid var(--divider); }
.card-body { padding: 12px 14px 16px; overflow: auto; flex: 1; min-height: 0; box-sizing: border-box; }
.layout { display: flex; gap: 16px; align-items: flex-start; min-width: 0; min-height: 0; }
.master-panel {
  flex-shrink: 0; width: 152px;
  background: linear-gradient(155deg, var(--master-panel-start, #1565c0) 0%, var(--master-panel-end, #1e88e5) 100%);
  color: #fff; border-radius: 12px; padding: 14px 12px;
  box-shadow: 0 3px 10px rgba(21,101,192,.4);
  display: flex; flex-direction: column; align-items: center; text-align: center; gap: 3px;
  position: sticky; top: 0; align-self: flex-start;
}
.mp-icon { width: 52px; height: 52px; color: rgba(255,255,255,.9); margin-bottom: 2px; }
.mp-icon svg { width: 100%; height: 100%; }
.mp-name  { font-weight: 700; font-size: .9em; line-height: 1.25; }
.mp-model { font-size: .72em; opacity: .82; margin-top: 1px; }
.mp-ip    { font-size: .72em; font-family: monospace; opacity: .9; }
.mp-fw    { font-size: .66em; opacity: .65; }
.mp-rate  { margin-top: 4px; font-size: .66em; opacity: .92; display: flex; align-items: center; gap: 4px; }
.mp-rate svg { width: 12px; height: 12px; }
.mp-badge { margin-top: 8px; background: rgba(255,255,255,.22); border-radius: 4px; padding: 2px 10px; font-size: .66em; font-weight: 800; letter-spacing: .1em; }

.tree {
  flex: 1;
  min-width: 0;
  min-height: 0;
  margin-left: 4px;
}

:host([data-size="medium"]) .layout { gap: 12px; }
:host([data-size="medium"]) .master-panel { width: 132px; padding: 12px 10px; position: static; }
:host([data-size="medium"]) .mp-icon { width: 44px; height: 44px; }
:host([data-size="medium"]) .cl-label { min-width: 96px; }
:host([data-size="medium"]) .cl-line { width: 34px; }

:host([data-size="compact"]) .layout { flex-direction: column; gap: 10px; }
:host([data-size="compact"]) .master-panel { position: static; width: auto; max-width: none; align-self: stretch; border-radius: 10px; }
:host([data-size="compact"]) .tree { margin-left: 8px; }
:host([data-size="compact"]) .section { padding-left: 16px; }
:host([data-size="compact"]) .section-row::before { display: block; left: -16px; width: 16px; height: 3px; }
:host([data-size="compact"]) .h-line,
:host([data-size="compact"]) .cl-line { width: 14px; height: 3px; }
:host([data-size="compact"]) .clients { margin-left: -16px; padding-left: 0; }
:host([data-size="compact"]) .slave-card { min-width: 0; max-width: 100%; }
:host([data-size="compact"]) .cl-label { min-width: 78px; }

/* ── Sezioni ad albero con linea verticale che si ferma sull'ultimo nodo ── */
.section {
  padding: 10px 0 6px 22px;
  position: relative;
}
.section:last-child {
  padding-bottom: 2px;
}
/* Linea verticale della dorsale per ogni sezione */
.section::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--green);
}
/* Sull'ultima sezione della dorsale, ferma la linea verticale al centro della card/riga */
.section:last-child::before {
  bottom: auto;
  height: 28px;
}
.tree > .section:first-child:last-child::before {
  height: 21px;
}

.section-row { display: flex; align-items: center; gap: 5px; position: relative; margin-bottom: 6px; flex-wrap: wrap; }
.section-row::before { content: ""; position: absolute; left: -22px; top: 50%; transform: translateY(-50%); width: 22px; height: 3px; background: var(--green); }
.h-line { height: 3px; width: 22px; flex-shrink: 0; }
.h-line.lan  { background: var(--green); }
.h-line.wifi { background-image: repeating-linear-gradient(to right, var(--green) 0, var(--green) 5px, transparent 5px, transparent 10px); }
.row-label { font-size: .68em; font-weight: 700; white-space: nowrap; flex-shrink: 0; border-radius: 3px; padding: 2px 6px; border: 1px solid var(--green-fade); color: var(--green); background: var(--green-fade); }
.wifi-label { color: #66bb6a; border-color: rgba(102,187,106,.3); background: rgba(102,187,106,.1); }
.lan-label  { color: var(--green); }
.slave-card { display: flex; align-items: center; gap: 9px; padding: 7px 11px 7px 9px; border-radius: 9px; background: var(--sec-bg); border: 1px solid var(--divider); flex-shrink: 0; min-width: 120px; max-width: 240px; }
.unassigned { opacity: .65; border-style: dashed; }
.sc-icon      { width: 26px; height: 26px; flex-shrink: 0; }
.sc-icon svg  { width: 100%; height: 100%; }
.sc-lan       { color: var(--blue); }
.sc-wifi      { color: #43a047; }
.sc-info  { min-width: 0; }
.sc-name  { font-weight: 700; font-size: .88em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sc-model { font-size: .7em; color: var(--text-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }
.sc-rate  { margin-top: 2px; font-size: .66em; color: var(--text-dim); display: flex; align-items: center; gap: 4px; }
.sc-rate svg { width: 12px; height: 12px; }
.sc-badge { display: inline-block; margin-top: 4px; background: var(--blue); color: #fff; font-size: .6em; font-weight: 800; letter-spacing: .07em; padding: 1px 5px; border-radius: 3px; }

/* ── Client list ── */
.clients { display: flex; flex-direction: column; gap: 0; margin-left: -22px; padding-left: 0; }

/* Client collegati a uno slave: rientrati con propria linea verticale che si chiude sull'ultimo */
.clients.slave-clients {
  margin-left: 28px;
  padding-left: 0;
}
.clients.slave-clients .client-row::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--green);
}
.clients.slave-clients .client-row:last-child::before {
  bottom: auto;
  height: 50%;
}
.clients.slave-clients .cl-line {
  width: 24px;
}
:host([data-size="compact"]) .clients.slave-clients {
  margin-left: 16px;
}
:host([data-size="compact"]) .clients.slave-clients .cl-line {
  width: 14px;
}

/* ── Sotto-alberi in cascata puliti (senza trattino extra in alto) ── */
.children {
  position: relative;
  margin-left: 28px;
  margin-top: 8px;
  padding: 2px 0;
  background: rgba(128, 128, 128, 0.04);
  border-radius: 0 8px 8px 0;
}
:host([data-size="compact"]) .children {
  margin-left: 16px;
  padding: 2px 0;
}

/* Rimuove il trattino verticale staccato sopra il primo nodo figlio in cascata */
.children > .section:first-child::before {
  display: none;
}


.client-row { display: flex; align-items: center; gap: 6px; min-height: 26px; padding: 2px 0; position: relative; }
.client-row.off { opacity: .38; }
.cl-line       { flex-shrink: 0; width: 48px; height: 2px; }
.cl-line.lan   { background: var(--green); }
.cl-line.wifi  { background-image: repeating-linear-gradient(to right, var(--green) 0, var(--green) 5px, transparent 5px, transparent 10px); }
.cl-label { font-size: .7em; color: var(--text-dim); min-width: 118px; flex-shrink: 0; white-space: nowrap; }
.cl-icon      { width: 15px; height: 15px; flex-shrink: 0; color: var(--text-dim); }
.cl-icon svg  { width: 100%; height: 100%; }
.cl-name { font-size: .84em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.client-row:not(.off) .cl-name { color: var(--blue); font-weight: 500; }
.cl-ip { font-size: .68em; font-family: monospace; color: var(--text-dim); white-space: nowrap; margin-left: 2px; flex-shrink: 0; }
.client-action { border: 0; padding: 0; margin: 0; background: transparent; text-align: left; cursor: pointer; font: inherit; }
.client-action:hover { text-decoration: underline; }
.client-action:focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; border-radius: 2px; }
.no-clients { font-size: .8em; color: var(--text-dim); font-style: italic; padding: 4px 0; }


.msg       { display: flex; align-items: center; gap: 10px; padding: 16px 0; font-size: .9em; color: var(--text-dim); }
.msg.warn  { color: var(--warning-color, #e6a817); }
.msg svg   { width: 24px; height: 24px; flex-shrink: 0; }
`;

if (!customElements.get("fritzmesh-card")) {
  customElements.define("fritzmesh-card", FritzMeshCard);
  customElements.define("fritzmesh-card-editor", FritzMeshCardEditor);

  (function _rebuildLovelace(retriesLeft) {
    const huiRoot = document
      .querySelector("home-assistant")
      ?.shadowRoot?.querySelector("home-assistant-main")
      ?.shadowRoot?.querySelector("ha-panel-lovelace")
      ?.shadowRoot?.querySelector("hui-root");

    if (huiRoot) {
      console.info("[fritzmesh-card] dispatching ll-rebuild → hui-root");
      huiRoot.dispatchEvent(new Event("ll-rebuild"));
    } else if (retriesLeft > 0) {
      setTimeout(() => _rebuildLovelace(retriesLeft - 1), 250);
    } else {
      console.warn("[fritzmesh-card] hui-root not found after retries");
    }
  })(20);

  console.info(
    `%c FRITZMESH-CARD %c v${CARD_VERSION} `,
    "color:#fff;background:#1565c0;font-weight:700;padding:2px 4px;border-radius:3px 0 0 3px",
    "color:#1565c0;background:#fff;font-weight:700;padding:2px 4px;border-radius:0 3px 3px 0;border:1px solid #1565c0"
  );
}

window.customCards ??= [];
window.customCards.push({
  type:        "fritzmesh-card",
  name:        "Fritz!Box Mesh Topology",
  description: "Visualises which devices are connected to which mesh node.",
  preview:     false,
});
